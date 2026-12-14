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

/// Alterna entre modo juego (los clics pasan al juego) y modo edición.
fn toggle_interactive(app: &tauri::AppHandle) {
    let shared = app.state::<Arc<Shared>>();
    let mut interactive = shared.interactive.lock().unwrap();
    *interactive = !*interactive;
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.set_ignore_cursor_events(!*interactive);
    }
    let _ = app.emit("interactive-changed", *interactive);
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let shared = Arc::new(Shared::default());
    // Atajo por defecto: Ctrl+Alt+E. Se hará configurable en los ajustes.
    let toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyE);

    tauri::Builder::default()
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(move |app, sc, ev| {
                    if sc == &toggle && ev.state() == ShortcutState::Pressed {
                        toggle_interactive(app);
                    }
                })
                .build(),
        )
        .manage(shared.clone())
        .setup(move |app| {
            app.global_shortcut().register(toggle)?;
            if let Some(win) = app.get_webview_window("main") {
                // Arranca en modo juego: transparente a los clics.
                win.set_ignore_cursor_events(true)?;
            }
            watcher::spawn(app.handle().clone(), shared.clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_state, get_log_path])
        .run(tauri::generate_context!())
        .expect("error al arrancar ExileAssistant");
}
