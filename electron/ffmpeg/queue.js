'use strict';

/**
 * Conversion queue.
 * - Bounded concurrency worker pool
 * - Spawns FFmpeg with `-progress pipe:1` and parses out_time for live %
 * - Captures a stderr ring buffer so failures carry a readable diagnosis
 * - Supports graceful cancel ('q') followed by forced process-tree kill
 * - Emits plain JSON-safe task snapshots over EventEmitter
 */

const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { buildArgs } = require('./args');
const { runProbe } = require('./probe');

const TASK_STATUS = {
  QUEUED: 'queued',
  CONVERTING: 'converting',
  COMPLETED: 'completed',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  SKIPPED: 'skipped'
};

const MAX_STDERR_LINES = 40;

function createTask(job) {
  const initialStatus = job.initialStatus || TASK_STATUS.QUEUED;
  return {
    id: job.id || `task_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`,
    fileId: job.fileId || job.file.id,
    name: job.file.name,
    input: job.input || job.file.path,
    output: job.output,
    formatId: job.formatDef.id,
    formatLabel: job.formatDef.label,
    kind: job.formatDef.kind,
    status: initialStatus,
    skipReason: job.skipReason || null,
    progress: 0,
    speed: '',
    fps: 0,
    outTime: 0,
    duration: (job.meta && job.meta.duration) || job.duration || 0,
    etaSeconds: null,
    outputSize: 0,
    error: null,
    errorDetail: null,
    stderrTail: [],
    createdAt: Date.now(),
    startedAt: null,
    endedAt: null
  };
}

class ConversionQueue extends EventEmitter {
  constructor() {
    super();
    this.tasks = new Map();
    this.children = new Map();
    this.cancelRequested = new Set();
    this.concurrency = 2;
    this.active = 0;
    this.binaries = { ffmpegPath: 'ffmpeg', ffprobePath: 'ffprobe', ffprobeAvailable: false };
    this.running = false;
  }

  configure({ ffmpegPath, ffprobePath, ffprobeAvailable, concurrency } = {}) {
    if (ffmpegPath) this.binaries.ffmpegPath = ffmpegPath;
    if (ffprobePath) this.binaries.ffprobePath = ffprobePath;
    if (typeof ffprobeAvailable === 'boolean') this.binaries.ffprobeAvailable = ffprobeAvailable;
    if (Number.isFinite(concurrency) && concurrency >= 1) this.concurrency = Math.min(4, Math.floor(concurrency));
  }

  addJobs(jobs) {
    const created = [];
    for (const job of jobs) {
      const task = createTask(job);
      if (task.status !== TASK_STATUS.QUEUED && !task.endedAt) task.endedAt = Date.now();
      this.tasks.set(task.id, { task, job });
      created.push(this.snapshot(task));
      this.emit('task', created[created.length - 1]);
    }
    this.pump();
    if (this.active === 0 && !this.findQueued()) this.emitMaybeDone();
    return created;
  }

  list() {
    return Array.from(this.tasks.values()).map((entry) => this.snapshot(entry.task));
  }

  snapshot(task) {
    return { ...task, stderrTail: [...task.stderrTail] };
  }

  remove(ids) {
    for (const id of ids) {
      const entry = this.tasks.get(id);
      if (!entry) continue;
      if (entry.task.status === TASK_STATUS.CONVERTING) continue; // cannot remove running task
      this.tasks.delete(id);
      this.emit('task-removed', id);
    }
  }

  clearFinished() {
    const removable = [];
    for (const [id, entry] of this.tasks) {
      const s = entry.task.status;
      if (s === TASK_STATUS.COMPLETED || s === TASK_STATUS.FAILED || s === TASK_STATUS.CANCELLED || s === TASK_STATUS.SKIPPED) {
        removable.push(id);
      }
    }
    this.remove(removable);
    return removable;
  }

