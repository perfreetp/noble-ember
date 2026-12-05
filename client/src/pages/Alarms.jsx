import { useCallback, useEffect, useState } from 'react';
import Sheet from '../components/Sheet.jsx';
import { useAuth, useSync } from '../store.js';
import { api } from '../lib/api.js';
import { enqueueOutbox } from '../lib/sync.js';
import { useOutbox } from '../lib/useQueue.js';
import { queueBus } from '../lib/idb.js';
import { fmtDateTime, timeAgo, cx, uid } from '../lib/util.js';
import {
  BellIcon, AlertIcon, PinIcon, CheckIcon, ClockIcon, PenIcon, CloseIcon,
} from '../components/icons.jsx';

const TYPES = ['周界越界', '设备故障', '可疑人员', '消防隐患', '其他事件'];
const LEVELS = [
  { k: 'high', t: '紧急', cls: 'level-high' },
  { k: 'medium', t: '一般', cls: 'level-medium' },
  { k: 'low', t: '提示', cls: 'level-low' },
];
const STATUS = {
  open: { t: '待处置', cls: 'st-open' },
  processing: { t: '处置中', cls: 'st-processing' },
  resolved: { t: '已处置', cls: 'st-resolved' },
};

export default function Alarms() {
  const user = useAuth((s) => s.user);
  const pushToast = useSync((s) => s.pushToast);
  const outbox = useOutbox();
  const [alarms, setAlarms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [resolveTarget, setResolveTarget] = useState(null);

  const load = useCallback(async () => {
    try {
      const data = await api.alarms();
      setAlarms(data.alarms || []);
    } catch {
      pushToast('报警列表加载失败（接口服务不可达），可继续上报，操作将进入本地发件箱', 'warn', 4200);
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    // outbox 回放完成后队列总线发出变更 → 重新拉取，反映回写结果
    const offBus = queueBus.subscribe(() => { load(); });
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); offBus(); };
  }, [load]);

  return (
    <div className="page alarms-page">
      <section className="card page-head-card">
        <div className="page-head-row">
          <div>
            <h2><BellIcon width={20} height={20} />报警处置</h2>
            <p>接收周界报警与设备事件，接单处置并回填结果；离线时操作进入发件箱自动补传。</p>
          </div>
          <button type="button" className="btn btn-primary" onClick={() => setFormOpen(true)}>
            <PenIcon width={17} height={17} />上报报警
          </button>
        </div>
        {outbox.length > 0 && (
          <div className="outbox-banner"><ClockIcon width={15} height={15} />有 {outbox.length} 条报警操作待联网同步（{outbox.map((o) => o.kind).join('、')}）</div>
        )}
        <div className="alarm-summary">
          <span className="mini-chip mini-missed">待处置 {alarms.filter((a) => a.status === 'open').length}</span>
          <span className="mini-chip mini-pending">处置中 {alarms.filter((a) => a.status === 'processing').length}</span>
          <span className="mini-chip mini-done">已处置 {alarms.filter((a) => a.status === 'resolved').length}</span>
        </div>
      </section>

      {loading ? (
        <div className="card empty-card">报警列表加载中…</div>
      ) : alarms.length === 0 ? (
        <div className="card empty-card"><BellIcon width={36} height={36} /><p>暂无报警事件</p></div>
      ) : (
        <div className="alarm-list">
          {alarms.map((a) => <AlarmCard key={a.id} alarm={a} me={user} onResolve={() => setResolveTarget(a)} pushToast={pushToast} />)}
        </div>
      )}

      <AlarmForm open={formOpen} onClose={() => setFormOpen(false)} user={user} pushToast={pushToast} />
      <ResolveSheet alarm={resolveTarget} onClose={() => setResolveTarget(null)} user={user} pushToast={pushToast} />
    </div>
  );
}

