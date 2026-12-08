use crate::services::token_store;
use crate::services::vault::VaultService;
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::Utc;
use rand::RngCore;
use reqwest::header::CONTENT_TYPE;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Response, Server};
use url::Url;
use walkdir::WalkDir;

pub const DEFAULT_CLIENT_ID: &str = "";
pub const DEFAULT_CLIENT_SECRET: &str = "";
pub const ROOT_FOLDER_NAME: &str = "Urano Vaults";

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct GoogleUserProfile {
    pub email: String,
    pub name: String,
    pub picture: Option<String>,
}

/// Google session. Secrets are kept in the OS credential store (see `token_store`).
pub type StoredTokens = token_store::AuthFile<GoogleUserProfile>;

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct RemoteVaultInfo {
    pub id: String,
    pub name: String,
    pub modified_time: Option<String>,
    pub file_count: Option<usize>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct SyncSummary {
    pub uploaded: usize,
    pub downloaded: usize,
    pub deleted: usize,
    pub conflicts: usize,
    /// Files that failed to upload/download in this pass (the sync keeps going).
    pub errors: usize,
    /// Files tracked in the vault after this pass.
    pub total: usize,
    pub message: String,
    pub timestamp: String,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct ManifestFileEntry {
    pub drive_id: String,
    pub modified_ms: i64,
    pub hash: String,
}

#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct DriveSyncManifest {
    pub vault_name: String,
    pub remote_folder_id: String,
    pub last_synced_at: i64,
    pub files: HashMap<String, ManifestFileEntry>,
    /// Drive Changes API cursor: the next pass only asks for what changed after it.
    #[serde(default)]
    pub changes_page_token: Option<String>,
    /// Every Drive item (files and folders) under the vault folder, keyed by Drive id, as of
    /// `changes_page_token`. Rebuilt into vault-relative paths on each pass.
    #[serde(default)]
    pub remote_index: HashMap<String, DriveItem>,
    /// Unix time of the last full listing of the Drive folder (safety net, see
    /// `FULL_RESCAN_INTERVAL_SECS`).
    #[serde(default)]
    pub last_full_scan_at: i64,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq)]
pub struct DriveItem {
    pub id: String,
    pub name: String,
    #[serde(rename = "mimeType")]
    pub mime_type: String,
    #[serde(rename = "md5Checksum")]
    pub md5_checksum: Option<String>,
    #[serde(rename = "modifiedTime")]
    pub modified_time: Option<String>,
    pub trashed: Option<bool>,
    pub parents: Option<Vec<String>>,
}

/// Event emitted to the webview (`drive-sync:log`) for every file operation, so the
/// Settings "Activity log" shows per-file entries like Urano's sync log.
/// `kind`: `upload` | `download` | `trash` | `local_trash` | `conflict`.
#[derive(Debug, Serialize, Clone)]
pub struct SyncLogEvent {
    pub kind: String,
    pub file: Option<String>,
    pub detail: Option<String>,
}

fn emit_log(app: &AppHandle, kind: &str, file: Option<&str>, detail: Option<&str>) {
    let _ = app.emit(
        "drive-sync:log",
        SyncLogEvent {
            kind: kind.to_string(),
            file: file.map(|s| s.to_string()),
            detail: detail.map(|s| s.to_string()),
        },
    );
}

/// Live progress emitted to the webview (`drive-sync:progress`) so the Google Drive modal and
/// the status bar can show "Sincronizando… 3/12 · nota.md".
/// `phase`: `scan` | `upload` | `download` | `done`.
#[derive(Debug, Serialize, Clone)]
pub struct SyncProgressEvent {
    pub phase: String,
    pub current: usize,
    pub total: usize,
    pub file: Option<String>,
}

fn emit_progress(app: &AppHandle, phase: &str, current: usize, total: usize, file: Option<&str>) {
    let _ = app.emit(
        "drive-sync:progress",
        SyncProgressEvent {
            phase: phase.to_string(),
            current,
            total,
            file: file.map(|s| s.to_string()),
        },
    );
}

/// Parses one `KEY=value` line of a `.env` file. Supports `export KEY=value`, inline
/// comments after whitespace and single/double quoted values.
fn parse_dotenv_line(line: &str) -> Option<(String, String)> {
    let line = line.trim();
    if line.is_empty() || line.starts_with('#') {
        return None;
    }
    let line = line.strip_prefix("export ").unwrap_or(line).trim();
    let (key, value) = line.split_once('=')?;
    let key = key.trim();
    if key.is_empty() {
        return None;
    }
    let value = value.trim();
    let value = if let Some(quoted) = value.strip_prefix('"') {
        // Keep spaces inside quotes, stop at the closing quote when a comment follows.
        quoted.split('"').next().unwrap_or(quoted)
    } else if let Some(quoted) = value.strip_prefix('\'') {
        quoted.split('\'').next().unwrap_or(quoted)
    } else {
        value.split(" #").next().unwrap_or(value).trim()
    };
    Some((key.to_string(), value.to_string()))
}

/// Every `.env` the backend should look at, in priority order. `cargo` / `tauri dev`
/// run from `src-tauri/`, so both `src-tauri/.env` and the project root `../.env` are
/// covered (plus the executable folder for bundled builds).
fn dotenv_candidates() -> Vec<PathBuf> {
    fn push_unique(list: &mut Vec<PathBuf>, path: PathBuf) {
        if !list.iter().any(|existing| existing == &path) {
            list.push(path);
        }
    }

    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(cwd) = std::env::current_dir() {
        push_unique(&mut candidates, cwd.join(".env"));
        push_unique(&mut candidates, cwd.join("..").join(".env"));
        let mut dir = cwd.parent();
        for _ in 0..3 {
            let Some(d) = dir else { break };
            push_unique(&mut candidates, d.join(".env"));
            dir = d.parent();
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            push_unique(&mut candidates, dir.join(".env"));
        }
    }
    candidates
}

/// Loads `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (and anything else) from every `.env`
/// found for the current working directory. Variables already present in the environment
/// are never overridden. No external crate needed.
pub fn load_dotenv() {
    for path in dotenv_candidates() {
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        let mut loaded = 0;
        for raw_line in content.lines() {
            let Some((key, value)) = parse_dotenv_line(raw_line) else {
                continue;
            };
            if value.trim().is_empty() || std::env::var_os(&key).is_some() {
                continue;
            }
            std::env::set_var(&key, &value);
            loaded += 1;
        }
        if loaded > 0 {
            log::info!("Cargadas {} variables desde {}", loaded, path.display());
        }
    }
}

/// Reads `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`: first the process environment and,
/// only if missing, the manual `.env` / `../.env` lookup. This keeps `tauri dev`
/// (`cwd = src-tauri/`) and release builds working with the same project-root `.env`.
fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("No se pudo inicializar el cliente HTTP: {}", e))
}

fn env_or_dotenv(key: &str) -> Option<String> {
    if let Ok(value) = std::env::var(key) {
        let value = value.trim();
        if !value.is_empty() {
            return Some(value.to_string());
        }
    }

    for path in dotenv_candidates() {
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        for raw_line in content.lines() {
            if let Some((found_key, value)) = parse_dotenv_line(raw_line) {
                if found_key == key && !value.trim().is_empty() {
                    return Some(value.trim().to_string());
                }
            }
        }
    }
    None
}


/// Global lock preventing concurrent sync / download passes from racing on the manifest
/// or creating duplicate files in Google Drive.
static DRIVE_SYNC_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

fn drive_sync_lock() -> &'static tokio::sync::Mutex<()> {
    DRIVE_SYNC_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Sanitizes a single path segment coming from Google Drive so it cannot traverse outside the
/// vault or fail to write on Windows filesystems. Returns `None` for unsafe/empty segments.
fn sanitize_remote_segment(name: &str) -> Option<String> {
    if name.is_empty()
        || name == "."
        || name == ".."
        || name.contains('/')
        || name.contains('\\')
        || name.contains('\0')
    {
        return None;
    }

    let cleaned: String = name
        .chars()
        .map(|c| {
            if matches!(c, '<' | '>' | ':' | '"' | '|' | '?' | '*') || c.is_control() {
                '_'
            } else {
                c
            }
        })
        .collect();

    let trimmed = cleaned.trim_end_matches([' ', '.']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        return None;
    }

    let stem = trimmed.split('.').next().unwrap_or(trimmed).to_ascii_uppercase();
    if WINDOWS_RESERVED_NAMES.contains(&stem.as_str()) {
        Some(format!("_{}", trimmed))
    } else {
        Some(trimmed.to_string())
    }
}

/// Joins a `/`-separated relative path onto `vault_root`, refusing traversal, absolute paths,
/// or anything that escapes `vault_root` (Zip-Slip guard).
fn safe_vault_join(vault_root: &Path, rel_path: &str) -> Result<PathBuf, String> {
    if rel_path.is_empty() || rel_path.contains('\0') || rel_path.contains('\\') {
        return Err(format!("Ruta relativa inválida en sincronización: {}", rel_path));
    }
    let mut joined = vault_root.to_path_buf();
    let mut pushed = 0usize;
    for comp in Path::new(rel_path).components() {
        match comp {
            Component::Normal(seg) => {
                let seg_str = seg.to_string_lossy();
                if seg_str.is_empty() || seg_str == "." || seg_str == ".." {
                    return Err(format!("Ruta insegura detectada: {}", rel_path));
                }
                joined.push(seg);
                pushed += 1;
            }
            _ => return Err(format!("Ruta fuera de la bóveda bloqueada: {}", rel_path)),
        }
    }
    if pushed == 0 || !joined.starts_with(vault_root) || joined == vault_root {
        return Err(format!("Ruta fuera de la bóveda bloqueada: {}", rel_path));
    }
    Ok(joined)
}

/// Moves a local file to `<vault>/<configDir>/trash/<rel_path>` instead of deleting it outright.
fn move_to_local_trash(
    vault_path: &Path,
    config_dir: Option<&str>,
    rel_path: &str,
    abs_path: &Path,
) -> Result<(), String> {
    let trash_root = VaultService::resolve_config_dir(vault_path, config_dir).join("trash");
    let dest = safe_vault_join(&trash_root, rel_path)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("No se pudo crear carpeta de papelera: {}", e))?;
    }
    if fs::rename(abs_path, &dest).is_ok() {
        return Ok(());
    }
    fs::copy(abs_path, &dest).map_err(|e| {
        format!(
            "No se pudo copiar {} a la papelera local: {}",
            abs_path.display(),
            e
        )
    })?;
    fs::remove_file(abs_path).map_err(|e| {
        format!(
            "No se pudo eliminar {} tras moverlo a la papelera local: {}",
            abs_path.display(),
            e
        )
    })
}

/// `notes/Idea.md` → `notes/Idea (Conflicto 2026-11-03_10-15).md`, keeping the extension.
fn conflict_file_name(rel_path: &str, stamp: &str) -> String {
    match rel_path.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !stem.ends_with('/') && !ext.contains('/') => {
            format!("{} (Conflicto {}).{}", stem, stamp, ext)
        }
        _ => format!("{} (Conflicto {})", rel_path, stamp),
    }
}

fn html_escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

