//! Folders of agent chats in the system's temp folder: one to work in when the user chose none, and
//! a scratchpad.
use std::{
    collections::HashSet,
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::Mutex,
};

use serde::Serialize;
use tauri::{AppHandle, Manager, State};

use crate::snapshot::check_id;

/// Folders of private chats, which go away with the app.
#[derive(Default)]
pub struct PrivateTemp(Mutex<HashSet<PathBuf>>);

#[derive(Serialize, Debug, PartialEq)]
pub struct ChatTemp {
    folder: String,
    scratchpad: String,
}

fn locate(id: &str) -> Result<PathBuf, String> {
    check_id(id)?;
    Ok(std::env::temp_dir().join(format!("simplellm-{id}")))
}

/// On Linux the temp folder is shared, so only the user can open the new one.
fn create(dir: &Path) -> std::io::Result<()> {
    let mut builder = fs::DirBuilder::new();
    builder.recursive(true);
    #[cfg(unix)]
    std::os::unix::fs::DirBuilderExt::mode(&mut builder, 0o700);
    builder.create(dir)
}

fn open(dir: &Path) -> Result<ChatTemp, String> {
    let sub = |name: &str| {
        let path = dir.join(name);
        create(&path)
            .map(|()| path.to_string_lossy().into_owned())
            .map_err(|e| format!("Could not create a temporary folder: {e}"))
    };
    Ok(ChatTemp {
        folder: sub("files")?,
        scratchpad: sub("scratchpad")?,
    })
}

fn delete(dir: &Path) -> Result<(), String> {
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

/// Creates the folders when they are missing: the system may have cleaned them up.
#[tauri::command(async)]
pub fn temp_open(
    private_temp: State<'_, PrivateTemp>,
    id: String,
    private: bool,
) -> Result<ChatTemp, String> {
    let dir = locate(&id)?;
    if private {
        private_temp.0.lock().unwrap().insert(dir.clone());
    }
    open(&dir)
}

#[tauri::command(async)]
pub fn temp_delete(id: String) -> Result<(), String> {
    delete(&locate(&id)?)
}

pub fn delete_private(app: &AppHandle) {
    for dir in app.state::<PrivateTemp>().0.lock().unwrap().drain() {
        let _ = delete(&dir);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_files_until_the_chat_is_deleted() {
        let dir = locate(&format!("test-{}", std::process::id())).unwrap();
        let temp = open(&dir).unwrap();
        let file = Path::new(&temp.folder).join("a.txt");
        fs::write(&file, "hi").unwrap();
        assert_eq!(open(&dir).unwrap(), temp);
        assert!(file.exists() && Path::new(&temp.scratchpad).is_dir());
        delete(&dir).unwrap();
        assert!(!dir.exists());
        delete(&dir).unwrap();
        assert!(locate("../x").is_err() && locate("").is_err());
    }
}
