use crate::files;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256, Sha512};
use std::collections::{HashSet, VecDeque};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{self, RecvTimeoutError};
use std::sync::{Arc, Mutex, MutexGuard};
use std::thread;
use std::time::{Duration, Instant};

const AGENT: &str = "skript-editor";
const PAPER: &str = "https://fill.papermc.io/v3/projects/paper/versions";
const MODRINTH: &str = "https://api.modrinth.com/v2/project";
const SKRIPT: &str = "skript";
const SCRIPTS: &str = "plugins/Skript/scripts";
const MAX_LOG: usize = 2000;
const MAX_JAR: u64 = 300 * 1024 * 1024;

pub type Sink = Arc<dyn Fn(&str, Value) + Send + Sync>;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Addon {
    pub id: String,
    pub title: String,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    pub skript: String,
    pub minecraft: String,
    pub addons: Vec<Addon>,
    #[serde(default = "standard_memory")]
    pub memory: u32,
    #[serde(default)]
    pub java: u32,
    #[serde(default)]
    pub jars: Vec<String>,
    pub auto_update: bool,
}

fn standard_memory() -> u32 {
    2
}

#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum State {
    Stopped,
    Starting,
    Running,
    Stopping,
}

#[derive(Serialize, Clone, Debug)]
pub struct Line {
    id: u64,
    text: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    config: Option<Config>,
    own: Vec<String>,
    state: State,
    port: u16,
    log: Vec<Line>,
}

struct Inner {
    state: State,
    root: Option<PathBuf>,
    dir: PathBuf,
    child: Option<Child>,
    stdin: Option<ChildStdin>,
    port: u16,
    run: u64,
    pending: bool,
    setup: bool,
    log: VecDeque<Line>,
    next: u64,
}

#[derive(Clone)]
pub struct Server(Arc<Mutex<Inner>>);

impl Default for Server {
    fn default() -> Self {
        Server(Arc::new(Mutex::new(Inner {
            state: State::Stopped,
            root: None,
            dir: PathBuf::new(),
            child: None,
            stdin: None,
            port: 0,
            run: 0,
            pending: false,
            setup: false,
            log: VecDeque::new(),
            next: 0,
        })))
    }
}

impl Inner {
    fn send(&mut self, line: &str) -> Result<(), String> {
        let stdin = self.stdin.as_mut().ok_or("The server is not running.")?;
        writeln!(stdin, "{line}").and_then(|()| stdin.flush()).map_err(|e| e.to_string())
    }

    fn update(&mut self) -> Result<(), String> {
        let Some(root) = self.root.clone() else { return Ok(()) };
        for command in mirror(&root, &self.dir.join(SCRIPTS), true)? {
            self.send(&command)?;
        }
        Ok(())
    }

    fn add(&mut self, text: String) -> Line {
        let line = Line { id: self.next, text };
        self.next += 1;
        self.log.push_back(line.clone());
        if self.log.len() > MAX_LOG {
            self.log.pop_front();
        }
        line
    }
}

pub fn dir_for(base: &Path, root: &Path) -> PathBuf {
    let hash = hex(&Sha256::digest(root.to_string_lossy().to_lowercase().as_bytes()));
    base.join("servers").join(&hash[..16])
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn config(dir: &Path) -> Option<Config> {
    serde_json::from_str(&fs::read_to_string(dir.join("server.json")).ok()?).ok()
}

fn save_config(dir: &Path, config: &Config) -> Result<(), String> {
    let text = serde_json::to_string_pretty(config).map_err(|e| e.to_string())?;
    fs::write(dir.join("server.json"), text).map_err(|e| e.to_string())
}

fn jars_in(dir: &Path) -> Vec<String> {
    let Ok(entries) = fs::read_dir(dir) else { return Vec::new() };
    let mut names: Vec<_> = entries.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).filter(|n| n.to_lowercase().ends_with(".jar")).collect();
    names.sort();
    names
}

