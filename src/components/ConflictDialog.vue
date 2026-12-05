<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="(v) => emit('update:modelValue', v)"
    title="提交冲突:以下行已被其他校样员修改"
    width="820px"
    :close-on-click-modal="false"
    class="conflict-dialog"
  >
    <el-alert type="warning" :closable="false" show-icon style="margin-bottom:14px">
      <template #title>
        本次提交采用整单事务:检测到 {{ groups.length }} 行在你加载清单后被其他校样员改动,服务端已整体回滚,你的暂存<strong>一条都没有丢</strong>。
        请逐行决定:用你的修改<strong>覆盖</strong>对方,还是<strong>保留</strong>服务器上的新版本(放弃本行暂存)。
      </template>
    </el-alert>

    <div style="display:flex;gap:8px;margin-bottom:12px">
      <el-button size="small" @click="setAll('overwrite')">全部覆盖为我的修改</el-button>
      <el-button size="small" type="success" plain @click="setAll('keep')">全部保留服务器版本</el-button>
    </div>

    <div class="conflict-list">
      <div
        v-for="g in groups"
        :key="g.entryId"
        class="conflict-row"
        :class="decisionMap[g.entryId] === 'overwrite' ? 'cr-overwrite' : 'cr-keep'"
      >
        <div style="display:flex;align-items:center;gap:10px">
          <el-icon color="#e5484d" :size="18"><WarningFilled /></el-icon>
          <div style="min-width:0;flex:1">
            <div style="font-weight:700;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
              {{ g.name }}
            </div>
            <div class="yb-small yb-muted">
              条目 #{{ g.entryId }} · 服务器版本 v{{ g.serverVersion }} ·
              对方修改人:{{ g.serverUpdatedBy || '其他校样员' }}
              <template v-if="g.serverUpdatedAt"> · {{ fmtTime(g.serverUpdatedAt) }}</template>
            </div>
          </div>
          <el-radio-group v-model="decisionMap[g.entryId]" size="small">
            <el-radio-button value="overwrite">覆盖为我的</el-radio-button>
            <el-radio-button value="keep">保留服务器</el-radio-button>
          </el-radio-group>
        </div>

        <div v-for="cf in g.fields" :key="cf.field" class="conflict-fields">
          <div class="cf-box">
            <span class="cf-tag">原值(你加载时) · {{ cf.fieldLabel }}</span>
            <span class="cf-val">{{ fmtNum(cf.baseValue) }}</span>
          </div>
          <el-icon><Right /></el-icon>
          <div class="cf-box mine">
            <span class="cf-tag">你的暂存值</span>
            <span class="cf-val">{{ fmtNum(cf.myValue) }}</span>
          </div>
          <el-icon><Switch /></el-icon>
          <div class="cf-box server">
            <span class="cf-tag">服务器最新值(对方改后)</span>
            <span class="cf-val">{{ fmtNum(cf.serverValue) }}</span>
          </div>
        </div>
      </div>
    </div>

    <template #footer>
      <el-button @click="emit('update:modelValue', false)">取消,回去再看看</el-button>
      <el-button type="primary" :loading="submitting" @click="confirm">
        按以上决定重新提交({{ overwriteCount }} 行覆盖 / {{ keepCount }} 行保留)
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, watch } from 'vue';
import { WarningFilled, Right, Switch } from '@element-plus/icons-vue';
import { fmtNum, fmtTime } from '../../shared/fields.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  conflicts: { type: Array, default: () => [] },
  submitting: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'confirm']);

// 按条目(冲突行)分组;同一行多个字段的冲突合并展示,决定按行生效
const groups = computed(() => {
  const map = new Map();
  for (const c of props.conflicts) {
    if (!map.has(c.entryId)) {
      map.set(c.entryId, {
        entryId: c.entryId,
        name: c.name,
        serverVersion: c.serverVersion,
        serverUpdatedBy: c.serverUpdatedBy,
        serverUpdatedAt: c.serverUpdatedAt,
        fields: [],
      });
    }
    map.get(c.entryId).fields.push(c);
  }
  return [...map.values()];
});

// 每行的裁决决定用响应式映射保存,保证单选选中态与底部计数实时更新
const decisionMap = reactive({});

watch(
  () => props.conflicts,
  (list) => {
    for (const k of Object.keys(decisionMap)) delete decisionMap[k];
    for (const c of list) {
      if (decisionMap[c.entryId] === undefined) decisionMap[c.entryId] = 'overwrite'; // 默认覆盖本人修改
    }
  },
  { immediate: true },
);

const overwriteCount = computed(() => groups.value.filter((g) => decisionMap[g.entryId] === 'overwrite').length);
const keepCount = computed(() => groups.value.filter((g) => decisionMap[g.entryId] === 'keep').length);

function setAll(d) {
  for (const g of groups.value) decisionMap[g.entryId] = d;
}

function confirm() {
  const decisions = {};
  for (const g of groups.value) decisions[g.entryId] = decisionMap[g.entryId] || 'overwrite';
  emit('confirm', decisions);
}
</script>

<style scoped>
.conflict-list {
  max-height: 56vh;
  overflow-y: auto;
  padding-right: 4px;
}
</style>
