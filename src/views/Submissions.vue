<template>
  <div class="yb-page">
    <div class="page-head">
      <div>
        <h2>{{ store.user?.role === 'chief' ? '全部提交记录与修改流水' : '我的提交记录' }}</h2>
        <p>每一次提交都按行记录:谁、在什么时间、把哪个字段从什么值改成什么值;冲突覆盖会单独标记。</p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="load">刷新</el-button>
    </div>

    <div class="yb-card" style="flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden">
      <div class="view-scroll" style="padding: 6px 10px 10px">
        <el-table :data="submissions" v-loading="loading" stripe height="100%" style="width:100%" @row-click="openDetail">
          <el-table-column label="提交时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="提交人" width="130">
            <template #default="{ row }">
              <el-tag size="small" :type="row.userId === store.user?.id ? 'primary' : 'info'" effect="plain">
                {{ row.userName }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="rowCount" label="涉及行" width="90" align="center" />
          <el-table-column prop="changeCount" label="修改项" width="90" align="center" />
          <el-table-column label="冲突处理" width="120" align="center">
            <template #default="{ row }">
              <el-tag v-if="overwriteCount(row) > 0" type="warning" size="small">
                覆盖 {{ overwriteCount(row) }} 项
              </el-tag>
              <span v-else class="yb-muted yb-small">无冲突</span>
            </template>
          </el-table-column>
          <el-table-column label="终审状态" width="120" align="center">
            <template #default="{ row }">
              <el-tag :type="reviewMeta(row.reviewStatus).type" size="small">{{ reviewMeta(row.reviewStatus).label }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="220" align="right" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click.stop="openDetail(row)">查看明细</el-button>
              <template v-if="store.user?.role === 'chief'">
                <el-button
                  link type="success" size="small"
                  :disabled="row.reviewStatus === 'approved'"
                  @click.stop="review(row, 'approved')"
                >终审通过</el-button>
                <el-button
                  link type="danger" size="small"
                  :disabled="row.reviewStatus === 'returned'"
                  @click.stop="review(row, 'returned')"
                >退回</el-button>
              </template>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </div>

    <!-- 明细抽屉:逐行修改流水 -->
    <el-drawer v-model="detailVisible" :title="`提交明细 · ${current?.submission.userName || ''}`" size="72%" destroy-on-close>
      <div v-if="current" class="detail-wrap">
        <div class="detail-meta">
          <el-descriptions :column="4" border size="small">
            <el-descriptions-item label="提交时间">{{ fmtTime(current.submission.createdAt) }}</el-descriptions-item>
            <el-descriptions-item label="提交人">{{ current.submission.userName }}</el-descriptions-item>
            <el-descriptions-item label="涉及行数">{{ current.submission.rowCount }}</el-descriptions-item>
            <el-descriptions-item label="修改项数">{{ current.submission.changeCount }}</el-descriptions-item>
            <el-descriptions-item label="终审状态">
              <el-tag :type="reviewMeta(current.submission.reviewStatus).type" size="small">
                {{ reviewMeta(current.submission.reviewStatus).label }}
              </el-tag>
            </el-descriptions-item>
            <el-descriptions-item label="终审人">{{ current.submission.reviewedBy || '—' }}</el-descriptions-item>
            <el-descriptions-item label="终审时间">{{ fmtTime(current.submission.reviewedAt) }}</el-descriptions-item>
            <el-descriptions-item label="终审意见">{{ current.submission.reviewNote || '—' }}</el-descriptions-item>
          </el-descriptions>
          <div v-if="store.user?.role === 'chief'" style="margin:12px 0;display:flex;gap:8px">
            <el-button type="success" :loading="reviewing" @click="review(current.submission, 'approved')">终审通过</el-button>
            <el-button type="danger" plain :loading="reviewing" @click="review(current.submission, 'returned')">退回修改</el-button>
          </div>
        </div>

        <el-table :data="current.logs" stripe size="small" border max-height="52vh">
          <el-table-column type="index" label="#" width="56" align="center" />
          <el-table-column prop="entryName" label="条目名" min-width="220" show-overflow-tooltip />
          <el-table-column prop="fieldLabel" label="字段" width="130" />
          <el-table-column label="原值" width="110" align="center">
            <template #default="{ row }"><span class="old-val">{{ fmtNum(row.oldValue) }}</span></template>
          </el-table-column>
          <el-table-column label="新值" width="110" align="center">
            <template #default="{ row }"><span class="new-val">{{ fmtNum(row.newValue) }}</span></template>
          </el-table-column>
          <el-table-column prop="userName" label="操作人" width="110" />
          <el-table-column label="时间" width="170">
            <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column label="冲突处理" width="110" align="center">
            <template #default="{ row }">
              <el-tag v-if="row.conflictResolution === 'overwrite'" type="warning" size="small">覆盖他人</el-tag>
              <span v-else class="yb-muted yb-small">正常提交</span>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </el-drawer>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Refresh } from '@element-plus/icons-vue';
import { api } from '../api.js';
import { store } from '../store.js';
import { fmtNum, fmtTime } from '../../shared/fields.js';

const submissions = ref([]);
const loading = ref(false);
const detailVisible = ref(false);
const current = ref(null);
const reviewing = ref(false);

function reviewMeta(s) {
  if (s === 'approved') return { label: '终审通过', type: 'success' };
  if (s === 'returned') return { label: '已退回', type: 'danger' };
  return { label: '待终审', type: 'warning' };
}

function overwriteCount(row) {
  // 列表行没有 logs,用 changeTotal 无法区分覆盖数;详情里有。这里用 note?
  // 后端列表未返回覆盖计数,改为在打开详情时可见;列表用提交单级标记保持简单。
  return row.overwriteCount || 0;
}

async function load() {
  loading.value = true;
  try {
    const data = await api.submissions();
    submissions.value = data.submissions;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function openDetail(row) {
  try {
    const data = await api.submissionDetail(row.id);
    current.value = data.detail;
    detailVisible.value = true;
  } catch (e) {
    ElMessage.error(e.message);
  }
}

async function review(sub, decision) {
  let note = '';
  if (decision === 'returned') {
    try {
      const r = await ElMessageBox.prompt('请填写退回意见(将展示给校对员)', '终审退回', {
        confirmButtonText: '确认退回',
        cancelButtonText: '取消',
        inputType: 'textarea',
        inputPlaceholder: '例如:字号与版心不匹配,请复核后重新提交',
      });
      note = r.value || '';
    } catch {
      return;
    }
  } else {
    try {
      await ElMessageBox.confirm('确认该提交单终审通过?终审后本批次核对结果归档。', '主编终审', {
        confirmButtonText: '终审通过',
        cancelButtonText: '取消',
        type: 'success',
      });
    } catch {
      return;
    }
  }
  reviewing.value = true;
  try {
    const data = await api.review(sub.id, decision, note);
    ElMessage.success(decision === 'approved' ? '已终审通过并归档' : '已退回,校对员可在记录中查看意见');
    if (current.value?.submission.id === sub.id) current.value = data.detail;
    await load();
    // 同步抽屉里的当前对象
    const fresh = submissions.value.find((s) => s.id === sub.id);
    if (fresh && current.value) current.value.submission = { ...current.value.submission, ...fresh };
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    reviewing.value = false;
  }
}

onMounted(load);
</script>

<style scoped>
.detail-wrap {
  padding: 0 20px 20px;
}
.old-val {
  color: var(--yb-text-3);
  text-decoration: line-through;
  font-variant-numeric: tabular-nums;
}
.new-val {
  color: var(--yb-primary-dark);
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
:deep(.el-table__row) {
  cursor: pointer;
}
</style>
