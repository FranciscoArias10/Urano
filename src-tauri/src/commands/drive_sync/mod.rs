//! Google Drive sync: sign-in, Drive API access and the differential sync engine.

pub mod auth;
mod api;
mod changes;
mod config;
pub mod download;
mod paths;
pub mod sync;

pub use config::load_dotenv;

// Siblings share helpers through `use super::*`.
use self::{api::*, auth::*, changes::*, config::*, paths::*, sync::*};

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
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};
use tiny_http::{Header, Response, Server};
use url::Url;
use walkdir::WalkDir;

/// Google OAuth client included when compiling (see `build.rs`).
pub const DEFAULT_CLIENT_ID: &str = env!("URANO_GOOGLE_CLIENT_ID");
pub const DEFAULT_CLIENT_SECRET: &str = env!("URANO_GOOGLE_CLIENT_SECRET");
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

    #[test]
    fn late_remote_edits_are_never_discarded() {
        let remote = |hash: &str, trashed: bool| DriveItem {
            id: "id".into(),
            name: "a.md".into(),
            mime_type: "text/markdown".into(),
            md5_checksum: Some(hash.into()),
            modified_time: None,
            trashed: Some(trashed),
            parents: None,
        };
        let update = || PlannedOp::UpdateRemote {
            rel: "a.md".into(),
            abs: PathBuf::from("a.md"),
            mtime: 0,
            file_id: "id".into(),
        };
        let trash = || PlannedOp::RemoteTrash { rel: "a.md".into(), file_id: "id".into() };

        let same = remote("base", false);
        assert!(matches!(recheck_op(update(), &same, "base", Some("mine")), PlannedOp::UpdateRemote { .. }));
        assert!(matches!(recheck_op(trash(), &same, "base", None), PlannedOp::RemoteTrash { .. }));

        let edited = remote("theirs", false);
        assert!(matches!(recheck_op(update(), &edited, "base", Some("mine")), PlannedOp::Conflict { .. }));
        assert!(matches!(recheck_op(update(), &edited, "base", Some("theirs")), PlannedOp::UpdateRemote { .. }));
        assert!(matches!(recheck_op(trash(), &edited, "base", None), PlannedOp::Download { .. }));

        let deleted = remote("base", true);
        assert!(matches!(recheck_op(update(), &deleted, "base", Some("mine")), PlannedOp::UploadNew { .. }));
    }

    #[test]
    fn uploaded_files_are_indexed_with_their_folders() {
        let folders: HashMap<String, String> = [("", "ROOT"), ("a", "f-a"), ("a/b", "f-b")]
            .into_iter()
            .map(|(rel, id)| (rel.to_string(), id.to_string()))
            .collect();
        let mut index = HashMap::new();
        index_uploaded_file(&mut index, &folders, "a/b/n.md", &fake_drive_item("n", "n.md", "h"));
        index_uploaded_file(&mut index, &folders, "top.md", &fake_drive_item("t", "top.md", "h2"));
        let (files, dirs) = build_remote_maps(&index, "ROOT");
        assert_eq!(files.get("a/b/n.md").map(|f| f.id.as_str()), Some("n"));
        assert_eq!(files.get("top.md").map(|f| f.id.as_str()), Some("t"));
        assert_eq!(dirs.get("a/b").map(String::as_str), Some("f-b"));
    }

    #[test]
    fn only_files_gone_from_their_folder_count_as_deleted() {
        let folder = "f-a".to_string();
        let mut remote = item("n", "n.md", "f-a", "text/markdown", Some("h"));
        assert!(is_still_in_folder(&remote, Some(&folder)));
        assert!(!is_still_in_folder(&remote, Some(&"other".to_string())));
        assert!(!is_still_in_folder(&remote, None));
        remote.trashed = Some(true);
        assert!(!is_still_in_folder(&remote, Some(&folder)));
    }
}
