//! Changed files and their patches: of a repository since its last commit, or of a folder between
//! two checkpoints of a chat.
use std::{
    fs,
    io::ErrorKind,
    path::{Path, PathBuf},
    sync::atomic::{AtomicU32, Ordering},
};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};
use tokio::process::Command;

use crate::snapshot;

/// Files above the threshold count as binary, so a patch stays small enough to show.
/// fsmonitor is off because it runs a program named in the repository's own config.
const DIFF: [&str; 11] = [
    "-c",
    "core.bigFileThreshold=1m",
    "-c",
    "core.fsmonitor=false",
    "--literal-pathspecs",
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-renames",
    "--no-color",
    "--relative",
];
const COUNTS: [&str; 2] = ["--numstat", "-z"];
const EVERYTHING: &str = ".";

/// A binary file has no line counts.
#[derive(Serialize, Debug, PartialEq)]
pub struct FileChange {
    pub path: String,
    added: Option<u32>,
    removed: Option<u32>,
}

/// Checkpoints of a chat to compare. Without `to`, the folder as it is now.
#[derive(Deserialize)]
pub struct Trees {
    id: String,
    from: String,
    to: Option<String>,
}

fn parse_counts(out: &str) -> Vec<FileChange> {
    out.split('\0')
        .filter_map(|entry| {
            let mut fields = entry.splitn(3, '\t');
            Some(FileChange {
                added: fields.next()?.parse().ok(),
                removed: fields.next()?.parse().ok(),
                path: fields.next()?.into(),
            })
        })
        .collect()
}

/// A copy of the repository's index, so that new files can be marked without touching the original.
struct IndexCopy(PathBuf);

impl IndexCopy {
    async fn new(cache: &Path, root: &Path) -> Result<Self, String> {
        static NEXT: AtomicU32 = AtomicU32::new(0);
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        fs::create_dir_all(cache).map_err(|e| e.to_string())?;
        let copy = Self(cache.join(format!("index-{}-{id}", std::process::id())));
        let index = git(root, None, &["rev-parse", "--git-path", "index"]).await?;
        match fs::copy(root.join(index.trim_end()), &copy.0) {
            Err(e) if e.kind() != ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(copy),
        }
    }
}

impl Drop for IndexCopy {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.0);
    }
}

async fn git(root: &Path, index: Option<&IndexCopy>, args: &[&str]) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.args(args);
    if let Some(IndexCopy(path)) = index {
        cmd.env("GIT_INDEX_FILE", path);
    }
    snapshot::run_git(cmd, root).await
}

/// Compares `path` in the working tree, new files included, with the last commit.
async fn since_commit(
    cache: &Path,
    root: &Path,
    options: &[&str],
    path: &str,
) -> Result<String, String> {
    let index = IndexCopy::new(cache, root).await?;
    let mark_new = [
        "-c",
        "core.fsmonitor=false",
        "--literal-pathspecs",
        "add",
        "--intent-to-add",
        "--",
        path,
    ];
    // Fails for a file whose removal is staged, which the comparison below still finds.
    let _ = git(root, Some(&index), &mark_new).await;
    let base = match git(root, None, &["rev-parse", "--verify", "--quiet", "HEAD"]).await {
        Ok(commit) => commit,
        Err(_) => git(root, None, &["hash-object", "-t", "tree", "--stdin"]).await?,
    };
    let args = [&DIFF, options, &[base.trim(), "--", path]].concat();
    git(root, Some(&index), &args).await
}

async fn between(
    dir: &Path,
    root: &Path,
    from: &str,
    to: Option<&str>,
    options: &[&str],
    path: &str,
) -> Result<String, String> {
    let trees: Vec<&str> = std::iter::once(from).chain(to).collect();
    for tree in &trees {
        snapshot::check_tree(tree)?;
    }
    let args = [&DIFF, options, &trees, &["--", path]].concat();
    snapshot::git(dir, root, &args).await
}

pub async fn changed_files(
    dir: &Path,
    root: &Path,
    from: &str,
    to: &str,
) -> Result<Vec<FileChange>, String> {
    let out = between(dir, root, from, Some(to), &COUNTS, EVERYTHING).await?;
    Ok(parse_counts(&out))
}

