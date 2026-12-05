//! Manejo de temas y fragmentos (snippets) compatibles con Urano y Urano.
//!
//! Soporta doble ruta en la bóveda:
//! - `<vault>/.urano/themes/<name>/theme.css` + `manifest.json`
//! - `<vault>/.urano/themes/<name>/theme.css` + `manifest.json`
//! - `<vault>/.urano/snippets/*.css`
//! - `<vault>/.urano/snippets/*.css`

use crate::services::vault::VaultService;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledTheme {
    pub name: String,
    pub version: Option<String>,
    pub author: Option<String>,
    pub author_url: Option<String>,
    pub dir: String,
    pub source: String,
    pub css_path: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct SnippetInfo {
    pub name: String,
    pub source: String,
    pub path: String,
}

#[derive(Debug, Deserialize)]
struct RawManifest {
    name: Option<String>,
    version: Option<String>,
    author: Option<String>,
    #[serde(rename = "authorUrl")]
    author_url: Option<String>,
}

fn get_theme_dirs(vault_path: &str, config_dir: Option<&str>) -> Vec<(PathBuf, &'static str)> {
    let v_path = Path::new(vault_path);
    let primary = VaultService::resolve_config_dir(v_path, config_dir).join("themes");
    let fallback = v_path.join(".urano").join("themes");
    if primary == fallback {
        vec![(primary, "urano")]
    } else {
        vec![(primary, "urano"), (fallback, "urano")]
    }
}

fn get_snippet_dirs(vault_path: &str, config_dir: Option<&str>) -> Vec<(PathBuf, &'static str)> {
    let v_path = Path::new(vault_path);
    let primary = VaultService::resolve_config_dir(v_path, config_dir).join("snippets");
    let fallback = v_path.join(".urano").join("snippets");
    if primary == fallback {
        vec![(primary, "urano")]
    } else {
        vec![(primary, "urano"), (fallback, "urano")]
    }
}

fn is_safe_single_name(name: &str) -> bool {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains('\0')
        || trimmed.contains("..")
    {
        return false;
    }
    let mut comps = Path::new(trimmed).components();
    matches!(comps.next(), Some(Component::Normal(_))) && comps.next().is_none()
}

fn is_safe_repo_slug(repo: &str) -> bool {
    let parts: Vec<&str> = repo.split('/').collect();
    if parts.len() != 2 {
        return false;
    }
    parts.iter().all(|part| {
        !part.is_empty()
            && *part != "."
            && *part != ".."
            && part
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
    })
}

fn find_theme_folder(dir: &Path, theme_name: &str) -> Option<PathBuf> {
    if !dir.is_dir() {
        return None;
    }
    let trimmed = theme_name.trim();
    if trimmed.is_empty() {
        return None;
    }

    if is_safe_single_name(trimmed) {
        let direct = dir.join(trimmed);
        if direct.is_dir() && direct.parent() == Some(dir) {
            return Some(direct);
        }
    }

    let entries = fs::read_dir(dir).ok()?;
    for entry in entries.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let manifest_file = p.join("manifest.json");
        if manifest_file.is_file() {
            if let Ok(str_data) = fs::read_to_string(&manifest_file) {
                if let Ok(m) = serde_json::from_str::<RawManifest>(&str_data) {
                    if m.name.as_deref().map(str::trim) == Some(trimmed) {
                        return Some(p);
                    }
                }
            }
        }
    }
    None
}

/// Lista todos los temas instalados en `.urano/themes`.
#[tauri::command]
pub fn list_installed_themes(
    vault_path: String,
    config_dir: Option<String>,
) -> Result<Vec<InstalledTheme>, String> {
    let mut themes = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for (dir, source) in get_theme_dirs(&vault_path, config_dir.as_deref()) {
        if !dir.exists() {
            continue;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_dir() {
                continue;
            }
            let theme_css = path.join("theme.css");
            if !theme_css.is_file() {
                continue;
            }

            let folder_name = match path.file_name().and_then(|n| n.to_str()) {
                Some(n) => n.to_string(),
                None => continue,
            };

            if seen.contains(&folder_name) {
                continue;
            }

            let manifest_path = path.join("manifest.json");
            let mut name = folder_name.clone();
            let mut version = None;
            let mut author = None;
            let mut author_url = None;

            if manifest_path.is_file() {
                if let Ok(raw_str) = fs::read_to_string(&manifest_path) {
                    if let Ok(manifest) = serde_json::from_str::<RawManifest>(&raw_str) {
                        if let Some(n) = manifest.name {
                            if !n.trim().is_empty() {
                                name = n;
                            }
                        }
                        version = manifest.version;
                        author = manifest.author;
                        author_url = manifest.author_url;
                    }
                }
            }

            seen.insert(folder_name);
            themes.push(InstalledTheme {
                name,
                version,
                author,
                author_url,
                dir: path.to_string_lossy().into_owned(),
                source: source.to_string(),
                css_path: theme_css.to_string_lossy().into_owned(),
            });
        }
    }

    themes.sort_by_key(|a| a.name.to_lowercase());
    Ok(themes)
}

