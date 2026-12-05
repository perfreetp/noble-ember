import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CampMap from '../components/CampMap.jsx';
import CheckinSheet from './CheckinSheet.jsx';
import { PhotoImg } from '../components/PhotoImg.jsx';
import { useAuth, usePatrol, useSync } from '../store.js';
import { api } from '../lib/api.js';
import { idb } from '../lib/idb.js';
import { useQueue, useOutbox, useNow } from '../lib/useQueue.js';
import { flushQueue } from '../lib/sync.js';
import { fmtDateTime, fmtTime, timeAgo, overdueMin, cx } from '../lib/util.js';
import {
  PinIcon, SyncIcon, AlertIcon, CheckIcon, ClockIcon, ChevronRightIcon,
  CameraIcon, MapIcon, SignalOffIcon,
} from '../components/icons.jsx';

const STATE_TEXT = {
  done: '已打卡',
  queued: '待同步',
  syncing: '同步中',
  failed: '同步失败',
  conflict: '冲突待裁决',
  missed: '漏打',
  due: '已到计划时间',
  upcoming: '未到点',
};

function scheduleState(point, now) {
  const t = new Date(point.scheduledAt).getTime();
  if (now > t + 15 * 60000) return 'missed';
  if (now >= t) return 'due';
  return 'upcoming';
}

function hm(iso) {
  return fmtDateTime(iso).slice(6);
}

