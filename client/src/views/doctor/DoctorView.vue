<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h2 class="page-title">我的患者 · 今日排程与反应记录</h2>
        <div class="page-sub">医生视图（只读）：仅展示本人主治患者当天的光疗安排、剂量与皮肤反应分级</div>
      </div>
      <input type="date" class="input" :value="date" @change="load(e.target.value)" />
    </header>

    <div v-if="loading" class="sk-wrap card">
      <div v-for="i in 8" :key="i" class="skeleton sk-line" />
    </div>

    <div v-else class="card table-card">
      <div v-if="!rows.length" class="empty">当天没有您主治患者的光疗安排</div>
      <table v-else class="doc-table">
        <thead>
          <tr>
            <th>时间</th><th>患者</th><th>部位/方式</th><th>治疗舱</th><th>次数</th>
            <th>剂量(mJ)</th><th>反应分级</th><th>状态</th><th>备注</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.id" :class="{ 'row-flag': isFlagged(r) }">
            <td>{{ fmtMin(r.start_min) }}</td>
            <td><b>{{ r.patient_name }}</b><div class="code">{{ r.patient_code }}</div></td>
            <td>{{ r.body_part }} / {{ r.modality }}</td>
            <td>{{ r.cabin_name }}</td>
            <td>第{{ r.session_no }}次</td>
            <td>{{ r.actual_dose_mj ?? '—' }}</td>
            <td>
              <span v-if="r.reaction_grade != null" class="tag" :class="isFlagged(r) ? 'tag-amber' : 'tag-green'">
                {{ r.reaction_grade }} 级
              </span>
              <span v-else>—</span>
            </td>
            <td><span class="tag" :class="r.status === 'completed' ? 'tag-green' : 'tag-blue'">
              {{ r.status === 'completed' ? '已完成' : '待执行' }}
            </span></td>
            <td class="note-cell">{{ r.note || '—' }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { api } from '@/api/http';
import { fmtMin, todayStr } from '@/utils/timeline';

const date = ref(todayStr());
const rows = ref([]);
const loading = ref(true);

function isFlagged(r) {
  return r.status === 'completed' && r.reaction_grade != null && r.reaction_grade > r.reaction_threshold;
}
async function load(d = date.value) {
  date.value = d;
  loading.value = true;
  try {
    rows.value = await api.get(`/api/doctor/today?date=${d}`);
  } finally {
    loading.value = false;
  }
}
onMounted(() => load());
</script>

<style scoped>
.page { height: 100%; overflow-y: auto; padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
.page-title { margin: 0; font-size: 19px; }
.page-sub { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; }
.sk-wrap { padding: 16px; display: flex; flex-direction: column; gap: 12px; }
.sk-line { height: 40px; }
.table-card { padding: 0; overflow: hidden; }
.doc-table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
.doc-table th { text-align: left; background: #f8fafc; padding: 11px 12px; color: var(--muted); font-weight: 600; white-space: nowrap; }
.doc-table td { padding: 11px 12px; border-top: 1px solid #f1f5f9; white-space: nowrap; }
.doc-table .code { font-size: 11px; color: var(--muted); }
.note-cell { white-space: normal; max-width: 220px; color: var(--muted); }
.row-flag { background: var(--warning-bg); }
</style>
