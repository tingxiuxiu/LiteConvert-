// Development orchestrator: starts Vite dev server then launches Electron
// with VITE_DEV_SERVER_URL. Both processes share stdio and are torn down together.
import { spawn } from 'node:child_process';
import { createServer } from 'vite';

const viteServer = await createServer();
await viteServer.listen();
const address = viteServer.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5173;
const devUrl = `http://localhost:${port}`;
console.log(`[dev] Vite ready at ${devUrl}`);

const isWin = process.platform === 'win32';
const electronBin = isWin ? 'node_modules\\.bin\\electron.cmd' : 'node_modules/.bin/electron';

const electronProc = spawn(electronBin, ['.'], {
  stdio: 'inherit',
  env: { ...process.env, VITE_DEV_SERVER_URL: devUrl },
  shell: isWin
});

const shutdown = async (code = 0) => {
  if (!electronProc.killed) electronProc.kill();
  await viteServer.close();
  process.exit(code);
};

electronProc.on('exit', (code) => shutdown(code ?? 0));
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
