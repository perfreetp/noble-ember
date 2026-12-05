<template>
  <!--
    单个疗次块。三种指针交互:
    - 块体拖动: 移动(可横向同舱改时间, 纵向换舱)
    - 右边缘手柄: 拉伸时长
    - 点击(位移<阈值): 打开执行记录
    拖拽期间只更新本地坐标(transform), 不触发 Vue 响应式重排, 保证跟手;
    pointerup 时一次性提交 store -> 服务端级联。
  -->
  <div
    ref="elRef"
    class="session-block"
    :class="blockClass"
    :style="blockStyle"
    :data-session-id="item.id"
    @pointerdown="onPointerDown"
  >
    <div class="sb-main">
      <div class="sb-title">{{ item.patient_name }} · 第{{ item.session_no }}次</div>
      <div class="sb-meta">{{ item.body_part }}｜{{ fmtMin(item.start_min) }}–{{ fmtMin(item.start_min + item.duration_min) }}</div>
      <div v-if="item.status === 'completed'" class="sb-done">
        剂量 {{ item.actual_dose_mj }}mJ · 反应{{ item.reaction_grade }}级
      </div>
    </div>
    <div v-if="item.status !== 'completed'" class="sb-resize" @pointerdown.stop="onResizeStart" />
    <div v-if="item.conflict" class="sb-conflict-flag">冲突</div>
    <div v-if="flagged" class="sb-review-flag">复核</div>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue';
import { minToPx, snap, fmtMin, PX_PER_MIN } from '@/utils/timeline';

