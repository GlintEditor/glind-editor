use serde::Serialize;
use std::fs;
use std::io::{self, Write};
use std::path::{Component, Path, PathBuf};

const MAX_FILE_SIZE: u64 = 2 * 1024 * 1024;
const MAX_DEPTH: usize = 8;
const MAX_VISITED: usize = 20_000;

pub const CONFLICT: &str = "conflict";
pub const MISSING: &str = "missing";

#[derive(Serialize, Debug, PartialEq)]
pub struct FileEntry {
    pub path: String,
    pub content: String,
    pub readable: bool,
}

pub fn list(root: &Path, extension: &str) -> io::Result<Vec<FileEntry>> {
    fs::read_dir(root)?;
    let mut out = Vec::new();
    let mut visited = 0;
    walk(root, root, extension, 0, &mut visited, &mut out);
    out.sort_by_key(|f| f.path.to_lowercase());
    Ok(out)
}

fn walk(root: &Path, dir: &Path, extension: &str, depth: usize, visited: &mut usize, out: &mut Vec<FileEntry>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        *visited += 1;
        if *visited > MAX_VISITED {
            return;
        }
        let path = entry.path();
        let Ok(kind) = entry.file_type() else { continue };
        if kind.is_dir() {
            let name = entry.file_name();
            if depth < MAX_DEPTH && !name.to_string_lossy().starts_with('.') && name != "node_modules" {
                walk(root, &path, extension, depth + 1, visited, out);
            }
        } else if kind.is_file() && has_extension(&path, extension) {
            let Ok(rel) = path.strip_prefix(root) else { continue };
            let rel = rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/");
            let content = read(&path);
            out.push(FileEntry { path: rel, readable: content.is_some(), content: content.unwrap_or_default() });
        }
    }
}

pub fn folders(root: &Path) -> Vec<String> {
    let mut out = Vec::new();
    walk_folders(root, root, 0, &mut 0, &mut out);
    out
}

fn walk_folders(root: &Path, dir: &Path, depth: usize, visited: &mut usize, out: &mut Vec<String>) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        *visited += 1;
        if *visited > MAX_VISITED {
            return;
        }
        let name = entry.file_name();
        let is_dir = entry.file_type().is_ok_and(|t| t.is_dir());
        if !is_dir || depth >= MAX_DEPTH || name.to_string_lossy().starts_with('.') || name == "node_modules" {
            continue;
        }
        let path = entry.path();
        let Ok(rel) = path.strip_prefix(root) else { continue };
        out.push(rel.components().map(|c| c.as_os_str().to_string_lossy()).collect::<Vec<_>>().join("/"));
        walk_folders(root, &path, depth + 1, visited, out);
    }
}

fn read(path: &Path) -> Option<String> {
    if fs::metadata(path).ok()?.len() > MAX_FILE_SIZE {
        return None;
    }
    String::from_utf8(fs::read(path).ok()?).ok()
}

fn has_extension(path: &Path, extension: &str) -> bool {
    path.extension().is_some_and(|e| e.eq_ignore_ascii_case(extension))
}

fn resolve(root: &Path, rel: &str, extension: &str) -> Result<PathBuf, String> {
    let path = inside(root, rel)?;
    if !has_extension(&path, extension) {
        return Err(format!("The name has to end in .{extension}."));
    }
    Ok(path)
}

fn inside(root: &Path, rel: &str) -> Result<PathBuf, String> {
    let rel_path = Path::new(rel);
    let plain = !rel.is_empty()
        && !rel.contains([':', '*', '?', '"', '<', '>', '|', '\\'])
        && !rel.chars().any(char::is_control)
        && rel_path.components().all(|c| matches!(c, Component::Normal(_)));
    if !plain {
        return Err("This name is not allowed.".into());
    }
    let path = root.join(rel_path);

    let root = root.canonicalize().map_err(|e| e.to_string())?;
    let mut existing = path.as_path();
    while !existing.exists() {
        existing = existing.parent().ok_or("Folder not found.")?;
    }
    if !existing.canonicalize().map_err(|e| e.to_string())?.starts_with(&root) {
        return Err("The file is outside the open folder.".into());
    }
    Ok(path)
}

pub fn write(root: &Path, rel: &str, extension: &str, content: &str, expected: Option<&str>) -> Result<(), String> {
    let path = resolve(root, rel, extension)?;
    if let Some(expected) = expected {
        match fs::read(&path) {
            Ok(disk) if disk == expected.as_bytes() => {}
            Ok(disk) if disk == content.as_bytes() => return Ok(()),
            Ok(_) => return Err(CONFLICT.into()),
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Err(MISSING.into()),
            Err(e) => return Err(e.to_string()),
        }
    }
    replace(&path, content).map_err(|e| e.to_string())
}

