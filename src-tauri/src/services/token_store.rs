//! Persistence of the Google OAuth session.
//!
//! Secrets (access token, refresh token, client secret) go to the OS credential store
//! through `keyring` (Windows Credential Manager, macOS Keychain, Secret Service on Linux).
//! Only non-secret metadata (expiry, client id, cached profile) stays in
//! `<app data>/google_auth.json`.
//!
//! When no credential store is available (e.g. a Linux box without a Secret Service
//! daemon), the secrets are kept in the JSON file as before, so sign-in keeps working.
//! Sessions saved by older versions (secrets in the file) are moved to the store the next
//! time they are loaded.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const KEYRING_SERVICE: &str = "com.urano.desktop";
const ENTRY_ACCESS_TOKEN: &str = "google-oauth-access-token";
const ENTRY_REFRESH_TOKEN: &str = "google-oauth-refresh-token";
const ENTRY_CLIENT_SECRET: &str = "google-oauth-client-secret";

/// Secret part of the session, kept out of the JSON file whenever possible.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TokenSecrets {
    pub access_token: String,
    pub refresh_token: Option<String>,
    pub client_secret: String,
}

/// On-disk JSON. The secret fields are empty when `in_keyring` is true.
#[derive(Debug, Serialize, Deserialize, Clone, Default)]
pub struct AuthFile<U> {
    #[serde(default)]
    pub access_token: String,
    #[serde(default)]
    pub refresh_token: Option<String>,
    #[serde(default)]
    pub expires_at: i64,
    #[serde(default)]
    pub client_id: String,
    #[serde(default)]
    pub client_secret: String,
    #[serde(default = "Option::default")]
    pub user: Option<U>,
    /// The secrets live in the OS credential store, not in this file.
    #[serde(default)]
    pub in_keyring: bool,
}

impl<U> AuthFile<U> {
    fn has_inline_secrets(&self) -> bool {
        !self.access_token.is_empty()
            || self.refresh_token.as_deref().is_some_and(|t| !t.is_empty())
            || !self.client_secret.is_empty()
    }

    fn secrets(&self) -> TokenSecrets {
        TokenSecrets {
            access_token: self.access_token.clone(),
            refresh_token: self.refresh_token.clone(),
            client_secret: self.client_secret.clone(),
        }
    }

    fn strip_secrets(&mut self) {
        self.access_token.clear();
        self.refresh_token = None;
        self.client_secret.clear();
    }
}

/// Where the secrets are kept. Abstracted so the migration logic can be unit-tested.
pub trait SecretBackend {
    fn save(&self, secrets: &TokenSecrets) -> Result<(), String>;
    fn load(&self) -> Result<TokenSecrets, String>;
    fn delete(&self);
}

/// OS credential store.
pub struct KeyringBackend;

fn entry(name: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, name).map_err(|e| e.to_string())
}

fn set_or_clear(name: &str, value: &str) -> Result<(), String> {
    let e = entry(name)?;
    if value.is_empty() {
        match e.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(err) => Err(err.to_string()),
        }
    } else {
        e.set_password(value).map_err(|err| err.to_string())
    }
}

fn get_optional(name: &str) -> Result<String, String> {
    match entry(name)?.get_password() {
        Ok(v) => Ok(v),
        Err(keyring::Error::NoEntry) => Ok(String::new()),
        Err(err) => Err(err.to_string()),
    }
}

impl SecretBackend for KeyringBackend {
    fn save(&self, s: &TokenSecrets) -> Result<(), String> {
        // One entry per secret: Windows caps each credential at 2560 bytes.
        set_or_clear(ENTRY_ACCESS_TOKEN, &s.access_token)?;
        set_or_clear(
            ENTRY_REFRESH_TOKEN,
            s.refresh_token.as_deref().unwrap_or(""),
        )?;
        set_or_clear(ENTRY_CLIENT_SECRET, &s.client_secret)?;
        // Read back: some stores accept writes but do not persist them.
        if self.load()? != normalized(s) {
            return Err("el almacén de credenciales no conservó los tokens".to_string());
        }
        Ok(())
    }

