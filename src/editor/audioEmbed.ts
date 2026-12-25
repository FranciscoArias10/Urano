import { RangeSetBuilder, type EditorState } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { getFencedCodeLineSet } from './codeRangeUtils';
import { resolveImageBlobUrl } from './imageExtension';

const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|oga|opus|flac|3gp|webm)$/i;

export function isAudioPath(target: string): boolean {
  return AUDIO_EXT_RE.test((target || '').split(/[|#]/)[0].trim());
}

/** Builds an `<audio>` player for a vault file (or audio URL). */
export function createAudioPlayer(target: string): HTMLAudioElement {
  const audio = document.createElement('audio');
  audio.controls = true;
  audio.preload = 'metadata';
  audio.className = 'urano-audio-embed';
  audio.title = target;
  // MediaRecorder files carry no duration: jumping to the end makes the browser work it out
  audio.addEventListener(
    'loadedmetadata',
    () => {
      if (audio.duration !== Infinity) return;
      audio.addEventListener('durationchange', () => (audio.currentTime = 0), { once: true });
      audio.currentTime = 1e7;
    },
    { once: true }
  );
  void resolveImageBlobUrl(target).then((url) => {
    if (url) audio.src = url;
  });
  return audio;
}

class AudioWidget extends WidgetType {
  constructor(readonly target: string) {
    super();
  }
  eq(other: AudioWidget): boolean {
    return other.target === this.target;
  }
  toDOM(): HTMLElement {
    const wrap = document.createElement('span');
    wrap.className = 'urano-audio-embed-wrap';
    wrap.appendChild(createAudioPlayer(this.target));
    return wrap;
  }
  destroy(dom: HTMLElement): void {
    dom.querySelector('audio')?.pause();
  }
  ignoreEvent(): boolean {
    return true;
  }
}

/** `![[file.webm]]` and `![text](file.webm)` embeds of a line, with their offsets in it. */
export function findAudioEmbeds(text: string): { from: number; to: number; target: string }[] {
  const masked = text.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
  return [...masked.matchAll(/!\[\[([^\]]+)\]\]|!\[[^\]]*\]\(([^)]+)\)/g)].flatMap((m) => {
    let target = (m[1] ?? m[2]).split('|')[0].trim().replace(/^<(.*)>$/, '$1');
    if (!isAudioPath(target)) return [];
    if (m[2]) {
      try {
        target = decodeURIComponent(target);
      } catch {
        // a literal % in the name
      }
    }
    return [{ from: m.index, to: m.index + m[0].length, target }];
  });
}

function buildDecorations(state: EditorState, ranges: readonly { from: number; to: number }[]) {
  const builder = new RangeSetBuilder<Decoration>();
  const { doc, selection } = state;
  const codeLines = getFencedCodeLineSet(doc);
  let nextLine = 1;
  for (const range of ranges) {
    const lastLine = doc.lineAt(range.to).number;
    for (let n = Math.max(nextLine, doc.lineAt(range.from).number); n <= lastLine; n++) {
      nextLine = n + 1;
      if (codeLines.has(n)) continue;
      const line = doc.line(n);
      for (const embed of findAudioEmbeds(line.text)) {
        const from = line.from + embed.from;
        const to = line.from + embed.to;
        const widget = new AudioWidget(embed.target);
        const { main } = selection;
        // While the cursor is in the embed its Markdown stays visible, with the player after it
        if (main.from <= to && main.to >= from) {
          builder.add(to, to, Decoration.widget({ widget, side: 1 }));
        } else {
          builder.add(from, to, Decoration.replace({ widget }));
        }
      }
    }
  }
  return builder.finish();
}

/** Audio players in Live Preview. */
export const audioEmbedExtension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view.state, view.visibleRanges);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged || update.selectionSet) {
        this.decorations = buildDecorations(update.state, update.view.visibleRanges);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations }
);
