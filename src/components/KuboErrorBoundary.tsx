import React from 'react';
import { AlertTriangle, Download, RotateCcw } from 'lucide-react';
import { isChunkLoadError } from '../core/runtime/chunkRecovery';
import { flushWorkspaceSessionNow, useKuboStore } from '../store/useKuboStore';

interface Props {
  children: React.ReactNode;
  scopeLabel?: string;
}

interface State {
  hasError: boolean;
  errorMessage: string;
  isChunkError: boolean;
}

/**
 * Resilient Error Boundary protecting Kubo Studio & WebGL viewports from ever white-screening.
 * Allows instant 1-click workspace recovery, stale-deploy reload, and emergency JSON backup download.
 */
export class KuboErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, errorMessage: '', isChunkError: false };
  }

  static getDerivedStateFromError(error: unknown): State {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error || 'Lỗi không xác định'),
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    console.error('[KuboErrorBoundary]', this.props.scopeLabel ?? 'app', error, info.componentStack);
  }

  private handleEmergencyExport = () => {
    try {
      const project = useKuboStore.getState().project;
      const blob = new Blob([JSON.stringify(project, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.name || 'kubo-backup'}-${Date.now()}.kubo.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  private handleRecover = () => {
    if (this.state.isChunkError) {
      try {
        flushWorkspaceSessionNow();
      } catch {
        // ignore
      }
      window.location.reload();
      return;
    }
    this.setState({ hasError: false, errorMessage: '', isChunkError: false });
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const title = this.state.isChunkError
      ? 'Kubo vừa có bản cập nhật mới'
      : this.props.scopeLabel
        ? `Khung ${this.props.scopeLabel} vừa gặp sự cố đồ họa`
        : 'Ứng dụng vừa gặp sự cố không mong muốn';

    const description = this.state.isChunkError
      ? 'Trình duyệt đang giữ phiên bản cũ nên không tải được mô-đun vừa mở. Dữ liệu bản vẽ đã được bảo toàn — hãy tải lại trang để dùng bản mới nhất hoặc tải bản sao lưu JSON.'
      : 'Dữ liệu bản vẽ của bạn vẫn còn nguyên trong bộ nhớ. Bạn có thể khôi phục khung làm việc hoặc tải bản sao lưu JSON ngay.';

    return (
      <div className="w-full h-full flex items-center justify-center p-6 bg-surface-canvas text-ink-primary">
        <div className="max-w-md w-full rounded-2xl border border-rose-500/40 bg-surface-panel shadow-2xl p-5 space-y-3.5 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/35 flex items-center justify-center">
            <AlertTriangle className="w-6 h-6 text-rose-400" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-ink-primary">{title}</h3>
            <p className="text-xs text-ink-muted mt-1 leading-relaxed">{description}</p>
            {this.state.errorMessage && (
              <div className="mt-2 p-2 rounded-lg bg-surface-elevated border border-surface-border text-[10.5px] font-mono text-rose-300 break-words">
                {this.state.errorMessage}
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="button"
              onClick={this.handleRecover}
              className="h-9 px-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{this.state.isChunkError ? 'Tải lại phiên bản mới' : 'Khôi phục ngay'}</span>
            </button>
            <button
              type="button"
              onClick={this.handleEmergencyExport}
              className="h-9 px-3 rounded-xl border border-surface-border bg-surface-elevated hover:border-emerald-500 text-ink-primary text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Tải sao lưu JSON</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