pub fn add_jar(dir: &Path, jar: &Path) -> Result<Vec<String>, String> {
    let own = dir.join("own");
    fs::create_dir_all(&own).map_err(|e| e.to_string())?;
    let name = jar.file_name().ok_or("File not found.")?;
    fs::copy(jar, own.join(name)).map_err(|e| e.to_string())?;
    Ok(jars_in(&own))
}

pub fn remove_jar(dir: &Path, name: &str) -> Result<Vec<String>, String> {
    let own = dir.join("own");
    if jars_in(&own).iter().any(|jar| jar == name) {
        fs::remove_file(own.join(name)).map_err(|e| e.to_string())?;
    }
    Ok(jars_in(&own))
}

fn is_plain(text: &str) -> bool {
    !text.is_empty() && !text.starts_with('.') && text.chars().all(|c| c.is_ascii_alphanumeric() || "._+-".contains(c))
}

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder().user_agent(AGENT).timeout_connect(Some(Duration::from_secs(15))).timeout_global(Some(Duration::from_secs(600))).build().into()
}

fn get(agent: &ureq::Agent, url: &str) -> Result<Value, String> {
    let mut response = agent.get(url).call().map_err(|e| match e {
        ureq::Error::StatusCode(404) => "This version no longer exists.".to_string(),
        e => format!("No connection: {e}"),
    })?;
    let text = response.body_mut().with_config().limit(20 * 1024 * 1024).read_to_string().map_err(|e| e.to_string())?;
    serde_json::from_str(&text).map_err(|e| e.to_string())
}

fn download(agent: &ureq::Agent, url: &str, target: &Path, hash: &str) -> Result<(), String> {
    let digest = |bytes: &[u8]| if hash.len() == 128 { hex(&Sha512::digest(bytes)) } else { hex(&Sha256::digest(bytes)) };
    if fs::read(target).is_ok_and(|bytes| digest(&bytes) == hash) {
        return Ok(());
    }
    let mut response = agent.get(url).call().map_err(|e| format!("Download failed: {e}"))?;
    let bytes = response.body_mut().with_config().limit(MAX_JAR).read_to_vec().map_err(|e| format!("Download failed: {e}"))?;
    if digest(&bytes) != hash {
        return Err("The download is corrupted. Try again.".into());
    }
    fs::write(target, bytes).map_err(|e| e.to_string())
}

fn java_major(text: &str) -> Option<u32> {
    let version = text.split('"').nth(1)?;
    let mut parts = version.split(['.', '-', '+']);
    let first = parts.next()?.parse().ok()?;
    if first == 1 { parts.next()?.parse().ok() } else { Some(first) }
}

