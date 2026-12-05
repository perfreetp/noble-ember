<template>
  <div class="pg-wrap" ref="wrapRef">
    <div
      class="pg-viewport"
      ref="viewportRef"
      tabindex="0"
      @scroll="onScroll"
      :class="{ 'is-dragging': dragActive }"
    >
      <div class="pg-canvas" :style="{ width: totalWidth + 'px', height: canvasHeight + 'px' }">
        <!-- 表头(sticky 顶 + 左右冻结) -->
        <div class="pg-header" :style="{ width: totalWidth + 'px' }">
          <div
            v-for="(col, ci) in FIELDS"
            :key="col.key"
            class="pg-cell pg-head-cell"
            :class="fixedClass(col)"
            :style="{ width: col.width + 'px' }"
            :title="col.hint || col.label"
          >
            <span class="pg-head-label">{{ col.label }}</span>
            <span v-if="col.editable" class="pg-head-edit-dot" title="可修改列"></span>
          </div>
        </div>

        <!-- 虚拟行:仅渲染可视区 + 缓冲 -->
        <div
          v-for="item in visibleRows"
          :key="item.row.id"
          class="pg-row"
          :style="{ top: HEADER_H + item.index * ROW_H + 'px', height: ROW_H + 'px', width: totalWidth + 'px' }"
        >
          <div
            v-for="(col, ci) in FIELDS"
            :key="col.key"
            class="pg-cell"
            :class="[
              fixedClass(col),
              {
                editable: col.editable,
                'in-range': inRange(item.index, ci),
                active: isActive(item.index, ci),
                'is-staged': !!store.staged[cellKey(item.row.id, col.key)],
                'has-issue': !!issueOf(item.row.id, col.key),
                'editing-cell': editing && editing.ri === item.index && editing.ci === ci,
              },
            ]"
            :style="{ width: col.width + 'px' }"
            :data-ri="item.index"
            :data-ci="ci"
            :title="issueOf(item.row.id, col.key) || cellTitle(item.row, col)"
            @mousedown="onCellMouseDown($event, item.index, ci)"
            @dblclick="onCellDblClick(item.index, ci)"
          >
            <!-- 行内编辑器 -->
            <input
              v-if="editing && editing.ri === item.index && editing.ci === ci"
              ref="editInputRef"
              v-model="editing.draft"
              class="cell-editor"
              :class="{ 'editor-error': editing.error }"
              @keydown.enter.prevent="commitEdit"
              @keydown.esc.prevent="cancelEdit"
              @blur="commitEdit"
            />

            <!-- 修订状态列 -->
            <template v-else-if="col.type === 'status'">
              <el-tag
                :type="rowStatus(item.row).type"
                size="small"
                :effect="rowStatus(item.row).key === 'submitted' ? 'dark' : 'light'"
                class="status-tag"
              >
                {{ rowStatus(item.row).label }}
              </el-tag>
            </template>

            <!-- 普通文本列 -->
            <template v-else-if="col.type === 'text'">
              <span class="cell-text" :class="{ 'cell-name': col.key === 'name' }">{{ item.row[col.key] }}</span>
            </template>

            <!-- 数值列 -->
            <template v-else>
              <span class="cell-text num" :class="{ 'staged-val': !!store.staged[cellKey(item.row.id, col.key)] }">
                {{ fmtNum(displayValue(item.row, col.key)) }}
              </span>
              <span v-if="store.staged[cellKey(item.row.id, col.key)]" class="staged-dot" title="本地已暂存"></span>
              <el-tooltip
                v-if="issueOf(item.row.id, col.key)"
                :content="issueOf(item.row.id, col.key)"
                placement="top"
                :show-after="120"
                effect="dark"
              >
                <span class="issue-icon"><el-icon><WarningFilled /></el-icon></span>
              </el-tooltip>
            </template>
          </div>
        </div>
      </div>

      <!-- 空态 -->
      <div v-if="!rows.length" class="grid-empty">
        <el-empty description="当前筛选条件下没有条目" />
      </div>
    </div>

    <!-- 框选批量操作浮条 -->
    <transition name="fade">
      <div v-if="selection.active && selection.dragged" class="batch-bar" @mousedown.stop>
        <span class="bb-info">
          <el-icon><Grid /></el-icon>
          已框选 <b>{{ selRowCount }}</b> 行 × <b>{{ selColCount }}</b> 列
        </span>
        <el-select v-model="batchField" size="small" class="bb-field">
          <el-option v-for="f in EDITABLE_FIELDS" :key="f.key" :label="f.label" :value="f.key" />
        </el-select>
        <el-input-number
          v-model="batchValue"
          size="small"
          :min="batchFieldDef.min"
          :max="batchFieldDef.max"
          :step="batchFieldDef.step"
          :precision="batchFieldDef.integer ? 0 : undefined"
          controls-position="right"
          class="bb-value"
        />
        <span class="bb-presets">
          <button
            v-for="p in presets"
            :key="p.label"
            type="button"
            class="bb-chip"
            @click="batchValue = p.value"
          >
            {{ p.label }}
          </button>
        </span>
        <el-button type="primary" size="small" @click="applyBatch">批量应用</el-button>
        <el-button size="small" @click="clearSelection">清除选区</el-button>
      </div>
    </transition>

    <!-- 粘贴校验结果 -->
    <el-dialog v-model="pasteDialogVisible" title="粘贴校验结果" width="640px" append-to-body>
      <div v-if="pasteReport" class="paste-summary">
        <el-result
          :icon="pasteReport.errors.length ? 'warning' : 'success'"
          :title="`共粘贴 ${pasteReport.total} 行 · 成功暂存 ${pasteReport.applied} 行 · 未通过 ${pasteReport.errors.length} 行`"
          :sub-title="`目标列:${pasteReport.targetLabel}(从点击的起始单元格向下填充)`"
          class="paste-result"
        />
      </div>
      <div v-if="pasteReport && pasteReport.errors.length" class="paste-err-list">
        <div v-for="(err, i) in pasteReport.errors" :key="i" class="paste-err-row">
          <el-icon color="#e5484d" style="margin-top:2px;flex:0 0 auto"><CircleCloseFilled /></el-icon>
          <div style="min-width:0">
            <div>
              <b>{{ err.name }}</b>
              <span class="yb-muted yb-small"> · {{ err.fieldLabel }} · 粘贴值「{{ err.raw }}」</span>
            </div>
            <div class="pe-reason">{{ err.reason }}</div>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button v-if="hasAnyIssue" @click="clearAllIssues">清除全部标红</el-button>
        <el-button type="primary" @click="pasteDialogVisible = false">知道了</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted, onBeforeUnmount, nextTick, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { WarningFilled, CircleCloseFilled, Grid } from '@element-plus/icons-vue';
