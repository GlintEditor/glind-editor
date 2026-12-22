mod addons;
mod files;
mod git;
mod projects;
mod server;
mod updates;

use addons::Addon;
use files::FileEntry;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use server::{Server, Sink};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_updater::{Update, UpdaterExt};
use updates::{Completion, Github};

#[derive(Default)]
struct Pending(Mutex<Option<Update>>);

#[derive(Serialize)]
struct Release {
    version: String,
    notes: String,
}

#[derive(Default)]
struct Root(Mutex<Option<PathBuf>>);

impl Root {
    fn get(&self) -> Result<PathBuf, String> {
        self.0.lock().map_err(|e| e.to_string())?.clone().ok_or_else(|| "No folder is open.".into())
    }
}

#[derive(Serialize)]
struct Workspace {
    name: String,
    files: Vec<FileEntry>,
    folders: Vec<String>,
    addons: Vec<Addon>,
    open: Option<String>,
}

fn scripts_dir(chosen: &Path) -> PathBuf {
    ["plugins/Skript/scripts", "Skript/scripts", "scripts"]
        .iter()
        .map(|sub| chosen.join(sub))
        .find(|p| p.is_dir() && p.parent().and_then(Path::file_name).is_some_and(|n| n.eq_ignore_ascii_case("Skript")))
        .unwrap_or_else(|| chosen.to_path_buf())
}

fn load(root: &Path) -> Result<Workspace, String> {
    let named = addons::plugins_dir(root).and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_else(|| root.to_path_buf());
    Ok(Workspace {
        name: named.file_name().unwrap_or(named.as_os_str()).to_string_lossy().into_owned(),
        files: files::list(root, "sk").map_err(|e| e.to_string())?,
        folders: files::folders(root),
        addons: addons::find(root),
        open: None,
    })
}

fn remembered(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("workspace.json"))
}

fn extensions_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("extensions");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

#[tauri::command]
async fn pick_workspace(app: AppHandle, root: State<'_, Root>, single: bool) -> Result<Option<Workspace>, String> {
    let dialog = app.dialog().file();
    let chosen = if single {
        dialog.add_filter("Skript", &["sk"]).blocking_pick_file()
    } else {
        dialog.blocking_pick_folder()
    };
    let Some(chosen) = chosen else { return Ok(None) };
    let chosen = chosen.into_path().map_err(|e| e.to_string())?;
    let dir = if single { chosen.parent().ok_or("Folder not found.")?.to_path_buf() } else { scripts_dir(&chosen) };

    let mut workspace = open_dir(&app, &root, dir)?;
    if single {
        workspace.open = chosen.file_name().map(|n| n.to_string_lossy().into_owned());
    }
    Ok(Some(workspace))
}

fn open_dir(app: &AppHandle, root: &Root, dir: PathBuf) -> Result<Workspace, String> {
    let workspace = load(&dir)?;
    if let Ok(file) = remembered(app) {
        let _ = file.parent().map(fs::create_dir_all);
        let _ = fs::write(file, serde_json::json!({ "root": dir }).to_string());
    }
    app.state::<Server>().leave(Some(&dir), &sink(app));
    *root.0.lock().map_err(|e| e.to_string())? = Some(dir);
    Ok(workspace)
}

fn pick_parent(app: &AppHandle) -> Result<Option<PathBuf>, String> {
    let chosen = app.dialog().file().set_title("Choose location").blocking_pick_folder();
    chosen.map(|dir| dir.into_path().map_err(|e| e.to_string())).transpose()
}

#[tauri::command]
async fn create_project(app: AppHandle, root: State<'_, Root>, name: String) -> Result<Option<Workspace>, String> {
    let Some(parent) = pick_parent(&app)? else { return Ok(None) };
    let dir = projects::create(&parent, &name)?;
    open_dir(&app, &root, dir).map(Some)
}

