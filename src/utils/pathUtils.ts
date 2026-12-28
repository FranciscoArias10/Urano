import { FileItem } from '../types';

/**
 * Utilidades para normalización y manejo multiplataforma (Windows / Linux / macOS)
 * de rutas de archivos dentro de la bóveda de Urano.
 */

const NOTE_EXT_RE = /\.(md|markdown|canvas|base)$/i;
const MD_EXT_RE = /\.(md|markdown)$/i;
const FILE_EXT_RE = /\.([a-z][a-z0-9_-]*)$/i;

/**
 * Normaliza separadores de ruta (\ -> /), colapsa barras consecutivas y elimina barra final.
 */
export function normalizePath(p: string): string {
  if (!p) return '';
  return p.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
}

/**
 * Obtiene la ruta relativa de un archivo con respecto a la raíz de la bóveda,
 * eliminando la extensión .md y manejando comparación case-insensitive para letras de unidad en Windows.
 */
export function getRelativeVaultPath(fullPath: string, vaultPath: string): string {
  if (!fullPath) return '';
  const normFull = normalizePath(fullPath);
  const normVault = normalizePath(vaultPath);
  const lowerFull = normFull.toLowerCase();
  const lowerVault = normVault.toLowerCase();

  // Comparación case-insensitive con límite de directorio para evitar colisiones (C:/Vault vs C:/Vault2)
  if (
    normVault &&
    (lowerFull === lowerVault || lowerFull.startsWith(`${lowerVault}/`))
  ) {
    const rel = normFull.slice(normVault.length).replace(/^\/+/, '');
    return rel.replace(/\.(md|canvas|base|markdown)$/i, '');
  }
  // Fallback: si sigue teniendo letra de unidad o ruta absoluta, tomar solo el nombre del archivo sin extensión
  const parts = normFull.split('/');
  return (parts[parts.length - 1] || normFull).replace(/\.(md|canvas|base|markdown)$/i, '');
}

/**
 * Obtiene únicamente los segmentos de carpetas relativas dentro de la bóveda
 * (excluyendo el nombre del archivo y la ruta absoluta de la bóveda).
 */
export function getRelativeVaultFolderSegments(fullPath: string, vaultPath: string): string[] {
  if (!fullPath) return [];
  const rel = getRelativeVaultPath(fullPath, vaultPath);
  const parts = rel.split('/').filter(Boolean);
  parts.pop(); // descarta el nombre de la nota
  return parts;
}

/**
 * Obtiene el nombre del archivo limpio (sin carpetas padre y sin extensiones .md, .canvas o .base).
 */
export function getCleanFileName(filePath: string): string {
  if (!filePath) return '';
  const norm = normalizePath(filePath);
  const parts = norm.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  return last.replace(NOTE_EXT_RE, '') || last;
}

/**
 * Determina si una ruta de archivo coincide con alguna de las reglas de exclusión
 * de Urano (rutas de carpeta, prefijos, sufijos wildcard o expresiones regulares).
 *
 * Las reglas se aplican a la ruta relativa a la bóveda: con una ruta absoluta, pase
 * `vaultPath` para que las carpetas por encima de la bóveda (p. ej. "Desktop/") no cuenten.
 */
export function isPathExcluded(
  filePath: string,
  filters: string[],
  vaultPath?: string | null
): boolean {
  if (!filePath || !filters || filters.length === 0) return false;
  let norm = normalizePath(filePath).toLowerCase();
  if (vaultPath) {
    const root = normalizePath(vaultPath).replace(/\/+$/, '').toLowerCase();
    if (root && norm.startsWith(`${root}/`)) norm = norm.slice(root.length + 1);
  }
  const fileName = norm.split('/').pop() || '';

  return filters.some((filter) => {
    const clean = (filter || '').trim().toLowerCase();
    if (!clean) return false;

    // Sintaxis de expresión regular: /patrón/
    if (clean.startsWith('/') && clean.endsWith('/') && clean.length > 2) {
      try {
        const regex = new RegExp(clean.slice(1, -1));
        return regex.test(norm) || regex.test(fileName);
      } catch {
        return false;
      }
    }

    // Ruta de carpeta: termina con '/'
    if (clean.endsWith('/')) {
      const folder = clean.slice(0, -1);
      return (
        norm.includes(`/${folder}/`) ||
        norm.startsWith(`${folder}/`) ||
        norm.endsWith(`/${folder}`) ||
        norm === folder
      );
    }

    // Wildcard: p. ej. *.excalidraw.md
    if (clean.startsWith('*')) {
      const suffix = clean.slice(1);
      return norm.endsWith(suffix) || fileName.endsWith(suffix);
    }

    return norm.includes(clean) || fileName === clean;
  });
}

function extractTrailingExt(normPath: string): string | null {
  const base = normPath.split('/').pop() || '';
  const lastDot = base.lastIndexOf('.');
  // A single leading dot (e.g. `[[.net]]`) is part of the base name, not a file extension
  if (lastDot <= 0) return null;
  const match = base.slice(lastDot).match(FILE_EXT_RE);
  return match ? match[1] : null;
}

