import { lazy, Suspense, useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login.jsx';
import Monitor from './pages/Monitor.jsx';
import SentinelShell from './components/SentinelShell.jsx';
import RequireRole from './components/RequireRole.jsx';
import Toaster from './components/Toaster.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import { startSyncEngine } from './lib/sync.js';
import { checkServerVersion } from './lib/version-check.js';

// 三个业务模块 + 值班监控均按需加载（独立 chunk）
const Patrol = lazy(() => import('./pages/Patrol.jsx'));
const Alarms = lazy(() => import('./pages/Alarms.jsx'));
const Handover = lazy(() => import('./pages/Handover.jsx'));

function PageLoading() {
  return (
    <div className="page-loading">
      <span className="loading-ring" />
      <p>模块加载中…</p>
    </div>
  );
}

export default function App() {
  useEffect(() => {
    startSyncEngine();
    checkServerVersion();
    const t = setInterval(checkServerVersion, 5 * 60 * 1000);
    return () => clearInterval(t);
  }, []);

  return (
    <ErrorBoundary>
      <HashRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/monitor" element={<RequireRole role="duty"><Monitor /></RequireRole>} />
          <Route
            path="/"
            element={<RequireRole role="sentinel"><SentinelShell /></RequireRole>}
          >
            <Route index element={<Navigate to="/patrol" replace />} />
            <Route path="patrol" element={<Suspense fallback={<PageLoading />}><Patrol /></Suspense>} />
            <Route path="alarms" element={<Suspense fallback={<PageLoading />}><Alarms /></Suspense>} />
            <Route path="handover" element={<Suspense fallback={<PageLoading />}><Handover /></Suspense>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        <Toaster />
      </HashRouter>
    </ErrorBoundary>
  );
}
