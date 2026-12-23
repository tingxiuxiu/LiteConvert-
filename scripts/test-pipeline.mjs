// End-to-end core pipeline test (runs outside Electron):
// generate real fixtures with FFmpeg -> scan -> probe -> convert via queue -> assert.
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const { detectBinaries } = require('../electron/ffmpeg/binary.js');
const { scanFolder } = require('../electron/ffmpeg/scanner.js');
const { probeAll } = require('../electron/ffmpeg/probe.js');
const { ConversionQueue } = require('../electron/ffmpeg/queue.js');
const { planOutput } = require('../electron/ffmpeg/planner.js');
const formats = require('../shared/formats.json');

const FORMAT_MAP = new Map([...formats.audio, ...formats.video].map((f) => [f.id, f]));
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'liteconvert-test-'));
const inputDir = path.join(tmpRoot, 'library');
const outputDir = path.join(tmpRoot, 'output');
fs.mkdirSync(path.join(inputDir, 'nested'), { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });

let failures = 0;
function check(name, fn) {
  try {
    fn();
    console.log(`  \u2713 ${name}`);
  } catch (err) {
    failures += 1;
    console.error(`  \u2717 ${name}\n    ${err.message}`);
  }
}

function run(cmd, args) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err.slice(-500)))));
  });
}

