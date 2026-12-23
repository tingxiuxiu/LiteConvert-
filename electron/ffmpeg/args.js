'use strict';

/**
 * FFmpeg argument builder.
 * One source of truth for encoder / container options per target format.
 * Every builder returns an array of arguments (without the ffmpeg binary).
 */

const VIDEO_CRF = {
  // level: [x264/x265 crf, vp9 crf, mpeg4 qscale]
  high: { h264: 18, vp9: 26, mpeg4: 2 },
  balanced: { h264: 23, vp9: 33, mpeg4: 4 },
  compact: { h264: 28, vp9: 40, mpeg4: 7 }
};

function videoHeight(options) {
  const resolution = options && options.resolution;
  if (!resolution || resolution === 'source') return null;
  const n = Number.parseInt(resolution, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function level(options) {
  return (options && options.level) || 'balanced';
}

function bitrate(options, fallback) {
  const n = Number.parseInt(options && options.bitrate, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function scaleFilter(height) {
  // -2 keeps width divisible by 2 (required by yuv420p encoders).
  return `scale=-2:${height}:flags=lanczos`;
}

/**
 * Validate that a conversion is logically possible.
 * @returns {{valid: boolean, reason?: string}}
 */
function validateCombination(file, formatDef) {
  if (!file) return { valid: false, reason: '缺少源文件信息' };
  if (formatDef.kind === 'video' && file.kind === 'audio' && formatDef.id !== 'gif') {
    return { valid: false, reason: '纯音频文件不能转换为视频格式' };
  }
  if (formatDef.id === 'gif' && file.kind === 'audio') {
    return { valid: false, reason: '音频文件无法转换为 GIF 动图' };
  }
  return { valid: true };
}

/**
 * @param {object} params
 * @param {string} params.input
 * @param {string} params.output
 * @param {object} params.formatDef format descriptor from shared/formats.json
 * @param {object} [params.options] user quality options
 * @param {object} [params.meta] ffprobe metadata
 * @param {boolean} [params.overwrite] when false ffmpeg will not overwrite (-n)
 */
function buildArgs(params) {
  const { input, output, formatDef, options = {}, meta = null, overwrite = true } = params;
  const args = ['-hide_banner', overwrite ? '-y' : '-n', '-i', input];

  const hasVideo = meta ? meta.hasVideo : true;
  const hasAudio = meta ? meta.hasAudio : true;

  if (formatDef.kind === 'audio') {
    // Extracting an audio track from a video source: drop the video stream.
    if (hasVideo) args.push('-vn');
    appendAudioArgs(args, formatDef.id, options);
    args.push('-map_metadata', '0');
  } else if (formatDef.id === 'gif') {
    appendGifArgs(args, options);
  } else {
    appendVideoArgs(args, formatDef.id, options, { hasAudio, hasVideo });
  }

  // Machine-readable progress on stdout; parser lives in queue.js.
  args.push('-progress', 'pipe:1', '-nostats');
  args.push(output);
  return args;
}

function appendAudioArgs(args, id, options) {
  switch (id) {
    case 'mp3':
      args.push('-c:a', 'libmp3lame', '-b:a', `${bitrate(options, 192)}k`);
      break;
    case 'm4a':
    case 'aac':
      args.push('-c:a', 'aac', '-b:a', `${bitrate(options, 192)}k`);
      if (id === 'm4a') args.push('-movflags', '+faststart');
      break;
    case 'wav':
      args.push('-c:a', 'pcm_s16le');
      break;
    case 'flac':
      args.push('-c:a', 'flac', '-compression_level', '5');
      break;
    case 'ogg':
      args.push('-c:a', 'libvorbis', '-b:a', `${bitrate(options, 192)}k`);
      break;
    case 'opus':
      args.push('-c:a', 'libopus', '-b:a', `${bitrate(options, 128)}k`, '-vbr', 'on');
      break;
    default:
      args.push('-c:a', 'aac', '-b:a', '192k');
  }
}

function appendVideoArgs(args, id, options, streams) {
  const height = videoHeight(options);
  const crf = VIDEO_CRF[level(options)] || VIDEO_CRF.balanced;
  const filters = [];
  if (height) filters.push(scaleFilter(height));

  switch (id) {
    case 'mp4':
    case 'mov':
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf.h264), '-pix_fmt', 'yuv420p');
      if (filters.length) args.push('-vf', filters.join(','));
      if (streams.hasAudio) args.push('-c:a', 'aac', '-b:a', '192k');
      args.push('-movflags', '+faststart');
      break;

    case 'mkv':
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf.h264), '-pix_fmt', 'yuv420p');
      if (filters.length) args.push('-vf', filters.join(','));
      if (streams.hasAudio) args.push('-c:a', 'aac', '-b:a', '192k');
      break;

    case 'webm':
      args.push(
        '-c:v', 'libvpx-vp9',
        '-b:v', '0',
        '-crf', String(crf.vp9),
        '-row-mt', '1',
        '-deadline', 'good',
        '-cpu-used', '2',
        '-pix_fmt', 'yuv420p'
      );
      if (filters.length) args.push('-vf', filters.join(','));
      if (streams.hasAudio) args.push('-c:a', 'libopus', '-b:a', '160k');
      break;

    case 'avi':
      args.push('-c:v', 'mpeg4', '-q:v', String(crf.mpeg4), '-vtag', 'XVID');
      if (filters.length) args.push('-vf', filters.join(','));
      if (streams.hasAudio) args.push('-c:a', 'libmp3lame', '-b:a', '192k');
      break;

    default:
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf.h264), '-pix_fmt', 'yuv420p');
      if (streams.hasAudio) args.push('-c:a', 'aac', '-b:a', '192k');
  }
}

function appendGifArgs(args, options) {
  const width = Number.parseInt(options && options.width, 10) || 480;
  const fps = Number.parseInt(options && options.fps, 10) || 12;
  // Two-pass palette filter for clean GIF output in a single filter graph.
  const filter =
    `fps=${fps},scale=${width}:-1:flags=lanczos,split[s0][s1];` +
    '[s0]palettegen=stats_mode=full[p];[s1][p]paletteuse=dither=sierra2_4a';
  args.push('-vf', filter, '-loop', '0');
}

module.exports = { buildArgs, validateCombination, VIDEO_CRF };