fn quiet(program: &Path) -> Command {
    #[allow(unused_mut)]
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn find_java(needed: u32) -> Result<PathBuf, String> {
    let home = std::env::var_os("JAVA_HOME").map(|home| Path::new(&home).join("bin").join("java"));
    let mut best = None;
    for java in home.into_iter().chain([PathBuf::from("java")]) {
        let Ok(output) = quiet(&java).arg("-version").stdin(Stdio::null()).output() else { continue };
        let Some(major) = java_major(&String::from_utf8_lossy(&output.stderr)) else { continue };
        if major >= needed {
            return Ok(java);
        }
        best = best.max(Some(major));
    }
    let found = best.map_or("Java is not installed.".to_string(), |major| format!("You only have Java {major}."));
    Err(format!("{found} This Minecraft version needs Java {needed}. Get it from adoptium.net."))
}

fn latest_paper(builds: &Value) -> Option<(&str, &str)> {
    let builds = builds.as_array()?;
    let build = builds.iter().find(|b| b["channel"] == "STABLE").or(builds.first())?;
    let file = &build["downloads"]["server:default"];
    Some((file["url"].as_str()?, file["checksums"]["sha256"].as_str()?))
}

fn plugin_version(agent: &ureq::Agent, project: &str, minecraft: &str, number: Option<&str>) -> Result<Value, String> {
    if !is_plain(project) {
        return Err("This addon is not allowed.".into());
    }
    let loaders = "%5B%22paper%22%2C%22spigot%22%2C%22bukkit%22%2C%22purpur%22%2C%22folia%22%5D";
    let versions = get(agent, &format!("{MODRINTH}/{project}/version?loaders={loaders}&game_versions=%5B%22{minecraft}%22%5D"))?;
    let versions = versions.as_array().cloned().unwrap_or_default();
    let found = match number {
        Some(number) => versions.iter().find(|v| v["version_number"] == number),
        None => versions.iter().find(|v| v["version_type"] == "release").or(versions.first()),
    };
    found.cloned().ok_or_else(|| format!("“{project}” is not available for Minecraft {minecraft}."))
}

fn install_plugin(agent: &ureq::Agent, version: &Value, plugins: &Path) -> Result<String, String> {
    let files = version["files"].as_array().cloned().unwrap_or_default();
    let file = files.iter().find(|f| f["primary"] == true).or(files.first()).ok_or("This addon has no file.")?;
    let (name, url, hash) = (file["filename"].as_str().unwrap_or(""), file["url"].as_str().unwrap_or(""), file["hashes"]["sha512"].as_str().unwrap_or(""));
    let safe = name.to_lowercase().ends_with(".jar") && !name.contains(['/', '\\', ':']) && url.starts_with("https://cdn.modrinth.com/") && hash.len() == 128;
    if !safe {
        return Err("This addon has no matching file.".into());
    }
    download(agent, url, &plugins.join(name), hash)?;
    Ok(name.to_string())
}

fn set_properties(dir: &Path, wanted: &[(&str, &str)], keep: bool) -> Result<(), String> {
    let path = dir.join("server.properties");
    let mut lines: Vec<String> = fs::read_to_string(&path).unwrap_or_default().lines().map(str::to_string).collect();
    for (key, value) in wanted {
        let line = format!("{key}={value}");
        match lines.iter_mut().find(|l| l.split('=').next() == Some(key)) {
            Some(_) if keep => {}
            Some(old) => *old = line,
            None => lines.push(line),
        }
    }
    fs::write(path, lines.join("\n") + "\n").map_err(|e| e.to_string())
}

fn is_disabled(path: &str) -> bool {
    path.split('/').any(|part| part.starts_with('-'))
}

fn disabled_name(path: &str) -> String {
    match path.rsplit_once('/') {
        Some((folder, name)) => format!("{folder}/-{name}"),
        None => format!("-{path}"),
    }
}

fn mirror(root: &Path, target: &Path, live: bool) -> Result<Vec<String>, String> {
    fs::create_dir_all(target).map_err(|e| e.to_string())?;
    let wanted: Vec<String> = files::list(root, "sk").map_err(|e| e.to_string())?.into_iter().map(|f| f.path).collect();
    let keep: HashSet<String> = wanted.iter().map(|p| p.to_lowercase()).collect();
    let mut commands = Vec::new();
    let mut unloading = HashSet::new();
    for old in files::list(target, "sk").map_err(|e| e.to_string())? {
        if keep.contains(&old.path.to_lowercase()) {
            continue;
        }
        if live && !is_disabled(&old.path) {
            commands.push(format!("skript disable {}", old.path));
            unloading.insert(disabled_name(&old.path).to_lowercase());
        } else {
            fs::remove_file(target.join(&old.path)).map_err(|e| e.to_string())?;
        }
    }
    for path in wanted {
        let copy = target.join(&path);
        if unloading.contains(&path.to_lowercase()) {
            if copy.exists() {
                fs::remove_file(copy).map_err(|e| e.to_string())?;
            }
            continue;
        }
        let content = fs::read(root.join(&path)).map_err(|e| e.to_string())?;
        if fs::read(&copy).is_ok_and(|old| old == content) {
            continue;
        }
        if let Some(parent) = copy.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(copy, content).map_err(|e| e.to_string())?;
        if live && !is_disabled(&path) {
            commands.push(format!("skript reload {path}"));
        }
    }
    Ok(commands)
}

fn without_colors(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\u{1b}' && chars.peek() == Some(&'[') {
            chars.next();
            while chars.next().is_some_and(|c| !c.is_ascii_alphabetic()) {}
        } else if c == '§' {
            chars.next();
        } else if !c.is_control() || c == '\t' {
            out.push(c);
        }
    }
    out
}

