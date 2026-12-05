<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h2 class="page-title">患者管理</h2>
        <div class="page-sub">长列表虚拟滚动，仅渲染可视区行；进入详情后皮损照片进入视口才加载</div>
      </div>
      <div class="filter">
        <input v-model="keyword" class="input" placeholder="搜索姓名 / 病历号" @keyup.enter="reload" />
        <button class="btn btn-primary" @click="reload">搜索</button>
      </div>
    </header>

    <div class="card list-card">
      <div class="list-head">
        <div class="col-code">病历号</div>
        <div class="col-name">姓名</div>
        <div class="col-gender">性别/年龄</div>
        <div class="col-diag">诊断</div>
        <div class="col-doc">主治医生</div>
        <div class="col-action"></div>
      </div>

      <div v-if="store.loading" class="sk-wrap">
        <div v-for="i in 12" :key="i" class="sk-line">
          <div class="skeleton" style="height: 18px; width: 70px" />
          <div class="skeleton" style="height: 18px; width: 60px" />
          <div class="skeleton" style="height: 18px; width: 90px" />
          <div class="skeleton" style="height: 18px; width: 140px" />
          <div class="skeleton" style="height: 18px; width: 80px" />
        </div>
      </div>

      <VirtualList
        v-else
        class="vlist"
        :items="store.list"
        :item-height="56"
        loading="false"
        empty-text="未找到匹配患者"
      >
        <template #default="{ item }">
          <div class="list-row" @click="goDetail(item.id)">
            <div class="col-code">{{ item.code }}</div>
            <div class="col-name"><b>{{ item.name }}</b></div>
            <div class="col-gender">{{ item.gender }} · {{ item.age }}岁</div>
            <div class="col-diag">{{ item.diagnosis }}</div>
            <div class="col-doc">{{ item.doctor_name || '—' }}</div>
            <div class="col-action"><span class="link">查看详情 →</span></div>
          </div>
        </template>
      </VirtualList>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { usePatientStore } from '@/stores/patient';
import { useAuthStore } from '@/stores/auth';
import VirtualList from '@/components/VirtualList.vue';

const store = usePatientStore();
const auth = useAuthStore();
const router = useRouter();
const keyword = ref('');

onMounted(() => reload());

async function reload() {
  const params = { q: keyword.value };
  // 医生角色只拉自己的患者
  if (auth.isDoctor) params.doctor_id = auth.user.id;
  await store.fetchList(params);
}
function goDetail(id) {
  router.push(`/patients/${id}`);
}
</script>

<style scoped>
.page { display: flex; flex-direction: column; height: 100%; padding: 18px 20px; gap: 14px; min-height: 0; }
.page-title { margin: 0; font-size: 19px; }
.page-sub { font-size: 12.5px; color: var(--muted); margin-top: 4px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; }
.filter { display: flex; gap: 8px; }
.list-card { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.list-head, .list-row {
  display: grid; grid-template-columns: 90px 100px 110px 1fr 110px 110px;
  align-items: center; gap: 10px; padding: 0 16px;
}
.list-head { height: 44px; flex: none; background: #f8fafc; border-bottom: 1px solid var(--border); font-size: 12px; color: var(--muted); }
.list-row { height: 56px; border-bottom: 1px solid #f1f5f9; cursor: pointer; font-size: 13px; }
.list-row:hover { background: #f8fafc; }
.link { color: var(--primary); font-size: 12.5px; }
.vlist { flex: 1; min-height: 0; }
.sk-wrap { padding: 8px 16px; }
.sk-line { display: grid; grid-template-columns: 90px 100px 110px 1fr 110px; gap: 10px; align-items: center; height: 56px; }
</style>
