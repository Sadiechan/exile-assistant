//! Path of Building inside the overlay.
//!
//! PoB is Lua. The overlay starts itself again with `--pob-worker` in PoB's
//! folder: that process runs LuaJIT (built into the binary through mlua),
//! loads PoB headless plus `host.lua`, and answers one JSON request per line
//! on stdin. A separate process keeps PoB's working directory and memory away
//! from the overlay, and is restarted every few hundred calculations because
//! PoB keeps some memory per calculation.

use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::Mutex;

pub const WORKER_FLAG: &str = "--pob-worker";
/// Calculations before the worker is restarted.
const MAX_CALLS: u32 = 300;

/// PoB's files start with a `#@` line, which the lua program skips but the
/// embedded loader doesn't: loadfile and dofile skip it here too.
const HASH_LINE: &str = r##"
local function readChunk(path)
    local f, err = io.open(path, "rb")
    if not f then return nil, err end
    local code = f:read("*a")
    f:close()
    if code:sub(1, 1) == "#" then code = "--" .. code end
    return loadstring(code, "@" .. path)
end
loadfile = function(path) return readChunk(path) end
-- stdout carries the replies: PoB's own messages go to stderr.
print = function(...)
    local parts = {}
    for i = 1, select("#", ...) do parts[#parts + 1] = tostring((select(i, ...))) end
    io.stderr:write(table.concat(parts, "\t"), "\n")
end
dofile = function(path)
    local chunk, err = readChunk(path)
    if not chunk then error(err, 2) end
    return chunk()
end
"##;

/// Windows' canonical paths start with `\\?\`, which some APIs don't take.
fn plain(p: PathBuf) -> PathBuf {
    match p.to_str().and_then(|s| s.strip_prefix(r"\\?\")) {
        Some(s) if !s.starts_with("UNC") => PathBuf::from(s),
        _ => p,
    }
}

/// Loads PoB headless and the overlay's bridge into a Lua state. The current
/// directory must be PoB's `src` folder: PoB opens its files relative to it.
fn start(pob_dir: &Path) -> Result<mlua::Lua, String> {
    let lua = unsafe { mlua::Lua::unsafe_new() };
    let host_dir = pob_dir.join("host");
    // Relative to `src`: LuaJIT opens files with the ANSI API on Windows, so a
    // user folder with accents in its name must not appear in these paths.
    let paths = format!("package.path = '../host/?.lua;../runtime/lua/?.lua;' .. package.path\narg = {{}}\n{HASH_LINE}");
    lua.load(&paths).exec().map_err(|e| e.to_string())?;
    for file in [pob_dir.join("src").join("HeadlessWrapper.lua"), host_dir.join("host.lua")] {
        let mut code = std::fs::read_to_string(&file).map_err(|e| format!("{}: {e}", file.display()))?;
        // A first line starting with '#' is a comment for the lua program, not for load().
        if code.starts_with('#') {
            let end = code.find('\n').unwrap_or(code.len());
            code.replace_range(..end, "");
        }
        let name = file.file_name().unwrap().to_string_lossy().to_string();
        lua.load(&code).set_name(name).exec().map_err(|e| format!("PoB didn't start: {e}"))?;
    }
    Ok(lua)
}

/// Entry point of the worker process: `exe --pob-worker <pob dir>`.
pub fn worker_main(pob_dir: &Path) -> Result<(), String> {
    let pob_dir = plain(pob_dir.canonicalize().map_err(|e| format!("PoB folder: {e}"))?);
    std::env::set_current_dir(pob_dir.join("src")).map_err(|e| format!("PoB folder: {e}"))?;
    let lua = start(&pob_dir)?;

    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let reply = match serde_json::from_str::<Value>(&line) {
            Ok(req) => answer(&lua, &req),
            Err(e) => json!({ "error": format!("bad request: {e}") }).to_string(),
        };
        // PoB prints its progress to stdout too: replies go on lines of their own, tagged.
        let _ = writeln!(stdout, "\n@@{reply}");
        let _ = stdout.flush();
    }
    Ok(())
}

fn answer(lua: &mlua::Lua, req: &Value) -> String {
    let call = || -> mlua::Result<String> {
        let g = lua.globals();
        match req["op"].as_str() {
            Some("setup") => g.get::<mlua::Function>("ea_setup")?.call(req["data"].to_string()),
            Some("compare") => g.get::<mlua::Function>("ea_compare")?.call((
                req["slot"].as_str().unwrap_or(""),
                req["raw"].as_str().unwrap_or(""),
            )),
            Some("rate") => g.get::<mlua::Function>("ea_rate")?.call(req["skills"].to_string()),
            _ => Ok(json!({ "error": "unknown op" }).to_string()),
        }
    };
    call().unwrap_or_else(|e| json!({ "error": e.to_string() }).to_string())
}

struct Worker {
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
    calls: u32,
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// The overlay's handle on the worker: started on first use.
#[derive(Default)]
pub struct Pob {
    worker: Mutex<Option<Worker>>,
    /// Last character sent, replayed after a restart.
    character: Mutex<Option<Value>>,
}

fn spawn(pob_dir: &Path) -> Result<Worker, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let mut cmd = Command::new(exe);
    cmd.arg(WORKER_FLAG).arg(pob_dir).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().map_err(|e| format!("couldn't start PoB: {e}"))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = BufReader::new(child.stdout.take().ok_or("no stdout")?);
    Ok(Worker { child, stdin, stdout, calls: 0 })
}

fn request(w: &mut Worker, req: &Value) -> Result<Value, String> {
    writeln!(w.stdin, "{req}").map_err(|e| format!("PoB stopped: {e}"))?;
    w.stdin.flush().map_err(|e| e.to_string())?;
    let mut line = String::new();
    loop {
        line.clear();
        if w.stdout.read_line(&mut line).map_err(|e| e.to_string())? == 0 {
            return Err("PoB stopped".into());
        }
        if let Some(body) = line.trim_end().strip_prefix("@@") {
            w.calls += 1;
            let v: Value = serde_json::from_str(body).map_err(|e| e.to_string())?;
            if let Some(e) = v.get("error").and_then(Value::as_str) {
                return Err(e.to_string());
            }
            return Ok(v);
        }
    }
}

impl Pob {
    fn with_worker<T>(&self, pob_dir: &Path, f: impl Fn(&mut Worker) -> Result<T, String>) -> Result<T, String> {
        let mut slot = self.worker.lock().unwrap();
        if slot.as_ref().is_some_and(|w| w.calls >= MAX_CALLS) {
            *slot = None;
        }
        for attempt in 0..2 {
            if slot.is_none() {
                let mut w = spawn(pob_dir)?;
                if let Some(c) = self.character.lock().unwrap().clone() {
                    request(&mut w, &json!({ "op": "setup", "data": c }))?;
                }
                *slot = Some(w);
            }
            match f(slot.as_mut().unwrap()) {
                Ok(v) => return Ok(v),
                // A dead worker is restarted once; PoB's own errors are returned as they are.
                Err(e) if e == "PoB stopped" || e.starts_with("PoB stopped:") => {
                    *slot = None;
                    if attempt == 1 {
                        return Err(e);
                    }
                }
                Err(e) => return Err(e),
            }
        }
        unreachable!()
    }

    /// Builds the character in PoB and returns its stats.
    pub fn setup(&self, pob_dir: &Path, character: Value) -> Result<Value, String> {
        *self.character.lock().unwrap() = Some(character.clone());
        self.with_worker(pob_dir, |w| request(w, &json!({ "op": "setup", "data": character })))
    }

    /// Stats with `raw` in `slot`, next to the current ones.
    pub fn compare(&self, pob_dir: &Path, slot: &str, raw: &str) -> Result<Value, String> {
        if self.character.lock().unwrap().is_none() {
            return Err("no character in PoB yet".into());
        }
        self.with_worker(pob_dir, |w| request(w, &json!({ "op": "compare", "slot": slot, "raw": raw })))
    }

    /// Clear and boss DPS of each skill (PoB socket group text) on the current character.
    pub fn rate(&self, pob_dir: &Path, skills: &[String]) -> Result<Value, String> {
        if self.character.lock().unwrap().is_none() {
            return Err("no character in PoB yet".into());
        }
        self.with_worker(pob_dir, |w| {
            let r = request(w, &json!({ "op": "rate", "skills": skills }));
            // Two calculations per skill, and PoB keeps memory for each.
            w.calls += 2 * skills.len() as u32;
            r
        })
    }
}

/// PoB's folder: bundled with the app, or EXILE_POB_DIR while developing.
pub fn pob_dir(resource_dir: Option<PathBuf>) -> Option<PathBuf> {
    if let Ok(d) = std::env::var("EXILE_POB_DIR") {
        return Some(PathBuf::from(d));
    }
    let d = resource_dir?.join("pob");
    d.join("src").join("HeadlessWrapper.lua").exists().then_some(d)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Runs only where a prepared PoB folder is given (scripts/pob/prepare.py).
    #[test]
    fn compares_an_item() {
        let Ok(dir) = std::env::var("EXILE_POB_DIR") else { return };
        let dir = plain(PathBuf::from(dir).canonicalize().expect("EXILE_POB_DIR"));
        let staff = "Item Class: Quarterstaves\nRarity: Normal\nLong Quarterstaff\n--------\nQuarterstaff\nPhysical Damage: 13-28\nCritical Hit Chance: 10.00%\nAttacks per Second: 1.40\n--------\nItem Level: 15\n";
        let better = "Item Class: Quarterstaves\nRarity: Magic\nHeavy Long Quarterstaff\n--------\nQuarterstaff\nPhysical Damage: 20-42 (augmented)\nCritical Hit Chance: 10.00%\nAttacks per Second: 1.40\n--------\nItem Level: 20\n--------\n50% increased Physical Damage\n";
        // The worker runs in its own process; here the test drives PoB directly.
        let cwd = std::env::current_dir().unwrap();
        let result = std::thread::spawn(move || {
            std::env::set_current_dir(dir.join("src")).unwrap();
            let lua = start(&dir).unwrap();
            let c = json!({ "className": "Monk", "level": 20, "nodes": [], "gear": { "weapon": staff }, "skills": ["Ice Strike 5/0  1"], "resPenalty": -10 });
            let s = answer(&lua, &json!({ "op": "setup", "data": c }));
            let r = answer(&lua, &json!({ "op": "compare", "slot": "weapon", "raw": better }));
            let rate = answer(&lua, &json!({ "op": "rate", "skills": ["Ice Strike 5/0  1", "Falling Thunder 5/0  1"] }));
            let rate: Value = serde_json::from_str(&rate).unwrap();
            assert!(rate["rates"][1]["boss"].as_f64().unwrap() > 0.0, "{rate}");
            (s, r)
        })
        .join()
        .unwrap();
        std::env::set_current_dir(cwd).unwrap();
        let r: Value = serde_json::from_str(&result.1).unwrap();
        assert!(r["after"]["dps"].as_f64().unwrap() > r["before"]["dps"].as_f64().unwrap() * 1.2, "{}", result.1);
    }
}
