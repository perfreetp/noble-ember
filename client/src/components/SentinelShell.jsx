import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../store.js';
import { cx } from '../lib/util.js';
import SyncPill from './SyncPill.jsx';
import UpdateBanner from './UpdateBanner.jsx';
import ConflictGate from './ConflictGate.jsx';
import { ShieldIcon, PinIcon, BellIcon, HandoverIcon, LogoutIcon } from './icons.jsx';

const TABS = [
  { to: '/patrol', label: '巡更打卡', Icon: PinIcon, end: false },
  { to: '/alarms', label: '报警处置', Icon: BellIcon, end: false },
  { to: '/handover', label: '交接班', Icon: HandoverIcon, end: false },
];

/** 三个业务模块的统一入口壳：按需加载的页面通过 Outlet 渲染，共享登录态与哨兵身份 */
export default function SentinelShell() {
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const navigate = useNavigate();

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="brand-mark"><ShieldIcon width={22} height={22} /></span>
          <div className="brand-text">
            <strong>营区周界巡更</strong>
            <span>{user?.team || '哨兵'} · {user?.name}（{user?.id}）</span>
          </div>
        </div>
        <div className="topbar-right">
          <SyncPill />
          <button
            type="button"
            className="icon-btn logout-btn"
            title="退出登录"
            onClick={() => { logout(); navigate('/login', { replace: true }); }}
          >
            <LogoutIcon width={20} height={20} />
          </button>
        </div>
      </header>

      <UpdateBanner />

      <main className="app-main">
        <Outlet />
      </main>

      <nav className="bottom-nav" aria-label="业务模块">
        {TABS.map(({ to, label, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => cx('nav-item', isActive && 'active')}
          >
            <span className="nav-icon-wrap">
              <Icon width={24} height={24} />
            </span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <ConflictGate />
    </div>
  );
}
