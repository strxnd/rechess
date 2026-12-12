mod engine;
mod network;
mod snapshot;

use std::{path::PathBuf, sync::Mutex};
use tauri::{Emitter, Manager};
use tauri_plugin_fs::FsExt;
use tauri_plugin_sql::{Migration, MigrationKind};
use tauri_plugin_window_state::StateFlags;

#[derive(Default)]
struct Incoming(Mutex<Vec<PathBuf>>);
fn accept_files(app: &tauri::AppHandle, files: impl Iterator<Item = PathBuf>) {
    let state = app.state::<Incoming>();
    let Ok(mut queue) = state.0.lock() else {
        return;
    };
    for file in files {
        if file
            .extension()
            .is_some_and(|e| e.eq_ignore_ascii_case("pgn"))
            && file.is_file()
            && app.fs_scope().allow_file(&file).is_ok()
        {
            queue.push(file)
        }
    }
    if !queue.is_empty() {
        let _ = app.emit("open-games", ());
    }
}
#[tauri::command]
fn incoming(state: tauri::State<Incoming>) -> Vec<PathBuf> {
    state
        .0
        .lock()
        .map(|mut q| std::mem::take(&mut *q))
        .unwrap_or_default()
}

#[tauri::command]
async fn local_backup(app: tauri::AppHandle, data: String) -> Result<String, String> {
    let directory = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("backups");
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&directory).map_err(|e| e.to_string())?;
        let today = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map_err(|e| e.to_string())?
            .as_secs()
            / 86400;
        let path = directory.join(format!("rechess-{today}.json"));
        let temp = directory.join("backup.tmp");
        std::fs::write(&temp, data).map_err(|e| e.to_string())?;
        std::fs::rename(temp, &path).map_err(|e| e.to_string())?;
        let mut files: Vec<_> = std::fs::read_dir(&directory)
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|f| f.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .and_then(|s| {
                        s.strip_prefix("rechess-")?
                            .strip_suffix(".json")?
                            .parse::<u64>()
                            .ok()
                    })
                    .is_some()
            })
            .collect();
        files.sort();
        for old in files.iter().rev().skip(7) {
            let _ = std::fs::remove_file(old);
        }
        Ok(path.display().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn run() {
    let db = tauri_plugin_sql::Builder::default()
        .add_migrations(
            "sqlite:rechess.db",
            vec![
                Migration {
                    version: 1,
                    description: "Local game library and engine cache",
                    sql: include_str!("../migrations/001_library.sql"),
                    kind: MigrationKind::Up,
                },
                Migration {
                    version: snapshot::VERSION,
                    description: "Atomic backup restore",
                    sql: include_str!("../migrations/002_atomic_restore.sql"),
                    kind: MigrationKind::Up,
                },
            ],
        )
        .build();
    let app = tauri::Builder::default()
        .manage(Incoming::default())
        .manage(network::Network::default())
        .manage(engine::Engines::default())
        .plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
            accept_files(
                app,
                argv.into_iter()
                    .skip(1)
                    .map(|p| PathBuf::from(&cwd).join(p)),
            );
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::SIZE | StateFlags::POSITION | StateFlags::MAXIMIZED)
                .build(),
        )
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(db)
        .setup(|app| {
            accept_files(app.handle(), std::env::args_os().skip(1).map(PathBuf::from));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            engine::search,
            snapshot::safety_snapshot,
            engine::stop_search,
            engine::resources,
            engine::choose_resource,
            network::set_offline,
            network::cancel_import,
            network::fetch_games,
            incoming,
            local_backup
        ])
        .build(tauri::generate_context!())
        .expect("Could not start ReChess");
    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls, .. } = _event {
            accept_files(
                _app,
                urls.into_iter().filter_map(|url| url.to_file_path().ok()),
            );
        }
    });
}
