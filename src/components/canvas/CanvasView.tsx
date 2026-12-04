import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import {
  StickyNote,
  FileText,
  FileImage,
  FolderPlus,
  Maximize,
  Copy,
  Trash2,
  Edit2,
  FilePlus,
  Palette,
  CheckSquare,
  Link2,
  Frame,
  Image as ImageIcon,
} from 'lucide-react';
import { useVaultStore } from '../../stores/vaultStore';
import { useSettingsStore } from '../../stores/settingsStore';
import { validateVaultRelativePath } from '../../utils/fileNameValidation';
import { normalizePath } from '../../utils/pathUtils';
import { useNoticeStore } from '../common/Notice';
import { useT } from '../../stores/localeStore';

let activeCanvasFlushHandler: (() => Promise<void>) | null = null;

export async function flushActiveCanvasIfNeeded(): Promise<void> {
  if (activeCanvasFlushHandler) {
    await activeCanvasFlushHandler();
  }
}
import {
  CanvasNode,
  CanvasEdge,
  CanvasData,
  CanvasNodeSide,
  CanvasPoint,
  CanvasGroupNode,
} from '../../types/canvas';
import {
  generateCanvasId,
  getNodeBBox,
  getBoundingBox,
  doBBoxesIntersect,
  isNodeInGroup,
  getBezierPath,
  getSideCoordinates,
  getSideCenter,
  autoSide,
  closestSide,
  CANVAS_COLORS,
  facingSide,
} from './canvasMath';
import { CanvasControls } from './CanvasControls';
import { CanvasCardMenu, CanvasCardMenuType } from './CanvasCardMenu';
import { CanvasFloatingMenu } from './CanvasFloatingMenu';
import { CanvasNodeView } from './CanvasNodeView';
import { CanvasEdgeView } from './CanvasEdgeView';
import { VaultFileModal, VaultFileModalMode } from './VaultFileModal';
import { UranoMenu, MenuItemData } from '../common/UranoMenu';
import { isImagePath, toUint8Array } from '../../services/storageAdapter';
import {
  resolveImageBlobUrl,
  resolveVaultImagePath,
  saveClipboardImageToVault,
} from '../../editor/imageExtension';
import { isSamePath } from '../../utils/pathUtils';
import {
  appendNodeWithPendingEdge,
  isCanvasNodeEditable,
  parseCanvasContent,
  resolveCanvasVaultFile,
  resolveContextMenuSelection,
  toCanvasVaultPath,
} from './canvasOperations';
import './canvasStyles.css';

interface CanvasViewProps {
  filePath: string;
}

/** Tamaño de la cuadrícula used por "Snap to grid". */
const GRID_SIZE = 20;

/** Límites de zoom del Canvas (1 = 100 %). */
const MIN_ZOOM = 0.15;
const MAX_ZOOM = 4.0;

/**
 * Sensibilidad del zoom por rueda (factor exponencial `exp(-deltaY * k)`).
 * Urano (urano.asar/app.js, Canvas.onWheel) usa `-deltaY / 300` en
 * espacio log2 con `deltaMode` normalizado (LINE ×40, PAGE ×800); aquí el
 * pellizco de trackpad (ctrlKey) es más fino y la rueda discreta del ratón más gruesa.
 */
const WHEEL_ZOOM_SENSITIVITY_PINCH = 0.012;
const WHEEL_ZOOM_SENSITIVITY_MOUSE = 0.0025;

/**
 * Pellizco de touchpad en Linux / WebKitGTK. El webview consume el gesto de
 * forma nativa (GtkGestureZoom → page zoom de toda la ventana) sin emitir
 * ningún evento DOM, así que `src-tauri/src/commands/canvas.rs` lo intercepta
 * mientras el puntero está sobre un Canvas y lo reenvía con este evento Tauri.
 */
const CANVAS_PINCH_EVENT = 'canvas:touchpad-pinch';

interface TouchpadPinchPayload {
  phase: 'begin' | 'update' | 'end' | 'cancel';
  /** Escala acumulada respecto al inicio del gesto (1.0 en `begin`). */
  scale: number;
  /** Foco del gesto en píxeles CSS relativos al webview (≡ clientX / clientY). */
  x: number;
  y: number;
  /** Desplazamiento del foco desde el evento anterior. */
  dx: number;
  dy: number;
  fingers: number;
}

/** Dimensiones por defecto de los nodos (1:1 con Urano). */
const DEFAULT_TEXT_NODE_SIZE = { width: 250, height: 100 };
const DEFAULT_FILE_NODE_SIZE = { width: 400, height: 300 };
const DEFAULT_IMAGE_NODE_SIZE = { width: 400, height: 300 };

const snap = (value: number): number => Math.round(value / GRID_SIZE) * GRID_SIZE;

const OBJECT_SNAP_THRESHOLD = 8;

interface SnapGuideLines {
  x: number | null;
  y: number | null;
}

function findObjectSnapOffset(
  target: { x: number; y: number; width: number; height: number },
  others: CanvasNode[],
): { dx: number; dy: number; guideX: number | null; guideY: number | null } {
  const tx = [target.x, target.x + target.width / 2, target.x + target.width];
  const ty = [target.y, target.y + target.height / 2, target.y + target.height];

  let bestAbsDx = OBJECT_SNAP_THRESHOLD + 1;
  let bestDx = 0;
  let guideX: number | null = null;

  let bestAbsDy = OBJECT_SNAP_THRESHOLD + 1;
  let bestDy = 0;
  let guideY: number | null = null;

  for (const other of others) {
    const ox = [other.x, other.x + other.width / 2, other.x + other.width];
    const oy = [other.y, other.y + other.height / 2, other.y + other.height];

    for (const tVal of tx) {
      for (const oVal of ox) {
        const diff = oVal - tVal;
        const abs = Math.abs(diff);
        if (abs < bestAbsDx) {
          bestAbsDx = abs;
          bestDx = diff;
          guideX = oVal;
        }
      }
    }

    for (const tVal of ty) {
      for (const oVal of oy) {
        const diff = oVal - tVal;
        const abs = Math.abs(diff);
        if (abs < bestAbsDy) {
          bestAbsDy = abs;
          bestDy = diff;
          guideY = oVal;
        }
      }
    }
  }

  return {
    dx: bestAbsDx <= OBJECT_SNAP_THRESHOLD ? bestDx : 0,
    dy: bestAbsDy <= OBJECT_SNAP_THRESHOLD ? bestDy : 0,
    guideX: bestAbsDx <= OBJECT_SNAP_THRESHOLD ? guideX : null,
    guideY: bestAbsDy <= OBJECT_SNAP_THRESHOLD ? guideY : null,
  };
}

function snapResizeToObjects(
  rect: { x: number; y: number; width: number; height: number },
  handle: string,
  others: CanvasNode[],
  minDim: number,
): { x: number; y: number; width: number; height: number; guideX: number | null; guideY: number | null } {
  let { x, y, width, height } = rect;
  let bestAbsDx = OBJECT_SNAP_THRESHOLD + 1;
  let guideX: number | null = null;
  let snapXTarget: number | null = null;

  let bestAbsDy = OBJECT_SNAP_THRESHOLD + 1;
  let guideY: number | null = null;
  let snapYTarget: number | null = null;

  for (const other of others) {
    const ox = [other.x, other.x + other.width / 2, other.x + other.width];
    const oy = [other.y, other.y + other.height / 2, other.y + other.height];

    if (handle.includes('e')) {
      const right = x + width;
      for (const oVal of ox) {
        const abs = Math.abs(oVal - right);
        if (abs < bestAbsDx && oVal - x >= minDim) {
          bestAbsDx = abs;
          snapXTarget = oVal;
          guideX = oVal;
        }
      }
    } else if (handle.includes('w')) {
      for (const oVal of ox) {
        const abs = Math.abs(oVal - x);
        if (abs < bestAbsDx && x + width - oVal >= minDim) {
          bestAbsDx = abs;
          snapXTarget = oVal;
          guideX = oVal;
        }
      }
    }

    if (handle.includes('s')) {
      const bottom = y + height;
      for (const oVal of oy) {
        const abs = Math.abs(oVal - bottom);
        if (abs < bestAbsDy && oVal - y >= minDim) {
          bestAbsDy = abs;
          snapYTarget = oVal;
          guideY = oVal;
        }
      }
    } else if (handle.includes('n')) {
      for (const oVal of oy) {
        const abs = Math.abs(oVal - y);
        if (abs < bestAbsDy && y + height - oVal >= minDim) {
          bestAbsDy = abs;
          snapYTarget = oVal;
          guideY = oVal;
        }
      }
    }
  }

  if (snapXTarget !== null) {
    if (handle.includes('e')) {
      width = snapXTarget - x;
    } else if (handle.includes('w')) {
      width = x + width - snapXTarget;
      x = snapXTarget;
    }
  }

  if (snapYTarget !== null) {
    if (handle.includes('s')) {
      height = snapYTarget - y;
    } else if (handle.includes('n')) {
      height = y + height - snapYTarget;
      y = snapYTarget;
    }
  }

  return { x, y, width, height, guideX, guideY };
}

