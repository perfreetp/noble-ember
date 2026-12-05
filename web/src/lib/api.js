/**
 * 业务接口封装：所有调用经由 httpClient（自动带 token / 刷新 / 排队）。
 * queryKey 集中在这里声明，供查询缓存与失效复用。
 */
import { httpClient } from './httpClient';

export const queryKeys = {
  patients: 'patients',
  program: (patientId) => `program:${patientId}`,
};

export const authApi = {
  login(username, password) {
    return httpClient.post('/auth/login', { username, password }, { auth: false });
  },
  me() {
    return httpClient.get('/auth/me');
  },
  logout(refreshToken) {
    return httpClient.post('/auth/logout', { refreshToken }).catch((err) => {
      // 即使服务端注销失败（如已断网），本地登录态也要清掉
      if (!err.isNetwork) throw err;
    });
  },
};

export const patientsApi = {
  list() {
    return httpClient.get('/patients').then((d) => d.patients);
  },
  program(patientId) {
    return httpClient.get(`/patients/${patientId}/program`);
  },
  /**
   * 提交打卡。baseVersion 为读取疗程时拿到的乐观锁版本。
   * 成功返回最新疗程进度（服务端回显），失败抛出 ApiError（409 携带 conflict 差异）。
   */
  submitCheckin(patientId, payload) {
    return httpClient.post(`/patients/${patientId}/checkins`, payload);
  },
};