/// Dark page with the Urano logo served to the browser once Google redirects back to the
/// loopback server (success: "¡Sesión iniciada en Urano!…"; failure: the OAuth error).
fn oauth_result_page(success: bool, error: Option<&str>) -> String {
    const TEMPLATE: &str = r##"<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Urano · {{TITLE}}</title>
  <style>
    body { background: #141416; color: #e5e5e5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
    .card { background: #1c1c1f; border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 16px; padding: 40px 48px; text-align: center; box-shadow: 0 24px 48px rgba(0, 0, 0, 0.6); max-width: 440px; animation: pop 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275); }
    @keyframes pop { from { opacity: 0; transform: scale(0.95); } to { opacity: 1; transform: scale(1); } }
    .logo { width: 76px; height: 76px; margin: 0 auto 18px; display: block; filter: drop-shadow(0 10px 24px rgba(234, 88, 12, 0.35)); }
    h1 { font-size: 22px; font-weight: 600; margin: 0 0 12px; color: #ffffff; }
    p { font-size: 14px; line-height: 1.5; color: #9e9ea7; margin: 0; }
    .badge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 14px; border-radius: 20px; font-size: 12px; font-weight: 500; margin-top: 24px; background: {{BADGE_BG}}; color: {{BADGE_FG}}; }
  </style>
</head>
<body>
  <div class="card">
    <svg class="logo" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Urano">
      <defs>
        <linearGradient id="uranoFacetTop" x1="50" y1="8" x2="32" y2="42" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ff8c42"/><stop offset="100%" stop-color="#ea580c"/></linearGradient>
        <linearGradient id="uranoFacetRight" x1="50" y1="8" x2="78" y2="38" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fba160"/><stop offset="100%" stop-color="#d9480f"/></linearGradient>
        <linearGradient id="uranoFacetCenter" x1="32" y1="42" x2="68" y2="62" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ffd166"/><stop offset="50%" stop-color="#f97316"/><stop offset="100%" stop-color="#c2410c"/></linearGradient>
        <linearGradient id="uranoFacetLeft" x1="16" y1="48" x2="42" y2="78" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#ea580c"/><stop offset="100%" stop-color="#9a3412"/></linearGradient>
        <linearGradient id="uranoFacetBottomRight" x1="78" y1="38" x2="52" y2="92" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#d9480f"/><stop offset="100%" stop-color="#7c2d12"/></linearGradient>
        <linearGradient id="uranoFacetBottom" x1="42" y1="78" x2="52" y2="92" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#9a3412"/><stop offset="100%" stop-color="#431407"/></linearGradient>
      </defs>
      <circle cx="50" cy="50" r="28" fill="#f97316" opacity="0.22"/>
      <g>
        <polygon points="50,8 24,34 35,46 50,38" fill="url(#uranoFacetTop)" stroke="#ffb27d" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,8 50,38 72,42 80,26" fill="url(#uranoFacetRight)" stroke="#ffc49b" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,38 35,46 44,66 65,60 72,42" fill="url(#uranoFacetCenter)" stroke="#ffe49e" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="24,34 14,56 30,70 35,46" fill="url(#uranoFacetLeft)" stroke="#f97316" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="80,26 72,42 86,60 88,44" fill="#c2410c" stroke="#f97316" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="72,42 65,60 52,92 86,60" fill="url(#uranoFacetBottomRight)" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="35,46 30,70 52,92 44,66" fill="#9a3412" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="44,66 52,92 65,60" fill="url(#uranoFacetBottom)" stroke="#ea580c" stroke-width="0.8" stroke-linejoin="round"/>
        <polygon points="50,42 42,48 48,58 56,52" fill="#fff7ed" opacity="0.65"/>
      </g>
    </svg>
    <h1>{{TITLE}}</h1>
    <p>{{BODY}}</p>
    <div class="badge">{{BADGE}}</div>
  </div>
  {{SCRIPT}}
</body>
</html>"##;

    if success {
        TEMPLATE
            .replace("{{TITLE}}", "¡Sesión iniciada en Urano!")
            .replace(
                "{{BODY}}",
                "Tu cuenta de Google ha sido conectada con éxito. Ya puedes cerrar esta ventana y volver a la aplicación.",
            )
            .replace("{{BADGE}}", "✓ Sesión lista para sincronizar")
            .replace("{{BADGE_BG}}", "rgba(68, 207, 110, 0.12)")
            .replace("{{BADGE_FG}}", "#44cf6e")
            .replace(
                "{{SCRIPT}}",
                "<script>setTimeout(function () { try { window.close(); } catch (e) {} }, 3500);</script>",
            )
    } else {
        let badge = match error {
            Some(code) => format!("✕ {}", html_escape(code)),
            None => "✕ Sin código de autorización".to_string(),
        };
        TEMPLATE
            .replace("{{TITLE}}", "No se pudo iniciar sesión")
            .replace(
                "{{BODY}}",
                "Google no autorizó el acceso a Urano. Cierra esta ventana y vuelve a intentarlo desde la aplicación.",
            )
            .replace("{{BADGE}}", &badge)
            .replace("{{BADGE_BG}}", "rgba(251, 70, 76, 0.12)")
            .replace("{{BADGE_FG}}", "#fb464c")
            .replace("{{SCRIPT}}", "")
    }
}

/* ============================================================================
   Helper Functions (Paths & Credentials)
   ============================================================================ */

fn get_home_fallback_dir() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir())
}

fn get_legacy_tokens_path() -> PathBuf {
    get_home_fallback_dir()
        .join(".config")
        .join("urano")
        .join("tokens.json")
}

fn get_app_data_dir(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = fs::create_dir_all(&dir);
        return dir;
    }
    let dir = get_home_fallback_dir().join(".config").join("urano");
    let _ = fs::create_dir_all(&dir);
    dir
}

fn generate_oauth_state() -> String {
    let mut random_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    URL_SAFE_NO_PAD.encode(random_bytes)
}

fn get_auth_file_path(app: &AppHandle) -> PathBuf {
    get_app_data_dir(app).join("google_auth.json")
}

/// OAuth client used for "Sign in with Google". Never shown in the UI: `.env`
/// (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`) overrides the client baked into the
/// binary. If the process env does not carry them we read `.env` and `../.env` manually.
fn resolve_credentials() -> (String, String) {
    if let (Some(env_id), Some(env_secret)) = (
        env_or_dotenv("GOOGLE_CLIENT_ID"),
        env_or_dotenv("GOOGLE_CLIENT_SECRET"),
    ) {
        if !env_id.trim().is_empty() && !env_secret.trim().is_empty() {
            return (env_id.trim().to_string(), env_secret.trim().to_string());
        }
    }
    (DEFAULT_CLIENT_ID.to_string(), DEFAULT_CLIENT_SECRET.to_string())
}

fn compute_md5(data: &[u8]) -> String {
    use md5::{Digest, Md5};
    let mut hasher = Md5::new();
    hasher.update(data);
    format!("{:x}", hasher.finalize())
}

fn generate_pkce() -> (String, String) {
    let mut random_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    let verifier = URL_SAFE_NO_PAD.encode(random_bytes);

    let mut hasher = Sha256::new();
    hasher.update(verifier.as_bytes());
    let challenge = URL_SAFE_NO_PAD.encode(hasher.finalize());

    (verifier, challenge)
}

fn should_ignore_rel_path(rel_path: &str) -> bool {
    let lower = rel_path.to_lowercase();
    if lower == ".ds_store" || lower.ends_with("/.ds_store") {
        return true;
    }
    if lower == "thumbs.db" || lower.ends_with("/thumbs.db") {
        return true;
    }
    if lower.starts_with(".git/") || lower == ".git" {
        return true;
    }
    if lower.starts_with("node_modules/") || lower.contains("/node_modules/") {
        return true;
    }
    if let Some((first_seg, rest)) = lower.split_once('/') {
        if first_seg.starts_with('.')
            && (rest == "sync.db"
                || rest == "drive_sync_manifest.json"
                || rest == "file-recovery.json"
                || rest.starts_with("trash/"))
        {
            return true;
        }
    }
    if lower.ends_with("~") || lower.ends_with(".tmp") {
        return true;
    }
    false
}

fn get_mime_type(file_name: &str) -> &'static str {
    let lower = file_name.to_lowercase();
    if lower.ends_with(".md") || lower.ends_with(".markdown") {
        "text/markdown"
    } else if lower.ends_with(".canvas") || lower.ends_with(".json") || lower.ends_with(".base") {
        "application/json"
    } else if lower.ends_with(".txt") {
        "text/plain"
    } else if lower.ends_with(".css") {
        "text/css"
    } else if lower.ends_with(".png") {
        "image/png"
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg"
    } else if lower.ends_with(".gif") {
        "image/gif"
    } else if lower.ends_with(".webp") {
        "image/webp"
    } else if lower.ends_with(".svg") {
        "image/svg+xml"
    } else if lower.ends_with(".pdf") {
        "application/pdf"
    } else {
        "application/octet-stream"
    }
}

/* ============================================================================
   OAuth Token Management & Silent Refresh
   ============================================================================ */

/// Keeps Google's raw error body readable without dumping megabytes into the UI/log.
fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        let preview: String = text.chars().take(max).collect();
        format!("{}…", preview)
    }
}

/// Builds an error string that always carries the HTTP status (so callers can detect a
/// 401 and retry after refreshing the token) plus the exact body returned by Google.
async fn response_error(context: &str, resp: reqwest::Response) -> String {
    let status = resp.status();
    let body = resp.text().await.unwrap_or_default();
    let body = body.trim();
    if body.is_empty() {
        format!("{} (HTTP {})", context, status.as_u16())
    } else {
        format!(
            "{} (HTTP {}): {}",
            context,
            status.as_u16(),
            truncate_chars(body, 1200)
        )
    }
}

/// True when Google rejected the access token (expired/revoked) and a refresh + retry is
/// worth attempting. Permission errors (403) are deliberately not retried.
fn is_auth_error(error: &str) -> bool {
    let lower = error.to_lowercase();
    error.contains("(HTTP 401)")
        || lower.contains("401 unauthorized")
        || lower.contains("invalid credentials")
        || lower.contains("invalid authentication credentials")
        || lower.contains("unauthenticated")
}