/// Lee el contenido de `theme.css` para el tema especificado.
#[tauri::command]
pub fn read_theme_css(
    vault_path: String,
    theme_name: String,
    config_dir: Option<String>,
) -> Result<String, String> {
    if theme_name.contains('/') || theme_name.contains('\\') || theme_name.contains("..") {
        return Err(format!("Nombre de tema inválido: {theme_name}"));
    }
    for (dir, _) in get_theme_dirs(&vault_path, config_dir.as_deref()) {
        if let Some(theme_folder) = find_theme_folder(&dir, &theme_name) {
            let css_file = theme_folder.join("theme.css");
            if css_file.is_file() {
                return fs::read_to_string(&css_file).map_err(|e| e.to_string());
            }
        }
    }
    Err(format!("No se encontró el tema: {theme_name}"))
}

/// Desinstala un tema eliminando su carpeta de la bóveda de forma segura.
#[tauri::command]
pub fn uninstall_theme(
    vault_path: String,
    theme_name: String,
    config_dir: Option<String>,
) -> Result<(), String> {
    if theme_name.contains('/') || theme_name.contains('\\') || theme_name.contains("..") {
        return Err(format!("Nombre de tema inválido: {theme_name}"));
    }
    for (dir, _) in get_theme_dirs(&vault_path, config_dir.as_deref()) {
        if let Some(theme_folder) = find_theme_folder(&dir, &theme_name) {
            let canon_dir = fs::canonicalize(&dir).map_err(|e| e.to_string())?;
            let canon_target = fs::canonicalize(&theme_folder).map_err(|e| e.to_string())?;
            if canon_target.parent() != Some(canon_dir.as_path()) {
                return Err("Ruta de tema fuera del directorio de temas".to_string());
            }
            fs::remove_dir_all(&canon_target).map_err(|e| e.to_string())?;
            return Ok(());
        }
    }
    Err(format!("No se encontró el tema: {theme_name}"))
}

/// Abre la carpeta `themes` en el explorador de archivos nativo del SO.
#[tauri::command]
pub fn open_themes_folder(vault_path: String, config_dir: Option<String>) -> Result<(), String> {
    let dir = VaultService::resolve_config_dir(Path::new(&vault_path), config_dir.as_deref()).join("themes");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    open::that_detached(&dir).map_err(|e| format!("No se pudo abrir la carpeta de temas: {e}"))
}

/// Lista todos los archivos `.css` de snippets en `<configDir>/snippets`.
#[tauri::command]
pub fn list_css_snippets(
    vault_path: String,
    config_dir: Option<String>,
) -> Result<Vec<SnippetInfo>, String> {
    let mut snippets = Vec::new();
    let mut seen = std::collections::HashSet::new();

    for (dir, source) in get_snippet_dirs(&vault_path, config_dir.as_deref()) {
        if !dir.exists() {
            continue;
        }
        let entries = match fs::read_dir(&dir) {
            Ok(e) => e,
            Err(_) => continue,
        };

        for entry in entries.flatten() {
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            if !path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("css"))
                .unwrap_or(false)
            {
                continue;
            }

            let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else { continue };
            if stem.starts_with('.') {
                continue;
            }

            if seen.contains(stem) {
                continue;
            }
            seen.insert(stem.to_string());

            snippets.push(SnippetInfo {
                name: stem.to_string(),
                source: source.to_string(),
                path: path.to_string_lossy().into_owned(),
            });
        }
    }

    snippets.sort_by_key(|a| a.name.to_lowercase());
    Ok(snippets)
}

/// Lee el contenido CSS de un snippet.
#[tauri::command]
pub fn read_snippet_css(
    vault_path: String,
    snippet_name: String,
    config_dir: Option<String>,
) -> Result<String, String> {
    if !is_safe_single_name(&snippet_name) {
        return Err(format!("Nombre de snippet inválido: {snippet_name}"));
    }
    for (dir, _) in get_snippet_dirs(&vault_path, config_dir.as_deref()) {
        let direct = dir.join(format!("{snippet_name}.css"));
        if direct.is_file() {
            return fs::read_to_string(&direct).map_err(|e| e.to_string());
        }
        if let Ok(entries) = fs::read_dir(&dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file()
                    && path
                        .extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("css"))
                        .unwrap_or(false)
                    && path.file_stem().and_then(|s| s.to_str()) == Some(snippet_name.as_str())
                {
                    return fs::read_to_string(&path).map_err(|e| e.to_string());
                }
            }
        }
    }
    Err(format!("No se encontró el snippet: {snippet_name}"))
}

