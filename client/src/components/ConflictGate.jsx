import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQueue } from '../lib/useQueue.js';
import { useSync } from '../store.js';
import { resolveQueueConflict } from '../lib/sync.js';
import { fmtDateTime, fmtTime, cx } from '../lib/util.js';
import { PhotoImg } from './PhotoImg.jsx';
import { CloseIcon, CheckIcon, MergeIcon, AlertIcon, PinIcon } from './icons.jsx';

function GeoLine({ rec, mine }) {
  if (!rec) return null;
  const srcText = rec.locationSource === 'gps' ? 'GPS 定位' : rec.locationSource === 'simulated' ? '点位坐标兜底' : (rec.locationSource || '未知');
  return (
    <div className="cf-geo">
      <PinIcon width={14} height={14} />
      <span>{Number(rec.lat).toFixed(6)}, {Number(rec.lng).toFixed(6)}</span>
      <em className={cx('geo-src', rec.locationSource === 'gps' && 'is-gps')}>{srcText}{rec.accuracy ? ` · ±${Math.round(rec.accuracy)}m` : ''}</em>
    </div>
  );
}

function SideCard({ title, rec, accent, photoSrc, isLocal }) {
  return (
    <section className={cx('cf-side', `cf-side-${accent}`)}>
      <header className="cf-side-head">
        <span className="cf-side-tag">{title}</span>
        <span className="cf-person">{rec?.sentinelName || '未知哨兵'}</span>
      </header>
      <div className="cf-time">
        <div className="cf-time-date">{fmtDateTime(rec?.checkinAt, { withYear: true })}</div>
        <div className="cf-time-clock">{fmtTime(rec?.checkinAt)}</div>
      </div>
      <GeoLine rec={rec} />
      {rec?.note ? <p className="cf-note">“{rec.note}”</p> : <p className="cf-note cf-note-empty">无备注</p>}
      <PhotoImg src={photoSrc} alt={`${title}现场照片`} className="cf-photo" />
      {isLocal && <div className="cf-local-flag">本机队列记录</div>}
    </section>
  );
}

export default function ConflictGate() {
  const items = useQueue();
  const gateOpen = useSync((s) => s.conflictGateOpen);
  const setSync = useSync((s) => s.set);
  const pushToast = useSync((s) => s.pushToast);
  const [busy, setBusy] = useState(null); // 'keep_local' | 'keep_remote' | 'merge' | null
  const [error, setError] = useState(null);

  const conflicts = useMemo(
    () => items.filter((i) => i.status === 'conflict' && i.conflict).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))),
    [items],
  );

  if (!gateOpen || conflicts.length === 0) return null;
  const current = conflicts[0];
  const total = conflicts.length;
  const index = 0; // 永远处理最旧的一条；裁决后它离开冲突列表，下一条自然顶上
  const conf = current.conflict;
  const incoming = conf.incoming; // 服务端视角的本机记录（含服务端 id/photoUrl）
  const existing = conf.existing; // 别人的记录

  // 本机照片优先用队列里的 dataURL（离线/刚推送时也能立即看）
  const localPhoto = current.photoDataUrl || incoming?.photoUrl;
  const remotePhoto = existing?.photoUrl || null;

  const decide = async (decision) => {
    if (busy) return;
    setBusy(decision);
    setError(null);
    try {
      const res = await resolveQueueConflict(current, decision);
      const label = { keep_local: '已保留我方记录并回写服务端', keep_remote: '已保留对方记录并回写服务端', merge: '已合并为一条记录并回写服务端' }[decision];
      pushToast(label, 'success', 3600);
      if (conflicts.length <= 1) {
        setSync({ conflictGateOpen: false });
      }
      // 若还有下一条，保持门打开；useQueue 会刷新列表
      void res;
    } catch (e) {
      setError(String(e?.message || e));
      pushToast('裁决回写失败，请重试（记录仍在冲突队列）', 'error', 4200);
    } finally {
      setBusy(null);
    }
  };

  return createPortal(
    <div className="cf-root" role="dialog" aria-modal="true" aria-label="同点位打卡冲突裁决">
      <div className="cf-backdrop" />
      <div className="cf-panel">
        <header className="cf-top">
          <div className="cf-title">
            <span className="cf-title-icon"><AlertIcon width={22} height={22} /></span>
            <div>
              <h2>同点位打卡冲突 · 逐条裁决</h2>
              <p>{conf.pointName}（{conf.pointId}）· 第 {index + 1} / {total} 条 · 两条记录来自不同哨兵</p>
            </div>
          </div>
          <button type="button" className="icon-btn" onClick={() => setSync({ conflictGateOpen: false })} aria-label="稍后处理"><CloseIcon /></button>
        </header>

        <div className="cf-progress">
          {conflicts.map((c, i) => (
            <span key={c.clientId} className={cx('cf-dot', i === 0 && 'is-current')} title={c.conflict?.pointName} />
          ))}
        </div>

        {error && <div className="cf-error">裁决回写失败：{error}</div>}

        <div className="cf-compare">
          <SideCard title="我方打卡" rec={incoming || current} accent="local" photoSrc={localPhoto} isLocal />
          <div className="cf-vs"><span>VS</span></div>
          <SideCard title="对方打卡" rec={existing} accent="remote" photoSrc={remotePhoto} />
        </div>

        <p className="cf-hint">请核对两边的打卡时间、坐标与现场照片，选择保留其中一条，或把两条合并为一条（合并记录同时保留双方时间与照片引用）。选择后立即回写接口服务，值班员监控视图随之更新。</p>

        <footer className="cf-actions">
          <button type="button" className="btn btn-danger-ghost" disabled={!!busy} onClick={() => decide('keep_remote')}>
            {busy === 'keep_remote' ? '回写中…' : <><CheckIcon width={18} height={18} />保留对方（{existing?.sentinelName}）</>}
          </button>
          <button type="button" className="btn btn-merge" disabled={!!busy} onClick={() => decide('merge')}>
            {busy === 'merge' ? '回写中…' : <><MergeIcon width={18} height={18} />合并成一条</>}
          </button>
          <button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => decide('keep_local')}>
            {busy === 'keep_local' ? '回写中…' : <><CheckIcon width={18} height={18} />保留我方（{current.sentinelName || incoming?.sentinelName}）</>}
          </button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
