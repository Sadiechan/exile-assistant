use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Clone, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum UpdateStatus {
    UpToDate,
    Available { version: String },
    Installing { version: String },
    Error { message: String },
}

/// Busca una versión nueva en GitHub Releases. Con `install`, la descarga,
/// la instala y reinicia la app; sin él, solo avisa al overlay.
pub fn check(app: AppHandle, install: bool) {
    tauri::async_runtime::spawn(async move {
        let status = match run(&app, install).await {
            Ok(s) => s,
            // La comprobación automática al arrancar falla en silencio (sin red, etc.).
            Err(_) if !install => return,
            Err(e) => UpdateStatus::Error {
                message: e.to_string(),
            },
        };
        let _ = app.emit("update-status", status);
    });
}

async fn run(app: &AppHandle, install: bool) -> tauri_plugin_updater::Result<UpdateStatus> {
    let Some(update) = app.updater()?.check().await? else {
        return Ok(UpdateStatus::UpToDate);
    };
    let version = update.version.clone();
    if !install {
        return Ok(UpdateStatus::Available { version });
    }
    let _ = app.emit(
        "update-status",
        UpdateStatus::Installing {
            version: version.clone(),
        },
    );
    update.download_and_install(|_, _| {}, || {}).await?;
    app.restart();
}