#[tauri::command]
async fn clone_project(app: AppHandle, root: State<'_, Root>, url: String) -> Result<Option<Workspace>, String> {
    let name = projects::repo_name(&url)?.to_string();
    let Some(parent) = pick_parent(&app)? else { return Ok(None) };
    let dir = projects::new_dir(&parent, &name)?;
    let target = dir.clone();
    tauri::async_runtime::spawn_blocking(move || projects::clone(&url, &target)).await.map_err(|e| e.to_string())??;
    open_dir(&app, &root, scripts_dir(&dir)).map(Some)
}

#[tauri::command]
async fn close_project(app: AppHandle, root: State<'_, Root>) -> Result<(), String> {
    match fs::remove_file(remembered(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(e.to_string()),
        _ => {}
    }
    app.state::<Server>().leave(None, &sink(&app));
    *root.0.lock().map_err(|e| e.to_string())? = None;
    Ok(())
}

#[tauri::command]
async fn restore_workspace(app: AppHandle, root: State<'_, Root>) -> Result<Option<Workspace>, String> {
    let Ok(text) = fs::read_to_string(remembered(&app)?) else { return Ok(None) };
    let saved: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
    let Some(dir) = saved["root"].as_str().map(PathBuf::from).filter(|d| d.is_dir()) else { return Ok(None) };
    let workspace = load(&dir)?;
    *root.0.lock().map_err(|e| e.to_string())? = Some(dir);
    Ok(Some(workspace))
}

#[tauri::command]
async fn reload_workspace(root: State<'_, Root>) -> Result<Workspace, String> {
    load(&root.get()?)
}

#[tauri::command]
async fn list_extensions(app: AppHandle) -> Result<Vec<FileEntry>, String> {
    files::list(&extensions_dir(&app)?, "json").map_err(|e| e.to_string())
}

fn location(app: &AppHandle, root: &Root, extension: bool) -> Result<(PathBuf, &'static str), String> {
    if extension { Ok((extensions_dir(app)?, "json")) } else { Ok((root.get()?, "sk")) }
}

#[tauri::command]
async fn write_file(app: AppHandle, root: State<'_, Root>, extension: bool, path: String, content: String, expected: Option<String>) -> Result<(), String> {
    let (dir, kind) = location(&app, &root, extension)?;
    files::write(&dir, &path, kind, &content, expected.as_deref())
}

#[tauri::command]
async fn create_file(app: AppHandle, root: State<'_, Root>, extension: bool, path: String, content: String) -> Result<(), String> {
    let (dir, kind) = location(&app, &root, extension)?;
    files::create(&dir, &path, kind, &content)
}

#[tauri::command]
async fn create_folder(root: State<'_, Root>, path: String) -> Result<(), String> {
    files::create_folder(&root.get()?, &path)
}

#[tauri::command]
async fn rename_path(root: State<'_, Root>, from: String, to: String, folder: bool) -> Result<(), String> {
    files::rename(&root.get()?, &from, &to, "sk", folder)
}

#[tauri::command]
async fn remove_path(app: AppHandle, root: State<'_, Root>, extension: bool, path: String, folder: bool) -> Result<(), String> {
    let (dir, kind) = location(&app, &root, extension)?;
    blocking(move || files::remove(&dir, &path, kind, folder && !extension)).await
}

async fn in_repo<T: Send + 'static>(root: &Root, work: impl FnOnce(&Path) -> Result<T, String> + Send + 'static) -> Result<T, String> {
    let dir = root.get()?;
    tauri::async_runtime::spawn_blocking(move || work(&dir)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn git_status(root: State<'_, Root>) -> Result<Option<git::Status>, String> {
    in_repo(&root, git::status).await
}

#[tauri::command]
async fn git_init(root: State<'_, Root>) -> Result<(), String> {
    in_repo(&root, git::init).await
}

#[tauri::command]
async fn git_identity(root: State<'_, Root>, name: String, email: String) -> Result<(), String> {
    in_repo(&root, move |dir| git::set_identity(dir, &name, &email)).await
}

#[tauri::command]
async fn git_remote(root: State<'_, Root>, url: String) -> Result<(), String> {
    in_repo(&root, move |dir| git::set_remote(dir, &url)).await
}

#[tauri::command]
async fn git_commit(root: State<'_, Root>, paths: Vec<String>, message: String) -> Result<(), String> {
    in_repo(&root, move |dir| git::commit(dir, &paths, &message)).await
}

#[tauri::command]
async fn git_push(root: State<'_, Root>) -> Result<(), String> {
    in_repo(&root, git::push).await
}

#[tauri::command]
async fn git_pull(root: State<'_, Root>) -> Result<(), String> {
    in_repo(&root, git::pull).await
}

#[tauri::command]
async fn git_log(root: State<'_, Root>) -> Result<Vec<git::Commit>, String> {
    in_repo(&root, git::log).await
}

#[tauri::command]
async fn git_commit_files(root: State<'_, Root>, id: String) -> Result<Vec<git::Change>, String> {
    in_repo(&root, move |dir| git::commit_files(dir, &id)).await
}

#[tauri::command]
async fn git_content(root: State<'_, Root>, id: String, path: String) -> Result<Option<String>, String> {
    in_repo(&root, move |dir| git::content(dir, &id, &path)).await
}

#[tauri::command]
async fn git_restore(root: State<'_, Root>, id: String, path: Option<String>) -> Result<(), String> {
    in_repo(&root, move |dir| git::restore(dir, &id, path.as_deref())).await
}

fn sink(app: &AppHandle) -> Sink {
    let app = app.clone();
    Arc::new(move |name, value| {
        let _ = app.emit(name, value);
    })
}

fn server_dir(app: &AppHandle, root: &Root) -> Result<(PathBuf, PathBuf), String> {
    let root = root.get()?;
    let base = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    Ok((server::dir_for(&base, &root), root))
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| e.to_string())?
}

#[tauri::command]
async fn server_info(app: AppHandle, root: State<'_, Root>, server: State<'_, Server>) -> Result<server::Info, String> {
    Ok(server.info(&server_dir(&app, &root)?.0))
}

#[tauri::command]
async fn server_setup(app: AppHandle, root: State<'_, Root>, server: State<'_, Server>, config: server::Config, eula: bool) -> Result<(), String> {
    let (dir, _) = server_dir(&app, &root)?;
    let server = server.inner().clone();
    blocking(move || server.setup(&dir, config, eula, &sink(&app))).await
}

#[tauri::command]
async fn server_start(app: AppHandle, root: State<'_, Root>, server: State<'_, Server>) -> Result<(), String> {
    let (dir, root) = server_dir(&app, &root)?;
    let server = server.inner().clone();
    blocking(move || server.start(&dir, &root, &sink(&app))).await
}

#[tauri::command]
async fn server_stop(app: AppHandle, server: State<'_, Server>) -> Result<(), String> {
    server.stop(&sink(&app));
    Ok(())
}

#[tauri::command]
async fn server_command(server: State<'_, Server>, line: String) -> Result<(), String> {
    server.command(&line)
}

#[tauri::command]
async fn server_sync(app: AppHandle, root: State<'_, Root>, server: State<'_, Server>) -> Result<(), String> {
    let (dir, root) = server_dir(&app, &root)?;
    let server = server.inner().clone();
    blocking(move || server.sync(&dir, &root)).await
}

#[tauri::command]
async fn server_auto_update(app: AppHandle, root: State<'_, Root>, on: bool) -> Result<(), String> {
    server::set_auto_update(&server_dir(&app, &root)?.0, on)
}

#[tauri::command]
async fn server_add_jar(app: AppHandle, root: State<'_, Root>) -> Result<Option<Vec<String>>, String> {
    let (dir, _) = server_dir(&app, &root)?;
    let Some(jar) = app.dialog().file().add_filter("Plugin", &["jar"]).blocking_pick_file() else { return Ok(None) };
    server::add_jar(&dir, &jar.into_path().map_err(|e| e.to_string())?).map(Some)
}

#[tauri::command]
async fn server_remove_jar(app: AppHandle, root: State<'_, Root>, name: String) -> Result<Vec<String>, String> {
    server::remove_jar(&server_dir(&app, &root)?.0, &name)
}

#[tauri::command]
async fn show_folder(app: AppHandle, root: State<'_, Root>, extension: bool) -> Result<(), String> {
    let (dir, _) = location(&app, &root, extension)?;
    tauri_plugin_opener::open_path(dir, None::<&str>).map_err(|e| e.to_string())
}

fn completion_file(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("completion.json"))
}

