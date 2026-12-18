use crate::projects::repo_name;
use serde::Serialize;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

#[derive(Serialize, Debug, PartialEq)]
pub struct Change {
    pub path: String,
    pub kind: &'static str,
}

#[derive(Serialize, Debug, Default)]
pub struct Status {
    pub branch: String,
    pub remote: Option<String>,
    pub commits: bool,
    pub published: bool,
    pub ahead: u32,
    pub behind: u32,
    pub identity: bool,
    pub changes: Vec<Change>,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Commit {
    pub id: String,
    pub message: String,
    pub author: String,
    pub time: u64,
}

struct Repo {
    top: PathBuf,
    prefix: String,
}

pub fn command() -> Command {
    let mut git = Command::new("git");
    git.env("GIT_TERMINAL_PROMPT", "0").env("LC_ALL", "C").stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        git.creation_flags(CREATE_NO_WINDOW);
    }
    git
}

pub fn start_error(e: std::io::Error) -> String {
    match e.kind() {
        ErrorKind::NotFound => "Git is not installed. Get it from git-scm.com.".into(),
        _ => e.to_string(),
    }
}

pub fn reason(output: &Output) -> String {
    let text = String::from_utf8_lossy(if output.stderr.is_empty() { &output.stdout } else { &output.stderr });
    let line = text.lines().find(|l| ["fatal:", "error:", "ERROR:"].iter().any(|start| l.starts_with(start))).or(text.lines().last());
    line.unwrap_or("Unknown error").trim_start_matches("fatal: ").trim_start_matches("error: ").to_string()
}

fn output(dir: &Path, args: &[&str], input: Option<&[u8]>) -> Result<Output, String> {
    let mut git = command();
    git.arg("-C").arg(dir).args(["-c", "core.fsmonitor=false"]).args(args).env("GIT_LITERAL_PATHSPECS", "1");
    let Some(input) = input else { return git.output().map_err(start_error) };
    let mut child = git.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(start_error)?;
    if let Some(mut stdin) = child.stdin.take() {
        let _ = stdin.write_all(input);
    }
    child.wait_with_output().map_err(|e| e.to_string())
}

fn run(dir: &Path, args: &[&str]) -> Result<String, String> {
    let output = output(dir, args, None)?;
    if output.status.success() { Ok(String::from_utf8_lossy(&output.stdout).into_owned()) } else { Err(reason(&output)) }
}

fn value(dir: &Path, args: &[&str]) -> Option<String> {
    run(dir, args).ok().map(|text| text.trim().to_string()).filter(|text| !text.is_empty())
}

fn find(root: &Path) -> Result<Option<Repo>, String> {
    let found = output(root, &["rev-parse", "--show-toplevel", "--show-prefix"], None)?;
    if !found.status.success() {
        let missing = String::from_utf8_lossy(&found.stderr).contains("not a git repository");
        return if missing { Ok(None) } else { Err(reason(&found)) };
    }
    let text = String::from_utf8_lossy(&found.stdout);
    let mut lines = text.lines();
    let top = PathBuf::from(lines.next().unwrap_or_default());
    Ok(Some(Repo { top, prefix: lines.next().unwrap_or_default().to_string() }))
}

fn open(root: &Path) -> Result<Repo, String> {
    find(root)?.ok_or_else(|| "This project does not use Git yet.".into())
}

fn remote(dir: &Path) -> Option<String> {
    let names = value(dir, &["remote"])?;
    names.lines().find(|name| *name == "origin").or(names.lines().next()).map(str::to_string)
}

