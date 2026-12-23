'use strict';

/**
 * IPC layer: the only bridge between the isolated renderer and Node APIs.
 * All channels are invoke/handle based except server-push events
 * (scan:progress, probe:item, convert:task, convert:done).
 */

const path = require('node:path');
const fs = require('node:fs');
const { ipcMain, dialog, shell, app } = require('electron');

const formats = require('../shared/formats.json');
const { detectBinaries } = require('./ffmpeg/binary');
const { scanFolder } = require('./ffmpeg/scanner');
const { probeAll } = require('./ffmpeg/probe');
const { planOutput } = require('./ffmpeg/planner');
const { validateCombination } = require('./ffmpeg/args');
const { ConversionQueue, TASK_STATUS } = require('./ffmpeg/queue');

const FORMAT_MAP = new Map([...formats.audio, ...formats.video].map((f) => [f.id, f]));

function registerIpc(mainWindow, store) {
  const queue = new ConversionQueue();

  function syncQueueBinaries() {
    const binaries = detectBinaries(store.all());
    queue.configure({
      ffmpegPath: binaries.ffmpeg.path,
      ffprobePath: binaries.ffprobe.path,
      ffprobeAvailable: binaries.ffprobe.available,
      concurrency: store.get('concurrency') || 2
    });
    return binaries;
  }

  const binaries = syncQueueBinaries();

  queue.on('task', (snapshot) => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('convert:task', snapshot);
  });
  queue.on('done', (summary) => {
    if (!mainWindow.isDestroyed()) mainWindow.webContents.send('convert:done', summary);
  });

  // ---------- App / engine ----------
  ipcMain.handle('app:info', () => {
    const detected = detectBinaries(store.all(), { force: true });
    return {
      appVersion: app.getVersion(),
      platform: process.platform,
      arch: process.arch,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      ffmpeg: detected.ffmpeg,
      ffprobe: detected.ffprobe,
      formats: { audio: formats.audio, video: formats.video }
    };
  });

  ipcMain.handle('engine:redetect', () => detectBinaries(store.all(), { force: true }));

  // ---------- Native dialogs / shell ----------
  ipcMain.handle('dialog:pick-directory', async (_evt, options = {}) => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: options.title || '选择文件夹',
      defaultPath: options.defaultPath || app.getPath('home'),
      properties: ['openDirectory', 'createDirectory']
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });

  ipcMain.handle('shell:open-path', async (_evt, targetPath) => {
    if (!targetPath) return '路径为空';
    const err = await shell.openPath(targetPath);
    return err || null;
  });

  ipcMain.handle('shell:show-item', (_evt, targetPath) => {
    if (targetPath && fs.existsSync(targetPath)) shell.showItemInFolder(targetPath);
    return true;
  });

  // ---------- Settings (auto-persisted) ----------
  ipcMain.handle('settings:get', () => store.all());
  ipcMain.handle('settings:set', (_evt, patch) => {
    const next = store.set(patch || {});
    syncQueueBinaries();
    return next;
  });

  // ---------- Folder scanning ----------
  ipcMain.handle('scan:start', async (event, payload = {}) => {
    const dir = payload.dir;
    if (!dir || !fs.existsSync(dir)) {
      throw new Error('源文件夹不存在，请重新选择');
    }
    const result = await scanFolder(dir, {
      recursive: payload.recursive !== false,
      onProgress: (info) => {
        if (!event.sender.isDestroyed()) event.sender.send('scan:progress', info);
      }
    });
    store.set({ sourceDir: dir, recursive: payload.recursive !== false });
    return result;
  });

  // ---------- Metadata probing ----------
  ipcMain.handle('media:probe', async (event, items = []) => {
    const detected = detectBinaries(store.all());
    if (!detected.ffprobe.available) {
      return { available: false, results: [] };
    }
    const results = await probeAll(detected.ffprobe.path, items, {
      concurrency: 4,
      onItem: (id, meta) => {
        if (!event.sender.isDestroyed()) event.sender.send('probe:item', { id, meta });
      }
    });
    return { available: true, results: Array.from(results.entries()) };
  });

  // ---------- Conversion ----------
  ipcMain.handle('convert:start', async (_evt, payload = {}) => {
    const { items = [], formatId, outputDir, conflictPolicy = 'rename', autoSave = true, options = {} } = payload;
    const formatDef = FORMAT_MAP.get(formatId);
    if (!formatDef) throw new Error(`不支持的目标格式: ${formatId}`);
    if (!Array.isArray(items) || items.length === 0) throw new Error('请先选择至少一个文件');

    const detected = syncQueueBinaries();
    if (!detected.ffmpeg.available) {
      throw new Error('未检测到可用的 FFmpeg，请在“引擎设置”中指定 ffmpeg 可执行文件路径');
    }

    // Ensure target directory exists (create it when needed).
    let targetDir = (outputDir || '').trim();
    if (!targetDir) throw new Error('请选择目标文件夹');
    fs.mkdirSync(targetDir, { recursive: true });
    store.set({ outputDir: targetDir, formatId, conflictPolicy, autoSave });

    const jobs = [];
    const validationErrors = [];

    for (const file of items) {
      const validation = validateCombination(file, formatDef);
      if (!validation.valid) {
        validationErrors.push({ fileId: file.id, name: file.name, reason: validation.reason });
        jobs.push({
          file,
          formatDef,
          output: path.join(targetDir, file.name),
          initialStatus: TASK_STATUS.FAILED,
          skipReason: validation.reason
        });
        continue;
      }

      const planned = planOutput({ file, formatDef, outputDir: targetDir, conflictPolicy });

      if (planned.action === 'skip') {
        jobs.push({
          file,
          formatDef,
          output: planned.output,
          options,
          initialStatus: TASK_STATUS.SKIPPED,
          skipReason: '目标已存在，按策略跳过'
        });
        continue;
      }

      let finalOutput = planned.output;

      // Optional per-file "Save As" when automatic saving is disabled.
      if (!autoSave) {
        const saveResult = await dialog.showSaveDialog(mainWindow, {
          title: `保存 ${file.name} 转换结果`,
          defaultPath: finalOutput,
          filters: [{ name: `${formatDef.label} 文件`, extensions: [formatDef.ext] }]
        });
        if (saveResult.canceled || !saveResult.filePath) {
          jobs.push({
            file,
            formatDef,
            output: finalOutput,
            initialStatus: TASK_STATUS.CANCELLED,
            skipReason: '用户取消了保存位置选择'
          });
          continue;
        }
        finalOutput = saveResult.filePath;
      }

      jobs.push({
        file,
        formatDef,
        output: finalOutput,
        options,
        overwrite: planned.action === 'overwrite'
      });
    }

    const tasks = queue.addJobs(jobs);
    return { tasks, validationErrors };
  });

  ipcMain.handle('convert:cancel', (_evt, id) => queue.cancel(id));
  ipcMain.handle('convert:cancel-all', () => {
    queue.cancelAll();
    return true;
  });
  ipcMain.handle('convert:clear-finished', () => queue.clearFinished());
  ipcMain.handle('convert:list', () => queue.list());

  return queue;
}

module.exports = { registerIpc };
