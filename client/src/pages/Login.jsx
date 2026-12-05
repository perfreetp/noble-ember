import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../store.js';
import { APP_VERSION, CACHE_SCHEMA } from '../lib/version-check.js';
import { ShieldIcon, UserIcon, ChevronRightIcon } from '../components/icons.jsx';
import { cx } from '../lib/util.js';

const FALLBACK_USERS = [
  { id: 'S001', name: '王强', role: 'sentinel', team: '白班巡更一组', title: '上等兵 · 哨兵', code: '1234' },
  { id: 'S002', name: '李军', role: 'sentinel', team: '白班巡更二组', title: '下士 · 哨兵', code: '1234' },
  { id: 'S003', name: '陈晨', role: 'sentinel', team: '夜班巡更组', title: '列兵 · 哨兵', code: '1234' },
  { id: 'D001', name: '赵磊', role: 'duty', team: '值班室', title: '值班员', code: '1234' },
];

export default function Login() {
  const navigate = useNavigate();
  const authUser = useAuth((s) => s.user);
  const login = useAuth((s) => s.login);
  const [users, setUsers] = useState(FALLBACK_USERS);
  const [selectedId, setSelectedId] = useState('S001');
  const [code, setCode] = useState('1234');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (authUser) navigate(authUser.role === 'duty' ? '/monitor' : '/patrol', { replace: true });
  }, [authUser, navigate]);

  useEffect(() => {
    api.users().then((list) => { if (Array.isArray(list) && list.length) setUsers(list); }).catch(() => {});
    // 演示/自动化快捷登录：/?as=S001
    const as = new URLSearchParams(window.location.search).get('as');
    if (as && FALLBACK_USERS.some((u) => u.id === as)) {
      setSelectedId(as);
      doLogin(as, '1234', true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selected = useMemo(() => users.find((u) => u.id === selectedId) || users[0], [users, selectedId]);

  async function doLogin(userId, pass, silent = false) {
    setBusy(true);
    setError('');
    try {
      const res = await api.login(userId, pass);
      login(res.user, res.token);
      navigate(res.user.role === 'duty' ? '/monitor' : '/patrol', { replace: true });
    } catch (e) {
      if (!silent) setError(e.message || '登录失败，请确认本地接口服务已启动（npm start）');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-bg-grid" />
      <div className="login-card">
        <div className="login-brand">
          <span className="login-logo"><ShieldIcon width={40} height={40} /></span>
          <h1>营区周界巡更</h1>
          <p>周界围墙 · 要害部位 · 离线打卡 · 冲突裁决</p>
        </div>

        <div className="login-section-label">选择当前哨兵 / 值班员身份</div>
        <div className="user-pick-list">
          {users.map((u) => (
            <button
              key={u.id}
              type="button"
              className={cx('user-pick', selectedId === u.id && 'selected', u.role === 'duty' && 'is-duty')}
              onClick={() => setSelectedId(u.id)}
            >
              <span className="user-avatar">{u.name.slice(0, 1)}</span>
              <span className="user-pick-info">
                <strong>{u.name} <em className="user-id">{u.id}</em></strong>
                <small>{u.title || u.team}{u.role === 'duty' ? ' · 监控视图' : ` · ${u.team}`}</small>
              </span>
              <span className="user-pick-radio">{selectedId === u.id && <ChevronRightIcon width={18} height={18} />}</span>
            </button>
          ))}
        </div>

        <form onSubmit={(e) => { e.preventDefault(); if (!busy && code) doLogin(selectedId, code); }}>
          <label className="login-code">
            <span>访问口令</span>
            <input
              type="password"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="演示口令 1234"
              maxLength={8}
            />
          </label>
          {error && <div className="login-error">{error}</div>}

          <button
            type="submit"
            className="btn btn-primary btn-block login-submit"
            disabled={busy || !code}
          >
            {busy ? '正在登录…' : `以 ${selected?.name || ''} 身份进入`}
          </button>
        </form>

        <div className="login-hint">
          <UserIcon width={15} height={15} />
          演示账号口令均为 <b>1234</b>；值班员赵磊（D001）登录后进入监控大屏
        </div>
        <div className="login-version">应用 v{APP_VERSION} · 本地缓存 schema v{CACHE_SCHEMA} · IndexedDB + Workbox</div>
      </div>
    </div>
  );
}
