//! Google Drive API v3 primitives: folders, listings, uploads, downloads and trash.

use super::*;

/* ============================================================================
   Google Drive API v3 Primitives
   ============================================================================ */

pub(super) async fn find_or_create_remote_folder(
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

pub(super) async fn list_folder_children(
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

pub(super) const UPLOAD_FIELDS: &str = "fields=id,name,mimeType,md5Checksum,modifiedTime";

/// Step 1 of the safe upload: create the file record (metadata only) in `parent_id` with
/// `Content-Type: application/json`. Google Drive API v3 rejects `multipart/form-data`
/// against `uploadType=multipart`, so metadata and bytes are sent in separate requests.
pub(super) async fn create_file_record(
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
pub(super) async fn upload_file_content(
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
pub(super) async fn upload_new_file(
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
pub(super) async fn update_file_content(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
    content: &[u8],
) -> Result<DriveItem, String> {
    upload_file_content(client, token, file_id, content).await
}

/// Current metadata of a Drive file, straight from the file itself.
pub(super) async fn get_remote_file(
    client: &reqwest::Client,
    token: &str,
    file_id: &str,
) -> Result<DriveItem, String> {
    let resp = client
        .get(format!(
            "https://www.googleapis.com/drive/v3/files/{}?{},trashed,parents",
            file_id, UPLOAD_FIELDS
        ))
        .bearer_auth(token)
        .send()
        .await
        .map_err(|e| format!("Error consultando un archivo de Google Drive: {}", e))?;
    if !resp.status().is_success() {
        return Err(response_error(
            &format!("Error consultando el archivo {} de Google Drive", file_id),
            resp,
        )
        .await);
    }
    resp.json()
        .await
        .map_err(|e| format!("Error leyendo los datos de un archivo de Google Drive: {}", e))
}

pub(super) async fn download_file_bytes(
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

pub(super) async fn trash_remote_file(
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
pub(super) async fn ensure_remote_folder(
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
pub(super) async fn ensure_remote_parent_folder(
    client: &reqwest::Client,
    token: &str,
    root_vault_id: &str,
    rel_file_path: &str,
    folder_cache: &mut HashMap<String, String>,
) -> Result<String, String> {
    let dir_rel = rel_file_path.rsplit_once('/').map(|(d, _)| d).unwrap_or("");
    ensure_remote_folder(client, token, root_vault_id, dir_rel, folder_cache).await
}