#[tauri::command]
async fn completion_load(app: AppHandle) -> Result<Completion, String> {
    let file = completion_file(&app)?;
    blocking(move || Ok(updates::read(&file))).await
}

#[tauri::command]
async fn completion_latest() -> Result<Option<String>, String> {
    blocking(|| updates::latest(&Github::load())).await
}

#[tauri::command]
async fn completion_download(app: AppHandle, commit: String) -> Result<Completion, String> {
    let file = completion_file(&app)?;
    blocking(move || updates::download(&Github::load(), &commit, &file)).await
}

#[tauri::command]
async fn release_check(app: AppHandle, pending: State<'_, Pending>) -> Result<Option<Release>, String> {
    let github = Github::load();
    let Some(manifest) = github.release_manifest() else { return Ok(None) };
    let endpoint = manifest.parse().map_err(|_| "The address for app updates is invalid.".to_string())?;
    let updater = app.updater_builder().endpoints(vec![endpoint]).map_err(|e| e.to_string())?.pubkey(github.update_key).build().map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| format!("Checking for app updates failed: {e}"))?;
    let release = update.as_ref().map(|u| Release { version: u.version.clone(), notes: u.body.clone().unwrap_or_default() });
    *pending.0.lock().map_err(|e| e.to_string())? = update;
    Ok(release)
}