async fn diff(
    app: &AppHandle,
    root: &str,
    trees: Option<&Trees>,
    options: &[&str],
    path: &str,
) -> Result<String, String> {
    let Some(Trees { id, from, to }) = trees else {
        let cache = app.path().app_cache_dir().map_err(|e| e.to_string())?;
        return since_commit(&cache, Path::new(root), options, path).await;
    };
    let (dir, root) = snapshot::paths(app, id, root)?;
    if !dir.join("HEAD").exists() {
        return Err("Checkpoint not found".into());
    }
    if to.is_none() && path == EVERYTHING {
        snapshot::track(&dir, &root).await?;
    }
    between(&dir, &root, from, to.as_deref(), options, path).await
}

#[tauri::command]
pub async fn diff_files(
    app: AppHandle,
    root: String,
    trees: Option<Trees>,
) -> Result<Vec<FileChange>, String> {
    let out = diff(&app, &root, trees.as_ref(), &COUNTS, EVERYTHING).await?;
    Ok(parse_counts(&out))
}

#[tauri::command]
pub async fn diff_patch(
    app: AppHandle,
    root: String,
    trees: Option<Trees>,
    path: String,
) -> Result<String, String> {
    diff(&app, &root, trees.as_ref(), &[], &path).await
}

/// The branch of the repository a folder is in, the short commit when it has none checked out, or
/// nothing outside a repository.
#[tauri::command]
pub async fn git_branch(root: String) -> Option<String> {
    let root = Path::new(&root);
    let branch = git(root, None, &["branch", "--show-current"]).await.ok()?;
    let name = match branch.trim() {
        "" => git(root, None, &["rev-parse", "--short", "HEAD"])
            .await
            .ok()?,
        _ => branch,
    };
    Some(name.trim().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn change(path: &str, added: u32, removed: u32) -> FileChange {
        FileChange {
            path: path.into(),
            added: Some(added),
            removed: Some(removed),
        }
    }

    #[tokio::test]
    async fn compares_a_repository_with_its_last_commit() {
        let base = std::env::temp_dir().join(format!("simplellm-diff-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let (cache, root) = (base.join("cache"), base.join("work"));
        fs::create_dir_all(root.join("sub")).unwrap();
        let run = async |args: &[&str]| git(&root, None, args).await.unwrap();
        let files = async |dir: &Path| {
            let out = since_commit(&cache, dir, &COUNTS, EVERYTHING).await;
            parse_counts(&out.unwrap())
        };

        run(&["init", "--quiet", "--initial-branch", "trunk"]).await;
        run(&["config", "core.autocrlf", "true"]).await;
        fs::write(root.join("a.txt"), "one\r\ntwo\r\n").unwrap();
        fs::write(root.join("staged.txt"), "x\n").unwrap();
        fs::write(root.join("sub/gone.txt"), "x\n").unwrap();
        assert_eq!(files(&root).await.len(), 3);

        run(&["add", "."]).await;
        let identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
        run(&[&identity[..], &["commit", "--quiet", "-m", "x"]].concat()).await;
        assert!(files(&root).await.is_empty());

        fs::write(root.join("a.txt"), "one\r\nthree\r\n").unwrap();
        fs::write(root.join("sub/[new].txt"), "1\n2\n").unwrap();
        fs::write(root.join("huge.txt"), "x\n".repeat(1024 * 1024)).unwrap();
        fs::remove_file(root.join("sub/gone.txt")).unwrap();
        run(&["rm", "--quiet", "staged.txt"]).await;
        let status = run(&["status", "--porcelain"]).await;

        let changed = files(&root).await;
        let huge = FileChange {
            path: "huge.txt".into(),
            added: None,
            removed: None,
        };
        for expected in [
            change("a.txt", 1, 1),
            change("staged.txt", 0, 1),
            change("sub/[new].txt", 2, 0),
            change("sub/gone.txt", 0, 1),
            huge,
        ] {
            assert!(changed.contains(&expected), "{expected:?} in {changed:?}");
        }
        assert_eq!(changed.len(), 5);
        assert_eq!(
            files(&root.join("sub")).await,
            vec![change("[new].txt", 2, 0), change("gone.txt", 0, 1)]
        );

        let patch = async |path: &str| since_commit(&cache, &root, &[], path).await.unwrap();
        assert!(patch("sub/[new].txt").await.contains("\n+1\n+2"));
        assert!(patch("staged.txt").await.contains("\n-x"));
        assert!(!patch("a.txt").await.contains("[new]"));

        assert_eq!(run(&["status", "--porcelain"]).await, status);
        assert_eq!(fs::read_dir(&cache).unwrap().count(), 0);
        let folder = |path: &Path| path.to_string_lossy().into_owned();
        assert_eq!(git_branch(folder(&root)).await.as_deref(), Some("trunk"));
        assert_eq!(git_branch(folder(&base.join("missing"))).await, None);
    }
}
