/**
 * 一键并行启动后端接口服务(3001)与 Vite 开发服务器(5173)。
 * 用法: npm run dev
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');
const isWin = process.platform === 'win32';

const procs = [];

function run(name, cmd, args, color) {
  const child = spawn(cmd, args, {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  });
  const prefix = `\x1b[${color}m[${name}]\x1b[0m`;
  child.stdout.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      if (line.trim()) console.log(`${prefix} ${line}`);
    }
  });
  child.stderr.on('data', (d) => {
    for (const line of d.toString().split(/\r?\n/)) {
      if (line.trim()) console.error(`${prefix} ${line}`);
    }
  });
  child.on('exit', (code) => {
    console.log(`${prefix} 进程退出(code=${code})`);
    shutdown(code ?? 0);
  });
  procs.push(child);
}

function shutdown(code) {
  for (const p of procs) {
    if (!p.killed) {
      try {
        if (isWin) spawn('taskkill', ['/pid', String(p.pid), '/T', '/F'], { shell: true });
        else p.kill('SIGTERM');
      } catch {
        /* ignore */
      }
    }
  }
  process.exit(code);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

run('server', isWin ? 'npm.cmd' : 'npm', ['run', 'dev:server'], '36');
setTimeout(() => {
  run('web', isWin ? 'npm.cmd' : 'npm', ['run', 'dev:web'], '35');
}, 1200);