impl Server {
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn info(&self, dir: &Path) -> Info {
        let inner = self.lock();
        let mine = inner.dir == dir;
        Info {
            config: config(dir),
            own: jars_in(&dir.join("own")),
            state: if mine { inner.state } else { State::Stopped },
            port: inner.port,
            log: if mine { inner.log.iter().cloned().collect() } else { Vec::new() },
        }
    }

    pub fn setup(&self, dir: &Path, mut wanted: Config, eula: bool, sink: &Sink) -> Result<(), String> {
        if !eula {
            return Err("The server can't start without accepting the Minecraft EULA.".into());
        }
        if !is_plain(&wanted.skript) || !is_plain(&wanted.minecraft) {
            return Err("This version is not allowed.".into());
        }
        {
            let mut inner = self.lock();
            if inner.setup || inner.state != State::Stopped {
                return Err("Stop the server first.".into());
            }
            inner.setup = true;
        }
        let result = install(dir, &mut wanted, sink);
        self.lock().setup = false;
        result
    }

    pub fn start(&self, dir: &Path, root: &Path, sink: &Sink) -> Result<(), String> {
        let config = config(dir).ok_or("Set up the server first.")?;
        if !fs::read_to_string(dir.join("eula.txt")).is_ok_and(|text| text.contains("eula=true")) {
            return Err("Accept the Minecraft EULA first.".into());
        }
        let java = find_java(config.java)?;
        let port = (25565..25600).find(|port| TcpListener::bind(("127.0.0.1", *port)).is_ok()).ok_or("No port is available.")?;
        let mut command = quiet(&java);
        command
            .current_dir(dir)
            .args(["-Xms512M", &format!("-Xmx{}G", config.memory.clamp(1, 16)), "-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-Dstderr.encoding=UTF-8", "-Dterminal.jline=false", "-Dterminal.ansi=false"])
            .args(["-jar", "paper.jar", "--nogui"]);
        self.launch(command, dir, root, port, sink)
    }

    fn launch(&self, mut command: Command, dir: &Path, root: &Path, port: u16, sink: &Sink) -> Result<(), String> {
        let mut inner = self.lock();
        if inner.setup || inner.state != State::Stopped {
            return Err("The server is already running.".into());
        }
        set_properties(dir, &[("server-port", &port.to_string())], false)?;
        mirror(root, &dir.join(SCRIPTS), false)?;
        let mut child = command.stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
        let job = tie_to_app(&child);
        let (send, receive) = mpsc::channel();
        let outputs: [Option<Box<dyn Read + Send>>; 2] = [child.stdout.take().map(|o| Box::new(o) as _), child.stderr.take().map(|o| Box::new(o) as _)];
        for output in outputs.into_iter().flatten() {
            let send = send.clone();
            thread::spawn(move || {
                let mut reader = BufReader::new(output);
                let mut bytes = Vec::new();
                while reader.read_until(b'\n', &mut bytes).is_ok_and(|n| n > 0) {
                    let text = without_colors(String::from_utf8_lossy(&bytes).trim_end());
                    bytes.clear();
                    if send.send(text).is_err() {
                        break;
                    }
                }
            });
        }
        inner.stdin = child.stdin.take();
        inner.child = Some(child);
        inner.state = State::Starting;
        inner.root = Some(root.to_path_buf());
        inner.dir = dir.to_path_buf();
        inner.port = port;
        inner.pending = false;
        inner.run += 1;
        inner.log.clear();
        drop(inner);
        self.tell(sink);
        let (server, sink) = (self.clone(), sink.clone());
        thread::spawn(move || {
            server.follow(receive, &sink);
            drop(job);
        });
        Ok(())
    }

