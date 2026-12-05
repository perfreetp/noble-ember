<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h2 class="page-title">当日排程汇总</h2>
        <div class="page-sub">一天结束后技师提交；同日重复提交自动覆盖，统计口径实时重算</div>
      </div>
      <input type="date" class="input" :value="date" @change="date = e.target.value" />
    </header>

    <div class="grid">
      <section class="card summary-card">
        <h3>当日数据概览</h3>
        <div v-if="loading" class="sk-numbers">
          <div v-for="i in 4" :key="i" class="skeleton" style="height: 74px" />
        </div>
        <template v-else>
          <div class="num-grid">
            <div class="num"><b>{{ stats.total }}</b><span>排程总数</span></div>
            <div class="num green"><b>{{ stats.completed }}</b><span>已完成</span></div>
            <div class="num"><b>{{ stats.cancelled }}</b><span>已取消</span></div>
            <div class="num amber"><b>{{ stats.flagged }}</b><span>超阈值复核</span></div>
          </div>
          <div class="dose-line">当日累计照射剂量 <b>{{ stats.dose.toLocaleString() }}</b> mJ</div>
          <label class="form-label">交班备注</label>
          <textarea v-model="note" class="input" rows="3" placeholder="设备状态、未完成原因、需跟进患者等"></textarea>
          <button class="btn btn-primary submit-btn" :disabled="submitting" @click="submit">
            {{ submitting ? '提交中…' : '提交当日汇总' }}
          </button>
          <p v-if="msg" class="msg-ok">{{ msg }}</p>
        </template>
      </section>

      <section class="card history-card">
        <h3>历史汇总记录</h3>
        <div v-if="loading" class="sk-numbers">
          <div v-for="i in 3" :key="i" class="skeleton" style="height: 58px" />
        </div>
        <div v-else class="history-list">
          <div v-for="h in history" :key="h.id" class="history-item" :class="{ today: h.summary_date === date }">
            <div class="h-date">{{ h.summary_date }}</div>
            <div class="h-meta">
              完成 {{ h.completed_sessions }}/{{ h.total_sessions }} ·
              复核 {{ h.flagged_sessions }} ·
              {{ h.total_dose_mj.toLocaleString() }} mJ
            </div>
            <div class="h-by">{{ h.submitted_by_name }} · {{ h.submitted_at }}</div>
          </div>
          <div v-if="!history.length" class="empty">暂无历史汇总</div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/api/http';
import { todayStr } from '@/utils/timeline';

const route = useRoute();
const date = ref(route.query.date || todayStr());
const note = ref('');
const loading = ref(true);
const submitting = ref(false);
const msg = ref('');
const dayRows = ref([]);
const history = ref([]);

const stats = computed(() => {
  const completed = dayRows.value.filter(r => r.status === 'completed');
  const flagged = completed.filter(r => r.reaction_grade != null && r.reaction_grade > r.reaction_threshold);
  return {
    total: dayRows.value.length,
    completed: completed.length,
    cancelled: dayRows.value.filter(r => r.status === 'cancelled').length,
    flagged: flagged.length,
    dose: completed.reduce((s, r) => s + (r.actual_dose_mj || 0), 0),
  };
});

async function loadAll() {
  loading.value = true;
  msg.value = '';
  try {
    const [sch, list] = await Promise.all([
      api.get(`/api/schedules?date=${date.value}`),
      api.get('/api/daily-summaries'),
    ]);
    dayRows.value = sch.sessions;
    history.value = list;
    const existed = list.find(h => h.summary_date === date.value);
    note.value = existed?.note || '';
  } finally {
    loading.value = false;
  }
}
async function submit() {
  submitting.value = true;
  try {
    await api.post('/api/daily-summaries', { date: date.value, note: note.value });
    msg.value = '汇总已提交，可在历史记录中查看';
    const list = await api.get('/api/daily-summaries');
    history.value = list;
  } finally {
    submitting.value = false;
  }
}
watch(date, loadAll);
onMounted(loadAll);
</script>

<style scoped>
.page { height: 100%; overflow-y: auto; padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
.page-title { margin: 0; font-size: 19px; }
.page-sub { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; }
.grid { display: grid; grid-template-columns: 1.2fr .8fr; gap: 14px; align-items: start; }
.card { padding: 16px 18px; }
h3 { margin: 0 0 14px; font-size: 14.5px; }
.num-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; }
.num { background: #f8fafc; border-radius: 10px; padding: 14px 8px; text-align: center; }
.num b { font-size: 24px; display: block; }
.num span { font-size: 11.5px; color: var(--muted); }
.num.green b { color: var(--success); }
.num.amber b { color: var(--warning); }
.dose-line { margin: 14px 0 4px; font-size: 13px; color: var(--muted); }
.dose-line b { color: var(--fg); font-size: 16px; }
.form-label { display: block; font-size: 12.5px; color: var(--muted); margin: 14px 0 6px; }
.input { width: 100%; resize: vertical; }
.submit-btn { margin-top: 14px; width: 100%; justify-content: center; padding: 10px; }
.msg-ok { color: var(--success); font-size: 12.5px; margin: 10px 0 0; }
.sk-numbers { display: grid; grid-template-columns: repeat(2, 1fr); gap: 10px; }
.history-list { display: flex; flex-direction: column; gap: 8px; max-height: 460px; overflow-y: auto; }
.history-item { border: 1px solid var(--border); border-radius: 10px; padding: 10px 12px; font-size: 12.5px; }
.history-item.today { border-color: var(--primary); background: var(--primary-soft); }
.h-date { font-weight: 700; margin-bottom: 4px; }
.h-meta { color: var(--fg); }
.h-by { color: var(--muted); font-size: 11px; margin-top: 4px; }
@media (max-width: 1100px) { .grid { grid-template-columns: 1fr; } }
</style>