import { FIELDS, EDITABLE_FIELDS, FIELD_MAP, fmtNum, validateValue as validateLocal } from '../../shared/fields.js';
import { store, cellKey, displayValue, issueOf, stageCell, setIssue, clearAllIssues } from '../store.js';

const props = defineProps({
  rows: { type: Array, required: true },
});

const ROW_H = 36;
const HEADER_H = 42;
const OVERSCAN = 6;

const viewportRef = ref(null);
const wrapRef = ref(null);
const editInputRef = ref(null);

const scrollTop = ref(0);
const viewH = ref(600);
let rafId = 0;
let resizeObs = null;

const totalWidth = computed(() => FIELDS.reduce((s, f) => s + f.width, 0));
const canvasHeight = computed(() => HEADER_H + props.rows.length * ROW_H);

/* ---------------- 虚拟窗口 ---------------- */

const visibleRows = computed(() => {
  const first = Math.max(0, Math.floor((scrollTop.value - HEADER_H) / ROW_H) - OVERSCAN);
  const last = Math.min(
    props.rows.length - 1,
    Math.ceil((scrollTop.value + viewH.value - HEADER_H) / ROW_H) + OVERSCAN,
  );
  const out = [];
  for (let i = first; i <= last; i++) out.push({ row: props.rows[i], index: i });
  return out;
});

