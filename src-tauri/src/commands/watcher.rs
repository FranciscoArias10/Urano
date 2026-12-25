//! Watches the open vault so files created, changed or deleted by other programs show up in Urano.
//!
//! Emits `urano:vault-files-changed` with the affected paths, grouped in short batches. Urano's own
//! writes are reported too: the frontend ignores the ones it already knows about.

use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{channel, RecvTimeoutError};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

/// A batch is sent once the disk has been quiet for this long...
const QUIET: Duration = Duration::from_millis(300);
/// ...or, during a long copy, at least this often.
const MAX_WAIT: Duration = Duration::from_secs(2);

/// Watcher of the open vault. Dropping it ends its thread.
#[derive(Default)]
pub struct VaultWatcher(Mutex<Option<RecommendedWatcher>>);

#[derive(Debug, Default, PartialEq, Serialize, Clone)]
pub struct VaultChanges {
    vault: String,
    /// Changed files and folders that exist now.
    existing: Vec<String>,
    /// Paths that are gone.
    removed: Vec<String>,
}

/// Hidden entries (`.urano`, `.trash`, `.git`...) are not part of the vault.
fn is_visible_in_vault(vault: &Path, path: &Path) -> bool {
    match path.strip_prefix(vault) {
        Ok(rel) => {
            rel.components().next().is_some()
                && !rel
                    .components()
                    .any(|c| c.as_os_str().to_string_lossy().starts_with('.'))
        }
        Err(_) => false,
    }
}

fn group_changes(vault: &Path, paths: BTreeSet<PathBuf>) -> VaultChanges {
    let (existing, removed): (Vec<_>, Vec<_>) = paths.into_iter().partition(|p| p.exists());
    let to_strings =
        |v: Vec<PathBuf>| v.into_iter().map(|p| p.to_string_lossy().into_owned()).collect();
    VaultChanges {
        vault: vault.to_string_lossy().into_owned(),
        existing: to_strings(existing),
        removed: to_strings(removed),
    }
}

fn start(
    vault: PathBuf,
    on_change: impl Fn(VaultChanges) + Send + 'static,
) -> Result<RecommendedWatcher, String> {
    let (tx, rx) = channel::<PathBuf>();
    let root = vault.clone();
    let mut watcher = notify::recommended_watcher(move |event: notify::Result<Event>| {
        let Ok(event) = event else { return };
        if matches!(event.kind, EventKind::Access(_)) {
            return;
        }
        for path in event.paths {
            if is_visible_in_vault(&root, &path) {
                let _ = tx.send(path);
            }
        }
    })
    .map_err(|e| e.to_string())?;
    watcher
        .watch(&vault, RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;

    std::thread::spawn(move || {
        // `recv` fails, ending the thread, when the watcher that owns the sender is dropped
        while let Ok(first) = rx.recv() {
            let started = Instant::now();
            let mut paths = BTreeSet::from([first]);
            loop {
                match rx.recv_timeout(QUIET) {
                    Ok(path) => {
                        paths.insert(path);
                        if started.elapsed() >= MAX_WAIT {
                            break;
                        }
                    }
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            on_change(group_changes(&vault, paths));
        }
    });
    Ok(watcher)
}

/// Watches `vault_path`, replacing the previous vault, or stops watching when it is `None`.
#[tauri::command]
pub async fn watch_vault(
    app: AppHandle,
    state: State<'_, VaultWatcher>,
    vault_path: Option<String>,
) -> Result<(), String> {
    let next = match vault_path {
        Some(path) => Some(start(PathBuf::from(path), move |changes| {
            let _ = app.emit("urano:vault-files-changed", changes);
        })?),
        None => None,
    };
    *state.0.lock().map_err(|e| e.to_string())? = next;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hidden_and_outside_paths_are_ignored() {
        let vault = Path::new("/v/.hidden-parent/vault");
        let visible = |rel: &str| is_visible_in_vault(vault, &vault.join(rel));
        assert!(visible("a.md"));
        assert!(visible("sub/a.md"));
        assert!(!visible(".urano/settings.json"));
        assert!(!visible("sub/.git/HEAD"));
        assert!(!is_visible_in_vault(vault, vault));
        assert!(!is_visible_in_vault(vault, Path::new("/v/other/a.md")));
    }

    #[test]
    fn reports_created_and_deleted_files() {
        let dir = std::env::temp_dir().join(format!("urano-watch-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let (tx, rx) = channel();
        let watcher = start(dir.clone(), move |c| {
            let _ = tx.send(c);
        })
        .unwrap();
        let file = dir.join("a.md");
        let name = file.to_string_lossy().into_owned();

        std::fs::write(&file, "x").unwrap();
        let created = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(created.existing.contains(&name));

        std::fs::remove_file(&file).unwrap();
        let deleted = rx.recv_timeout(Duration::from_secs(5)).unwrap();
        assert!(deleted.removed.contains(&name));

        drop(watcher);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
