use crate::Shared;
use poe_log::{LogTail, Tracker, DEFAULT_RECOVERY_BYTES};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const POLL: Duration = Duration::from_millis(300);

/// Rutas habituales del log. La de "poe2_production" es la del cliente
/// propio de GGG en 1.0 (así está en el equipo de Teyo).
fn candidates() -> Vec<PathBuf> {
    let mut v = Vec::new();
    if let Ok(p) = std::env::var("EXILE_ASSISTANT_LOG") {
        v.push(PathBuf::from(p));
    }
    for base in [r"C:\Program Files (x86)", r"C:\Program Files"] {
        for dir in [
            r"Grinding Gear Games\Path of Exile 2 - poe2_production",
            r"Grinding Gear Games\Path of Exile 2",
            r"Steam\steamapps\common\Path of Exile 2",
        ] {
            v.push(PathBuf::from(base).join(dir).join("logs").join("Client.txt"));
        }
    }
    for drive in ["C", "D", "E"] {
        v.push(PathBuf::from(format!(
            r"{drive}:\SteamLibrary\steamapps\common\Path of Exile 2\logs\Client.txt"
        )));
    }
    v
}

/// De las rutas que existen, la modificada más recientemente.
pub fn find_log() -> Option<PathBuf> {
    candidates()
        .into_iter()
        .filter_map(|p| {
            let m = std::fs::metadata(&p).ok()?.modified().ok()?;
            Some((m, p))
        })
        .max_by_key(|(m, _)| *m)
        .map(|(_, p)| p)
}

pub fn spawn(app: AppHandle, shared: Arc<Shared>) {
    std::thread::spawn(move || loop {
        let Some(path) = find_log() else {
            let _ = app.emit("log-missing", ());
            std::thread::sleep(Duration::from_secs(5));
            continue;
        };
        *shared.log_path.lock().unwrap() = Some(path.clone());
        if let Err(e) = follow(&app, &shared, &path) {
            let _ = app.emit("log-error", e.to_string());
            std::thread::sleep(Duration::from_secs(5));
        }
    });
}

fn follow(app: &AppHandle, shared: &Shared, path: &PathBuf) -> std::io::Result<()> {
    let mut tracker = Tracker::new(None);
    let (mut tail, history) = LogTail::recover(path, DEFAULT_RECOVERY_BYTES)?;
    for line in &history {
        tracker.feed_line(line);
    }
    publish(app, shared, &tracker);
    loop {
        let mut changed = false;
        for line in tail.poll()? {
            changed |= tracker.feed_line(&line).is_some();
        }
        if changed {
            publish(app, shared, &tracker);
        }
        std::thread::sleep(POLL);
    }
}

fn publish(app: &AppHandle, shared: &Shared, tracker: &Tracker) {
    let state = tracker.state().clone();
    *shared.game.lock().unwrap() = state.clone();
    let _ = app.emit("game-state", state);
}
