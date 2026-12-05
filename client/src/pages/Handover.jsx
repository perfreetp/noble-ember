import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth, useSync } from '../store.js';
import { api } from '../lib/api.js';
import { enqueueOutbox } from '../lib/sync.js';
import { useQueue } from '../lib/useQueue.js';
import { PhotoImg } from '../components/PhotoImg.jsx';
import { fmtDateTime, timeAgo, cx, uid } from '../lib/util.js';
import { HandoverIcon, CheckIcon, PenIcon, ClockIcon, UserIcon, RefreshIcon } from '../components/icons.jsx';

const DEFAULT_EQUIPMENT = [
  { name: '对讲机', qty: 2, ok: true },
  { name: '巡更棒/终端', qty: 1, ok: true },
  { name: '强光手电', qty: 2, ok: true },
  { name: '防暴叉', qty: 1, ok: true },
  { name: '钥匙/门禁卡', qty: 1, ok: true },
];

export default function Handover() {
  const user = useAuth((s) => s.user);
  const pushToast = useSync((s) => s.pushToast);
  const queue = useQueue();

  const [users, setUsers] = useState([]);
  const [shift, setShift] = useState(null);
  const [handovers, setHandovers] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(true);

  const [toId, setToId] = useState('');
  const [equipment, setEquipment] = useState(DEFAULT_EQUIPMENT);
  const [issues, setIssues] = useState('');
  const [summary, setSummary] = useState('');
  const [signature, setSignature] = useState(null); // dataURL
  const [hasInk, setHasInk] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  const canvasRef = useRef(null);
  const drawing = useRef(false);

  // 本人当前班次的巡更统计（来自本地队列，切页不丢）
  const myStats = useMemo(() => {
    const mine = queue.filter((i) => i.sentinelId === user?.id && (!shift?.id || i.shiftId === shift.id));
    const points = new Set(mine.map((i) => i.pointId));
    const done = mine.filter((i) => i.status === 'done').length;
    const pending = mine.filter((i) => ['queued', 'failed', 'syncing'].includes(i.status)).length;
    const conflicts = mine.filter((i) => i.status === 'conflict').length;
    return { visited: points.size, done, pending, conflicts };
  }, [queue, user, shift]);

  const loadHistory = useCallback(async (shiftId) => {
    setLoadingHistory(true);
    try {
      const data = await api.handovers(shiftId || undefined);
      setHandovers(data.handovers || []);
    } catch {
      setHandovers([]);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    api.users().then((list) => {
      const sentinels = (list || []).filter((u) => u.role === 'sentinel' && u.id !== user?.id);
      setUsers(sentinels);
      setToId((prev) => prev || sentinels[0]?.id || 'S003');
    }).catch(() => setUsers([
      { id: 'S002', name: '李军' }, { id: 'S003', name: '陈晨' },
    ].filter((u) => u.id !== user?.id)));
    api.currentShift().then((d) => { setShift(d.shift); loadHistory(d.shift.id); }).catch(() => loadHistory());
  }, [user, loadHistory]);

  // 签名板初始化
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    ctx.lineWidth = 2.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0f2a3d';
    const pos = (e) => {
      const rect = canvas.getBoundingClientRect();
      const scaleX = canvas.width / rect.width;
      const scaleY = canvas.height / rect.height;
      const t = e.touches ? e.touches[0] : e;
      return { x: (t.clientX - rect.left) * scaleX, y: (t.clientY - rect.top) * scaleY };
    };
    const start = (e) => { e.preventDefault(); drawing.current = true; const p = pos(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); };
    const move = (e) => { if (!drawing.current) return; e.preventDefault(); const p = pos(e); ctx.lineTo(p.x, p.y); ctx.stroke(); setHasInk(true); };
    const end = () => { drawing.current = false; if (hasInk) setSignature(canvas.toDataURL('image/png')); };
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    return () => {
      canvas.removeEventListener('mousedown', start);
      canvas.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      canvas.removeEventListener('touchstart', start);
      canvas.removeEventListener('touchmove', move);
      canvas.removeEventListener('touchend', end);
    };
  }, [hasInk]);

  const clearSig = () => {
    const canvas = canvasRef.current;
    canvas?.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
    setHasInk(false);
    setSignature(null);
  };

  const toggleEquip = (idx, key) => {
    setEquipment((list) => list.map((it, i) => (i === idx ? { ...it, [key]: !it[key] } : it)));
  };

  const submit = async () => {
    setErr('');
    if (!toId) { setErr('请选择接班人'); return; }
    if (!hasInk || !signature) { setErr('请在签名区手写签名'); return; }
    const to = users.find((u) => u.id === toId);
    setSubmitting(true);
    try {
      await enqueueOutbox('handover_create', {
        clientId: uid('ho-'),
        shiftId: shift?.id || null,
        fromId: user?.id, fromName: user?.name,
        toId, toName: to?.name || toId,
        equipment, issues: issues.trim(), summary: summary.trim(),
        stats: { total: 12, visited: myStats.visited, done: myStats.done, pending: myStats.pending, conflicts: myStats.conflicts },
        signatureDataUrl: signature,
      });
      pushToast('交接班单已提交；离线时存入发件箱，联网自动补传', 'success', 4000);
      setIssues(''); setSummary(''); setEquipment(DEFAULT_EQUIPMENT); clearSig();
      setTimeout(() => loadHistory(shift?.id), 1500);
    } catch (e) {
      setErr(e.message || '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="page handover-page">
      <section className="card page-head-card">
        <div className="page-head-row">
          <div>
            <h2><HandoverIcon width={20} height={20} />交接班</h2>
            <p>交接班次巡更情况、装备与遗留问题，双方确认签名后归档。</p>
          </div>
          <span className="shift-badge is-online">{shift?.title || '当前班次'}</span>
        </div>
        <div className="handover-stats">
          <div><b>{myStats.visited}/12</b><span>已巡点位</span></div>
          <div><b className="ok-text">{myStats.done}</b><span>同步完成</span></div>
          <div><b className={myStats.pending ? 'warn-text' : ''}>{myStats.pending}</b><span>未同步</span></div>
          <div><b className={myStats.conflicts ? 'danger-text' : ''}>{myStats.conflicts}</b><span>待裁决冲突</span></div>
        </div>
      </section>

      <section className="card form-card">
        <h3 className="form-section-title"><UserIcon width={18} height={18} />交接双方</h3>
        <div className="handover-people">
          <div className="person-box">
            <span className="person-role">交班人（当前登录）</span>
            <strong>{user?.name} <em>{user?.id}</em></strong>
            <small>{user?.team}</small>
          </div>
          <span className="handover-arrow">→</span>
          <div className="person-box person-to">
            <span className="person-role">接班人</span>
            <div className="successor-list">
              {users.map((u) => (
                <button key={u.id} type="button" className={cx('successor-chip', toId === u.id && 'active')} onClick={() => setToId(u.id)}>
                  {u.name} <em>{u.id}</em>
                </button>
              ))}
            </div>
          </div>
        </div>

        <h3 className="form-section-title"><CheckIcon width={18} height={18} />装备清点</h3>
        <div className="equip-grid">
          {equipment.map((it, i) => (
            <label key={it.name} className={cx('equip-item', !it.ok && 'is-missing')}>
              <input type="checkbox" checked={it.ok} onChange={() => toggleEquip(i, 'ok')} />
              <span className="equip-name">{it.name}</span>
              <input
                className="equip-qty"
                type="number" min={1} max={99} value={it.qty}
                onChange={(e) => setEquipment((list) => list.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Number(e.target.value) || 1) } : x)))}
                aria-label={`${it.name}数量`}
              />
              <span className={cx('equip-state', it.ok ? 'ok' : 'missing')}>{it.ok ? '齐全' : '缺失'}</span>
            </label>
          ))}
        </div>

        <label className="form-field"><span>巡更与警情交接说明</span>
          <textarea rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} placeholder="本班巡更完成情况、报警处置进展、设备状态等…" maxLength={500} />
        </label>
        <label className="form-field"><span>遗留问题 / 待办</span>
          <textarea rows={3} value={issues} onChange={(e) => setIssues(e.target.value)} placeholder="例如：P08 摄像头待维修、东北角红外对射偶有误报…" maxLength={500} />
        </label>

        <div className="form-field">
          <span>交班人手写签名</span>
          <div className="sig-wrap">
            <canvas ref={canvasRef} width={640} height={170} className="sig-canvas" />
            {!hasInk && <div className="sig-placeholder"><PenIcon width={22} height={22} />在此签名</div>}
            <button type="button" className="sig-clear" onClick={clearSig}><RefreshIcon width={14} height={14} />清除</button>
          </div>
        </div>

        {err && <div className="form-error">{err}</div>}
        <button type="button" className="btn btn-primary btn-block btn-lg" onClick={submit} disabled={submitting}>
          <HandoverIcon width={20} height={20} />{submitting ? '正在提交交接单…' : '确认交接并提交'}
        </button>
        <p className="ci-tip">交接单与签名先存本地发件箱，联网后自动推送到接口服务并归档到 SQLite。</p>
      </section>

      <section className="card history-card">
        <div className="card-title-row">
          <h3><ClockIcon width={18} height={18} />交接班记录</h3>
          <button type="button" className="link-btn" onClick={() => loadHistory(shift?.id)}>刷新</button>
        </div>
        {loadingHistory ? <div className="empty-card">加载中…</div>
          : handovers.length === 0 ? <div className="empty-card">暂无交接记录</div>
            : (
              <div className="ho-list">
                {handovers.map((h) => (
                  <article key={h.id} className="ho-card">
                    <header className="ho-head">
                      <strong>{h.fromName} <span className="ho-arrow">→</span> {h.toName}</strong>
                      <time>{fmtDateTime(h.createdAt, { withYear: true })}</time>
                    </header>
                    {h.stats && (
                      <div className="ho-stats">
                        <span>巡更 {h.stats.visited ?? h.stats.done ?? '—'}/{h.stats.total || 12}</span>
                        <span>同步 {h.stats.done ?? '—'}</span>
                        <span className={h.stats.conflicts ? 'danger-text' : ''}>冲突 {h.stats.conflicts || 0}</span>
                      </div>
                    )}
                    {Array.isArray(h.equipment) && h.equipment.length > 0 && (
                      <div className="ho-equip">
                        {h.equipment.map((e, i) => (
                          <span key={i} className={cx('equip-chip', !e.ok && 'missing')}>{e.name}×{e.qty} {e.ok ? '✓' : '✗'}</span>
                        ))}
                      </div>
                    )}
                    {h.summary && <p className="ho-text"><b>交接：</b>{h.summary}</p>}
                    {h.issues && <p className="ho-text ho-issues"><b>遗留：</b>{h.issues}</p>}
                    {h.signatureUrl && (
                      <div className="ho-sig">
                        <span>签名：{h.fromName}</span>
                        <PhotoImg src={h.signatureUrl} alt="交班签名" className="ho-sig-img" />
                      </div>
                    )}
                    <div className="ho-timeago">{timeAgo(h.createdAt)}</div>
                  </article>
                ))}
              </div>
            )}
      </section>
    </div>
  );
}
