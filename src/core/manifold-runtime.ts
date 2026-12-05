// manifold-3d WASM 运行时单例。
// 浏览器（Vite 构建）：显式从 /vendor/manifold.wasm（public 目录拷贝）加载，
// 避免打包后 emscripten 相对路径找不到 wasm；
// Node 校验脚本：走包内默认定位（glue 以自身 import.meta.url 找到 wasm）。
import ModuleFactory from 'manifold-3d';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type ManifoldRuntime = any;

let promise: Promise<ManifoldRuntime> | null = null;

export function loadManifold(): Promise<ManifoldRuntime> {
  if (promise) return promise;
  promise = (async () => {
    const isBrowser =
      typeof window !== 'undefined' && typeof document !== 'undefined';
    const mod: ManifoldRuntime = isBrowser
      ? await ModuleFactory({
          locateFile: () => `${import.meta.env.BASE_URL}vendor/manifold.wasm`,
        })
      : await ModuleFactory();
    // 根入口是底层绑定；setup() 后挂载高层 Manifold / Mesh / CrossSection
    if (typeof mod.setup === 'function') mod.setup();
    return mod;
  })();
  return promise;
}