function onScroll() {
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    if (viewportRef.value) scrollTop.value = viewportRef.value.scrollTop;
  });
}

/* ---------------- 选区 / 框选 ---------------- */

const selection = reactive({ active: false, dragged: false, r1: 0, r2: 0, c1: 0, c2: 0 });
const activeCell = ref(null); // { rowIndex, colIndex }
const dragActive = ref(false);
let dragState = null;
let dragTimer = null;
let lastPointer = { x: 0, y: 0 };

const selRowCount = computed(() => Math.abs(selection.r2 - selection.r1) + 1);
const selColCount = computed(() => Math.abs(selection.c2 - selection.c1) + 1);

function fixedClass(col) {
  if (col.fixed === 'left') return 'fixed-left';
  if (col.fixed === 'right') return 'fixed-right';
  return '';
}

function inRange(ri, ci) {
  if (!selection.active) return false;
  return (
    ri >= Math.min(selection.r1, selection.r2) &&
    ri <= Math.max(selection.r1, selection.r2) &&
    ci >= Math.min(selection.c1, selection.c2) &&
    ci <= Math.max(selection.c1, selection.c2)
  );
}

function isActive(ri, ci) {
  return activeCell.value?.rowIndex === ri && activeCell.value?.colIndex === ci;
}

function clearSelection() {
  selection.active = false;
  selection.dragged = false;
}

function cellFromPoint(x, y) {
  const el = document.elementFromPoint(x, y);
  const cell = el?.closest?.('.pg-cell');
  if (cell && viewportRef.value && viewportRef.value.contains(cell)) {
    const ri = Number(cell.dataset.ri);
    const ci = Number(cell.dataset.ci);
    if (!Number.isNaN(ri) && !Number.isNaN(ci)) return { ri, ci };
  }
  return null;
}

function onCellMouseDown(e, ri, ci) {
  if (e.button !== 0) return;
  if (e.target.closest('input,textarea')) return; // 编辑器内按下不启动框选
  dragState = { startRi: ri, startCi: ci, x: e.clientX, y: e.clientY, moved: false };
  lastPointer = { x: e.clientX, y: e.clientY };
  activeCell.value = { rowIndex: ri, colIndex: ci };
  try {
    viewportRef.value?.focus({ preventScroll: true });
  } catch {
    /* ignore */
  }
  window.addEventListener('mousemove', onDragMove);
  window.addEventListener('mouseup', onDragUp, { once: true });
  dragTimer = setInterval(autoScrollTick, 30);
}

function onDragMove(e) {
  if (!dragState) return;
  lastPointer = { x: e.clientX, y: e.clientY };
  if (Math.abs(e.clientX - dragState.x) > 4 || Math.abs(e.clientY - dragState.y) > 4) {
    dragState.moved = true;
    dragActive.value = true;
  }
  if (dragState.moved) {
    const hit = cellFromPoint(e.clientX, e.clientY);
    if (hit) {
      selection.active = true;
      selection.dragged = true;
      selection.r1 = Math.min(dragState.startRi, hit.ri);
      selection.r2 = Math.max(dragState.startRi, hit.ri);
      selection.c1 = Math.min(dragState.startCi, hit.ci);
      selection.c2 = Math.max(dragState.startCi, hit.ci);
    }
  }
}

function autoScrollTick() {
  const vp = viewportRef.value;
  if (!vp || !dragState?.moved) return;
  const rect = vp.getBoundingClientRect();
  const edge = 42;
  if (lastPointer.y < rect.top + edge) vp.scrollTop -= 14;
  else if (lastPointer.y > rect.bottom - edge) vp.scrollTop += 14;
  if (lastPointer.x < rect.left + edge) vp.scrollLeft -= 14;
  else if (lastPointer.x > rect.right - edge) vp.scrollLeft += 14;
}

