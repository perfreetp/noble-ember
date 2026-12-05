/** Node 26 注册自定义 ESM resolve 钩子的入口（registerHooks 为新 API） */
import { registerHooks } from 'node:module';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\.[a-zA-Z0-9]+$/.test(specifier)) {
      const candidates = [
        new URL(`${specifier}.js`, context.parentURL),
        new URL(`${specifier}.jsx`, context.parentURL),
        new URL(`${specifier}/index.js`, context.parentURL),
        new URL(`${specifier}/index.jsx`, context.parentURL),
      ];
      for (const candidate of candidates) {
        if (existsSync(fileURLToPath(candidate))) {
          return { url: candidate.href, shortCircuit: true };
        }
      }
    }
    return nextResolve(specifier, context);
  },
});