pub fn status(root: &Path) -> Result<Option<Status>, String> {
    let Some(repo) = find(root)? else { return Ok(None) };
    let mut args = vec!["status", "--porcelain=v2", "--branch", "-z", "--no-renames", "--untracked-files=all"];
    if !repo.prefix.is_empty() {
        args.extend(["--", &repo.prefix]);
    }
    let text = run(&repo.top, &args)?;
    let mut status = Status {
        remote: remote(root),
        identity: value(root, &["config", "user.name"]).is_some() && value(root, &["config", "user.email"]).is_some(),
        ..Status::default()
    };
    for line in text.split('\0') {
        let (mark, rest) = line.split_once(' ').unwrap_or_default();
        let (path, kind) = match mark {
            "#" => {
                match rest.split_once(' ') {
                    Some(("branch.oid", oid)) => status.commits = oid != "(initial)",
                    Some(("branch.head", head)) => status.branch = head.to_string(),
                    Some(("branch.ab", counts)) => {
                        let mut counts = counts.split(' ').map(|n| n[1..].parse().unwrap_or(0));
                        status.published = true;
                        status.ahead = counts.next().unwrap_or(0);
                        status.behind = counts.next().unwrap_or(0);
                    }
                    _ => {}
                }
                continue;
            }
            "?" => (Some(rest), "new"),
            "u" => (rest.splitn(10, ' ').last(), "conflict"),
            "1" => {
                let kind = match &rest[..2] {
                    "AD" => continue,
                    xy if xy.contains('D') => "deleted",
                    xy if xy.contains('A') => "new",
                    _ => "changed",
                };
                (rest.splitn(8, ' ').last(), kind)
            }
            _ => continue,
        };
        if let Some(path) = path.and_then(|p| p.strip_prefix(&repo.prefix)) {
            status.changes.push(Change { path: path.to_string(), kind });
        }
    }
    status.changes.sort_by_key(|change| change.path.to_lowercase());
    Ok(Some(status))
}

pub fn init(root: &Path) -> Result<(), String> {
    run(root, &["init", "-b", "main"]).map(drop)
}

pub fn set_identity(root: &Path, name: &str, email: &str) -> Result<(), String> {
    let (name, email) = (name.trim(), email.trim());
    if name.is_empty() || !email.contains('@') || name.starts_with('-') || email.starts_with('-') {
        return Err("Enter a name and an email address.".into());
    }
    run(root, &["config", "user.name", name])?;
    run(root, &["config", "user.email", email]).map(drop)
}

pub fn set_remote(root: &Path, url: &str) -> Result<(), String> {
    repo_name(url)?;
    run(root, &["remote", "add", "origin", url.trim()]).map(drop)
}

fn is_plain(path: &str) -> bool {
    !path.is_empty() && !path.contains('\0') && !path.split(['/', '\\']).any(|part| part == "..") && !Path::new(path).is_absolute()
}

pub fn commit(root: &Path, paths: &[String], message: &str) -> Result<(), String> {
    let repo = open(root)?;
    if paths.is_empty() || message.trim().is_empty() {
        return Err("Select at least one file.".into());
    }
    if !paths.iter().all(|p| is_plain(p)) {
        return Err("This path is not allowed.".into());
    }
    let list = paths.iter().map(|p| format!("{}{p}", repo.prefix)).collect::<Vec<_>>().join("\0");
    let message = format!("--message={}", message.trim());
    for args in [["add", "-A"], ["commit", message.as_str()]] {
        let args = [args[0], args[1], "--pathspec-from-file=-", "--pathspec-file-nul"];
        let done = output(&repo.top, &args, Some(list.as_bytes()))?;
        if !done.status.success() {
            return Err(format!("Commit failed: {}", reason(&done)));
        }
    }
    Ok(())
}

pub fn push(root: &Path) -> Result<(), String> {
    let name = remote(root).ok_or("No Git address is set yet.")?;
    let known = value(root, &["rev-parse", "--abbrev-ref", "@{upstream}"]).is_some();
    let args = if known { vec!["push"] } else { vec!["push", "-u", &name, "HEAD"] };
    let done = output(root, &args, None)?;
    if done.status.success() {
        return Ok(());
    }
    let text = String::from_utf8_lossy(&done.stderr);
    if text.contains("fetch first") || text.contains("non-fast-forward") {
        return Err("behind".into());
    }
    Err(format!("Push failed: {}", reason(&done)))
}

fn rebasing(root: &Path) -> bool {
    ["rebase-merge", "rebase-apply"].iter().any(|dir| value(root, &["rev-parse", "--git-path", dir]).is_some_and(|path| root.join(path).exists()))
}

