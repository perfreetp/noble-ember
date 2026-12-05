<template>
  <div class="yb-page dashboard">
    <div class="page-head">
      <div>
        <h2>终审汇总</h2>
        <p>整本年鉴版面规格核对进度、各栏目完成度、各校样员工作量与最近提交动态;主编在此查看结果并做终审。</p>
      </div>
      <el-button :icon="Refresh" :loading="loading" @click="load">刷新汇总</el-button>
    </div>

    <div v-loading="loading" class="dash-body">
      <div class="stat-cards">
        <div class="yb-card stat-card">
          <div class="sc-icon" style="background:#eaf1ff;color:#1f5eff"><el-icon :size="24"><Files /></el-icon></div>
          <div>
            <div class="sc-val">{{ s.total.toLocaleString() }}</div>
            <div class="sc-label">清单条目总行数</div>
          </div>
        </div>
        <div class="yb-card stat-card">
          <div class="sc-icon" style="background:#e8f7ef;color:#18a058"><el-icon :size="24"><CircleCheck /></el-icon></div>
          <div>
            <div class="sc-val">{{ s.submitted.toLocaleString() }}</div>
            <div class="sc-label">已提交修订行({{ pct(s.submitted, s.total) }}%)</div>
          </div>
        </div>
        <div class="yb-card stat-card">
          <div class="sc-icon" style="background:#fff4e0;color:#f0a020"><el-icon :size="24"><Clock /></el-icon></div>
          <div>
            <div class="sc-val">{{ s.pending.toLocaleString() }}</div>
            <div class="sc-label">待核对行</div>
          </div>
        </div>
        <div class="yb-card stat-card">
          <div class="sc-icon" style="background:#f0ecff;color:#6d4aff"><el-icon :size="24"><Promotion /></el-icon></div>
          <div>
            <div class="sc-val">{{ s.subCount }} <span style="font-size:14px;color:var(--yb-text-3)">单</span></div>
            <div class="sc-label">累计提交 · {{ s.changeCount }} 项改动</div>
          </div>
        </div>
        <div class="yb-card stat-card">
          <div class="sc-icon" style="background:#e6f7f8;color:#0ea5b7"><el-icon :size="24"><Finished /></el-icon></div>
          <div>
            <div class="sc-val">{{ s.reviewApproved }} <span style="font-size:14px;color:var(--yb-text-3)">/ {{ s.subCount }}</span></div>
            <div class="sc-label">终审通过(待审 {{ s.reviewPending }})</div>
          </div>
        </div>
      </div>

      <div class="dash-grid">
        <div class="yb-card panel">
          <div class="panel-title">各栏目核对进度</div>
          <div class="section-list">
            <div v-for="sec in s.bySection" :key="sec.section" class="section-bar-row">
              <span :title="sec.section">{{ sec.section }}</span>
              <div class="section-bar-track">
                <div class="section-bar-fill" :style="{ width: pct(sec.submitted, sec.total) + '%' }"></div>
              </div>
              <span class="yb-small yb-muted" style="text-align:right">
                {{ sec.submitted }}/{{ sec.total }}
              </span>
            </div>
          </div>
        </div>

        <div class="yb-card panel">
          <div class="panel-title">校样员工作清单</div>
          <el-table :data="s.byUser" size="default" stripe>
            <el-table-column prop="name" label="校对员" width="90">
              <template #default="{ row }">
                <b>{{ row.name }}</b>
              </template>
            </el-table-column>
            <el-table-column prop="roleLabel" label="分组" min-width="90" />
            <el-table-column prop="assigned" label="分配行" width="80" align="center" />
            <el-table-column label="已提交" width="90" align="center">
              <template #default="{ row }">
                <span style="color:var(--yb-ok);font-weight:700">{{ row.done }}</span>
              </template>
            </el-table-column>
            <el-table-column label="完成率" min-width="120">
              <template #default="{ row }">
                <el-progress :percentage="pct(row.done, row.assigned)" :stroke-width="8" />
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>

      <div class="dash-grid two">
        <div class="yb-card panel">
          <div class="panel-title">
            最近提交批次
            <el-button link type="primary" size="small" @click="goRecords">前往提交记录终审 →</el-button>
          </div>
          <el-table :data="s.recent" size="small" stripe>
            <el-table-column label="时间" width="160">
              <template #default="{ row }">{{ fmtTime(row.createdAt) }}</template>
            </el-table-column>
            <el-table-column prop="userName" label="提交人" width="100" />
            <el-table-column label="规模" min-width="160">
              <template #default="{ row }">{{ row.rowCount }} 行 / {{ row.changeCount }} 项</template>
            </el-table-column>
          </el-table>
        </div>

        <div class="yb-card panel">
          <div class="panel-title">最近修改流水(谁改过哪些行)</div>
          <div class="log-list">
            <div v-for="(l, i) in s.recentLogs" :key="i" class="log-item">
              <el-avatar :size="30" class="log-avatar">{{ l.userName.slice(0, 1) }}</el-avatar>
              <div style="min-width:0;flex:1">
                <div class="log-line1">
                  <b>{{ l.userName }}</b>
                  <span class="yb-muted">{{ fmtTime(l.createdAt) }}</span>
                </div>
                <div class="log-line2">
                  修改《{{ l.entryName }}》的{{ l.fieldLabel }}:
                  <span class="old-v">{{ fmtNum(l.oldValue) }}</span>
                  <el-icon><Right /></el-icon>
                  <span class="new-v">{{ fmtNum(l.newValue) }}</span>
                  <el-tag v-if="l.conflictResolution === 'overwrite'" type="warning" size="small" style="margin-left:6px">覆盖冲突</el-tag>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { ElMessage } from 'element-plus';
