<template>
  <div class="board">
    <!-- 顶部时间刻度, 与舱行横向同步滚动 -->
    <div class="board-header">
      <div class="cabin-corner">治疗舱 \\ 时间</div>
      <div ref="timeScrollRef" class="time-track" @scroll.passive="syncScroll">
        <div class="time-inner" :style="{ width: timelineWidth + 'px' }">
          <div v-for="t in ticks" :key="t.min" class="tick" :style="{ left: minToPx(t.min, workStart) + 'px' }">
            {{ t.label }}
          </div>
          <div v-for="t in nowTicks" :key="'now' + t" class="now-line-head" :style="{ left: minToPx(t, workStart) + 'px' }" />
        </div>
      </div>
    </div>

    <!-- 舱行: 纵向虚拟滚动由 CSS 内容自然承载(仅6行), 每行内部疗次块绝对定位 -->
    <div ref="bodyScrollRef" class="board-body" @scroll.passive="onBodyScroll">
      <div class="board-inner" :style="{ width: timelineWidth + 'px' }">
        <div v-for="row in rows" :key="row.cabin.id" class="cabin-row" :data-cabin-row="row.cabin.id">
          <div class="cabin-label">
            <div class="cabin-name">{{ row.cabin.name }}</div>
            <div class="cabin-device">{{ row.cabin.device_type }}</div>
            <div class="cabin-count">{{ row.items.length }} 项</div>
          </div>
          <div class="cabin-track">
            <div v-for="t in ticks" :key="t.min" class="grid-line" :style="{ left: minToPx(t.min, workStart) + 'px' }" />
            <div v-if="nowMin >= workStart && nowMin <= workEnd" class="now-line" :style="{ left: minToPx(nowMin, workStart) + 'px' }">
              <span>现在</span>
            </div>
            <SessionBlock
              v-for="item in row.items"
              :key="item.id"
              :item="item"
              :work-start="workStart"
              :work-end="workEnd"
              :disabled="!!movingId && movingId !== item.id"
              @open="onOpen"
              @move="onMove"
              @dragging-change="v => (isDragging = v)"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import SessionBlock from './SessionBlock.vue';
import { minToPx, fmtMin, PX_PER_MIN } from '@/utils/timeline';

const props = defineProps({
  rows: { type: Array, required: true },
  workStart: { type: Number, required: true },
  workEnd: { type: Number, required: true },
  movingId: { type: Number, default: null },
});
const emit = defineEmits(['open', 'move']);

const ROW_HEIGHT = 92;
const timeScrollRef = ref(null);
const bodyScrollRef = ref(null);
const isDragging = ref(false);
const nowMin = ref(new Date().getHours() * 60 + new Date().getMinutes());

const timelineWidth = computed(() => (props.workEnd - props.workStart) * PX_PER_MIN);
const ticks = computed(() => {
  const out = [];
  for (let m = props.workStart; m <= props.workEnd; m += 60) {
    out.push({ min: m, label: fmtMin(m) });
  }
  return out;
});
const nowTicks = computed(() => (nowMin.value >= props.workStart && nowMin.value <= workEndSafe.value ? [nowMin.value] : []));
const workEndSafe = computed(() => props.workEnd);

function syncScroll(e) {
  if (isDragging.value) return; // 拖拽中不反向同步, 避免抖动
  bodyScrollRef.value.scrollLeft = e.target.scrollLeft;
}
function onBodyScroll(e) {
  timeScrollRef.value.scrollLeft = e.target.scrollLeft;
}
function onOpen(item) { emit('open', item); }
function onMove(payload) { emit('move', payload); }
</script>

<style scoped>
.board { display: flex; flex-direction: column; height: 100%; background: var(--panel); border-radius: var(--radius); border: 1px solid var(--border); overflow: hidden; }
.board-header { display: flex; flex: none; border-bottom: 1px solid var(--border); background: #f8fafc; }
.cabin-corner {
  width: 148px; flex: none; display: flex; align-items: center; justify-content: center;
  font-size: 12px; color: var(--muted); border-right: 1px solid var(--border); padding: 10px;
}
.time-track { flex: 1; overflow-x: hidden; overflow-y: hidden; }
.time-inner { position: relative; height: 40px; }
.tick { position: absolute; top: 0; bottom: 0; width: 48px; margin-left: -24px; font-size: 11px; color: var(--muted); display: flex; align-items: center; justify-content: center; border-left: 1px solid var(--border); }
.now-line-head { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--danger); opacity: .55; }
.board-body { flex: 1; overflow: auto; }
.board-inner { position: relative; }
.cabin-row { display: flex; height: 92px; border-bottom: 1px solid var(--border); }
.cabin-row:last-child { border-bottom: none; }
.cabin-label { width: 148px; flex: none; border-right: 1px solid var(--border); padding: 10px 12px; background: #fcfdff; position: sticky; left: 0; z-index: 5; }
.cabin-name { font-weight: 700; font-size: 13.5px; }
.cabin-device { font-size: 11px; color: var(--muted); margin-top: 3px; }
.cabin-count { font-size: 11px; color: var(--primary); margin-top: 6px; }
.cabin-track { position: relative; flex: 1; }
.grid-line { position: absolute; top: 0; bottom: 0; width: 1px; background: #eef2f7; }
.now-line { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--danger); z-index: 8; }
.now-line span { position: absolute; top: 2px; left: 4px; font-size: 10px; color: var(--danger); background: #fff; padding: 0 4px; border-radius: 4px; }
</style>