pub fn pull(root: &Path) -> Result<(), String> {
    if rebasing(root) {
        return Err("A rebase is already in progress. Finish it in the terminal first.".into());
    }
    let name = remote(root).ok_or("No Git address is set yet.")?;
    let branch = value(root, &["branch", "--show-current"]).ok_or("No branch is checked out.")?;
    let known = value(root, &["rev-parse", "--abbrev-ref", "@{upstream}"]).is_some();
    let mut args = vec!["pull", "--rebase", "--no-autostash"];
    if !known {
        args.extend([name.as_str(), branch.as_str()]);
    }
    let done = output(root, &args, None)?;
    if done.status.success() {
        return Ok(());
    }
    if rebasing(root) {
        run(root, &["rebase", "--abort"])?;
        return Err("Your changes conflict with the ones on the remote. Nothing was changed, merge them in the terminal.".into());
    }
    let text = String::from_utf8_lossy(&done.stderr);
    if text.contains("unstaged changes") || text.contains("uncommitted changes") {
        return Err("Commit your changes first, then you can pull the new ones.".into());
    }
    Err(format!("Pull failed: {}", reason(&done)))
}

fn check_id(id: &str) -> Result<(), String> {
    let hash = id.strip_suffix('^').unwrap_or(id);
    if id == "HEAD" || (hash.len() >= 7 && hash.chars().all(|c| c.is_ascii_hexdigit())) { Ok(()) } else { Err("This commit does not exist.".into()) }
}

fn exists(dir: &Path, id: &str) -> bool {
    value(dir, &["rev-parse", "--verify", "--quiet", &format!("{id}^{{commit}}")]).is_some()
}

impl Repo {
    fn scope(&self) -> &str {
        if self.prefix.is_empty() { "." } else { &self.prefix }
    }
}

pub fn log(root: &Path) -> Result<Vec<Commit>, String> {
    let repo = open(root)?;
    if !exists(&repo.top, "HEAD") {
        return Ok(Vec::new());
    }
    let text = run(&repo.top, &["log", "-n", "200", "-z", "--format=%H%x1f%s%x1f%an%x1f%ct", "--", repo.scope()])?;
    let commits = text.split('\0').filter_map(|line| {
        let mut parts = line.trim().split('\u{1f}');
        Some(Commit { id: parts.next().filter(|id| !id.is_empty())?.into(), message: parts.next()?.into(), author: parts.next()?.into(), time: parts.next()?.parse().ok()? })
    });
    Ok(commits.collect())
}

pub fn commit_files(root: &Path, id: &str) -> Result<Vec<Change>, String> {
    check_id(id)?;
    let repo = open(root)?;
    let text = run(&repo.top, &["show", "--format=", "--first-parent", "-m", "--no-renames", "--name-status", "-z", id, "--", repo.scope()])?;
    let mut parts = text.split('\0').map(str::trim_start);
    let mut changes = Vec::new();
    while let (Some(mark), Some(path)) = (parts.next(), parts.next()) {
        let kind = match mark.chars().next() {
            Some('A') => "new",
            Some('D') => "deleted",
            _ => "changed",
        };
        if let Some(path) = path.strip_prefix(&repo.prefix) {
            changes.push(Change { path: path.into(), kind });
        }
    }
    Ok(changes)
}

pub fn content(root: &Path, id: &str, path: &str) -> Result<Option<String>, String> {
    check_id(id)?;
    if !is_plain(path) {
        return Err("This path is not allowed.".into());
    }
    let repo = open(root)?;
    let full = format!("{}{path}", repo.prefix);
    if !exists(&repo.top, id) || run(&repo.top, &["ls-tree", id, "--", &full])?.is_empty() {
        return Ok(None);
    }
    let shown = output(&repo.top, &["show", &format!("{id}:{full}")], None)?;
    if !shown.status.success() {
        return Err(reason(&shown));
    }
    String::from_utf8(shown.stdout).map(Some).map_err(|_| "This file is not UTF-8.".into())
}

