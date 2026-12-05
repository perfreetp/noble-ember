import { useState } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './icons.jsx';

/** 带点击放大的照片 */
export function PhotoImg({ src, alt = '现场照片', className = '', ...rest }) {
  const [zoom, setZoom] = useState(false);
  if (!src) return <div className={`photo-empty ${className}`}>暂无照片</div>;
  return (
    <>
      <img
        src={src}
        alt={alt}
        className={`photo-img ${className}`}
        loading="lazy"
        onClick={() => setZoom(true)}
        {...rest}
      />
      {zoom && createPortal(
        <div className="lightbox" onClick={() => setZoom(false)} role="dialog" aria-label="照片大图">
          <button type="button" className="lightbox-close" aria-label="关闭大图"><CloseIcon width={26} height={26} /></button>
          <img src={src} alt={alt} onClick={(e) => e.stopPropagation()} />
        </div>,
        document.body,
      )}
    </>
  );
}
