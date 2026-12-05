<template>
  <Login v-if="!store.user" @logged-in="onLoggedIn" />
  <div v-else class="app-shell">
    <header class="app-header">
      <div class="app-logo">
        <div class="logo"><el-icon><Notebook /></el-icon></div>
        <span>年鉴版面校样核对系统</span>
      </div>
      <nav class="app-nav">
        <button
          v-if="store.user.role === 'proofreader'"
          class="nav-item"
          :class="{ active: view === 'workbench' }"
          @click="view = 'workbench'"
        >
          <el-icon><EditPen /></el-icon> 我的核对清单
        </button>
        <button
          v-if="store.user.role === 'chief'"
          class="nav-item"
          :class="{ active: view === 'dashboard' }"
          @click="view = 'dashboard'"
        >
          <el-icon><DataAnalysis /></el-icon> 终审汇总
        </button>
        <button class="nav-item" :class="{ active: view === 'submissions' }" @click="view = 'submissions'">
          <el-icon><Tickets /></el-icon>
          {{ store.user.role === 'chief' ? '提交记录与终审' : '我的提交记录' }}
        </button>
      </nav>
      <div class="app-user">
        <div class="user-chip">
          <div class="user-avatar">{{ store.user.name.slice(0, 1) }}</div>
          <div class="user-meta">
            <div class="u-name">{{ store.user.name }}</div>
            <div class="u-role">{{ store.user.roleLabel }}</div>
          </div>
        </div>
        <el-tooltip content="退出登录" placement="bottom">
          <el-button circle :icon="SwitchButton" @click="onLogout" />
        </el-tooltip>
      </div>
    </header>

    <main class="app-main">
      <Workbench v-if="view === 'workbench'" key="workbench" />
      <Dashboard v-else-if="view === 'dashboard'" @navigate="onNav" />
      <Submissions v-else-if="view === 'submissions'" key="submissions" />
    </main>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue';
import { ElMessageBox, ElMessage } from 'element-plus';
import { Notebook, EditPen, DataAnalysis, Tickets, SwitchButton } from '@element-plus/icons-vue';
import Login from './views/Login.vue';
import Workbench from './views/Workbench.vue';
import Dashboard from './views/Dashboard.vue';
import Submissions from './views/Submissions.vue';
import { store, restoreUser, loadMeta, loadEntries, logout } from './store.js';

const view = ref('workbench');

function defaultViewForRole() {
  view.value = store.user.role === 'chief' ? 'dashboard' : 'workbench';
}

function onLoggedIn() {
  defaultViewForRole();
}

// 登录成功(store.user 变化)即按角色落地到默认页;
// 不依赖 Login 组件的事件时序(登录后会先拉取清单,Login 可能已卸载)
watch(
  () => store.user?.id || null,
  (id) => {
    if (id) defaultViewForRole();
    else view.value = 'workbench';
  },
);

function onNav(v) {
  view.value = v;
}

async function onLogout() {
  try {
    await ElMessageBox.confirm('退出后本地暂存仍保留在本机,下次登录同一账号可继续。确定退出吗?', '退出登录', {
      confirmButtonText: '退出',
      cancelButtonText: '取消',
    });
    logout();
    ElMessage.success('已退出登录');
  } catch {
    /* 取消 */
  }
}

onMounted(async () => {
  restoreUser();
  if (store.user) {
    defaultViewForRole();
    await Promise.all([loadMeta(), loadEntries()]);
  }
});
</script>

<style scoped>
.app-shell {
  height: 100%;
  display: flex;
  flex-direction: column;
}
.app-main {
  flex: 1;
  min-height: 0;
  overflow: hidden;
}
</style>