/**
 * Compara dos rutas de archivo para determinar si representan el mismo archivo,
 * independientemente de separadores de ruta (\ vs /), mayúsculas/minúsculas en Windows,
 * o si una ruta es relativa y la otra absoluta.
 * Garantiza que archivos con diferentes extensiones (como .md vs .canvas) nunca colisionen.
 */
export function isSamePath(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const normA = a.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();
  const normB = b.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '').toLowerCase();

  if (normA === normB) return true;

  const extA = extractTrailingExt(normA);
  const extB = extractTrailingExt(normB);

  // If BOTH paths have an explicit extension and they differ, they CANNOT be the same file
  if (extA && extB && extA !== extB) {
    return false;
  }

  // If one has an extension other than markdown (e.g. canvas, base, images) and the other has no extension,
  // they cannot match (bare names only resolve to markdown)
  if (extA && !['md', 'markdown'].includes(extA) && !extB) return false;
  if (extB && !['md', 'markdown'].includes(extB) && !extA) return false;

  // Suffix matching for relative vs absolute paths (e.g. "subfolder/note.md" vs "C:/vault/subfolder/note.md")
  if (normA.endsWith('/' + normB) || normB.endsWith('/' + normA)) return true;

  const noExtA = normA.replace(NOTE_EXT_RE, '');
  const noExtB = normB.replace(NOTE_EXT_RE, '');

  if (noExtA === noExtB) return true;
  return noExtA.endsWith('/' + noExtB) || noExtB.endsWith('/' + noExtA);
}

/**
 * Extracts normalized target path, `#heading`/`^block` subpath, and scheme URL status
 * from any wikilink or markdown link target (e.g. `[[Folder/Note#Sec|Alias]]` or `Sub/Note%20Dos.md`).
 */
export function parseLinkTargetParts(rawTarget: string): {
  targetPath: string;
  subpath: string;
  isExternalUrl: boolean;
} {
  const trimmed = (rawTarget || '').trim();
  if (!trimmed) {
    return { targetPath: '', subpath: '', isExternalUrl: false };
  }

  const withoutAlias = trimmed.split('|')[0].trim();
  const hashIdx = withoutAlias.indexOf('#');
  const rawPathPart = (hashIdx !== -1 ? withoutAlias.slice(0, hashIdx) : withoutAlias).trim();
  const subpath = hashIdx !== -1 ? withoutAlias.slice(hashIdx) : '';

  const isWinAbs = /^[a-zA-Z]:[/\\]/.test(rawPathPart);
  const isSchemeUrl = !isWinAbs && /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPathPart);
  if (isSchemeUrl || rawPathPart.startsWith('//')) {
    return { targetPath: rawPathPart, subpath, isExternalUrl: true };
  }

  let decoded = rawPathPart;
  if (/%[0-9a-fA-F]{2}/.test(rawPathPart)) {
    try {
      decoded = decodeURIComponent(rawPathPart);
    } catch {
      decoded = rawPathPart;
    }
  }

  return {
    targetPath: normalizePath(decoded),
    subpath,
    isExternalUrl: false,
  };
}

/**
 * Resolves a wikilink target, relative subpath, or full vault file path against `fileTree`.
 * Respects folder qualifiers (never cross-matching another folder when `/` is present),
 * `%20` URI encoding, `#heading` anchors, `|aliases`, and Windows separators.
 */
export function resolveVaultLinkTarget(
  rawTarget: string,
  fileTree: FileItem[],
  activeVault?: string | null
): string | null {
  return resolveLinkAgainstFiles(rawTarget, getFileIndex(fileTree, activeVault), activeVault);
}

function flattenTreeFiles(fileTree: FileItem[]): FileItem[] {
  const allFiles: FileItem[] = [];
  const walk = (items: FileItem[]) => {
    for (const item of items) {
      if (!item.isDir) allFiles.push(item);
      if (item.children?.length) walk(item.children);
    }
  };
  walk(fileTree || []);
  return allFiles;
}

/**
 * Crea un resolvedor de enlaces que aplana el árbol una sola vez y cachea los resultados.
 * Úsalo cuando haya que resolver muchos enlaces contra el mismo árbol (backlinks, grafo, etc.).
 */
export function createVaultLinkResolver(
  fileTree: FileItem[],
  activeVault?: string | null
): (rawTarget: string) => string | null {
  const index = getFileIndex(fileTree, activeVault);
  const cache = new Map<string, string | null>();
  return (rawTarget: string) => {
    if (cache.has(rawTarget)) return cache.get(rawTarget) ?? null;
    const resolved = resolveLinkAgainstFiles(rawTarget, index, activeVault);
    cache.set(rawTarget, resolved);
    return resolved;
  };
}

/** Lookup tables of a file tree. When several files share a key, the first one wins. */
interface FileIndex {
  isEmpty: boolean;
  /** Keys: `full:` path, `rel:` path inside the vault and `name:`, also without extension. */
  paths: Map<string, string>;
  /** Files by last path segment, to match targets with a folder: `[lower-case path, path]`. */
  bySegment: Map<string, Array<[string, string]>>;
}

