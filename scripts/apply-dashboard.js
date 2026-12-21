'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

// Apply to an extracted RAMpage app.asar before repacking. Preflight the whole
// diff so a different release cannot silently receive a partial UI change.
function applyDashboard(appRoot) {
  const cwd = fs.realpathSync(appRoot);
  const assets = path.resolve(__dirname, '../integrations/dashboard');
  const patch = path.join(assets, 'renderer.patch');
  const css = fs.readFileSync(path.join(assets, 'dashboard.css'));
  const git = (...args) => {
    const result = spawnSync('git', ['apply', ...args, patch], {
      cwd, encoding: 'utf8', env: { ...process.env, GIT_CEILING_DIRECTORIES: path.dirname(cwd) },
    });
    if (result.error) throw result.error;
    return result;
  };
  const check = git('--check');
  if (check.status === 0) {
    const applied = git();
    if (applied.status !== 0) throw new Error(applied.stderr);
  } else if (git('--reverse', '--check').status !== 0) {
    throw new Error('Incompatible RAMpage renderer. Expected v1.0.32.\n' + check.stderr);
  }
  fs.writeFileSync(path.join(cwd, 'src', 'renderer', 'dashboard.css'), css);
}

if (require.main === module) {
  if (!process.argv[2]) throw new Error('Usage: node scripts/apply-dashboard.js <extracted-app-directory>');
  applyDashboard(process.argv[2]);
}
module.exports = { applyDashboard };