    fn load(&self) -> Result<TokenSecrets, String> {
        let refresh = get_optional(ENTRY_REFRESH_TOKEN)?;
        Ok(TokenSecrets {
            access_token: get_optional(ENTRY_ACCESS_TOKEN)?,
            refresh_token: if refresh.is_empty() {
                None
            } else {
                Some(refresh)
            },
            client_secret: get_optional(ENTRY_CLIENT_SECRET)?,
        })
    }

    fn delete(&self) {
        for name in [ENTRY_ACCESS_TOKEN, ENTRY_REFRESH_TOKEN, ENTRY_CLIENT_SECRET] {
            let _ = set_or_clear(name, "");
        }
    }
}

fn normalized(s: &TokenSecrets) -> TokenSecrets {
    TokenSecrets {
        access_token: s.access_token.clone(),
        refresh_token: s.refresh_token.clone().filter(|t| !t.is_empty()),
        client_secret: s.client_secret.clone(),
    }
}

fn write_file<U: Serialize>(path: &Path, file: &AuthFile<U>) -> Result<(), String> {
    let json = serde_json::to_string_pretty(file).map_err(|e| e.to_string())?;
    fs::write(path, json).map_err(|e| format!("No se pudo guardar la sesión de Google: {}", e))
}

/// Saves the session: secrets to `backend`, metadata to `path`. Falls back to keeping the
/// secrets in the file when the credential store is unavailable.
pub fn save_with<U: Serialize + Clone>(
    backend: &dyn SecretBackend,
    path: &Path,
    file: &AuthFile<U>,
) -> Result<(), String> {
    let mut out = file.clone();
    match backend.save(&file.secrets()) {
        Ok(()) => {
            out.strip_secrets();
            out.in_keyring = true;
        }
        Err(err) => {
            eprintln!(
                "[Drive Sync] Almacén de credenciales no disponible ({}); los tokens se guardan en {}",
                err,
                path.display()
            );
            out.in_keyring = false;
        }
    }
    write_file(path, &out)
}

/// Loads the session with its secrets, migrating file-stored secrets to `backend`.
/// `Ok(None)` when there is no saved session.
pub fn load_with<U: Serialize + for<'de> Deserialize<'de> + Clone>(
    backend: &dyn SecretBackend,
    path: &Path,
) -> Result<Option<AuthFile<U>>, String> {
    let data = match fs::read_to_string(path) {
        Ok(d) => d,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            return Err(format!(
                "No se pudo leer el archivo de sesión de Google: {}",
                e
            ))
        }
    };
    let mut file: AuthFile<U> = serde_json::from_str(&data)
        .map_err(|e| format!("El archivo de sesión de Google está corrupto: {}", e))?;

    if file.in_keyring && !file.has_inline_secrets() {
        let s = backend.load().map_err(|e| {
            format!(
                "No se pudieron leer los tokens del almacén de credenciales: {}",
                e
            )
        })?;
        file.access_token = s.access_token;
        file.refresh_token = s.refresh_token;
        file.client_secret = s.client_secret;
    } else if file.has_inline_secrets() {
        // Older session or earlier fallback: try to move the secrets into the store now.
        let _ = save_with(backend, path, &file);
    }
    Ok(Some(file))
}

/// Removes the session from both the credential store and disk.
pub fn delete_with(backend: &dyn SecretBackend, path: &Path) {
    backend.delete();
    if path.exists() {
        let _ = fs::remove_file(path);
    }
}

pub fn save<U: Serialize + Clone>(path: &Path, file: &AuthFile<U>) -> Result<(), String> {
    save_with(&KeyringBackend, path, file)
}

pub fn load<U: Serialize + for<'de> Deserialize<'de> + Clone>(
    path: &Path,
) -> Result<Option<AuthFile<U>>, String> {
    load_with(&KeyringBackend, path)
}

