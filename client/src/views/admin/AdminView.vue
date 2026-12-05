<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h2 class="page-title">管理总览</h2>
        <div class="page-sub">各治疗舱占用情况 + 全部患者疗程剩余次数（长列表虚拟滚动）</div>
      </div>
      <input type="date" class="input" :value="date" @change="load(e.target.value)" />
    </header>

    <section class="card">
      <h3>治疗舱占用（{{ date }}）</h3>
      <div v-if="loading" class="occ-sk">
        <div v-for="i in 6" :key="i" class="skeleton" style="height: 42px" />
      </div>
      <div v-else class="occ-list">
        <div v-for="o in occupancy" :key="o.id" class="occ-row">
          <div class="occ-name">
            <b>{{ o.name }}</b>
            <span>{{ o.device_type }} · {{ o.wavelength_nm }}nm</span>
          </div>
          <div class="occ-bar-wrap">
            <div class="occ-bar" :class="rateClass(o.occupancy_rate)" :style="{ width: o.occupancy_rate * 100 + '%' }" />
          </div>
          <div class="occ-num">
            {{ o.used_minutes }}/720 分钟 · {{ Math.round(o.occupancy_rate * 100) }}%
            <span class="tag tag-blue">{{ o.scheduled }} 待执行</span>
            <span class="tag tag-green">{{ o.completed }} 已完成</span>
          </div>
        </div>
      </div>
    </section>

    <section class="card remaining-card">
      <h3>患者剩余次数</h3>
      <div v-if="loading" class="rem-sk">
        <div v-for="i in 10" :key="i" class="skeleton" style="height: 48px" />
      </div>
      <VirtualList v-else :items="remaining" :item-height="56" class="rem-list" empty-text="暂无疗程">
        <template #default="{ item }">
          <div class="rem-row">
            <div class="rem-patient">
              <b>{{ item.patient_name }}</b>
              <span>{{ item.patient_code }} · {{ item.body_part }} · {{ item.modality }}</span>
            </div>
            <div class="rem-progress">
              <div class="rem-bar" :class="{ done: item.remaining === 0 }"
                   :style="{ width: (item.completed / item.total) * 100 + '%' }" />
            </div>
            <div class="rem-num">
              <span class="tag" :class="item.remaining === 0 ? 'tag-gray' : 'tag-green'">
                剩 {{ item.remaining }} 次
              </span>
              <span class="rem-frac">{{ item.completed }}/{{ item.total }}</span>
            </div>
          </div>
        </template>
      </VirtualList>
    </section>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { api } from '@/api/http';
import { todayStr } from '@/utils/timeline';
import VirtualList from '@/components/VirtualList.vue';

const date = ref(todayStr());
const occupancy = ref([]);
const remaining = ref([]);
const loading = ref(true);

function rateClass(r) {
  if (r >= 0.85) return 'hot';
  if (r >= 0.5) return 'warm';
  return '';
}
async function load(d = date.value) {
  date.value = d;
  loading.value = true;
  try {
    const [occ, rem] = await Promise.all([
      api.get(`/api/admin/occupancy?date=${d}`),
      api.get('/api/admin/remaining'),
    ]);
    occupancy.value = occ;
    remaining.value = rem;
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
.card { padding: 16px 18px; }
h3 { margin: 0 0 14px; font-size: 14.5px; }
.occ-sk, .rem-sk { display: flex; flex-direction: column; gap: 10px; }
.occ-list { display: flex; flex-direction: column; gap: 12px; }
.occ-row { display: grid; grid-template-columns: 190px 1fr 260px; gap: 14px; align-items: center; }
.occ-name { display: flex; flex-direction: column; gap: 2px; }
.occ-name span { font-size: 11px; color: var(--muted); }
.occ-bar-wrap { height: 14px; background: #eef2f7; border-radius: 99px; overflow: hidden; }
.occ-bar { height: 100%; background: linear-gradient(90deg, #3b82f6, #06b6d4); border-radius: 99px; transition: width .4s; }
.occ-bar.warm { background: linear-gradient(90deg, #f59e0b, #f97316); }
.occ-bar.hot { background: linear-gradient(90deg, #ef4444, #dc2626); }
.occ-num { font-size: 12px; color: var(--muted); display: flex; align-items: center; gap: 6px; }
.remaining-card { display: flex; flex-direction: column; min-height: 320px; flex: 1; }
.rem-list { flex: 1; min-height: 280px; }
.rem-row { display: grid; grid-template-columns: 260px 1fr 160px; gap: 14px; align-items: center; height: 56px; border-bottom: 1px solid #f1f5f9; padding: 0 4px; }
.rem-patient { display: flex; flex-direction: column; gap: 3px; }
.rem-patient span { font-size: 11.5px; color: var(--muted); }
.rem-progress { height: 10px; background: #eef2f7; border-radius: 99px; overflow: hidden; }
.rem-bar { height: 100%; background: linear-gradient(90deg, #3b82f6, #06b6d4); }
.rem-bar.done { background: #94a3b8; }
.rem-num { display: flex; align-items: center; gap: 8px; }
.rem-frac { font-size: 12px; color: var(--muted); }
</style>