  cancel(id) {
    const entry = this.tasks.get(id);
    if (!entry) return false;
    if (entry.task.status === TASK_STATUS.QUEUED) {
      entry.task.status = TASK_STATUS.CANCELLED;
      entry.task.endedAt = Date.now();
      this.emit('task', this.snapshot(entry.task));
      this.emitMaybeDone();
      return true;
    }
    if (entry.task.status === TASK_STATUS.CONVERTING) {
      this.cancelRequested.add(id);
      const child = this.children.get(id);
      if (child && child.stdin && !child.stdin.destroyed) {
        try {
          child.stdin.write('q'); // ask ffmpeg to finish gracefully
        } catch {
          /* noop */
        }
      }
      // Force kill if graceful quit does not land within 4 seconds.
      setTimeout(() => this.forceKill(id), 4000).unref?.();
      return true;
    }
    return false;
  }

  cancelAll() {
    for (const [id, entry] of this.tasks) {
      const s = entry.task.status;
      if (s === TASK_STATUS.QUEUED || s === TASK_STATUS.CONVERTING) this.cancel(id);
    }
  }

  forceKill(id) {
    const child = this.children.get(id);
    if (!child || child.killed) return;
    if (process.platform === 'win32' && child.pid) {
      try {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
        return;
      } catch {
        /* fall through */
      }
    }
    try {
      child.kill('SIGKILL');
    } catch {
      /* noop */
    }
  }

  pump() {
    if (this.running) return;
    this.running = true;
    const tick = () => {
      while (this.active < this.concurrency) {
        const next = this.findQueued();
        if (!next) break;
        this.active += 1;
        this.runTask(next)
          .catch((err) => this.failTask(next.task, err))
          .finally(() => {
            this.active -= 1;
            this.emitMaybeDone();
            if (this.findQueued() && this.active < this.concurrency) {
              setImmediate(tick);
            } else if (this.active === 0 && !this.findQueued()) {
              this.running = false;
            }
          });
      }
      if (this.active === 0 && !this.findQueued()) this.running = false;
    };
    tick();
  }

  findQueued() {
    for (const entry of this.tasks.values()) {
      if (entry.task.status === TASK_STATUS.QUEUED) return entry;
    }
    return null;
  }

