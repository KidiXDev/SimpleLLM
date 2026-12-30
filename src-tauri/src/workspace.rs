use std::{
    fs,
    path::{Component, Path, PathBuf},
    time::UNIX_EPOCH,
};

use globset::{GlobBuilder, GlobMatcher};
use ignore::{Walk, WalkBuilder};
use regex::Regex;
use serde::Serialize;

const MAX_READ_BYTES: u64 = 2 * 1024 * 1024;
const MAX_ENTRIES: usize = 500;
const MAX_MATCHES: usize = 200;
const MAX_FOUND: usize = 30;
const MAX_IMAGE_BYTES: u64 = 10 * 1024 * 1024;
const MAX_LINE_CHARS: usize = 300;

#[derive(Serialize)]
pub struct FileText {
    path: String,
    pub(crate) content: String,
    mtime: u64,
}

#[derive(Serialize)]
pub struct Stamp {
    path: String,
    mtime: u64,
}

#[derive(Serialize)]
pub struct Listing {
    entries: Vec<String>,
    truncated: bool,
}

#[derive(Serialize)]
pub struct GrepMatch {
    path: String,
    line: usize,
    text: String,
}

#[derive(Serialize)]
pub struct GrepResult {
    matches: Vec<GrepMatch>,
    truncated: bool,
}

fn outside() -> String {
    "Path is outside the agent folder".into()
}

fn canonical_root(root: &str) -> Result<PathBuf, String> {
    if root.is_empty() {
        return Err("No folder selected".into());
    }
    Path::new(root)
        .canonicalize()
        .map_err(|_| "Folder not found".into())
}

/// Resolves `path` inside `root`, rejecting `..` escapes and symlinks that lead out of it.
pub(crate) fn resolve(root: &Path, path: &str) -> Result<PathBuf, String> {
    let given = Path::new(path);
    let rel = if given.is_absolute() {
        given.strip_prefix(root).map_err(|_| outside())?
    } else {
        given
    };
    let mut out = root.to_path_buf();
    for c in rel.components() {
        match c {
            Component::Normal(p) => out.push(p),
            Component::CurDir => {}
            Component::ParentDir => {
                if out == root {
                    return Err(outside());
                }
                out.pop();
            }
            Component::RootDir | Component::Prefix(_) => return Err(outside()),
        }
    }
    // symlink_metadata, unlike exists(), sees dangling links, whose canonicalize then fails.
    let mut probe = out.as_path();
    while probe.symlink_metadata().is_err() {
        probe = probe.parent().ok_or_else(outside)?;
    }
    let real = probe.canonicalize().map_err(|_| outside())?;
    if !real.starts_with(root) {
        return Err(outside());
    }
    Ok(out)
}

fn relative(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    let text = rel
        .components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/");
    if text.is_empty() { ".".into() } else { text }
}

fn mtime(path: &Path) -> Result<u64, String> {
    let modified = fs::metadata(path)
        .and_then(|m| m.modified())
        .map_err(|e| e.to_string())?;
    Ok(modified
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0))
}

fn walker(dir: &Path, depth: Option<usize>) -> Walk {
    WalkBuilder::new(dir)
        .hidden(false)
        .max_depth(depth)
        .filter_entry(|e| e.file_name() != ".git")
        .build()
}

fn matcher(pattern: &str) -> Result<GlobMatcher, String> {
    GlobBuilder::new(pattern)
        .literal_separator(true)
        .build()
        .map(|g| g.compile_matcher())
        .map_err(|e| e.to_string())
}

pub fn read(root: &str, path: &str) -> Result<FileText, String> {
    let root = canonical_root(root)?;
    let file = resolve(&root, path)?;
    let meta = fs::metadata(&file).map_err(|_| format!("No such file: {path}"))?;
    if meta.is_dir() {
        return Err(format!("{path} is a folder"));
    }
    if meta.len() > MAX_READ_BYTES {
        return Err(format!("{path} is larger than 2 MB"));
    }
    let bytes = fs::read(&file).map_err(|e| e.to_string())?;
    let content = String::from_utf8(bytes).map_err(|_| format!("{path} is not a text file"))?;
    Ok(FileText {
        path: relative(&root, &file),
        content,
        mtime: mtime(&file)?,
    })
}