#[tauri::command]
async fn release_install(app: AppHandle, pending: State<'_, Pending>, server: State<'_, Server>) -> Result<(), String> {
    let update = pending.0.lock().map_err(|e| e.to_string())?.clone().ok_or("There is no update right now.")?;
    let mut done = 0;
    let mut last = 0;
    let bytes = update
        .download(
            |size, total| {
                done += size as u64;
                let percent = total.filter(|t| *t > 0).map_or(0, |t| done * 100 / t);
                if percent != last {
                    last = percent;
                    let _ = app.emit("release-progress", percent);
                }
            },
            || {},
        )
        .await
        .map_err(|e| format!("The update could not be downloaded: {e}"))?;
    let server = server.inner().clone();
    blocking(move || {
        server.shutdown();
        update.install(bytes).map_err(|e| format!("The update could not be installed: {e}"))
    })
    .await?;
    app.restart()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(Pending::default())
        .manage(Root::default())
        .manage(Server::default())
        .setup(|_app| {
            #[cfg(windows)]
            for window in _app.webview_windows().values() {
                let size = (24.0 * window.scale_factor()?).round() as u32;
                if let Ok(icon) = tauri::image::Image::from_icon_resource(32512, size, size) {
                    window.set_icon(icon)?;
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_workspace,
            create_project,
            clone_project,
            close_project,
            restore_workspace,
            reload_workspace,
            list_extensions,
            write_file,
            create_file,
            create_folder,
            show_folder,
            git_status,
            git_init,
            git_identity,
            git_remote,
            git_commit,
            git_push,
            git_pull,
            git_log,
            git_commit_files,
            git_content,
            git_restore,
            rename_path,
            remove_path,
            server_info,
            server_setup,
            server_start,
            server_stop,
            server_command,
            server_sync,
            server_auto_update,
            server_add_jar,
            server_remove_jar,
            completion_load,
            completion_latest,
            completion_download,
            release_check,
            release_install
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                app.state::<Server>().shutdown();
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;
    use files::tests::Temp;

    #[test]
    fn a_server_folder_leads_to_its_scripts() {
        let t = Temp::new("server");
        let scripts = t.0.join("plugins").join("Skript").join("scripts");
        fs::create_dir_all(&scripts).unwrap();
        for chosen in [t.0.clone(), t.0.join("plugins"), t.0.join("plugins/Skript"), scripts.clone()] {
            assert_eq!(scripts_dir(&chosen).canonicalize().unwrap(), scripts.canonicalize().unwrap());
        }
        assert_eq!(load(&scripts).unwrap().name, t.0.file_name().unwrap().to_string_lossy());
    }
}
