'use strict';

/**
 * Output path planning and conflict resolution.
 * Ensures outputs never overwrite source files and applies the selected
 * conflict policy (rename / overwrite / skip).
 */

const path = require('node:path');
const fs = require('node:fs');

function uniquePath(candidate) {
  const dir = path.dirname(candidate);
  const ext = path.extname(candidate);
  const base = path.basename(candidate, ext);
  let index = 1;
  let next = candidate;
  while (fs.existsSync(next)) {
    next = path.join(dir, `${base} (${index})${ext}`);
    index += 1;
  }
  return next;
}

/**
 * @param {object} params
 * @param {{name:string,path:string}} params.file
 * @param {{ext:string}} params.formatDef
 * @param {string} params.outputDir
 * @param {'rename'|'overwrite'|'skip'} params.conflictPolicy
 */
function planOutput({ file, formatDef, outputDir, conflictPolicy }) {
  const targetExt = formatDef.ext;
  const base = file.name.replace(/\.[^.]+$/, '') || 'output';
  const dir = outputDir && outputDir.trim() ? outputDir : file.dir;

  let output = path.join(dir, `${base}.${targetExt}`);

  // Safety guard: writing onto the input path would destroy the source.
  if (path.resolve(output) === path.resolve(file.path)) {
    output = path.join(dir, `${base}_converted.${targetExt}`);
  }

  let action = 'create';
  if (fs.existsSync(output)) {
    if (conflictPolicy === 'overwrite') {
      action = 'overwrite';
    } else if (conflictPolicy === 'skip') {
      action = 'skip';
    } else {
      output = uniquePath(output);
      action = 'rename';
    }
  }

  return { output, action };
}

module.exports = { planOutput, uniquePath };
