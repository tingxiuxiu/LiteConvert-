'use strict';

/**
 * Recursive media scanner.
 * Walks a user selected folder and returns every file whose extension
 * matches the supported music / video sets. Permission errors on single
 * directories are collected but never abort the whole scan.
 */

const fs = require('node:fs/promises');
const path = require('node:path');
const formats = require('../../shared/formats.json');

const AUDIO_EXT = new Set(formats.sourceExtensions.audio);
const VIDEO_EXT = new Set(formats.sourceExtensions.video);
const ALL_EXT = new Set([...AUDIO_EXT, ...VIDEO_EXT]);

function classify(ext) {
  if (AUDIO_EXT.has(ext)) return 'audio';
  if (VIDEO_EXT.has(ext)) return 'video';
  return null;
}

function createFileRecord(fullPath, stat) {
  const ext = path.extname(fullPath).slice(1).toLowerCase();
  return {
    id: Buffer.from(fullPath, 'utf8').toString('base64url'),
    name: path.basename(fullPath),
    path: fullPath,
    dir: path.dirname(fullPath),
    ext,
    kind: classify(ext),
    size: stat.size,
    modifiedAt: Math.floor(stat.mtimeMs)
  };
}

/**
 * @param {string} rootDir
 * @param {{recursive?: boolean, onProgress?: (info:object)=>void}} [options]
 * @returns {Promise<{files: object[], errors: object[], scannedDirs: number}>}
 */
async function scanFolder(rootDir, options = {}) {
  const recursive = options.recursive !== false;
  const onProgress = options.onProgress || (() => {});
  const files = [];
  const errors = [];
  let scannedDirs = 0;
  let entriesSeen = 0;

  const rootStat = await fs.stat(rootDir);
  if (!rootStat.isDirectory()) {
    throw new Error(`所选路径不是文件夹: ${rootDir}`);
  }

  const queue = [path.resolve(rootDir)];

  while (queue.length > 0) {
    const dir = queue.shift();
    let dirEntries;
    try {
      dirEntries = await fs.readdir(dir, { withFileTypes: true });
    } catch (err) {
      errors.push({ path: dir, message: err.message, code: err.code });
      continue;
    }

    scannedDirs += 1;

    for (const entry of dirEntries) {
      entriesSeen += 1;
      const fullPath = path.join(dir, entry.name);

      try {
        if (entry.isDirectory()) {
          // Skip hidden / system noise directories to keep scans fast.
          if (recursive && !entry.name.startsWith('.') && entry.name !== 'node_modules' && entry.name !== 'System Volume Information') {
            queue.push(fullPath);
          }
          continue;
        }

        if (!entry.isFile()) continue;

        const ext = path.extname(entry.name).slice(1).toLowerCase();
        if (!ALL_EXT.has(ext)) continue;

        const stat = await fs.stat(fullPath);
        files.push(createFileRecord(fullPath, stat));

        if (files.length % 25 === 0) {
          onProgress({ phase: 'scanning', found: files.length, scannedDirs, entriesSeen, currentDir: dir });
        }
      } catch (err) {
        errors.push({ path: fullPath, message: err.message, code: err.code });
      }
    }

    onProgress({ phase: 'scanning', found: files.length, scannedDirs, entriesSeen, currentDir: dir });
  }

  files.sort((a, b) => a.path.localeCompare(b.path, 'zh-Hans-CN'));

  onProgress({ phase: 'done', found: files.length, scannedDirs, entriesSeen });
  return { files, errors, scannedDirs };
}

module.exports = { scanFolder, classify, AUDIO_EXT, VIDEO_EXT, ALL_EXT };
