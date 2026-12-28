import { useEffect, useMemo, useState } from 'react';

type Katex = typeof import('katex').default;

let katex: Katex | null = null;
let loading: Promise<Katex> | null = null;

/** Loads KaTeX and its styles the first time a formula has to be drawn. */
function loadKatex(): Promise<Katex> {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(([module]) => (katex = module.default))
    .catch((err) => {
      loading = null; // the next formula tries again
      throw err;
    });
  return loading;
}

/**
 * Draws a formula inside `element`, which shows its source until KaTeX is ready.
 * `onLateRender` runs when that happens later, as the element changes size.
 */
export function renderMath(
  element: HTMLElement,
  tex: string,
  options: { displayMode: boolean; errorClass: string; onLateRender?: () => void }
): void {
  const showError = () => {
    element.textContent = tex;
    element.className += ` ${options.errorClass}`;
  };
  const draw = (lib: Katex) => {
    try {
      lib.render(tex.trim(), element, { displayMode: options.displayMode, throwOnError: false });
    } catch {
      showError();
    }
  };
  if (katex) {
    draw(katex);
    return;
  }
  element.textContent = tex;
  loadKatex()
    .then(draw, showError)
    .then(() => options.onLateRender?.());
}

/** HTML of a formula: `undefined` while KaTeX loads and `null` if it cannot be drawn. */
export function useMathHtml(tex: string, displayMode: boolean): string | null | undefined {
  const [lib, setLib] = useState<Katex | null>(() => katex);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (lib) return;
    let cancelled = false;
    loadKatex().then(
      (loaded) => {
        if (!cancelled) setLib(() => loaded);
      },
      () => {
        if (!cancelled) setFailed(true);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [lib]);

  return useMemo(() => {
    if (!lib) return failed ? null : undefined;
    try {
      return lib.renderToString(tex, { throwOnError: false, displayMode, output: 'html' });
    } catch {
      return null;
    }
  }, [lib, failed, tex, displayMode]);
}
