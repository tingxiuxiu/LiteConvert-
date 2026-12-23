'use strict';

/**
 * ffprobe metadata extraction with bounded concurrency.
 * Produces duration / size / codec details shown in the file list and
 * required for accurate conversion progress percentages.
 */

const { spawn } = require('node:child_process');

function runProbe(ffprobePath, filePath, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const args = ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath];
    let stdout = '';
    let stderr = '';
    let settled = false;

    const child = spawn(ffprobePath, args, { windowsHide: true });

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGKILL');
      } catch {
        /* noop */
      }
      resolve({ ok: false, error: '探测超时' });
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ok: false, error: err.message });
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        resolve({ ok: false, error: stderr.trim() || `ffprobe 退出码 ${code}` });
        return;
      }
      try {
        const data = JSON.parse(stdout);
        resolve({ ok: true, meta: normalize(data) });
      } catch (err) {
        resolve({ ok: false, error: `解析 ffprobe 输出失败: ${err.message}` });
      }
    });
  });
}

function normalize(data) {
  const fmt = data.format || {};
  const streams = Array.isArray(data.streams) ? data.streams : [];
  const video = streams.find((s) => s.codec_type === 'video') || null;
  const audio = streams.find((s) => s.codec_type === 'audio') || null;

  const duration = Number.parseFloat(fmt.duration || (video && video.duration) || (audio && audio.duration) || '0');
  const bitrate = Number.parseInt(fmt.bit_rate || '0', 10) || 0;

  return {
    duration: Number.isFinite(duration) ? duration : 0,
    bitrate,
    formatName: fmt.format_name || '',
    hasVideo: Boolean(video),
    hasAudio: Boolean(audio),
    video: video
      ? {
          codec: video.codec_name || '',
          width: video.width || 0,
          height: video.height || 0,
          fps: parseFps(video.avg_frame_rate || video.r_frame_rate)
        }
      : null,
    audio: audio
      ? {
          codec: audio.codec_name || '',
          sampleRate: Number.parseInt(audio.sample_rate || '0', 10) || 0,
          channels: audio.channels || 0
        }
      : null
  };
}

function parseFps(raw) {
  if (!raw || typeof raw !== 'string') return 0;
  const [num, den] = raw.split('/').map((n) => Number.parseFloat(n));
  if (!num || !den) return 0;
  return Math.round((num / den) * 100) / 100;
}

/**
 * Probe many items with a small worker pool.
 * @param {string} ffprobePath
 * @param {Array<{id:string,path:string}>} items
 * @param {{concurrency?: number, onItem?: (id:string, result:object)=>void}} [options]
 */
async function probeAll(ffprobePath, items, options = {}) {
  const concurrency = Math.max(1, options.concurrency || 4);
  const onItem = options.onItem || (() => {});
  const results = new Map();
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      const result = await runProbe(ffprobePath, current.path);
      const payload = result.ok ? { ok: true, ...result.meta } : { ok: false, error: result.error };
      results.set(current.id, payload);
      onItem(current.id, payload);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

module.exports = { runProbe, probeAll };
