<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h2 class="page-title">每日排程</h2>
        <div class="page-sub">技师到岗首屏 · 按治疗舱分行，拖动/拉伸后同疗程后续疗次自动顺延</div>
      </div>
      <div class="head-actions">
        <button class="btn" @click="changeDay(-1)">← 前一天</button>
        <input type="date" class="input" :value="store.date" @change="onPickDate" />
        <button class="btn" @click="changeDay(1)">后一天 →</button>
        <button class="btn btn-primary" @click="goSummary">提交当日汇总</button>
      </div>
    </header>

    <div class="stat-bar">
      <div class="stat"><b>{{ store.sessions.length }}</b><span>当日疗次</span></div>
      <div class="stat"><b>{{ store.pendingCount }}</b><span>待执行</span></div>
      <div class="stat"><b>{{ store.doneCount }}</b><span>已完成</span></div>
      <div class="stat" :class="{ alarm: store.conflictCount > 0 }">
        <b>{{ store.conflictCount }}</b><span>时间冲突</span>
      </div>
      <div v-if="store.lastError" class="toast-error">{{ store.lastError }}</div>
    </div>

    <!-- 骨架屏: 与真实看板同尺寸(6 舱行 × 92px + 表头), 数据到位后无跳动 -->
    <div v-if="store.loading" class="board-skeleton">
      <div class="skeleton sk-head" />
      <div v-for="i in 6" :key="i" class="sk-row">
        <div class="skeleton sk-label" />
        <div class="sk-track">
          <div v-for="k in 5" :key="k" class="skeleton sk-block" :style="{ left: 20 + k * 300 + 'px' }" />
        </div>
      </div>
    </div>

    <ScheduleBoard
      v-else
      :rows="store.byCabin"
      :work-start="store.workStart"
      :work-end="store.workEnd"
      :moving-id="store.movingId"
      @open="openExecute"
      @move="onMove"
    />

    <transition name="fade">
      <div v-if="reviewNotice" class="review-banner">
        <span>⚠ {{ reviewNotice }}</span>
        <button class="banner-close" @click="reviewNotice = ''">×</button>
      </div>
    </transition>

    <ExecuteDialog
      :item="activeItem"
      :cabins="store.cabins"
      @close="activeItem = null"
      @submitted="onExecuted"
    />
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useScheduleStore } from '@/stores/schedule';
import { todayStr, shiftDate } from '@/utils/timeline';
import ScheduleBoard from '@/components/schedule/ScheduleBoard.vue';
import ExecuteDialog from '@/components/schedule/ExecuteDialog.vue';

const store = useScheduleStore();
const router = useRouter();
const activeItem = ref(null);
const reviewNotice = ref('');

onMounted(async () => {
  await store.loadCabins();
  await store.loadDay(todayStr());
});

function changeDay(delta) {
  store.loadDay(shiftDate(store.date, delta));
}
function onPickDate(e) {
  store.loadDay(e.target.value);
}
function openExecute(item) {
  activeItem.value = item;
}
async function onMove({ item, patch }) {
  try {
    await store.moveSession(item.id, patch);
  } catch {
    // 错误已写入 store.lastError, 并已回滚
  }
}
function onExecuted(result) {
  // ExecuteDialog 提交后回传 { session, needs_review, threshold }
  const { session, needs_review, threshold } = result;
  store.applyExecution(session);
  activeItem.value = null;
  if (needs_review) {
    // 非阻塞式提醒: 顶部横幅, 不打断技师后续操作
    reviewNotice.value = `该疗次反应分级超过阈值(${threshold}级)，已标黄，请复核并关注下次剂量。`;
    setTimeout(() => (reviewNotice.value = ''), 6000);
  }
}
function goSummary() {
  router.push({ path: '/summary', query: { date: store.date } });
}
</script>

<style scoped>
.page { display: flex; flex-direction: column; height: 100%; padding: 18px 20px; gap: 14px; min-height: 0; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex: none; }
.page-title { margin: 0; font-size: 19px; }
.page-sub { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.head-actions { display: flex; gap: 8px; align-items: center; }
.stat-bar { display: flex; gap: 10px; align-items: center; flex: none; }
.stat {
  background: var(--panel); border: 1px solid var(--border); border-radius: 10px;
  padding: 8px 16px; display: flex; flex-direction: column; min-width: 86px;
}
.stat b { font-size: 18px; }
.stat span { font-size: 11.5px; color: var(--muted); margin-top: 2px; }
.stat.alarm { border-color: #fca5a5; background: var(--danger-bg); }
.stat.alarm b { color: var(--danger); }
.toast-error { margin-left: auto; color: var(--danger); font-size: 12.5px; background: var(--danger-bg); padding: 6px 12px; border-radius: 8px; }
.board-skeleton { flex: 1; display: flex; flex-direction: column; gap: 0; border: 1px solid var(--border); border-radius: var(--radius); overflow: hidden; background: var(--panel); }
.sk-head { height: 40px; border-radius: 0; }
.sk-row { display: flex; height: 92px; border-bottom: 1px solid var(--border); }
.sk-label { width: 148px; flex: none; border-radius: 0; margin: 10px 12px; height: 72px; }
.sk-track { position: relative; flex: 1; }
.sk-block { position: absolute; top: 10px; height: 72px; width: 150px; }
.review-banner {
  position: fixed; left: 50%; bottom: 26px; transform: translateX(-50%);
  z-index: 90; background: #92400e; color: #fff; border-radius: 10px;
  padding: 11px 16px; font-size: 13px; display: flex; align-items: center; gap: 14px;
  box-shadow: 0 10px 30px rgba(0,0,0,.25); max-width: 70vw;
}
.banner-close { background: none; border: none; color: #fff; font-size: 18px; cursor: pointer; }
.fade-enter-active, .fade-leave-active { transition: opacity .25s, transform .25s; }
.fade-enter-from, .fade-leave-to { opacity: 0; transform: translate(-50%, 10px); }
</style>
