import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './icons.jsx';
import { cx } from '../lib/util.js';

/** 移动端底部弹层 / 桌面居中对话框 */
export default function Sheet({ open, onClose, title, children, className, hideClose = false, wide = false }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === 'Escape') onClose?.(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="sheet-root" role="dialog" aria-modal="true" aria-label={title || '弹层'}>
      <div className="sheet-backdrop" onClick={onClose} />
      <div className={cx('sheet-panel', wide && 'wide', className)}>
        <div className="sheet-grabber" />
        {title && (
          <div className="sheet-head">
            <h3>{title}</h3>
            {!hideClose && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭"><CloseIcon /></button>
            )}
          </div>
        )}
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
