//! Finds agent skills: folders with a SKILL.md, in the project's folders and the home folder.
use std::{
    fs,
    path::{Path, PathBuf},
};

use serde::Serialize;
use tauri::{AppHandle, Manager};

use crate::workspace;

const SKILL_FOLDERS: [&str; 2] = [".agents/skills", ".claude/skills"];

#[derive(Serialize)]
pub struct SkillFile {
    name: String,
    folder: PathBuf,
    content: String,
}

fn find(root: &Path) -> Vec<SkillFile> {
    let mut found: Vec<SkillFile> = SKILL_FOLDERS
        .iter()
        .filter_map(|folder| fs::read_dir(root.join(folder)).ok())
        .flat_map(|entries| entries.flatten())
        .filter_map(|entry| {
            let folder = entry.path();
            let file = workspace::read(folder.to_str()?, "SKILL.md").ok()?;
            Some(SkillFile {
                name: entry.file_name().to_string_lossy().into_owned(),
                content: file.content,
                folder,
            })
        })
        .collect();
    found.sort_by(|a, b| a.name.cmp(&b.name));
    found
}

/// Skills of each root in order, then those in the home folder if `home` is set.
#[tauri::command]
pub fn skill_files(app: AppHandle, roots: Vec<PathBuf>, home: bool) -> Vec<SkillFile> {
    roots
        .into_iter()
        .chain(app.path().home_dir().ok().filter(|_| home))
        .flat_map(|root| find(&root))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_folders_with_a_skill_file() {
        let root = std::env::temp_dir().join(format!("simplellm-skills-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        for (path, content) in [
            (".claude/skills/review/SKILL.md", "review"),
            (".agents/skills/deploy/SKILL.md", "deploy"),
            (".claude/skills/deploy/SKILL.md", "other"),
            (".claude/skills/empty/README.md", "no skill"),
        ] {
            let file = root.join(path);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, content).unwrap();
        }
        let found = find(&root);
        let names: Vec<_> = found.iter().map(|s| s.name.as_str()).collect();
        assert_eq!(names, vec!["deploy", "deploy", "review"]);
        assert_eq!(found[0].content, "deploy");
        assert!(found[2].folder.ends_with(".claude/skills/review"));
        assert!(find(&root.join("missing")).is_empty());
    }
}
