'use strict';

/**
 * Electron integration smoke test (run under xvfb on headless Linux).
 * Boots the real main-process IPC + preload bridge, loads the production
 * renderer build, then drives the complete flow through window.api:
 * mount -> engine info -> scan -> probe -> convert -> progress -> output files.
 *
 * Usage: xvfb-run -a electron scripts/smoke-electron.cjs
 * Exit code 0 = pass, 1 = fail.
 */

const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

const { SettingsStore } = require('../electron/store');
const { registerIpc } = require('../electron/ipc');

// Headless container / root CI environments need these switches.
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
app.commandLine.appendSwitch('disable-dev-shm-usage');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'liteconvert-smoke-'));
app.setPath('userData', path.join(tmpRoot, 'userdata'));

const results = [];
function check(name, condition, detail) {
  results.push({ name, pass: Boolean(condition), detail });
  console.log(`${condition ? '  \u2713' : '  \u2717'} ${name}${detail ? ` — ${detail}` : ''}`);
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => (stderr += d));
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(stderr.slice(-400)))));
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runSmoke() {
  const store = new SettingsStore(app.getPath('userData'));
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 820,
    webPreferences: {
      preload: path.join(__dirname, '..', 'electron', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  registerIpc(win, store);

  const rendererErrors = [];
  win.webContents.on('console-message', (_event, level, message) => {
    // level: 0 verbose, 1 info, 2 warning, 3 error
    if (level >= 3) rendererErrors.push(message);
  });
  win.webContents.on('render-process-gone', (_e, details) => {
    console.error('RENDER PROCESS GONE', details);
    process.exit(1);
  });

  await win.loadFile(path.join(__dirname, '..', 'dist', 'renderer', 'index.html'));
  await sleep(1800);

  // 1. Renderer mounted with the secure bridge.
  const mount = await win.webContents.executeJavaScript(`({
    hasApi: !!window.api,
    rootChildren: document.getElementById('root').children.length,
    formatTiles: document.querySelectorAll('.format-tile').length,
    cards: document.querySelectorAll('.card').length,
    startBtn: !!document.querySelector('.start-btn')
  })`);
  check('renderer mounted with window.api', mount.hasApi && mount.rootChildren > 0, JSON.stringify(mount));
  check('format tiles rendered from shared catalog', mount.formatTiles === 13, `count=${mount.formatTiles}`);
  check('three main cards rendered', mount.cards >= 3, `count=${mount.cards}`);

  // 2. Engine detection through IPC.
  const info = await win.webContents.executeJavaScript('window.api.getAppInfo()');
  check('ffmpeg available via IPC', info.ffmpeg && info.ffmpeg.available, `${info.ffmpeg?.version} (${info.ffmpeg?.source})`);
  check('ffprobe available via IPC', info.ffprobe && info.ffprobe.available, info.ffprobe?.version);

  // 3. Prepare real fixtures.
  const inputDir = path.join(tmpRoot, 'library');
  const outputDir = path.join(tmpRoot, 'output');
  fs.mkdirSync(path.join(inputDir, 'sub'), { recursive: true });
  fs.mkdirSync(outputDir, { recursive: true });
  await run(info.ffmpeg.path, [
    '-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1',
    '-y', path.join(inputDir, 'song.wav')
  ]);
  await run(info.ffmpeg.path, [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=duration=1:size=256x144:rate=12',
    '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    '-y', path.join(inputDir, 'sub', 'clip.mp4')
  ]);

  // 4. Scan via the exact renderer API used by the UI.
  const scan = await win.webContents.executeJavaScript(
    `window.api.startScan({ dir: ${JSON.stringify(inputDir)}, recursive: true })`
  );
  check('scan returned 2 files', Array.isArray(scan.files) && scan.files.length === 2, `count=${scan.files?.length}`);

  // 5. Probe + wait for probe push events.
  console.log('[smoke] phase=probe:before');
  const probeResult = await Promise.race([
    win.webContents.executeJavaScript(`window.api.probeMedia(${JSON.stringify(scan.files)})`),
    sleep(25000).then(() => ({ __timeout: true }))
  ]);
  console.log('[smoke] phase=probe:after', JSON.stringify(probeResult).slice(0, 200));
  check('probe returned metadata', probeResult && probeResult.available === true && !probeResult.__timeout, JSON.stringify(probeResult).slice(0, 160));
  await sleep(1200);

  // 6. Wire task/done collectors BEFORE starting conversion.
  await win.webContents.executeJavaScript(`
    window.__smokeTasks = [];
    window.api.onTaskUpdate((t) => window.__smokeTasks.push(t));
    window.__smokeDone = new Promise((resolve) => window.api.onConversionDone(resolve));
    'collectors-ready';
  `);

  console.log('[smoke] phase=convert:before');
  const started = await win.webContents.executeJavaScript(`window.api.startConversion({
    items: ${JSON.stringify(scan.files)},
    formatId: 'mp3',
    outputDir: ${JSON.stringify(outputDir)},
    conflictPolicy: 'rename',
    autoSave: true,
    options: { bitrate: 128 }
  })`);
  console.log('[smoke] phase=convert:after', `tasks=${started.tasks?.length}`);
  check('conversion started with 2 tasks', started.tasks && started.tasks.length === 2, `count=${started.tasks?.length}`);

  const doneSummary = await win.webContents.executeJavaScript(`
    Promise.race([
      window.__smokeDone,
      new Promise((resolve) => setTimeout(() => resolve({ timeout: true }), 90000))
    ])
  `);
  console.log('[smoke] phase=done', JSON.stringify(doneSummary));
  check('conversion finished successfully', doneSummary.completed === 2 && doneSummary.failed === 0, JSON.stringify(doneSummary));

  const taskSnapshots = await win.webContents.executeJavaScript('window.__smokeTasks');
  const sawProgress = taskSnapshots.some((t) => typeof t.progress === 'number' && t.progress > 0);
  check('live task/progress events reached renderer', taskSnapshots.length >= 2 && sawProgress, `events=${taskSnapshots.length}`);

  const outputs = fs.readdirSync(outputDir);
  check('two mp3 outputs written to target folder', outputs.filter((f) => f.endsWith('.mp3')).length === 2, outputs.join(', '));
  for (const f of outputs) {
    check(`output non-empty: ${f}`, fs.statSync(path.join(outputDir, f)).size > 1000);
  }

  // 7. Settings auto-persistence.
  await win.webContents.executeJavaScript(`window.api.setSettings({ outputDir: ${JSON.stringify(outputDir)}, formatId: 'mp3' })`);
  const persisted = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'liteconvert-settings.json'), 'utf8'));
  check('settings persisted to userData', persisted.outputDir === outputDir && persisted.formatId === 'mp3');

  // 8. Renderer stayed error-free.
  const seriousErrors = rendererErrors.filter((m) => !/favicon|DevTools|Download the React DevTools/i.test(m));
  check('no renderer console errors', seriousErrors.length === 0, seriousErrors[0] || '');

  const failed = results.filter((r) => !r.pass);
  console.log(`\n${failed.length === 0 ? 'ELECTRON SMOKE TEST PASSED' : `SMOKE TEST FAILED (${failed.length} failing)`}`);
  app.exit(failed.length === 0 ? 0 : 1);
}

app.whenReady().then(() => {
  runSmoke().catch((err) => {
    console.error('Smoke test crashed:', err);
    app.exit(1);
  });
});
