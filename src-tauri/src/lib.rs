mod clipboard;
mod planner;
pub mod pob_engine;
mod tray;
mod updates;
mod watcher;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{Emitter, Manager, State};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

/// Estado compartido entre el hilo que sigue el log y los comandos.
#[derive(Default)]
pub struct Shared {
    pub game: Mutex<poe_log::GameState>,
    pub log_path: Mutex<Option<PathBuf>>,
    pub interactive: Mutex<bool>,
}

#[tauri::command]
fn get_state(shared: State<'_, Arc<Shared>>) -> poe_log::GameState {
    shared.game.lock().unwrap().clone()
}

#[tauri::command]
fn get_log_path(shared: State<'_, Arc<Shared>>) -> Option<String> {
    shared
        .log_path
        .lock()
        .unwrap()
        .as_ref()
        .map(|p| p.display().to_string())
}

/// Imports a build for the planner from a PoB code or share link.
#[tauri::command]
async fn import_build(input: String) -> Result<pob::Build, String> {
    tauri::async_runtime::spawn_blocking(move || planner::load(&input))
        .await
        .map_err(|e| e.to_string())?
}

/// Build Planner files found in the game's Documents folder.
#[tauri::command]
fn list_build_files(app: tauri::AppHandle) -> Vec<planner::BuildFileEntry> {
    planner::list_build_files(&app)
}

#[tauri::command]
fn read_build_file(app: tauri::AppHandle, name: String) -> Result<String, String> {
    planner::read_build_file(&app, &name)
}

fn pob_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    pob_engine::pob_dir(app.path().resource_dir().ok()).ok_or_else(|| "Path of Building isn't bundled with this build".to_string())
}

/// Builds your character in Path of Building (class, level, tree, gear, skill) and returns its stats.
#[tauri::command]
async fn pob_setup(app: tauri::AppHandle, character: serde_json::Value) -> Result<serde_json::Value, String> {
    let dir = pob_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || app.state::<pob_engine::Pob>().setup(&dir, character))
        .await
        .map_err(|e| e.to_string())?
}

/// Path of Building's stats with `raw` in `slot` instead of what you wear, next to the current ones.
#[tauri::command]
async fn pob_compare(app: tauri::AppHandle, slot: String, raw: String) -> Result<serde_json::Value, String> {
    let dir = pob_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || app.state::<pob_engine::Pob>().compare(&dir, &slot, &raw))
        .await
        .map_err(|e| e.to_string())?
}

/// Path of Building's clear and boss DPS for each skill on your character.
#[tauri::command]
async fn pob_rate(app: tauri::AppHandle, skills: Vec<String>) -> Result<serde_json::Value, String> {
    let dir = pob_dir(&app)?;
    tauri::async_runtime::spawn_blocking(move || app.state::<pob_engine::Pob>().rate(&dir, &skills))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn install_update(app: tauri::AppHandle) {
    updates::check(app, true);
}

/// Alterna entre modo juego (los clics pasan al juego) y modo edición.
pub fn toggle_interactive(app: &tauri::AppHandle) {
    let shared = app.state::<Arc<Shared>>();
    let mut interactive = shared.interactive.lock().unwrap();
    *interactive = !*interactive;
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(!*interactive);
    }
    let _ = app.emit("interactive-changed", *interactive);
}

/// Muestra u oculta el overlay.
pub fn toggle_visible(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        if win.is_visible().unwrap_or(true) {
            let _ = win.hide();
        } else {
            let _ = win.show();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared = Arc::new(Shared::default());
    let toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyE);
    // Ctrl+Alt+B switches between the campaign guide and the build planner.
    let switch_view = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyB);
    let hide = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyO);

    tauri::Builder::default()
        // Una sola copia: si ya hay una abierta, la mostramos en vez de abrir otra.
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if ev.state() != ShortcutState::Pressed {
                        return;
                    }
                    if sc == &toggle {
                        toggle_interactive(app);
                    } else if sc == &switch_view {
                        let _ = app.emit("switch-view", ());
                    } else if sc == &hide {
                        toggle_visible(app);
                    }
                })
                .build(),
        )
        .manage(shared.clone())
        .manage(pob_engine::Pob::default())
        .setup(move |app| {
            // Si otro programa (o una copia antigua del overlay) ya usa el atajo,
            // seguimos sin él en vez de cerrar la app al arrancar.
            for sc in [toggle, switch_view, hide] {
                if let Err(e) = app.global_shortcut().register(sc) {
                    eprintln!("no se pudo registrar el atajo {sc:?}: {e}");
                }
            }
            if let Some(win) = app.get_webview_window("main") {
                // Arranca en modo juego: transparente a los clics.
                win.set_ignore_cursor_events(true)?;
            }
            tray::build(app.handle())?;
            watcher::spawn(app.handle().clone(), shared.clone());
            clipboard::spawn(app.handle().clone());
            updates::check(app.handle().clone(), false);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_state, get_log_path, import_build, list_build_files, read_build_file, pob_setup, pob_compare, pob_rate, quit, install_update])
        .run(tauri::generate_context!())
        .expect("failed to start ExileAssistant");
}
