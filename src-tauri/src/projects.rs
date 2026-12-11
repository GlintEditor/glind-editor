use crate::git;
use std::fs;
use std::path::{Path, PathBuf};

const PROTOCOLS: &str = if cfg!(test) { "https:http:ssh:file" } else { "https:http:ssh" };

pub fn new_dir(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let name = name.trim();
    let allowed = !name.is_empty()
        && !name.starts_with('.')
        && !name.ends_with('.')
        && !name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|'])
        && !name.chars().any(char::is_control);
    if !allowed {
        return Err("This project name is not allowed.".into());
    }
    let dir = parent.join(name);
    if dir.exists() {
        return Err(format!("There is already a folder “{name}” there."));
    }
    Ok(dir)
}

pub fn create(parent: &Path, name: &str) -> Result<PathBuf, String> {
    let dir = new_dir(parent, name)?;
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn repo_name(url: &str) -> Result<&str, String> {
    let url = url.trim();
    let web = ["https://", "http://", "ssh://"].iter().find_map(|start| url.strip_prefix(start));
    let short = url.split_once(':').filter(|(host, path)| host.contains('@') && !host.contains('/') && !path.starts_with(':'));
    let path = web.and_then(|rest| rest.split_once('/')).or(short).map(|(_, path)| path);
    let name = path.map(|p| p.trim_end_matches('/')).and_then(|p| p.rsplit('/').next()).map(|n| n.strip_suffix(".git").unwrap_or(n));
    match name {
        Some(name) if !name.is_empty() && !url.starts_with('-') && !url.contains(char::is_whitespace) => Ok(name),
        _ => Err("This is not a Git address. Example: https://github.com/name/project.git".into()),
    }
}

pub fn clone(url: &str, dir: &Path) -> Result<(), String> {
    let output = git::command()
        .args(["clone", "--"])
        .arg(url.trim())
        .arg(dir)
        .env("GIT_ALLOW_PROTOCOL", PROTOCOLS)
        .output()
        .map_err(git::start_error)?;
    if output.status.success() { Ok(()) } else { Err(format!("Cloning failed: {}", git::reason(&output))) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::Temp;
    use std::process::Command;

    #[test]
    fn projects_are_created_once_and_only_in_the_chosen_folder() {
        let t = Temp::new("project");
        assert!(create(&t.0, " My Server ").unwrap().ends_with("My Server"));
        for bad in ["My Server", "", " ", "..", ".x", "x.", "a/b", "a\\b", "C:x"] {
            assert!(create(&t.0, bad).is_err(), "{bad}");
        }
        assert_eq!(fs::read_dir(&t.0).unwrap().count(), 1);
    }

    #[test]
    fn only_git_addresses_are_accepted() {
        for good in ["https://github.com/a/scripts.git", "https://github.com/a/scripts/", "git@github.com:a/scripts.git", "ssh://git@host/scripts", "git@host:scripts"] {
            assert_eq!(repo_name(good).as_deref(), Ok("scripts"), "{good}");
        }
        for bad in ["", "scripts", "https://github.com", "https://github.com/", "--upload-pack=x@y:z", "ext::sh -c x", "file:///c/x", "C:/x", "a@b::x"] {
            assert!(repo_name(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn clones_a_repository_and_reports_failures() {
        let t = Temp::new("clone");
        let source = t.0.join("source");
        assert!(Command::new("git").args(["init", "-q"]).arg(&source).status().unwrap().success());
        clone(source.to_str().unwrap(), &t.0.join("copy")).unwrap();
        assert!(t.0.join("copy/.git").is_dir());
        assert!(clone(t.0.join("gone").to_str().unwrap(), &t.0.join("other")).is_err());
        assert!(clone("ext::echo x", &t.0.join("other")).is_err());
        assert!(!t.0.join("other").exists());
    }
}