/// `expected_mtime` 0 means the file must not exist yet; otherwise it must be unchanged since read.
pub fn write(root: &str, path: &str, content: &str, expected_mtime: u64) -> Result<Stamp, String> {
    let root = canonical_root(root)?;
    let file = resolve(&root, path)?;
    let rel = relative(&root, &file);
    if rel == ".git" || rel.starts_with(".git/") {
        return Err("Writing inside .git is not allowed".into());
    }
    match (file.symlink_metadata().is_ok(), expected_mtime) {
        (true, 0) => return Err(format!("{rel} already exists. Read it first.")),
        (false, n) if n > 0 => return Err(format!("{rel} no longer exists")),
        (true, n) if mtime(&file)? != n => {
            return Err(format!("{rel} changed since it was read. Read it again."));
        }
        _ => {}
    }
    if let Some(parent) = file.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&file, content).map_err(|e| e.to_string())?;
    Ok(Stamp {
        path: rel,
        mtime: mtime(&file)?,
    })
}

pub fn list(root: &str, path: &str, depth: usize) -> Result<Listing, String> {
    let root = canonical_root(root)?;
    let dir = resolve(&root, path)?;
    let mut entries = Vec::new();
    for entry in walker(&dir, Some(depth.max(1))).flatten() {
        if entry.depth() == 0 {
            continue;
        }
        let is_dir = entry.file_type().is_some_and(|t| t.is_dir());
        let rel = relative(&root, entry.path());
        entries.push(if is_dir { format!("{rel}/") } else { rel });
    }
    entries.sort();
    let truncated = entries.len() > MAX_ENTRIES;
    entries.truncate(MAX_ENTRIES);
    Ok(Listing { entries, truncated })
}

pub fn glob(root: &str, pattern: &str) -> Result<Listing, String> {
    let root = canonical_root(root)?;
    let glob = matcher(pattern)?;
    let mut entries = Vec::new();
    let mut truncated = false;
    for entry in walker(&root, None).flatten() {
        if !entry.file_type().is_some_and(|t| t.is_file()) {
            continue;
        }
        let rel = relative(&root, entry.path());
        if !glob.is_match(&rel) {
            continue;
        }
        if entries.len() == MAX_ENTRIES {
            truncated = true;
            break;
        }
        entries.push(rel);
    }
    entries.sort();
    Ok(Listing { entries, truncated })
}

/// Files and folders whose path contains `query`, ignoring case. Names that start with it come
/// first, then names that contain it, then shorter paths.
pub fn find(root: &str, query: &str) -> Result<Vec<String>, String> {
    let root = canonical_root(root)?;
    let query = query.to_lowercase();
    let mut found = Vec::new();
    for entry in walker(&root, None).flatten() {
        if entry.depth() == 0 {
            continue;
        }
        let mut path = relative(&root, entry.path());
        let name = entry.file_name().to_string_lossy().to_lowercase();
        let rank = match name.find(&query) {
            Some(0) => 0,
            Some(_) => 1,
            None if path.to_lowercase().contains(&query) => 2,
            None => continue,
        };
        if entry.file_type().is_some_and(|t| t.is_dir()) {
            path.push('/');
        }
        found.push((rank, entry.depth(), path));
    }
    found.sort();
    found.truncate(MAX_FOUND);
    Ok(found.into_iter().map(|(_, _, path)| path).collect())
}

pub fn bytes(root: &str, path: &str) -> Result<Vec<u8>, String> {
    let file = resolve(&canonical_root(root)?, path)?;
    let meta = fs::metadata(&file).map_err(|_| format!("No such file: {path}"))?;
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(format!("{path} is larger than 10 MB"));
    }
    fs::read(&file).map_err(|e| e.to_string())
}

pub fn grep(root: &str, pattern: &str, glob: Option<&str>) -> Result<GrepResult, String> {
    let root = canonical_root(root)?;
    let regex = Regex::new(pattern).map_err(|e| e.to_string())?;
    let glob = glob.map(matcher).transpose()?;
    let mut matches = Vec::new();
    for entry in walker(&root, None).flatten() {
        let small_file = entry
            .metadata()
            .is_ok_and(|m| m.is_file() && m.len() <= MAX_READ_BYTES);
        if !small_file {
            continue;
        }
        let rel = relative(&root, entry.path());
        if glob.as_ref().is_some_and(|g| !g.is_match(&rel)) {
            continue;
        }
        let Ok(text) = fs::read_to_string(entry.path()) else {
            continue;
        };
        for (i, line) in text.lines().enumerate() {
            if !regex.is_match(line) {
                continue;
            }
            if matches.len() == MAX_MATCHES {
                return Ok(GrepResult {
                    matches,
                    truncated: true,
                });
            }
            matches.push(GrepMatch {
                path: rel.clone(),
                line: i + 1,
                text: line.chars().take(MAX_LINE_CHARS).collect(),
            });
        }
    }
    Ok(GrepResult {
        matches,
        truncated: false,
    })
}

