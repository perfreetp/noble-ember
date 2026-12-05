import { defineStore } from 'pinia';
import { api } from '@/api/http';

export const usePatientStore = defineStore('patient', {
  state: () => ({
    list: [],
    loading: false,
    detailCache: new Map(),
    photoCache: new Map(),
  }),
  actions: {
    async fetchList(params = {}) {
      this.loading = true;
      try {
        const qs = new URLSearchParams(
          Object.entries(params).filter(([, v]) => v != null && v !== '')
        ).toString();
        this.list = await api.get(`/api/patients${qs ? `?${qs}` : ''}`);
        return this.list;
      } finally {
        this.loading = false;
      }
    },
    async fetchCourses(patientId) {
      if (!this.detailCache.has(patientId)) {
        this.detailCache.set(patientId, await api.get(`/api/patients/${patientId}/courses`));
      }
      return this.detailCache.get(patientId);
    },
    async fetchPhotos(patientId) {
      if (!this.photoCache.has(patientId)) {
        this.photoCache.set(patientId, await api.get(`/api/patients/${patientId}/photos`));
      }
      return this.photoCache.get(patientId);
    },
  },
});
