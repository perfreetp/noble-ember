import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import CampMap from '../components/CampMap.jsx';
import Sheet from '../components/Sheet.jsx';
import { PhotoImg } from '../components/PhotoImg.jsx';
import { useAuth } from '../store.js';
import { api } from '../lib/api.js';
import { idb } from '../lib/idb.js';
import { useNow } from '../lib/useQueue.js';
import { fmtDateTime, fmtTime, overdueMin, cx } from '../lib/util.js';
import {
  ShieldIcon, LogoutIcon, RefreshIcon, AlertIcon, CheckIcon, ClockIcon,
  MapIcon, EyeIcon, PinIcon, UserIcon,
} from '../components/icons.jsx';

/** 值班员在另一台设备上看到的视图：仅同步完成（裁决生效）的轨迹与漏打点位 */
export default function Monitor() {
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();
  const now = useNow(15000);

  const [mon, setMon] = useState(null);
  const [loading, setLoading] = useState(true);
  const [offlineCached, setOfflineCached] = useState(false);
  const [selectedPointId, setSelectedPointId] = useState(null);
  const [selectedRec, setSelectedRec] = useState(null);
  const [spinning, setSpinning] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setSpinning(true);
    try {
      const data = await api.monitor('current');
      setMon(data);
      setOfflineCached(false);
      await idb.kvSet('monitor-cache', data);
    } catch {
      const cached = await idb.kvGet('monitor-cache');
      if (cached) { setMon(cached); setOfflineCached(true); }
    } finally {
      setLoading(false);
      setSpinning(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(() => load(), 15000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); };
  }, [load]);

  /** 客户端按当前时间重算点位状态，漏打超过 15 分钟一律标红 */
  const livePoints = useMemo(() => (mon?.points || []).map((p) => {
    if (p.checkin) return { ...p, liveState: 'done' };
    const t = new Date(p.scheduledAt).getTime();
    if (now > t + 15 * 60000) return { ...p, liveState: 'missed' };
    if (now >= t) return { ...p, liveState: 'due' };
    return { ...p, liveState: 'upcoming' };
  }), [mon, now]);

  const stateMap = useMemo(() => Object.fromEntries(livePoints.map((p) => [p.id, p.liveState])), [livePoints]);
  const missed = livePoints.filter((p) => p.liveState === 'missed');
  const selectedPoint = livePoints.find((p) => p.id === selectedPointId) || null;

  return (
    <div className="monitor-page">
      <header className="monitor-topbar">
        <div className="monitor-brand">
          <span className="brand-mark"><ShieldIcon width={24} height={24} /></span>
          <div>
            <h1>值班室 · 巡更监控</h1>
            <p>{mon?.shift?.title || '当前班次'} {mon?.shift?.dateKey ? `· ${mon.shift.dateKey}` : ''}
              {offlineCached && <em className="cache-note">（接口不可达，显示本机缓存）</em>}
            </p>
          </div>
        </div>
        <div className="monitor-top-right">
          <span className="monitor-clock">{new Date(now).toLocaleTimeString('zh-CN', { hour12: false })}</span>
          <button type="button" className="btn btn-ghost btn-sm monitor-refresh" onClick={() => load(true)}>
            <RefreshIcon width={16} height={16} className={spinning ? 'spin' : ''} />刷新
          </button>
          <span className="monitor-user"><UserIcon width={17} height={17} />{user?.name}（值班员）</span>
          <button type="button" className="icon-btn" title="退出登录" onClick={() => { logout(); navigate('/login', { replace: true }); }}>
            <LogoutIcon width={20} height={20} />
          </button>
        </div>
      </header>

      <main className="monitor-main">
        <section className="stat-grid">
          <StatCard icon={<MapIcon width={22} height={22} />} label="应巡点位" value={mon?.stats?.total ?? '—'} tone="neutral" />
          <StatCard icon={<CheckIcon width={22} height={22} />} label="同步完成" value={mon?.stats?.done ?? '—'} tone="ok" sub="裁决生效记录" />
          <StatCard icon={<AlertIcon width={22} height={22} />} label="漏打（超15分钟）" value={missed.length} tone="danger" pulse={missed.length > 0} />
          <StatCard icon={<EyeIcon width={22} height={22} />} label="轨迹记录" value={mon?.stats?.syncedRecords ?? '—'} tone="info" />
          <StatCard icon={<UserIcon width={22} height={22} />} label="在岗哨兵" value={mon?.stats?.sentinels?.length ?? 0} tone="neutral" sub={(mon?.stats?.sentinels || []).map((s) => s.name).join('、') || '暂无同步'} />
        </section>

        <div className="monitor-grid">
          <section className="card monitor-map-card">
            <div className="card-title-row">
              <h3><MapIcon width={18} height={18} />巡更轨迹与点位状态</h3>
              <span className="card-sub">绿线为已同步轨迹 · 红点为漏打</span>
            </div>
            {loading && !mon ? <div className="map-skeleton">监控数据加载中…</div> : (
              <CampMap
                points={livePoints}
                states={stateMap}
                trajectory={mon?.trajectory || []}
                selectedId={selectedPointId}
                onSelect={setSelectedPointId}
                height={460}
              />
            )}
            <p className="monitor-legend-note">仅展示哨兵设备已同步、且冲突裁决完成的记录；未同步队列与未裁决冲突对值班员不可见。</p>
          </section>

          <aside className="monitor-side">
            <section className={cx('card missed-card', missed.length === 0 && 'all-good')}>
              <div className="missed-head">
                <AlertIcon width={20} height={20} />
                <h3>漏打点位</h3>
                <b className="missed-count">{missed.length}</b>
              </div>
              {missed.length === 0 ? (
                <div className="missed-empty"><CheckIcon width={30} height={30} /><p>暂无漏打，全部点位按时打卡</p></div>
              ) : (
                <ul className="missed-list">
                  {missed.map((p) => (
                    <li key={p.id}>
                      <button type="button" onClick={() => setSelectedPointId(p.id)}>
                        <span className="missed-num">{p.seq}</span>
                        <span className="missed-info">
                          <strong>{p.name}</strong>
                          <small>{p.category} · 计划 {fmtTime(p.scheduledAt).slice(0, 5)}</small>
                        </span>
                        <span className="missed-overdue">逾期 {overdueMin(p.scheduledAt, now)} 分钟</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card monitor-shift-card">
              <h3><ClockIcon width={18} height={18} />班次计划</h3>
              <p className="mon-shift-time">{mon?.shift ? `${fmtDateTime(mon.shift.startAt)} — ${fmtDateTime(mon.shift.endAt).slice(6)}` : '—'}</p>
              <div className="mon-progress">
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${mon?.stats?.total ? (mon.stats.done / mon.stats.total) * 100 : 0}%` }} />
                </div>
                <span>{mon?.stats?.done || 0}/{mon?.stats?.total || 12}</span>
              </div>
            </section>
          </aside>
        </div>

        <section className="card trajectory-card">
          <div className="card-title-row">
            <h3><PinIcon width={18} height={18} />已同步巡更轨迹（{mon?.trajectory?.length || 0}）</h3>
            <span className="card-sub">按打卡时间排序 · 点击照片/记录查看详情</span>
          </div>
          {!mon?.trajectory?.length ? (
            <div className="empty-card">暂无已同步打卡记录</div>
          ) : (
            <div className="trajectory-timeline">
              {[...mon.trajectory].reverse().map((c) => (
                <article key={c.id} className="traj-item">
                  <PhotoImg src={c.photoUrl} alt={`${c.sentinelName}在${c.pointName}的打卡照片`} className="traj-photo" />
                  <div className="traj-body">
                    <header>
                      <strong>{c.pointName}</strong>
                      {c.mergeInfo && <span className="chip chip-merge">合并记录</span>}
                      <span className="traj-time">{fmtDateTime(c.checkinAt, { withYear: true })} {fmtTime(c.checkinAt)}</span>
                    </header>
                    <p className="traj-meta">
                      <UserIcon width={14} height={14} />{c.sentinelName}（{c.sentinelId}）
                      <PinIcon width={14} height={14} />{Number(c.lat).toFixed(5)}, {Number(c.lng).toFixed(5)}
                      <span className={cx('geo-src', c.locationSource === 'gps' && 'is-gps')}>{c.locationSource === 'gps' ? 'GPS' : '坐标'}</span>
                    </p>
                    {c.note && <p className="traj-note">{c.note}</p>}
                    {c.mergeInfo && (
                      <p className="traj-merge">
                        合并自：{c.mergeInfo.incoming?.sentinelName}（{fmtTime(c.mergeInfo.incoming?.checkinAt)}）与
                        {c.mergeInfo.existing?.sentinelName}（{fmtTime(c.mergeInfo.existing?.checkinAt)}）
                      </p>
                    )}
                    <button type="button" className="link-btn" onClick={() => setSelectedRec(c)}><EyeIcon width={15} height={15} />查看记录与照片</button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* 点位详情 */}
      <Sheet open={!!selectedPoint} onClose={() => setSelectedPointId(null)} title={selectedPoint ? `${selectedPoint.seq} 号点位 · ${selectedPoint.name}` : ''}>
        {selectedPoint && (
          <div>
            <div className="ci-meta">
              <span className="chip chip-brand">{selectedPoint.category}</span>
              <span className="chip chip-muted">编号 {selectedPoint.code}</span>
              <span className={cx('state-chip', `state-${selectedPoint.liveState}`)}>
                {selectedPoint.liveState === 'done' ? '已打卡' : selectedPoint.liveState === 'missed' ? `漏打 · 逾期 ${overdueMin(selectedPoint.scheduledAt, now)} 分钟` : selectedPoint.liveState === 'due' ? '已到计划时间' : '未到计划时间'}
              </span>
            </div>
            <p className="sp-desc">{selectedPoint.desc}</p>
            <p className="mon-point-plan">计划打卡时间：{fmtDateTime(selectedPoint.scheduledAt, { withYear: true })}</p>
            {selectedPoint.checkin ? (
              <div className="mon-point-checkin">
                <p><UserIcon width={15} height={15} />{selectedPoint.checkin.sentinelName} 于 {fmtTime(selectedPoint.checkin.checkinAt)} 打卡</p>
                <PhotoImg src={selectedPoint.checkin.photoUrl} alt="点位打卡照片" className="mon-point-photo" />
              </div>
            ) : (
              <div className={cx('order-lock', selectedPoint.liveState === 'missed' && 'is-missed')}>
                <AlertIcon width={20} height={20} />
                <p>{selectedPoint.liveState === 'missed' ? '该点位已超过计划时间 15 分钟仍无同步打卡，已标红为漏打。' : '该点位尚未到打卡时间或暂无同步记录。'}</p>
              </div>
            )}
          </div>
        )}
      </Sheet>

      {/* 轨迹记录详情 */}
      <Sheet open={!!selectedRec} onClose={() => setSelectedRec(null)} title="巡更记录详情" wide>
        {selectedRec && (
          <div className="rec-detail">
            <PhotoImg src={selectedRec.photoUrl} alt="打卡现场照" className="rec-detail-photo" />
            <dl className="rec-detail-grid">
              <div><dt>点位</dt><dd>{selectedRec.pointName}（{selectedRec.pointId}）</dd></div>
              <div><dt>哨兵</dt><dd>{selectedRec.sentinelName}（{selectedRec.sentinelId}）</dd></div>
              <div><dt>打卡时间</dt><dd>{fmtDateTime(selectedRec.checkinAt, { withYear: true })} {fmtTime(selectedRec.checkinAt)}</dd></div>
              <div><dt>同步时间</dt><dd>{fmtDateTime(selectedRec.receivedAt, { withYear: true })}</dd></div>
              <div><dt>经纬度</dt><dd>{selectedRec.lat}, {selectedRec.lng}（{selectedRec.locationSource}）</dd></div>
              {selectedRec.note && <div className="rec-detail-note"><dt>备注</dt><dd>{selectedRec.note}</dd></div>}
              {selectedRec.mergeInfo && (
                <div className="rec-detail-note"><dt>合并来源</dt><dd>
                  {selectedRec.mergeInfo.incoming?.sentinelName} {fmtDateTime(selectedRec.mergeInfo.incoming?.checkinAt)}
                  ；{selectedRec.mergeInfo.existing?.sentinelName} {fmtDateTime(selectedRec.mergeInfo.existing?.checkinAt)}
                </dd></div>
              )}
            </dl>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function StatCard({ icon, label, value, tone, sub, pulse }) {
  return (
    <div className={cx('stat-card', `stat-${tone}`, pulse && 'stat-pulse')}>
      <span className="stat-icon">{icon}</span>
      <div className="stat-body">
        <strong>{value}</strong>
        <span>{label}</span>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}
