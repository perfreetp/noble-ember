<template>
  <div class="yb-page workbench">
    <!-- 工具条 -->
    <div class="yb-card toolbar">
      <div class="tb-title">
        <el-icon color="#1f5eff" :size="20"><DocumentChecked /></el-icon>
        我的版面核对清单
      </div>
      <div class="stat-pills">
        <span class="stat-pill">清单 <b>{{ store.entries.length }}</b> 行</span>
        <span class="stat-pill">已提交 <b>{{ doneCount }}</b></span>
        <span class="stat-pill">待核对 <b>{{ store.entries.length - doneCount }}</b></span>
        <span class="stat-pill pill-staged">本地暂存 <b>{{ stagedRowCount }}</b> 行 / {{ stagedChangeCount }} 项</span>
      </div>
      <div class="spacer"></div>
      <el-input
        v-model="keyword"
        placeholder="搜索条目名 / 栏目"
        clearable
        :prefix-icon="Search"
        style="width: 210px"
      />
      <el-select v-model="sectionFilter" placeholder="全部栏目" clearable style="width: 150px">
        <el-option v-for="s in sectionOptions" :key="s.section" :label="`${s.section}(${s.n})`" :value="s.section" />
      </el-select>
      <el-select v-model="statusFilter" placeholder="修订状态" clearable style="width: 120px">
        <el-option label="未核对" :value="0" />
        <el-option label="已提交" :value="1" />
      </el-select>
      <el-tooltip content="演示用:让服务端以另一名校对员身份修改你清单中的暂存行(或前 3 行),制造真实的多人冲突场景" placement="bottom">
        <el-button :icon="Connection" :loading="simulating" @click="onSimulateOther">
          模拟他人协同修改
        </el-button>
      </el-tooltip>
      <el-button :icon="Refresh" @click="reload">刷新清单</el-button>
    </div>

    <!-- 操作提示条 -->
    <div class="hint-bar">
      <el-icon><InfoFilled /></el-icon>
      <span>单击选中单元格(作为粘贴起点);<b>双击</b>数值单元格(或选中后按回车/直接键入)即可修改;
      按住鼠标拖选一片单元格后,用浮条批量改「字号 / 栏数」等;选中起始格后从 Excel 复制一列按 <b>Ctrl+V</b> 粘贴,非法值逐行标红并说明原因。所有改动先暂存,底部统一提交。</span>
    </div>

    <!-- 虚拟网格 -->
    <div class="yb-card grid-card" v-loading="store.loadingEntries" element-loading-text="正在加载几万行清单…">
      <ProofGrid :rows="filteredRows" />
      <div v-if="store.entriesError" class="grid-error">
        <el-result icon="error" :title="store.entriesError">
          <template #extra>
            <el-button type="primary" @click="reload">重试加载</el-button>
          </template>
        </el-result>
      </div>
    </div>

    <!-- 底部暂存 dock -->
    <div class="stage-dock">
      <span class="sd-count">
        <span class="dot"></span>
        已暂存 {{ stagedRowCount }} 行 · {{ stagedChangeCount }} 项修改
      </span>
      <span class="sd-hint" v-if="stagedChangeCount">改动仅保存在本机浏览器,确认无误后再统一提交</span>
      <span class="sd-hint" v-else>在网格中修改或粘贴后,改动会出现在这里</span>
      <div class="spacer"></div>
      <el-button :icon="Tickets" @click="store.stagedDrawerVisible = true" :disabled="!stagedChangeCount">
        查看暂存明细
      </el-button>
      <el-button :icon="Delete" :disabled="!stagedChangeCount" @click="onClearAll">全部撤销</el-button>
      <el-button
        type="primary"
        size="large"
        :icon="Promotion"
        :loading="store.submitting"
        :disabled="!stagedChangeCount"
        @click="onSubmitClick"
      >
        确认无误,统一提交{{ stagedChangeCount ? `(${stagedChangeCount} 项)` : '' }}
      </el-button>
    </div>

    <!-- 暂存明细抽屉 -->
    <el-drawer v-model="store.stagedDrawerVisible" title="本地暂存明细(尚未提交)" size="460px">
      <div v-if="!stagedGroups.length" class="yb-muted" style="padding:20px;text-align:center">暂无暂存改动</div>
      <div v-for="g in stagedGroups" :key="g.entryId" class="stage-group">
        <div class="stage-group-head">
          <span class="sg-name" :title="g.name">{{ g.name }}</span>
          <el-button link type="danger" size="small" @click="revertEntry(g.entryId)">撤销该行</el-button>
        </div>
        <div v-for="it in g.items" :key="it.field" class="stage-item">
          <span class="si-field">{{ FIELD_MAP[it.field]?.label || it.field }}</span>
          <span class="si-old">{{ fmtNum(it.baseValue) }}</span>
          <el-icon class="si-arrow"><Right /></el-icon>
          <span class="si-new">{{ fmtNum(it.value) }}</span>
          <span class="spacer"></span>
          <el-button link type="info" size="small" @click="revertKey(cellKey(it.entryId, it.field))">还原</el-button>
        </div>
      </div>
    </el-drawer>

    <!-- 冲突处理 -->
    <ConflictDialog
      v-model="store.conflictDialogVisible"
      :conflicts="store.conflicts"
      :submitting="store.submitting"
      @confirm="onConflictConfirm"
    />
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import {
  Search, Refresh, Connection, InfoFilled, DocumentChecked,
  Tickets, Delete, Promotion, Right,
} from '@element-plus/icons-vue';
import ProofGrid from '../components/ProofGrid.vue';
import ConflictDialog from '../components/ConflictDialog.vue';
import { FIELD_MAP, fmtNum } from '../../shared/fields.js';
import {
  store, stagedRowCount, stagedChangeCount, stagedGroups, cellKey,
  loadEntries, simulateOtherEdits, submitChanges, revertKey, revertEntry, clearAllStaged,
} from '../store.js';

