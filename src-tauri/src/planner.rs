//! Loads Path of Building builds for the planner, from a pasted code or a share link.

use std::time::Duration;

const USER_AGENT: &str = concat!("ExileAssistant/", env!("CARGO_PKG_VERSION"));

fn download(url: &str) -> Result<String, String> {
    let resp = ureq::AgentBuilder::new()
        .timeout(Duration::from_secs(15))
        .user_agent(USER_AGENT)
        .build()
        .get(url)
        .call()
        .map_err(|e| format!("Could not download the build: {e}"))?;
    resp.into_string()
        .map_err(|e| format!("Could not read the build: {e}"))
}

/// Accepts a PoB code or a link from pobb.in, maxroll, poe.ninja, pob.codes,
/// poe2db or pastebin, and returns the parsed build.
pub fn load(input: &str) -> Result<pob::Build, String> {
    let input = input.trim();
    if input.is_empty() {
        return Err("Paste a Path of Building code or link first.".into());
    }
    let code = match pob::link::raw_url(input) {
        Some(url) => download(&url)?,
        None if input.starts_with("http") => {
            return Err("That link is not from a site we can import from yet.".into())
        }
        None => input.to_owned(),
    };
    pob::parse_code(&code).map_err(|e| format!("Could not import: {e}."))
}

/// Where the game keeps Build Planner files: Documents/My Games/Path of Exile 2/BuildPlanner.
fn build_planner_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager;
    let docs = app.path().document_dir().ok()?;
    Some(docs.join("My Games").join("Path of Exile 2").join("BuildPlanner"))
}

#[derive(serde::Serialize)]
pub struct BuildFileEntry {
    pub name: String,
    pub modified: u64,
}

/// `.build` files in the game's Build Planner folder, newest first.
pub fn list_build_files(app: &tauri::AppHandle) -> Vec<BuildFileEntry> {
    let Some(dir) = build_planner_dir(app) else { return Vec::new() };
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut out: Vec<BuildFileEntry> = entries
        .filter_map(|e| e.ok())
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("build")))
        .filter_map(|e| {
            let modified = e
                .metadata()
                .ok()?
                .modified()
                .ok()?
                .duration_since(std::time::UNIX_EPOCH)
                .ok()?
                .as_secs();
            Some(BuildFileEntry { name: e.file_name().to_string_lossy().into_owned(), modified })
        })
        .collect();
    out.sort_by(|a, b| b.modified.cmp(&a.modified));
    out
}

/// Reads one file from that folder; only a plain file name is accepted.
pub fn read_build_file(app: &tauri::AppHandle, name: &str) -> Result<String, String> {
    let plain = std::path::Path::new(name)
        .file_name()
        .is_some_and(|f| f == std::ffi::OsStr::new(name));
    if !plain || !name.to_ascii_lowercase().ends_with(".build") {
        return Err("Not a Build Planner file name.".into());
    }
    let dir = build_planner_dir(app).ok_or("Could not find your Documents folder.")?;
    std::fs::read_to_string(dir.join(name)).map_err(|e| format!("Could not read {name}: {e}"))
}
