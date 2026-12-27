//! Listing the vaults stored in Drive and downloading one into a local folder.

use super::*;

pub(super) async fn list_remote_drive_vaults_impl(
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

pub(super) async fn download_remote_vault_impl(
    app: &AppHandle,
    remote_folder_id: String,
    local_dest_path: String,
    config_dir: Option<String>,
    force_refresh: bool,
) -> Result<SyncSummary, String> {
    let session = SessionGuard::current();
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
        if session.is_closed() {
            break;
        }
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
    session.check()?;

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
