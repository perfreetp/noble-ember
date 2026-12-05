import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { ConfigProvider, Segmented, Switch, Tag, Tooltip } from 'antd';
import {
  DashboardOutlined, AlertOutlined, EnvironmentOutlined, CheckCircleOutlined,
  CloudOutlined, CloudSyncOutlined, DisconnectOutlined,
} from '@ant-design/icons';
import { THEME_DEFS, THEME_KEYS, THEME_LABELS, applyCssVars } from './theme';
import { isForceOffline, isOnline, setForceOffline } from './api';
import { startQueueSyncListener } from './offlineQueue';
import Overview from './pages/Overview';
import Hazards from './pages/Hazards';
import Points from './pages/Points';
import Checkins from './pages/Checkins';

const ThemeCtx = createContext({ theme: 'light', setTheme: () => {} });
export const useTheme = () => useContext(ThemeCtx);

const NAV = [
  { path: '/overview', label: '巡护总览', icon: <DashboardOutlined /> },
  { path: '/hazards', label: '隐患台账', icon: <AlertOutlined /> },
  { path: '/points', label: '巡护点位', icon: <EnvironmentOutlined /> },
  { path: '/checkins', label: '巡护打卡', icon: <CheckCircleOutlined /> },
];

const TITLES = Object.fromEntries(NAV.map((n) => [n.path, n.label]));

function NetIndicator() {
  const [online, setOnline] = useState(isOnline());
  useEffect(() => {
    const update = () => setOnline(isOnline());
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    window.addEventListener('patrol:netchange', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
      window.removeEventListener('patrol:netchange', update);
    };
  }, []);
  return online
    ? <Tag icon={<CloudSyncOutlined />} color="success">在线</Tag>
    : <Tag icon={<DisconnectOutlined />} color="warning">离线</Tag>;
}

export default function App() {
  const [theme, setThemeState] = useState(() => {
    try { return localStorage.getItem('patrol.theme') || 'light'; } catch { return 'light'; }
  });
  const [forceOffline, setForce] = useState(isForceOffline());
  const location = useLocation();

  const setTheme = (t) => {
    setThemeState(t);
    try { localStorage.setItem('patrol.theme', t); } catch {}
    applyCssVars(t);
  };
  useEffect(() => { applyCssVars(theme); }, []); // 首屏同步 CSS 变量
  useEffect(() => startQueueSyncListener(), []);

  const themeDef = THEME_DEFS[theme];
  const ctx = useMemo(() => ({ theme, setTheme }), [theme]);
  const title = TITLES[location.pathname] || '巡护总览';

  return (
    <ThemeCtx.Provider value={ctx}>
      <ConfigProvider
        locale={undefined}
        theme={{ algorithm: themeDef.algorithm, token: themeDef.token }}
      >
        <div className="app-shell">
          {/* 侧边导航:平板/桌面显示,手机隐藏 */}
          <aside className="app-sider">
            <div className="brand">保护区巡护<br />记录系统</div>
            <nav className="nav">
              {NAV.map((n) => (
                <NavLink key={n.path} to={n.path} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
                  {n.icon}<span className="nav-text">{n.label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="sider-footer">
              <Segmented
                size="small"
                value={theme}
                onChange={setTheme}
                options={THEME_KEYS.map((k) => ({ value: k, label: THEME_LABELS[k] }))}
              />
            </div>
          </aside>

          <div className="app-main">
            <header className="app-header">
              <span className="page-title">{title}</span>
              <NetIndicator />
              <Tooltip title="模拟断网:验证离线打卡与补传">
                <span className="muted" style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <CloudOutlined />断网模拟
                  <Switch
                    size="small"
                    checked={forceOffline}
                    onChange={(v) => { setForce(v); setForceOffline(v); }}
                  />
                </span>
              </Tooltip>
              <Segmented
                className="theme-switch-mobile"
                size="small"
                value={theme}
                onChange={setTheme}
                options={THEME_KEYS.map((k) => ({ value: k, label: THEME_LABELS[k] }))}
              />
            </header>

            <main className="app-content">
              <Routes>
                <Route path="/" element={<Navigate to="/overview" replace />} />
                <Route path="/overview" element={<Overview />} />
                <Route path="/hazards" element={<Hazards />} />
                <Route path="/points" element={<Points />} />
                <Route path="/checkins" element={<Checkins />} />
              </Routes>
            </main>
          </div>

          {/* 底部导航:仅手机显示 */}
          <nav className="app-bottom-nav">
            <div className="items">
              {NAV.map((n) => (
                <NavLink key={n.path} to={n.path} className={({ isActive }) => 'nav-item' + (isActive ? ' active' : '')}>
                  {n.icon}
                  <span>{n.label}</span>
                </NavLink>
              ))}
            </div>
          </nav>
        </div>
      </ConfigProvider>
    </ThemeCtx.Provider>
  );
}
