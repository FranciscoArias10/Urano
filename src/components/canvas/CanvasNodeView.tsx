import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Globe } from 'lucide-react';
import { CanvasNode, CanvasNodeSide } from '../../types/canvas';
import {
  isCustomCanvasColor,
  resolveCanvasColor,
} from './canvasMath';
import { useVaultStore } from '../../stores/vaultStore';
import { useNoteText } from '../../services/vaultNotes';
import { isImagePath } from '../../services/storageAdapter';
import { resolveImageBlobUrl } from '../../editor/imageExtension';
import { CanvasMarkdown } from './CanvasMarkdown';
import { CanvasFloatingMenu } from './CanvasFloatingMenu';
import { resolveCanvasVaultFile } from './canvasOperations';
import { useT } from '../../stores/localeStore';

interface CanvasNodeViewProps {
  node: CanvasNode;
  isSelected: boolean;
  isDragging: boolean;
  readonly: boolean;
  onSelect: (e: React.MouseEvent) => void;
  onStartDrag: (e: React.MouseEvent) => void;
  onStartResize: (e: React.MouseEvent, handle: string) => void;
  onStartConnect: (e: React.MouseEvent, side: CanvasNodeSide) => void;
  onUpdateText: (nodeId: string, text: string) => void;
  onUpdateGroupLabel?: (nodeId: string, label: string) => void;
  onOpenFile?: (filePath: string) => void;
  /** Abre un wikilink embebido en el contenido de una nota. */
  onOpenLink?: (target: string) => void;
  isEditingText?: boolean;
  setIsEditingText?: (editing: boolean) => void;
  /** Elimina el nodo (botón "Eliminar" de la barra flotante). */
  onDeleteNode?: (nodeId: string) => void;
  /** Aplica uno de los 6 colores del Canvas (botón "Color"). */
  onSetNodeColor?: (nodeId: string, colorKey?: string) => void;
  /** Captura una instantánea única en Undo antes de arrastrar la rueda de color. */
  onBeginColorPreview?: () => void;
  /** Actualiza el color en vivo sin apilar entradas repetidas en Undo. */
  onPreviewNodeColor?: (nodeId: string, colorKey?: string) => void;
  /** Centra la cámara y ajusta el zoom para encuadrar el nodo. */
  onZoomToNode?: (nodeId: string) => void;
  /** Cuándo mostrar la etiqueta de la tarjeta (`always` | `hover` | `never`). */
  cardLabelMode?: 'always' | 'hover' | 'never';
  /** Si es `true`, oculta el contenido pesado de la tarjeta (por umbral de zoom). */
  hideContent?: boolean;
}

/** Extrae el nombre del archivo (con extensión) a partir de la ruta absoluta. */
function baseName(filePath: string): string {
  if (!filePath) return '';
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

/** Título legible de una nota (nombre sin extensión). */
function noteTitle(filePath: string): string {
  return baseName(filePath).replace(/\.md$/i, '');
}

/**
 * Controles que deben conservar su comportamiento nativo: nunca inician el
 * arrastre del nodo. El cuerpo de la tarjeta (texto, markdown, imagen) no está
 * incluido a propósito, para que un clic simple siempre pueda mover el nodo.
 */
function isInteractiveCanvasTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'textarea, input, select, button, a, [contenteditable="true"], .canvas-menu, .canvas-node-resizer, .canvas-node-connection'
    )
  );
}

