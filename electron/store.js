'use strict';

/**
 * Tiny persistent settings store (JSON in Electron userData).
 * Settings are auto-saved whenever the renderer changes them, satisfying
 * the "automatically save" expectation for user preferences.
 */

const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  sourceDir: '',
  outputDir: '',
  recursive: true,
  formatId: 'mp3',
  formatOptions: {},
  conflictPolicy: 'rename', // rename | overwrite | skip
  autoSave: true,
  concurrency: 2,
  openFolderAfterDone: false,
  notifyWhenDone: true,
  theme: 'dark',
  ffmpegPath: '',
  ffprobePath: ''
};

class SettingsStore {
  constructor(userDataPath) {
    this.filePath = path.join(userDataPath, 'liteconvert-settings.json');
    this.data = { ...DEFAULTS };
    this.load();
  }

  load() {
    try {
      const raw = fs.readFileSync(this.filePath, 'utf8');
      const parsed = JSON.parse(raw);
      this.data = { ...DEFAULTS, ...parsed };
    } catch {
      // First launch or corrupted file: keep defaults.
      this.data = { ...DEFAULTS };
    }
  }

  all() {
    return { ...this.data };
  }

  get(key) {
    return this.data[key];
  }

  set(patch) {
    this.data = { ...this.data, ...(patch || {}) };
    this.persist();
    return this.all();
  }

  persist() {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Persistence failures must never crash the conversion pipeline.
    }
  }
}

module.exports = { SettingsStore, DEFAULTS };
