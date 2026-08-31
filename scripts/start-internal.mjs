import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const projectRoot = process.cwd();
const serverDirectory = resolve(projectRoot, 'dist/server');
const child = spawn(process.execPath, [
  resolve(projectRoot, 'node_modules/wrangler/bin/wrangler.js'),
  'dev', '--config', 'wrangler.json',
  '--ip', '127.0.0.1', '--port', '3000', '--local',
  '--persist-to', resolve(projectRoot, '.wrangler/internal-production'),
  '--env-file', resolve(projectRoot, '.dev.vars'),
  '--var', 'FMS_APP_ENVIRONMENT:local-production',
  '--var', 'FMS_TRUSTED_HOSTS:127.0.0.1:3000,localhost:3000',
], {
  env: {
    ...process.env,
    FMS_APP_ENVIRONMENT: 'local-production',
    FMS_TRUSTED_HOSTS: '127.0.0.1:3000,localhost:3000',
    WRANGLER_LOG_PATH: resolve(projectRoot, '.wrangler/logs'),
    WRANGLER_WRITE_LOGS: 'false',
  },
  cwd: serverDirectory,
  stdio: 'inherit',
  windowsHide: true,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => child.kill(signal));
}

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exitCode = code ?? 1;
});