/** Obtiene el tamaño natural de una imagen a partir de su URL. */
function getImageNaturalSize(url: string): Promise<{ width: number; height: number } | null> {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new window.Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export const CanvasView: React.FC<CanvasViewProps> = ({ filePath }) => {
  const {
    updateContent,
    selectFile,
    refreshTree,
    activeVault,
    openOrCreateWikilink,
    fileTree,
  } = useVaultStore();
  const { showNotice } = useNoticeStore();
  const t = useT();

  const canvasWheelBehavior = useSettingsStore((s) => s.settings.canvasWheelBehavior);
  const canvasCtrlDragBehavior = useSettingsStore((s) => s.settings.canvasCtrlDragBehavior);
  const canvasCardLabel = useSettingsStore((s) => s.settings.canvasCardLabel);
  const canvasSnapToGrid = useSettingsStore((s) => s.settings.canvasSnapToGrid);
  const canvasSnapToObjects = useSettingsStore((s) => s.settings.canvasSnapToObjects);
  const canvasZoomThreshold = useSettingsStore((s) => s.settings.canvasZoomThreshold);

  const [canvasData, setCanvasData] = useState<CanvasData>({ nodes: [], edges: [] });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<CanvasPoint>({ x: 0, y: 0 });
  const [readonly, setReadonly] = useState(false);
  const readonlyRef = useRef(false);
  readonlyRef.current = readonly;
  const [snapToGrid, setSnapToGrid] = useState(canvasSnapToGrid);
  const [snapGuides, setSnapGuides] = useState<SnapGuideLines | null>(null);
  const ctrlDragMenuRef = useRef<{ startX: number; startY: number } | null>(null);

  useEffect(() => {
    setSnapToGrid(canvasSnapToGrid);
  }, [canvasSnapToGrid]);

  // Selection
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Dragging Canvas (Panning)
  const [isPanning, setIsPanning] = useState(false);
  const [isHoldingSpace, setIsHoldingSpace] = useState(false);
  const startPanRef = useRef<CanvasPoint>({ x: 0, y: 0 });

  // Node Dragging
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const dragStartMouseRef = useRef<CanvasPoint>({ x: 0, y: 0 });
  const initialNodesStateRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const dragOriginDataRef = useRef<CanvasData | null>(null);
  const dragMovedRef = useRef(false);

  // Node Resizing
  const [resizingHandle, setResizingHandle] = useState<string | null>(null);
  const resizeStartMouseRef = useRef<CanvasPoint>({ x: 0, y: 0 });
  const resizeStartNodeRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const resizeOriginDataRef = useRef<CanvasData | null>(null);

  // Connection Dragging (Creating an edge)
  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    side: CanvasNodeSide;
  } | null>(null);
  const [connectingMouseWorld, setConnectingMouseWorld] = useState<CanvasPoint | null>(null);

  // Flecha temporal congelada sobre el lienzo vacío: mantiene la punta en el
  // punto de soltado y abre el menú de creación de Urano.
  const [pendingEdgeDrop, setPendingEdgeDrop] = useState<{
    sourceNodeId: string;
    sourceSide: CanvasNodeSide;
    world: CanvasPoint;
  } | null>(null);
  const pendingEdgeDropRef = useRef<{
    sourceNodeId: string;
    sourceSide: CanvasNodeSide;
    world: CanvasPoint;
  } | null>(null);
  const [edgeDropMenu, setEdgeDropMenu] = useState<{ x: number; y: number } | null>(null);
  const keepPendingOnMenuCloseRef = useRef(false);
  const vaultSelectionCommittedRef = useRef(false);

  // Selection box (dragging rectangle in empty canvas)
  const [selectionBox, setSelectionBox] = useState<{
    startX: number;
    startY: number;
    currentX: number;
    currentY: number;
  } | null>(null);

  // Vault file picker modal
  const [vaultModal, setVaultModal] = useState<{ open: boolean; mode: VaultFileModalMode }>({
    open: false,
    mode: 'note',
  });
  const pendingDropPosRef = useRef<CanvasPoint | null>(null);

  // Editing state
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingEdgeId, setEditingEdgeId] = useState<string | null>(null);

  // Context Menu
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    items: MenuItemData[];
  } | null>(null);

  // Undo / Redo history
  const historyRef = useRef<{ past: CanvasData[]; future: CanvasData[] }>({ past: [], future: [] });
  const [, forceHistoryRender] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedFilePathRef = useRef<string | null>(null);
  const hasLoadErrorRef = useRef<boolean>(false);
  const loadRequestIdRef = useRef<number>(0);
  const pendingSaveRef = useRef<{ filePath: string; serialized: string } | null>(null);

  /* ------------------------------------------------------------------ */
  /* Viewport (zoom + pan) con escritura coalescida por frame            */
  /* ------------------------------------------------------------------ */

  // Último viewport conocido. Los listeners nativos (wheel / gesture / touch)
  // leen de aquí para no quedarse con un closure obsoleto entre renders.
  const viewportRef = useRef({ zoom: 1, panX: 0, panY: 0 });
  const viewportFrameRef = useRef<number>(0);

  // Mantener el ref en sincronía con el estado React (drag-pan, zoom-to-fit, etc.)
  // salvo que haya un frame pendiente con un valor más reciente.
  useEffect(() => {
    if (viewportFrameRef.current) return;
    viewportRef.current = { zoom, panX: pan.x, panY: pan.y };
  }, [zoom, pan]);

  /** Aplica el viewport acumulado una sola vez por frame (varios `wheel` por frame → 1 render). */
  const commitViewport = useCallback(() => {
    if (viewportFrameRef.current) return;
    viewportFrameRef.current = requestAnimationFrame(() => {
      viewportFrameRef.current = 0;
      const v = viewportRef.current;
      setZoom(v.zoom);
      setPan({ x: v.panX, y: v.panY });
    });
  }, []);

  useEffect(() => () => {
    if (viewportFrameRef.current) cancelAnimationFrame(viewportFrameRef.current);
  }, []);

  /**
   * Zoom anclado al punto (clientX, clientY): la coordenada del mundo que hay
   * bajo el cursor / entre los dos dedos permanece fija en pantalla.
   */
  const zoomAtPoint = useCallback(
    (newZoom: number, clientX: number, clientY: number) => {
      if (!containerRef.current) return;
      const clampedZoom = Math.min(Math.max(newZoom, MIN_ZOOM), MAX_ZOOM);
      const rect = containerRef.current.getBoundingClientRect();
      const mouseX = clientX - rect.left;
      const mouseY = clientY - rect.top;
      const { zoom: curZoom, panX, panY } = viewportRef.current;

      // Coordenada del mundo bajo el cursor antes de cambiar el zoom
      const worldX = (mouseX - panX) / curZoom;
      const worldY = (mouseY - panY) / curZoom;

      // Nuevo pan para que (worldX, worldY) siga exactamente bajo (mouseX, mouseY)
      viewportRef.current = {
        zoom: clampedZoom,
        panX: mouseX - worldX * clampedZoom,
        panY: mouseY - worldY * clampedZoom,
      };
      commitViewport();
    },
    [commitViewport]
  );

  /** Botones + / − de los controles: zoom anclado al centro del viewport. */
  const zoomAtViewportCenter = useCallback(
    (factor: number) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      zoomAtPoint(
        viewportRef.current.zoom * factor,
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
    },
    [zoomAtPoint]
  );

  /** Desplaza la cámara en píxeles de pantalla (scroll de dos dedos / rueda). */
  const panBy = useCallback(
    (dx: number, dy: number) => {
      const v = viewportRef.current;
      viewportRef.current = { ...v, panX: v.panX - dx, panY: v.panY - dy };
      commitViewport();
    },
    [commitViewport]
  );

  /* ------------------------------------------------------------------ */
  /* Persistencia                                                         */
  /* ------------------------------------------------------------------ */

  const flushPendingCanvasSave = useCallback(async () => {
    if (saveTimeoutRef.current) {
      clearTimeout(saveTimeoutRef.current);
      saveTimeoutRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    const { filePath: targetPath, serialized } = pending;
    if (isSamePath(useVaultStore.getState().activeFile, targetPath)) {
      updateContent(serialized);
    }
    try {
      await invoke('write_file', { filePath: targetPath, content: serialized });
    } catch (e) {
      console.error('Error al guardar canvas pendiente en disco:', e);
    }
  }, [updateContent]);

  useEffect(() => {
    activeCanvasFlushHandler = flushPendingCanvasSave;
    return () => {
      if (activeCanvasFlushHandler === flushPendingCanvasSave) {
        activeCanvasFlushHandler = null;
      }
      void flushPendingCanvasSave();
    };
  }, [flushPendingCanvasSave]);

  // 1. Load and parse JSON Canvas 1.0 strictly from disk for `filePath` (never stale `fileContent`)
  useEffect(() => {
    if (!filePath) return;

    // Flush any unsaved debounced changes for the previous canvas before switching
    flushPendingCanvasSave();

    loadedFilePathRef.current = null;
    hasLoadErrorRef.current = false;
    const reqId = ++loadRequestIdRef.current;

    // Reset transient interaction state from any previous canvas
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(null);
    setEditingNodeId(null);
    setEditingEdgeId(null);
    setDraggingNodeId(null);
    setResizingHandle(null);
    setSelectionBox(null);
    setConnectingFrom(null);
    setConnectingMouseWorld(null);
    pendingEdgeDropRef.current = null;
    setPendingEdgeDrop(null);
    setEdgeDropMenu(null);
    setContextMenu(null);

    const loadData = async () => {
      let rawFromDisk = '';
      try {
        rawFromDisk = await invoke<string>('read_file', { filePath });
      } catch {
        // Brand-new or not-yet-written canvas starts empty
        rawFromDisk = '';
      }

      if (reqId !== loadRequestIdRef.current) return;

      const { data, isInvalidNonEmptyJson } = parseCanvasContent(rawFromDisk);
      if (isInvalidNonEmptyJson) {
        console.warn('[Canvas] Archivo .canvas inválido; se bloquea sobrescritura automática:', filePath);
        hasLoadErrorRef.current = true;
        loadedFilePathRef.current = filePath;
        canvasDataRef.current = data;
        setCanvasData(data);
        historyRef.current = { past: [], future: [] };
        forceHistoryRender((v) => v + 1);
        return;
      }

      loadedFilePathRef.current = filePath;
      canvasDataRef.current = data;
      setCanvasData(data);
      historyRef.current = { past: [], future: [] };
      forceHistoryRender((v) => v + 1);

      if (isSamePath(useVaultStore.getState().activeFile, filePath)) {
        useVaultStore.setState({
          fileContent: rawFromDisk || '{"nodes":[],"edges":[]}',
          isDirty: false,
        });
      }
    };

    void loadData();
  }, [filePath, flushPendingCanvasSave]);

  // 2. Persist with Debounce (300ms), bound strictly to the loaded canvas path
  const persistCanvas = useCallback(
    (newData: CanvasData) => {
      const targetPath = loadedFilePathRef.current;
      if (!targetPath || hasLoadErrorRef.current || !isSamePath(targetPath, filePath)) {
        return;
      }
      canvasDataRef.current = newData;
      setCanvasData(newData);

      const serialized = JSON.stringify(newData, null, 2);
      pendingSaveRef.current = { filePath: targetPath, serialized };
      if (isSamePath(useVaultStore.getState().activeFile, targetPath)) {
        updateContent(serialized);
      }

      if (saveTimeoutRef.current) {
        clearTimeout(saveTimeoutRef.current);
      }
      saveTimeoutRef.current = setTimeout(() => {
        saveTimeoutRef.current = null;
        const pending = pendingSaveRef.current;
        if (!pending || !isSamePath(pending.filePath, targetPath)) return;
        pendingSaveRef.current = null;
        invoke('write_file', { filePath: targetPath, content: pending.serialized }).catch((e) => {
          console.error('Error al guardar canvas en disco:', e);
        });
      }, 300);
    },
    [filePath, updateContent]
  );

  /* ------------------------------------------------------------------ */
  /* Historial (Deshacer / Rehacer)                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Espejo del estado actual del lienzo.
   * Permite que las operaciones asíncronas (pegar, cargar imágenes...) apliquen
   * sus cambios sobre el estado más reciente y no sobre una copia obsoleta.
   */
  const canvasDataRef = useRef<CanvasData>(canvasData);
  canvasDataRef.current = canvasData;

  const pushHistory = useCallback((snapshot: CanvasData) => {
    historyRef.current.past.push(snapshot);
    if (historyRef.current.past.length > 100) historyRef.current.past.shift();
    historyRef.current.future = [];
    forceHistoryRender((v) => v + 1);
  }, []);

  /**
   * Aplica un cambio al lienzo registrándolo en el historial.
   * Admite tanto un estado concreto como una función sobre el estado actual.
   */
  const applyChange = useCallback(
    (next: CanvasData | ((prev: CanvasData) => CanvasData)) => {
      const prev = canvasDataRef.current;
      const resolved = typeof next === 'function' ? next(prev) : next;
      pushHistory(prev);
      canvasDataRef.current = resolved;
      persistCanvas(resolved);
    },
    [persistCanvas, pushHistory]
  );

  /* ------------------------------------------------------------------ */
  /* Flecha pendiente sobre lienzo vacío (menú de creación)               */
  /* ------------------------------------------------------------------ */

  const updatePendingEdgeDrop = useCallback(
    (drop: { sourceNodeId: string; sourceSide: CanvasNodeSide; world: CanvasPoint } | null) => {
      pendingEdgeDropRef.current = drop;
      setPendingEdgeDrop(drop);
    },
    []
  );

  const cancelPendingEdgeDrop = useCallback(() => {
    pendingEdgeDropRef.current = null;
    setPendingEdgeDrop(null);
    setEdgeDropMenu(null);
    keepPendingOnMenuCloseRef.current = false;
  }, []);

  const handleUndo = useCallback(() => {
    if (readonlyRef.current) return;
    const { past, future } = historyRef.current;
    if (past.length === 0) return;
    const previous = past[past.length - 1];
    historyRef.current.past = past.slice(0, -1);
    historyRef.current.future = [canvasDataRef.current, ...future].slice(0, 100);
    canvasDataRef.current = previous;
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(null);
    persistCanvas(previous);
    forceHistoryRender((v) => v + 1);
  }, [persistCanvas]);

  const handleRedo = useCallback(() => {
    if (readonlyRef.current) return;
    const { past, future } = historyRef.current;
    if (future.length === 0) return;
    const next = future[0];
    historyRef.current.future = future.slice(1);
    historyRef.current.past = [...past, canvasDataRef.current].slice(-100);
    canvasDataRef.current = next;
    setSelectedNodeIds(new Set());
    setSelectedEdgeId(null);
    persistCanvas(next);
    forceHistoryRender((v) => v + 1);
  }, [persistCanvas]);

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;

  /* ------------------------------------------------------------------ */
  /* Coordenadas                                                          */
  /* ------------------------------------------------------------------ */

  const screenToWorld = useCallback(
    (clientX: number, clientY: number): CanvasPoint => {
      if (!containerRef.current) return { x: 0, y: 0 };
      const rect = containerRef.current.getBoundingClientRect();
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan, zoom]
  );

  // Center of the currently visible screen in world coordinates
  const getVisibleCenter = useCallback((): CanvasPoint => {
    if (!containerRef.current) return { x: 200, y: 200 };
    const rect = containerRef.current.getBoundingClientRect();
    return {
      x: (rect.width / 2 - pan.x) / zoom,
      y: (rect.height / 2 - pan.y) / zoom,
    };
  }, [pan, zoom]);

  // Zoom to fit all nodes
  const handleZoomToFit = useCallback(() => {
    if (canvasData.nodes.length === 0 || !containerRef.current) return;
    const bbox = getBoundingBox(canvasData.nodes);
    if (!bbox) return;

    const rect = containerRef.current.getBoundingClientRect();
    const margin = 80;
    const contentW = bbox.maxX - bbox.minX + margin * 2;
    const contentH = bbox.maxY - bbox.minY + margin * 2;

    const newZoom = Math.max(0.15, Math.min(2.5, Math.min(rect.width / contentW, rect.height / contentH)));
    const centerX = (bbox.minX + bbox.maxX) / 2;
    const centerY = (bbox.minY + bbox.maxY) / 2;

    setZoom(newZoom);
    setPan({
      x: rect.width / 2 - centerX * newZoom,
      y: rect.height / 2 - centerY * newZoom,
    });
  }, [canvasData.nodes]);

  // Zoom a la selección: centra la cámara y ajusta el zoom para encuadrar
  // el nodo indicado. Equivale a `zoomToBbox` de Urano, que nunca amplía
  // más allá del 100 %: factor = min(W / (1.1 * ancho), H / (1.1 * alto)).
  const handleZoomToNode = useCallback((nodeId: string) => {
    const node = canvasDataRef.current.nodes.find((n) => n.id === nodeId);
    if (!node || !containerRef.current) return;

    const rect = containerRef.current.getBoundingClientRect();
    const w = Math.max(node.width, 1);
    const h = Math.max(node.height, 1);

    const factor = Math.min(rect.width / (1.1 * w), rect.height / (1.1 * h));
    const newZoom = Math.max(MIN_ZOOM, Math.min(1, factor));

    const centerX = node.x + node.width / 2;
    const centerY = node.y + node.height / 2;

    setZoom(newZoom);
    setPan({
      x: rect.width / 2 - centerX * newZoom,
      y: rect.height / 2 - centerY * newZoom,
    });
  }, []);

  // Elimina un nodo concreto (botón "Eliminar" de la barra flotante del nodo).
  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setSelectedNodeIds(new Set());
      setSelectedEdgeId(null);
      setEditingNodeId(null);
      applyChange((prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.fromNode !== nodeId && e.toNode !== nodeId),
      }));
    },
    [applyChange]
  );

  // Aplica uno de los 6 colores del Canvas a un nodo (botón "Color").
  const handleSetNodeColor = useCallback(
    (nodeId: string, colorKey?: string) => {
      if (readonlyRef.current) return;
      applyChange((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const { color: _oldColor, ...rest } = n;
          return colorKey ? { ...rest, color: colorKey } : rest;
        }),
      }));
    },
    [applyChange]
  );

  const handleBeginColorPreview = useCallback(() => {
    if (readonlyRef.current) return;
    pushHistory(canvasDataRef.current);
  }, [pushHistory]);

  const handlePreviewNodeColor = useCallback(
    (nodeId: string, colorKey?: string) => {
      if (readonlyRef.current) return;
      const prev = canvasDataRef.current;
      persistCanvas({
        ...prev,
        nodes: prev.nodes.map((n) => {
          if (n.id !== nodeId) return n;
          const { color: _oldColor, ...rest } = n;
          return colorKey ? { ...rest, color: colorKey } : rest;
        }),
      });
    },
    [persistCanvas]
  );

  // Reset zoom to 100%
  const handleResetZoom = useCallback(() => {
    setZoom(1);
    if (containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      if (canvasData.nodes.length > 0) {
        const bbox = getBoundingBox(canvasData.nodes);
        if (bbox) {
          const centerX = (bbox.minX + bbox.maxX) / 2;
          const centerY = (bbox.minY + bbox.maxY) / 2;
          setPan({
            x: rect.width / 2 - centerX,
            y: rect.height / 2 - centerY,
          });
          return;
        }
      }
      setPan({ x: 0, y: 0 });
    }
  }, [canvasData.nodes]);

  /* ------------------------------------------------------------------ */
  /* Atajos de teclado                                                    */
  /* ------------------------------------------------------------------ */

  // Delete specified (or currently selected) nodes and/or edge
  const deleteSelection = useCallback(
    (
      targetNodeIds: ReadonlySet<string> = selectedNodeIds,
      targetEdgeId: string | null = selectedEdgeId
    ) => {
      if (readonlyRef.current) return;
      if (targetNodeIds.size === 0 && !targetEdgeId) return;
      setSelectedNodeIds((prev) => {
        const remaining = new Set([...prev].filter((id) => !targetNodeIds.has(id)));
        return remaining;
      });
      setSelectedEdgeId((prev) => (prev === targetEdgeId ? null : prev));
      setEditingNodeId((prev) => (prev && targetNodeIds.has(prev) ? null : prev));
      setEditingEdgeId((prev) => (prev && prev === targetEdgeId ? null : prev));
      applyChange((prev) => ({
        nodes: prev.nodes.filter((n) => !targetNodeIds.has(n.id)),
        edges: prev.edges.filter(
          (e) =>
            !targetNodeIds.has(e.fromNode) &&
            !targetNodeIds.has(e.toNode) &&
            e.id !== targetEdgeId
        ),
      }));
    },
    [selectedNodeIds, selectedEdgeId, applyChange]
  );

  const deleteSelected = useCallback(() => {
    deleteSelection(selectedNodeIds, selectedEdgeId);
  }, [deleteSelection, selectedNodeIds, selectedEdgeId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const inEditable =
        active?.tagName === 'INPUT' ||
        active?.tagName === 'TEXTAREA' ||
        active?.getAttribute('contenteditable') === 'true';

      // Space for panning
      if (e.code === 'Space' && !isHoldingSpace) {
        if (inEditable) return;
        setIsHoldingSpace(true);
      }

      // Deshacer / Rehacer / Duplicar (bloqueados en solo lectura)
      if ((e.ctrlKey || e.metaKey) && !inEditable && !readonly) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
          return;
        }
        if (key === 'y' || (key === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
          return;
        }
        if (key === 'd' && !e.shiftKey) {
          if (selectedNodeIds.size > 0) {
            e.preventDefault();
            handleDuplicateSelection(selectedNodeIds);
          }
          return;
        }
      }

      // Delete / Backspace (bloqueado en solo lectura)
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (inEditable || readonly) return;
        if (selectedNodeIds.size > 0 || selectedEdgeId) {
          e.preventDefault();
          deleteSelected();
        }
      }

      // Ctrl + A (Select all)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        if (active?.tagName === 'INPUT' || active?.tagName === 'TEXTAREA') return;
        e.preventDefault();
        setSelectedNodeIds(new Set(canvasData.nodes.map((n) => n.id)));
      }

      // Shift + 1 (Zoom to fit)
      if (e.shiftKey && e.key === '!') {
        e.preventDefault();
        handleZoomToFit();
      }

      // Escape (Deselect / Close context menu)
      if (e.key === 'Escape') {
        setSelectedNodeIds(new Set());
        setSelectedEdgeId(null);
        setConnectingFrom(null);
        setConnectingMouseWorld(null);
        cancelPendingEdgeDrop();
        setContextMenu(null);
        setVaultModal({ open: false, mode: 'note' });
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsHoldingSpace(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
    };
  }, [
    readonly,
    isHoldingSpace,
    selectedNodeIds,
    selectedEdgeId,
    canvasData.nodes,
    handleUndo,
    handleRedo,
    handleZoomToFit,
    deleteSelected,
    cancelPendingEdgeDrop,
  ]);

  /* ------------------------------------------------------------------ */
  /* Zoom / rueda                                                        */
  /* ------------------------------------------------------------------ */

  // Listener NATIVO y no pasivo. El `onWheel` de React se registra pasivo en
  // el root, así que `preventDefault()` no evita que WebKitGTK/Tauri escale la
  // ventana entera con Ctrl + rueda / pellizco. Urano hace lo mismo:
  // `wrapperEl.addEventListener("wheel", this.onWheel.bind(this))`.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.defaultPrevented) return;
      e.preventDefault();

      // Normalización de deltaMode (Urano: DOM_DELTA_LINE ×40, DOM_DELTA_PAGE ×800)
      let dx = e.deltaX;
      let dy = e.deltaY;
      if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) {
        dx *= 40;
        dy *= 40;
      } else if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) {
        dx *= 800;
        dy *= 800;
      }

      // Pellizco de trackpad o Ctrl + rueda siempre hace zoom
      const isPinch = e.ctrlKey || e.metaKey;

      if (isPinch) {
        const zoomFactor = Math.exp(-dy * WHEEL_ZOOM_SENSITIVITY_PINCH);
        zoomAtPoint(viewportRef.current.zoom * zoomFactor, e.clientX, e.clientY);
        return;
      }

      if (canvasWheelBehavior === 'zoom') {
        if (dx === 0 || Math.abs(dy) >= Math.abs(dx)) {
          const zoomFactor = Math.exp(-dy * WHEEL_ZOOM_SENSITIVITY_MOUSE);
          zoomAtPoint(viewportRef.current.zoom * zoomFactor, e.clientX, e.clientY);
          return;
        }
        panBy(dx, 0);
        return;
      }

      // canvasWheelBehavior === 'pan': desplazar la cámara (Shift + rueda → horizontal)
      if (e.shiftKey && dx === 0) {
        panBy(dy, 0);
      } else {
        panBy(dx, dy);
      }
    };

    // Caso B — WebKit en macOS (Safari / WKWebView) emite GestureEvent no
    // estándar para el pellizco: `scale > 1` al abrir los dedos, `< 1` al
    // cerrarlos. El zoom se calcula siempre respecto al zoom capturado en
    // `gesturestart`. (WebKitGTK NO emite estos eventos: en Linux el pellizco
    // llega por el puente Tauri de más abajo, `CANVAS_PINCH_EVENT`.)
    interface WebKitGestureEvent extends UIEvent {
      scale: number;
      rotation: number;
      clientX: number;
      clientY: number;
    }
    let gestureStartZoom = viewportRef.current.zoom;

    const onGestureStart = (e: Event) => {
      e.preventDefault();
      gestureStartZoom = viewportRef.current.zoom;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as WebKitGestureEvent;
      if (!Number.isFinite(g.scale) || g.scale <= 0) return;
      zoomAtPoint(gestureStartZoom * g.scale, g.clientX, g.clientY);
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
    };

    // Caso C — Pantalla táctil / touchpad con eventos Touch: dos dedos.
    // Distancia euclidiana inicial → ratio de zoom; punto medio → ancla del zoom
    // y, si el par de dedos se desplaza, la cámara se desplaza con él.
    let pinch: { startDist: number; startZoom: number; lastMidX: number; lastMidY: number } | null =
      null;

    const touchMetrics = (t1: Touch, t2: Touch) => ({
      dist: Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY),
      midX: (t1.clientX + t2.clientX) / 2,
      midY: (t1.clientY + t2.clientY) / 2,
    });

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 2) {
        pinch = null;
        return;
      }
      e.preventDefault();
      const { dist, midX, midY } = touchMetrics(e.touches[0], e.touches[1]);
      pinch = {
        startDist: Math.max(dist, 1),
        startZoom: viewportRef.current.zoom,
        lastMidX: midX,
        lastMidY: midY,
      };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const { dist, midX, midY } = touchMetrics(e.touches[0], e.touches[1]);
      // Desplazamiento del punto medio = pan de dos dedos
      panBy(pinch.lastMidX - midX, pinch.lastMidY - midY);
      pinch.lastMidX = midX;
      pinch.lastMidY = midY;
      // Separación de los dedos = zoom anclado al punto medio
      zoomAtPoint(pinch.startZoom * (dist / pinch.startDist), midX, midY);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('gesturestart', onGestureStart, { passive: false });
    el.addEventListener('gesturechange', onGestureChange, { passive: false });
    el.addEventListener('gestureend', onGestureEnd, { passive: false });
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
    };
  }, [zoomAtPoint, panBy, canvasWheelBehavior]);

  /* ------------------------------------------------------------------ */
  /* Pellizco de touchpad en Linux / WebKitGTK (puente desde Rust)        */
  /* ------------------------------------------------------------------ */

  // Caso D — En WebKitGTK el pellizco del touchpad nunca llega al DOM: el
  // propio webview lo consume con un GtkGestureZoom y escala la PÁGINA ENTERA
  // (toda la interfaz de Urano). Por eso ni el `wheel` no pasivo ni los
  // GestureEvent de arriba podían confinarlo. Rust intercepta GDK_TOUCHPAD_PINCH
  // solo mientras le digamos que el puntero está sobre este lienzo y nos lo
  // reenvía como evento Tauri; aquí lo aplicamos a la cámara con el mismo
  // `zoomAtPoint` / `panBy` que el resto de entradas. Las demás vistas (.md,
  // imágenes…) conservan el comportamiento nativo intacto.
  const pinchCaptureRef = useRef(false);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const setCapture = (enabled: boolean) => {
      if (pinchCaptureRef.current === enabled) return;
      pinchCaptureRef.current = enabled;
      // Fuera de Tauri (vite en navegador) el comando no existe: ignorar.
      invoke('set_canvas_pinch_capture', { enabled }).catch(() => {});
    };
    const onEnter = () => setCapture(true);
    const onLeave = () => setCapture(false);

    el.addEventListener('mouseenter', onEnter);
    // Cubre abrir/cambiar a la pestaña del Canvas con el puntero ya encima
    // (no se dispara `mouseenter` hasta que el puntero se mueve).
    el.addEventListener('mousemove', onEnter);
    el.addEventListener('mouseleave', onLeave);
    if (el.matches(':hover')) setCapture(true);

    let gestureStartZoom = viewportRef.current.zoom;
    let disposed = false;
    let unlisten: (() => void) | null = null;

    listen<TouchpadPinchPayload>(CANVAS_PINCH_EVENT, ({ payload }) => {
      // Con varios lienzos montados (paneles divididos) solo responde el que
      // tiene el puntero encima.
      if (!pinchCaptureRef.current) return;

      if (payload.phase === 'begin') {
        gestureStartZoom = viewportRef.current.zoom;
        return;
      }
      if (payload.phase !== 'update') return;

      // Desplazamiento del punto medio entre los dedos = pan de dos dedos.
      if (payload.dx || payload.dy) panBy(-payload.dx, -payload.dy);
      // Separación de los dedos = zoom anclado al foco del gesto. `x`/`y` son
      // coordenadas del webview, que sin decoraciones coinciden con clientX/Y.
      if (Number.isFinite(payload.scale) && payload.scale > 0) {
        zoomAtPoint(gestureStartZoom * payload.scale, payload.x, payload.y);
      }
    })
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      disposed = true;
      unlisten?.();
      el.removeEventListener('mouseenter', onEnter);
      el.removeEventListener('mousemove', onEnter);
      el.removeEventListener('mouseleave', onLeave);
      setCapture(false);
    };
  }, [zoomAtPoint, panBy]);

  /* ------------------------------------------------------------------ */
  /* Creación de nodos                                                   */
  /* ------------------------------------------------------------------ */

  /** Inserta un nodo de texto (vacío y en modo edición), conectando opcionalmente la flecha pendiente en un solo paso. */
  const createTextNode = useCallback(
    (
      pos: CanvasPoint,
      text = '',
      autoEdit = true,
      pendingEdge?: { sourceNodeId: string; sourceSide: CanvasNodeSide } | null
    ) => {
      const id = generateCanvasId();
      const newNode: CanvasNode = {
        id,
        type: 'text',
        text,
        x: pos.x - DEFAULT_TEXT_NODE_SIZE.width / 2,
        y: pos.y - DEFAULT_TEXT_NODE_SIZE.height / 2,
        width: DEFAULT_TEXT_NODE_SIZE.width,
        height: DEFAULT_TEXT_NODE_SIZE.height,
      };
      applyChange((prev) => appendNodeWithPendingEdge(prev, newNode, pendingEdge ?? null).data);
      setSelectedNodeIds(new Set([id]));
      setSelectedEdgeId(null);
      if (autoEdit) setEditingNodeId(id);
      return id;
    },
    [applyChange]
  );

  /** Inserta un nodo de archivo (nota o imagen) respetando el tamaño natural y cualquier flecha pendiente. */
  const createFileNode = useCallback(
    async (
      targetFilePath: string,
      pos: CanvasPoint,
      pendingEdge?: { sourceNodeId: string; sourceSide: CanvasNodeSide } | null
    ) => {
      const id = generateCanvasId();
      let width = DEFAULT_FILE_NODE_SIZE.width;
      let height = DEFAULT_FILE_NODE_SIZE.height;

      const { fileTree: currentTree, files: currentFiles, activeVault: currentVault } =
        useVaultStore.getState();
      const resolvedOsPath = resolveCanvasVaultFile(
        targetFilePath,
        currentTree,
        currentFiles,
        currentVault
      );

      if (isImagePath(resolvedOsPath || targetFilePath)) {
        const url = await resolveImageBlobUrl(resolvedOsPath || targetFilePath);
        const natural = await getImageNaturalSize(url);
        if (natural && natural.width > 0 && natural.height > 0) {
          // Respeta la proporción original de la imagen al insertarla
          const scale = Math.min(
            DEFAULT_IMAGE_NODE_SIZE.width / natural.width,
            DEFAULT_IMAGE_NODE_SIZE.height / natural.height,
            1
          );
          width = Math.max(60, Math.round(natural.width * scale));
          height = Math.max(60, Math.round(natural.height * scale));
        }
      }

      const portableFileRef = toCanvasVaultPath(resolvedOsPath || targetFilePath, currentVault);

      const newNode: CanvasNode = {
        id,
        type: 'file',
        file: portableFileRef,
        x: pos.x - width / 2,
        y: pos.y - height / 2,
        width,
        height,
      };
      applyChange((prev) => appendNodeWithPendingEdge(prev, newNode, pendingEdge ?? null).data);
      setSelectedNodeIds(new Set([id]));
      setSelectedEdgeId(null);
      return id;
    },
    [applyChange]
  );

  const handleAddTextCard = useCallback(
    (customPos?: CanvasPoint) => {
      createTextNode(customPos || getVisibleCenter());
    },
    [createTextNode, getVisibleCenter]
  );

  const handleAddNoteCard = useCallback(
    (customPos?: CanvasPoint) => {
      pendingDropPosRef.current = customPos || getVisibleCenter();
      setVaultModal({ open: true, mode: 'note' });
    },
    [getVisibleCenter]
  );

  const handleAddMediaCard = useCallback(
    (customPos?: CanvasPoint) => {
      pendingDropPosRef.current = customPos || getVisibleCenter();
      setVaultModal({ open: true, mode: 'image' });
    },
    [getVisibleCenter]
  );

  const handleSelectVaultFile = useCallback(
    async (vaultFilePath: string) => {
      // Capturar síncronamente la flecha pendiente ANTES del `await` porque
      // VaultFileModal invoca `onClose()` inmediatamente después de `onSelectFile()`.
      vaultSelectionCommittedRef.current = true;
      const capturedPending = pendingEdgeDropRef.current;
      const pos = pendingDropPosRef.current || capturedPending?.world || getVisibleCenter();
      pendingDropPosRef.current = null;
      if (capturedPending) {
        cancelPendingEdgeDrop();
      }
      await createFileNode(vaultFilePath, pos, capturedPending);
    },
    [createFileNode, getVisibleCenter, cancelPendingEdgeDrop]
  );

  /* ------------------------------------------------------------------ */
  /* Acciones del menú al soltar una flecha en el lienzo vacío            */
  /* ------------------------------------------------------------------ */

  const handleEdgeDropAddCard = useCallback(() => {
    const pending = pendingEdgeDropRef.current;
    if (!pending) return;
    cancelPendingEdgeDrop();
    createTextNode(pending.world, '', true, pending);
  }, [createTextNode, cancelPendingEdgeDrop]);

  const handleEdgeDropAddNote = useCallback(() => {
    const pending = pendingEdgeDropRef.current;
    if (!pending) return;
    keepPendingOnMenuCloseRef.current = true;
    vaultSelectionCommittedRef.current = false;
    pendingDropPosRef.current = pending.world;
    setVaultModal({ open: true, mode: 'note' });
  }, []);

  const handleEdgeDropAddMedia = useCallback(() => {
    const pending = pendingEdgeDropRef.current;
    if (!pending) return;
    keepPendingOnMenuCloseRef.current = true;
    vaultSelectionCommittedRef.current = false;
    pendingDropPosRef.current = pending.world;
    setVaultModal({ open: true, mode: 'image' });
  }, []);

  const handleEdgeDropMenuClose = useCallback(() => {
    setEdgeDropMenu(null);
    if (keepPendingOnMenuCloseRef.current) {
      // Se abrió el selector del Vault: la flecha debe seguir visible.
      keepPendingOnMenuCloseRef.current = false;
      return;
    }
    cancelPendingEdgeDrop();
  }, [cancelPendingEdgeDrop]);

  const handleAddLinkCard = useCallback(
    (customPos?: CanvasPoint) => {
      const url = prompt(t('canvas.prompts.linkUrl'));
      if (!url) return;
      const pos = customPos || getVisibleCenter();
      const id = generateCanvasId();
      const newNode: CanvasNode = {
        id,
        type: 'link',
        url,
        x: pos.x - 175,
        y: pos.y - 125,
        width: 350,
        height: 250,
      };
      applyChange((prev) => ({ ...prev, nodes: [...prev.nodes, newNode] }));
      setSelectedNodeIds(new Set([id]));
    },
    [applyChange, getVisibleCenter, t]
  );

  const handleAddGroup = useCallback(
    (
      customPos?: CanvasPoint,
      pendingEdge?: { sourceNodeId: string; sourceSide: CanvasNodeSide } | null
    ) => {
      const pos = customPos || getVisibleCenter();
      const id = generateCanvasId();
      const newGroup: CanvasGroupNode = {
        id,
        type: 'group',
        label: t('canvas.node.newGroup'),
        x: pos.x - 250,
        y: pos.y - 200,
        width: 500,
        height: 400,
      };
      applyChange((prev) => appendNodeWithPendingEdge(prev, newGroup, pendingEdge ?? null).data);
      setSelectedNodeIds(new Set([id]));
      return id;
    },
    [applyChange, getVisibleCenter, t]
  );

  const handleEdgeDropAddGroup = useCallback(() => {
    const pending = pendingEdgeDropRef.current;
    if (!pending) return;
    cancelPendingEdgeDrop();
    handleAddGroup(pending.world, pending);
  }, [handleAddGroup, cancelPendingEdgeDrop]);

  // Convert selected text card to real Markdown note in vault
  const handleConvertTextCardToFile = async (node: CanvasNode) => {
    if (node.type !== 'text' || !activeVault) return;
    const noteName = prompt(t('canvas.prompts.noteName'), t('canvas.prompts.noteNameDefault'));
    if (!noteName) return;

    try {
      const validation = validateVaultRelativePath(noteName, {
        baseDir: activeVault,
        defaultExtension: '.md',
        existingItems: useVaultStore.getState().fileTree,
      });
      if (!validation.valid) {
        showNotice(validation.error || t('canvas.notices.noteCreateError'), 4000, 'error');
        return;
      }
      if (validation.warning) {
        showNotice(validation.warning, 4000, 'warning');
      }

      const separator = activeVault.includes('\\') ? '\\' : '/';
      const fullPath = separator === '\\'
        ? validation.fullPath.replace(/\//g, '\\')
        : validation.fullPath;
      const cleanName = validation.fileName;
      const portableRef = toCanvasVaultPath(fullPath, activeVault);

      if (normalizePath(validation.parentDir).toLowerCase() !== normalizePath(activeVault).toLowerCase()) {
        await invoke('create_folder', { folderPath: validation.parentDir }).catch(() => {});
      }
      await invoke('create_file', { filePath: fullPath });
      await invoke('write_file', { filePath: fullPath, content: node.text });
      await refreshTree();

      // Transform node to file type using portable JSON Canvas 1.0 relative path
      applyChange((prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) =>
          n.id === node.id
            ? {
                id: n.id,
                type: 'file',
                file: portableRef,
                x: n.x,
                y: n.y,
                width: Math.max(350, n.width),
                height: Math.max(300, n.height),
                color: n.color,
              }
            : n
        ),
      }));
      showNotice(t('canvas.notices.noteCreated', { name: cleanName }), 2500, 'success');
    } catch (err) {
      console.error('Error al convertir tarjeta a nota:', err);
      showNotice(t('canvas.notices.noteCreateError'), 3000, 'error');
    }
  };

  // Group selected nodes
  const handleGroupSelection = (targetNodeIds: ReadonlySet<string> = selectedNodeIds) => {
    if (targetNodeIds.size === 0) return;
    const selectedNodes = canvasDataRef.current.nodes.filter((n) => targetNodeIds.has(n.id));
    const bbox = getBoundingBox(selectedNodes);
    if (!bbox) return;

    const pad = 35;
    const id = generateCanvasId();
    const newGroup: CanvasGroupNode = {
      id,
      type: 'group',
      label: t('canvas.node.group'),
      x: bbox.minX - pad,
      y: bbox.minY - pad,
      width: bbox.maxX - bbox.minX + pad * 2,
      height: bbox.maxY - bbox.minY + pad * 2,
    };

    applyChange((prev) => ({ ...prev, nodes: [newGroup, ...prev.nodes] }));
    setSelectedNodeIds(new Set([id]));
  };

  // Duplicate selection
  const handleDuplicateSelection = (targetNodeIds: ReadonlySet<string> = selectedNodeIds) => {
    if (targetNodeIds.size === 0) return;
    const offset = 40;
    const duplicatedNodes: CanvasNode[] = [];
    const duplicatedEdges: CanvasEdge[] = [];

    applyChange((prev) => {
      const idMap = new Map<string, string>();

      for (const node of prev.nodes) {
        if (targetNodeIds.has(node.id)) {
          const newId = generateCanvasId();
          idMap.set(node.id, newId);
          duplicatedNodes.push({
            ...node,
            id: newId,
            x: node.x + offset,
            y: node.y + offset,
          });
        }
      }

      // Duplicate connecting edges between duplicated nodes
      for (const edge of prev.edges) {
        if (idMap.has(edge.fromNode) && idMap.has(edge.toNode)) {
          duplicatedEdges.push({
            ...edge,
            id: generateCanvasId(),
            fromNode: idMap.get(edge.fromNode)!,
            toNode: idMap.get(edge.toNode)!,
          });
        }
      }

      return {
        nodes: [...prev.nodes, ...duplicatedNodes],
        edges: [...prev.edges, ...duplicatedEdges],
      };
    });
    setSelectedNodeIds(new Set(duplicatedNodes.map((n) => n.id)));
  };

  /* ------------------------------------------------------------------ */
  /* Interacción con el lienzo                                            */
  /* ------------------------------------------------------------------ */

  // Double click on canvas background creates text card
  const handleDoubleClick = (e: React.MouseEvent) => {
    if (readonly) return;
    const target = e.target as HTMLElement;
    if (target !== containerRef.current && !target.classList.contains('canvas-background') && target.tagName !== 'svg') {
      return;
    }

    const pos = screenToWorld(e.clientX, e.clientY);
    createTextNode(pos);
  };

  // Pointer Down on Canvas
  const handlePointerDown = (e: React.MouseEvent) => {
    setContextMenu(null);
    containerRef.current?.focus({ preventScroll: true });
    const isTargetCanvasBg =
      e.target === containerRef.current ||
      (e.target as HTMLElement).classList.contains('canvas-background') ||
      (e.target as HTMLElement).tagName === 'svg';

    // 1. Middle click or Space+LeftClick or holding Space -> Canvas Pan
    if (e.button === 1 || (e.button === 0 && isHoldingSpace)) {
      setIsPanning(true);
      startPanRef.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
      return;
    }

    // 2. Left click on background -> Ctrl+Drag menu, selection rectangle, or clear selection
    if (e.button === 0 && isTargetCanvasBg) {
      if ((e.ctrlKey || e.metaKey) && canvasCtrlDragBehavior === 'menu' && !readonly) {
        ctrlDragMenuRef.current = { startX: e.clientX, startY: e.clientY };
        return;
      }

      if (!e.shiftKey && !(e.ctrlKey || e.metaKey)) {
        setSelectedNodeIds(new Set());
        setSelectedEdgeId(null);
      }
      const rect = containerRef.current!.getBoundingClientRect();
      setSelectionBox({
        startX: e.clientX - rect.left,
        startY: e.clientY - rect.top,
        currentX: e.clientX - rect.left,
        currentY: e.clientY - rect.top,
      });
    }
  };

  // Pointer Move on Canvas
  const handlePointerMove = (e: React.MouseEvent) => {
    // 1. Panning canvas
    if (isPanning) {
      setPan({
        x: e.clientX - startPanRef.current.x,
        y: e.clientY - startPanRef.current.y,
      });
      return;
    }

    // 2. Multi-selection rectangle
    if (selectionBox && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect();
      const curX = e.clientX - rect.left;
      const curY = e.clientY - rect.top;
      setSelectionBox((prev) => (prev ? { ...prev, currentX: curX, currentY: curY } : null));

      // Compute intersecting nodes in world coordinates
      const boxMinX = (Math.min(selectionBox.startX, curX) - pan.x) / zoom;
      const boxMaxX = (Math.max(selectionBox.startX, curX) - pan.x) / zoom;
      const boxMinY = (Math.min(selectionBox.startY, curY) - pan.y) / zoom;
      const boxMaxY = (Math.max(selectionBox.startY, curY) - pan.y) / zoom;

      const intersecting = new Set<string>();
      for (const node of canvasData.nodes) {
        if (
          doBBoxesIntersect(
            { minX: boxMinX, minY: boxMinY, maxX: boxMaxX, maxY: boxMaxY },
            getNodeBBox(node)
          )
        ) {
          intersecting.add(node.id);
        }
      }
      setSelectedNodeIds(intersecting);
      return;
    }

    // 3. Node dragging (moves selected nodes + contained children if group)
    if (draggingNodeId) {
      const currentWorld = screenToWorld(e.clientX, e.clientY);
      const deltaX = currentWorld.x - dragStartMouseRef.current.x;
      const deltaY = currentWorld.y - dragStartMouseRef.current.y;
      if (deltaX !== 0 || deltaY !== 0) {
        dragMovedRef.current = true;
      }

      const primaryInit = initialNodesStateRef.current.get(draggingNodeId);
      const currentNodes = canvasDataRef.current.nodes;
      const primaryNode = currentNodes.find((n) => n.id === draggingNodeId);

      let adjDx = deltaX;
      let adjDy = deltaY;
      let nextGuides: SnapGuideLines | null = null;

      if (primaryInit && primaryNode) {
        const rawX = primaryInit.x + deltaX;
        const rawY = primaryInit.y + deltaY;
        let finalX = snapToGrid ? snap(rawX) : Math.round(rawX);
        let finalY = snapToGrid ? snap(rawY) : Math.round(rawY);

        if (canvasSnapToObjects) {
          const others = currentNodes.filter((n) => !initialNodesStateRef.current.has(n.id));
          const objSnap = findObjectSnapOffset(
            { x: finalX, y: finalY, width: primaryNode.width, height: primaryNode.height },
            others,
          );
          finalX = Math.round(finalX + objSnap.dx);
          finalY = Math.round(finalY + objSnap.dy);
          if (objSnap.guideX !== null || objSnap.guideY !== null) {
            nextGuides = { x: objSnap.guideX, y: objSnap.guideY };
          }
        }

        adjDx = finalX - primaryInit.x;
        adjDy = finalY - primaryInit.y;
      }

      setSnapGuides(nextGuides);

      setCanvasData((prev) => {
        const next: CanvasData = {
          ...prev,
          nodes: prev.nodes.map((n) => {
            const init = initialNodesStateRef.current.get(n.id);
            if (init) {
              return {
                ...n,
                x: Math.round(init.x + adjDx),
                y: Math.round(init.y + adjDy),
              };
            }
            return n;
          }),
        };
        canvasDataRef.current = next;
        return next;
      });
      return;
    }

    // 4. Node resizing
    if (resizingHandle && resizeStartNodeRef.current) {
      const currentWorld = screenToWorld(e.clientX, e.clientY);
      const startMouse = resizeStartMouseRef.current;
      const dx = currentWorld.x - startMouse.x;
      const dy = currentWorld.y - startMouse.y;
      const init = resizeStartNodeRef.current;

      let newX = init.x;
      let newY = init.y;
      let newW = init.w;
      let newH = init.h;

      const minDim = 50;

      if (resizingHandle.includes('e')) {
        newW = Math.max(minDim, init.w + dx);
      }
      if (resizingHandle.includes('w')) {
        const potentialW = init.w - dx;
        if (potentialW >= minDim) {
          newX = init.x + dx;
          newW = potentialW;
        }
      }
      if (resizingHandle.includes('s')) {
        newH = Math.max(minDim, init.h + dy);
      }
      if (resizingHandle.includes('n')) {
        const potentialH = init.h - dy;
        if (potentialH >= minDim) {
          newY = init.y + dy;
          newH = potentialH;
        }
      }

      if (snapToGrid) {
        newX = snap(newX);
        newY = snap(newY);
        newW = snap(newW);
        newH = snap(newH);
      }

      let nextGuides: SnapGuideLines | null = null;
      if (canvasSnapToObjects) {
        const others = canvasDataRef.current.nodes.filter((n) => !selectedNodeIds.has(n.id));
        const objResize = snapResizeToObjects(
          { x: newX, y: newY, width: newW, height: newH },
          resizingHandle,
          others,
          minDim,
        );
        newX = objResize.x;
        newY = objResize.y;
        newW = objResize.width;
        newH = objResize.height;
        if (objResize.guideX !== null || objResize.guideY !== null) {
          nextGuides = { x: objResize.guideX, y: objResize.guideY };
        }
      }
      setSnapGuides(nextGuides);

      setCanvasData((prev) => {
        const next: CanvasData = {
          ...prev,
          nodes: prev.nodes.map((n) =>
            selectedNodeIds.has(n.id)
              ? {
                  ...n,
                  x: Math.round(newX),
                  y: Math.round(newY),
                  width: Math.round(newW),
                  height: Math.round(newH),
                }
              : n
          ),
        };
        canvasDataRef.current = next;
        return next;
      });
      return;
    }

    // 5. Connection curve dragging
    if (connectingFrom) {
      setConnectingMouseWorld(screenToWorld(e.clientX, e.clientY));
    }
  };

  // Pointer Up on Canvas
  const handlePointerUp = (e: React.MouseEvent) => {
    setSnapGuides(null);

    if (ctrlDragMenuRef.current) {
      const start = ctrlDragMenuRef.current;
      ctrlDragMenuRef.current = null;
      const dist = Math.hypot(e.clientX - start.startX, e.clientY - start.startY);
      if (dist >= 12) {
        const worldPos = screenToWorld(e.clientX, e.clientY);
        setContextMenu({
          x: e.clientX,
          y: e.clientY,
          items: buildBackgroundContextMenuItems(worldPos),
        });
      }
      return;
    }

    if (isPanning) {
      setIsPanning(false);
    }

    if (selectionBox) {
      setSelectionBox(null);
    }

    if (draggingNodeId) {
      const moved = dragMovedRef.current;
      dragMovedRef.current = false;
      setDraggingNodeId(null);
      if (moved) {
        if (dragOriginDataRef.current) {
          pushHistory(dragOriginDataRef.current);
        }
        // Usar el espejo síncrono: evita guardar/restaurar una posición obsoleta
        // si el último `mousemove` aún no había provocado un render.
        persistCanvas(canvasDataRef.current);
      }
      dragOriginDataRef.current = null;
    }

    if (resizingHandle) {
      setResizingHandle(null);
      resizeStartNodeRef.current = null;
      if (resizeOriginDataRef.current) {
        pushHistory(resizeOriginDataRef.current);
        resizeOriginDataRef.current = null;
      }
      persistCanvas(canvasDataRef.current);
    }

    // Releasing connection point
    if (connectingFrom) {
      const dropWorld = screenToWorld(e.clientX, e.clientY);

      // Check if dropped on a node (or near any of its 4 sides)
      let targetNode: CanvasNode | null = null;
      let targetSide: CanvasNodeSide | null = null;
      let bestDistance = Infinity;

      for (const node of canvasData.nodes) {
        if (node.id === connectingFrom.nodeId || node.type === 'group') continue;
        const bbox = getNodeBBox(node);
        const margin = 28;
        const inside =
          dropWorld.x >= bbox.minX - margin &&
          dropWorld.x <= bbox.maxX + margin &&
          dropWorld.y >= bbox.minY - margin &&
          dropWorld.y <= bbox.maxY + margin;
        if (!inside) continue;

        const side = closestSide(bbox, dropWorld);
        const center = getSideCenter(bbox, side);
        const distance = Math.hypot(center.x - dropWorld.x, center.y - dropWorld.y);
        if (distance < bestDistance) {
          bestDistance = distance;
          targetNode = node;
          targetSide = side;
        }
      }

      const sourceNode = canvasData.nodes.find((n) => n.id === connectingFrom.nodeId);

      if (targetNode && sourceNode) {
        // Connect to target node
        const toSide = targetSide || autoSide(getNodeBBox(sourceNode), getNodeBBox(targetNode));
        const newEdge: CanvasEdge = {
          id: generateCanvasId(),
          fromNode: sourceNode.id,
          fromSide: connectingFrom.side,
          toNode: targetNode.id,
          toSide,
          toEnd: 'arrow',
        };
        applyChange((prev) => ({ ...prev, edges: [...prev.edges, newEdge] }));
        setSelectedEdgeId(newEdge.id);
      } else if (sourceNode) {
        if ((e.ctrlKey || e.metaKey) && canvasCtrlDragBehavior === 'select') {
          // Ctrl+Drag en modo selección: limpiar flecha temporal
          cancelPendingEdgeDrop();
        } else {
          // Soltado sobre el lienzo vacío: congelar la punta de la flecha y
          // preguntar qué nodo crear (Urano no crea nada sin elección).
          updatePendingEdgeDrop({
            sourceNodeId: sourceNode.id,
            sourceSide: connectingFrom.side,
            world: dropWorld,
          });
          setEdgeDropMenu({ x: e.clientX, y: e.clientY });
        }
      }

      setConnectingFrom(null);
      setConnectingMouseWorld(null);
    }
  };

  // Libera cualquier arrastre activo si el botón del ratón se suelta fuera del lienzo
  const isAnyPointerDragActive =
    isPanning ||
    draggingNodeId !== null ||
    resizingHandle !== null ||
    selectionBox !== null ||
    connectingFrom !== null;

  useEffect(() => {
    if (!isAnyPointerDragActive) return;
    const onWindowMouseUp = (ev: MouseEvent) => {
      if (containerRef.current && containerRef.current.contains(ev.target as Node)) {
        return;
      }
      setSnapGuides(null);
      ctrlDragMenuRef.current = null;
      if (isPanning) setIsPanning(false);
      if (selectionBox) setSelectionBox(null);
      if (draggingNodeId) {
        const moved = dragMovedRef.current;
        dragMovedRef.current = false;
        setDraggingNodeId(null);
        if (moved) {
          if (dragOriginDataRef.current) pushHistory(dragOriginDataRef.current);
          persistCanvas(canvasDataRef.current);
        }
        dragOriginDataRef.current = null;
      }
      if (resizingHandle) {
        setResizingHandle(null);
        resizeStartNodeRef.current = null;
        if (resizeOriginDataRef.current) {
          pushHistory(resizeOriginDataRef.current);
          resizeOriginDataRef.current = null;
        }
        persistCanvas(canvasDataRef.current);
      }
      if (connectingFrom) {
        setConnectingFrom(null);
        setConnectingMouseWorld(null);
      }
    };
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => window.removeEventListener('mouseup', onWindowMouseUp);
  }, [
    isAnyPointerDragActive,
    isPanning,
    selectionBox,
    draggingNodeId,
    resizingHandle,
    connectingFrom,
    pushHistory,
    persistCanvas,
  ]);

  // Node Drag Initiation
  const handleStartDragNode = (node: CanvasNode, e: React.MouseEvent) => {
    e.stopPropagation();
    if (readonly) return;

    let newSelected = new Set(selectedNodeIds);
    if (!newSelected.has(node.id)) {
      if (e.shiftKey) {
        newSelected.add(node.id);
      } else {
        newSelected = new Set([node.id]);
      }
      setSelectedNodeIds(newSelected);
    }
    setSelectedEdgeId(null);

    // If node is a group, automatically collect all contained nodes to drag together
    const allMovingNodes = new Set(newSelected);
    for (const id of newSelected) {
      const n = canvasData.nodes.find((item) => item.id === id);
      if (n && n.type === 'group') {
        const grp = n as CanvasGroupNode;
        for (const child of canvasData.nodes) {
          if (isNodeInGroup(child, grp)) {
            allMovingNodes.add(child.id);
          }
        }
      }
    }

    setDraggingNodeId(node.id);
    dragStartMouseRef.current = screenToWorld(e.clientX, e.clientY);
    dragOriginDataRef.current = canvasDataRef.current;
    dragMovedRef.current = false;

    const map = new Map<string, { x: number; y: number }>();
    for (const id of allMovingNodes) {
      const item = canvasData.nodes.find((x) => x.id === id);
      if (item) map.set(item.id, { x: item.x, y: item.y });
    }
    initialNodesStateRef.current = map;
  };

  // Node Resize Initiation
  const handleStartResize = (node: CanvasNode, handle: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (readonly) return;
    setResizingHandle(handle);
    resizeStartMouseRef.current = screenToWorld(e.clientX, e.clientY);
    resizeStartNodeRef.current = { x: node.x, y: node.y, w: node.width, h: node.height };
    resizeOriginDataRef.current = canvasData;
    setSelectedNodeIds(new Set([node.id]));
  };

  // Node Connect Initiation
  const handleStartConnect = (nodeId: string, side: CanvasNodeSide, e: React.MouseEvent) => {
    e.stopPropagation();
    if (readonly) return;
    setConnectingFrom({ nodeId, side });
    setConnectingMouseWorld(screenToWorld(e.clientX, e.clientY));
  };

  /* ------------------------------------------------------------------ */
  /* Arrastrar y soltar (Explorador lateral -> Canvas)                    */
  /* ------------------------------------------------------------------ */

  /** Busca una ruta del vault en el árbol o en la lista completa de archivos. */
  const resolveVaultPath = useCallback(
    (rawPath: string): string | null => {
      if (!rawPath) return null;
      const normalized = rawPath.replace(/\\/g, '/').toLowerCase();
      let found: string | null = null;
      const traverse = (items: typeof fileTree) => {
        for (const item of items) {
          if (!item.isDir) {
            const itemPath = item.path.replace(/\\/g, '/').toLowerCase();
            if (itemPath === normalized || itemPath.endsWith(`/${normalized}`)) {
              found = item.path;
              return;
            }
          }
          if (item.children) {
            traverse(item.children);
            if (found) return;
          }
        }
      };
      traverse(fileTree);
      if (!found) {
        traverse(useVaultStore.getState().files);
      }
      return found;
    },
    [fileTree]
  );

  const handleDragOver = (e: React.DragEvent) => {
    if (readonly) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleDrop = (e: React.DragEvent) => {
    if (readonly) return;
    e.preventDefault();
    e.stopPropagation();

    const pos = screenToWorld(e.clientX, e.clientY);

    // 1. Nodo arrastrado desde la barra inferior de tarjetas
    const cardType = e.dataTransfer.getData('text/canvas-type') as CanvasCardMenuType | '';
    if (cardType === 'text') {
      createTextNode(pos);
      return;
    }
    if (cardType === 'note') {
      pendingDropPosRef.current = pos;
      setVaultModal({ open: true, mode: 'note' });
      return;
    }
    if (cardType === 'media') {
      pendingDropPosRef.current = pos;
      setVaultModal({ open: true, mode: 'image' });
      return;
    }

    // 2. Archivo arrastrado desde el Explorador lateral
    const rawPath =
      e.dataTransfer.getData('application/x-urano-path') || e.dataTransfer.getData('text/plain');
    if (!rawPath) return;

    const vaultPath = resolveVaultPath(rawPath);
    if (!vaultPath) return;

    const isNote = vaultPath.toLowerCase().endsWith('.md');
    const isImg = isImagePath(vaultPath);
    if (!isNote && !isImg) return;

    createFileNode(vaultPath, pos);
  };

  /* ------------------------------------------------------------------ */
  /* Pegar (Ctrl+V)                                                      */
  /* ------------------------------------------------------------------ */

  const handlePasteEvent = useCallback(
    async (e: ClipboardEvent) => {
      if (readonly) return;

      const data = e.clipboardData;
      let file: File | null = null;

      const items = data?.items;
      if (items && items.length > 0) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.type.startsWith('image/')) {
            file = item.getAsFile();
            if (file) break;
          }
        }
      }
      if (!file && data?.files && data.files.length > 0) {
        for (const f of Array.from(data.files)) {
          if (f.type.startsWith('image/') || isImagePath(f.name)) {
            file = f;
            break;
          }
        }
      }

      const text = data?.getData('text/plain') ?? '';

      if (file) {
        e.preventDefault();
        const savedName = await saveClipboardImageToVault(file);
        if (!savedName) return;
        const fullPath = resolveVaultImagePath(savedName);
        await createFileNode(fullPath, getVisibleCenter());
        showNotice(t('canvas.notices.imageAdded', { name: savedName }), 2500, 'success');
        return;
      }

      if (text.trim()) {
        e.preventDefault();
        createTextNode(getVisibleCenter(), text, false);
        return;
      }

      // Sin imagen ni texto en el portapapeles: se consulta el portapapeles nativo
      // (capturas de pantalla en WebKitGTK no exponen items de imagen).
      try {
        const raw = await invoke<ArrayBuffer | number[] | null>('read_clipboard_image');
        const nativeBytes = raw ? toUint8Array(raw) : null;
        if (nativeBytes && nativeBytes.length > 0) {
          e.preventDefault();
          const nativeFile = new File([nativeBytes], 'pasted_image.png', { type: 'image/png' });
          const savedName = await saveClipboardImageToVault(nativeFile);
          if (!savedName) return;
          const fullPath = resolveVaultImagePath(savedName);
          await createFileNode(fullPath, getVisibleCenter());
        }
      } catch {
        /* sin imagen nativa disponible */
      }
    },
    [readonly, createTextNode, createFileNode, getVisibleCenter, showNotice, t]
  );

  // Escucha global de pegado: sólo actúa si el Canvas tiene el foco.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (!containerRef.current) return;
      const active = document.activeElement;
      if (
        active &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          active.getAttribute('contenteditable') === 'true')
      ) {
        return;
      }
      if (active && active !== document.body && !containerRef.current.contains(active)) {
        return;
      }
      handlePasteEvent(e);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handlePasteEvent]);

  /* ------------------------------------------------------------------ */
  /* Menú contextual                                                      */
  /* ------------------------------------------------------------------ */

  const buildBackgroundContextMenuItems = (worldPos: CanvasPoint): MenuItemData[] => {
    const viewItems: MenuItemData[] = [
      {
        title: t('canvas.menu.selectAll'),
        shortcut: 'Ctrl+A',
        icon: <CheckSquare size={14} />,
        action: () => setSelectedNodeIds(new Set(canvasData.nodes.map((n) => n.id))),
      },
      {
        title: t('canvas.menu.zoomToFit'),
        shortcut: 'Shift+1',
        icon: <Maximize size={14} />,
        action: handleZoomToFit,
      },
    ];

    if (readonly) {
      return viewItems;
    }

    return [
      {
        title: t('canvas.menu.newCard'),
        icon: <StickyNote size={14} />,
        action: () => handleAddTextCard(worldPos),
      },
      {
        title: t('canvas.menu.newNote'),
        icon: <FileText size={14} />,
        action: () => handleAddNoteCard(worldPos),
      },
      {
        title: t('canvas.menu.newMedia'),
        icon: <FileImage size={14} />,
        action: () => handleAddMediaCard(worldPos),
      },
      {
        title: t('canvas.menu.newGroup'),
        icon: <FolderPlus size={14} />,
        action: () => handleAddGroup(worldPos),
      },
      {
        title: t('canvas.menu.newWebPage'),
        icon: <Link2 size={14} />,
        action: () => handleAddLinkCard(worldPos),
      },
      { type: 'separator' },
      ...viewItems,
    ];
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const worldPos = screenToWorld(e.clientX, e.clientY);
    // Hit-test from top-most rendered node to bottom-most (cards above groups)
    const clickedNode = [...sortedNodes].reverse().find((n) => {
      const b = getNodeBBox(n);
      return worldPos.x >= b.minX && worldPos.x <= b.maxX && worldPos.y >= b.minY && worldPos.y <= b.maxY;
    });

    const items: MenuItemData[] = [];

    if (clickedNode) {
      const targetIds = resolveContextMenuSelection(selectedNodeIds, clickedNode.id);
      setSelectedNodeIds(targetIds);
      setSelectedEdgeId(null);

      if (readonly) {
        items.push(
          {
            title: t('canvas.menu.zoomToSelection'),
            icon: <Maximize size={14} />,
            action: () => handleZoomToNode(clickedNode.id),
          },
          ...buildBackgroundContextMenuItems(worldPos)
        );
        setContextMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      if (isCanvasNodeEditable(clickedNode)) {
        items.push({
          title: t('common.edit'),
          icon: <Edit2 size={14} />,
          action: () => setEditingNodeId(clickedNode.id),
        });
      }

      items.push(
        {
          title: t('canvas.menu.color'),
          icon: <Palette size={14} />,
          submenu: [
            {
              title: t('canvas.colors.default'),
              action: () => {
                applyChange((prev) => ({
                  ...prev,
                  nodes: prev.nodes.map((n) => {
                    if (!targetIds.has(n.id)) return n;
                    const { color: _oldColor, ...rest } = n;
                    return rest;
                  }),
                }));
              },
            },
            ...Object.entries(CANVAS_COLORS).map(([k, col]) => ({
              title: t(col.nameKey),
              icon: (
                <span
                  className="w-3 h-3 rounded-full inline-block"
                  style={{ backgroundColor: col.hex }}
                />
              ),
              action: () => {
                applyChange((prev) => ({
                  ...prev,
                  nodes: prev.nodes.map((n) =>
                    targetIds.has(n.id) ? { ...n, color: k } : n
                  ),
                }));
              },
            })),
          ],
        }
      );

      if (clickedNode.type === 'text') {
        items.push({
          title: t('canvas.menu.convertToFile'),
          icon: <FilePlus size={14} />,
          action: () => handleConvertTextCardToFile(clickedNode),
        });
      }

      items.push(
        {
          title: t('canvas.menu.createGroupFromSelection'),
          icon: <FolderPlus size={14} />,
          action: () => handleGroupSelection(targetIds),
        },
        {
          title: t('common.duplicate'),
          shortcut: 'Ctrl+D',
          icon: <Copy size={14} />,
          action: () => handleDuplicateSelection(targetIds),
        },
        { type: 'separator' },
        {
          title: t('common.delete'),
          shortcut: t('canvas.keys.delete'),
          icon: <Trash2 size={14} />,
          isWarning: true,
          action: () => deleteSelection(targetIds, null),
        }
      );
    } else {
      // Background Context Menu
      items.push(...buildBackgroundContextMenuItems(worldPos));
    }

    setContextMenu({ x: e.clientX, y: e.clientY, items });
  };

  /* ------------------------------------------------------------------ */
  /* Derivados                                                           */
  /* ------------------------------------------------------------------ */

  // Nodo seleccionado: la barra de acciones se renderiza dentro del propio
  // nodo (`CanvasNodeView`), flotando encima de la tarjeta.
  const selectedEdge = selectedEdgeId
    ? canvasData.edges.find((e) => e.id === selectedEdgeId)
    : null;

  // La barra de la arista sigue anclada a coordenadas del canvas.
  let floatingMenuPos: { x: number; y: number } | null = null;
  if (selectedEdge) {
    const fn = canvasData.nodes.find((n) => n.id === selectedEdge.fromNode);
    const tn = canvasData.nodes.find((n) => n.id === selectedEdge.toNode);
    if (fn && tn) {
      const fb = getNodeBBox(fn);
      const tb = getNodeBBox(tn);
      const fc = getSideCenter(fb, selectedEdge.fromSide);
      const tc = getSideCenter(tb, selectedEdge.toSide);
      const midX = (fc.x + tc.x) / 2;
      const midY = (fc.y + tc.y) / 2;
      floatingMenuPos = {
        x: midX * zoom + pan.x,
        y: midY * zoom + pan.y,
      };
    }
  }

  // Active connecting preview curve
  let connectingBezierPath: string | null = null;
  if (connectingFrom && connectingMouseWorld) {
    const srcNode = canvasData.nodes.find((n) => n.id === connectingFrom.nodeId);
    if (srcNode) {
      const bbox = getNodeBBox(srcNode);
      const fromPoint = getSideCoordinates(bbox, connectingFrom.side);
      const toSide = autoSide(bbox, {
        minX: connectingMouseWorld.x,
        minY: connectingMouseWorld.y,
        maxX: connectingMouseWorld.x,
        maxY: connectingMouseWorld.y,
      });
      const bez = getBezierPath(fromPoint, connectingFrom.side, connectingMouseWorld, toSide);
      connectingBezierPath = bez.path;
    }
  }

  const sortedNodes = useMemo(
    () =>
      [...canvasData.nodes].sort((a, b) => {
        if (a.type === 'group' && b.type !== 'group') return -1;
        if (a.type !== 'group' && b.type === 'group') return 1;
        return 0;
      }),
    [canvasData.nodes]
  );

  // Umbral de zoom para ocultar contenido de tarjeta (100% -> zoom < 0.20; valores menores ocultan antes)
  const lodZoomCutoff = 0.2 + ((100 - canvasZoomThreshold) / 90) * 0.65;
  const hideCardContentByZoom = zoom < lodZoomCutoff;

  /* ------------------------------------------------------------------ */
  /* Render                                                              */
  /* ------------------------------------------------------------------ */

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseDown={handlePointerDown}
      onMouseMove={handlePointerMove}
      onMouseUp={handlePointerUp}
      onDoubleClick={handleDoubleClick}
      onContextMenu={handleContextMenu}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className={`canvas-wrapper ${isPanning || isHoldingSpace ? 'is-dragging-canvas' : ''} ${
        readonly ? 'mod-readonly' : ''
      } ${snapToGrid ? 'mod-snap-to-grid' : ''} mod-card-label-${canvasCardLabel}`}
      style={
        {
          '--canvas-zoom': zoom,
          '--canvas-pan-x': `${pan.x}px`,
          '--canvas-pan-y': `${pan.y}px`,
          '--canvas-grid-size': `${GRID_SIZE}px`,
        } as React.CSSProperties
      }
    >
      {/* 1. Multi-Selection Box */}
      {selectionBox && (
        <div
          className="canvas-selection"
          style={{
            left: `${Math.min(selectionBox.startX, selectionBox.currentX)}px`,
            top: `${Math.min(selectionBox.startY, selectionBox.currentY)}px`,
            width: `${Math.abs(selectionBox.currentX - selectionBox.startX)}px`,
            height: `${Math.abs(selectionBox.currentY - selectionBox.startY)}px`,
          }}
        />
      )}

      {/* 2. Top-Right Controls (.canvas-controls) */}
      <CanvasControls
        zoom={zoom}
        readonly={readonly}
        snapToGrid={snapToGrid}
        canUndo={!readonly && canUndo}
        canRedo={!readonly && canRedo}
        onZoomIn={() => zoomAtViewportCenter(1.15)}
        onZoomOut={() => zoomAtViewportCenter(1 / 1.15)}
        onZoomToFit={handleZoomToFit}
        onResetZoom={handleResetZoom}
        onToggleReadonly={() => {
          const next = !readonly;
          if (next) {
            setEditingNodeId(null);
            setEditingEdgeId(null);
            setDraggingNodeId(null);
            setResizingHandle(null);
            setConnectingFrom(null);
            setConnectingMouseWorld(null);
            cancelPendingEdgeDrop();
            setContextMenu(null);
          }
          setReadonly(next);
        }}
        onToggleSnapToGrid={() => {
          const next = !snapToGrid;
          setSnapToGrid(next);
          useSettingsStore.getState().setSetting('canvasSnapToGrid', next);
        }}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* 3. Floating Bottom Creation Pill (.canvas-card-menu) */}
      {!readonly && (
        <CanvasCardMenu
          onAddTextCard={() => handleAddTextCard()}
          onAddNoteCard={() => handleAddNoteCard()}
          onAddMediaCard={() => handleAddMediaCard()}
          onDragStartType={(type, e) => {
            e.dataTransfer.setData('text/canvas-type', type);
            e.dataTransfer.effectAllowed = 'copy';
          }}
        />
      )}

      {/* 4. Floating Action Bar de la arista (.canvas-menu.is-anchored).
          La barra de los nodos se renderiza dentro de `CanvasNodeView`. */}
      {floatingMenuPos && !readonly && selectedEdge && (
        <CanvasFloatingMenu
          edge={selectedEdge}
          position={floatingMenuPos}
          onDelete={deleteSelected}
          onBeginColorPreview={handleBeginColorPreview}
          onPreviewColor={(colorKey) => {
            const prev = canvasDataRef.current;
            persistCanvas({
              ...prev,
              edges: prev.edges.map((e) => {
                if (e.id !== selectedEdge.id) return e;
                const { color: _old, ...rest } = e;
                return colorKey ? { ...rest, color: colorKey } : rest;
              }),
            });
          }}
          onSetColor={(colorKey) => {
            applyChange((prev) => ({
              ...prev,
              edges: prev.edges.map((e) => {
                if (e.id !== selectedEdge.id) return e;
                const { color: _old, ...rest } = e;
                return colorKey ? { ...rest, color: colorKey } : rest;
              }),
            }));
          }}
          onToggleEdgeArrow={
            selectedEdge
              ? () => {
                  const nextFromEnd = selectedEdge.fromEnd === 'arrow' ? 'none' : 'arrow';
                  applyChange((prev) => ({
                    ...prev,
                    edges: prev.edges.map((e) =>
                      e.id === selectedEdge.id ? { ...e, fromEnd: nextFromEnd } : e
                    ),
                  }));
                }
              : undefined
          }
          onEditEdgeLabel={
            selectedEdge
              ? () => {
                  setEditingEdgeId(selectedEdge.id);
                }
              : undefined
          }
        />
      )}

      {/* 5. Transformed Canvas Space (Nodes & Edges) */}
      <div
        className="absolute top-0 left-0 w-full h-full pointer-events-none origin-top-left"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
        }}
      >
        {/* SVG Edges Layer */}
        <svg className="canvas-edges">
          <defs>
            <marker
              id="canvas-arrow"
              viewBox="0 0 12 12"
              refX="9"
              refY="6"
              markerWidth="10"
              markerHeight="10"
              markerUnits="userSpaceOnUse"
              orient="auto-start-reverse"
            >
              <path
                className="canvas-arrow-head"
                d="M 0 1.5 L 10 6 L 0 10.5 z"
                fill="context-stroke"
              />
            </marker>
          </defs>

          {canvasData.edges.map((edge) => {
            const from = canvasData.nodes.find((n) => n.id === edge.fromNode);
            const to = canvasData.nodes.find((n) => n.id === edge.toNode);
            if (!from || !to) return null;

            return (
              <CanvasEdgeView
                key={edge.id}
                edge={edge}
                fromNode={from}
                toNode={to}
                isSelected={selectedEdgeId === edge.id}
                readonly={readonly}
                onSelect={(e) => {
                  e.stopPropagation();
                  setSelectedEdgeId(edge.id);
                  setSelectedNodeIds(new Set());
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  setSelectedEdgeId(edge.id);
                  setSelectedNodeIds(new Set());
                  if (readonly) {
                    setContextMenu(null);
                    return;
                  }
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    items: [
                      {
                        title: t('canvas.menu.editLabel'),
                        icon: <Edit2 size={14} />,
                        action: () => setEditingEdgeId(edge.id),
                      },
                      {
                        title: t('canvas.menu.color'),
                        icon: <Palette size={14} />,
                        submenu: [
                          {
                            title: t('canvas.colors.default'),
                            action: () => {
                              applyChange((prev) => ({
                                ...prev,
                                edges: prev.edges.map((eg) => {
                                  if (eg.id !== edge.id) return eg;
                                  const { color: _old, ...rest } = eg;
                                  return rest;
                                }),
                              }));
                            },
                          },
                          ...Object.entries(CANVAS_COLORS).map(([k, col]) => ({
                            title: t(col.nameKey),
                            icon: (
                              <span
                                className="w-3 h-3 rounded-full inline-block"
                                style={{ backgroundColor: col.hex }}
                              />
                            ),
                            action: () => {
                              applyChange((prev) => ({
                                ...prev,
                                edges: prev.edges.map((eg) =>
                                  eg.id === edge.id ? { ...eg, color: k } : eg
                                ),
                              }));
                            },
                          })),
                        ],
                      },
                      { type: 'separator' },
                      {
                        title: t('common.delete'),
                        shortcut: t('canvas.keys.delete'),
                        icon: <Trash2 size={14} />,
                        isWarning: true,
                        action: () => deleteSelection(new Set(), edge.id),
                      },
                    ],
                  });
                }}
                onUpdateLabel={(edgeId, label) => {
                  applyChange((prev) => ({
                    ...prev,
                    edges: prev.edges.map((eg) =>
                      eg.id === edgeId ? { ...eg, label } : eg
                    ),
                  }));
                }}
                isEditingLabel={editingEdgeId === edge.id}
                setIsEditingLabel={(editing) => {
                  if (!editing) setEditingEdgeId(null);
                }}
              />
            );
          })}

          {/* Active Connecting Curve Drag Preview */}
          {connectingBezierPath && (
            <path
              d={connectingBezierPath}
              className="canvas-display-path is-connecting"
              markerEnd="url(#canvas-arrow)"
            />
          )}

          {/* Flecha temporal congelada al soltar sobre lienzo vacío */}
          {pendingEdgeDrop && (() => {
            const srcNode = canvasData.nodes.find((n) => n.id === pendingEdgeDrop.sourceNodeId);
            if (!srcNode) return null;
            const bbox = getNodeBBox(srcNode);
            const fromPoint = getSideCoordinates(bbox, pendingEdgeDrop.sourceSide);
            const toSide = facingSide(bbox, {
              minX: pendingEdgeDrop.world.x,
              minY: pendingEdgeDrop.world.y,
              maxX: pendingEdgeDrop.world.x,
              maxY: pendingEdgeDrop.world.y,
            });
            const bez = getBezierPath(fromPoint, pendingEdgeDrop.sourceSide, pendingEdgeDrop.world, toSide);
            return (
              <path
                d={bez.path}
                className="canvas-display-path is-connecting"
                markerEnd="url(#canvas-arrow)"
              />
            );
          })()}

          {/* Guías de alineación al ajustar a objetos */}
          {snapGuides?.x !== null && snapGuides?.x !== undefined && (
            <line
              x1={snapGuides.x}
              y1={-100000}
              x2={snapGuides.x}
              y2={100000}
              className="canvas-snap-guide"
            />
          )}
          {snapGuides?.y !== null && snapGuides?.y !== undefined && (
            <line
              x1={-100000}
              y1={snapGuides.y}
              x2={100000}
              y2={snapGuides.y}
              className="canvas-snap-guide"
            />
          )}
        </svg>

        {/* Nodes Layer (Groups are sorted behind regular cards) */}
        {sortedNodes.map((node) => (
          <CanvasNodeView
            key={node.id}
            node={node}
            isSelected={selectedNodeIds.has(node.id)}
            isDragging={draggingNodeId === node.id}
            readonly={readonly}
            onSelect={(e) => {
              e.stopPropagation();
              if (e.shiftKey) {
                const next = new Set(selectedNodeIds);
                if (next.has(node.id)) next.delete(node.id);
                else next.add(node.id);
                setSelectedNodeIds(next);
              } else {
                setSelectedNodeIds(new Set([node.id]));
              }
              setSelectedEdgeId(null);
            }}
            onStartDrag={(e) => handleStartDragNode(node, e)}
            onStartResize={(e, handle) => handleStartResize(node, handle, e)}
            onStartConnect={(e, side) => handleStartConnect(node.id, side, e)}
            onUpdateText={(nodeId, text) => {
              applyChange((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) =>
                  n.id === nodeId ? { ...n, text } : n
                ),
              }));
            }}
            onUpdateGroupLabel={(nodeId, label) => {
              applyChange((prev) => ({
                ...prev,
                nodes: prev.nodes.map((n) =>
                  n.id === nodeId ? { ...n, label } : n
                ),
              }));
            }}
            onOpenFile={(filePath) => selectFile(filePath)}
            onOpenLink={(target) => {
              openOrCreateWikilink(target);
            }}
            isEditingText={editingNodeId === node.id}
            setIsEditingText={(editing) => {
              setEditingNodeId(editing ? node.id : null);
            }}
            onDeleteNode={handleDeleteNode}
            onSetNodeColor={handleSetNodeColor}
            onBeginColorPreview={handleBeginColorPreview}
            onPreviewNodeColor={handlePreviewNodeColor}
            onZoomToNode={handleZoomToNode}
            cardLabelMode={canvasCardLabel}
            hideContent={hideCardContentByZoom && editingNodeId !== node.id}
          />
        ))}
      </div>

      {/* 6. Vault File Picker Modal */}
      <VaultFileModal
        isOpen={vaultModal.open}
        mode={vaultModal.mode}
        onClose={() => {
          if (pendingEdgeDropRef.current && !vaultSelectionCommittedRef.current) {
            // El usuario cerró el selector sin elegir nada: cancelar flecha pendiente.
            cancelPendingEdgeDrop();
          }
          vaultSelectionCommittedRef.current = false;
          keepPendingOnMenuCloseRef.current = false;
          setVaultModal({ open: false, mode: 'note' });
          pendingDropPosRef.current = null;
        }}
        onSelectFile={handleSelectVaultFile}
      />

      {/* Menú al soltar una flecha en el lienzo vacío */}
      {edgeDropMenu && pendingEdgeDrop && !readonly && (
        <UranoMenu
          x={edgeDropMenu.x}
          y={edgeDropMenu.y}
          items={[
            {
              title: t('canvas.menu.addCard'),
              icon: <StickyNote size={14} />,
              action: handleEdgeDropAddCard,
            },
            {
              title: t('canvas.menu.addNote'),
              icon: <FileText size={14} />,
              action: handleEdgeDropAddNote,
            },
            {
              title: t('canvas.menu.addMedia'),
              icon: <ImageIcon size={14} />,
              action: handleEdgeDropAddMedia,
            },
            {
              title: t('canvas.menu.addGroup'),
              icon: <Frame size={14} />,
              action: handleEdgeDropAddGroup,
            },
          ]}
          onClose={handleEdgeDropMenuClose}
        />
      )}

      {/* 7. Urano Context Menu */}
      {contextMenu && (
        <UranoMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
};