pub fn restore(root: &Path, id: &str, path: Option<&str>) -> Result<(), String> {
    check_id(id)?;
    let repo = open(root)?;
    let target = match path {
        Some(path) if is_plain(path) => format!("{}{path}", repo.prefix),
        Some(_) => return Err("This path is not allowed.".into()),
        None if status(root)?.is_some_and(|s| !s.changes.is_empty()) => return Err("Commit your changes first so nothing gets lost.".into()),
        None => repo.scope().to_string(),
    };
    run(&repo.top, &["restore", &format!("--source={id}"), "--staged", "--worktree", "--", &target]).map(drop)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::Temp;
    use std::fs;

    fn paths(status: &Status) -> Vec<(&str, &str)> {
        status.changes.iter().map(|c| (c.path.as_str(), c.kind)).collect()
    }

    fn list(paths: &[&str]) -> Vec<String> {
        paths.iter().map(|p| p.to_string()).collect()
    }

    fn setup(dir: &Path) {
        set_identity(dir, "Test", "test@example.com").unwrap();
        run(dir, &["config", "commit.gpgsign", "false"]).unwrap();
        run(dir, &["config", "core.autocrlf", "false"]).unwrap();
    }

    #[test]
    fn commits_only_the_chosen_files_below_the_root() {
        let t = Temp::new("git-commit");
        let root = t.0.join("plugins/Skript/scripts");
        fs::create_dir_all(root.join("sub")).unwrap();
        init(&t.0).unwrap();
        setup(&t.0);
        fs::write(t.0.join("server.properties"), "secret").unwrap();
        fs::write(root.join("a.sk"), "1").unwrap();
        fs::write(root.join("sub/ä ö.sk"), "1").unwrap();
        fs::write(root.join("[x].sk"), "1").unwrap();

        let s = status(&root).unwrap().unwrap();
        assert_eq!(paths(&s), [("[x].sk", "new"), ("a.sk", "new"), ("sub/ä ö.sk", "new")]);
        assert_eq!((s.branch.as_str(), s.commits, s.published, s.remote.is_some(), s.identity), ("main", false, false, false, true));

        commit(&root, &list(&["a.sk", "sub/ä ö.sk"]), "First commit").unwrap();
        assert_eq!(paths(&status(&root).unwrap().unwrap()), [("[x].sk", "new")]);
        assert!(run(&t.0, &["ls-files"]).unwrap().lines().all(|l| !l.contains("server.properties")));

        fs::remove_file(root.join("sub/ä ö.sk")).unwrap();
        fs::write(root.join("a.sk"), "2").unwrap();
        let s = status(&root).unwrap().unwrap();
        assert_eq!(paths(&s), [("[x].sk", "new"), ("a.sk", "changed"), ("sub/ä ö.sk", "deleted")]);
        commit(&root, &list(&["[x].sk", "a.sk", "sub/ä ö.sk"]), "-m").unwrap();
        assert!(status(&root).unwrap().unwrap().changes.is_empty());

        for bad in ["../../../server.properties", "", "C:/x"] {
            assert!(commit(&root, &list(&[bad]), "x").is_err(), "{bad}");
        }
    }

    #[test]
    fn pushes_and_gets_foreign_commits_without_losing_anything() {
        let t = Temp::new("git-push");
        let (server, a, b) = (t.0.join("server.git"), t.0.join("a"), t.0.join("b"));
        fs::create_dir_all(&a).unwrap();
        run(&t.0, &["init", "-q", "--bare", "-b", "main", "server.git"]).unwrap();
        init(&a).unwrap();
        setup(&a);
        assert!(push(&a).is_err());
        run(&a, &["remote", "add", "origin", server.to_str().unwrap()]).unwrap();
        fs::write(a.join("a.sk"), "1\n").unwrap();
        commit(&a, &list(&["a.sk"]), "a").unwrap();
        push(&a).unwrap();
        let s = status(&a).unwrap().unwrap();
        assert!(s.published && s.ahead == 0);

        run(&t.0, &["clone", "-q", server.to_str().unwrap(), "b"]).unwrap();
        setup(&b);
        fs::write(b.join("b.sk"), "1\n").unwrap();
        commit(&b, &list(&["b.sk"]), "b").unwrap();
        push(&b).unwrap();

        fs::write(a.join("c.sk"), "1\n").unwrap();
        commit(&a, &list(&["c.sk"]), "c").unwrap();
        assert_eq!(status(&a).unwrap().unwrap().ahead, 1);
        assert_eq!(push(&a), Err("behind".into()));
        fs::write(a.join("a.sk"), "dirty\n").unwrap();
        assert!(pull(&a).unwrap_err().starts_with("Commit your changes first"));
        fs::write(a.join("a.sk"), "1\n").unwrap();
        pull(&a).unwrap();
        push(&a).unwrap();
        assert!(a.join("b.sk").exists());

        fs::write(b.join("a.sk"), "from b\n").unwrap();
        commit(&b, &list(&["a.sk"]), "b2").unwrap();
        pull(&b).unwrap();
        push(&b).unwrap();
        fs::write(a.join("a.sk"), "from a\n").unwrap();
        commit(&a, &list(&["a.sk"]), "a2").unwrap();
        assert!(pull(&a).unwrap_err().starts_with("Your changes conflict"));
        assert_eq!(fs::read_to_string(a.join("a.sk")).unwrap(), "from a\n");
        assert!(!rebasing(&a));
    }

    #[test]
    fn a_folder_without_git_is_no_error() {
        let t = Temp::new("git-none");
        assert!(status(&t.0).unwrap().is_none());
        assert!(set_remote(&t.0, "--upload-pack=x").is_err());
    }

    #[test]
    fn shows_the_history_and_goes_back() {
        let t = Temp::new("history");
        let root = t.0.join("server/scripts");
        std::fs::create_dir_all(root.join("sub")).unwrap();
        run(&t.0, &["init", "-b", "main"]).unwrap();
        set_identity(&t.0, "Test", "test@example.com").unwrap();
        std::fs::write(t.0.join("other.txt"), "x").unwrap();
        assert_eq!(log(&root).unwrap(), []);
        assert_eq!(content(&root, "HEAD", "a.sk").unwrap(), None);

        std::fs::write(root.join("a.sk"), "1\n").unwrap();
        std::fs::write(root.join("sub/ä b.sk"), "1\n").unwrap();
        commit(&root, &["a.sk".into(), "sub/ä b.sk".into()], "First").unwrap();
        std::fs::write(root.join("a.sk"), "2\n").unwrap();
        std::fs::write(root.join("new.sk"), "n\n").unwrap();
        std::fs::remove_file(root.join("sub/ä b.sk")).unwrap();
        commit(&root, &["a.sk".into(), "new.sk".into(), "sub/ä b.sk".into()], "Second").unwrap();

        let commits = log(&root).unwrap();
        assert_eq!(commits.iter().map(|c| c.message.as_str()).collect::<Vec<_>>(), ["Second", "First"]);
        assert!(commits[0].time > 0 && commits[0].author == "Test");
        let (last, first) = (commits[0].id.as_str(), commits[1].id.as_str());
        let seen: Vec<_> = commit_files(&root, last).unwrap().into_iter().map(|c| (c.path, c.kind)).collect();
        assert_eq!(seen, [("a.sk".into(), "changed"), ("new.sk".into(), "new"), ("sub/ä b.sk".into(), "deleted")]);
        assert_eq!(commit_files(&root, first).unwrap().len(), 2);
        assert_eq!(content(&root, first, "a.sk").unwrap().as_deref(), Some("1\n"));
        assert_eq!(content(&root, &format!("{first}^"), "a.sk").unwrap(), None);
        assert_eq!(content(&root, last, "sub/ä b.sk").unwrap(), None);

        let read = |name: &str| std::fs::read_to_string(root.join(name)).map(|text| text.replace('\r', "")).ok();
        std::fs::write(root.join("a.sk"), "3\n").unwrap();
        assert!(restore(&root, first, None).is_err());
        restore(&root, "HEAD", Some("a.sk")).unwrap();
        assert_eq!(read("a.sk").as_deref(), Some("2\n"));
        restore(&root, first, Some("sub/ä b.sk")).unwrap();
        assert_eq!(read("sub/ä b.sk").as_deref(), Some("1\n"));
        std::fs::remove_file(root.join("sub/ä b.sk")).unwrap();
        assert_eq!(status(&root).unwrap().unwrap().changes, []);
        restore(&root, first, None).unwrap();
        assert_eq!((read("a.sk").as_deref(), read("new.sk"), read("sub/ä b.sk").as_deref()), (Some("1\n"), None, Some("1\n")));
        assert!(t.0.join("other.txt").exists());
        assert_eq!(log(&root).unwrap().len(), 2);
        for bad in ["--all", "main", "HEAD~1", ""] {
            assert!(restore(&root, bad, None).is_err() && content(&root, bad, "a.sk").is_err(), "{bad}");
        }
        assert!(content(&root, "HEAD", "../../other.txt").is_err());
    }
}
