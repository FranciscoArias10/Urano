//! Incremental remote listing with the Drive Changes API.

use super::*;

/* ----------------------------------------------------------------------------
   Incremental remote listing (Drive Changes API)
   ---------------------------------------------------------------------------- */

pub(super) const DRIVE_FOLDER_MIME: &str = "application/vnd.google-apps.folder";
pub(super) const DRIVE_ITEM_FIELDS: &str = "id,name,mimeType,md5Checksum,modifiedTime,trashed,parents";
/// Even with the Changes API, list the whole Drive folder at least once a day so any
/// missed change is corrected.
pub(super) const FULL_RESCAN_INTERVAL_SECS: i64 = 24 * 60 * 60;

#[derive(Debug, Deserialize)]
pub(super) struct DriveChange {
    #[serde(rename = "fileId")]
    pub(super) file_id: String,
    pub(super) removed: Option<bool>,
    pub(super) file: Option<DriveItem>,
}

/// Cursor for "everything that changes from now on". Taken before a full listing so no
/// change made during the listing is lost.
pub(super) async fn get_start_page_token(client: &reqwest::Client, token: &str) -> Result<String, String> {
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
pub(super) async fn list_changes_since(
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
pub(super) fn apply_drive_changes(index: &mut HashMap<String, DriveItem>, changes: Vec<DriveChange>) {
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

/// Records in the index what this pass just uploaded, instead of waiting for the Changes API
/// to announce it: until then the next pass would take the new file for one deleted on
/// another device. `folders` maps vault-relative folder paths to their Drive id.
pub(super) fn index_uploaded_file(
    index: &mut HashMap<String, DriveItem>,
    folders: &HashMap<String, String>,
    rel: &str,
    uploaded: &DriveItem,
) {
    let mut path = rel;
    let mut child = DriveItem { trashed: Some(false), ..uploaded.clone() };
    loop {
        let (parent_rel, _) = path.rsplit_once('/').unwrap_or(("", path));
        let Some(parent_id) = folders.get(parent_rel) else { return };
        child.parents = Some(vec![parent_id.clone()]);
        index.insert(child.id.clone(), child);
        if parent_rel.is_empty() || index.contains_key(parent_id) {
            return;
        }
        child = DriveItem {
            id: parent_id.clone(),
            name: parent_rel.rsplit('/').next().unwrap_or(parent_rel).to_string(),
            mime_type: DRIVE_FOLDER_MIME.to_string(),
            md5_checksum: None,
            modified_time: None,
            trashed: Some(false),
            parents: None,
        };
        path = parent_rel;
    }
}

/// Lists the whole Drive folder into `index` (files and folders, keyed by id).
pub(super) async fn collect_remote_index_recursive(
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
pub(super) fn build_remote_maps(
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