    fn tell(&self, sink: &Sink) {
        let (state, port) = {
            let inner = self.lock();
            (inner.state, inner.port)
        };
        sink("server-state", json!({ "state": state, "port": port }));
    }

    fn follow(&self, lines: mpsc::Receiver<String>, sink: &Sink) {
        let mut open = true;
        while open {
            let mut batch = Vec::new();
            let mut changed = false;
            let Ok(first) = lines.recv() else { break };
            let mut text = Some(first);
            let until = Instant::now() + Duration::from_millis(50);
            while let Some(line) = text.take() {
                let mut inner = self.lock();
                if inner.state == State::Starting && line.contains("Done (") && line.contains("For help") {
                    inner.state = State::Running;
                    changed = true;
                    if std::mem::take(&mut inner.pending) && let Err(e) = inner.update() {
                        batch.push(inner.add(format!("Scripts could not be updated: {e}")));
                    }
                }
                batch.push(inner.add(line));
                drop(inner);
                match lines.recv_timeout(until.saturating_duration_since(Instant::now())) {
                    Ok(line) => text = Some(line),
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => open = false,
                }
            }
            sink("server-log", json!(batch));
            if changed {
                self.tell(sink);
            }
        }
        let child = {
            let mut inner = self.lock();
            inner.stdin = None;
            inner.child.take()
        };
        let code = child.and_then(|mut child| child.wait().ok()).and_then(|status| status.code());
        let line = {
            let mut inner = self.lock();
            let expected = inner.state == State::Stopping;
            inner.state = State::Stopped;
            inner.add(match code {
                Some(0) => "The server has stopped.".into(),
                _ if expected => "The server has stopped.".into(),
                Some(code) => format!("The server crashed (code {code})."),
                None => "The server was terminated.".into(),
            })
        };
        sink("server-log", json!([line]));
        self.tell(sink);
    }

    pub fn stop(&self, sink: &Sink) {
        let run = {
            let mut inner = self.lock();
            if !matches!(inner.state, State::Starting | State::Running) {
                return;
            }
            inner.state = State::Stopping;
            let _ = inner.send("stop");
            inner.run
        };
        self.tell(sink);
        let server = self.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_secs(25));
            server.kill(run);
        });
    }

    fn kill(&self, run: u64) {
        let mut inner = self.lock();
        if inner.run == run && let Some(child) = inner.child.as_mut() {
            let _ = child.kill();
        }
    }

    pub fn shutdown(&self) {
        let silent: Sink = Arc::new(|_, _| {});
        self.stop(&silent);
        let until = Instant::now() + Duration::from_secs(10);
        while self.lock().state != State::Stopped && Instant::now() < until {
            thread::sleep(Duration::from_millis(50));
        }
        let run = self.lock().run;
        self.kill(run);
    }

    pub fn leave(&self, root: Option<&Path>, sink: &Sink) {
        if self.lock().root.as_deref() != root {
            self.stop(sink);
        }
    }

    pub fn command(&self, line: &str) -> Result<(), String> {
        if line.contains(['\n', '\r']) {
            return Err("Send one command at a time.".into());
        }
        self.lock().send(line.trim().trim_start_matches('/'))
    }

    pub fn sync(&self, dir: &Path, root: &Path) -> Result<(), String> {
        let mut inner = self.lock();
        if inner.dir != dir || inner.root.as_deref() != Some(root) || !matches!(inner.state, State::Starting | State::Running) {
            return Ok(());
        }
        if inner.state == State::Starting {
            inner.pending = true;
            return Ok(());
        }
        inner.update()
    }
}

pub fn set_auto_update(dir: &Path, on: bool) -> Result<(), String> {
    let mut config = config(dir).ok_or("Set up the server first.")?;
    config.auto_update = on;
    save_config(dir, &config)
}

