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
                    } else if sc == &hide {
                        toggle_visible(app);
                    }
                })
                .build(),
        )
        .manage(shared.clone())
        .setup(move |app| {
            // Si otro programa (o una copia antigua del overlay) ya usa el atajo,
            // seguimos sin él en vez de cerrar la app al arrancar.
            for sc in [toggle, hide] {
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
            updates::check(app.handle().clone(), false);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_state, get_log_path, quit, install_update])
        .run(tauri::generate_context!())
        .expect("failed to start ExileAssistant");
}
