import { defineStore } from 'pinia';
import { api, setToken, clearToken, getToken } from '@/api/http';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null,
    token: getToken(),
    loading: false,
  }),
  getters: {
    isLogin: (s) => !!s.token,
    role: (s) => s.user?.role || null,
    isDoctor: (s) => s.user?.role === 'doctor',
    isAdmin: (s) => s.user?.role === 'admin',
    isTechnician: (s) => s.user?.role === 'technician',
  },
  actions: {
    async login(username) {
      this.loading = true;
      try {
        const { token, user } = await api.post('/api/auth/login', { username });
        this.token = token;
        this.user = user;
        setToken(token);
        return user;
      } finally {
        this.loading = false;
      }
    },
    async fetchMe() {
      if (!this.token) return null;
      this.user = await api.get('/api/auth/me');
      return this.user;
    },
    logout() {
      this.user = null;
      this.token = null;
      clearToken();
    },
  },
});