function onDragUp(e) {
  window.removeEventListener('mousemove', onDragMove);
  if (dragTimer) {
    clearInterval(dragTimer);
    dragTimer = null;
  }
  dragActive.value = false;
  if (!dragState) return;
  const wasMoved = dragState.moved;
  const { startRi, startCi } = dragState;
  dragState = null;

  if (!wasMoved) {
    // 单击:仅选中一格并设为粘贴锚点;编辑用双击或回车(避免与列粘贴抢焦点)
    selection.active = true;
    selection.dragged = false;
    selection.r1 = selection.r2 = startRi;
    selection.c1 = selection.c2 = startCi;
  } else {
    const hit = cellFromPoint(e.clientX, e.clientY);
    if (hit) {
      selection.r1 = Math.min(selection.r1, hit.ri);
      selection.r2 = Math.max(selection.r2, hit.ri);
      selection.c1 = Math.min(selection.c1, hit.ci);
      selection.c2 = Math.max(selection.c2, hit.ci);
    }
    // 批量条默认字段 = 起拖列(若可编辑)
    const startCol = FIELDS[startCi];
    batchField.value = startCol.editable ? startCol.key : 'fontSize';
    const anchorRow = props.rows[startRi];
    if (anchorRow) batchValue.value = Number(displayValue(anchorRow, batchField.value));
  }
}

/* ---------------- 行内编辑 ---------------- */

const editing = ref(null);

function beginEdit(ri, ci) {
  const col = FIELDS[ci];
  if (!col.editable) return;
  const row = props.rows[ri];
  if (!row) return;
  editing.value = { ri, ci, key: col.key, draft: String(displayValue(row, col.key) ?? ''), error: '' };
  nextTick(() => {
    const el = Array.isArray(editInputRef.value) ? editInputRef.value[0] : editInputRef.value;
    if (el) {
      el.focus();
      el.select();
    }
  });
}

function commitEdit() {
  const ed = editing.value;
  if (!ed) return;
  const row = props.rows[ed.ri];
  if (!row) {
    editing.value = null;
    return;
  }
  const res = stageCell(row, ed.key, ed.draft);
  if (!res.ok) {
    ed.error = res.reason;
    ElMessage.error(res.reason);
    nextTick(() => {
      const el = Array.isArray(editInputRef.value) ? editInputRef.value[0] : editInputRef.value;
      el?.focus();
    });
    return;
  }
  editing.value = null;
}

function cancelEdit() {
  editing.value = null;
}

/** 双击单元格进入编辑 */
function onCellDblClick(ri, ci) {
  const col = FIELDS[ci];
  if (col?.editable) beginEdit(ri, ci);
}

/** 选中单元格后按回车/F2 编辑;直接键入字符也可开始替换 */
function startEditWithKey(key) {
  const ac = activeCell.value;
  if (!ac || editing.value) return;
  const col = FIELDS[ac.colIndex];
  if (!col?.editable) return;
  beginEdit(ac.rowIndex, ac.colIndex);
  if (key && key.length === 1 && !/[\s]/.test(key)) {
    // beginEdit 会以原值填充并全选;下一帧把首个键入字符作为新草稿
    nextTick(() => {
      if (editing.value) editing.value.draft = key;
    });
  }
}

/* ---------------- 批量修改 ---------------- */

const batchField = ref('fontSize');
const batchValue = ref(10.5);
const batchFieldDef = computed(() => FIELD_MAP[batchField.value]);
const presets = computed(() => {
  if (batchField.value === 'fontSize') return [{ label: '9pt', value: 9 }, { label: '10.5', value: 10.5 }, { label: '12pt', value: 12 }, { label: '14pt', value: 14 }];
  if (batchField.value === 'columns') return [{ label: '1栏', value: 1 }, { label: '2栏', value: 2 }, { label: '3栏', value: 3 }, { label: '4栏', value: 4 }];
  if (batchField.value === 'captionChars') return [{ label: '0', value: 0 }, { label: '50', value: 50 }, { label: '100', value: 100 }];
  return [];
});