const keyword = ref('');
const sectionFilter = ref('');
const statusFilter = ref(null);
const simulating = ref(false);

// 栏目选项:优先用接口 meta(全量栏目计数),否则从当前数据聚合
const sectionOptions = computed(() => {
  if (store.sections.length) return store.sections;
  const m = new Map();
  for (const e of store.entries) m.set(e.section, (m.get(e.section) || 0) + 1);
  return [...m.entries()].map(([section, n]) => ({ section, n })).sort((a, b) => a.section.localeCompare(b.section));
});

const filteredRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return store.entries.filter((e) => {
    if (sectionFilter.value && e.section !== sectionFilter.value) return false;
    if (statusFilter.value === 0 || statusFilter.value === 1) {
      // 状态筛选按服务器状态(本地暂存行在服务器仍可能是未核对)
      if (e.status !== statusFilter.value) return false;
    }
    if (kw) {
      if (!(e.name.toLowerCase().includes(kw) || e.section.toLowerCase().includes(kw))) return false;
    }
    return true;
  });
});

const doneCount = computed(() => store.entries.filter((e) => e.status === 1).length);

async function reload() {
  await loadEntries();
  ElMessage.success('清单已刷新为服务器最新版本');
}

async function onClearAll() {
  try {
    await ElMessageBox.confirm('将清空本机所有暂存改动(不影响服务器数据),确定吗?', '全部撤销', {
      type: 'warning',
      confirmButtonText: '清空暂存',
      cancelButtonText: '再想想',
    });
    clearAllStaged();
    ElMessage.success('已清空全部暂存');
  } catch {
    /* 取消 */
  }
}

async function onSimulateOther() {
  simulating.value = true;
  try {
    // 优先制造"我已暂存的行"的冲突;没有暂存则改前 3 行
    const stagedIds = [...new Set(Object.values(store.staged).map((s) => s.entryId))].slice(0, 3);
    const ids = stagedIds.length ? stagedIds : store.entries.slice(0, 3).map((e) => e.id);
    const edited = await simulateOtherEdits(ids);
    const names = edited.map((e) => `「${e.name.slice(0, 14)}…」${e.fieldLabel}→${e.newValue}(${e.byUserName})`).join(';');
    ElMessage({
      type: 'warning',
      duration: 6000,
      message: `已模拟其他校样员修改 ${edited.length} 行:${names}。现在点"统一提交"即可看到冲突裁决。`,
    });
  } catch (e) {
    ElMessage.error(e.message || '模拟失败');
  } finally {
    simulating.value = false;
  }
}

