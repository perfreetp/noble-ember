// 三套主题:亮色 / 暗色 / 单位品牌色(森林绿)
// 统一变量管理:antd token + CSS 变量同源,切换时只改 data-theme 与 ConfigProvider,颜色平滑过渡。
import { theme as antdTheme } from 'antd';

export const THEME_KEYS = ['light', 'dark', 'brand'];
export const THEME_LABELS = { light: '亮色', dark: '暗色', brand: '品牌绿' };

export const THEME_DEFS = {
  light: {
    algorithm: antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: '#2f6f4f',
      colorInfo: '#2f6f4f',
      colorBgLayout: '#f5f7fa',
      colorBgContainer: '#ffffff',
      borderRadius: 8,
    },
    cssVars: {
      '--app-bg': '#f5f7fa',
      '--app-surface': '#ffffff',
      '--app-surface-2': '#f0f3f6',
      '--app-text': '#1f2933',
      '--app-text-secondary': '#6b7280',
      '--app-border': '#e3e8ee',
      '--app-accent': '#2f6f4f',
      '--app-accent-soft': 'rgba(47,111,79,0.10)',
      '--app-shadow': '0 1px 3px rgba(16,24,40,0.08)',
    },
  },
  dark: {
    algorithm: antdTheme.darkAlgorithm,
    token: {
      colorPrimary: '#5fb383',
      colorInfo: '#5fb383',
      colorBgLayout: '#10151c',
      colorBgContainer: '#1a2230',
      borderRadius: 8,
    },
    cssVars: {
      '--app-bg': '#10151c',
      '--app-surface': '#1a2230',
      '--app-surface-2': '#232d3d',
      '--app-text': '#e5eaf1',
      '--app-text-secondary': '#93a1b3',
      '--app-border': '#2c3a4e',
      '--app-accent': '#5fb383',
      '--app-accent-soft': 'rgba(95,179,131,0.16)',
      '--app-shadow': '0 1px 3px rgba(0,0,0,0.5)',
    },
  },
  brand: {
    algorithm: antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: '#1b5e20',
      colorInfo: '#1b5e20',
      colorBgLayout: '#eef6f0',
      colorBgContainer: '#ffffff',
      borderRadius: 8,
    },
    cssVars: {
      '--app-bg': '#eef6f0',
      '--app-surface': '#ffffff',
      '--app-surface-2': '#e2efe6',
      '--app-text': '#14261a',
      '--app-text-secondary': '#4f6b58',
      '--app-border': '#cfe3d5',
      '--app-accent': '#1b5e20',
      '--app-accent-soft': 'rgba(27,94,32,0.10)',
      '--app-shadow': '0 1px 3px rgba(20,60,30,0.10)',
    },
  },
};

export function applyCssVars(themeKey) {
  const vars = THEME_DEFS[themeKey].cssVars;
  const root = document.documentElement;
  root.dataset.theme = themeKey;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.style.background = vars['--app-bg'];
}