function applyBatch() {
  if (!selection.active) return;
  const field = batchField.value;
  const def = FIELD_MAP[field];
  const v = validateLocal(field, batchValue.value);
  if (!v.ok) {
    ElMessage.error(v.reason);
    return;
  }
  const ci = FIELDS.findIndex((f) => f.key === field);
  const cLo = Math.min(selection.c1, selection.c2);
  const cHi = Math.max(selection.c1, selection.c2);
  if (ci < cLo || ci > cHi) {
    ElMessage.warning(`选区横向范围(第 ${cLo + 1}–${cHi + 1} 列)不包含「${def.label}」列,请框选该列或改选字段`);
    return;
  }
  const rLo = Math.min(selection.r1, selection.r2);
  const rHi = Math.max(selection.r1, selection.r2);
  let count = 0;
  const failures = [];
  for (let ri = rLo; ri <= rHi; ri++) {
    const row = props.rows[ri];
    if (!row) continue;
    const res = stageCell(row, field, v.value);
    if (res.ok) count++;
    else failures.push({ name: row.name, reason: res.reason });
  }
  if (count > 0) ElMessage.success(`已把选区中 ${count} 行的「${def.label}」批量暂存为 ${v.value}${def.unit ? ' ' + def.unit : ''}(底部可统一提交)`);
  if (failures.length) ElMessage.error(`${failures.length} 行数值未通过校验,已标红`);
  clearSelection();
}

/* ---------------- Excel 单列粘贴 ---------------- */

const pasteDialogVisible = ref(false);
const pasteReport = ref(null);
const hasAnyIssue = computed(() => Object.keys(store.issues).length > 0);

function onWindowPaste(e) {
  if (!store.user) return;
  const target = e.target;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) {
    return; // 行内编辑器内走原生粘贴
  }
  const text = e.clipboardData?.getData('text/plain') || '';
  if (!text || !text.trim()) return;
  e.preventDefault();
  handlePasteText(text);
}

function handlePasteText(text) {
  const anchor = activeCell.value;
  if (!anchor) {
    ElMessage.warning('请先用鼠标点击要粘贴的起始单元格(推荐「字号」或「栏数」列的第一行),再按 Ctrl+V');
    return;
  }
  const col = FIELDS[anchor.colIndex];
  if (!col.editable) {
    ElMessage.error(`起始列「${col.label}」不是可修改的数值列,请点击字号/栏数/行距等数值列的单元格作为粘贴起点`);
    return;
  }
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const report = { total: lines.length, applied: 0, errors: [], targetField: col.key, targetLabel: col.label };

  lines.forEach((line, i) => {
    const ri = anchor.rowIndex + i;
    const cols = line.split('\t');
    const raw = (cols[0] || '').trim();
    const row = props.rows[ri];
    if (!row) {
      report.errors.push({ entryId: null, name: `第 ${ri + 1} 行(超出当前清单范围)`, field: col.key, fieldLabel: col.label, raw: line, reason: '粘贴行数超过当前筛选结果的行数' });
      return;
    }
    if (cols.length > 1) {
      const reason = `复制内容含 ${cols.length} 列(Tab 分隔),本功能只接受从 Excel 复制的单列值(请只选中一列再复制)`;
      setIssue(row.id, col.key, reason);
      report.errors.push({ entryId: row.id, name: row.name, field: col.key, fieldLabel: col.label, raw: line, reason });
      return;
    }
    const res = stageCell(row, col.key, raw);
    if (!res.ok) {
      report.errors.push({ entryId: row.id, name: row.name, field: col.key, fieldLabel: col.label, raw, reason: res.reason });
    } else {
      report.applied++;
    }
  });

  pasteReport.value = report;
  pasteDialogVisible.value = true;
  if (report.applied > 0) ElMessage.success(`已粘贴并暂存 ${report.applied} 个「${col.label}」值`);
  if (report.errors.length > 0) ElMessage.error(`${report.errors.length} 行粘贴值未通过校验,对应单元格已逐行标红`);
}