type ExtensionMode = 'ext' | 'md' | 'any';

const stripExtension = (path: string, mode: ExtensionMode): string =>
  mode === 'ext' ? path : path.replace(mode === 'md' ? MD_EXT_RE : NOTE_EXT_RE, '');

/** One index per tree: every change of the vault creates a new tree. */
const fileIndexes = new WeakMap<FileItem[], { vault: string; index: FileIndex }>();

function getFileIndex(fileTree: FileItem[], activeVault?: string | null): FileIndex {
  const vault = activeVault ? normalizePath(activeVault).toLowerCase() : '';
  const known = fileTree && fileIndexes.get(fileTree);
  if (known && known.vault === vault) return known.index;

  const files = flattenTreeFiles(fileTree);
  const index: FileIndex = { isEmpty: files.length === 0, paths: new Map(), bySegment: new Map() };
  const add = (key: string, path: string) => {
    if (!index.paths.has(key)) index.paths.set(key, path);
  };
  for (const { path, name } of files) {
    const norm = normalizePath(path);
    const lower = norm.toLowerCase();
    const rel = vault && lower.startsWith(`${vault}/`) ? norm.slice(vault.length + 1) : norm;
    add(`full:${lower}`, path);
    for (const mode of ['ext', 'md', 'any'] as const) {
      add(`rel:${mode}:${stripExtension(rel, mode).toLowerCase()}`, path);
      add(`name:${mode}:${stripExtension(name, mode).toLowerCase()}`, path);
      const stripped = stripExtension(norm, mode).toLowerCase();
      const segment = `${mode}:${stripped.slice(stripped.lastIndexOf('/') + 1)}`;
      const sameName = index.bySegment.get(segment);
      if (sameName) sameName.push([stripped, path]);
      else index.bySegment.set(segment, [[stripped, path]]);
    }
  }
  if (fileTree) fileIndexes.set(fileTree, { vault, index });
  return index;
}

function resolveLinkAgainstFiles(
  rawTarget: string,
  index: FileIndex,
  activeVault?: string | null
): string | null {
  const { targetPath, isExternalUrl } = parseLinkTargetParts(rawTarget);
  if (!targetPath || isExternalUrl || index.isEmpty) return null;

  const lowerFullTarget = targetPath.toLowerCase();

  // 1. Exact full path match
  const exactFull = index.paths.get(`full:${lowerFullTarget}`);
  if (exactFull) return exactFull;

  const normVault = activeVault ? normalizePath(activeVault) : '';
  const lowerVault = normVault.toLowerCase();
  let relSource = targetPath;
  if (lowerVault && lowerFullTarget.startsWith(`${lowerVault}/`)) {
    relSource = targetPath.slice(normVault.length + 1);
  }

  const relTarget = relSource.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
  if (!relTarget) return null;

  const lowerRelTarget = relTarget.toLowerCase();
  const baseTarget = lowerRelTarget.split('/').pop() || '';
  // A target without extension prefers Markdown notes over canvases and bases
  const modes: ExtensionMode[] = FILE_EXT_RE.test(baseTarget) ? ['ext'] : ['md', 'any'];

  // 2. Exact vault-relative path match
  if (normVault) {
    for (const mode of modes) {
      const exactRel = index.paths.get(`rel:${mode}:${lowerRelTarget}`);
      if (exactRel) return exactRel;
    }
  }

  // 3. Relative subpath suffix match when target includes a folder qualifier
  if (lowerRelTarget.includes('/')) {
    for (const mode of modes) {
      const match = index.bySegment
        .get(`${mode}:${baseTarget}`)
        ?.find(([path]) => path === lowerRelTarget || path.endsWith(`/${lowerRelTarget}`));
      if (match) return match[1];
    }
    return null;
  }

  // 4. Shortest bare-name match when target contains no '/'
  for (const mode of modes) {
    const byName = index.paths.get(`name:${mode}:${lowerRelTarget}`);
    if (byName) return byName;
  }
  return null;
}

/**
 * Resuelve una ruta de archivo dentro de la bóveda buscando primero en el árbol de archivos
 * o uniéndola con activeVault si es una ruta relativa.
 */
export function resolveFilePathInVault(
  filePath: string,
  fileTree: FileItem[],
  activeVault?: string | null
): string {
  if (!filePath) return '';

  const resolved = resolveVaultLinkTarget(filePath, fileTree || [], activeVault);
  if (resolved) return resolved;

  const normPath = normalizePath(filePath);
  if (activeVault) {
    const normVault = normalizePath(activeVault);
    const lowerPath = normPath.toLowerCase();
    const lowerVault = normVault.toLowerCase();
    if (lowerPath === lowerVault || lowerPath.startsWith(`${lowerVault}/`)) {
      return normPath;
    }
    return `${normVault}/${normPath.replace(/^\/+/, '')}`;
  }

  return normPath;
}
