import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { useAuth } from './context/AuthContext';
import { session } from './lib/session';
import AppLayout from './components/AppLayout';
import LoginPage from './pages/LoginPage';
import PatientsPage from './pages/PatientsPage';
import CheckinPage from './pages/CheckinPage';

function RequireAuth({ children }) {
  const { isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  // 刷新失败 / 其他页签退出或换号导致会话被清除时，统一跳登录并带回跳地址
  useEffect(() => {
    return session.subscribe((evt) => {
      if (!session.isAuthenticated() &&
          ['logout', 'refresh-failed', 'external-clear', 'switch'].includes(evt.reason)) {
        navigate('/login', {
          replace: true,
          state: { from: location.pathname + location.search, reason: evt.reason },
        });
      }
    });
  }, [navigate, location.pathname, location.search]);

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  }
  return children;
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route
        path="/"
        element={(
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        )}
      >
        <Route index element={<Navigate to="/patients" replace />} />
        <Route path="patients" element={<PatientsPage />} />
        <Route path="checkin" element={<CheckinPage />} />
        <Route path="checkin/:patientId" element={<CheckinPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/patients" replace />} />
    </Routes>
  );
}