export default function Patrol() {
  const user = useAuth((s) => s.user);
  const selectedPointId = usePatrol((s) => s.selectedPointId);
  const setSelectedPoint = usePatrol((s) => s.setSelectedPoint);
  const geoMode = usePatrol((s) => s.geoMode);
  const setGeoMode = usePatrol((s) => s.setGeoMode);
  const syncState = useSync();
  const setSync = useSync((s) => s.set);
  const pushToast = useSync((s) => s.pushToast);

  const queue = useQueue();
  const outbox = useOutbox();
  const now = useNow(20000);
  const actionRef = useRef(null);

  const [shiftData, setShiftData] = useState(null);
  const [shiftNotice, setShiftNotice] = useState('');
  const [loadingShift, setLoadingShift] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);

  const loadShift = useCallback(async () => {
    setLoadingShift(true);
    try {
      const data = await api.currentShift();
      setShiftData(data);
      setShiftNotice('');
      await idb.kvSet('currentShift', data);
    } catch {
      const cached = await idb.kvGet('currentShift');
      if (cached) { setShiftData(cached); setShiftNotice('当前无法连接服务，正在显示本机缓存的班次计划'); }
      else setShiftNotice('无法加载班次计划，请确认本地接口服务已启动（npm start）');
    } finally {
      setLoadingShift(false);
    }
  }, []);

  useEffect(() => {
    loadShift();
    const onVis = () => { if (document.visibilityState === 'visible') loadShift(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, [loadShift]);

  const shift = shiftData?.shift || null;
  const points = useMemo(() => (shiftData?.points || []).slice().sort((a, b) => a.seq - b.seq), [shiftData]);

  /** 当前哨兵、当前班次的队列记录（按点位取最新一条） */
  const latestByPoint = useMemo(() => {
    const m = {};
    for (const it of queue) {
      if (user && it.sentinelId !== user.id) continue;
      if (shift && it.shiftId !== shift.id) continue;
      const ex = m[it.pointId];
      if (!ex || String(it.createdAt) > String(ex.createdAt)) m[it.pointId] = it;
    }
    return m;
  }, [queue, user, shift]);

  const stateByPoint = useMemo(() => {
    const m = {};
    for (const p of points) {
      const it = latestByPoint[p.id];
      if (it) {
        m[p.id] = it.status === 'done' ? 'done' : it.status === 'conflict' ? 'conflict' : 'queued';
      } else {
        m[p.id] = scheduleState(p, now);
      }
    }
    return m;
  }, [points, latestByPoint, now]);

  const nextPoint = useMemo(() => points.find((p) => !latestByPoint[p.id]) || null, [points, latestByPoint]);
  const selectedPoint = useMemo(() => points.find((p) => p.id === selectedPointId) || null, [points, selectedPointId]);

  // 首次进入 / 班次切换后，默认选中下一个该打卡的点位；用户手动选择不受影响（持久化）
  useEffect(() => {
    if (points.length && (!selectedPointId || !points.some((p) => p.id === selectedPointId))) {
      setSelectedPoint((nextPoint || points[0]).id);
    }
  }, [points, selectedPointId, nextPoint, setSelectedPoint]);

  const visitedCount = points.filter((p) => latestByPoint[p.id]).length;
  const doneCount = points.filter((p) => latestByPoint[p.id]?.status === 'done').length;
  const missedCount = points.filter((p) => stateByPoint[p.id] === 'missed').length;
  const conflictCount = Object.values(latestByPoint).filter((i) => i.status === 'conflict').length;

  const selectPoint = (id) => {
    setSelectedPoint(id);
    requestAnimationFrame(() => actionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }));
  };

  const handleSubmitted = (point) => {
    const after = points.find((p) => p.seq === point.seq + 1);
    setSelectedPoint(after ? after.id : point.id);
  };

  const selectedItem = selectedPoint ? latestByPoint[selectedPoint.id] : null;
  const selectedLocked = selectedPoint && nextPoint && selectedPoint.seq > nextPoint.seq && !selectedItem;

  return (
    <div className="page patrol-page">
      {/* 班次头卡 */}
      <section className="card shift-card">
        <div className="shift-head">
          <div>
            <h2>{shift?.title || '当前班次'}</h2>
            <p className="shift-date">{shift ? `${shift.dateKey} · ${fmtDateTime(shift.startAt)} ~ ${fmtDateTime(shift.endAt).slice(6)}` : '加载班次中…'}</p>
          </div>
          <span className={cx('shift-badge', syncState.online ? 'is-online' : 'is-offline')}>
            {syncState.online ? '服务在线' : '离线模式'}
          </span>
        </div>
        <div className="progress-row">
          <div className="progress-track"><div className="progress-fill" style={{ width: `${points.length ? (visitedCount / points.length) * 100 : 0}%` }} /></div>
          <span className="progress-text">已打卡 {visitedCount}/{points.length}</span>
        </div>
        <div className="shift-chips">
          <span className="mini-chip mini-done"><CheckIcon width={14} height={14} />同步完成 {doneCount}</span>
          <span className="mini-chip mini-pending"><SyncIcon width={14} height={14} />未同步 {syncState.pendingCount}</span>
          <span className="mini-chip mini-conflict"><AlertIcon width={14} height={14} />冲突 {syncState.conflictCount || conflictCount}</span>
          <span className={cx('mini-chip', missedCount ? 'mini-missed' : 'mini-muted')}><ClockIcon width={14} height={14} />漏打 {missedCount}</span>
          {outbox.length > 0 && <span className="mini-chip mini-pending">发件箱 {outbox.length}</span>}
        </div>
        {shiftNotice && <p className="shift-notice">{shiftNotice}</p>}
      </section>

      {/* 队列同步卡 */}
      <section className="card queue-card">
        <div className="queue-left">
          <span className={cx('queue-dot', syncState.syncing ? 'is-busy' : syncState.online ? 'is-ok' : 'is-off')} />
          <div>
            <strong>本地打卡队列</strong>
            <small>
              {syncState.syncing ? '正在推送队列…'
                : syncState.pendingCount > 0 ? `${syncState.pendingCount} 条记录待推送（含照片/时间/经纬度）`
                : syncState.lastSyncAt ? `队列已清空 · 上次同步 ${timeAgo(syncState.lastSyncAt)}`
                : '队列空闲，打卡后自动入队'}
            </small>
          </div>
        </div>
        <div className="queue-actions">
          <label className="geo-toggle" title="定位方式">
            <input type="checkbox" checked={geoMode === 'sim'} onChange={(e) => setGeoMode(e.target.checked ? 'sim' : 'auto')} />
            <span>{geoMode === 'sim' ? '模拟定位' : 'GPS 优先'}</span>
          </label>
          {syncState.conflictCount > 0 && (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setSync({ conflictGateOpen: true })}>
              <AlertIcon width={16} height={16} />处理冲突
            </button>
          )}
          <button type="button" className="btn btn-primary btn-sm" onClick={() => flushQueue({ manual: true })} disabled={syncState.syncing}>
            <SyncIcon width={16} height={16} className={syncState.syncing ? 'spin' : ''} />
            {syncState.syncing ? '同步中' : '立即同步'}
          </button>
        </div>
      </section>

      {/* 地图 */}
      <section className="card map-card-wrap">
        <div className="card-title-row">
          <h3><MapIcon width={18} height={18} />营区周界点位图</h3>
          <span className="card-sub">按班次生成 · 点击点位查看/打卡</span>
        </div>
        {loadingShift && !shiftData ? (
          <div className="map-skeleton">点位计划加载中…</div>
        ) : (
          <CampMap points={points} states={stateByPoint} trajectory={[]} selectedId={selectedPointId} onSelect={selectPoint} height={320} />
        )}
      </section>

      {/* 选中点位操作面板 */}
      {selectedPoint && (
        <section className="card selected-panel" ref={actionRef}>
          <div className="sp-head">
            <span className={cx('pt-num', `pt-state-${stateByPoint[selectedPoint.id]}`)}>{selectedPoint.seq}</span>
            <div className="sp-title">
              <h3>{selectedPoint.name}</h3>
              <p>{selectedPoint.category} · {selectedPoint.code} · 计划 {hm(selectedPoint.scheduledAt)}
                {stateByPoint[selectedPoint.id] === 'missed' && <em className="missed-tag">已超 15 分钟（逾期 {overdueMin(selectedPoint.scheduledAt, now)} 分钟）</em>}
              </p>
            </div>
            <span className={cx('state-chip', `state-${stateByPoint[selectedPoint.id]}`)}>
              {stateByPoint[selectedPoint.id] === 'missed' ? `漏打 ${overdueMin(selectedPoint.scheduledAt, now)} 分` : STATE_TEXT[stateByPoint[selectedPoint.id]]}
            </span>
          </div>
          <p className="sp-desc">{selectedPoint.desc}</p>

          {selectedItem ? (
            <SelectedRecord item={selectedItem} onOpenConflict={() => setSync({ conflictGateOpen: true })} onRetry={() => flushQueue({ manual: true })} />
          ) : selectedLocked ? (
            <div className="order-lock">
              <ClockIcon width={20} height={20} />
              <p>请按点位顺序打卡：下一点位是 <b>{nextPoint?.seq} 号 {nextPoint?.name}</b>，完成后即可打卡本点位。</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => nextPoint && selectPoint(nextPoint.id)}>前往下一点位 <ChevronRightIcon width={16} height={16} /></button>
            </div>
          ) : (
            <button type="button" className="btn btn-primary btn-block btn-lg" onClick={() => setSheetOpen(true)}>
              <CameraIcon width={20} height={20} />
              现场打卡 · {selectedPoint.name}
            </button>
          )}
        </section>
      )}

      {/* 点位顺序列表 */}
      <section className="card point-list-card">
        <div className="card-title-row">
          <h3><PinIcon width={18} height={18} />巡更点位顺序（{points.length}）</h3>
          <span className="card-sub">沿周界围墙与要害部位</span>
        </div>
        <ol className="point-list">
          {points.map((p) => {
            const it = latestByPoint[p.id];
            const st = stateByPoint[p.id];
            const active = p.id === selectedPointId;
            return (
              <li key={p.id}>
                <button type="button" className={cx('point-row', active && 'active')} onClick={() => selectPoint(p.id)}>
                  <span className={cx('pt-num', `pt-state-${st}`)}>{p.seq}</span>
                  <span className="point-main">
                    <span className="point-name">{p.name}
                      <em className="point-cat">{p.category}</em>
                    </span>
                    <span className="point-meta">
                      <ClockIcon width={13} height={13} />计划 {hm(p.scheduledAt)}
                      {it && <span className="point-time">· 实际 {fmtTime(it.checkinAt)}</span>}
                    </span>
                  </span>
                  <span className={cx('state-chip', `state-${st}`)}>
                    {st === 'missed' ? `漏打+${overdueMin(p.scheduledAt, now)}m` : STATE_TEXT[st]}
                  </span>
                  <ChevronRightIcon width={18} height={18} className="point-chev" />
                </button>
              </li>
            );
          })}
        </ol>
      </section>

      <CheckinSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        point={selectedPoint}
        shiftId={shift?.id}
        onSubmitted={handleSubmitted}
      />
    </div>
  );
}