const props = defineProps({
  item: { type: Object, required: true },
  workStart: { type: Number, required: true },
  workEnd: { type: Number, required: true },
  rowHeight: { type: Number, default: 64 },
  cabinRowEl: { type: Object, default: null }, // 舱行 DOM, 用于纵向换舱命中检测
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['move', 'open', 'dragging-change']);

const elRef = ref(null);
const dragging = ref(false);
const resizing = ref(false);
const dragMode = ref('move'); // move | resize
const ghost = ref({ x: 0, y: 0, w: 0 }); // 拖拽中的像素偏移/宽度增量
const startState = ref(null);

const flagged = computed(() =>
  props.item.status === 'completed' &&
  props.item.reaction_grade != null &&
  props.item.reaction_grade > props.item.reaction_threshold
);

const blockClass = computed(() => ({
  'is-completed': props.item.status === 'completed',
  'is-conflict': props.item.conflict,
  'is-flagged': flagged.value,
  'is-dragging': dragging.value,
  'is-disabled': props.disabled,
}));

const baseLeft = computed(() => minToPx(props.item.start_min, props.workStart));
const baseWidth = computed(() => props.item.duration_min * PX_PER_MIN);
const blockStyle = computed(() => {
  if (dragging.value) {
    if (dragMode.value === 'resize') {
      return { left: baseLeft.value + 'px', width: Math.max(24, baseWidth.value + ghost.value.w) + 'px' };
    }
    return {
      left: baseLeft.value + ghost.value.x + 'px',
      top: ghost.value.y + 'px',
      width: baseWidth.value + 'px',
      zIndex: 30,
    };
  }
  return { left: baseLeft.value + 'px', width: baseWidth.value + 'px' };
});

const CLICK_THRESHOLD = 5;

function onPointerDown(e) {
  if (props.disabled || e.button !== 0) return;
  beginDrag(e, 'move');
}
function onResizeStart(e) {
  if (props.disabled || e.button !== 0) return;
  beginDrag(e, 'resize');
}

function beginDrag(e, mode) {
  dragMode.value = mode;
  dragging.value = true;
  emit('dragging-change', true);
  startState.value = {
    x: e.clientX, y: e.clientY,
    startMin: props.item.start_min,
    duration: props.item.duration_min,
    cabinId: props.item.cabin_id,
    moved: false,
  };
  ghost.value = { x: 0, y: 0, w: 0 };
  elRef.value.setPointerCapture(e.pointerId);
  elRef.value.addEventListener('pointermove', onPointerMove);
  elRef.value.addEventListener('pointerup', onPointerUp);
  elRef.value.addEventListener('pointercancel', onPointerUp);
}

function onPointerMove(e) {
  const st = startState.value;
  const dx = e.clientX - st.x;
  const dy = e.clientY - st.y;
  if (Math.abs(dx) > CLICK_THRESHOLD || Math.abs(dy) > CLICK_THRESHOLD) st.moved = true;
  if (dragMode.value === 'resize') {
    ghost.value.w = dx;
  } else {
    ghost.value.x = dx;
    ghost.value.y = dy;
  }
}

function hitCabin(clientX, clientY) {
  // 拖拽元素本身会挡住命中检测, 先临时隐藏再取指针下的舱行
  const prevPointerEvents = elRef.value.style.pointerEvents;
  elRef.value.style.pointerEvents = 'none';
  const el = document.elementFromPoint(clientX, clientY);
  elRef.value.style.pointerEvents = prevPointerEvents;
  const row = el?.closest?.('[data-cabin-row]');
  return row ? Number(row.dataset.cabinRow) : null;
}

function onPointerUp(e) {
  const st = startState.value;
  elRef.value.removeEventListener('pointermove', onPointerMove);
  elRef.value.removeEventListener('pointerup', onPointerUp);
  elRef.value.removeEventListener('pointercancel', onPointerUp);
  dragging.value = false;
  emit('dragging-change', false);

  if (!st.moved) {
    emit('open', props.item);
    return;
  }

  const patch = {};
  if (dragMode.value === 'resize') {
    const newDuration = Math.max(10, snap(st.duration + ghost.value.w / PX_PER_MIN));
    if (newDuration !== st.duration) patch.duration_min = newDuration;
    const newStart = st.startMin;
    if (newStart + (patch.duration_min ?? st.duration) > props.workEnd) return;
  } else {
    const rawStart = st.startMin + ghost.value.x / PX_PER_MIN;
    const newStart = snap(rawStart);
    const clamped = Math.min(Math.max(newStart, props.workStart), props.workEnd - st.duration);
    if (clamped !== st.startMin) patch.start_min = clamped;
    // 纵向换舱: 检测指针释放位置所在舱行
    const targetCabin = hitCabin(e.clientX, e.clientY);
    if (targetCabin && targetCabin !== st.cabinId) patch.cabin_id = targetCabin;
  }
  ghost.value = { x: 0, y: 0, w: 0 };
  if (Object.keys(patch).length) emit('move', { item: props.item, patch });
}
</script>

<style scoped>
.session-block {
  position: absolute; top: 6px; height: calc(100% - 12px);
  border-radius: 8px; padding: 6px 8px; cursor: grab;
  background: var(--primary-soft); border: 1px solid #b9d2fb;
  color: #1e3a8a; overflow: hidden; user-select: none;
  transition: box-shadow .12s, background .12s;
}
.session-block:hover { box-shadow: 0 4px 12px rgba(37,99,235,.22); }
.session-block.is-dragging {
  cursor: grabbing; opacity: .96;
  box-shadow: 0 12px 28px rgba(15,23,42,.28);
  background: #dbeafe;
}
.sb-title { font-size: 12.5px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sb-meta { font-size: 11px; color: #475569; margin-top: 2px; white-space: nowrap; }
.sb-done { font-size: 11px; color: #475569; margin-top: 2px; }
.sb-resize {
  position: absolute; right: 0; top: 0; bottom: 0; width: 8px;
  cursor: ew-resize;
}
.sb-resize::after {
  content: ''; position: absolute; right: 2px; top: 25%; bottom: 25%;
  width: 2px; border-radius: 2px; background: #93b4ef;
}
.is-completed { background: #ecfdf3; border-color: #a7e7c3; color: #166534; }
.is-conflict {
  background: var(--danger-bg); border-color: #fca5a5; color: #991b1b;
  animation: conflict-pulse 1.6s infinite;
}
@keyframes conflict-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(220,38,38,.35); }
  50% { box-shadow: 0 0 0 5px rgba(220,38,38,0); }
}
.is-flagged {
  background: var(--warning-bg); border-color: #fcd34d; color: #92400e;
}
.is-disabled { opacity: .6; cursor: not-allowed; }
.sb-conflict-flag, .sb-review-flag {
  position: absolute; top: -7px; right: 6px;
  font-size: 10px; padding: 1px 6px; border-radius: 999px; color: #fff;
}
.sb-conflict-flag { background: var(--danger); }
.sb-review-flag { background: var(--warning); }
</style>
