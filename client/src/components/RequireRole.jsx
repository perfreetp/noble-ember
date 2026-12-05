import { Navigate } from 'react-router-dom';
import { useAuth } from '../store.js';

/** 登录态 + 角色路由守卫：哨兵进业务壳，值班员进监控大屏 */
export default function RequireRole({ role, children }) {
  const user = useAuth((s) => s.user);
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) {
    return <Navigate to={user.role === 'duty' ? '/monitor' : '/patrol'} replace />;
  }
  return children;
}