/** 已打卡点位的记录回看（含本地队列状态、照片、冲突入口） */
function SelectedRecord({ item, onOpenConflict, onRetry }) {
  const status = item.status;
  const resolutionText = { keep_local: '已裁决：保留我方记录', keep_remote: '已裁决：保留对方记录', merge: '已裁决：合并为一条' };
  return (
    <div className={cx('sel-record', `sel-record-${status}`)}>
      <div className="sel-record-grid">
        <PhotoImg src={item.photoDataUrl} alt={`${item.pointName}打卡照片`} className="sel-photo" />
        <div className="sel-info">
          <div className="sel-time"><ClockIcon width={15} height={15} />{fmtDateTime(item.checkinAt, { withYear: true })} {fmtTime(item.checkinAt)}</div>
          <div className="sel-geo"><PinIcon width={14} height={14} />{Number(item.lat).toFixed(6)}, {Number(item.lng).toFixed(6)}
            <em className={cx('geo-src', item.locationSource === 'gps' && 'is-gps')}>{item.locationSource === 'gps' ? 'GPS' : '坐标兜底'}</em>
          </div>
          {item.note && <p className="sel-note">{item.note}</p>}
          <div className="sel-status-line">
            {status === 'done' && <span className="chip chip-ok"><CheckIcon width={13} height={13} />{resolutionText[item.resolution] || '已同步至服务端'}</span>}
            {status === 'conflict' && (
              <button type="button" className="btn btn-danger btn-sm" onClick={onOpenConflict}><AlertIcon width={15} height={15} />存在同点位冲突 · 去裁决</button>
            )}
            {(status === 'queued' || status === 'syncing') && <span className="chip chip-info"><SyncIcon width={13} height={13} className={status === 'syncing' ? 'spin' : ''} />{status === 'syncing' ? '正在推送…' : '保存在本地队列，待联网同步'}</span>}
            {status === 'failed' && (
              <button type="button" className="btn btn-warn btn-sm" onClick={onRetry}><SignalOffIcon width={15} height={15} />同步失败，点击重试</button>
            )}
          </div>
          {item.lastError && <p className="sel-error">{item.lastError}</p>}
        </div>
      </div>
    </div>
  );
}