async function main() {
  const detected = detectBinaries({}, { force: true });
  console.log('Engine detection:');
  console.log(`  ffmpeg  : ${detected.ffmpeg.available ? detected.ffmpeg.version : 'MISSING'} (${detected.ffmpeg.source}) -> ${detected.ffmpeg.path}`);
  console.log(`  ffprobe : ${detected.ffprobe.available ? detected.ffprobe.version : 'MISSING'} (${detected.ffprobe.source})`);
  if (!detected.ffmpeg.available || !detected.ffprobe.available) {
    console.error('FFmpeg/FFprobe unavailable; cannot run pipeline test.');
    process.exit(2);
  }

  const ffmpeg = detected.ffmpeg.path;
  const ffprobe = detected.ffprobe.path;

  console.log('\n[1/5] Generating fixtures...');
  const wavPath = path.join(inputDir, 'tone.wav');
  const mp4Path = path.join(inputDir, 'nested', 'clip.mp4');
  await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-y', wavPath]);
  await run(ffmpeg, [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=duration=2:size=320x240:rate=15',
    '-f', 'lavfi', '-i', 'sine=frequency=880:duration=2',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest', '-y', mp4Path
  ]);
  check('fixtures created', () => {
    assert.ok(fs.statSync(wavPath).size > 1000);
    assert.ok(fs.statSync(mp4Path).size > 1000);
  });

  console.log('\n[2/5] Scanning folder recursively...');
  const scan = await scanFolder(inputDir, { recursive: true });
  check('found 2 media files', () => assert.equal(scan.files.length, 2));
  check('classified audio/video', () => {
    assert.ok(scan.files.some((f) => f.kind === 'audio' && f.ext === 'wav'));
    assert.ok(scan.files.some((f) => f.kind === 'video' && f.ext === 'mp4'));
  });
  check('nested file path included', () => assert.ok(scan.files.some((f) => f.path === mp4Path)));

  console.log('\n[3/5] Probing metadata...');
  const metas = await probeAll(ffprobe, scan.files);
  check('duration extracted for both', () => {
    for (const [, meta] of metas) {
      assert.equal(meta.ok, true);
      assert.ok(meta.duration > 1.5 && meta.duration < 3.5, `duration=${meta.duration}`);
    }
  });
  const videoMeta = metas.get(scan.files.find((f) => f.ext === 'mp4').id);
  check('video stream 320x240 detected', () => {
    assert.equal(videoMeta.video.width, 320);
    assert.equal(videoMeta.video.height, 240);
    assert.ok(videoMeta.hasAudio);
  });

  console.log('\n[4/5] Running conversion queue (mp3 / mkv / mp3 extraction)...');
  const queue = new ConversionQueue();
  queue.configure({ ffmpegPath: ffmpeg, ffprobePath: ffprobe, ffprobeAvailable: true, concurrency: 2 });

  const wavFile = scan.files.find((f) => f.ext === 'wav');
  const mp4File = scan.files.find((f) => f.ext === 'mp4');
  const jobs = [
    { file: wavFile, formatDef: FORMAT_MAP.get('mp3'), output: path.join(outputDir, 'tone.mp3'), options: { bitrate: 128 }, meta: metas.get(wavFile.id) },
    { file: mp4File, formatDef: FORMAT_MAP.get('mkv'), output: path.join(outputDir, 'clip.mkv'), options: { resolution: 'source', level: 'balanced' }, meta: videoMeta },
    { file: mp4File, formatDef: FORMAT_MAP.get('mp3'), output: path.join(outputDir, 'clip-audio.mp3'), options: { bitrate: 192 }, meta: videoMeta }
  ];

  const finalStates = new Map();
  const progressSeen = new Map();
  queue.on('task', (t) => {
    finalStates.set(t.id, t);
    if (t.status === 'converting') progressSeen.set(t.id, Math.max(progressSeen.get(t.id) || 0, t.progress));
  });
  const done = new Promise((resolve) => queue.once('done', resolve));
  queue.addJobs(jobs);
  const summary = await done;

  check('queue summary: 3 completed', () => assert.deepEqual({ ...summary, at: 0 }, { total: 3, completed: 3, failed: 0, cancelled: 0, skipped: 0, at: 0 }));
  for (const job of jobs) {
    check(`output exists and non-empty: ${path.basename(job.output)}`, () => {
      assert.ok(fs.existsSync(job.output), 'missing output');
      assert.ok(fs.statSync(job.output).size > 1000, 'output too small');
    });
  }
  check('progress events reached high water mark', () => {
    for (const [id, p] of progressSeen) assert.ok(p > 0, `${id} never reported progress`);
  });

  const mp3Meta = await probeAll(ffprobe, [{ id: 'out', path: jobs[0].output }]);
  check('MP3 output is valid audio', () => {
    const m = mp3Meta.get('out');
    assert.equal(m.ok, true);
    assert.equal(m.audio.codec, 'mp3');
  });
  const mkvMeta = await probeAll(ffprobe, [{ id: 'out', path: jobs[1].output }]);
  check('MKV output contains H.264 video + AAC audio', () => {
    const m = mkvMeta.get('out');
    assert.equal(m.ok, true);
    assert.equal(m.video.codec, 'h264');
    assert.equal(m.audio.codec, 'aac');
  });

  console.log('\n[5/5] Planner conflict resolution...');
  const existing = path.join(outputDir, 'tone.mp3');
  fs.writeFileSync(existing, fs.readFileSync(existing)); // ensure exists
  const planRename = planOutput({ file: wavFile, formatDef: FORMAT_MAP.get('mp3'), outputDir, conflictPolicy: 'rename' });
  check('rename policy avoids existing file', () => {
    assert.notEqual(planRename.output, existing);
    assert.match(planRename.output, /tone \(1\)\.mp3$/);
    assert.equal(planRename.action, 'rename');
  });
  const planSkip = planOutput({ file: wavFile, formatDef: FORMAT_MAP.get('mp3'), outputDir, conflictPolicy: 'skip' });
  check('skip policy marks skip', () => assert.equal(planSkip.action, 'skip'));
  const planSelf = planOutput({ file: wavFile, formatDef: FORMAT_MAP.get('wav'), outputDir: inputDir, conflictPolicy: 'overwrite' });
  check('never plans over the source file', () => {
    assert.notEqual(path.resolve(planSelf.output), path.resolve(wavFile.path));
    assert.match(planSelf.output, /_converted\.wav$/);
  });

  console.log('\nCancel path smoke test...');
  const queue2 = new ConversionQueue();
  queue2.configure({ ffmpegPath: ffmpeg, ffprobePath: ffprobe, ffprobeAvailable: true, concurrency: 1 });
  const cancelJob = {
    file: mp4File,
    formatDef: FORMAT_MAP.get('mp4'),
    output: path.join(outputDir, 'cancel-me.mp4'),
    options: { resolution: 'source', level: 'high' },
    meta: videoMeta
  };
  const done2 = new Promise((resolve) => queue2.once('done', resolve));
  const created = queue2.addJobs([cancelJob]);
  queue2.cancel(created[0].id);
  const summary2 = await done2;
  check('cancel flow settles the task without crash', () => {
    assert.equal(summary2.total, 1);
    assert.equal(summary2.completed + summary2.cancelled, 1);
  });

  fs.rmSync(tmpRoot, { recursive: true, force: true });

  console.log(`\n${failures === 0 ? 'ALL PIPELINE CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Pipeline test crashed:', err);
  try {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  } catch {}
  process.exit(1);
});
