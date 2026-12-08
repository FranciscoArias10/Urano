//! Vault path safety (traversal, Windows names), ignore rules, MIME types and hashing.

use super::*;

pub(super) const WINDOWS_RESERVED_NAMES: &[&str] = &[
    "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
    "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
];

/// Sanitizes a single path segment coming from Google Drive so it cannot traverse outside the
/// vault or fail to write on Windows filesystems. Returns `None` for unsafe/empty segments.
pub(super) fn sanitize_remote_segment(name: &str) -> Option<String> {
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
pub(super) fn safe_vault_join(vault_root: &Path, rel_path: &str) -> Result<PathBuf, String> {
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
pub(super) fn move_to_local_trash(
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
pub(super) fn conflict_file_name(rel_path: &str, stamp: &str) -> String {
    match rel_path.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !stem.ends_with('/') && !ext.contains('/') => {
            format!("{} (Conflicto {}).{}", stem, stamp, ext)
        }
        _ => format!("{} (Conflicto {})", rel_path, stamp),
    }
}

pub(super) fn compute_md5(data: &[u8]) -> String {
    use md5::{Digest, Md5};
    let mut hasher = Md5::new();
    hasher.update(data);
    format!("{:x}", hasher.finalize())
}

pub(super) fn should_ignore_rel_path(rel_path: &str) -> bool {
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

pub(super) fn get_mime_type(file_name: &str) -> &'static str {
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
