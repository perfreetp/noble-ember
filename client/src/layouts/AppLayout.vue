<template>
  <div class="layout">
    <aside class="sidebar">
      <div class="brand">
        <span class="brand-dot"></span>
        <div>
          <div class="brand-title">光疗中心</div>
          <div class="brand-sub">疗程排程与执行记录</div>
        </div>
      </div>
      <nav class="menu">
        <router-link v-for="m in menus" :key="m.to" :to="m.to" class="menu-item">
          <span class="menu-icon">{{ m.icon }}</span>{{ m.label }}
        </router-link>
      </nav>
      <div class="sidebar-foot">
        <div class="user-box">
          <div class="user-name">{{ auth.user?.name || '…' }}</div>
          <div class="user-role">{{ roleText }}</div>
        </div>
        <button class="btn btn-logout" @click="onLogout">退出登录</button>
      </div>
    </aside>
    <main class="main">
      <router-view v-slot="{ Component }">
        <transition name="fade" mode="out-in">
          <component :is="Component" />
        </transition>
      </router-view>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();

const ROLE_LABEL = { admin: '管理员', technician: '光疗技师', doctor: '主治医生' };
const roleText = computed(() => ROLE_LABEL[auth.role] || '');

const ALL_MENUS = [
  { to: '/schedule', label: '每日排程', icon: '🗓', roles: ['technician', 'admin'] },
  { to: '/patients', label: '患者管理', icon: '👥', roles: ['technician', 'admin', 'doctor'] },
  { to: '/doctor', label: '我的患者·今日', icon: '🩺', roles: ['doctor'] },
  { to: '/summary', label: '当日汇总', icon: '📋', roles: ['technician', 'admin'] },
  { to: '/admin', label: '管理总览', icon: '📊', roles: ['admin'] },
];
const menus = computed(() => ALL_MENUS.filter(m => auth.role && m.roles.includes(auth.role)));

onMounted(async () => {
  try {
    await auth.fetchMe();
  } catch {
    router.replace('/login');
    return;
  }
  // 角色越权保护: 刷新后 /me 拿到角色再校验当前路由
  const need = route.meta.roles;
  if (need && auth.role && !need.includes(auth.role)) {
    router.replace(menus.value[0]?.to || '/login');
  }
});

function onLogout() {
  auth.logout();
  router.replace('/login');
}
</script>

<style scoped>
.layout { display: flex; height: 100%; }
.sidebar {
  width: 224px; flex: none; background: #0f1b2d; color: #cbd5e1;
  display: flex; flex-direction: column; padding: 18px 14px;
}
.brand { display: flex; gap: 10px; align-items: center; padding: 6px 8px 18px; }
.brand-dot {
  width: 38px; height: 38px; border-radius: 10px; flex: none;
  background: linear-gradient(135deg, #3b82f6, #06b6d4);
}
.brand-title { color: #fff; font-weight: 700; font-size: 16px; }
.brand-sub { font-size: 11px; color: #7d8aa1; margin-top: 2px; }
.menu { flex: 1; display: flex; flex-direction: column; gap: 4px; margin-top: 8px; }
.menu-item {
  display: flex; align-items: center; gap: 10px;
  padding: 10px 12px; border-radius: 8px; color: #cbd5e1; font-size: 13.5px;
}
.menu-item:hover { background: #1b2c46; color: #fff; }
.menu-item.router-link-active { background: #2563eb; color: #fff; }
.menu-icon { font-size: 15px; }
.sidebar-foot { border-top: 1px solid #1e3050; padding-top: 14px; display: flex; flex-direction: column; gap: 10px; }
.user-name { color: #fff; font-size: 13.5px; font-weight: 600; }
.user-role { font-size: 11.5px; color: #7d8aa1; margin-top: 2px; }
.btn-logout { width: 100%; justify-content: center; background: transparent; color: #cbd5e1; border-color: #2a3f61; }
.btn-logout:hover { background: #1b2c46; color: #fff; border-color: #3b82f6; }
.main { flex: 1; min-width: 0; overflow: hidden; display: flex; flex-direction: column; }
.fade-enter-active, .fade-leave-active { transition: opacity .15s; }
.fade-enter-from, .fade-leave-to { opacity: 0; }
</style>
