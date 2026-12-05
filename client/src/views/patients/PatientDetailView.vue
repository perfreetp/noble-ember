<template>
  <div class="page">
    <header class="page-head">
      <div>
        <router-link to="/patients" class="back">← 返回患者列表</router-link>
        <h2 class="page-title" style="margin-top:6px">
          {{ patient?.name || '加载中' }}
          <span class="tag tag-gray">{{ patient?.code }}</span>
        </h2>
        <div class="page-sub" v-if="patient">
          {{ patient.gender }} · {{ patient.age }}岁｜{{ patient.diagnosis }}｜主治 {{ patient.doctor_name || '—' }}
        </div>
      </div>
    </header>

    <div class="content">
      <section class="card courses">
        <h3>疗程与剩余次数（跨月自动结转）</h3>
        <div v-if="loadingCourses" class="sk-courses">
          <div v-for="i in 2" :key="i" class="skeleton" style="height: 110px" />
        </div>
        <div v-for="c in courses" :key="c.id" class="course-item">
          <div class="course-top">
            <div>
              <b>{{ c.body_part }}</b>
              <span class="tag tag-blue">{{ c.modality }}</span>
              <span class="tag" :class="c.remaining > 0 ? 'tag-green' : 'tag-gray'">
                剩余 {{ c.remaining }} / {{ c.total }} 次
              </span>
            </div>
            <div class="progress">
              <div class="progress-bar" :style="{ width: (c.completed / c.total) * 100 + '%' }" />
            </div>
          </div>
          <div class="monthly">
            <div v-for="m in c.monthly" :key="m.month" class="month-cell">
              <span class="month-name">{{ m.month }}</span>
              <span class="month-detail">计划 {{ m.planned_sessions }} 次<template v-if="m.carried_in"> · 上月结转 <b class="carry">{{ m.carried_in }}</b></template></span>
            </div>
          </div>
        </div>
      </section>

      <section class="card photos">
        <h3>皮损照片（滚动进入视口自动加载）</h3>
        <div v-if="loadingPhotos" class="photo-grid">
          <div v-for="i in 4" :key="i" class="skeleton" style="height: 180px" />
        </div>
        <div v-else class="photo-grid">
          <figure v-for="p in photos" :key="p.id" class="photo-item">
            <LazyImage :src="p.src" :alt="p.caption" height="180px" />
            <figcaption>
              <div class="photo-cap">{{ p.caption }}</div>
              <div class="photo-date">{{ p.taken_on }}</div>
            </figcaption>
          </figure>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '@/api/http';
import { usePatientStore } from '@/stores/patient';
import LazyImage from '@/components/LazyImage.vue';

const route = useRoute();
const store = usePatientStore();
const pid = Number(route.params.id);

const patient = ref(null);
const courses = ref([]);
const photos = ref([]);
const loadingCourses = ref(true);
const loadingPhotos = ref(true);

onMounted(async () => {
  patient.value = (await api.get('/api/patients')).find(p => p.id === pid)
    || (await api.get(`/api/patients?q=${pid}`))[0];
  store.fetchCourses(pid).then((data) => { courses.value = data; loadingCourses.value = false; });
  store.fetchPhotos(pid).then((data) => { photos.value = data; loadingPhotos.value = false; });
});
</script>

<style scoped>
.page { height: 100%; overflow-y: auto; padding: 18px 20px; display: flex; flex-direction: column; gap: 14px; }
.back { font-size: 12.5px; }
.page-title { margin: 0; font-size: 19px; display: flex; align-items: center; gap: 8px; }
.page-sub { font-size: 12.5px; color: var(--muted); margin-top: 6px; }
.content { display: grid; grid-template-columns: 1.1fr .9fr; gap: 14px; align-items: start; }
.card { padding: 16px 18px; }
h3 { margin: 0 0 14px; font-size: 14.5px; }
.course-item { border: 1px solid var(--border); border-radius: 10px; padding: 12px 14px; margin-bottom: 12px; }
.course-top { display: flex; justify-content: space-between; align-items: center; gap: 12px; }
.course-top b { margin-right: 8px; }
.course-top .tag { margin-right: 6px; }
.progress { width: 130px; height: 8px; background: #eef2f7; border-radius: 99px; overflow: hidden; flex: none; }
.progress-bar { height: 100%; background: linear-gradient(90deg, #3b82f6, #06b6d4); }
.monthly { display: flex; gap: 10px; margin-top: 12px; flex-wrap: wrap; }
.month-cell { background: #f8fafc; border-radius: 8px; padding: 8px 12px; display: flex; flex-direction: column; gap: 3px; }
.month-name { font-size: 12px; font-weight: 700; }
.month-detail { font-size: 11.5px; color: var(--muted); }
.carry { color: var(--warning); }
.sk-courses { display: flex; flex-direction: column; gap: 12px; }
.photo-grid { display: grid; grid-template-columns: 1fr; gap: 12px; }
.photo-item { margin: 0; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
figcaption { padding: 8px 10px; }
.photo-cap { font-size: 12.5px; font-weight: 600; }
.photo-date { font-size: 11px; color: var(--muted); margin-top: 2px; }
@media (max-width: 1100px) { .content { grid-template-columns: 1fr; } }
</style>
