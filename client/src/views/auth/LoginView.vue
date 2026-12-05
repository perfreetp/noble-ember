<template>
  <div class="login-wrap">
    <div class="login-card card">
      <div class="login-head">
        <div class="login-logo">光</div>
        <div>
          <h1>皮肤科光疗中心</h1>
          <p>患者光疗疗程排程与执行记录系统</p>
        </div>
      </div>
      <label class="field-label">登录账号</label>
      <input v-model="username" class="input login-input" placeholder="输入账号后回车登录"
             @keyup.enter="onLogin" :disabled="auth.loading" />
      <button class="btn btn-primary login-btn" :disabled="auth.loading || !username.trim()" @click="onLogin">
        {{ auth.loading ? '登录中…' : '登 录' }}
      </button>
      <p v-if="error" class="login-error">{{ error }}</p>
      <div class="quick-login">
        <div class="quick-title">演示账号（点击填充）</div>
        <div class="quick-list">
          <button v-for="a in accounts" :key="a.username" class="btn quick-item" @click="username = a.username">
            <strong>{{ a.username }}</strong><span>{{ a.label }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { useRouter, useRoute } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const router = useRouter();
const route = useRoute();
const username = ref('tech01');
const error = ref('');

const accounts = [
  { username: 'tech01', label: '技师' },
  { username: 'admin', label: '管理员' },
  { username: 'doc01', label: '医生' },
];

const HOME = { admin: '/admin', technician: '/schedule', doctor: '/doctor' };

async function onLogin() {
  error.value = '';
  try {
    const user = await auth.login(username.value.trim());
    router.replace(route.query.redirect || HOME[user.role] || '/schedule');
  } catch (e) {
    error.value = e.message;
  }
}
</script>

<style scoped>
.login-wrap {
  height: 100%; display: flex; align-items: center; justify-content: center;
  background: linear-gradient(135deg, #0f1b2d 0%, #1e3a8a 100%);
}
.login-card { width: 400px; padding: 32px; }
.login-head { display: flex; gap: 14px; align-items: center; margin-bottom: 24px; }
.login-logo {
  width: 52px; height: 52px; border-radius: 12px; flex: none;
  background: linear-gradient(135deg, #3b82f6, #06b6d4);
  color: #fff; font-size: 24px; font-weight: 700;
  display: flex; align-items: center; justify-content: center;
}
h1 { font-size: 18px; margin: 0; }
.login-head p { margin: 4px 0 0; color: var(--muted); font-size: 12.5px; }
.field-label { display: block; font-size: 12.5px; color: var(--muted); margin-bottom: 6px; }
.login-input { width: 100%; }
.login-btn { width: 100%; justify-content: center; margin-top: 14px; padding: 9px; }
.login-error { color: var(--danger); font-size: 12.5px; margin: 10px 0 0; }
.quick-login { margin-top: 22px; border-top: 1px solid var(--border); padding-top: 16px; }
.quick-title { font-size: 12px; color: var(--muted); margin-bottom: 8px; }
.quick-list { display: flex; gap: 8px; }
.quick-item { flex: 1; flex-direction: column; gap: 2px; padding: 8px 4px; font-size: 11.5px; }
.quick-item strong { font-size: 13px; color: var(--primary); }
</style>
