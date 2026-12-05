import { useEffect, useRef, useState } from 'react';
import Sheet from '../components/Sheet.jsx';
import { useAuth, usePatrol, useSync } from '../store.js';
import { resolveCheckinGeo } from '../lib/geo.js';
import { compressImage, renderSamplePhoto, MAX_PHOTO_BYTES } from '../lib/photo.js';
import { enqueueCheckin } from '../lib/sync.js';
import { uid, bytesKb, cx } from '../lib/util.js';
import { CameraIcon, CheckIcon, PinIcon, RefreshIcon, AlertIcon } from '../components/icons.jsx';

export default function CheckinSheet({ open, onClose, point, shiftId, onSubmitted }) {
  const user = useAuth((s) => s.user);
  const geoMode = usePatrol((s) => s.geoMode);
  const [geo, setGeo] = useState(null);
  const [geoLoading, setGeoLoading] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [compressing, setCompressing] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    if (!open || !point) return;
    setPhoto(null);
    setNote('');
    setErr('');
    setGeo(null);
    setGeoLoading(true);
    let alive = true;
    resolveCheckinGeo(point, geoMode)
      .then((g) => { if (alive) { setGeo(g); setGeoLoading(false); } })
      .catch(() => {
        if (alive) { setGeo({ lat: point.lat, lng: point.lng, accuracy: null, source: 'simulated' }); setGeoLoading(false); }
      });
    return () => { alive = false; };
  }, [open, point?.id, geoMode]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCompressing(true);
    setErr('');
    try {
      const r = await compressImage(file, { maxBytes: MAX_PHOTO_BYTES });
      setPhoto(r);
    } catch (e2) {
      setErr(`照片处理失败：${e2.message || e2}`);
    } finally {
      setCompressing(false);
    }
  };

  const useSample = async () => {
    setCompressing(true);
    setErr('');
    try {
      setPhoto(await renderSamplePhoto({ maxBytes: MAX_PHOTO_BYTES }));
    } catch (e2) {
      setErr(`示例照片生成失败：${e2.message || e2}`);
    } finally {
      setCompressing(false);
    }
  };

  const submit = async () => {
    if (!photo) { setErr('请拍摄/选择现场照片，或使用示例现场照'); return; }
    if (!point || !shiftId || !user) return;
    setSubmitting(true);
    setErr('');
    try {
      const g = geo || { lat: point.lat, lng: point.lng, accuracy: null, source: 'simulated' };
      const record = {
        clientId: uid('ck-'),
        shiftId,
        pointId: point.id,
        pointName: point.name,
        seq: point.seq,
        sentinelId: user.id,
        sentinelName: user.name,
        lat: g.lat,
        lng: g.lng,
        accuracy: g.accuracy ?? null,
        locationSource: g.source,
        checkinAt: new Date().toISOString(),
        note: note.trim(),
        photoDataUrl: photo.dataUrl,
        photoSize: photo.size,
        photoWidth: photo.width,
        photoHeight: photo.height,
        device: `${navigator.platform || 'web'}/${(navigator.userAgent.match(/(Mobile|Android|iPhone|Windows|Macintosh)/) || ['web'])[0]}`,
      };
      await enqueueCheckin(record);
      useSync.getState().pushToast(`已在「${point.name}」打卡，记录与照片存入本地队列`, 'success', 2400);
      onSubmitted?.(point);
      onClose();
    } catch (e) {
      setErr(`打卡保存失败：${e.message || e}`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title={point ? `${point.seq} 号点位 · ${point.name}` : '点位打卡'}>
      {point && (
        <div className="ci-meta">
          <span className="chip chip-brand">{point.category}</span>
          <span className="chip chip-muted">编号 {point.code}</span>
          <span className="chip chip-muted">计划 {new Date(point.scheduledAt).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      )}

      <div className="ci-geo">
        <PinIcon width={16} height={16} />
        {geoLoading ? (
          <span className="ci-geo-loading">正在获取定位…</span>
        ) : geo ? (
          <>
            <span className="ci-coords">{Number(geo.lat).toFixed(6)}, {Number(geo.lng).toFixed(6)}</span>
            <span className={cx('geo-src', geo.source === 'gps' ? 'is-gps' : 'is-fallback')}>
              {geo.source === 'gps' ? `GPS 定位 · ±${Math.round(geo.accuracy || 0)}m` : 'GPS 不可用，使用点位坐标兜底'}
            </span>
          </>
        ) : <span className="ci-geo-loading">定位不可用，将使用点位坐标</span>}
      </div>

      <div className="ci-photo-label">
        <span>现场照片 <em>必传 · 自动压缩至 200KB 以下</em></span>
      </div>
      <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden-input" onChange={pickFile} />

      {photo ? (
        <div className="ci-photo-preview">
          <img src={photo.dataUrl} alt="现场照片预览" />
          <div className="ci-photo-badges">
            <span className="badge-ok"><CheckIcon width={13} height={13} />{bytesKb(photo.size)} ≤ 200KB</span>
            <span className="chip chip-muted">{photo.width}×{photo.height}</span>
            {photo.sample && <span className="chip chip-warn">示例照</span>}
          </div>
          <div className="ci-photo-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => fileRef.current?.click()} disabled={compressing}>
              <CameraIcon width={16} height={16} />重新拍摄/选择
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={useSample} disabled={compressing}>
              <RefreshIcon width={15} height={15} />换示例照
            </button>
          </div>
        </div>
      ) : (
        <div className="ci-photo-empty">
          <CameraIcon width={34} height={34} />
          <p>{compressing ? '正在压缩照片…' : '拍摄或选择一张现场照片'}</p>
          <div className="ci-photo-btns">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => fileRef.current?.click()} disabled={compressing}>
              <CameraIcon width={17} height={17} />拍照 / 相册
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={useSample} disabled={compressing}>
              使用示例现场照
            </button>
          </div>
        </div>
      )}

      <label className="ci-note">
        <span>现场情况备注（可选）</span>
        <textarea
          rows={2}
          maxLength={200}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="例如：围挡完好、无异常人员、设备运行正常…"
        />
      </label>

      {err && <div className="form-error"><AlertIcon width={16} height={16} />{err}</div>}

      <button type="button" className="btn btn-primary btn-block btn-lg ci-submit" onClick={submit} disabled={submitting || compressing}>
        {submitting ? '正在写入本地队列…' : `确认打卡（时间戳 + 定位 + 照片）`}
      </button>
      <p className="ci-tip">无信号时打卡照常保存在本机 IndexedDB 队列，回到值班室联网后自动推送。</p>
    </Sheet>
  );
}
