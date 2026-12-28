//! Differential sync of the open vault: scan → plan → execute.

use super::*;

/* ----------------------------------------------------------------------------
   Differential sync: plan → execute
   ---------------------------------------------------------------------------- */

/// One file operation decided by comparing the local vault, the Drive folder and the
/// manifest of the previous pass. Planning first lets the UI show an exact `current/total`.
#[derive(Debug)]
pub(super) enum PlannedOp {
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

pub(super) struct LocalFile {
    pub(super) abs: PathBuf,
    pub(super) hash: String,
    pub(super) mtime: i64,
}

/// Recursively scans the vault: every regular file (`.md`, `.canvas`, images, …) keyed by its
/// `/`-separated relative path, every directory so the Drive tree mirrors it, and any existing
/// files that could not be read (e.g. locked on Windows) so sync never mistakes them for local
/// deletions. Hidden entries other than `.urano`, `.git`, `node_modules`, the sync manifest and
/// `.urano/trash` are skipped (see `should_ignore_rel_path`).
pub(super) fn scan_local_vault(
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

pub(super) fn plan_sync(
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

/// Corrects an operation that would overwrite or trash a Drive file, given what the file is
/// right now. The Changes API can announce an edit a few seconds late, so the plan may be
/// based on an old version and would silently discard what another device just uploaded.
/// `base_hash` is the version both sides had after the last pass.
pub(super) fn recheck_op(
    op: PlannedOp,
    remote: &DriveItem,
    base_hash: &str,
    local_hash: Option<&str>,
) -> PlannedOp {
    let trashed = remote.trashed == Some(true);
    let changed = remote
        .md5_checksum
        .as_deref()
        .filter(|hash| !hash.is_empty() && *hash != base_hash);
    match op {
        PlannedOp::UpdateRemote { rel, abs, mtime, .. } if trashed => {
            PlannedOp::UploadNew { rel, abs, mtime }
        }
        PlannedOp::UpdateRemote { rel, abs, mtime, file_id }
            if changed.is_some() && changed != local_hash =>
        {
            PlannedOp::Conflict { rel, abs, mtime, file_id }
        }
        PlannedOp::RemoteTrash { rel, file_id } if !trashed && changed.is_some() => {
            PlannedOp::Download {
                rel,
                file_id,
                remote_hash: changed.unwrap_or_default().to_string(),
                local_hash: None,
            }
        }
        op => op,
    }
}

/// The Drive file exists, is not in the trash and is still inside `folder_id`.
pub(super) fn is_still_in_folder(remote: &DriveItem, folder_id: Option<&String>) -> bool {
    remote.trashed != Some(true)
        && folder_id.is_some_and(|id| remote.parents.as_ref().is_some_and(|p| p.contains(id)))
}

/// md5 of the file currently at `path`, `None` when it does not exist. Used right before a
/// download overwrites (or a remote deletion trashes) a local file, to detect edits made
/// after the vault was scanned. Any other read error is returned so the operation is skipped
/// instead of risking the user's data.
pub(super) fn current_local_hash(path: &Path) -> Result<Option<String>, String> {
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
pub(super) fn write_downloaded_file(dest: &Path, bytes: &[u8]) -> Result<(), String> {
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
pub(super) async fn sync_vault_with_drive_impl(
    app: AppHandle,
    vault_path: String,
    vault_name: String,
    config_dir: Option<String>,
    force_refresh: bool,
) -> Result<SyncSummary, String> {
    let session = SessionGuard::current();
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
        session.check()?;
        if let Err(err) =
            ensure_remote_folder(&client, &token, &vault_remote_id, dir_rel, &mut folder_cache).await
        {
            record_error(&app, dir_rel, err);
        }
    }

    // 4. Execute
    let mut stopped = false;
    for (index, op) in ops.into_iter().enumerate() {
        if session.is_closed() {
            stopped = true;
            break;
        }
        emit_progress(&app, op.phase(), index + 1, total_ops, Some(op.rel()));

        let target = match &op {
            PlannedOp::UpdateRemote { file_id, abs, .. } => Some((file_id.clone(), Some(abs.clone()))),
            PlannedOp::RemoteTrash { file_id, .. } => Some((file_id.clone(), None)),
            _ => None,
        };
        let op = if let Some((file_id, abs)) = target {
            match get_remote_file(&client, &token, &file_id).await {
                Ok(remote) => {
                    let base = manifest.files.get(op.rel()).map(|e| e.hash.clone()).unwrap_or_default();
                    let local = abs.and_then(|p| current_local_hash(&p).ok().flatten());
                    recheck_op(op, &remote, &base, local.as_deref())
                }
                Err(err) => {
                    // Not touching Drive without knowing what it holds; the next pass retries
                    if matches!(op, PlannedOp::RemoteTrash { .. }) {
                        failed_remote_trash.insert(op.rel().to_string());
                    }
                    record_error(&app, op.rel(), err);
                    continue;
                }
            }
        } else {
            op
        };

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
                        index_uploaded_file(&mut manifest.remote_index, &folder_cache, &rel, &created);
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
                        index_uploaded_file(&mut manifest.remote_index, &folder_cache, &rel, &updated);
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
                        index_uploaded_file(&mut manifest.remote_index, &folder_cache, &rel, &updated);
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
                // Missing from the listing is not proof of a deletion: Drive can take a few
                // seconds to list a recent upload. Ask for the file itself. If it is in the
                // index it was renamed or moved, and the new path is downloaded separately.
                let drive_id = manifest.files.get(&rel).map(|e| e.drive_id.clone()).unwrap_or_default();
                if !drive_id.is_empty() && !manifest.remote_index.contains_key(&drive_id) {
                    match get_remote_file(&client, &token, &drive_id).await {
                        Ok(remote) => {
                            let parent_rel = rel.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("");
                            if is_still_in_folder(&remote, folder_cache.get(parent_rel)) {
                                index_uploaded_file(&mut manifest.remote_index, &folder_cache, &rel, &remote);
                                continue;
                            }
                        }
                        Err(err) if err.contains("(HTTP 404)") => {}
                        Err(err) => {
                            failed_local_trash.insert(rel.clone());
                            record_error(&app, &rel, err);
                            continue;
                        }
                    }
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
                    manifest.remote_index.remove(&file_id);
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
    // the next pass retries deletion instead of resurrecting deleted notes. A stopped pass
    // keeps them all, since some deletions were never attempted.
    manifest.files.retain(|rel, _| {
        stopped
            || local_files.contains_key(rel)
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

    if stopped {
        return Err(SESSION_CLOSED.to_string());
    }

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