export const CanvasNodeView: React.FC<CanvasNodeViewProps> = ({
  node,
  isSelected,
  isDragging,
  readonly,
  onSelect,
  onStartDrag,
  onStartResize,
  onStartConnect,
  onUpdateText,
  onUpdateGroupLabel,
  onOpenFile,
  onOpenLink,
  isEditingText: parentIsEditing,
  setIsEditingText: parentSetIsEditing,
  onDeleteNode,
  onSetNodeColor,
  onBeginColorPreview,
  onPreviewNodeColor,
  onZoomToNode,
  cardLabelMode = 'always',
  hideContent = false,
}) => {
  const t = useT();
  const [localIsEditing, setLocalIsEditing] = useState(false);
  const isEditing = parentIsEditing !== undefined ? parentIsEditing : localIsEditing;
  const setIsEditing = parentSetIsEditing || setLocalIsEditing;

  const [editText, setEditText] = useState(node.type === 'text' ? node.text : '');
  const [groupLabelEdit, setGroupLabelEdit] = useState(
    node.type === 'group' ? node.label || t('canvas.node.group') : ''
  );
  const [isEditingGroupLabel, setIsEditingGroupLabel] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const { updateNoteContent, fileTree, files, activeVault } = useVaultStore();

  // Un nodo sin color propio usa el estilo por defecto de Urano:
  // borde `1px solid #3a3a3a` y fondo `#1e1e1e` (definidos en canvasStyles.css).
  // Los colores personalizados (`#rrggbb`) también participan del tema.
  const hasTheme = Boolean(node.color);
  const colorScheme = resolveCanvasColor(node.color);
  const hasCustomColor = isCustomCanvasColor(node.color);

  const isFileNode = node.type === 'file';
  const isTextNode = node.type === 'text';
  const filePath = isFileNode ? node.file : '';
  const resolvedFilePath = isFileNode
    ? resolveCanvasVaultFile(filePath, fileTree, files, activeVault)
    : '';
  const textContent = isTextNode ? node.text : '';
  const isImageFile = isFileNode && isImagePath(filePath);
  const isNoteFile = isFileNode && !isImageFile;

  /* ---------------------------------------------------------------- */
  /* Imagen del vault (cargador BlobURL compartido)                    */
  /* ---------------------------------------------------------------- */
  const [fileImageUrl, setFileImageUrl] = useState<string>('');

  useEffect(() => {
    let cancelled = false;
    if (isImageFile) {
      resolveImageBlobUrl(resolvedFilePath || filePath).then((url) => {
        if (!cancelled) setFileImageUrl(url);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [filePath, resolvedFilePath, isImageFile]);

  /* ---------------------------------------------------------------- */
  /* Contenido de la nota del vault                                    */
  /* ---------------------------------------------------------------- */
  const [noteText, setNoteText] = useNoteText(isNoteFile ? resolvedFilePath || filePath : '');
  const noteContent = noteText ?? '';
  // Until the note is loaded its editor is read-only: its text must not be overwritten
  const isNoteLoaded = noteText !== null;
  const isDraftReadyRef = useRef(false);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const noteDraftRef = useRef<string>('');

  useEffect(() => {
    if (isNoteFile && (!isEditing || !isDraftReadyRef.current)) {
      setNoteDraft(noteContent);
      noteDraftRef.current = noteContent;
      isDraftReadyRef.current = isNoteLoaded;
    }
  }, [noteContent, isNoteFile, isEditing, isNoteLoaded]);

  useEffect(() => {
    if (isTextNode) {
      setEditText(textContent);
    }
  }, [node, isTextNode, textContent]);

  useEffect(() => {
    if (isEditing && textareaRef.current) {
      textareaRef.current.focus();
      const len = textareaRef.current.value.length;
      textareaRef.current.setSelectionRange(len, len);
    }
  }, [isEditing]);

  const handleTextBlur = useCallback(() => {
    setIsEditing(false);
    onUpdateText(node.id, editText);
  }, [editText, node.id, onUpdateText, setIsEditing]);

  const handleNoteBlur = useCallback(() => {
    setIsEditing(false);
    const targetNotePath = resolvedFilePath || filePath;
    if (isNoteLoaded && targetNotePath && noteDraftRef.current !== noteContent) {
      setNoteText(noteDraftRef.current);
      updateNoteContent(targetNotePath, noteDraftRef.current);
    }
  }, [isNoteLoaded, resolvedFilePath, filePath, noteContent, setNoteText, updateNoteContent, setIsEditing]);

  const handleGroupLabelBlur = () => {
    setIsEditingGroupLabel(false);
    if (onUpdateGroupLabel) {
      onUpdateGroupLabel(node.id, groupLabelEdit);
    }
  };

  const isGroup = node.type === 'group';
  const canEditTextBody = isTextNode || isNoteFile;
  const effectiveIsEditing = isEditing && canEditTextBody;
  const isLodHidden = hideContent && !isGroup && !effectiveIsEditing;

  // Si el padre solicita editar un grupo (ej. clic derecho → Editar), abrir edición de etiqueta
  useEffect(() => {
    if (isEditing && !canEditTextBody) {
      if (isGroup && !readonly) {
        setIsEditingGroupLabel(true);
      }
      setIsEditing(false);
    }
  }, [isEditing, canEditTextBody, isGroup, readonly, setIsEditing]);

  const getLodSummary = (): string => {
    if (isFileNode) return noteTitle(filePath) || baseName(filePath);
    if (node.type === 'link') return node.url;
    if (isTextNode) {
      const firstLine = (textContent || '').trim().split('\n')[0] || '';
      return firstLine.replace(/^#+\s*/, '').slice(0, 60);
    }
    return '';
  };

  /* ---------------------------------------------------------------- */
  /* Punto de conexión único                                           */
  /* ---------------------------------------------------------------- */
  // El punto se muestra en el borde más cercano al mouse. Si el nodo está
  // seleccionado y el mouse no está encima, se usa el borde inferior.
  const [hoverSide, setHoverSide] = useState<CanvasNodeSide | null>(null);
  const connectionSide: CanvasNodeSide = hoverSide ?? 'bottom';
  const showConnectionPoint =
    !readonly && !isGroup && !effectiveIsEditing && (isSelected || hoverSide !== null);

  const handleNodeMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (readonly || isGroup || effectiveIsEditing) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    const distances: Array<[CanvasNodeSide, number]> = [
      ['top', e.clientY - rect.top],
      ['right', rect.right - e.clientX],
      ['bottom', rect.bottom - e.clientY],
      ['left', e.clientX - rect.left],
    ];
    const nearest = distances.reduce((best, current) =>
      current[1] < best[1] ? current : best
    )[0];
    setHoverSide((prev) => (prev === nearest ? prev : nearest));
  };

  const connectionPointStyle: React.CSSProperties = {
    position: 'absolute',
    width: '18px',
    height: '18px',
    borderRadius: '50%',
    background: hasCustomColor ? colorScheme.hex : 'var(--interactive-accent, #e06c1b)',
    border: '3.5px solid #2f2f2f',
    boxSizing: 'border-box',
    cursor: 'crosshair',
    zIndex: 120,
    ...(connectionSide === 'top' && {
      top: '-9px',
      left: '50%',
      transform: 'translateX(-50%)',
    }),
    ...(connectionSide === 'right' && {
      right: '-9px',
      top: '50%',
      transform: 'translateY(-50%)',
    }),
    ...(connectionSide === 'bottom' && {
      bottom: '-9px',
      left: '50%',
      transform: 'translateX(-50%)',
    }),
    ...(connectionSide === 'left' && {
      left: '-9px',
      top: '50%',
      transform: 'translateY(-50%)',
    }),
  };

  /* ---------------------------------------------------------------- */
  /* Barra flotante del nodo (.canvas-menu)                            */
  /* ---------------------------------------------------------------- */
  // Solo los nodos de texto, las notas del vault y los grupos tienen algo que
  // editar; en los grupos "Editar" edita la etiqueta del grupo.
  const canEdit = isTextNode || isNoteFile || isGroup;

  const handleMenuEdit = useCallback(() => {
    if (!canEdit) return;
    if (isGroup) {
      setIsEditingGroupLabel(true);
      return;
    }
    setIsEditing(true);
    // El menú sigue visible mientras se edita; al pulsar "Editar" devolvemos
    // el foco al editor aunque ya estuviera abierto.
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [canEdit, isGroup, setIsEditing]);

  /* ---------------------------------------------------------------- */
  /* Render                                                             */
  /* ---------------------------------------------------------------- */
  const renderTextNode = () => {
    if (isEditing) {
      return (
        <textarea
          ref={textareaRef}
          value={editText}
          onChange={(e) => setEditText(e.target.value)}
          onBlur={handleTextBlur}
          onKeyDown={(e) => {
            if (e.key === 'Escape') handleTextBlur();
          }}
          className="canvas-node-textarea"
          placeholder=""
          spellCheck={false}
        />
      );
    }
    return (
      <div className="canvas-node-body canvas-node-text-body">
        {textContent?.trim() ? (
          <CanvasMarkdown content={textContent} onOpenLink={onOpenLink} />
        ) : null}
      </div>
    );
  };

  const renderNoteNode = () => {
    if (isEditing) {
      return (
        <textarea
          ref={textareaRef}
          value={noteDraft}
          readOnly={!isNoteLoaded}
          onChange={(e) => {
            noteDraftRef.current = e.target.value;
            setNoteDraft(e.target.value);
          }}
          onBlur={handleNoteBlur}
          onKeyDown={(e) => {
            if (e.key === 'Escape') handleNoteBlur();
          }}
          className="canvas-node-textarea canvas-node-note-textarea"
          placeholder=""
          spellCheck={false}
        />
      );
    }
    return (
      <div className="canvas-node-body canvas-node-note-body">
        <h1 className="canvas-node-note-title">{noteTitle(filePath)}</h1>
        <CanvasMarkdown content={noteContent} onOpenLink={onOpenLink} />
      </div>
    );
  };

  const renderImageNode = () => {
    return (
      <div className="canvas-node-body canvas-node-image-body">
        {fileImageUrl ? (
          <img
            src={fileImageUrl}
            alt={baseName(filePath)}
            className="canvas-node-image"
            draggable={false}
          />
        ) : (
          <div className="canvas-node-image-loading">{t('canvas.node.loadingImage')}</div>
        )}
      </div>
    );
  };

  return (
    <div
      className={`canvas-node ${isGroup ? 'canvas-node-group' : ''} ${
        isSelected ? 'is-selected' : ''
      } ${isDragging ? 'is-dragging' : ''} ${effectiveIsEditing ? 'is-editing' : ''} ${
        hasTheme ? 'is-themed' : ''
      } ${isLodHidden ? 'is-lod-hidden' : ''}`}
      style={{
        transform: `translate(${node.x}px, ${node.y}px)`,
        width: `${node.width}px`,
        height: `${node.height}px`,
        zIndex: isGroup ? 1 : isSelected || isDragging ? 10 : 3,
        // La barra flotante y el círculo de conexión viven fuera de la tarjeta.
        overflow: 'visible',
        ...(hasTheme ? ({ '--canvas-node-color': colorScheme.hex } as React.CSSProperties) : {}),
      }}
      onClick={readonly ? onSelect : undefined}
      onMouseDown={(e) => {
        if (readonly) return;
        // En edición (o sobre un control nativo) no se arrastra el nodo, pero
        // tampoco dejamos que el canvas interprete el clic como fondo.
        if (effectiveIsEditing || isEditingGroupLabel || isInteractiveCanvasTarget(e.target)) {
          e.stopPropagation();
          return;
        }
        // Un clic simple selecciona e inicia el arrastre al instante, incluso
        // si la tarjeta ya estaba seleccionada. Editar requiere doble clic.
        onStartDrag(e);
      }}
      onMouseMove={handleNodeMouseMove}
      onMouseLeave={() => setHoverSide(null)}
    >
      {/* Etiqueta del archivo FUERA de la tarjeta, sobre la esquina superior izquierda */}
      {isFileNode && cardLabelMode !== 'never' && (
        <div
          className="canvas-node-label"
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey) {
              e.stopPropagation();
              onOpenFile?.(resolvedFilePath || filePath);
            }
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            onOpenFile?.(resolvedFilePath || filePath);
          }}
        >
          {baseName(filePath)}
        </div>
      )}

      {/* Group Title Tab on top-left */}
      {isGroup && (
        <div
          className="canvas-group-label"
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!readonly) setIsEditingGroupLabel(true);
          }}
        >
          {isEditingGroupLabel ? (
            <input
              type="text"
              autoFocus
              value={groupLabelEdit}
              onChange={(e) => setGroupLabelEdit(e.target.value)}
              onBlur={handleGroupLabelBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleGroupLabelBlur();
              }}
              className="bg-transparent text-urano-text outline-none font-semibold text-xs min-w-[80px]"
            />
          ) : (
            <span>{node.label || t('canvas.node.group')}</span>
          )}
        </div>
      )}

      {/* Main Node Container */}
      <div
        className={`canvas-node-container ${
          node.type === 'text' ? 'is-text' : node.type === 'file' ? 'is-file' : ''
        } ${isImageFile ? 'is-image' : ''}`}
        onDoubleClick={(e) => {
          e.stopPropagation();
          if (readonly) return;
          // Solo el doble clic (nunca el clic simple) entra en edición.
          if (node.type === 'text' || isNoteFile) {
            setIsEditing(true);
          }
        }}
      >
        {/* Node Content based on type */}
        <div className="canvas-node-content">
          {isLodHidden ? (
            <div className="canvas-node-lod-placeholder">
              {getLodSummary() ? (
                <span className="canvas-node-lod-title">{getLodSummary()}</span>
              ) : (
                <>
                  <span className="canvas-node-lod-bar" />
                  <span className="canvas-node-lod-bar is-short" />
                </>
              )}
            </div>
          ) : (
            <>
              {node.type === 'text' && renderTextNode()}

              {isFileNode && (isImageFile ? renderImageNode() : renderNoteNode())}

              {/* TYPE: LINK */}
              {node.type === 'link' && (
                <div className="w-full h-full flex flex-col items-center justify-center text-center p-2">
                  {node.url.match(/\.(jpeg|jpg|gif|png|webp|svg)$/i) ? (
                    <img
                      src={node.url}
                      alt={t('canvas.node.linkMedia')}
                      className="max-w-full max-h-full object-contain rounded select-none"
                    />
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      <Globe size={32} className="text-orange-400 opacity-80" />
                      <a
                        href={node.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        className="text-xs text-orange-400 hover:underline break-all max-w-[200px]"
                      >
                        {node.url}
                      </a>
                    </div>
                  )}
                </div>
              )}

              {/* TYPE: GROUP */}
              {node.type === 'group' && (
                <div className="w-full h-full pointer-events-none" />
              )}
            </>
          )}
        </div>
      </div>

      {/* 8 Resizers (4 lados + 4 esquinas, incluidos grupos) */}
      {!readonly && (
        <>
          {(['n', 'e', 's', 'w'] as const).map((side) => (
            <div
              key={side}
              className="canvas-node-resizer"
              data-resize={side}
              onMouseDown={(e) => {
                if (e.target !== e.currentTarget) return;
                e.stopPropagation();
                onStartResize(e, side);
              }}
            />
          ))}
          {(['nw', 'ne', 'sw', 'se'] as const).map((corner) => (
            <div
              key={corner}
              className="canvas-node-resizer is-corner"
              data-resize={corner}
              onMouseDown={(e) => {
                if (e.target !== e.currentTarget) return;
                e.stopPropagation();
                onStartResize(e, corner);
              }}
            />
          ))}
        </>
      )}

      {/* Único círculo de conexión: en el borde más cercano al mouse o, por
          defecto, en el borde inferior cuando el nodo está seleccionado. */}
      {showConnectionPoint && (
        <div
          className="canvas-node-connection"
          data-side={connectionSide}
          title={t('canvas.node.connect')}
          style={connectionPointStyle}
          onMouseDown={(e) => {
            e.stopPropagation();
            onStartConnect(e, connectionSide);
          }}
        />
      )}

      {/* Barra flotante de acciones: FUERA y ARRIBA de la tarjeta, centrada.
          Vive dentro de `.canvas-node` (overflow visible) para no recortarse. */}
      {isSelected && !readonly && (
        <CanvasFloatingMenu
          node={node}
          onDelete={() => onDeleteNode?.(node.id)}
          onSetColor={(colorKey) => onSetNodeColor?.(node.id, colorKey)}
          onBeginColorPreview={onBeginColorPreview}
          onPreviewColor={(colorKey) => onPreviewNodeColor?.(node.id, colorKey)}
          onZoomToSelection={() => onZoomToNode?.(node.id)}
          onEdit={canEdit ? handleMenuEdit : undefined}
        />
      )}
    </div>
  );
};
