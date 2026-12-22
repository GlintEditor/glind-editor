use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Cursor, Read};
use std::path::Path;
use std::time::Duration;

const CONFIG: &str = include_str!("../../github.json");
const AGENT: &str = "skript-editor";
const MAX_ZIP: u64 = 50 * 1024 * 1024;
const MAX_FILE: u64 = 5 * 1024 * 1024;
const MAX_FILES: usize = 2000;

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Github {
    owner: String,
    app: String,
    completion: String,
    branch: String,
    pub update_key: String,
}

impl Github {
    pub fn load() -> Self {
        serde_json::from_str(CONFIG).expect("github.json is invalid")
    }

    fn has_completion(&self) -> bool {
        ![&self.owner, &self.completion, &self.branch].iter().any(|v| v.is_empty())
    }

    pub fn release_manifest(&self) -> Option<String> {
        let set = ![&self.owner, &self.app, &self.update_key].iter().any(|v| v.is_empty());
        set.then(|| format!("https://github.com/{}/{}/releases/latest/download/latest.json", self.owner, self.app))
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct File {
    pub path: String,
    pub content: String,
}

#[derive(Serialize, Deserialize, Default, Debug, Clone, PartialEq)]
pub struct Completion {
    pub commit: Option<String>,
    pub files: Vec<File>,
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().user_agent(AGENT).timeout_connect(Some(Duration::from_secs(15))).timeout_global(Some(Duration::from_secs(120))).build().into()
}

fn explain(error: ureq::Error) -> String {
    match error {
        ureq::Error::StatusCode(404 | 422) => "The completion repository was not found on GitHub.".into(),
        ureq::Error::StatusCode(403 | 429) => "GitHub is not accepting more requests right now. Try again later.".into(),
        error => format!("No connection to GitHub: {error}"),
    }
}

fn is_commit(text: &str) -> bool {
    text.len() == 40 && text.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn latest(github: &Github) -> Result<Option<String>, String> {
    if !github.has_completion() {
        return Ok(None);
    }
    let url = format!("https://api.github.com/repos/{}/{}/commits/{}", github.owner, github.completion, github.branch);
    let mut response = agent().get(&url).header("Accept", "application/vnd.github.sha").call().map_err(explain)?;
    let commit = response.body_mut().with_config().limit(1024).read_to_string().map_err(|e| e.to_string())?;
    let commit = commit.trim();
    if is_commit(commit) { Ok(Some(commit.to_string())) } else { Err("GitHub sent an unexpected response.".into()) }
}

fn unpack(bytes: Vec<u8>) -> Result<Vec<File>, String> {
    let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|e| e.to_string())?;
    let mut files = Vec::new();
    for i in 0..zip.len() {
        let entry = zip.by_index(i).map_err(|e| e.to_string())?;
        let Ok(name) = entry.name().map(|n| n.into_owned()) else { continue };
        let Some(path) = name.split_once('/').and_then(|(_, rest)| rest.strip_prefix("addons/")) else { continue };
        if !entry.is_file() || !path.to_lowercase().ends_with(".json") || entry.size() > MAX_FILE {
            continue;
        }
        let mut content = String::new();
        if entry.take(MAX_FILE).read_to_string(&mut content).is_ok() {
            files.push(File { path: path.to_string(), content });
        }
        if files.len() == MAX_FILES {
            break;
        }
    }
    if files.is_empty() {
        return Err("The repository has no entries in the “addons” folder.".into());
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

pub fn read(target: &Path) -> Completion {
    fs::read_to_string(target).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}

fn store(target: &Path, completion: &Completion) -> Result<(), String> {
    if let Some(dir) = target.parent() {
        fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let fresh = target.with_extension("new");
    fs::write(&fresh, serde_json::to_string(completion).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    fs::rename(&fresh, target).map_err(|e| e.to_string())
}

pub fn download(github: &Github, commit: &str, target: &Path) -> Result<Completion, String> {
    if !github.has_completion() || !is_commit(commit) {
        return Err("No repository is configured yet.".into());
    }
    let url = format!("https://codeload.github.com/{}/{}/zip/{commit}", github.owner, github.completion);
    let mut response = agent().get(&url).call().map_err(explain)?;
    let bytes = response.body_mut().with_config().limit(MAX_ZIP).read_to_vec().map_err(|e| e.to_string())?;
    let completion = Completion { commit: Some(commit.to_string()), files: unpack(bytes)? };
    store(target, &completion)?;
    Ok(completion)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::Temp;
    use std::io::Write;

    fn archive(files: &[(&str, &str)]) -> Vec<u8> {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, text) in files {
            zip.start_file(*name, zip::write::SimpleFileOptions::default()).unwrap();
            zip.write_all(text.as_bytes()).unwrap();
        }
        zip.finish().unwrap().into_inner()
    }

    #[test]
    fn only_entries_from_the_addons_folder_count() {
        let files = unpack(archive(&[("repo-1/README.md", "x"), ("repo-1/package.json", "{}"), ("repo-1/addons/skbee.json", "{}"), ("repo-1/addons/a/b.json", "[]"), ("repo-1/addons/notes.txt", "x")])).unwrap();
        assert_eq!(files.iter().map(|f| f.path.as_str()).collect::<Vec<_>>(), ["a/b.json", "skbee.json"]);
        assert!(unpack(archive(&[("repo-1/README.md", "x")])).is_err());
        assert!(unpack(b"not a zip".to_vec()).is_err());
    }

    #[test]
    fn remembers_the_last_download() {
        let t = Temp::new("completion");
        let target = t.0.join("new/completion.json");
        assert_eq!(read(&target), Completion::default());
        let completion = Completion { commit: Some("a".repeat(40)), files: vec![File { path: "a.json".into(), content: "{}".into() }] };
        store(&target, &completion).unwrap();
        store(&target, &completion).unwrap();
        assert_eq!(read(&target), completion);
        fs::write(&target, "broken").unwrap();
        assert_eq!(read(&target), Completion::default());
    }

    #[test]
    fn nothing_happens_without_an_entry() {
        let mut github = Github::load();
        github.owner = String::new();
        assert_eq!(latest(&github), Ok(None));
        assert_eq!(github.release_manifest(), None);
        assert!(download(&github, &"a".repeat(40), Path::new("x")).is_err());
    }

    #[test]
    #[ignore = "needs internet access"]
    fn talks_to_github() {
        let mut github = Github { owner: "octocat".into(), app: String::new(), completion: "Hello-World".into(), branch: "master".into(), update_key: String::new() };
        let commit = latest(&github).unwrap().unwrap();
        assert!(download(&github, &commit, Path::new("x")).unwrap_err().contains("addons"));
        github.completion = "does-not-exist-1234".into();
        assert!(latest(&github).unwrap_err().contains("not found"));
    }
}
