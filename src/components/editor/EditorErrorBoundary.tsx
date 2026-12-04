import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, BookOpen } from 'lucide-react';
import { useT } from '../../stores/localeStore';

interface Props {
  children: ReactNode;
  fileKey?: string;
  noteName?: string;
  onOpenReadingMode?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

interface FallbackProps {
  noteName?: string;
  error: Error | null;
  onRetry: () => void;
  onOpenReadingMode?: () => void;
}

/** Error UI lives in a function component so `useT()` can re-render it on language change. */
const EditorErrorFallback = ({ noteName, error, onRetry, onOpenReadingMode }: FallbackProps) => {
  const t = useT();
  return (
    <div className="flex-1 h-full flex flex-col items-center justify-center p-8 bg-urano-sidebar text-urano-text select-none">
      <div className="max-w-lg w-full bg-urano-bg border border-orange-500/40 rounded-xl p-6 shadow-2xl flex flex-col gap-4">
        <div className="flex items-center gap-3 text-orange-500">
          <div className="p-2 bg-orange-500/10 rounded-lg border border-orange-500/20">
            <AlertTriangle size={24} />
          </div>
          <div>
            <h3 className="font-semibold text-urano-text text-base">{t('errorBoundary.title')}</h3>
            <p className="text-xs text-urano-muted">{noteName || t('errorBoundary.document')}</p>
          </div>
        </div>

        <p className="text-xs text-urano-text leading-relaxed">{t('errorBoundary.description')}</p>

        {error && (
          <div className="bg-urano-sidebar border border-urano-border rounded-lg p-3 text-[11px] font-mono text-red-400 max-h-36 overflow-auto select-text">
            <p className="font-bold">{error.message}</p>
            {error.stack && (
              <p className="text-urano-faint mt-1 whitespace-pre-wrap text-[10px]">{error.stack}</p>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-urano-border">
          {onOpenReadingMode && (
            <button
              onClick={onOpenReadingMode}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--interactive-normal)] hover:bg-[var(--interactive-hover)] text-urano-text text-xs font-medium transition-colors"
            >
              <BookOpen size={13} />
              <span>{t('errorBoundary.openReadingMode')}</span>
            </button>
          )}

          <button
            onClick={onRetry}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-500 text-white text-xs font-medium transition-colors shadow-sm"
          >
            <RefreshCw size={13} />
            <span>{t('common.retry')}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export class EditorErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error, errorInfo: null };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[Urano EditorErrorBoundary] Error capturado en el editor:', error, errorInfo);
    this.setState({ errorInfo });
    try {
      localStorage.setItem(
        'urano_last_editor_error',
        JSON.stringify({
          note: this.props.noteName,
          message: error.message,
          stack: error.stack,
          time: new Date().toISOString(),
        })
      );
    } catch {}
  }

  componentDidUpdate(prevProps: Props) {
    if (
      (prevProps.fileKey !== this.props.fileKey || prevProps.noteName !== this.props.noteName) &&
      this.state.hasError
    ) {
      this.setState({ hasError: false, error: null, errorInfo: null });
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  handleOpenReadingMode = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    this.props.onOpenReadingMode?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <EditorErrorFallback
          noteName={this.props.noteName}
          error={this.state.error}
          onRetry={this.handleRetry}
          onOpenReadingMode={this.props.onOpenReadingMode ? this.handleOpenReadingMode : undefined}
        />
      );
    }

    return this.props.children;
  }
}