async fn ensure_valid_token_impl(app: &AppHandle, force_refresh: bool) -> Result<String, String> {
    let auth_path = get_auth_file_path(app);
    if !auth_path.exists() {
        let legacy_path = get_legacy_tokens_path();
        if let Ok(content) = fs::read_to_string(&legacy_path) {
            if serde_json::from_str::<StoredTokens>(&content).is_ok() {
                let _ = fs::write(&auth_path, content);
                let _ = fs::remove_file(&legacy_path);
            }
        }
    }

    let mut stored: StoredTokens = token_store::load(&auth_path)
        .map_err(|err| {
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?
        .ok_or_else(|| {
            let err = "No se ha iniciado sesión en Google Drive".to_string();
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    let now = Utc::now().timestamp();
    if !force_refresh && now < stored.expires_at - 60 {
        return Ok(stored.access_token);
    }

    let refresh_token = stored
        .refresh_token
        .as_ref()
        .filter(|token| !token.trim().is_empty())
        .ok_or_else(|| {
            let err = "No hay refresh token disponible. Inicie sesión nuevamente.".to_string();
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?
        .clone();

    // If the stored client credentials are empty (older login or a changed .env), fall
    // back to the environment / project-root .env.
    if stored.client_id.trim().is_empty() || stored.client_secret.trim().is_empty() {
        let (client_id, client_secret) = resolve_credentials();
        if client_id.trim().is_empty() || client_secret.trim().is_empty() {
            return Err("Credenciales de Google OAuth no configuradas. Por favor configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env".to_string());
        }
        stored.client_id = client_id;
        stored.client_secret = client_secret;
    }

    let client = build_http_client()?;
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", stored.client_id.as_str()),
            ("client_secret", stored.client_secret.as_str()),
            ("refresh_token", refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error contactando servidor de Google: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error("Google rechazó la renovación de sesión", resp).await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    #[derive(Deserialize)]
    struct RefreshResp {
        access_token: String,
        expires_in: i64,
    }

    let ref_data: RefreshResp = resp.json().await.map_err(|e| {
        let err = format!("Error leyendo la respuesta de renovación de Google: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })?;
    stored.access_token = ref_data.access_token.clone();
    stored.expires_at = now + ref_data.expires_in;

    let _ = token_store::save(&auth_path, &stored);

    Ok(stored.access_token)
}

/// Returns a valid access token, refreshing it with the stored refresh token when it has
/// expired (or is about to expire).
pub async fn ensure_valid_token(app: &AppHandle) -> Result<String, String> {
    ensure_valid_token_impl(app, false).await
}

/// Forces a refresh even when `expires_at` still looks valid. Used after a 401: the token
/// can be revoked before its advertised expiry.
pub async fn refresh_access_token(app: &AppHandle) -> Result<String, String> {
    ensure_valid_token_impl(app, true).await
}


/* ============================================================================
   Google Drive API v3 Primitives
   ============================================================================ */

async fn find_or_create_remote_folder(
    client: &reqwest::Client,
    token: &str,
    folder_name: &str,
    parent_id: Option<&str>,
) -> Result<String, String> {
    let escaped_name = folder_name.replace('\\', "\\\\").replace('\'', "\\'");
    let mut query = format!(
        "name = '{}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        escaped_name
    );
    if let Some(parent) = parent_id {
        query.push_str(&format!(" and '{}' in parents", parent));
    }

    let url = format!(
        "https://www.googleapis.com/drive/v3/files?q={}&fields=files(id,name,mimeType)",
        urlencoding::encode(&query)
    );

    let resp = client
        .get(&url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error consultando carpetas en Google Drive: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error("Error consultando carpetas en Google Drive", resp).await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    #[derive(Deserialize)]
    struct ListResponse {
        files: Option<Vec<DriveItem>>,
    }

    let list_data: ListResponse = resp.json().await.map_err(|e| {
        let err = format!("Error leyendo la lista de carpetas de Google Drive: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })?;
    if let Some(files) = list_data.files {
        if let Some(first) = files.first() {
            return Ok(first.id.clone());
        }
    }

    // Create folder
    let mut metadata = serde_json::json!({
        "name": folder_name,
        "mimeType": "application/vnd.google-apps.folder"
    });
    if let Some(parent) = parent_id {
        metadata["parents"] = serde_json::json!([parent]);
    }

    let create_resp = client
        .post("https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType")
        .bearer_auth(token)
        .header(CONTENT_TYPE, "application/json")
        .json(&metadata)
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error creando la carpeta «{}» en Google Drive: {}", folder_name, e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !create_resp.status().is_success() {
        let err = response_error(
            &format!("Error creando la carpeta «{}» en Google Drive", folder_name),
            create_resp,
        )
        .await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    let created: DriveItem = create_resp.json().await.map_err(|e| {
        let err = format!("Error leyendo la carpeta creada en Google Drive: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })?;
    Ok(created.id)
}

async fn list_folder_children(
    client: &reqwest::Client,
    token: &str,
    parent_id: &str,
) -> Result<Vec<DriveItem>, String> {
    let mut all_items = Vec::new();
    let mut page_token: Option<String> = None;

    loop {
        let query = format!("'{}' in parents and trashed = false", parent_id);
        let mut url = format!(
            "https://www.googleapis.com/drive/v3/files?q={}&pageSize=1000&fields=nextPageToken,files(id,name,mimeType,md5Checksum,modifiedTime,trashed,parents)",
            urlencoding::encode(&query)
        );
        if let Some(pt) = &page_token {
            url.push_str(&format!("&pageToken={}", urlencoding::encode(pt)));
        }

        let resp = client
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| {
                let err = format!("Error listando archivos de Google Drive: {}", e);
                eprintln!("[Drive Sync Error] {}", err);
                err
            })?;

        if !resp.status().is_success() {
            let err = response_error("Error listando archivos de Google Drive", resp).await;
            eprintln!("[Drive Sync Error] {}", err);
            return Err(err);
        }

        #[derive(Deserialize)]
        struct PageResponse {
            files: Option<Vec<DriveItem>>,
            #[serde(rename = "nextPageToken")]
            next_page_token: Option<String>,
        }

        let data: PageResponse = resp.json().await.map_err(|e| {
            let err = format!("Error leyendo la lista de archivos de Google Drive: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;
        if let Some(files) = data.files {
            all_items.extend(files);
        }
        page_token = data.next_page_token;
        if page_token.is_none() {
            break;
        }
    }

    Ok(all_items)
}

/* ----------------------------------------------------------------------------
   Incremental remote listing (Drive Changes API)
   ---------------------------------------------------------------------------- */

const DRIVE_FOLDER_MIME: &str = "application/vnd.google-apps.folder";
const DRIVE_ITEM_FIELDS: &str = "id,name,mimeType,md5Checksum,modifiedTime,trashed,parents";
/// Even with the Changes API, list the whole Drive folder at least once a day so any
/// missed change is corrected.
const FULL_RESCAN_INTERVAL_SECS: i64 = 24 * 60 * 60;

#[derive(Debug, Deserialize)]
struct DriveChange {
    #[serde(rename = "fileId")]
    file_id: String,
    removed: Option<bool>,
    file: Option<DriveItem>,
}

/// Cursor for "everything that changes from now on". Taken before a full listing so no
/// change made during the listing is lost.
async fn get_start_page_token(client: &reqwest::Client, token: &str) -> Result<String, String> {
    let resp = client
        .get("https://www.googleapis.com/drive/v3/changes/startPageToken")
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("Error pidiendo el cursor de cambios de Google Drive: {}", e))?;
    if !resp.status().is_success() {
        return Err(response_error("Error pidiendo el cursor de cambios de Google Drive", resp).await);
    }
    #[derive(Deserialize)]
    struct StartToken {
        #[serde(rename = "startPageToken")]
        start_page_token: String,
    }
    let data: StartToken = resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo el cursor de cambios de Google Drive: {}", e))?;
    Ok(data.start_page_token)
}

/// Every change since `page_token`, plus the cursor to use next time.
async fn list_changes_since(
    client: &reqwest::Client,
    token: &str,
    page_token: &str,
) -> Result<(Vec<DriveChange>, String), String> {
    let mut changes = Vec::new();
    let mut current = page_token.to_string();
    loop {
        let url = format!(
            "https://www.googleapis.com/drive/v3/changes?pageToken={}&pageSize=1000&spaces=drive&includeRemoved=true&fields=nextPageToken,newStartPageToken,changes(fileId,removed,file({}))",
            urlencoding::encode(&current),
            DRIVE_ITEM_FIELDS
        );
        let resp = client
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| format!("Error pidiendo los cambios de Google Drive: {}", e))?;
        if !resp.status().is_success() {
            return Err(response_error("Error pidiendo los cambios de Google Drive", resp).await);
        }
        #[derive(Deserialize)]
        struct ChangesPage {
            changes: Option<Vec<DriveChange>>,
            #[serde(rename = "nextPageToken")]
            next_page_token: Option<String>,
            #[serde(rename = "newStartPageToken")]
            new_start_page_token: Option<String>,
        }
        let page: ChangesPage = resp
            .json()
            .await
            .map_err(|e| format!("Error leyendo los cambios de Google Drive: {}", e))?;
        changes.extend(page.changes.unwrap_or_default());
        match (page.next_page_token, page.new_start_page_token) {
            (Some(next), _) => current = next,
            (None, Some(new_start)) => return Ok((changes, new_start)),
            (None, None) => return Err("Google Drive no devolvió el siguiente cursor de cambios".to_string()),
        }
    }
}

/// Applies Drive changes to the index. Removed or trashed items leave it; anything else is
/// inserted or replaced (renames and moves included). Items outside the vault folder are
/// kept too and simply never resolve to a path in `build_remote_maps`.
fn apply_drive_changes(index: &mut HashMap<String, DriveItem>, changes: Vec<DriveChange>) {
    for change in changes {
        match change.file {
            Some(file) if change.removed != Some(true) && file.trashed != Some(true) => {
                index.insert(file.id.clone(), file);
            }
            _ => {
                index.remove(&change.file_id);
            }
        }
    }
}

/// Lists the whole Drive folder into `index` (files and folders, keyed by id).
async fn collect_remote_index_recursive(
    client: &reqwest::Client,
    token: &str,
    folder_id: &str,
    index: &mut HashMap<String, DriveItem>,
) -> Result<(), String> {
    let mut pending = vec![folder_id.to_string()];
    while let Some(parent) = pending.pop() {
        for child in list_folder_children(client, token, &parent).await? {
            if child.mime_type == DRIVE_FOLDER_MIME {
                let lower = child.name.to_lowercase();
                // Never synced (see `should_ignore_rel_path`): don't walk them.
                if lower != ".git" && lower != "node_modules" {
                    pending.push(child.id.clone());
                }
            }
            index.insert(child.id.clone(), child);
        }
    }
    Ok(())
}

/// Turns the id-keyed index into what the planner needs: files by vault-relative path and
/// folder ids by vault-relative path. Unsafe names, ignored
/// paths (and everything under them) and native Google Docs are skipped.
fn build_remote_maps(
    index: &HashMap<String, DriveItem>,
    root_id: &str,
) -> (HashMap<String, DriveItem>, HashMap<String, String>) {
    fn resolve(
        id: &str,
        index: &HashMap<String, DriveItem>,
        root_id: &str,
        memo: &mut HashMap<String, Option<String>>,
        depth: usize,
    ) -> Option<String> {
        if let Some(known) = memo.get(id) {
            return known.clone();
        }
        // Depth guard against parent cycles in a corrupt index.
        if depth > 256 {
            return None;
        }
        let item = index.get(id)?;
        let parent = item.parents.as_ref()?.first()?;
        let name = sanitize_remote_segment(&item.name)?;
        let path = if parent == root_id {
            Some(name)
        } else {
            let parent_item = index.get(parent.as_str())?;
            if parent_item.mime_type != DRIVE_FOLDER_MIME {
                None
            } else {
                resolve(parent, index, root_id, memo, depth + 1).map(|p| format!("{}/{}", p, name))
            }
        };
        let path = path.filter(|p| !should_ignore_rel_path(p));
        memo.insert(id.to_string(), path.clone());
        path
    }

    let mut memo: HashMap<String, Option<String>> = HashMap::new();
    let mut files: HashMap<String, DriveItem> = HashMap::new();
    let mut folders: HashMap<String, String> = HashMap::new();

    let mut ids: Vec<&String> = index.keys().collect();
    ids.sort();
    for id in ids {
        let Some(rel) = resolve(id, index, root_id, &mut memo, 0) else { continue };
        let item = &index[id];
        if item.mime_type == DRIVE_FOLDER_MIME {
            folders.entry(rel).or_insert_with(|| item.id.clone());
        } else if item.mime_type.starts_with("application/vnd.google-apps.") {
            continue;
        } else {
            // Same name twice in one folder: keep the most recently modified copy.
            let keep = match files.get(&rel) {
                Some(existing) => item.modified_time > existing.modified_time,
                None => true,
            };
            if keep {
                files.insert(rel, item.clone());
            }
        }
    }
    (files, folders)
}

const UPLOAD_FIELDS: &str = "fields=id,name,mimeType,md5Checksum,modifiedTime";

/// Step 1 of the safe upload: create the file record (metadata only) in `parent_id` with
/// `Content-Type: application/json`. Google Drive API v3 rejects `multipart/form-data`
/// against `uploadType=multipart`, so metadata and bytes are sent in separate requests.
async fn create_file_record(
    client: &reqwest::Client,
    token: &str,
    name: &str,
    parent_id: &str,
    mime_type: &str,
) -> Result<DriveItem, String> {
    let metadata = serde_json::json!({
        "name": name,
        "parents": [parent_id],
        "mimeType": mime_type
    });

    let resp = client
        .post("https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType")
        .bearer_auth(token)
        .header(CONTENT_TYPE, "application/json")
        .json(&metadata)
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error creando el archivo «{}» en Google Drive: {}", name, e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error(
            &format!("Error creando el archivo «{}» en Google Drive", name),
            resp,
        )
        .await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    resp.json().await.map_err(|e| {
        let err = format!("Error leyendo el archivo creado en Google Drive: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })
}

/// Step 2 (new files) and updates: `PATCH .../upload/drive/v3/files/{id}?uploadType=media`
/// with the raw file bytes and `Content-Type: application/octet-stream`.
async fn upload_file_content(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
    content: &[u8],
) -> Result<DriveItem, String> {
    let url = format!(
        "https://www.googleapis.com/upload/drive/v3/files/{}?uploadType=media&{}",
        urlencoding::encode(file_id),
        UPLOAD_FIELDS
    );

    let mut last_error = String::new();
    for attempt in 1..=3u32 {
        let sent = client
            .patch(&url)
            .bearer_auth(token)
            .header(CONTENT_TYPE, "application/octet-stream")
            .body(content.to_vec())
            .send()
            .await;

        match sent {
            Ok(resp) => {
                if resp.status().is_success() {
                    return resp.json().await.map_err(|e| {
                        let err =
                            format!("Error leyendo la respuesta de subida de Google Drive: {}", e);
                        eprintln!("[Drive Sync Error] {}", err);
                        err
                    });
                }

                let status = resp.status();
                let retryable = status.is_server_error() || status.as_u16() == 429;
                let err = response_error(
                    &format!("Error subiendo contenido del archivo {}", file_id),
                    resp,
                )
                .await;
                eprintln!("[Drive Sync Error] {}", err);
                if !retryable || attempt == 3 {
                    return Err(err);
                }
                last_error = err;
            }
            Err(e) => {
                let err = format!(
                    "Error subiendo contenido a Google Drive (intento {}/3): {}",
                    attempt, e
                );
                eprintln!("[Drive Sync Error] {}", err);
                last_error = err;
            }
        }

        if attempt < 3 {
            tokio::time::sleep(Duration::from_millis(500 * u64::from(attempt))).await;
        }
    }

    Err(last_error)
}

/// Creates a new file in `parent_id` with the real bytes of the local file:
///   1. `POST /drive/v3/files` (JSON metadata) to obtain the Drive file id;
///   2. `PATCH /upload/drive/v3/files/{id}?uploadType=media` with the raw bytes.
async fn upload_new_file(
    client: &reqwest::Client,
    token: &str,
    name: &str,
    parent_id: &str,
    mime_type: &str,
    content: &[u8],
) -> Result<DriveItem, String> {
    let created = create_file_record(client, token, name, parent_id, mime_type).await?;
    match upload_file_content(client, token, &created.id, content).await {
        Ok(item) => Ok(item),
        Err(err) => {
            // Clean up the 0-byte orphan created in step 1 so retries do not leave duplicates.
            let _ = trash_remote_file(client, token, &created.id).await;
            Err(err)
        }
    }
}

/// `PATCH .../upload/drive/v3/files/{id}?uploadType=media` — replaces the content of an
/// existing Drive file with the current local bytes.
async fn update_file_content(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
    content: &[u8],
) -> Result<DriveItem, String> {
    upload_file_content(client, token, file_id, content).await
}

async fn download_file_bytes(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<Vec<u8>, String> {
    let url = format!("https://www.googleapis.com/drive/v3/files/{}?alt=media", file_id);

    let resp = client
        .get(&url)
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error descargando archivo de Google Drive: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error(
            &format!("Error descargando el archivo {} de Google Drive", file_id),
            resp,
        )
        .await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }

    let bytes = resp.bytes().await.map_err(|e| {
        let err = format!("Error leyendo el contenido descargado de Google Drive: {}", e);
        eprintln!("[Drive Sync Error] {}", err);
        err
    })?;
    Ok(bytes.to_vec())
}

async fn trash_remote_file(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<(), String> {
    let url = format!("https://www.googleapis.com/drive/v3/files/{}", file_id);
    let resp = client
        .patch(&url)
        .bearer_auth(token)
        .header(CONTENT_TYPE, "application/json")
        .json(&serde_json::json!({ "trashed": true }))
        .send()
        .await
        .map_err(|e| {
            let err = format!("Error moviendo a papelera un archivo de Google Drive: {}", e);
            eprintln!("[Drive Sync Error] {}", err);
            err
        })?;

    if !resp.status().is_success() {
        let err = response_error(
            &format!("Error moviendo a papelera el archivo {} de Google Drive", file_id),
            resp,
        )
        .await;
        eprintln!("[Drive Sync Error] {}", err);
        return Err(err);
    }
    Ok(())
}

/// Returns the Drive id of the folder `dir_rel` (`""` = vault root, `"a/b"` = nested),
/// creating any missing segment. `folder_cache` is pre-filled with the remote listing so
/// existing folders cost no extra request.
async fn ensure_remote_folder(
    client: &reqwest::Client,
    token: &str,
    root_vault_id: &str,
    dir_rel: &str,
    folder_cache: &mut HashMap<String, String>,
) -> Result<String, String> {
    if dir_rel.is_empty() {
        return Ok(root_vault_id.to_string());
    }
    if let Some(id) = folder_cache.get(dir_rel) {
        return Ok(id.clone());
    }

    let mut current_parent_id = root_vault_id.to_string();
    let mut current_rel = String::new();
    for seg in dir_rel.split('/').filter(|s| !s.is_empty()) {
        if current_rel.is_empty() {
            current_rel = seg.to_string();
        } else {
            current_rel = format!("{}/{}", current_rel, seg);
        }

        if let Some(cached_id) = folder_cache.get(&current_rel) {
            current_parent_id = cached_id.clone();
        } else {
            let new_id =
                find_or_create_remote_folder(client, token, seg, Some(&current_parent_id)).await?;
            folder_cache.insert(current_rel.clone(), new_id.clone());
            current_parent_id = new_id;
        }
    }
    Ok(current_parent_id)
}

/// Drive id of the folder that must hold `rel_file_path` (`notes/a/b.md` → folder `notes/a`).
async fn ensure_remote_parent_folder(
    client: &reqwest::Client,
    token: &str,
    root_vault_id: &str,
    rel_file_path: &str,
    folder_cache: &mut HashMap<String, String>,
) -> Result<String, String> {
    let dir_rel = rel_file_path.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    ensure_remote_folder(client, token, root_vault_id, dir_rel, folder_cache).await
}

/* ============================================================================
   Tauri Commands
   ============================================================================ */

#[tauri::command]
pub async fn google_oauth_login(app: AppHandle) -> Result<GoogleUserProfile, String> {
    let (client_id, client_secret) = resolve_credentials();
    if client_id.trim().is_empty() || client_secret.trim().is_empty() {
        return Err("Credenciales de Google OAuth no configuradas. Por favor configura GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en .env".to_string());
    }
    let (verifier, challenge) = generate_pkce();
    let expected_state = generate_oauth_state();

    let server = Server::http("127.0.0.1:0").map_err(|e| e.to_string())?;
    let port = server
        .server_addr()
        .to_ip()
        .ok_or_else(|| "No se pudo obtener la IP local".to_string())?
        .port();

    let redirect_uri = format!("http://127.0.0.1:{}/callback", port);
    let scope = "https://www.googleapis.com/auth/drive.file openid email profile";

    let auth_url = format!(
        "https://accounts.google.com/o/oauth2/v2/auth?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={}&code_challenge_method=S256&state={}&access_type=offline&prompt=consent",
        urlencoding::encode(&client_id),
        urlencoding::encode(&redirect_uri),
        urlencoding::encode(scope),
        challenge,
        urlencoding::encode(&expected_state)
    );

    if let Err(e) = open::that(&auth_url) {
        log::warn!("No se pudo abrir el navegador automáticamente: {}", e);
    }

    /// Give the user up to five minutes to finish the consent screen before freeing the port.
    const OAUTH_TIMEOUT_SECS: u64 = 300;
    let state_for_thread = expected_state.clone();

    let auth_code = tokio::task::spawn_blocking(move || -> Result<String, String> {
        let deadline = Instant::now() + Duration::from_secs(OAUTH_TIMEOUT_SECS);
        loop {
            let remaining = deadline.saturating_duration_since(Instant::now());
            if remaining.is_zero() {
                return Err(
                    "Tiempo de espera agotado: no se completó el inicio de sesión en el navegador."
                        .to_string(),
                );
            }

            let request = server
                .recv_timeout(remaining)
                .map_err(|e| e.to_string())?
                .ok_or_else(|| {
                    "Tiempo de espera agotado: no se completó el inicio de sesión en el navegador."
                        .to_string()
                })?;

            let url_str = format!("http://127.0.0.1{}", request.url());
            let parsed_url = match Url::parse(&url_str) {
                Ok(u) => u,
                Err(_) => {
                    let _ = request.respond(Response::from_string("Bad Request").with_status_code(400));
                    continue;
                }
            };

            // Ignore unrelated browser probes (e.g. /favicon.ico, preconnect) and keep listening.
            if parsed_url.path() != "/callback" {
                let _ = request.respond(Response::from_string("Not Found").with_status_code(404));
                continue;
            }

            let mut code: Option<String> = None;
            let mut returned_state: Option<String> = None;
            let mut oauth_error: Option<String> = None;
            for (k, v) in parsed_url.query_pairs() {
                match k.as_ref() {
                    "code" => code = Some(v.to_string()),
                    "state" => returned_state = Some(v.to_string()),
                    "error" => oauth_error = Some(v.to_string()),
                    _ => {}
                }
            }

            let (html, result) = if returned_state.as_deref() != Some(state_for_thread.as_str()) {
                (
                    oauth_result_page(false, Some("invalid_state")),
                    Err("Estado OAuth inválido (posible CSRF). Intenta iniciar sesión nuevamente.".to_string()),
                )
            } else {
                match (code, oauth_error) {
                    (Some(c), _) => (oauth_result_page(true, None), Ok(c)),
                    (None, Some(e)) => (
                        oauth_result_page(false, Some(&e)),
                        Err(format!("Google rechazó el inicio de sesión: {}", e)),
                    ),
                    (None, None) => (
                        oauth_result_page(false, None),
                        Err("No se encontró el parámetro 'code' en la respuesta de Google".to_string()),
                    ),
                }
            };

            let response = Response::from_string(html).with_header(
                Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..]).unwrap(),
            );
            let _ = request.respond(response);

            return result;
        }
    })
    .await
    .map_err(|e| e.to_string())??;

    let client = build_http_client()?;
    let resp = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", client_id.as_str()),
            ("client_secret", client_secret.as_str()),
            ("code", auth_code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await
        .map_err(|e| format!("Error intercambiando código con Google: {}", e))?;

    if !resp.status().is_success() {
        let err_body = resp.text().await.unwrap_or_default();
        return Err(format!("Google rechazó la autorización: {}", err_body));
    }

    #[derive(Deserialize)]
    struct TokenResponse {
        access_token: String,
        expires_in: i64,
        refresh_token: Option<String>,
    }

    let token_data: TokenResponse = resp
        .json()
        .await
        .map_err(|e| format!("Error deserializando tokens: {}", e))?;

    let user_resp = client
        .get("https://www.googleapis.com/oauth2/v2/userinfo")
        .bearer_auth(&token_data.access_token)
        .send()
        .await
        .map_err(|e| format!("Error obteniendo perfil: {}", e))?;

    if !user_resp.status().is_success() {
        return Err(response_error("Error obteniendo perfil de Google", user_resp).await);
    }

    #[derive(Deserialize)]
    struct RawUser {
        email: String,
        name: Option<String>,
        picture: Option<String>,
    }

    let raw: RawUser = user_resp
        .json()
        .await
        .map_err(|e| format!("Error leyendo perfil de usuario: {}", e))?;

    let profile = GoogleUserProfile {
        email: raw.email.clone(),
        name: raw.name.unwrap_or_else(|| raw.email.clone()),
        picture: raw.picture,
    };

    let expires_at = Utc::now().timestamp() + token_data.expires_in;
    let stored = StoredTokens {
        access_token: token_data.access_token,
        refresh_token: token_data.refresh_token,
        expires_at,
        client_id,
        client_secret,
        user: Some(profile.clone()),
        in_keyring: false,
    };

    let auth_path = get_auth_file_path(&app);
    token_store::save(&auth_path, &stored)?;

    Ok(profile)
}

#[tauri::command]
pub async fn google_check_auth(app: AppHandle) -> Result<Option<GoogleUserProfile>, String> {
    let auth_path = get_auth_file_path(&app);
    // Profile only: read the metadata file without touching the credential store.
    let cached_user = fs::read_to_string(&auth_path)
        .ok()
        .and_then(|c| serde_json::from_str::<StoredTokens>(&c).ok())
        .and_then(|s| s.user);

    match ensure_valid_token(&app).await {
        Ok(token) => {
            if let Some(user) = cached_user {
                return Ok(Some(user));
            }

            // Fetch live profile if missing
            let client = build_http_client()?;
            if let Ok(resp) = client
                .get("https://www.googleapis.com/oauth2/v2/userinfo")
                .bearer_auth(token)
                .send()
                .await
            {
                if resp.status().is_success() {
                    #[derive(Deserialize)]
                    struct RawUser {
                        email: String,
                        name: Option<String>,
                        picture: Option<String>,
                    }
                    if let Ok(raw) = resp.json::<RawUser>().await {
                        let profile = GoogleUserProfile {
                            email: raw.email.clone(),
                            name: raw.name.unwrap_or_else(|| raw.email.clone()),
                            picture: raw.picture,
                        };
                        return Ok(Some(profile));
                    }
                }
            }
            Ok(None)
        }
        Err(err) => {
            // Preserve cached profile when offline/transient error so the user isn't logged out.
            let is_transient = err.contains("Error contactando servidor de Google")
                || err.contains("(HTTP 5")
                || err.contains("(HTTP 429)");
            if is_transient {
                if let Some(user) = cached_user {
                    return Ok(Some(user));
                }
            }
            Ok(None)
        }
    }
}

#[tauri::command]
pub async fn google_logout(app: AppHandle) -> Result<(), String> {
    token_store::delete(&get_auth_file_path(&app));
    let legacy_path = get_legacy_tokens_path();
    if legacy_path.exists() {
        let _ = fs::remove_file(legacy_path);
    }
    Ok(())
}

async fn list_remote_drive_vaults_impl(
    app: &AppHandle,
    force_refresh: bool,
) -> Result<Vec<RemoteVaultInfo>, String> {
    let token = if force_refresh {
        refresh_access_token(app).await?
    } else {
        ensure_valid_token(app).await?
    };
    let client = build_http_client()?;

    let root_vaults_id =
        find_or_create_remote_folder(&client, &token, ROOT_FOLDER_NAME, None).await?;
    let children = list_folder_children(&client, &token, &root_vaults_id).await?;

    let mut vaults = Vec::new();
    for child in children {
        if child.mime_type == "application/vnd.google-apps.folder" {
            vaults.push(RemoteVaultInfo {
                id: child.id,
                name: child.name,
                modified_time: child.modified_time,
                file_count: None,
            });
        }
    }
    vaults.sort_by_key(|a| a.name.to_lowercase());

    Ok(vaults)
}

#[tauri::command]
pub async fn list_remote_drive_vaults(app: AppHandle) -> Result<Vec<RemoteVaultInfo>, String> {
    match list_remote_drive_vaults_impl(&app, false).await {
        Ok(vaults) => Ok(vaults),
        Err(err) => {
            eprintln!("[Drive Sync Error] {}", err);
            if is_auth_error(&err) {
                eprintln!("[Drive Sync Error] Token rechazado al listar bóvedas; renovando y reintentando…");
                let retried = list_remote_drive_vaults_impl(&app, true).await;
                if let Err(ref retry_err) = retried {
                    eprintln!("[Drive Sync Error] {}", retry_err);
                }
                retried
            } else {
                Err(err)
            }
        }
    }
}

/* ----------------------------------------------------------------------------
   Differential sync: plan → execute
   ---------------------------------------------------------------------------- */

/// One file operation decided by comparing the local vault, the Drive folder and the
/// manifest of the previous pass. Planning first lets the UI show an exact `current/total`.
#[derive(Debug)]
enum PlannedOp {
    /// New local file (or edited after being deleted remotely): create it in Drive.
    UploadNew { rel: String, abs: PathBuf, mtime: i64 },
    /// Edited locally, untouched remotely: replace the Drive content (PATCH).
    UpdateRemote { rel: String, abs: PathBuf, mtime: i64, file_id: String },
    /// Edited remotely or created on another device: download into the vault.
    /// `local_hash` is the md5 of the local file when the vault was scanned (`None` if it
    /// did not exist). Right before writing, the file is hashed again: if it changed in the
    /// meantime (e.g. the editor autosaved while the sync was running) the remote version is
    /// kept as a "(Conflicto …)" copy instead of overwriting the user's edits.
    Download { rel: String, file_id: String, remote_hash: String, local_hash: Option<String> },
    /// Edited on both sides: keep the remote copy as "(Conflicto …)" and push the local one.
    Conflict { rel: String, abs: PathBuf, mtime: i64, file_id: String },
    /// Deleted on another device while untouched here: move the local copy to `.urano/trash`.
    /// `hash` is the md5 at scan time; if the file was edited during the sync it is kept.
    LocalTrash { rel: String, abs: PathBuf, hash: String },
    /// Deleted locally: move the Drive file to the trash.
    RemoteTrash { rel: String, file_id: String },
}

impl PlannedOp {
    fn rel(&self) -> &str {
        match self {
            PlannedOp::UploadNew { rel, .. }
            | PlannedOp::UpdateRemote { rel, .. }
            | PlannedOp::Download { rel, .. }
            | PlannedOp::Conflict { rel, .. }
            | PlannedOp::LocalTrash { rel, .. }
            | PlannedOp::RemoteTrash { rel, .. } => rel,
        }
    }

    fn phase(&self) -> &'static str {
        match self {
            PlannedOp::Download { .. } | PlannedOp::LocalTrash { .. } => "download",
            _ => "upload",
        }
    }
}

struct LocalFile {
    abs: PathBuf,
    hash: String,
    mtime: i64,
}

/// Recursively scans the vault: every regular file (`.md`, `.canvas`, images, …) keyed by its
/// `/`-separated relative path, every directory so the Drive tree mirrors it, and any existing
/// files that could not be read (e.g. locked on Windows) so sync never mistakes them for local
/// deletions. Hidden entries other than `.urano`, `.git`, `node_modules`, the sync manifest and
/// `.urano/trash` are skipped (see `should_ignore_rel_path`).
fn scan_local_vault(
    v_path: &Path,
    config_dir: Option<&str>,
) -> (HashMap<String, LocalFile>, Vec<String>, HashSet<String>) {
    let mut files: HashMap<String, LocalFile> = HashMap::new();
    let mut dirs: Vec<String> = Vec::new();
    let mut unreadable_files: HashSet<String> = HashSet::new();
    let cfg_name = VaultService::resolve_config_dir_name(config_dir);
    let trash_prefix = format!("{}/trash", cfg_name);

    let walker = WalkDir::new(v_path)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 {
                return true;
            }
            let name = e.file_name().to_string_lossy();
            if name.starts_with('.') && name != ".urano" && name != cfg_name.as_str() {
                return false;
            }
            name != "node_modules"
        });

    for entry in walker.flatten() {
        if entry.depth() == 0 {
            continue;
        }
        let p = entry.path();
        let Ok(rel) = p.strip_prefix(v_path) else { continue };
        let rel_str = rel.to_string_lossy().replace('\\', "/");
        if should_ignore_rel_path(&rel_str) {
            continue;
        }

        if entry.file_type().is_dir() {
            if !rel_str.starts_with(".urano/trash") && !rel_str.starts_with(&trash_prefix) {
                dirs.push(rel_str);
            }
            continue;
        }
        if !entry.file_type().is_file() {
            continue;
        }

        let Ok(bytes) = fs::read(p) else {
            eprintln!(
                "[Drive Sync Error] No se pudo leer {} para sincronizar",
                p.display()
            );
            log::warn!("No se pudo leer {} para sincronizar", p.display());
            unreadable_files.insert(rel_str);
            continue;
        };
        let hash = compute_md5(&bytes);
        let mtime = entry
            .metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        files.insert(rel_str, LocalFile { abs: p.to_path_buf(), hash, mtime });
    }

    // Parents before children so `ensure_remote_folder` creates them in order.
    dirs.sort_by(|a, b| a.matches('/').count().cmp(&b.matches('/').count()).then(a.cmp(b)));
    (files, dirs, unreadable_files)
}

fn plan_sync(
    local_files: &HashMap<String, LocalFile>,
    remote_files: &HashMap<String, DriveItem>,
    unreadable_files: &HashSet<String>,
    manifest: &mut DriveSyncManifest,
) -> Vec<PlannedOp> {
    let mut ops: Vec<PlannedOp> = Vec::new();

    let mut local_paths: Vec<&String> = local_files.keys().collect();
    local_paths.sort();

    for rel_path in local_paths {
        let local = &local_files[rel_path];
        let manifest_entry = manifest.files.get(rel_path).cloned();
        let remote_item = remote_files.get(rel_path);

        match (manifest_entry, remote_item) {
            // New file locally (not in manifest, not in Drive)
            (None, None) => ops.push(PlannedOp::UploadNew {
                rel: rel_path.clone(),
                abs: local.abs.clone(),
                mtime: local.mtime,
            }),

            // Known on both sides → differential check
            (Some(entry), Some(r_file)) => {
                let r_hash = r_file.md5_checksum.as_deref().unwrap_or("");
                let local_changed = local.hash != entry.hash;
                let remote_changed = !r_hash.is_empty() && r_hash != entry.hash;

                if local_changed && remote_changed && local.hash != r_hash {
                    ops.push(PlannedOp::Conflict {
                        rel: rel_path.clone(),
                        abs: local.abs.clone(),
                        mtime: local.mtime,
                        file_id: r_file.id.clone(),
                    });
                } else if local_changed && !remote_changed {
                    ops.push(PlannedOp::UpdateRemote {
                        rel: rel_path.clone(),
                        abs: local.abs.clone(),
                        mtime: local.mtime,
                        file_id: r_file.id.clone(),
                    });
                } else if remote_changed && !local_changed {
                    ops.push(PlannedOp::Download {
                        rel: rel_path.clone(),
                        file_id: r_file.id.clone(),
                        remote_hash: r_hash.to_string(),
                        local_hash: Some(local.hash.clone()),
                    });
                } else {
                    // Identical (or both converged to the same content): just refresh the pairing.
                    manifest.files.insert(
                        rel_path.clone(),
                        ManifestFileEntry {
                            drive_id: r_file.id.clone(),
                            modified_ms: local.mtime,
                            hash: local.hash.clone(),
                        },
                    );
                }
            }

            // Exists locally and in Drive but was never paired (first sync of an existing vault)
            (None, Some(r_file)) => {
                let r_hash = r_file.md5_checksum.as_deref().unwrap_or("");
                if local.hash == r_hash {
                    manifest.files.insert(
                        rel_path.clone(),
                        ManifestFileEntry {
                            drive_id: r_file.id.clone(),
                            modified_ms: local.mtime,
                            hash: local.hash.clone(),
                        },
                    );
                } else {
                    ops.push(PlannedOp::Conflict {
                        rel: rel_path.clone(),
                        abs: local.abs.clone(),
                        mtime: local.mtime,
                        file_id: r_file.id.clone(),
                    });
                }
            }

            // Registered in manifest but gone from Drive → deleted on another device
            (Some(entry), None) => {
                if local.hash == entry.hash {
                    ops.push(PlannedOp::LocalTrash {
                        rel: rel_path.clone(),
                        abs: local.abs.clone(),
                        hash: local.hash.clone(),
                    });
                } else {
                    // Edited here after the remote deletion: local edits win, re-upload it.
                    manifest.files.remove(rel_path);
                    ops.push(PlannedOp::UploadNew {
                        rel: rel_path.clone(),
                        abs: local.abs.clone(),
                        mtime: local.mtime,
                    });
                }
            }
        }
    }

    // Remote files that do not exist locally
    let mut remote_paths: Vec<&String> = remote_files
        .keys()
        .filter(|rel| !local_files.contains_key(*rel) && !unreadable_files.contains(*rel))
        .collect();
    remote_paths.sort();
    for r_rel in remote_paths {
        let r_item = &remote_files[r_rel];
        if let Some(entry) = manifest.files.get(r_rel) {
            let r_hash = r_item.md5_checksum.as_deref().unwrap_or("");
            let remote_changed = !r_hash.is_empty() && r_hash != entry.hash;
            if remote_changed {
                // Edited on another device while deleted here → remote edit wins, download it.
                ops.push(PlannedOp::Download {
                    rel: r_rel.clone(),
                    file_id: r_item.id.clone(),
                    remote_hash: r_hash.to_string(),
                    local_hash: None,
                });
            } else {
                // Deleted locally since the last pass → trash on Drive
                ops.push(PlannedOp::RemoteTrash {
                    rel: r_rel.clone(),
                    file_id: r_item.id.clone(),
                });
            }
        } else {
            // New file from another device → download
            ops.push(PlannedOp::Download {
                rel: r_rel.clone(),
                file_id: r_item.id.clone(),
                remote_hash: r_item.md5_checksum.clone().unwrap_or_default(),
                local_hash: None,
            });
        }
    }

    ops
}

/// md5 of the file currently at `path`, `None` when it does not exist. Used right before a
/// download overwrites (or a remote deletion trashes) a local file, to detect edits made
/// after the vault was scanned. Any other read error is returned so the operation is skipped
/// instead of risking the user's data.
fn current_local_hash(path: &Path) -> Result<Option<String>, String> {
    match fs::read(path) {
        Ok(bytes) => Ok(Some(compute_md5(&bytes))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(format!(
            "No se pudo comprobar {} antes de sobrescribirlo: {}",
            path.display(),
            e
        )),
    }
}

/// Writes `bytes` at `dest`, creating parent folders; returns the md5 of what was written.
fn write_downloaded_file(dest: &Path, bytes: &[u8]) -> Result<(), String> {
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(dest, bytes).map_err(|e| e.to_string())
}

/// Full differential sync of the open vault with `Urano Vaults/<vault_name>` in Google Drive:
///   1. ensure the root folder `Urano Vaults` exists;
///   2. find or create the subfolder named exactly `vault_name`;
///   3. walk `vault_path` recursively, mirror its folders and upload every file with its real
///      content (metadata POST + media PATCH);
///   4. PATCH files edited locally, download files edited or created remotely, keep both
///      versions on conflicts and propagate deletions through the trash on each side.
///
/// Per-file failures are logged (`drive-sync:log` kind `error`) and counted but never abort
/// the pass, so one unreadable file cannot leave the whole vault un-synced.
async fn sync_vault_with_drive_impl(
    app: AppHandle,
    vault_path: String,
    vault_name: String,
    config_dir: Option<String>,
    force_refresh: bool,
) -> Result<SyncSummary, String> {
    let token = if force_refresh {
        refresh_access_token(&app).await?
    } else {
        ensure_valid_token(&app).await?
    };
    let client = build_http_client()?;
    let v_path = Path::new(&vault_path);

    if !v_path.is_dir() {
        return Err(format!("La ruta de la bóveda no existe: {}", vault_path));
    }
    let vault_name = vault_name.trim().to_string();
    if vault_name.is_empty() {
        return Err("El nombre de la bóveda no puede estar vacío".to_string());
    }

    emit_progress(&app, "scan", 0, 0, None);

    // 1-2. Root "Urano Vaults" folder, then the subfolder for this vault
    let root_vaults_id =
        find_or_create_remote_folder(&client, &token, ROOT_FOLDER_NAME, None).await?;
    let vault_remote_id =
        find_or_create_remote_folder(&client, &token, &vault_name, Some(&root_vaults_id)).await?;

    // Manifest of the previous pass (<configDir>/drive_sync_manifest.json, falling back to .urano)
    let cfg_dir = VaultService::resolve_config_dir(v_path, config_dir.as_deref());
    let _ = fs::create_dir_all(&cfg_dir);
    let manifest_path = cfg_dir.join("drive_sync_manifest.json");
    let legacy_manifest_path = v_path.join(".urano").join("drive_sync_manifest.json");

    let mut manifest: DriveSyncManifest = fs::read_to_string(&manifest_path)
        .or_else(|_| fs::read_to_string(&legacy_manifest_path))
        .ok()
        .and_then(|data| serde_json::from_str(&data).ok())
        .unwrap_or_default();
    if manifest.remote_folder_id != vault_remote_id {
        // Linked to a different Drive folder (renamed vault / first sync): forget old ids.
        manifest.files.clear();
        manifest.remote_index.clear();
        manifest.changes_page_token = None;
    }
    manifest.vault_name = vault_name.clone();
    manifest.remote_folder_id = vault_remote_id.clone();

    // 3. Scan both sides
    let (local_files, local_dirs, unreadable_files) = scan_local_vault(v_path, config_dir.as_deref());

    // Remote side: only what changed since the last pass (Changes API) when possible,
    // otherwise a full listing of the Drive folder.
    let now_ts = Utc::now().timestamp();
    let mut remote_index = std::mem::take(&mut manifest.remote_index);
    let mut incremental = false;
    if let Some(page_token) = manifest.changes_page_token.clone() {
        if !remote_index.is_empty() && now_ts - manifest.last_full_scan_at < FULL_RESCAN_INTERVAL_SECS {
            match list_changes_since(&client, &token, &page_token).await {
                Ok((changes, next_token)) => {
                    apply_drive_changes(&mut remote_index, changes);
                    manifest.changes_page_token = Some(next_token);
                    incremental = true;
                }
                Err(err) if is_auth_error(&err) => return Err(err),
                Err(err) => {
                    // Expired cursor, quota hiccup…: fall back to a full listing.
                    log::warn!("Cambios incrementales de Drive no disponibles: {}", err);
                }
            }
        }
    }
    if !incremental {
        let start_token = get_start_page_token(&client, &token).await?;
        remote_index.clear();
        collect_remote_index_recursive(&client, &token, &vault_remote_id, &mut remote_index).await?;
        manifest.changes_page_token = Some(start_token);
        manifest.last_full_scan_at = now_ts;
    }
    let (remote_files, mut folder_cache) = build_remote_maps(&remote_index, &vault_remote_id);
    manifest.remote_index = remote_index;
    folder_cache.insert(String::new(), vault_remote_id.clone());

    // Plan
    let ops = plan_sync(&local_files, &remote_files, &unreadable_files, &mut manifest);
    let total_ops = ops.len();

    let mut uploaded = 0;
    let mut downloaded = 0;
    let mut conflicts = 0;
    let mut deleted = 0;
    let mut errors = 0;
    let mut first_error: Option<String> = None;
    let mut newly_downloaded: HashSet<String> = HashSet::new();
    let mut failed_remote_trash: HashSet<String> = HashSet::new();
    let mut failed_local_trash: HashSet<String> = HashSet::new();

    let mut record_error = |app: &AppHandle, rel: &str, err: String| {
        eprintln!("[Drive Sync Error] {}", err);
        log::warn!("Sync de {} falló: {}", rel, err);
        emit_log(app, "error", Some(rel), Some(&err));
        errors += 1;
        if first_error.is_none() {
            first_error = Some(err);
        }
    };

    for rel in &unreadable_files {
        record_error(
            &app,
            rel,
            format!("No se pudo leer «{}» (archivo bloqueado o sin permisos); se omitió para evitar pérdida de datos.", rel),
        );
    }

    // Mirror every local folder (including empty ones) in Drive.
    for dir_rel in &local_dirs {
        if let Err(err) =
            ensure_remote_folder(&client, &token, &vault_remote_id, dir_rel, &mut folder_cache).await
        {
            record_error(&app, dir_rel, err);
        }
    }

    // 4. Execute
    for (index, op) in ops.into_iter().enumerate() {
        emit_progress(&app, op.phase(), index + 1, total_ops, Some(op.rel()));

        match op {
            PlannedOp::UploadNew { rel, abs, mtime } => {
                let result: Result<(DriveItem, String), String> = async {
                    let parent_id = ensure_remote_parent_folder(
                        &client,
                        &token,
                        &vault_remote_id,
                        &rel,
                        &mut folder_cache,
                    )
                    .await?;
                    let file_name = rel.rsplit('/').next().unwrap_or(&rel);
                    let bytes = fs::read(&abs).map_err(|e| e.to_string())?;
                    let created = upload_new_file(
                        &client,
                        &token,
                        file_name,
                        &parent_id,
                        get_mime_type(file_name),
                        &bytes,
                    )
                    .await?;
                    let actual_hash = created
                        .md5_checksum
                        .clone()
                        .unwrap_or_else(|| compute_md5(&bytes));
                    Ok((created, actual_hash))
                }
                .await;

                match result {
                    Ok((created, actual_hash)) => {
                        manifest.files.insert(
                            rel.clone(),
                            ManifestFileEntry {
                                drive_id: created.id,
                                modified_ms: mtime,
                                hash: actual_hash,
                            },
                        );
                        emit_log(&app, "upload", Some(&rel), None);
                        uploaded += 1;
                    }
                    Err(err) => record_error(&app, &rel, err),
                }
            }

            PlannedOp::UpdateRemote { rel, abs, mtime, file_id } => {
                let result: Result<(DriveItem, String), String> = async {
                    let bytes = fs::read(&abs).map_err(|e| e.to_string())?;
                    let updated = update_file_content(&client, &token, &file_id, &bytes).await?;
                    let actual_hash = updated
                        .md5_checksum
                        .clone()
                        .unwrap_or_else(|| compute_md5(&bytes));
                    Ok((updated, actual_hash))
                }
                .await;

                match result {
                    Ok((updated, actual_hash)) => {
                        manifest.files.insert(
                            rel.clone(),
                            ManifestFileEntry {
                                drive_id: updated.id,
                                modified_ms: mtime,
                                hash: actual_hash,
                            },
                        );
                        emit_log(&app, "upload", Some(&rel), None);
                        uploaded += 1;
                    }
                    Err(err) => record_error(&app, &rel, err),
                }
            }

            PlannedOp::Download { rel, file_id, remote_hash, local_hash } => {
                // Ok((remote hash, Some(conflict copy))) when the local file changed after the
                // scan: the remote version is saved next to it and the local edits are kept.
                let result: Result<(String, Option<String>), String> = async {
                    let dest = safe_vault_join(v_path, &rel)?;
                    let bytes = download_file_bytes(&client, &token, &file_id).await?;
                    let hash = if remote_hash.is_empty() {
                        compute_md5(&bytes)
                    } else {
                        remote_hash.clone()
                    };

                    let current = current_local_hash(&dest)?;
                    if current == local_hash || current.as_deref() == Some(hash.as_str()) {
                        // Untouched since the scan (or already identical): safe to overwrite.
                        write_downloaded_file(&dest, &bytes)?;
                        return Ok((hash, None));
                    }

                    // Edited (or created) locally while the sync was running.
                    let stamp = Utc::now().format("%Y-%m-%d_%H-%M").to_string();
                    let conflict_rel = conflict_file_name(&rel, &stamp);
                    let conflict_dest = safe_vault_join(v_path, &conflict_rel)?;
                    write_downloaded_file(&conflict_dest, &bytes)?;
                    Ok((hash, Some(conflict_rel)))
                }
                .await;

                match result {
                    Ok((hash, conflict_rel)) => {
                        // Pair the file with the remote content: when the local copy diverged,
                        // the next pass sees "changed locally only" and uploads the user's edits.
                        manifest.files.insert(
                            rel.clone(),
                            ManifestFileEntry {
                                drive_id: file_id,
                                modified_ms: Utc::now().timestamp_millis(),
                                hash,
                            },
                        );
                        newly_downloaded.insert(rel.clone());
                        if let Some(conflict_rel) = conflict_rel {
                            emit_log(&app, "conflict", Some(&rel), Some(&conflict_rel));
                            conflicts += 1;
                        } else {
                            emit_log(&app, "download", Some(&rel), None);
                            downloaded += 1;
                        }
                    }
                    Err(err) => record_error(&app, &rel, err),
                }
            }

            PlannedOp::Conflict { rel, abs, mtime, file_id } => {
                // Keep the remote version next to the local one FIRST. If saving the remote copy
                // fails, abort this file so we never overwrite remote edits on Drive.
                let stamp = Utc::now().format("%Y-%m-%d_%H-%M").to_string();
                let conflict_rel = conflict_file_name(&rel, &stamp);
                let backup_result: Result<(), String> = async {
                    let conflict_dest = safe_vault_join(v_path, &conflict_rel)?;
                    let remote_bytes = download_file_bytes(&client, &token, &file_id).await?;
                    write_downloaded_file(&conflict_dest, &remote_bytes)
                }
                .await;

                if let Err(err) = backup_result {
                    record_error(&app, &conflict_rel, err);
                    continue;
                }

                emit_log(&app, "conflict", Some(&rel), Some(&conflict_rel));
                conflicts += 1;

                let result: Result<(DriveItem, String), String> = async {
                    let bytes = fs::read(&abs).map_err(|e| e.to_string())?;
                    let updated = update_file_content(&client, &token, &file_id, &bytes).await?;
                    let actual_hash = updated
                        .md5_checksum
                        .clone()
                        .unwrap_or_else(|| compute_md5(&bytes));
                    Ok((updated, actual_hash))
                }
                .await;

                match result {
                    Ok((updated, actual_hash)) => {
                        manifest.files.insert(
                            rel.clone(),
                            ManifestFileEntry {
                                drive_id: updated.id,
                                modified_ms: mtime,
                                hash: actual_hash,
                            },
                        );
                        emit_log(&app, "upload", Some(&rel), None);
                        uploaded += 1;
                    }
                    Err(err) => record_error(&app, &rel, err),
                }
            }

            PlannedOp::LocalTrash { rel, abs, hash } => {
                match current_local_hash(&abs) {
                    Ok(Some(current)) if current != hash => {
                        // Edited while the sync was running: keep it. The manifest entry stays,
                        // so the next pass sees "edited after the remote deletion" and
                        // re-uploads it instead of deleting the user's work.
                        log::info!("{} cambió durante la sincronización; no se envía a la papelera", rel);
                        continue;
                    }
                    Ok(None) => {
                        // Already gone locally: nothing to move, just forget the pairing.
                        manifest.files.remove(&rel);
                        continue;
                    }
                    Err(err) => {
                        failed_local_trash.insert(rel.clone());
                        record_error(&app, &rel, err);
                        continue;
                    }
                    Ok(Some(_)) => {}
                }
                match move_to_local_trash(v_path, config_dir.as_deref(), &rel, &abs) {
                Ok(()) => {
                    manifest.files.remove(&rel);
                    emit_log(&app, "local_trash", Some(&rel), None);
                    deleted += 1;
                }
                Err(err) => {
                    failed_local_trash.insert(rel.clone());
                    record_error(&app, &rel, err);
                }
                }
            }

            PlannedOp::RemoteTrash { rel, file_id } => match trash_remote_file(&client, &token, &file_id).await {
                Ok(()) => {
                    manifest.files.remove(&rel);
                    emit_log(&app, "trash", Some(&rel), None);
                    deleted += 1;
                }
                Err(err) => {
                    failed_remote_trash.insert(rel.clone());
                    record_error(&app, &rel, err);
                }
            },
        }
    }

    // Drop stale manifest entries while preserving unreadable files and failed trash ops so
    // the next pass retries deletion instead of resurrecting deleted notes.
    manifest.files.retain(|rel, _| {
        local_files.contains_key(rel)
            || newly_downloaded.contains(rel)
            || unreadable_files.contains(rel)
            || failed_remote_trash.contains(rel)
            || failed_local_trash.contains(rel)
    });

    // 5. Save the manifest
    manifest.last_synced_at = Utc::now().timestamp();
    let manifest_json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    if let Err(err) = fs::write(&manifest_path, manifest_json) {
        eprintln!(
            "[Drive Sync Error] No se pudo guardar el manifiesto de sync en {}: {}",
            manifest_path.display(),
            err
        );
    }

    emit_progress(&app, "done", total_ops, total_ops, None);

    let succeeded = uploaded + downloaded + deleted + conflicts;
    // A 401 means the access token was revoked/expired mid-pass: surface it even when some
    // files went through so the command wrapper refreshes the token and retries once.
    if let Some(err) = first_error.as_ref() {
        if is_auth_error(err) {
            return Err(err.clone());
        }
    }
    if errors > 0 && succeeded == 0 && total_ops > 0 {
        // Nothing went through (expired session, no network…): surface the real cause.
        return Err(first_error.unwrap_or_else(|| "La sincronización falló".to_string()));
    }

    let now_display = Utc::now().format("%H:%M:%S").to_string();
    let message = format!(
        "Sincronización completada a las {}: {} subidos, {} descargados, {} eliminados, {} conflictos, {} errores.",
        now_display, uploaded, downloaded, deleted, conflicts, errors
    );

    Ok(SyncSummary {
        uploaded,
        downloaded,
        deleted,
        conflicts,
        errors,
        total: manifest.files.len(),
        message,
        timestamp: now_display,
    })
}

/// Manual "Sync now" / debounced auto-sync entry point.
///
/// Arguments are explicitly exposed in camelCase so the frontend call
/// `invoke('sync_vault_with_drive', { vaultPath, vaultName })` maps to
/// `vault_path` / `vault_name` regardless of Tauri defaults. If Google answers 401,
/// the stored refresh token is used to get a new access token and the pass is retried once.
#[tauri::command(rename_all = "camelCase")]
pub async fn sync_vault_with_drive(
    app: AppHandle,
    vault_path: String,
    vault_name: String,
    config_dir: Option<String>,
) -> Result<SyncSummary, String> {
    let _sync_guard = drive_sync_lock().lock().await;
    match sync_vault_with_drive_impl(
        app.clone(),
        vault_path.clone(),
        vault_name.clone(),
        config_dir.clone(),
        false,
    )
    .await
    {
        Ok(summary) => Ok(summary),
        Err(err) => {
            eprintln!("[Drive Sync Error] {}", err);
            if is_auth_error(&err) {
                eprintln!(
                    "[Drive Sync Error] Token rechazado durante la sincronización; renovando y reintentando…"
                );
                let retried =
                    sync_vault_with_drive_impl(app, vault_path, vault_name, config_dir, true).await;
                if let Err(ref retry_err) = retried {
                    eprintln!("[Drive Sync Error] {}", retry_err);
                }
                retried
            } else {
                Err(err)
            }
        }
    }
}

async fn download_remote_vault_impl(
    app: &AppHandle,
    remote_folder_id: String,
    local_dest_path: String,
    config_dir: Option<String>,
    force_refresh: bool,
) -> Result<SyncSummary, String> {
    let token = if force_refresh {
        refresh_access_token(app).await?
    } else {
        ensure_valid_token(app).await?
    };
    let client = build_http_client()?;
    let dest_dir = Path::new(&local_dest_path);

    fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    emit_progress(app, "scan", 0, 0, None);

    let start_token = get_start_page_token(&client, &token).await?;
    let mut remote_index: HashMap<String, DriveItem> = HashMap::new();
    collect_remote_index_recursive(&client, &token, &remote_folder_id, &mut remote_index).await?;
    let (remote_files, remote_folders) = build_remote_maps(&remote_index, &remote_folder_id);

    for dir_rel in remote_folders.keys() {
        if let Ok(safe_dir) = safe_vault_join(dest_dir, dir_rel) {
            let _ = fs::create_dir_all(safe_dir);
        }
    }

    let cfg_dir = VaultService::resolve_config_dir(dest_dir, config_dir.as_deref());
    let _ = fs::create_dir_all(&cfg_dir);
    let manifest_path = cfg_dir.join("drive_sync_manifest.json");

    let mut manifest = DriveSyncManifest {
        vault_name: dest_dir
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("Urano Vault")
            .to_string(),
        remote_folder_id,
        last_synced_at: Utc::now().timestamp(),
        files: HashMap::new(),
        changes_page_token: Some(start_token),
        remote_index,
        last_full_scan_at: Utc::now().timestamp(),
    };

    let total = remote_files.len();
    let mut downloaded = 0;
    let mut errors = 0;
    let mut first_error: Option<String> = None;

    let mut remote_paths: Vec<String> = remote_files.keys().cloned().collect();
    remote_paths.sort();

    for (index, rel_path) in remote_paths.into_iter().enumerate() {
        emit_progress(app, "download", index + 1, total, Some(&rel_path));
        let item = &remote_files[&rel_path];
        let result: Result<String, String> = async {
            let dest = safe_vault_join(dest_dir, &rel_path)?;
            let bytes = download_file_bytes(&client, &token, &item.id).await?;
            write_downloaded_file(&dest, &bytes)?;
            Ok(item.md5_checksum.clone().unwrap_or_else(|| compute_md5(&bytes)))
        }
        .await;

        match result {
            Ok(hash) => {
                emit_log(app, "download", Some(&rel_path), None);
                manifest.files.insert(
                    rel_path,
                    ManifestFileEntry {
                        drive_id: item.id.clone(),
                        modified_ms: Utc::now().timestamp_millis(),
                        hash,
                    },
                );
                downloaded += 1;
            }
            Err(err) => {
                log::warn!("Descarga de {} falló: {}", rel_path, err);
                emit_log(app, "error", Some(&rel_path), Some(&err));
                errors += 1;
                if first_error.is_none() {
                    first_error = Some(err);
                }
            }
        }
    }

    let manifest_json = serde_json::to_string_pretty(&manifest).map_err(|e| e.to_string())?;
    let _ = fs::write(manifest_path, manifest_json);
    emit_progress(app, "done", total, total, None);

    if let Some(err) = first_error.as_ref() {
        if is_auth_error(err) {
            return Err(err.clone());
        }
    }
    if errors > 0 && downloaded == 0 && total > 0 {
        return Err(first_error.unwrap_or_else(|| "La descarga falló".to_string()));
    }

    let now_display = Utc::now().format("%H:%M:%S").to_string();
    Ok(SyncSummary {
        uploaded: 0,
        downloaded,
        deleted: 0,
        conflicts: 0,
        errors,
        total: manifest.files.len(),
        message: format!(
            "Bóveda descargada a las {}: {} archivos, {} errores.",
            now_display, downloaded, errors
        ),
        timestamp: now_display,
    })
}

/// Downloads a whole remote vault (`Urano Vaults/<name>`) into `local_dest_path`, mirroring
/// its folders, and writes the manifest so the next `sync_vault_with_drive` is incremental.
#[tauri::command(rename_all = "camelCase")]
pub async fn download_remote_vault(
    app: AppHandle,
    remote_folder_id: String,
    local_dest_path: String,
    config_dir: Option<String>,
) -> Result<SyncSummary, String> {
    let _sync_guard = drive_sync_lock().lock().await;
    match download_remote_vault_impl(
        &app,
        remote_folder_id.clone(),
        local_dest_path.clone(),
        config_dir.clone(),
        false,
    )
    .await
    {
        Ok(summary) => Ok(summary),
        Err(err) => {
            eprintln!("[Drive Sync Error] {}", err);
            if is_auth_error(&err) {
                eprintln!(
                    "[Drive Sync Error] Token rechazado al descargar bóveda; renovando y reintentando…"
                );
                download_remote_vault_impl(&app, remote_folder_id, local_dest_path, config_dir, true)
                    .await
            } else {
                Err(err)
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fake_drive_item(id: &str, name: &str, md5: &str) -> DriveItem {
        DriveItem {
            id: id.to_string(),
            name: name.to_string(),
            mime_type: "text/markdown".to_string(),
            md5_checksum: Some(md5.to_string()),
            modified_time: None,
            trashed: Some(false),
            parents: None,
        }
    }

    fn item(id: &str, name: &str, parent: &str, mime: &str, md5: Option<&str>) -> DriveItem {
        DriveItem {
            id: id.to_string(),
            name: name.to_string(),
            mime_type: mime.to_string(),
            md5_checksum: md5.map(str::to_string),
            modified_time: Some("2026-01-01T00:00:00Z".to_string()),
            trashed: Some(false),
            parents: Some(vec![parent.to_string()]),
        }
    }

    fn change(file: Option<DriveItem>, id: &str, removed: bool) -> DriveChange {
        DriveChange { file_id: id.to_string(), removed: Some(removed), file }
    }

    fn sample_index() -> HashMap<String, DriveItem> {
        let mut index = HashMap::new();
        for it in [
            item("f-notes", "notes", "ROOT", DRIVE_FOLDER_MIME, None),
            item("f-2026", "2026", "f-notes", DRIVE_FOLDER_MIME, None),
            item("a", "a.md", "ROOT", "text/markdown", Some("h-a")),
            item("b", "b.md", "f-2026", "text/markdown", Some("h-b")),
            item("doc", "Doc", "ROOT", "application/vnd.google-apps.document", None),
            item("git", ".git", "ROOT", DRIVE_FOLDER_MIME, None),
            item("cfg", "config", "git", "text/plain", Some("h-cfg")),
            item("elsewhere", "x.md", "OTHER-FOLDER", "text/markdown", Some("h-x")),
        ] {
            index.insert(it.id.clone(), it);
        }
        index
    }

    #[test]
    fn build_remote_maps_resolves_nested_paths_and_skips_ignored() {
        let (files, folders) = build_remote_maps(&sample_index(), "ROOT");
        let mut paths: Vec<_> = files.keys().cloned().collect();
        paths.sort();
        assert_eq!(paths, vec!["a.md".to_string(), "notes/2026/b.md".to_string()]);
        assert_eq!(folders.get("notes").map(String::as_str), Some("f-notes"));
        assert_eq!(folders.get("notes/2026").map(String::as_str), Some("f-2026"));
        assert!(!folders.contains_key(".git"));
    }

    #[test]
    fn apply_drive_changes_handles_edit_rename_trash_and_new_files() {
        let mut index = sample_index();
        let mut edited = item("a", "a.md", "ROOT", "text/markdown", Some("h-a2"));
        edited.modified_time = Some("2026-02-01T00:00:00Z".to_string());
        let renamed_folder = item("f-notes", "diario", "ROOT", DRIVE_FOLDER_MIME, None);
        let mut trashed = item("b", "b.md", "f-2026", "text/markdown", Some("h-b"));
        trashed.trashed = Some(true);
        let created = item("c", "c.md", "f-notes", "text/markdown", Some("h-c"));

        apply_drive_changes(
            &mut index,
            vec![
                change(Some(edited), "a", false),
                change(Some(renamed_folder), "f-notes", false),
                change(Some(trashed), "b", false),
                change(Some(created), "c", false),
                change(None, "doc", true),
            ],
        );

        let (files, folders) = build_remote_maps(&index, "ROOT");
        assert_eq!(files["a.md"].md5_checksum.as_deref(), Some("h-a2"));
        assert!(files.contains_key("diario/c.md"));
        assert!(!files.contains_key("notes/2026/b.md"));
        assert!(!files.keys().any(|p| p.starts_with("notes/")));
        assert_eq!(folders.get("diario/2026").map(String::as_str), Some("f-2026"));
        assert!(!index.contains_key("doc"));
    }

    #[test]
    fn trashed_folder_hides_its_children() {
        let mut index = sample_index();
        apply_drive_changes(&mut index, vec![change(None, "f-notes", true)]);
        let (files, folders) = build_remote_maps(&index, "ROOT");
        assert!(files.keys().all(|p| !p.starts_with("notes/")));
        assert!(!folders.contains_key("notes/2026"));
    }

    #[test]
    fn manifest_without_change_fields_still_loads() {
        let old = r#"{"vault_name":"v","remote_folder_id":"R","last_synced_at":1,"files":{}}"#;
        let m: DriveSyncManifest = serde_json::from_str(old).unwrap();
        assert!(m.changes_page_token.is_none());
        assert!(m.remote_index.is_empty());
    }

    #[test]
    fn sanitize_remote_segment_blocks_traversal_and_sanitizes_windows_names() {
        assert_eq!(sanitize_remote_segment(".."), None);
        assert_eq!(sanitize_remote_segment("."), None);
        assert_eq!(sanitize_remote_segment("../evil.md"), None);
        assert_eq!(sanitize_remote_segment("a\\b.md"), None);
        assert_eq!(sanitize_remote_segment("bad\0name.md"), None);
        assert_eq!(sanitize_remote_segment("nota:1?.md"), Some("nota_1_.md".to_string()));
        assert_eq!(sanitize_remote_segment("CON.md"), Some("_CON.md".to_string()));
        assert_eq!(sanitize_remote_segment("nul"), Some("_nul".to_string()));
        assert_eq!(sanitize_remote_segment("trailing. "), Some("trailing".to_string()));
    }

    #[test]
    fn safe_vault_join_rejects_zip_slip() {
        let root = Path::new("/tmp/urano_vault");
        assert!(safe_vault_join(root, "../escape.md").is_err());
        assert!(safe_vault_join(root, "notes/../../escape.md").is_err());
        assert!(safe_vault_join(root, "/etc/passwd").is_err());
        assert!(safe_vault_join(root, "notes\\win.md").is_err());
        assert_eq!(
            safe_vault_join(root, "notes/daily.md").unwrap(),
            root.join("notes").join("daily.md")
        );
    }

    #[test]
    fn plan_sync_skips_unreadable_locked_files() {
        let local_files = HashMap::new();
        let mut remote_files = HashMap::new();
        remote_files.insert("locked.md".to_string(), fake_drive_item("id-1", "locked.md", "aaa"));

        let mut unreadable = HashSet::new();
        unreadable.insert("locked.md".to_string());

        let mut manifest = DriveSyncManifest::default();
        manifest.files.insert(
            "locked.md".to_string(),
            ManifestFileEntry {
                drive_id: "id-1".to_string(),
                modified_ms: 1,
                hash: "aaa".to_string(),
            },
        );

        let ops = plan_sync(&local_files, &remote_files, &unreadable, &mut manifest);
        assert!(ops.is_empty(), "locked local files must never be trashed remotely");
    }

    #[test]
    fn plan_sync_prefers_remote_edit_over_local_delete() {
        let local_files = HashMap::new();
        let mut remote_files = HashMap::new();
        remote_files.insert(
            "edited.md".to_string(),
            fake_drive_item("id-2", "edited.md", "new-hash"),
        );
        remote_files.insert(
            "deleted.md".to_string(),
            fake_drive_item("id-3", "deleted.md", "old-hash"),
        );

        let unreadable = HashSet::new();
        let mut manifest = DriveSyncManifest::default();
        manifest.files.insert(
            "edited.md".to_string(),
            ManifestFileEntry {
                drive_id: "id-2".to_string(),
                modified_ms: 1,
                hash: "old-hash".to_string(),
            },
        );
        manifest.files.insert(
            "deleted.md".to_string(),
            ManifestFileEntry {
                drive_id: "id-3".to_string(),
                modified_ms: 1,
                hash: "old-hash".to_string(),
            },
        );

        let ops = plan_sync(&local_files, &remote_files, &unreadable, &mut manifest);
        assert_eq!(ops.len(), 2);
        assert!(matches!(&ops[0], PlannedOp::RemoteTrash { rel, .. } if rel == "deleted.md"));
        assert!(matches!(&ops[1], PlannedOp::Download { rel, .. } if rel == "edited.md"));
    }

    #[test]
    fn plan_sync_remembers_local_hash_for_downloads() {
        let mut local_files = HashMap::new();
        local_files.insert(
            "nota.md".to_string(),
            LocalFile { abs: PathBuf::from("/tmp/nota.md"), hash: "old-hash".to_string(), mtime: 1 },
        );
        let mut remote_files = HashMap::new();
        remote_files.insert("nota.md".to_string(), fake_drive_item("id-1", "nota.md", "remote-hash"));
        remote_files.insert("nueva.md".to_string(), fake_drive_item("id-2", "nueva.md", "other"));

        let mut manifest = DriveSyncManifest::default();
        manifest.files.insert(
            "nota.md".to_string(),
            ManifestFileEntry { drive_id: "id-1".to_string(), modified_ms: 1, hash: "old-hash".to_string() },
        );

        let ops = plan_sync(&local_files, &remote_files, &HashSet::new(), &mut manifest);
        assert!(ops.iter().any(|op| matches!(op,
            PlannedOp::Download { rel, local_hash: Some(h), .. } if rel == "nota.md" && h == "old-hash")));
        assert!(ops.iter().any(|op| matches!(op,
            PlannedOp::Download { rel, local_hash: None, .. } if rel == "nueva.md")));
    }

    #[test]
    fn current_local_hash_detects_edits_after_scan() {
        let dir = std::env::temp_dir().join(format!("urano_test_{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join("nota.md");

        assert_eq!(current_local_hash(&file).unwrap(), None);

        fs::write(&file, "v1").unwrap();
        let scanned = current_local_hash(&file).unwrap();
        assert_eq!(scanned, Some(compute_md5(b"v1")));

        fs::write(&file, "v2 editado durante el sync").unwrap();
        assert_ne!(current_local_hash(&file).unwrap(), scanned);

        let _ = fs::remove_dir_all(&dir);
    }
}

