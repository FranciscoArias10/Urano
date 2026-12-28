type FlushHandler = () => Promise<void>;

let activeHandler: FlushHandler | null = null;

/** The open canvas registers how to write its pending changes; returns how to unregister it. */
export function registerCanvasFlush(handler: FlushHandler): () => void {
  activeHandler = handler;
  return () => {
    if (activeHandler === handler) activeHandler = null;
  };
}

/** Kept apart from `CanvasView`, so closing the window does not need to load the canvas. */
export async function flushActiveCanvasIfNeeded(): Promise<void> {
  await activeHandler?.();
}