pub fn delete(path: &Path) {
    delete_with(&KeyringBackend, path)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[derive(Default)]
    struct MemoryBackend {
        stored: RefCell<Option<TokenSecrets>>,
        fail: bool,
    }

    impl SecretBackend for MemoryBackend {
        fn save(&self, s: &TokenSecrets) -> Result<(), String> {
            if self.fail {
                return Err("no store".into());
            }
            *self.stored.borrow_mut() = Some(s.clone());
            Ok(())
        }
        fn load(&self) -> Result<TokenSecrets, String> {
            Ok(self.stored.borrow().clone().unwrap_or_default())
        }
        fn delete(&self) {
            *self.stored.borrow_mut() = None;
        }
    }

    fn sample() -> AuthFile<String> {
        AuthFile {
            access_token: "ya29.access".into(),
            refresh_token: Some("1//refresh".into()),
            expires_at: 123,
            client_id: "id.apps.googleusercontent.com".into(),
            client_secret: "secret".into(),
            user: Some("ana@example.com".into()),
            in_keyring: false,
        }
    }

    fn tmp_path(name: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("urano-token-store-{}-{}", name, std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir.join("google_auth.json")
    }

    #[test]
    fn secrets_never_reach_the_file_when_store_works() {
        let path = tmp_path("store");
        let backend = MemoryBackend::default();
        save_with(&backend, &path, &sample()).unwrap();

        let raw = fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("ya29.access"));
        assert!(!raw.contains("1//refresh"));
        assert!(!raw.contains("\"secret\""));

        let loaded: AuthFile<String> = load_with(&backend, &path).unwrap().unwrap();
        assert_eq!(loaded.access_token, "ya29.access");
        assert_eq!(loaded.refresh_token.as_deref(), Some("1//refresh"));
        assert_eq!(loaded.client_secret, "secret");
        assert_eq!(loaded.user.as_deref(), Some("ana@example.com"));
    }

    #[test]
    fn falls_back_to_file_when_store_is_unavailable() {
        let path = tmp_path("fallback");
        let backend = MemoryBackend {
            fail: true,
            ..Default::default()
        };
        save_with(&backend, &path, &sample()).unwrap();
        let loaded: AuthFile<String> = load_with(&backend, &path).unwrap().unwrap();
        assert!(!loaded.in_keyring);
        assert_eq!(loaded.refresh_token.as_deref(), Some("1//refresh"));
    }

    #[test]
    fn migrates_legacy_plaintext_session() {
        let path = tmp_path("migrate");
        // Old format: no `in_keyring` field, secrets inline.
        fs::write(
            &path,
            serde_json::to_string(&sample())
                .unwrap()
                .replace(",\"in_keyring\":false", ""),
        )
        .unwrap();
        let backend = MemoryBackend::default();

        let loaded: AuthFile<String> = load_with(&backend, &path).unwrap().unwrap();
        assert_eq!(loaded.access_token, "ya29.access");
        let raw = fs::read_to_string(&path).unwrap();
        assert!(
            !raw.contains("1//refresh"),
            "secrets must be removed from disk after migration"
        );
        assert!(backend.stored.borrow().is_some());
    }

    #[test]
    fn delete_clears_store_and_file() {
        let path = tmp_path("delete");
        let backend = MemoryBackend::default();
        save_with(&backend, &path, &sample()).unwrap();
        delete_with(&backend, &path);
        assert!(!path.exists());
        assert!(backend.stored.borrow().is_none());
        assert!(load_with::<String>(&backend, &path).unwrap().is_none());
    }
}

#[cfg(test)]
mod os_store_tests {
    /// Real OS store round-trip with a throwaway service name (never touches the user's session).
    #[test]
    #[ignore = "uses the real OS credential store"]
    fn os_credential_store_round_trip() {
        let e = keyring::Entry::new("com.urano.desktop.test", "round-trip").unwrap();
        e.set_password("valor-de-prueba").unwrap();
        let again = keyring::Entry::new("com.urano.desktop.test", "round-trip").unwrap();
        assert_eq!(again.get_password().unwrap(), "valor-de-prueba");
        again.delete_credential().unwrap();
    }
}
