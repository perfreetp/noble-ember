import { createRouter, createWebHashHistory } from 'vue-router';
import { getToken } from '@/api/http';

// 每个模块独立 chunk, 首屏只加载登录页与通用布局
const routes = [
  { path: '/login', name: 'login', component: () => import('@/views/auth/LoginView.vue'), meta: { public: true } },
  {
    path: '/',
    component: () => import('@/layouts/AppLayout.vue'),
    children: [
      { path: '', redirect: '/schedule' },
      {
        path: 'schedule',
        name: 'schedule',
        component: () => import('@/views/schedule/ScheduleView.vue'),
        meta: { roles: ['technician', 'admin'], title: '每日排程' },
      },
      {
        path: 'patients',
        name: 'patients',
        component: () => import('@/views/patients/PatientListView.vue'),
        meta: { roles: ['technician', 'admin', 'doctor'], title: '患者管理' },
      },
      {
        path: 'patients/:id',
        name: 'patient-detail',
        component: () => import('@/views/patients/PatientDetailView.vue'),
        meta: { roles: ['technician', 'admin', 'doctor'], title: '患者详情' },
      },
      {
        path: 'doctor',
        name: 'doctor-today',
        component: () => import('@/views/doctor/DoctorView.vue'),
        meta: { roles: ['doctor'], title: '我的患者(今日)' },
      },
      {
        path: 'summary',
        name: 'summary',
        component: () => import('@/views/summary/DailySummaryView.vue'),
        meta: { roles: ['technician', 'admin'], title: '当日汇总' },
      },
      {
        path: 'admin',
        name: 'admin',
        component: () => import('@/views/admin/AdminView.vue'),
        meta: { roles: ['admin'], title: '管理总览' },
      },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/schedule' },
];

const router = createRouter({
  history: createWebHashHistory(),
  routes,
});

router.beforeEach((to) => {
  if (to.meta.public) return true;
  if (!getToken()) return { name: 'login', query: { redirect: to.fullPath } };
  return true;
});

// 角色校验在布局内结合 auth.user 做(刷新后需先 /me), 这里保留 meta 供菜单与守卫复用
export default router;