function AlarmCard({ alarm: a, me, onResolve, pushToast }) {
  const [busy, setBusy] = useState(false);
  const lv = LEVELS.find((l) => l.k === a.level) || LEVELS[1];
  const st = STATUS[a.status] || STATUS.open;

  const claim = async () => {
    setBusy(true);
    try {
      await enqueueOutbox('alarm_action', {
        id: a.id,
        body: { action: 'claim', userId: me?.id, userName: me?.name },
      });
      pushToast('已接单，处置操作将在联网后回写', 'success');
    } finally { setBusy(false); }
  };

  return (
    <article className={cx('card alarm-card', `alarm-level-${a.level}`)}>
      <div className="alarm-stripe" />
      <div className="alarm-body">
        <header className="alarm-head">
          <span className={cx('level-tag', lv.cls)}>{lv.t}</span>
          <h3>{a.type}</h3>
          <span className={cx('state-chip', st.cls)}>{st.t}</span>
        </header>
        <p className="alarm-loc"><PinIcon width={15} height={15} />{a.location || '未指定位置'}{a.pointId && !(a.location || '').includes(a.pointId) ? `（${a.pointId}）` : ''}</p>
        <p className="alarm-desc">{a.description}</p>
        <div className="alarm-meta">
          <span><ClockIcon width={13} height={13} />{timeAgo(a.createdAt)} · {fmtDateTime(a.createdAt, { withYear: true })}</span>
          <span>上报：{a.reporterName || '系统'}</span>
          {a.assigneeName && <span>处置：{a.assigneeName}</span>}
        </div>
        {a.result && (
          <div className="alarm-result"><CheckIcon width={15} height={15} /><div><strong>处置结果</strong><p>{a.result}</p></div></div>
        )}
        {a.status === 'open' && (
          <div className="alarm-actions">
            <button type="button" className="btn btn-primary btn-sm" onClick={claim} disabled={busy}>
              <CheckIcon width={16} height={16} />接单处置
            </button>
          </div>
        )}
        {a.status === 'processing' && (
          <div className="alarm-actions">
            <button type="button" className="btn btn-success btn-sm" onClick={onResolve} disabled={busy}>
              <PenIcon width={16} height={16} />提交处置结果
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function AlarmForm({ open, onClose, user, pushToast }) {
  const [type, setType] = useState(TYPES[0]);
  const [level, setLevel] = useState('high');
  const [location, setLocation] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) { setType(TYPES[0]); setLevel('high'); setLocation(''); setDescription(''); setErr(''); }
  }, [open]);

  const submit = async () => {
    if (!description.trim()) { setErr('请填写报警描述'); return; }
    setSubmitting(true);
    try {
      await enqueueOutbox('alarm_create', {
        clientId: uid('al-'),
        type, level, location: location.trim() || '营区',
        description: description.trim(),
        reporterId: user?.id, reporterName: user?.name,
      });
      pushToast('报警已上报；若当前离线将在联网后自动补传', 'success', 3800);
      onClose();
    } catch (e) {
      setErr(e.message || '上报失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="上报报警事件">
      <label className="form-field"><span>事件类型</span>
        <select value={type} onChange={(e) => setType(e.target.value)}>
          {TYPES.map((t) => <option key={t}>{t}</option>)}
        </select>
      </label>
      <div className="form-field"><span>紧急程度</span>
        <div className="seg-group">
          {LEVELS.map((l) => (
            <button key={l.k} type="button" className={cx('seg-btn', level === l.k && 'active', l.cls)} onClick={() => setLevel(l.k)}>{l.t}</button>
          ))}
        </div>
      </div>
      <label className="form-field"><span>发生位置</span>
        <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="例如：东北角楼 P03 / 东门哨位" maxLength={60} />
      </label>
      <label className="form-field"><span>情况描述</span>
        <textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="描述现象、已采取的措施、是否需要支援…" maxLength={500} />
      </label>
      {err && <div className="form-error"><AlertIcon width={16} height={16} />{err}</div>}
      <button type="button" className="btn btn-danger btn-block btn-lg" onClick={submit} disabled={submitting}>
        <BellIcon width={19} height={19} />{submitting ? '提交中…' : '提交报警'}
      </button>
    </Sheet>
  );
}

function ResolveSheet({ alarm, onClose, user, pushToast }) {
  const [result, setResult] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (alarm) { setResult(''); setErr(''); } }, [alarm]);

  const submit = async () => {
    if (!result.trim()) { setErr('请填写处置结果'); return; }
    setSubmitting(true);
    try {
      await enqueueOutbox('alarm_action', {
        id: alarm.id,
        body: { action: 'resolve', userId: user?.id, userName: user?.name, result: result.trim() },
      });
      pushToast('处置结果已提交，联网后回写服务端', 'success');
      onClose();
    } catch (e) {
      setErr(e.message || '提交失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet open={!!alarm} onClose={onClose} title={`处置报警 · ${alarm?.type || ''}`}>
      {alarm && (
        <div className="resolve-context">
          <p><PinIcon width={15} height={15} />{alarm.location} · {timeAgo(alarm.createdAt)}</p>
          <p className="resolve-desc">{alarm.description}</p>
          <p className="resolve-assignee">接单：{alarm.assigneeName || user?.name}</p>
        </div>
      )}
      <label className="form-field"><span>处置经过与结果</span>
        <textarea rows={5} value={result} onChange={(e) => setResult(e.target.value)} placeholder="例如：到场核查为野猫触发对射，已复位设备并加强该段巡查…" maxLength={500} />
      </label>
      {err && <div className="form-error"><AlertIcon width={16} height={16} />{err}</div>}
      <div className="sheet-actions-row">
        <button type="button" className="btn btn-ghost" onClick={onClose}><CloseIcon width={17} height={17} />取消</button>
        <button type="button" className="btn btn-success" onClick={submit} disabled={submitting}><CheckIcon width={18} height={18} />{submitting ? '提交中…' : '完成处置'}</button>
      </div>
    </Sheet>
  );
}