/* ---------------- 状态标签 ---------------- */

function rowStatus(row) {
  const hasStaged = FIELDS.some((f) => f.editable && store.staged[cellKey(row.id, f.key)]);
  if (hasStaged) return { key: 'staged', label: '已暂存', type: 'warning' };
  if (row.status === 1) return { key: 'submitted', label: '已提交', type: 'success' };
  return { key: 'pending', label: '未核对', type: 'info' };
}

function cellTitle(row, col) {
  if (col.key === 'name') return row.name;
  if (col.key === 'status' && row.status === 1 && row.updatedAt) {
    return `已于 ${new Date(row.updatedAt).toLocaleString('zh-CN')} 提交`;
  }
  return '';
}

/* ---------------- 生命周期 / 筛选重置 ---------------- */

function onWindowKeydown(e) {
  const t = e.target;
  const typingInField = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
  if (typingInField) return; // 编辑器内的按键由输入框自身处理
  if (e.key === 'Escape') {
    if (editing.value) cancelEdit();
    else clearSelection();
    return;
  }
  if (editing.value) return;
  if (e.key === 'Enter' || e.key === 'F2') {
    e.preventDefault();
    startEditWithKey('');
  } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
    startEditWithKey(e.key);
  }
}

watch(
  () => props.rows,
  () => {
    if (viewportRef.value) viewportRef.value.scrollTop = 0;
    scrollTop.value = 0;
    clearSelection();
    activeCell.value = null;
    editing.value = null;
  },
);

onMounted(() => {
  viewH.value = viewportRef.value.clientHeight || 600;
  resizeObs = new ResizeObserver(() => {
    if (viewportRef.value) viewH.value = viewportRef.value.clientHeight;
  });
  if (viewportRef.value) resizeObs.observe(viewportRef.value);
  window.addEventListener('paste', onWindowPaste);
  window.addEventListener('keydown', onWindowKeydown);
});

onBeforeUnmount(() => {
  if (rafId) cancelAnimationFrame(rafId);
  if (dragTimer) clearInterval(dragTimer);
  window.removeEventListener('mousemove', onDragMove);
  window.removeEventListener('mouseup', onDragUp);
  window.removeEventListener('paste', onWindowPaste);
  window.removeEventListener('keydown', onWindowKeydown);
  resizeObs?.disconnect();
});
</script>