pub fn create(root: &Path, rel: &str, extension: &str, content: &str) -> Result<(), String> {
    let path = resolve(root, rel, extension)?;
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let mut file = fs::OpenOptions::new().write(true).create_new(true).open(&path).map_err(|e| match e.kind() {
        io::ErrorKind::AlreadyExists => "A file with this name already exists.".to_string(),
        _ => e.to_string(),
    })?;
    file.write_all(content.as_bytes()).map_err(|e| e.to_string())
}

fn check_folder(rel: &str) -> Result<(), String> {
    if rel.split('/').any(|part| part.starts_with('.') || part.ends_with(['.', ' '])) {
        return Err("Folder names can't start or end with a dot.".into());
    }
    Ok(())
}

pub fn create_folder(root: &Path, rel: &str) -> Result<(), String> {
    check_folder(rel)?;
    let path = inside(root, rel)?;
    if path.exists() {
        return Err("A folder or file with this name already exists.".into());
    }
    fs::create_dir_all(&path).map_err(|e| e.to_string())
}

fn existing(root: &Path, rel: &str, extension: &str, folder: bool) -> Result<PathBuf, String> {
    let path = if folder { inside(root, rel)? } else { resolve(root, rel, extension)? };
    let kind = fs::symlink_metadata(&path).map_err(|_| "This no longer exists.")?;
    if kind.is_dir() != folder {
        return Err("This no longer exists.".into());
    }
    Ok(path)
}

pub fn rename(root: &Path, from: &str, to: &str, extension: &str, folder: bool) -> Result<(), String> {
    let old = existing(root, from, extension, folder)?;
    let new = if folder {
        check_folder(to)?;
        inside(root, to)?
    } else {
        resolve(root, to, extension)?
    };
    if folder && to.to_lowercase().starts_with(&format!("{}/", from.to_lowercase())) {
        return Err("A folder can't be moved into itself.".into());
    }
    if new.exists() && from.to_lowercase() != to.to_lowercase() {
        return Err("A folder or file with this name already exists.".into());
    }
    if let Some(dir) = new.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    fs::rename(old, new).map_err(|e| e.to_string())
}

pub fn remove(root: &Path, rel: &str, extension: &str, folder: bool) -> Result<(), String> {
    let path = existing(root, rel, extension, folder)?;
    trash::delete(path).map_err(|e| format!("Deleting failed: {e}"))
}

fn replace(path: &Path, content: &str) -> io::Result<()> {
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir)?;
    }
    let mut name = std::ffi::OsString::from(".");
    name.push(path.file_name().unwrap_or_default());
    name.push(".tmp");
    let tmp = path.with_file_name(name);
    let result = fs::File::create(&tmp)
        .and_then(|mut f| f.write_all(content.as_bytes()).and_then(|()| f.sync_all()))
        .and_then(|()| fs::rename(&tmp, path));
    if result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    result
}

#[cfg(test)]
pub mod tests {
    use super::*;

    pub struct Temp(pub PathBuf);
    impl Temp {
        pub fn new(name: &str) -> Self {
            let dir = std::env::temp_dir().join(format!("skript-editor-test-{name}-{}", std::process::id()));
            fs::create_dir_all(&dir).unwrap();
            Temp(dir)
        }
    }
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn lists_only_scripts_and_marks_unreadable_ones() {
        let t = Temp::new("list");
        fs::create_dir_all(t.0.join("sub")).unwrap();
        fs::write(t.0.join("b.sk"), "on join:").unwrap();
        fs::write(t.0.join("sub/a.SK"), "ä").unwrap();
        fs::write(t.0.join("latin1.sk"), [0xe4u8, 0xff]).unwrap();
        fs::write(t.0.join("notes.txt"), "x").unwrap();
        let files = list(&t.0, "sk").unwrap();
        let seen: Vec<_> = files.iter().map(|f| (f.path.as_str(), f.readable)).collect();
        assert_eq!(seen, [("b.sk", true), ("latin1.sk", false), ("sub/a.SK", true)]);
        assert!(list(&t.0.join("gone"), "sk").is_err());
    }

