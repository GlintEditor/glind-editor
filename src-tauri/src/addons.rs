use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use yaml_rust2::{Yaml, YamlLoader};

#[derive(Serialize, Debug, PartialEq)]
pub struct Addon {
    pub name: String,
    pub version: String,
}

pub fn plugins_dir(root: &Path) -> Option<PathBuf> {
    root.ancestors().take(5).find(|d| d.file_name().is_some_and(|n| n.eq_ignore_ascii_case("plugins"))).map(Path::to_path_buf)
}

pub fn find(root: &Path) -> Vec<Addon> {
    let Some(entries) = plugins_dir(root).and_then(|d| fs::read_dir(d).ok()) else { return Vec::new() };
    let mut addons: Vec<Addon> = entries
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|e| e.eq_ignore_ascii_case("jar")))
        .filter_map(|p| inspect(&p))
        .collect();
    addons.sort_by_key(|a| a.name.to_lowercase());
    addons.dedup_by(|a, b| a.name == b.name);
    addons
}

fn inspect(jar: &Path) -> Option<Addon> {
    let mut zip = zip::ZipArchive::new(fs::File::open(jar).ok()?).ok()?;
    ["plugin.yml", "paper-plugin.yml"].iter().find_map(|name| {
        let mut text = String::new();
        zip.by_name(name).ok()?.take(256 * 1024).read_to_string(&mut text).ok()?;
        parse(&text)
    })
}

fn parse(text: &str) -> Option<Addon> {
    let docs = YamlLoader::load_from_str(text).ok()?;
    let doc = docs.first()?;
    let is_skript = |y: &Yaml| y.as_str().is_some_and(|s| s.eq_ignore_ascii_case("Skript"));
    let listed = ["depend", "softdepend"].iter().any(|k| doc[*k].as_vec().is_some_and(|v| v.iter().any(is_skript)));
    let paper = doc["dependencies"]["server"].as_hash().is_some_and(|h| h.keys().any(is_skript));
    if !listed && !paper {
        return None;
    }
    let version = match &doc["version"] {
        Yaml::String(s) | Yaml::Real(s) => s.clone(),
        Yaml::Integer(i) => i.to_string(),
        _ => String::new(),
    };
    Some(Addon { name: doc["name"].as_str()?.to_string(), version })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::tests::Temp;
    use std::io::Write;

    fn jar(path: &Path, file: &str, text: &str) {
        let mut zip = zip::ZipWriter::new(fs::File::create(path).unwrap());
        zip.start_file(file, zip::write::SimpleFileOptions::default()).unwrap();
        zip.write_all(text.as_bytes()).unwrap();
        zip.finish().unwrap();
    }

    #[test]
    fn finds_plugins_that_depend_on_skript() {
        let t = Temp::new("addons");
        let plugins = t.0.join("plugins");
        let scripts = plugins.join("Skript/scripts");
        fs::create_dir_all(&scripts).unwrap();
        jar(&plugins.join("a.jar"), "plugin.yml", "name: MyAddon\nversion: 1.2\ndepend: [Skript]\n");
        jar(&plugins.join("b.jar"), "paper-plugin.yml", "name: PaperAddon\nversion: '2.0.1'\ndependencies:\n  server:\n    Skript:\n      load: BEFORE\n");
        jar(&plugins.join("c.jar"), "plugin.yml", "name: Skript\nversion: 2.9\n");
        jar(&plugins.join("d.jar"), "plugin.yml", "name: Other\ndepend: [Vault]\n");
        fs::write(plugins.join("broken.jar"), "no zip").unwrap();
        let found: Vec<_> = find(&scripts).into_iter().map(|a| (a.name, a.version)).collect();
        assert_eq!(found, [("MyAddon".into(), "1.2".into()), ("PaperAddon".into(), "2.0.1".into())] as [(String, String); 2]);
        assert!(find(&t.0).is_empty());
    }
}
