//! Per-chat checkpoints in a separate git dir per agent folder, whose work tree is that folder, so
//! the project's own repository is never touched. Respects the project's .gitignore.
use std::{
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use serde::Serialize;
use tauri::{AppHandle, Manager};
use tokio::{process::Command, sync::Mutex};

use crate::{
    diff::{FileChange, changed_files},
    workspace,
};

const GIT_TIMEOUT: Duration = Duration::from_secs(30);

/// Git refuses to write an index another process is writing, which would lose a run's checkpoint.
static GIT_LOCK: Mutex<()> = Mutex::const_new(());

/// What changed since a checkpoint, and the checkpoint of the state after it.
#[derive(Serialize)]
pub struct Changes {
    tree: String,
    files: Vec<FileChange>,
}

/// Chat ids can come from a backup, so they must be safe as a folder name.
pub(crate) fn check_id(id: &str) -> Result<(), String> {
    let safe = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if safe {
        Ok(())
    } else {
        Err("Invalid chat ID".into())
    }
}

fn git_dir(base: &Path, id: &str) -> Result<PathBuf, String> {
    check_id(id)?;
    Ok(base.join("snapshots").join(id))
}

pub(crate) fn check_tree(hash: &str) -> Result<(), String> {
    let hex = matches!(hash.len(), 40 | 64) && hash.chars().all(|c| c.is_ascii_hexdigit());
    if hex {
        Ok(())
    } else {
        Err("Invalid snapshot".into())
    }
}

pub(crate) async fn git(dir: &Path, root: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("--git-dir")
        .arg(dir)
        .arg("--work-tree")
        .arg(root)
        .args(args);
    let _guard = GIT_LOCK.lock().await;
    run_git(cmd, root).await
}

pub(crate) async fn run_git(mut cmd: Command, root: &Path) -> Result<String, String> {
    cmd.current_dir(root)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let out = tokio::time::timeout(GIT_TIMEOUT, cmd.output())
        .await
        .map_err(|_| "Git timed out".to_string())?
        .map_err(|e| format!("git: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

pub async fn track(dir: &Path, root: &Path) -> Result<String, String> {
    if !dir.join("HEAD").exists() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        git(dir, root, &["init", "--quiet"]).await?;
        git(dir, root, &["config", "core.autocrlf", "false"]).await?;
    }
    git(dir, root, &["add", "--all", "."]).await?;
    Ok(git(dir, root, &["write-tree"]).await?.trim().to_string())
}

pub async fn changes(dir: &Path, root: &Path, from: &str) -> Result<Changes, String> {
    check_tree(from)?;
    let tree = track(dir, root).await?;
    let files = changed_files(dir, root, from, &tree).await?;
    Ok(Changes { tree, files })
}

pub async fn revert(dir: &Path, root: &Path, from: &str, files: &[String]) -> Result<(), String> {
    check_tree(from)?;
    for file in files {
        let existed = !git(dir, root, &["ls-tree", "--name-only", from, "--", file])
            .await?
            .trim()
            .is_empty();
        if existed {
            git(dir, root, &["checkout", from, "--", file]).await?;
        } else {
            let path = workspace::resolve(root, file)?;
            match fs::remove_file(&path) {
                Ok(()) => {}
                Err(e) if e.kind() == std::io::ErrorKind::NotFound => {}
                Err(e) => return Err(e.to_string()),
            }
        }
    }
    Ok(())
}

pub(crate) fn paths(app: &AppHandle, id: &str, root: &str) -> Result<(PathBuf, PathBuf), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let root = Path::new(root)
        .canonicalize()
        .map_err(|_| "Folder not found".to_string())?;
    Ok((git_dir(&base, id)?, root))
}

#[tauri::command]
pub async fn snapshot_track(app: AppHandle, id: String, root: String) -> Result<String, String> {
    let (dir, root) = paths(&app, &id, &root)?;
    track(&dir, &root).await
}

#[tauri::command]
pub async fn snapshot_changes(
    app: AppHandle,
    id: String,
    root: String,
    from: String,
) -> Result<Changes, String> {
    let (dir, root) = paths(&app, &id, &root)?;
    changes(&dir, &root, &from).await
}

#[tauri::command]
pub async fn snapshot_revert(
    app: AppHandle,
    id: String,
    root: String,
    from: String,
    files: Vec<String>,
) -> Result<(), String> {
    let (dir, root) = paths(&app, &id, &root)?;
    revert(&dir, &root, &from, &files).await
}

/// Removes the checkpoints of a chat: `id` for its first folder and `id-1`, `id-2`… for the others.
fn delete(base: &Path, id: &str) -> Result<(), String> {
    git_dir(base, id)?;
    let Ok(entries) = fs::read_dir(base.join("snapshots")) else {
        return Ok(());
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let rest = name.to_str().and_then(|n| n.strip_prefix(id));
        if rest.is_some_and(|r| r.is_empty() || r.starts_with('-')) {
            fs::remove_dir_all(entry.path()).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn snapshot_delete(app: AppHandle, id: String) -> Result<(), String> {
    delete(&app.path().app_data_dir().map_err(|e| e.to_string())?, &id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn reverts_edits_additions_and_deletions() {
        let base = std::env::temp_dir().join(format!("simplellm-snap-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let root = base.join("work");
        fs::create_dir_all(root.join("src")).unwrap();
        let root = root.canonicalize().unwrap();
        fs::write(root.join("src/a.txt"), "one").unwrap();
        fs::write(root.join("gone.txt"), "keep me").unwrap();
        fs::write(root.join(".gitignore"), "ignored.txt\n").unwrap();
        let dir = git_dir(&base, "chat-1").unwrap();

        let before = track(&dir, &root).await.unwrap();
        fs::write(root.join("src/a.txt"), "two").unwrap();
        fs::write(root.join("new.txt"), "new").unwrap();
        fs::write(root.join("ignored.txt"), "x").unwrap();
        fs::remove_file(root.join("gone.txt")).unwrap();

        let after = changes(&dir, &root, &before).await.unwrap();
        let mut changed: Vec<String> = after.files.into_iter().map(|f| f.path).collect();
        changed.sort();
        assert_eq!(changed, vec!["gone.txt", "new.txt", "src/a.txt"]);

        revert(&dir, &root, &before, &changed).await.unwrap();
        assert_eq!(fs::read_to_string(root.join("src/a.txt")).unwrap(), "one");
        assert_eq!(
            fs::read_to_string(root.join("gone.txt")).unwrap(),
            "keep me"
        );
        assert!(!root.join("new.txt").exists());
        let reverted = changes(&dir, &root, &before).await.unwrap();
        assert!(reverted.files.is_empty());

        let files = changed_files(&dir, &root, &before, &after.tree).await;
        assert_eq!(files.unwrap().len(), 3);
    }

    #[test]
    fn deletes_every_folder_of_one_chat() {
        let base = std::env::temp_dir().join(format!("simplellm-del-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        for id in ["chat1", "chat1-1", "chat10"] {
            fs::create_dir_all(git_dir(&base, id).unwrap()).unwrap();
        }
        delete(&base, "chat1").unwrap();
        assert!(!git_dir(&base, "chat1").unwrap().exists());
        assert!(!git_dir(&base, "chat1-1").unwrap().exists());
        assert!(git_dir(&base, "chat10").unwrap().exists());
        assert!(delete(&base, "").is_err());
    }

    #[test]
    fn rejects_unsafe_ids_and_hashes() {
        assert!(git_dir(Path::new("/x"), "../etc").is_err());
        assert!(git_dir(Path::new("/x"), "").is_err());
        assert!(check_tree("--help").is_err());
        assert!(check_tree(&"a".repeat(40)).is_ok());
    }
}
