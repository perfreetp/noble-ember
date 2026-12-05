import { useSync } from '../store.js';
import { CheckIcon, AlertIcon, CloseIcon } from './icons.jsx';

export default function Toaster() {
  const toasts = useSync((s) => s.toasts);
  const dismiss = useSync((s) => s.dismissToast);
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          <span className="toast-icon">
            {t.type === 'success' ? <CheckIcon width={18} height={18} /> : t.type === 'warn' || t.type === 'error' ? <AlertIcon width={18} height={18} /> : null}
          </span>
          <span className="toast-msg">{t.message}</span>
          <button type="button" className="toast-x" onClick={() => dismiss(t.id)} aria-label="关闭提示"><CloseIcon width={15} height={15} /></button>
        </div>
      ))}
    </div>
  );
}
