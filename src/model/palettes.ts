import type { Palette } from './types';

export const PALETTES: Palette[] = [
  {
    id: 'aurora-red',
    name: '极光红金',
    paper: '#f6f1e7',
    paperSide: '#e7ddcb',
    paperTop: '#fbf7ee',
    ink: '#2b2620',
    brand: '#b3262e',
    brandSoft: '#e8d5d0',
    product: {
      body: '#d9b8a3',
      bodyDark: '#b98d74',
      cap: '#c9a25f',
      label: '#fbf7ee',
      accent: '#b3262e',
      ink: '#2b2620',
    },
    dim: 0.55,
    dark: false,
  },
  {
    id: 'forest',
    name: '森绿墨韵',
    paper: '#eef3ea',
    paperSide: '#d7e1d0',
    paperTop: '#f4f7f0',
    ink: '#1f3328',
    brand: '#2f6b4f',
    brandSoft: '#d3e2d8',
    product: {
      body: '#7fa98c',
      bodyDark: '#4f7a63',
      cap: '#d8b25e',
      label: '#f7faf4',
      accent: '#2f6b4f',
      ink: '#1f3328',
    },
    dim: 0.52,
    dark: false,
  },
  {
    id: 'ocean',
    name: '深海蓝调',
    paper: '#eaf0f6',
    paperSide: '#d0dcea',
    paperTop: '#f3f7fb',
    ink: '#16263a',
    brand: '#1d4e89',
    brandSoft: '#d2dfef',
    product: {
      body: '#5b8bb8',
      bodyDark: '#335d86',
      cap: '#c9a25f',
      label: '#f4f8fc',
      accent: '#1d4e89',
      ink: '#16263a',
    },
    dim: 0.55,
    dark: false,
  },
  {
    id: 'midnight',
    name: '暗夜紫晶',
    paper: '#2a2733',
    paperSide: '#201d29',
    paperTop: '#34303f',
    ink: '#f2eef7',
    brand: '#8b5cf6',
    brandSoft: '#4a3d72',
    product: {
      body: '#6d5b9e',
      bodyDark: '#4a3d72',
      cap: '#e0b36b',
      label: '#3a3548',
      accent: '#a78bfa',
      ink: '#f2eef7',
    },
    dim: 0.62,
    dark: true,
  },
  {
    id: 'morandi',
    name: '莫兰迪粉',
    paper: '#f3e9e7',
    paperSide: '#e3d2cf',
    paperTop: '#f8f1ef',
    ink: '#4a3f3d',
    brand: '#c07a72',
    brandSoft: '#ecd9d5',
    product: {
      body: '#d9a79e',
      bodyDark: '#b57f77',
      cap: '#b9a07a',
      label: '#fbf4f2',
      accent: '#c07a72',
      ink: '#4a3f3d',
    },
    dim: 0.5,
    dark: false,
  },
];

export function getPalette(id: string, customPaper?: string | null, customBrand?: string | null): Palette {
  const base = PALETTES.find((p) => p.id === id) ?? PALETTES[0];
  return {
    ...base,
    paper: customPaper ?? base.paper,
    brand: customBrand ?? base.brand,
    brandSoft: customBrand ? shade(customBrand, 0.82) : base.brandSoft,
    product: {
      ...base.product,
      accent: customBrand ?? base.product.accent,
    },
  };
}

/** 颜色变亮/变暗：amt 0..1，向白/黑混合 */
export function shade(hex: string, amt: number): string {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  const target = amt >= 0.5 ? 255 : 0;
  const t = amt >= 0.5 ? (amt - 0.5) * 2 : (0.5 - amt) * 2;
  r = Math.round(r + (target - r) * t);
  g = Math.round(g + (target - g) * t);
  b = Math.round(b + (target - b) * t);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}
