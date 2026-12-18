//! Per-chat checkpoints in a separate git dir whose work tree is the agent folder, so the
//! project's own repository is never touched. Respects the project's .gitignore.
use std::{
    fs,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};

use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::workspace;

const GIT_TIMEOUT: Duration = Duration::from_secs(30);

fn git_dir(base: &Path, id: &str) -> Result<PathBuf, String> {
    let safe = !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !safe {
        return Err("Invalid chat ID".into());
    }
    Ok(base.join("snapshots").join(id))
}

fn check_tree(hash: &str) -> Result<(), String> {
    let hex = matches!(hash.len(), 40 | 64) && hash.chars().all(|c| c.is_ascii_hexdigit());
    if hex {
        Ok(())
    } else {
        Err("Invalid snapshot".into())
    }
}

async fn git(dir: &Path, root: &Path, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("--git-dir")
        .arg(dir)
        .arg("--work-tree")
        .arg(root)
        .args(args)
        .current_dir(root)
        .stdin(Stdio::null())
        .kill_on_drop(true);
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    let out = tokio::time::timeout(GIT_TIMEOUT, cmd.output())
        .await
        .map_err(|_| "Snapshot timed out".to_string())?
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

pub async fn changes(dir: &Path, root: &Path, from: &str) -> Result<Vec<String>, String> {
    check_tree(from)?;
    let to = track(dir, root).await?;
    let out = git(
        dir,
        root,
        &["diff", "--name-only", "--no-renames", "-z", from, &to],
    )
    .await?;
    Ok(out
        .split('\0')
        .filter(|p| !p.is_empty())
        .map(String::from)
        .collect())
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

fn paths(app: &AppHandle, id: &str, root: &str) -> Result<(PathBuf, PathBuf), String> {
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
) -> Result<Vec<String>, String> {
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

#[tauri::command]
pub fn snapshot_delete(app: AppHandle, id: String) -> Result<(), String> {
    let base = app.path().app_data_dir().map_err(|e| e.to_string())?;
    match fs::remove_dir_all(git_dir(&base, &id)?) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.to_string()),
    }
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

        let mut changed = changes(&dir, &root, &before).await.unwrap();
        changed.sort();
        assert_eq!(changed, vec!["gone.txt", "new.txt", "src/a.txt"]);

        revert(&dir, &root, &before, &changed).await.unwrap();
        assert_eq!(fs::read_to_string(root.join("src/a.txt")).unwrap(), "one");
        assert_eq!(
            fs::read_to_string(root.join("gone.txt")).unwrap(),
            "keep me"
        );
        assert!(!root.join("new.txt").exists());
        assert!(changes(&dir, &root, &before).await.unwrap().is_empty());
    }

    #[test]
    fn rejects_unsafe_ids_and_hashes() {
        assert!(git_dir(Path::new("/x"), "../etc").is_err());
        assert!(git_dir(Path::new("/x"), "").is_err());
        assert!(check_tree("--help").is_err());
        assert!(check_tree(&"a".repeat(40)).is_ok());
    }
}
