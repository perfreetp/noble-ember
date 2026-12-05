import React from 'react';

/** 全局错误边界：模块/渲染异常时给出可恢复的提示而不是白屏 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info?.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24, background: '#edf1f6', fontFamily: 'system-ui, sans-serif' }}>
          <div style={{ maxWidth: 420, width: '100%', background: '#fff', borderRadius: 18, padding: 24, boxShadow: '0 18px 60px rgba(8,20,36,.18)', textAlign: 'center' }}>
            <div style={{ width: 56, height: 56, margin: '0 auto 12px', borderRadius: 16, background: '#fde9e9', color: '#dc2626', display: 'grid', placeItems: 'center', fontSize: 28, fontWeight: 900 }}>!</div>
            <h2 style={{ margin: '0 0 8px', fontSize: 18 }}>页面遇到问题</h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: '#7d8ea1', lineHeight: 1.7, wordBreak: 'break-word' }}>
              {String(this.state.error?.message || this.state.error)}
            </p>
            <button
              type="button"
              onClick={() => { this.setState({ error: null }); window.location.reload(); }}
              style={{ width: '100%', padding: '13px 18px', borderRadius: 12, border: 0, background: 'linear-gradient(135deg,#0e7c66,#0a5c4c)', color: '#fff', fontSize: 15, fontWeight: 800, cursor: 'pointer' }}
            >
              重新加载应用
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