import { Refresh, Files, CircleCheck, Clock, Promotion, Finished, Right } from '@element-plus/icons-vue';
import { api } from '../api.js';
import { fmtNum, fmtTime } from '../../shared/fields.js';

const emit = defineEmits(['navigate']);
const loading = ref(false);
const s = ref({
  total: 0, submitted: 0, pending: 0, subCount: 0, changeCount: 0,
  reviewPending: 0, reviewApproved: 0, reviewReturned: 0,
  bySection: [], byUser: [], recent: [], recentLogs: [],
});

function pct(a, b) {
  if (!b) return 0;
  return Math.round((a / b) * 10000) / 100; // 百分比保留两位小数
}

async function load() {
  loading.value = true;
  try {
    const data = await api.summary();
    s.value = data.summary;
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

function goRecords() {
  emit('navigate', 'submissions');
}

onMounted(load);
</script>

<style scoped>
.dash-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding-right: 2px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dash-grid {
  display: grid;
  grid-template-columns: 1.15fr 1fr;
  gap: 12px;
}
.dash-grid.two {
  grid-template-columns: 1fr 1.2fr;
}
@media (max-width: 1280px) {
  .dash-grid,
  .dash-grid.two {
    grid-template-columns: 1fr;
  }
}
.panel {
  padding: 14px 16px;
}
.panel-title {
  font-size: 15px;
  font-weight: 700;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.section-list {
  max-height: 320px;
  overflow-y: auto;
  padding-right: 4px;
}
.log-list {
  max-height: 320px;
  overflow-y: auto;
}
.log-item {
  display: flex;
  gap: 10px;
  padding: 8px 0;
  border-bottom: 1px dashed var(--yb-border);
}
.log-item:last-child {
  border-bottom: none;
}
.log-avatar {
  background: linear-gradient(135deg, #2b6cff, #7aa2ff);
  color: #fff;
  font-size: 13px;
  flex: 0 0 auto;
}
.log-line1 {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  font-size: 13px;
}
.log-line1 .yb-muted {
  font-size: 11.5px;
}
.log-line2 {
  font-size: 12.5px;
  color: var(--yb-text-2);
  margin-top: 2px;
  line-height: 1.5;
  word-break: break-all;
}
.old-v {
  text-decoration: line-through;
  color: var(--yb-text-3);
  margin: 0 2px;
}
.new-v {
  color: var(--yb-primary-dark);
  font-weight: 700;
  margin: 0 2px;
}
</style>
