<template>
  <teleport to="body">
    <div v-if="item" class="modal-mask" @pointerdown.self="$emit('close')">
      <div class="modal card">
        <div class="modal-head">
          <div>
            <h3>{{ item.patient_name }} · 第 {{ item.session_no }} 次光疗</h3>
            <p>{{ item.patient_code }}｜{{ item.body_part }}｜{{ item.modality }}｜{{ cabinName }}</p>
          </div>
          <button class="modal-x" @click="$emit('close')">×</button>
        </div>

        <div class="info-grid">
          <div><span>计划时间</span><b>{{ fmtMin(item.start_min) }}–{{ fmtMin(item.start_min + item.duration_min) }}</b></div>
          <div><span>计划剂量</span><b>{{ item.planned_dose }} mJ</b></div>
          <div><span>反应阈值</span><b>≥ {{ item.reaction_threshold + 1 }} 级需复核</b></div>
        </div>

        <label class="form-label">本次照射剂量 (mJ)</label>
        <input v-model.number="dose" type="number" min="0" step="50" class="input form-input" />

        <label class="form-label">皮肤反应分级</label>
        <div class="grade-row">
          <button v-for="g in 4" :key="g" class="grade-btn"
                  :class="{ active: grade === g, over: g > item.reaction_threshold }"
                  @click="grade = g">
            <b>{{ g }}</b><span>{{ REACTION_LABEL[g] }}</span>
          </button>
        </div>

        <transition name="pop">
          <div v-if="overThreshold" class="review-alert">
            <div class="review-title">⚠ 反应分级超过该患者阈值（{{ item.reaction_threshold }} 级）</div>
            <div class="review-sub">请技师复核皮肤状况，必要时下调下次剂量并通知主治医生；该疗次将在排程中标黄。</div>
            <label class="confirm-line">
              <input v-model="confirmed" type="checkbox" />
              我已现场复核并确认本次记录
            </label>
          </div>
        </transition>

        <label class="form-label">备注</label>
        <textarea v-model="note" class="input form-input note" rows="2" placeholder="可选，记录皮损变化、患者主诉等"></textarea>

        <div v-if="error" class="form-error">{{ error }}</div>
        <div class="modal-foot">
          <button class="btn" @click="$emit('close')">取消</button>
          <button class="btn btn-primary" :disabled="saving || (overThreshold && !confirmed)" @click="onSubmit">
            {{ saving ? '提交中…' : overThreshold ? '复核后确认提交' : '提交执行记录' }}
          </button>
        </div>
      </div>
    </div>
  </teleport>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { api } from '@/api/http';
import { fmtMin, REACTION_LABEL } from '@/utils/timeline';

const props = defineProps({
  item: { type: Object, default: null },
  cabins: { type: Array, default: () => [] },
});
const emit = defineEmits(['close', 'submitted']);

const dose = ref(null);
const grade = ref(null);
const note = ref('');
const confirmed = ref(false);
const saving = ref(false);
const error = ref('');

const cabinName = computed(() =>
  props.cabins.find(c => c.id === props.item?.cabin_id)?.name || '');
const overThreshold = computed(() =>
  grade.value != null && grade.value > props.item.reaction_threshold);

watch(() => props.item, (v) => {
  if (v) {
    dose.value = v.actual_dose_mj ?? v.planned_dose;
    grade.value = v.reaction_grade ?? null;
    note.value = v.note || '';
    confirmed.value = false;
    error.value = '';
  }
});

async function onSubmit() {
  if (dose.value == null || dose.value < 0) { error.value = '请填写有效的照射剂量'; return; }
  if (grade.value == null) { error.value = '请选择皮肤反应分级'; return; }
  saving.value = true;
  try {
    const result = await api.put(`/api/sessions/${props.item.id}/execute`, {
      actual_dose_mj: dose.value,
      reaction_grade: grade.value,
      note: note.value,
    });
    emit('submitted', result);
  } catch (e) {
    error.value = e.message;
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.modal-mask {
  position: fixed; inset: 0; z-index: 100;
  background: rgba(15,23,42,.45); display: flex; align-items: center; justify-content: center;
}
.modal { width: 480px; max-width: calc(100vw - 32px); padding: 22px 24px; }
.modal-head { display: flex; justify-content: space-between; align-items: flex-start; }
h3 { margin: 0; font-size: 16px; }
.modal-head p { margin: 4px 0 0; font-size: 12px; color: var(--muted); }
.modal-x { border: none; background: none; font-size: 22px; color: var(--muted); cursor: pointer; line-height: 1; }
.info-grid {
  display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px;
  background: #f8fafc; border-radius: 8px; padding: 10px 12px; margin: 14px 0;
}
.info-grid span { display: block; font-size: 11px; color: var(--muted); margin-bottom: 3px; }
.info-grid b { font-size: 12.5px; }
.form-label { display: block; font-size: 12.5px; color: var(--muted); margin: 12px 0 6px; }
.form-input { width: 100%; }
.note { resize: vertical; }
.grade-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.grade-btn {
  border: 1px solid var(--border); border-radius: 8px; background: #fff;
  padding: 10px 4px; cursor: pointer; display: flex; flex-direction: column; gap: 3px;
  font-size: 11px; color: var(--muted);
}
.grade-btn b { font-size: 16px; color: var(--fg); }
.grade-btn.active { border-color: var(--primary); background: var(--primary-soft); color: var(--primary); }
.grade-btn.over span { color: var(--warning); }
.grade-btn.over.active { border-color: var(--warning); background: var(--warning-bg); color: var(--warning); }
.review-alert {
  margin-top: 12px; padding: 12px 14px; border-radius: 8px;
  background: var(--warning-bg); border: 1px solid #fcd34d;
}
.review-title { font-size: 13px; font-weight: 700; color: #92400e; }
.review-sub { font-size: 12px; color: #a16207; margin-top: 4px; line-height: 1.6; }
.confirm-line { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: #92400e; margin-top: 10px; cursor: pointer; }
.pop-enter-active { transition: all .2s; }
.pop-enter-from { opacity: 0; transform: translateY(-6px); }
.form-error { color: var(--danger); font-size: 12.5px; margin-top: 10px; }
.modal-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 18px; }
</style>
