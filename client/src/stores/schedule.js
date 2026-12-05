import { defineStore } from 'pinia';
import { api } from '@/api/http';

// 排程 store: 一天的疗次按舱分组, 拖拽后本地即时重算 + 服务端持久化
export const useScheduleStore = defineStore('schedule', {
  state: () => ({
    date: '',
    workStart: 8 * 60,
    workEnd: 20 * 60,
    sessions: [],
    cabins: [],
    loading: false,
    movingId: null,
    lastError: '',
  }),
  getters: {
    // 按治疗舱分行
    byCabin: (s) => {
      const map = new Map(s.cabins.map(c => [c.id, { cabin: c, items: [] }]));
      for (const item of s.sessions) {
        const row = map.get(item.cabin_id);
        if (row) row.items.push(item);
      }
      for (const row of map.values()) row.items.sort((a, b) => a.start_min - b.start_min);
      return [...map.values()];
    },
    conflictCount: (s) => s.sessions.filter(x => x.conflict).length,
    pendingCount: (s) => s.sessions.filter(x => x.status === 'scheduled').length,
    doneCount: (s) => s.sessions.filter(x => x.status === 'completed').length,
  },
  actions: {
    async loadCabins() {
      if (this.cabins.length) return;
      this.cabins = await api.get('/api/cabins');
    },
    async loadDay(date) {
      this.date = date;
      this.loading = true;
      this.lastError = '';
      try {
        const data = await api.get(`/api/schedules?date=${date}`);
        this.workStart = data.work_start;
        this.workEnd = data.work_end;
        this.sessions = data.sessions;
      } catch (e) {
        this.lastError = e.message;
      } finally {
        this.loading = false;
      }
    },
    /** 本地冲突实时重算(拖拽过程中每帧调用, O(n log n) 但只在单舱内做增量) */
    recomputeConflicts() {
      const conflictIds = new Set();
      const groups = new Map();
      for (const s of this.sessions) {
        if (s.status === 'cancelled') continue;
        const key = s.cabin_id;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(s);
      }
      for (const list of groups.values()) {
        list.sort((a, b) => a.start_min - b.start_min);
        for (let i = 0; i < list.length; i++) {
          for (let j = i + 1; j < list.length; j++) {
            if (list[j].start_min >= list[i].start_min + list[i].duration_min) break;
            conflictIds.add(list[i].id).add(list[j].id);
          }
        }
      }
      for (const s of this.sessions) s.conflict = conflictIds.has(s.id);
    },
    /**
     * 乐观更新: 先本地应用, 失败回滚。
     * patch 为被拖疗次的 { cabin_id?, start_min?, duration_min? }
     */
    async moveSession(id, patch) {
      const snapshot = this.sessions.map(s => ({ ...s }));
      this.movingId = id;
      // 乐观更新主疗次
      const target = this.sessions.find(s => s.id === id);
      if (!target) return;
      const oldStart = target.start_min;
      const oldDuration = target.duration_min;
      Object.assign(target, patch);
      const delta = (patch.start_min ?? oldStart) - oldStart +
        ((patch.duration_min ?? oldDuration) - oldDuration);
      // 同疗程同日后续疗次本地顺延
      const followers = this.sessions
        .filter(s => s.course_id === target.course_id &&
          s.scheduled_date === target.scheduled_date &&
          s.session_no > target.session_no)
        .sort((a, b) => a.session_no - b.session_no);
      let prevEnd = target.start_min + target.duration_min;
      for (const f of followers) {
        f.start_min = Math.max(f.start_min + delta, prevEnd);
        prevEnd = f.start_min + f.duration_min;
      }
      this.recomputeConflicts();
      try {
        const result = await api.put(`/api/sessions/${id}/move`, {
          cabin_id: target.cabin_id,
          start_min: target.start_min,
          duration_min: target.duration_min,
        });
        // 以服务端级联结果为准(跨天等边界情况)
        for (const moved of result.moved) {
          const local = this.sessions.find(s => s.id === moved.id);
          if (local) {
            local.start_min = moved.start_min;
            local.duration_min = moved.duration_min;
            local.cabin_id = moved.cabin_id;
            local.scheduled_date = moved.scheduled_date;
          }
        }
        this.recomputeConflicts();
      } catch (e) {
        this.sessions = snapshot;
        this.lastError = e.message;
        throw e;
      } finally {
        this.movingId = null;
      }
    },
    /** 执行记录回填 */
    applyExecution(updated) {
      const local = this.sessions.find(s => s.id === updated.id);
      if (local) {
        local.status = updated.status;
        local.actual_dose_mj = updated.actual_dose_mj;
        local.reaction_grade = updated.reaction_grade;
        local.note = updated.note;
      }
    },
  },
});