<style scoped>
.pg-wrap {
  position: relative;
  height: 100%;
  min-height: 0;
  display: flex;
}
.pg-viewport {
  flex: 1;
  min-width: 0;
  overflow: auto;
  background: #fff;
  border-radius: 0 0 var(--yb-radius) var(--yb-radius);
  outline: none;
  overscroll-behavior: contain;
}
.pg-viewport.is-dragging {
  user-select: none;
  cursor: cell;
}
.pg-canvas {
  position: relative;
}
.pg-header {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  height: var(--header-h-pg, 42px);
  height: 42px;
  background: var(--yb-head-bg);
  border-bottom: 1px solid var(--yb-border-strong);
}
.pg-row {
  position: absolute;
  left: 0;
  display: flex;
}
.pg-cell {
  flex: 0 0 auto;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 0 10px;
  font-size: 13px;
  color: var(--yb-text);
  background: #fff;
  border-right: 1px solid #edf0f6;
  border-bottom: 1px solid #f1f3f8;
  position: relative;
  overflow: hidden;
  white-space: nowrap;
}
.pg-cell.editable {
  cursor: text;
}
.pg-head-cell {
  background: var(--yb-head-bg);
  font-weight: 600;
  color: #33405c;
  font-size: 12.5px;
  z-index: 10;
  cursor: default;
}
.pg-head-label {
  overflow: hidden;
  text-overflow: ellipsis;
}
.pg-head-edit-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #9db4e8;
  flex: 0 0 auto;
}
.pg-cell.fixed-left {
  position: sticky;
  left: 0;
  z-index: 6;
  box-shadow: 2px 0 6px -2px rgba(31, 39, 51, 0.14);
}
.pg-cell.fixed-right {
  position: sticky;
  right: 0;
  z-index: 6;
  box-shadow: -2px 0 6px -2px rgba(31, 39, 51, 0.14);
}
.pg-head-cell.fixed-left,
.pg-head-cell.fixed-right {
  z-index: 40;
}
.pg-row:hover .pg-cell {
  background: var(--yb-row-hover);
}
.pg-row:hover .pg-cell.is-staged {
  background: #fff1d6;
}
.pg-cell.in-range {
  background: var(--yb-select) !important;
}
.pg-cell.in-range.is-staged {
  background: rgba(255, 196, 84, 0.42) !important;
}
.pg-cell.active {
  box-shadow: inset 0 0 0 2px var(--yb-primary);
  z-index: 7;
}
.pg-cell.active.fixed-left,
.pg-cell.active.fixed-right {
  z-index: 8;
}
.pg-cell.is-staged {
  background: var(--yb-staged-bg);
}
.pg-cell.has-issue {
  background: var(--yb-issue-bg) !important;
}
.pg-cell.has-issue .cell-text {
  color: var(--yb-danger);
  font-weight: 700;
}
.pg-cell.editing-cell {
  padding: 0 4px;
  background: #fff !important;
  overflow: visible;
  z-index: 9;
}
.cell-editor {
  width: 100%;
  height: 28px;
  border: 1px solid var(--yb-primary);
  border-radius: 6px;
  padding: 0 8px;
  font-size: 13px;
  font-family: inherit;
  color: var(--yb-text);
  outline: none;
  box-shadow: 0 0 0 2px rgba(31, 94, 255, 0.15);
}
.cell-editor.editor-error {
  border-color: var(--yb-danger);
  box-shadow: 0 0 0 2px rgba(229, 72, 77, 0.18);
}
.cell-text {
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}
.cell-name {
  font-weight: 500;
}
.cell-text.num {
  font-variant-numeric: tabular-nums;
  text-align: right;
  justify-content: flex-end;
}
.staged-val {
  color: var(--yb-staged-text);
  font-weight: 700;
}
.staged-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--yb-warn);
  flex: 0 0 auto;
}
.issue-icon {
  color: var(--yb-danger);
  display: inline-flex;
  flex: 0 0 auto;
  cursor: help;
}
.status-tag {
  margin: 0 auto;
}
.grid-empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  background: #fff;
  z-index: 5;
}

/* 批量浮条 */
.batch-bar {
  position: absolute;
  top: 10px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 60;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.97);
  border: 1px solid var(--yb-border-strong);
  border-radius: 12px;
  box-shadow: 0 10px 30px rgba(23, 38, 76, 0.18);
  max-width: calc(100% - 24px);
  flex-wrap: wrap;
  justify-content: center;
}
.bb-info {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--yb-text-2);
  white-space: nowrap;
}
.bb-info b {
  color: var(--yb-primary);
}
.bb-field {
  width: 132px;
}
.bb-value {
  width: 118px;
}
.bb-presets {
  display: inline-flex;
  gap: 4px;
}
.bb-chip {
  border: 1px solid var(--yb-border);
  background: #f6f8fc;
  border-radius: 6px;
  padding: 3px 8px;
  font-size: 12px;
  cursor: pointer;
  font-family: inherit;
  color: var(--yb-text-2);
}
.bb-chip:hover {
  border-color: var(--yb-primary);
  color: var(--yb-primary);
}

.paste-summary {
  margin-bottom: 8px;
}
.paste-result :deep(.el-result__title) {
  font-size: 15px;
}
.paste-result :deep(.el-result__subtitle) {
  font-size: 12.5px;
}
.paste-err-list {
  max-height: 46vh;
  overflow-y: auto;
  border-top: 1px solid var(--yb-border);
  padding-top: 6px;
}
</style>
