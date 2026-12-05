/**
 * 登录态 Context：
 * - 包装 session 存储，向组件暴露 user / login / logout；
 * - 订阅 session 的跨页签事件：另一页签退出或切换账号时，本页签 user 立即变化，
 *   路由守卫随之跳转登录页（无需轮询）。
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { session } from '../lib/session';
import { authApi } from '../lib/api';
import { eventLog } from '../lib/events';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => session.getUser());

  useEffect(() => {
    // 本页签登录/退出 + 其他页签广播/storage 事件都会走到这里
    const unsub = session.subscribe((evt) => {
      eventLog.log('auth:session-event', evt);
      setUser(session.getUser());
    });
    return unsub;
  }, []);

  const login = useCallback(async (username, password) => {
    const data = await authApi.login(username, password);
    session.setSession(data);
    setUser(data.user);
    return data.user;
  }, []);

  const logout = useCallback(async () => {
    const refreshToken = session.getRefreshToken();
    try {
      await authApi.logout(refreshToken);
    } finally {
      // 无论接口成败都清本地；clearSession 会广播给其他页签
      session.clearSession('logout');
      setUser(null);
    }
  }, []);

  const value = useMemo(() => ({
    user,
    isAuthenticated: Boolean(user),
    login,
    logout,
  }), [user, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth 必须在 AuthProvider 内使用');
  return ctx;
}
