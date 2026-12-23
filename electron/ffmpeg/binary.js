'use strict';

/**
 * FFmpeg / FFprobe binary resolver.
 *
 * Resolution order for each tool:
 *   1. User configured absolute path (settings.ffmpegPath / ffprobePath)
 *   2. Environment variable (FFMPEG_PATH / FFPROBE_PATH)
 *   3. Bundled binary from optional dependencies (ffmpeg-static / ffprobe-static)
 *   4. Executable available on the system PATH (e.g. apt install ffmpeg)
 *
 * The resolver is packaging aware: inside an asar archive the static binaries
 * are unpacked via electron-builder `asarUnpack`, so `app.asar` is rewritten
 * to `app.asar.unpacked` in the returned path.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

let cached = null;

function fileExists(p) {
  try {
    return Boolean(p) && fs.existsSync(p);
  } catch {
    return false;
  }
}

function unpackAsar(p) {
  if (!p) return p;
  // Binaries can never be executed from inside app.asar.
  return p.replace(`${path.sep}app.asar${path.sep}`, `${path.sep}app.asar.unpacked${path.sep}`);
}

function requireOptional(moduleName) {
  try {
    // eslint-disable-next-line global-require, import/no-dynamic-require
    return require(moduleName);
  } catch {
    return null;
  }
}

function resolveStaticFfmpeg() {
  const mod = requireOptional('ffmpeg-static');
  if (!mod) return null;
  const candidate = typeof mod === 'string' ? mod : mod.path;
  return candidate ? unpackAsar(candidate) : null;
}

function resolveStaticFfprobe() {
  const mod = requireOptional('ffprobe-static');
  if (!mod) return null;
  const candidate = mod.path || (mod.default && mod.default.path);
  return candidate ? unpackAsar(candidate) : null;
}

function checkTool(toolPath, versionArgs = ['-version']) {
  try {
    const result = spawnSync(toolPath, versionArgs, {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000
    });
    if (result.error) return { ok: false, version: null, detail: result.error.message };
    const output = `${result.stdout || ''}${result.stderr || ''}`;
    const firstLine = output.split(/\r?\n/)[0] || '';
    const match = firstLine.match(/version\s+([^\s]+)/i);
    return { ok: result.status === 0, version: match ? match[1] : firstLine.trim(), detail: firstLine };
  } catch (err) {
    return { ok: false, version: null, detail: err.message };
  }
}

function resolveOne({ customPath, envName, staticResolver, fallbackName }) {
  const candidates = [];

  if (customPath) candidates.push({ path: customPath, source: 'custom' });
  const envPath = process.env[envName];
  if (envPath) candidates.push({ path: envPath, source: 'env' });
  const staticPath = staticResolver();
  if (staticPath) candidates.push({ path: staticPath, source: 'bundled' });

  for (const candidate of candidates) {
    if (fileExists(candidate.path)) {
      const check = checkTool(candidate.path);
      if (check.ok) {
        return { path: candidate.path, source: candidate.source, version: check.version, available: true };
      }
    }
  }

  // Last resort: rely on PATH resolution (spawn will look it up).
  const pathCheck = checkTool(fallbackName);
  if (pathCheck.ok) {
    return { path: fallbackName, source: 'system', version: pathCheck.version, available: true };
  }

  return {
    path: staticPath || customPath || fallbackName,
    source: 'missing',
    version: null,
    available: false,
    error: pathCheck.detail || '未找到可执行的 FFmpeg'
  };
}

/**
 * Detect both binaries. Pass settings to honor a user configured path.
 * @param {{ffmpegPath?: string, ffprobePath?: string}} [settings]
 * @param {{force?: boolean}} [options]
 */
function detectBinaries(settings = {}, options = {}) {
  if (cached && !options.force) return cached;

  const ffmpeg = resolveOne({
    customPath: settings.ffmpegPath,
    envName: 'FFMPEG_PATH',
    staticResolver: resolveStaticFfmpeg,
    fallbackName: process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  });

  const ffprobe = resolveOne({
    customPath: settings.ffprobePath,
    envName: 'FFPROBE_PATH',
    staticResolver: resolveStaticFfprobe,
    fallbackName: process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'
  });

  cached = {
    ffmpeg,
    ffprobe,
    ready: ffmpeg.available,
    probed: ffprobe.available,
    platform: process.platform
  };
  return cached;
}

module.exports = { detectBinaries, checkTool, unpackAsar };