    #[test]
    fn write_refuses_to_overwrite_foreign_changes() {
        let t = Temp::new("write");
        fs::write(t.0.join("a.sk"), "old").unwrap();
        write(&t.0, "a.sk", "sk", "new", Some("old")).unwrap();
        assert_eq!(fs::read_to_string(t.0.join("a.sk")).unwrap(), "new");
        fs::write(t.0.join("a.sk"), "foreign").unwrap();
        assert_eq!(write(&t.0, "a.sk", "sk", "mine", Some("new")), Err(CONFLICT.into()));
        assert_eq!(fs::read_to_string(t.0.join("a.sk")).unwrap(), "foreign");
        write(&t.0, "a.sk", "sk", "mine", None).unwrap();
        assert_eq!(fs::read_to_string(t.0.join("a.sk")).unwrap(), "mine");
        fs::remove_file(t.0.join("a.sk")).unwrap();
        assert_eq!(write(&t.0, "a.sk", "sk", "x", Some("mine")), Err(MISSING.into()));
        assert_eq!(fs::read_dir(&t.0).unwrap().count(), 0, "no temporary file is left");
    }

    #[test]
    fn paths_cannot_leave_the_folder() {
        let t = Temp::new("paths");
        for bad in ["../x.sk", "a/../../x.sk", "/x.sk", "C:/x.sk", "a.sk:stream.sk", "", "a\\..\\..\\x.sk", "x.txt", "x"] {
            assert!(create(&t.0, bad, "sk", "").is_err(), "{bad}");
            assert!(write(&t.0, bad, "sk", "", None).is_err(), "{bad}");
        }
    }

    #[test]
    fn folders_can_be_created_and_are_listed_even_if_empty() {
        let t = Temp::new("folders");
        create_folder(&t.0, "a/b").unwrap();
        fs::create_dir_all(t.0.join(".git")).unwrap();
        let mut seen = folders(&t.0);
        seen.sort();
        assert_eq!(seen, ["a", "a/b"]);
        for bad in ["a", "a/b", "", "../x", "x/../../y", "/x", "C:/x", ".x", "x.", "x ", "a/", "x\\y"] {
            assert!(create_folder(&t.0, bad).is_err(), "{bad}");
        }
        assert_eq!(folders(&t.0).len(), 2);
    }

    #[test]
    fn renames_and_moves_without_replacing() {
        let t = Temp::new("rename");
        create(&t.0, "a.sk", "sk", "1").unwrap();
        create(&t.0, "b/c.sk", "sk", "2").unwrap();
        for (from, to) in [("a.sk", "b/c.sk"), ("a.sk", "../a.sk"), ("a.sk", "a.txt"), ("gone.sk", "x.sk"), ("b", "x.sk")] {
            assert!(rename(&t.0, from, to, "sk", false).is_err(), "{from} {to}");
        }
        for (from, to) in [("b", "b/d"), ("b", ".b"), ("b", "../b"), ("a.sk", "x"), ("b", "a.sk")] {
            assert!(rename(&t.0, from, to, "sk", true).is_err(), "{from} {to}");
        }
        rename(&t.0, "a.sk", "new/-a.sk", "sk", false).unwrap();
        rename(&t.0, "new/-a.sk", "new/-A.sk", "sk", false).unwrap();
        rename(&t.0, "b", "new/b", "sk", true).unwrap();
        let paths: Vec<_> = list(&t.0, "sk").unwrap().into_iter().map(|f| f.path).collect();
        assert_eq!(paths, ["new/-A.sk", "new/b/c.sk"]);
        assert!(remove(&t.0, "new", "sk", false).is_err());
        assert!(remove(&t.0, "../x.sk", "sk", false).is_err());
        assert!(remove(&t.0, "", "sk", true).is_err());
    }

    #[cfg(windows)]
    #[test]
    #[ignore = "uses the recycle bin"]
    fn removed_files_are_in_the_recycle_bin() {
        let t = Temp::new("trash");
        create(&t.0, "weg.sk", "sk", "1").unwrap();
        remove(&t.0, "weg.sk", "sk", false).unwrap();
        assert!(!t.0.join("weg.sk").exists());
        let folder = t.0.file_name().unwrap().to_owned();
        let mine: Vec<_> = trash::os_limited::list().unwrap().into_iter().filter(|item| item.original_parent.file_name() == Some(&folder)).collect();
        assert_eq!(mine.len(), 1);
        trash::os_limited::purge_all(mine).unwrap();
    }

    #[test]
    fn create_makes_folders_but_never_replaces() {
        let t = Temp::new("create");
        create(&t.0, "new/x.sk", "sk", "1").unwrap();
        assert!(create(&t.0, "new/x.sk", "sk", "2").is_err());
        assert_eq!(fs::read_to_string(t.0.join("new/x.sk")).unwrap(), "1");
    }
}
