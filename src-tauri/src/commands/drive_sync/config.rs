//! `.env` loading, HTTP client, OAuth client credentials and app-data paths.

use super::*;

/// Parses one `KEY=value` line of a `.env` file. Supports `export KEY=value`, inline
/// comments after whitespace and single/double quoted values.
pub(super) fn parse_dotenv_line(line: &str) -> Option<(String, String)> {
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
pub(super) fn dotenv_candidates() -> Vec<PathBuf> {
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
///
/// Only in development: an installed app must not take settings from a `.env` that happens to
/// be in the folder it is started from.
pub fn load_dotenv() {
    if !cfg!(debug_assertions) {
        return;
    }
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
pub(super) fn build_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .build()
        .map_err(|e| format!("No se pudo inicializar el cliente HTTP: {}", e))
}

pub(super) fn env_or_dotenv(key: &str) -> Option<String> {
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
pub(super) static DRIVE_SYNC_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

pub(super) fn drive_sync_lock() -> &'static tokio::sync::Mutex<()> {
    DRIVE_SYNC_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

/* ============================================================================
   Helper Functions (Paths & Credentials)
   ============================================================================ */

pub(super) fn get_home_fallback_dir() -> PathBuf {
    std::env::var("HOME")
        .or_else(|_| std::env::var("USERPROFILE"))
        .map(PathBuf::from)
        .unwrap_or_else(|_| std::env::temp_dir())
}

pub(super) fn get_legacy_tokens_path() -> PathBuf {
    get_home_fallback_dir()
        .join(".config")
        .join("urano")
        .join("tokens.json")
}

pub(super) fn get_app_data_dir(app: &AppHandle) -> PathBuf {
    if let Ok(dir) = app.path().app_data_dir() {
        let _ = fs::create_dir_all(&dir);
        return dir;
    }
    let dir = get_home_fallback_dir().join(".config").join("urano");
    let _ = fs::create_dir_all(&dir);
    dir
}

pub(super) fn generate_oauth_state() -> String {
    let mut random_bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut random_bytes);
    URL_SAFE_NO_PAD.encode(random_bytes)
}

pub(super) fn get_auth_file_path(app: &AppHandle) -> PathBuf {
    get_app_data_dir(app).join("google_auth.json")
}

/// OAuth client used for "Sign in with Google". Never shown in the UI. Installed apps use the
/// client included when compiling; in development, or if the build has none, it is read from
/// the environment or `.env` (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`).
pub(super) fn resolve_credentials() -> (String, String) {
    let included = !DEFAULT_CLIENT_ID.is_empty() && !DEFAULT_CLIENT_SECRET.is_empty();
    if included && !cfg!(debug_assertions) {
        return (DEFAULT_CLIENT_ID.to_string(), DEFAULT_CLIENT_SECRET.to_string());
    }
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

/// Client used to renew a session: the one that created it, but with the current secret when
/// it is still Urano's client. The secret can be replaced in Google Cloud, and sessions
/// started with the old one must keep working.
pub(super) fn credentials_for_session(
    (session_id, session_secret): (&str, &str),
    (current_id, current_secret): (String, String),
) -> (String, String) {
    let has_current = !current_id.trim().is_empty() && !current_secret.trim().is_empty();
    let has_session = !session_id.trim().is_empty() && !session_secret.trim().is_empty();
    if has_current && (!has_session || session_id == current_id) {
        return (current_id, current_secret);
    }
    (session_id.to_string(), session_secret.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pair(id: &str, secret: &str) -> (String, String) {
        (id.to_string(), secret.to_string())
    }

    #[test]
    fn sessions_use_the_current_secret_of_their_client() {
        let current = || pair("urano", "new");
        assert_eq!(credentials_for_session(("urano", "old"), current()), current());
        assert_eq!(credentials_for_session(("", ""), current()), current());
        // Started with another client, or in a build without credentials
        assert_eq!(credentials_for_session(("other", "x"), current()), pair("other", "x"));
        assert_eq!(credentials_for_session(("urano", "old"), pair("", "")), pair("urano", "old"));
    }
}