fn install(dir: &Path, wanted: &mut Config, sink: &Sink) -> Result<(), String> {
    let step = |text: &str| sink("server-progress", json!(text));
    let agent = agent();
    let (plugins, loads) = (dir.join("plugins"), dir.join("downloads"));
    for folder in [&plugins, &loads] {
        fs::create_dir_all(folder).map_err(|e| e.to_string())?;
    }

    step("Checking Java …");
    let version = get(&agent, &format!("{PAPER}/{}", wanted.minecraft))?;
    wanted.java = version["version"]["java"]["version"]["minimum"].as_u64().unwrap_or(21) as u32;
    find_java(wanted.java)?;

    step("Downloading Paper …");
    let builds = get(&agent, &format!("{PAPER}/{}/builds", wanted.minecraft))?;
    let (url, hash) = latest_paper(&builds).ok_or("There is no Paper for this Minecraft version.")?;
    if !url.starts_with("https://fill-data.papermc.io/") || hash.len() != 64 {
        return Err("Paper could not be downloaded.".into());
    }
    download(&agent, url, &loads.join("paper.jar"), hash)?;

    step("Downloading Skript …");
    let skript = plugin_version(&agent, SKRIPT, &wanted.minecraft, Some(&wanted.skript))?;
    let mut jars = vec![install_plugin(&agent, &skript, &loads)?];
    let mut seen: HashSet<String> = skript["project_id"].as_str().map(str::to_string).into_iter().collect();
    let mut queue: VecDeque<String> = wanted.addons.iter().map(|a| a.id.clone()).collect();
    while let Some(id) = queue.pop_front() {
        if !seen.insert(id.clone()) {
            continue;
        }
        if seen.len() > 60 {
            return Err("That's too many addons.".into());
        }
        let title = wanted.addons.iter().find(|a| a.id == id).map_or("A required plugin", |a| a.title.as_str());
        step(&format!("Downloading {title} …"));
        let version = plugin_version(&agent, &id, &wanted.minecraft, None).map_err(|e| format!("{title}: {e}"))?;
        jars.push(install_plugin(&agent, &version, &loads)?);
        let needed = version["dependencies"].as_array().cloned().unwrap_or_default();
        queue.extend(needed.iter().filter(|d| d["dependency_type"] == "required").filter_map(|d| d["project_id"].as_str().map(str::to_string)));
    }

    step("Setting up server …");
    let own = dir.join("own");
    fs::copy(loads.join("paper.jar"), dir.join("paper.jar")).map_err(|e| e.to_string())?;
    for name in &jars {
        fs::copy(loads.join(name), plugins.join(name)).map_err(|e| e.to_string())?;
    }
    for old in jars_in(&loads) {
        if old != "paper.jar" && !jars.contains(&old) {
            fs::remove_file(loads.join(old)).map_err(|e| e.to_string())?;
        }
    }
    for name in jars_in(&own) {
        fs::copy(own.join(&name), plugins.join(&name)).map_err(|e| e.to_string())?;
        jars.push(name);
    }
    for old in jars_in(&plugins) {
        if !jars.contains(&old) {
            fs::remove_file(plugins.join(old)).map_err(|e| e.to_string())?;
        }
    }
    let world = format!("world-{}", wanted.minecraft);
    set_properties(dir, &[("server-ip", "127.0.0.1"), ("level-name", &world)], false)?;
    let first = [("motd", "Testserver"), ("gamemode", "creative"), ("level-type", "minecraft\\:flat"), ("spawn-protection", "0"), ("view-distance", "8")];
    set_properties(dir, &first, true)?;
    fs::write(dir.join("eula.txt"), "eula=true\n").map_err(|e| e.to_string())?;
    wanted.jars = jars;
    save_config(dir, wanted)
}

#[cfg(windows)]
fn tie_to_app(child: &Child) -> Option<win32job::Job> {
    use std::os::windows::io::AsRawHandle;
    let mut limits = win32job::ExtendedLimitInfo::new();
    limits.limit_kill_on_job_close();
    let job = win32job::Job::create_with_limit_info(&limits).ok()?;
    job.assign_process(child.as_raw_handle() as isize).ok()?;
    Some(job)
}