  async runTask(entry) {
    const { task, job } = entry;
    task.status = TASK_STATUS.CONVERTING;
    task.startedAt = Date.now();
    this.emit('task', this.snapshot(task));

    // Probe on demand when the renderer did not supply metadata.
    let meta = job.meta || null;
    if ((!meta || !task.duration) && this.binaries.ffprobeAvailable) {
      const probeResult = await runProbe(this.binaries.ffprobePath, task.input);
      if (probeResult.ok) {
        meta = probeResult.meta;
        task.duration = meta.duration || task.duration;
      }
    }
    job.meta = meta;

    if (this.cancelRequested.has(task.id)) {
      this.markCancelled(task);
      return;
    }

    const args = buildArgs({
      input: task.input,
      output: task.output,
      formatDef: job.formatDef,
      options: job.options || {},
      meta,
      overwrite: job.overwrite !== false
    });

    await new Promise((resolve) => {
      let child;
      try {
        child = spawn(this.binaries.ffmpegPath, args, { windowsHide: true });
      } catch (err) {
        this.failTask(task, err);
        resolve();
        return;
      }

      this.children.set(task.id, child);
      let stderrBuffer = '';
      let settled = false;

      const finish = (handler) => {
        if (settled) return;
        settled = true;
        this.children.delete(task.id);
        handler();
        resolve();
      };

      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk) => this.handleProgressChunk(task, chunk));

      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderrBuffer += chunk;
        const lines = chunk.split(/\r?\n/).filter(Boolean);
        for (const line of lines) {
          task.stderrTail.push(line.slice(0, 500));
          if (task.stderrTail.length > MAX_STDERR_LINES) task.stderrTail.shift();
        }
        // ffmpeg also prints frame=/time= progress on stderr when not a TTY.
        if (!task.duration) this.parseLegacyTime(task, stderrBuffer);
      });

      child.on('error', (err) => {
        finish(() => this.failTask(task, err));
      });

      child.on('close', (code, signal) => {
        finish(() => {
          if (this.cancelRequested.has(task.id)) {
            this.cancelRequested.delete(task.id);
            this.markCancelled(task);
            return;
          }
          if (code === 0) {
            this.markCompleted(task);
          } else {
            const tail = task.stderrTail.slice(-12).join('\n');
            this.failTask(task, new Error(tail || `FFmpeg 异常退出 (code=${code}, signal=${signal || '-'})`), code);
          }
        });
      });
    });
  }

  handleProgressChunk(task, chunk) {
    const lines = chunk.split('\n');
    let changed = false;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || !line.includes('=')) continue;
      const eq = line.indexOf('=');
      const key = line.slice(0, eq);
      const value = line.slice(eq + 1);

      if (key === 'out_time_us') {
        const us = Number.parseInt(value, 10);
        if (Number.isFinite(us) && us >= 0) {
          task.outTime = us / 1_000_000;
          changed = true;
        }
      } else if (key === 'out_time_ms' && !task.outTime) {
        // Older ffmpeg builds report microseconds under this key.
        const us = Number.parseInt(value, 10);
        if (Number.isFinite(us) && us >= 0) {
          task.outTime = us / 1_000_000;
          changed = true;
        }
      } else if (key === 'fps') {
        task.fps = Number.parseFloat(value) || 0;
      } else if (key === 'speed') {
        task.speed = value || '';
      } else if (key === 'progress' && value === 'end') {
        task.progress = 100;
        changed = true;
      }
    }

    if (task.duration > 0 && task.outTime > 0) {
      const ratio = Math.min(0.999, task.outTime / task.duration);
      task.progress = Math.max(task.progress, Math.round(ratio * 1000) / 10);
      if (task.startedAt && task.outTime > 1) {
        const elapsed = (Date.now() - task.startedAt) / 1000;
        const remaining = (task.duration - task.outTime) / Math.max(0.01, task.outTime / elapsed);
        task.etaSeconds = Number.isFinite(remaining) && remaining > 0 ? Math.round(remaining) : null;
      }
      changed = true;
    }

    if (changed) this.emit('task', this.snapshot(task));
  }

  parseLegacyTime(task, text) {
    const match = text.match(/time=(\d+):(\d{2}):(\d{2}(?:\.\d+)?)/);
    if (!match) return;
    const seconds = Number(match[1]) * 3600 + Number(match[2]) * 60 + Number.parseFloat(match[3]);
    if (Number.isFinite(seconds) && seconds > task.outTime) {
      task.outTime = seconds;
      if (task.duration > 0) {
        task.progress = Math.max(task.progress, Math.min(99, (seconds / task.duration) * 100));
      }
    }
  }

  markCompleted(task) {
    task.status = TASK_STATUS.COMPLETED;
    task.progress = 100;
    task.etaSeconds = 0;
    task.endedAt = Date.now();
    try {
      task.outputSize = fs.statSync(task.output).size;
    } catch {
      task.outputSize = 0;
    }
    this.emit('task', this.snapshot(task));
  }

  markCancelled(task) {
    task.status = TASK_STATUS.CANCELLED;
    task.endedAt = Date.now();
    this.emit('task', this.snapshot(task));
  }

  failTask(task, err, code = null) {
    if (task.status === TASK_STATUS.FAILED) return;
    task.status = TASK_STATUS.FAILED;
    task.endedAt = Date.now();
    task.error = (err && err.message ? err.message : String(err)).split('\n').slice(-3).join('\n').slice(0, 1200);
    task.errorCode = code;
    this.emit('task', this.snapshot(task));
  }

  emitMaybeDone() {
    const pending = Array.from(this.tasks.values()).some((e) =>
      e.task.status === TASK_STATUS.QUEUED || e.task.status === TASK_STATUS.CONVERTING
    );
    if (!pending) {
      const all = this.list();
      const summary = {
        total: all.length,
        completed: all.filter((t) => t.status === TASK_STATUS.COMPLETED).length,
        failed: all.filter((t) => t.status === TASK_STATUS.FAILED).length,
        cancelled: all.filter((t) => t.status === TASK_STATUS.CANCELLED).length,
        skipped: all.filter((t) => t.status === TASK_STATUS.SKIPPED).length,
        at: Date.now()
      };
      this.emit('done', summary);
    }
  }
}

module.exports = { ConversionQueue, TASK_STATUS };
