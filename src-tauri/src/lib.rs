mod diff;
mod plugin_data;
mod process;
mod program;
mod skills;
mod snapshot;
mod temp;
mod views;
mod workspace;

use keyring::{Entry, Error};
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

const SERVICE: &str = "dev.simplellm.app";

fn entry(name: &str) -> keyring::Result<Entry> {
    Entry::new(SERVICE, name)
}

#[tauri::command]
fn secret_set(name: String, value: String) -> Result<(), String> {
    entry(&name)
        .and_then(|entry| entry.set_password(&value))
        .map_err(|e| match e {
            Error::NoDefaultStore => "Keyring unavailable".into(),
            _ => e.to_string(),
        })
}

#[tauri::command]
fn secret_get(name: String) -> Result<Option<String>, String> {
    match entry(&name).and_then(|entry| entry.get_password()) {
        Ok(v) => Ok(Some(v)),
        Err(Error::NoEntry | Error::NoDefaultStore) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn secret_delete(name: String) -> Result<(), String> {
    match entry(&name).and_then(|entry| entry.delete_credential()) {
        Ok(()) | Err(Error::NoEntry | Error::NoDefaultStore) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
fn restart(app: tauri::AppHandle) {
    app.request_restart();
}

fn migrations() -> Vec<Migration> {
    vec![
        Migration {
            version: 1,
            description: "init",
            sql: include_str!("../migrations/001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "detach_deleted_characters",
            sql: include_str!("../migrations/002_detach_deleted_characters.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "provider_model_id",
            sql: include_str!("../migrations/003_provider_model_id.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "pinned_conversations",
            sql: include_str!("../migrations/004_pinned_conversations.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "workspaces_projects",
            sql: include_str!("../migrations/005_workspaces_projects.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "agent_mode",
            sql: include_str!("../migrations/006_agent_mode.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "plugin_grants",
            sql: include_str!("../migrations/007_plugin_grants.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "plugin_modes",
            sql: include_str!("../migrations/008_plugin_modes.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 9,
            description: "project_folders",
            sql: include_str!("../migrations/009_project_folders.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "search_on_by_default",
            sql: include_str!("../migrations/010_search_on_by_default.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "provider_defaults",
            sql: include_str!("../migrations/011_provider_defaults.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 12,
            description: "model_context_limits",
            sql: include_str!("../migrations/012_model_context_limits.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 13,
            description: "auto_compact",
            sql: include_str!("../migrations/013_auto_compact.sql"),
            kind: MigrationKind::Up,
        },
    ]
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:simplellm.db", migrations())
                .build(),
        )
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(process::Procs::default())
        .manage(program::Programs::default())
        .manage(views::Views::default())
        .manage(temp::PrivateTemp::default())
        .register_uri_scheme_protocol(views::SCHEME, views::serve)
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            secret_set,
            secret_get,
            secret_delete,
            restart,
            workspace::ws_read,
            workspace::ws_write,
            workspace::ws_list,
            workspace::ws_glob,
            workspace::ws_grep,
            workspace::ws_find,
            workspace::ws_bytes,
            process::proc_run,
            process::proc_kill,
            program::program_start,
            program::program_write,
            program::program_stop,
            skills::skill_files,
            plugin_data::plugin_data_read,
            plugin_data::plugin_data_write,
            plugin_data::plugin_data_delete,
            plugin_data::plugin_skills,
            plugin_data::session_list,
            plugin_data::session_search,
            diff::diff_files,
            diff::diff_patch,
            diff::git_branch,
            snapshot::snapshot_track,
            snapshot::snapshot_changes,
            snapshot::snapshot_revert,
            snapshot::snapshot_delete,
            temp::temp_open,
            temp::temp_delete,
            temp::temp_delete_private,
            views::view_set
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                app.state::<program::Programs>().stop_all();
                temp::temp_delete_private(app.clone());
            }
        });
}
