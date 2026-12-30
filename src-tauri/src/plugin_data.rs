//! Files of plugins in ~/.config/simplellm/plugins/<plugin id>: config, storage, skills, sessions.
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
};

use serde::Deserialize;
use tauri::{AppHandle, Manager};

use crate::skills::{self, SkillFile};

const SESSIONS: &str = "sessions";
const SESSION_EXT: &str = "jsonl";

#[derive(Deserialize)]
struct SavedMessage {
    #[serde(default)]
    variants: Vec<SavedVariant>,
}

#[derive(Deserialize)]
struct SavedVariant {
    #[serde(default)]
    content: String,
}

fn base(app: &AppHandle) -> Result<PathBuf, String> {
    let home = app.path().home_dir().map_err(|e| e.to_string())?;
    Ok(home.join(".config").join("simplellm").join("plugins"))
}

/// Chat ids can come from a backup, so a name can only be a plain file or folder name.
fn locate(base: &Path, path: &str) -> Result<PathBuf, String> {
    let plain = |name: &str| {
        !name.is_empty()
            && !name.starts_with('.')
            && !name.ends_with('.')
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
    };
    if !path.split('/').all(plain) {
        return Err(format!("Invalid plugin file: {path}"));
    }
    Ok(base.join(path))
}

fn read(base: &Path, path: &str) -> Result<Option<String>, String> {
    match fs::read_to_string(locate(base, path)?) {
        Ok(content) => Ok(Some(content)),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!("{path}: {e}")),
    }
}

/// Replaces the file in one step, so closing the app midway never leaves half of it.
fn write(base: &Path, path: &str, content: &str) -> Result<(), String> {
    let file = locate(base, path)?;
    let file = file.canonicalize().unwrap_or(file);
    let mut temp = file.clone().into_os_string();
    temp.push(".tmp");
    file.parent()
        .map_or(Ok(()), fs::create_dir_all)
        .and_then(|()| fs::write(&temp, content))
        .and_then(|()| fs::rename(&temp, &file))
        .map_err(|e| format!("{path}: {e}"))
}

fn delete(base: &Path, path: &str) -> Result<(), String> {
    match fs::remove_file(locate(base, path)?) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(format!("{path}: {e}")),
        _ => Ok(()),
    }
}

/// Every session as `<plugin id>/sessions/<chat id>.jsonl`.
fn sessions(base: &Path) -> Vec<String> {
    let names = |dir: PathBuf| {
        fs::read_dir(dir)
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|e| e.file_name().into_string().ok())
    };
    names(base.to_path_buf())
        .flat_map(|plugin| {
            names(base.join(&plugin).join(SESSIONS))
                .filter(|file| {
                    Path::new(file)
                        .extension()
                        .is_some_and(|e| e == SESSION_EXT)
                })
                .map(move |file| format!("{plugin}/{SESSIONS}/{file}"))
        })
        .collect()
}

/// IDs of the chats with a message containing `query`, case-insensitive for ASCII.
fn search(base: &Path, query: &str) -> Vec<String> {
    let query = query.to_ascii_lowercase();
    let matches = |line: &str| {
        serde_json::from_str::<SavedMessage>(line).is_ok_and(|m| {
            m.variants
                .iter()
                .any(|v| v.content.to_ascii_lowercase().contains(&query))
        })
    };
    sessions(base)
        .into_iter()
        .filter(|path| {
            fs::read_to_string(base.join(path)).is_ok_and(|text| text.lines().any(matches))
        })
        .filter_map(|path| Some(Path::new(&path).file_stem()?.to_str()?.to_owned()))
        .collect()
}

#[tauri::command(async)]
pub fn plugin_data_read(app: AppHandle, path: String) -> Result<Option<String>, String> {
    read(&base(&app)?, &path)
}

#[tauri::command(async)]
pub fn plugin_data_write(app: AppHandle, path: String, content: String) -> Result<(), String> {
    write(&base(&app)?, &path, &content)
}

#[tauri::command(async)]
pub fn plugin_data_delete(app: AppHandle, path: String) -> Result<(), String> {
    delete(&base(&app)?, &path)
}

#[tauri::command(async)]
pub fn plugin_skills(app: AppHandle, id: String) -> Result<Vec<SkillFile>, String> {
    Ok(skills::find(&locate(&base(&app)?, &id)?.join("skills")))
}

#[tauri::command(async)]
pub fn session_list(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(sessions(&base(&app)?))
}

#[tauri::command(async)]
pub fn session_search(app: AppHandle, query: String) -> Result<Vec<String>, String> {
    Ok(search(&base(&app)?, &query))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("simplellm-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn files_are_replaced_whole_and_stay_in_the_folder() {
        let base = temp("plugin-data");
        assert_eq!(read(&base, "a.b/config.json"), Ok(None));
        write(&base, "a.b/config.json", "one").unwrap();
        write(&base, "a.b/config.json", "two").unwrap();
        assert_eq!(read(&base, "a.b/config.json"), Ok(Some("two".into())));
        assert_eq!(fs::read_dir(base.join("a.b")).unwrap().count(), 1);
        delete(&base, "a.b/config.json").unwrap();
        delete(&base, "a.b/config.json").unwrap();
        assert_eq!(read(&base, "a.b/config.json"), Ok(None));
        for path in [
            "../x",
            "a/../../x",
            "/etc/x",
            "C:/x",
            "a\\x",
            "",
            "a//x",
            ".x",
            "a/x.",
        ] {
            assert!(write(&base, path, "x").is_err(), "{path}");
        }
        fs::remove_dir_all(&base).unwrap();
    }

    #[test]
    fn sessions_are_listed_and_searched_by_message_text() {
        let base = temp("plugin-sessions");
        assert!(sessions(&base).is_empty());
        let line = r#"{"id":"m1","variants":[{"content":"Fix the Login"}]}"#;
        write(&base, "p/sessions/c1.jsonl", &format!("{line}\n")).unwrap();
        write(&base, "p/config.json", "{}").unwrap();
        assert_eq!(sessions(&base), vec!["p/sessions/c1.jsonl"]);
        assert_eq!(search(&base, "the login"), vec!["c1"]);
        assert!(search(&base, "variants").is_empty());
        fs::remove_dir_all(&base).unwrap();
    }
}
