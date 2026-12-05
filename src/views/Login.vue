<template>
  <div class="login-wrap">
    <div class="login-card">
      <div class="login-brand">
        <div class="logo"><el-icon><Notebook /></el-icon></div>
        <div>
          <div class="login-title">年鉴版面校样核对系统</div>
        </div>
      </div>
      <div class="login-sub">年鉴编辑部 · 校样组版面规格核对工作台(本地模拟接口 + SQLite)</div>

      <el-form @submit.prevent="doLogin">
        <el-form-item>
          <el-input
            v-model="username"
            size="large"
            placeholder="账号"
            :prefix-icon="User"
            autocomplete="username"
          />
        </el-form-item>
        <el-form-item>
          <el-input
            v-model="password"
            size="large"
            type="password"
            placeholder="密码"
            :prefix-icon="Lock"
            show-password
            autocomplete="current-password"
            @keyup.enter="doLogin"
          />
        </el-form-item>
        <el-button type="primary" size="large" style="width:100%" :loading="loading" @click="doLogin">
          登录进入工作清单
        </el-button>
      </el-form>

      <div class="demo-accounts">
        <div class="da-title">演示账号(密码均为 123456,点击可快速填充)</div>
        <div class="da-grid">
          <button v-for="a in accounts" :key="a.username" type="button" class="da-btn" @click="fill(a)">
            <div class="da-name">{{ a.name }} · {{ a.roleLabel }}</div>
            <div class="da-role">{{ a.username }} / 123456</div>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { User, Lock, Notebook } from '@element-plus/icons-vue';
import { login } from '../store.js';

const emit = defineEmits(['logged-in']);
const username = ref('zhang');
const password = ref('123456');
const loading = ref(false);

const accounts = [
  { username: 'chief', name: '沈主编', roleLabel: '主编·终审汇总' },
  { username: 'zhang', name: '张校对', roleLabel: '校对一组(约1万行)' },
  { username: 'li', name: '李校对', roleLabel: '校对二组(约1万行)' },
  { username: 'wang', name: '王校对', roleLabel: '校对三组(约1万行)' },
];

function fill(a) {
  username.value = a.username;
  password.value = '123456';
}

async function doLogin() {
  if (!username.value || !password.value) {
    ElMessage.warning('请输入账号和密码');
    return;
  }
  loading.value = true;
  try {
    const user = await login(username.value.trim(), password.value);
    ElMessage.success(`欢迎回来,${user.name}`);
    emit('logged-in', user);
  } catch (e) {
    ElMessage.error(e.message || '登录失败');
  } finally {
    loading.value = false;
  }
}
</script>
