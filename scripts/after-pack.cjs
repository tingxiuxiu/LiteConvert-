'use strict';

/**
 * electron-builder afterPack hook.
 *
 * ffprobe-static bundles binaries for every supported platform/architecture
 * (~240 MB). Once the target platform is known, remove all foreign binaries
 * from app.asar.unpacked so installers only ship the target's ffprobe.
 */

const fs = require('node:fs');
const path = require('node:path');

// builder-util Arch enum: 0 ia32, 1 x64, 2 armv7l, 3 arm64, 4 universal.
const ARCH_DIR = { 0: 'ia32', 1: 'x64', 2: 'arm', 3: 'arm64' };

exports.default = async function afterPack(context) {
  const { appOutDir, electronPlatformName, arch } = context;

  const probeBinDir = path.join(
    appOutDir,
    'resources',
    'app.asar.unpacked',
    'node_modules',
    'ffprobe-static',
    'bin'
  );
  if (!fs.existsSync(probeBinDir)) return;

  const keepArchDir = ARCH_DIR[arch] || null;
  let removed = 0;

  for (const platform of fs.readdirSync(probeBinDir)) {
    const platformDir = path.join(probeBinDir, platform);
    const stat = fs.statSync(platformDir);
    if (!stat.isDirectory()) continue;

    if (platform !== electronPlatformName) {
      fs.rmSync(platformDir, { recursive: true, force: true });
      removed += 1;
      continue;
    }

    // Same OS but a different CPU architecture (e.g. drop linux/ia32 on x64).
    if (keepArchDir) {
      for (const archName of fs.readdirSync(platformDir)) {
        if (archName !== keepArchDir) {
          fs.rmSync(path.join(platformDir, archName), { recursive: true, force: true });
          removed += 1;
        }
      }
    }
  }

  console.log(`  • afterPack pruned ${removed} foreign ffprobe binary folder(s) for ${electronPlatformName}/${keepArchDir || arch}`);
};
