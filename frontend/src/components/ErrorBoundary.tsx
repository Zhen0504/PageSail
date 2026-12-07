import { Component, type ErrorInfo, type ReactNode } from 'react';

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
};

/**
 * 全局渲染错误兜底：捕获子树渲染期未处理的异常，避免整页白屏、连返回键都消失。
 * 应用资源为本地打包，`location.reload()` 不依赖网络，可在离线 / 弱网下安全恢复到干净状态。
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary] 渲染出错', error, info.componentStack);
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        role="alert"
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '16px',
          padding: '32px',
          textAlign: 'center',
          background: '#0b0b0c',
          color: '#f5f5f7',
          fontFamily:
            '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        }}
      >
        <p style={{ fontSize: '17px', fontWeight: 600, margin: 0 }}>页面出了点问题</p>
        <p style={{ fontSize: '14px', lineHeight: 1.6, opacity: 0.7, margin: 0, maxWidth: '320px' }}>
          已停在安全状态。重新加载即可恢复，无需联网。
        </p>
        <button
          type="button"
          onClick={this.handleReload}
          style={{
            marginTop: '8px',
            padding: '10px 24px',
            borderRadius: '999px',
            border: 'none',
            background: '#f5f5f7',
            color: '#0b0b0c',
            fontSize: '15px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          重新加载
        </button>
      </div>
    );
  }
}