#[tauri::command]
pub fn ws_read(root: String, path: String) -> Result<FileText, String> {
    read(&root, &path)
}

#[tauri::command]
pub fn ws_write(
    root: String,
    path: String,
    content: String,
    expected_mtime: u64,
) -> Result<Stamp, String> {
    write(&root, &path, &content, expected_mtime)
}

#[tauri::command]
pub fn ws_list(root: String, path: String, depth: usize) -> Result<Listing, String> {
    list(&root, &path, depth)
}

#[tauri::command]
pub fn ws_glob(root: String, pattern: String) -> Result<Listing, String> {
    glob(&root, &pattern)
}

#[tauri::command]
pub fn ws_grep(root: String, pattern: String, glob: Option<String>) -> Result<GrepResult, String> {
    grep(&root, &pattern, glob.as_deref())
}

#[tauri::command(async)]
pub fn ws_find(root: String, query: String) -> Result<Vec<String>, String> {
    find(&root, &query)
}

#[tauri::command(async)]
pub fn ws_bytes(root: String, path: String) -> Result<tauri::ipc::Response, String> {
    bytes(&root, &path).map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_root(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("simplellm-ws-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("src")).unwrap();
        dir.canonicalize().unwrap()
    }

    #[test]
    fn resolve_stays_inside_root() {
        let root = temp_root("resolve");
        assert!(resolve(&root, "src/new.txt").is_ok());
        assert!(resolve(&root, "./src/../a.txt").is_ok());
        assert!(resolve(&root, "../escape.txt").is_err());
        assert!(resolve(&root, "src/../../escape.txt").is_err());
        assert!(resolve(&root, "/etc/passwd").is_err());
        assert!(resolve(&root, root.join("src").to_str().unwrap()).is_ok());
    }

    #[cfg(unix)]
    #[test]
    fn resolve_rejects_symlinks_out_of_root() {
        let root = temp_root("symlink");
        std::os::unix::fs::symlink("/tmp", root.join("out")).unwrap();
        std::os::unix::fs::symlink("/nonexistent/target", root.join("dangling")).unwrap();
        assert!(resolve(&root, "out/file.txt").is_err());
        assert!(resolve(&root, "dangling").is_err());
    }

    #[test]
    fn write_checks_existence_and_mtime() {
        let root = temp_root("write");
        let r = root.to_str().unwrap();
        let stamp = write(r, "src/a.txt", "one", 0).unwrap();
        assert_eq!(stamp.path, "src/a.txt");
        assert!(write(r, "src/a.txt", "two", 0).is_err());
        assert!(write(r, "src/a.txt", "two", stamp.mtime + 1).is_err());
        assert!(write(r, "src/a.txt", "two", stamp.mtime).is_ok());
        assert_eq!(read(r, "src/a.txt").unwrap().content, "two");
        assert!(write(r, ".git/config", "x", 0).is_err());
    }

    #[test]
    fn find_ranks_names_before_paths_and_ignores_case() {
        let root = temp_root("find");
        let r = root.to_str().unwrap();
        for path in ["src/Main.ts", "src/domain.ts", "main/x.ts", ".git/main"] {
            fs::create_dir_all(root.join(path).parent().unwrap()).unwrap();
            fs::write(root.join(path), "").unwrap();
        }
        assert_eq!(
            find(r, "MAIN").unwrap(),
            vec!["main/", "src/Main.ts", "src/domain.ts", "main/x.ts"]
        );
        assert_eq!(find(r, "src/ma").unwrap(), vec!["src/Main.ts"]);
        assert_eq!(find(r, "").unwrap()[0], "main/");
        assert!(bytes(r, "src/Main.ts").is_ok());
        assert!(bytes(r, "../x.png").is_err());
    }

    #[test]
    fn read_rejects_binary_files() {
        let root = temp_root("binary");
        fs::write(root.join("bin"), [0xff, 0xfe, 0x00]).unwrap();
        assert!(read(root.to_str().unwrap(), "bin").is_err());
    }

    #[test]
    fn glob_and_grep_find_files() {
        let root = temp_root("search");
        fs::write(root.join("src/main.rs"), "fn main() {}\n// TODO here\n").unwrap();
        fs::write(root.join("notes.md"), "TODO there\n").unwrap();
        let r = root.to_str().unwrap();
        assert_eq!(glob(r, "src/*.rs").unwrap().entries, vec!["src/main.rs"]);
        let found = grep(r, "TODO", Some("**/*.rs")).unwrap();
        assert_eq!(found.matches.len(), 1);
        assert_eq!(found.matches[0].line, 2);
        assert_eq!(grep(r, "TODO", None).unwrap().matches.len(), 2);
    }
}