/// Abre la carpeta de snippets en el explorador nativo.
#[tauri::command]
pub fn open_snippets_folder(vault_path: String, config_dir: Option<String>) -> Result<(), String> {
    let dir = VaultService::resolve_config_dir(Path::new(&vault_path), config_dir.as_deref()).join("snippets");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    open::that_detached(&dir).map_err(|e| format!("No se pudo abrir la carpeta de fragmentos: {e}"))
}

/// Descarga e instala un tema de la comunidad desde GitHub directamente en `<configDir>/themes/<name>`.
#[tauri::command]
pub async fn install_community_theme(
    vault_path: String,
    repo: String,
    theme_name: String,
    branch: Option<String>,
    config_dir: Option<String>,
) -> Result<String, String> {
    if !is_safe_single_name(&theme_name) {
        return Err(format!("Nombre de tema inválido: {theme_name}"));
    }
    if !is_safe_repo_slug(&repo) {
        return Err(format!("Repositorio de tema inválido: {repo}"));
    }
    let target_dir = VaultService::resolve_config_dir(Path::new(&vault_path), config_dir.as_deref())
        .join("themes")
        .join(theme_name.trim());
    fs::create_dir_all(&target_dir).map_err(|e| format!("No se pudo crear la carpeta del tema: {e}"))?;

    let b = branch.unwrap_or_else(|| "HEAD".to_string());
    let client = reqwest::Client::builder()
        .user_agent("Urano/1.0 (Tauri Desktop)")
        .build()
        .map_err(|e| e.to_string())?;

    let css_url = format!("https://raw.githubusercontent.com/{repo}/{b}/theme.css");
    let resp = client.get(&css_url).send().await.map_err(|e| format!("Error de conexión: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Error HTTP {} al descargar theme.css desde {}", resp.status(), css_url));
    }
    let css_content = resp.text().await.map_err(|e| e.to_string())?;
    fs::write(target_dir.join("theme.css"), &css_content)
        .map_err(|e| format!("No se pudo guardar theme.css: {e}"))?;

    // Intentar descargar manifest.json si está disponible
    let manifest_url = format!("https://raw.githubusercontent.com/{repo}/{b}/manifest.json");
    if let Ok(manifest_resp) = client.get(&manifest_url).send().await {
        if manifest_resp.status().is_success() {
            if let Ok(manifest_content) = manifest_resp.text().await {
                let _ = fs::write(target_dir.join("manifest.json"), manifest_content);
            }
        }
    }

    Ok(css_content)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_vault(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "urano_theme_test_{}_{}",
            label,
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(".urano").join("themes")).unwrap();
        fs::create_dir_all(dir.join(".urano").join("snippets")).unwrap();
        dir
    }

    #[test]
    fn uninstall_theme_blocks_path_traversal() {
        let vault = make_temp_vault("traversal");
        let marker = vault.join("keep.md");
        fs::write(&marker, "important").unwrap();

        let res = uninstall_theme(vault.to_string_lossy().into_owned(), "../..".to_string(), None);
        assert!(res.is_err());
        assert!(marker.exists());

        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn uninstall_theme_matches_manifest_name_when_folder_differs() {
        let vault = make_temp_vault("manifest_mismatch");
        let folder = vault.join(".urano").join("themes").join("obsidian-minimal-repo");
        fs::create_dir_all(&folder).unwrap();
        fs::write(folder.join("theme.css"), "body { color: red; }").unwrap();
        fs::write(folder.join("manifest.json"), r#"{"name": "Minimal"}"#).unwrap();

        let res = uninstall_theme(vault.to_string_lossy().into_owned(), "Minimal".to_string(), None);
        assert!(res.is_ok());
        assert!(!folder.exists());

        let _ = fs::remove_dir_all(&vault);
    }

    #[test]
    fn snippets_support_uppercase_css_extension() {
        let vault = make_temp_vault("uppercase_css");
        let snippet_file = vault.join(".urano").join("snippets").join("Custom.CSS");
        fs::write(&snippet_file, "body { opacity: 1; }").unwrap();

        let list = list_css_snippets(vault.to_string_lossy().into_owned(), None).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].name, "Custom");

        let css = read_snippet_css(vault.to_string_lossy().into_owned(), "Custom".to_string(), None).unwrap();
        assert_eq!(css, "body { opacity: 1; }");

        let _ = fs::remove_dir_all(&vault);
    }
}