#[cfg(not(windows))]
fn tie_to_app(_: &Child) {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::Temp;

    fn recorder() -> (Sink, Arc<Mutex<Vec<String>>>) {
        let seen = Arc::new(Mutex::new(Vec::new()));
        let copy = seen.clone();
        (Arc::new(move |name, value| copy.lock().unwrap().push(format!("{name} {value}"))), seen)
    }

    #[test]
    fn mirrors_scripts_and_reloads_only_what_is_needed() {
        let t = Temp::new("mirror");
        let (root, target) = (t.0.join("root"), t.0.join("target"));
        fs::create_dir_all(root.join("sub")).unwrap();
        fs::write(root.join("a.sk"), "1").unwrap();
        fs::write(root.join("sub/b.sk"), [0xe4u8]).unwrap();
        fs::write(root.join("notes.txt"), "x").unwrap();
        let none: Vec<String> = Vec::new();
        assert_eq!(mirror(&root, &target, false).unwrap(), none);
        assert_eq!(fs::read(target.join("sub/b.sk")).unwrap(), [0xe4u8]);
        assert!(!target.join("notes.txt").exists());
        assert_eq!(mirror(&root, &target, true).unwrap(), none);

        fs::write(root.join("a.sk"), "2").unwrap();
        assert_eq!(mirror(&root, &target, true).unwrap(), ["skript reload a.sk"]);
        fs::write(root.join("a.sk"), "3").unwrap();
        fs::write(root.join("sub/b.sk"), "3").unwrap();
        let mut both = mirror(&root, &target, true).unwrap();
        both.sort();
        assert_eq!(both, ["skript reload a.sk", "skript reload sub/b.sk"]);

        fs::rename(root.join("sub/b.sk"), root.join("sub/-b.sk")).unwrap();
        assert_eq!(mirror(&root, &target, true).unwrap(), ["skript disable sub/b.sk"]);
        assert!(!target.join("sub/-b.sk").exists());
        fs::rename(target.join("sub/b.sk"), target.join("sub/-b.sk")).unwrap();
        fs::write(root.join("sub/-b.sk"), "4").unwrap();
        assert_eq!(mirror(&root, &target, true).unwrap(), none);
        assert_eq!(fs::read_to_string(target.join("sub/-b.sk")).unwrap(), "4");

        fs::remove_file(root.join("a.sk")).unwrap();
        assert_eq!(mirror(&root, &target, true).unwrap(), ["skript disable a.sk"]);
        fs::rename(target.join("a.sk"), target.join("-a.sk")).unwrap();
        assert_eq!(mirror(&root, &target, true).unwrap(), none);
        assert!(!target.join("-a.sk").exists());
    }

    #[test]
    fn small_helpers() {
        assert_eq!(java_major("openjdk version \"25.0.5.1\" 2026"), Some(25));
        assert_eq!(java_major("java version \"1.8.0_401\""), Some(8));
        assert_eq!(java_major("openjdk version \"27\""), Some(27));
        assert_eq!(without_colors("\u{1b}[0;31mRed\u{1b}[m §aGreen"), "Red Green");
        for bad in ["", "../x", "a/b", "1.21?x", ".x", "a b"] {
            assert!(!is_plain(bad), "{bad}");
        }
        let builds = json!([{ "channel": "BETA", "downloads": {} }, { "channel": "STABLE", "downloads": { "server:default": { "url": "u", "checksums": { "sha256": "h" } } } }]);
        assert_eq!(latest_paper(&builds), Some(("u", "h")));
    }

    #[test]
    fn properties_keep_what_the_user_changed() {
        let t = Temp::new("properties");
        fs::write(t.0.join("server.properties"), "gamemode=survival\nserver-port=1\n").unwrap();
        set_properties(&t.0, &[("gamemode", "creative"), ("motd", "x")], true).unwrap();
        set_properties(&t.0, &[("server-port", "2")], false).unwrap();
        assert_eq!(fs::read_to_string(t.0.join("server.properties")).unwrap(), "gamemode=survival\nserver-port=2\nmotd=x\n");
    }

    #[cfg(windows)]
    #[test]
    fn follows_a_server_from_start_to_stop() {
        let t = Temp::new("process");
        let (dir, root) = (t.0.join("server"), t.0.join("root"));
        fs::create_dir_all(&dir).unwrap();
        fs::create_dir_all(&root).unwrap();
        fs::write(root.join("a.sk"), "1").unwrap();
        let mut fake = quiet(Path::new("powershell"));
        fake.args(["-NoProfile", "-Command", "while (($l = [Console]::In.ReadLine()) -ne $null) { [Console]::Out.WriteLine(\"> $l\"); if ($l -eq 'stop') { exit } }"]);
        let server = Server::default();
        let (sink, seen) = recorder();
        let wait = |text: &str| {
            let until = Instant::now() + Duration::from_secs(20);
            while !seen.lock().unwrap().iter().any(|e| e.contains(text)) {
                assert!(Instant::now() < until, "{text} is missing in {:?}", seen.lock().unwrap());
                thread::sleep(Duration::from_millis(20));
            }
        };
        server.launch(fake, &dir, &root, 25565, &sink).unwrap();
        assert!(server.launch(Command::new("x"), &dir, &root, 25565, &sink).is_err());
        assert!(dir.join(SCRIPTS).join("a.sk").exists());
        fs::write(root.join("a.sk"), "2").unwrap();
        server.sync(&dir, &root).unwrap();
        server.command("Done (1s)! For help, type").unwrap();
        wait("\"running\"");
        wait("> skript reload a.sk");
        seen.lock().unwrap().clear();
        fs::write(root.join("a.sk"), "3").unwrap();
        server.sync(&dir, &root).unwrap();
        wait("> skript reload a.sk");
        assert!(server.command("a\nb").is_err());
        server.leave(Some(&root), &sink);
        assert_eq!(server.lock().state, State::Running);
        server.leave(None, &sink);
        wait("The server has stopped.");
        wait("\"stopped\"");
        assert!(server.command("x").is_err());
    }

    #[test]
    #[ignore = "loads about 60 MB"]
    fn installs_a_real_server_that_waits_for_the_eula() {
        let t = Temp::new("install");
        let (sink, seen) = recorder();
        let mut wanted = Config { skript: "2.17.2".into(), minecraft: "26.3".into(), addons: vec![Addon { id: "skbee".into(), title: "SkBee".into() }], memory: 2, java: 0, jars: vec![], auto_update: true };
        assert!(Server::default().setup(&t.0, wanted.clone(), false, &sink).is_err());
        install(&t.0, &mut wanted, &sink).unwrap();
        println!("{:?} java {} {:?}", wanted.jars, wanted.java, seen.lock().unwrap());
        fs::remove_file(t.0.join("eula.txt")).unwrap();
        let root = t.0.join("root");
        fs::create_dir_all(&root).unwrap();
        assert!(Server::default().start(&t.0, &root, &sink).is_err());
        let mut java = quiet(&find_java(wanted.java).unwrap());
        java.current_dir(&t.0).args(["-Dterminal.jline=false", "-Dterminal.ansi=false", "-jar", "paper.jar", "--nogui"]);
        let server = Server::default();
        server.launch(java, &t.0, &root, 25565, &sink).unwrap();
        let until = Instant::now() + Duration::from_secs(90);
        while server.lock().state != State::Stopped && Instant::now() < until {
            thread::sleep(Duration::from_millis(100));
        }
        let text = server.lock().log.iter().map(|l| l.text.clone()).collect::<Vec<_>>().join("\n");
        println!("{text}");
        server.shutdown();
        assert!(text.to_lowercase().contains("eula"));
    }
}