async function onSubmitClick() {
  if (!stagedChangeCount.value) return;
  try {
    await ElMessageBox.confirm(
      `本次将提交 ${stagedRowCount.value} 行共 ${stagedChangeCount.value} 项版面规格修改。提交为整单事务:若有行被他人改过,会提示冲突并可逐行裁决;提交失败则整体回滚,暂存保留。`,
      '确认提交核对结果',
      { confirmButtonText: '提交', cancelButtonText: '继续核对', type: 'info', width: 520 },
    );
  } catch {
    return;
  }
  await doSubmit({}, new Set());
}

/** 首次提交 / 冲突裁决后重新提交 */
async function doSubmit(resolutions, skipIds) {
  try {
    const result = await submitChanges(resolutions, skipIds);
    if (result.kind === 'empty') {
      ElMessage.info('没有需要提交的改动');
      return;
    }
    if (result.kind === 'conflict') {
      // 冲突对话框已由 store 打开
      return;
    }
    // ok
    store.conflictDialogVisible = false;
    const s = result.data.submission;
    ElNotification_success(s);
  } catch (e) {
    // 网络 / 500 / 400:服务端事务已回滚,暂存原样保留
    ElMessage.error({
      message: `提交失败,服务端已整体回滚,本地暂存已保留:${e.message || '未知错误'}`,
      duration: 6000,
    });
  }
}

function ElNotification_success(s) {
  // 延迟一点让网格刷新完成
  setTimeout(() => {
    ElMessage.success({
      duration: 5000,
      message: `提交成功:提交单 ${s.id.slice(-6).toUpperCase()},${s.rowCount} 行 / ${s.changeCount} 项改动已入库,可在"提交记录"查看流水。`,
    });
  }, 200);
}

async function onConflictConfirm(decisions) {
  const keepIds = new Set();
  const resolutions = {};
  for (const [idStr, decision] of Object.entries(decisions)) {
    const id = Number(idStr);
    if (decision === 'keep') {
      keepIds.add(id);
      revertEntry(id); // 放弃本行本地暂存(刷新后显示服务器版本)
    } else {
      resolutions[id] = 'overwrite';
    }
  }
  // 所有冲突行都选择保留、且没有其他待提交改动时:刷新为服务器版本并收尾
  if (stagedChangeCount.value === 0) {
    await loadEntries();
    store.conflictDialogVisible = false;
    ElMessage.success('已按你的选择保留服务器最新版本,对应行的本地暂存已放弃');
    return;
  }
  // 裁决后重新提交:keep 行已从暂存移除;overwrite 行带强制覆盖决议
  await doSubmit(resolutions, keepIds);
  // 若仍有新冲突,对话框保持打开(store.conflicts 已更新);成功则在 doSubmit 中关闭
}

onMounted(() => {
  if (!store.entries.length) loadEntries();
});
</script>

<style scoped>
.workbench {
  height: 100%;
}
.hint-bar {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  font-size: 12.5px;
  color: var(--yb-text-2);
  background: #eef4ff;
  border: 1px solid #d6e4ff;
  color: #3d5a99;
  border-radius: 8px;
  padding: 8px 12px;
  line-height: 1.6;
  flex: 0 0 auto;
}
.hint-bar .el-icon {
  margin-top: 3px;
  flex: 0 0 auto;
  color: var(--yb-primary);
}
.grid-card {
  flex: 1;
  min-height: 260px;
  padding: 0;
  overflow: hidden;
  position: relative;
  display: flex;
}
.grid-card :deep(.pg-wrap) {
  flex: 1;
}
.grid-error {
  position: absolute;
  inset: 0;
  background: #fff;
  z-index: 20;
  display: grid;
  place-items: center;
}
.stage-group {
  margin-bottom: 14px;
}
.stage-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.sg-name {
  font-weight: 600;
  font-size: 13.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
