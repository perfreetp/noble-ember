/** 同时启动 Node 接口服务与 Vite 开发服务器（Ctrl+C 一起退出） */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const children = [];

function prefixStream(child, name) {
  child.stdout.on('data', (d) => process.stdout.write(`\x1b[36m[${name}]\x1b[0m ${d}`));
  child.stderr.on('data', (d) => process.stderr.write(`\x1b[33m[${name}]\x1b[0m ${d}`));
}

const server = spawn(process.execPath, [path.join(root, 'server', 'index.js')], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
prefixStream(server, 'api');
children.push(server);

const client = spawn(isWin ? 'npm.cmd' : 'npm', ['--prefix', path.join(root, 'client'), 'run', 'dev'], {
  cwd: root, stdio: ['ignore', 'pipe', 'pipe'], shell: isWin,
});
prefixStream(client, 'web');
children.push(client);

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  for (const c of children) {
    try {
      if (process.platform === 'win32') spawn('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' });
      else c.kill('SIGTERM');
    } catch { /* ignore */ }
  }
  setTimeout(() => process.exit(0), 500);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
