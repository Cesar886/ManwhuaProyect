import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const deployDir = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(deployDir);
const releaseId = '20261130T000000Z-abcdef';

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`);
  return result;
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'manhwa-release-test-'));
  const releaseRoot = path.join(root, 'releases');
  const shared = path.join(root, 'shared');
  const archives = path.join(root, 'archives');
  const bin = path.join(root, 'bin');
  for (const dir of [releaseRoot, shared, archives, bin, ...['uploads', 'data', 'logs', 'backups'].map((name) => path.join(shared, name))]) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const apiEnv = 'JWT_SECRET=' + 'a'.repeat(32) + '\nJWT_REFRESH_SECRET=' + 'b'.repeat(32)
    + '\nINTERNAL_API_KEY=' + 'c'.repeat(32)
    + '\nDB_HOST=127.0.0.1\nDB_PORT=55473\nDB_NAME=fixture\nDB_USER=fixture\nDB_PASSWORD=fixture\n';
  fs.writeFileSync(path.join(shared, 'api.env'), apiEnv);
  fs.writeFileSync(path.join(shared, 'frontend.env'), 'INTERNAL_API_KEY=' + 'c'.repeat(32) + '\nPRESENCE_SECRET=' + 'd'.repeat(32) + '\n');
  fs.writeFileSync(path.join(shared, 'presence.env'), 'PRESENCE_SECRET=' + 'd'.repeat(32) + '\n');

  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, MANHWA_RELEASE_ROOT: releaseRoot,
    MANHWA_SHARED_DIR: shared, MANHWA_ARCHIVE_DIR: archives, MANHWA_SERVICE_USER: os.userInfo().username };
  for (const component of ['api', 'frontend', 'presence']) {
    const old = path.join(releaseRoot, component, 'releases', 'old');
    fs.mkdirSync(old, { recursive: true });
    const current = path.join(root, `current-${component}`);
    fs.symlinkSync(old, current);
    env[`MANHWA_CURRENT_${component.toUpperCase()}`] = current;
  }

  const wrapper = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  wrapper('runuser', 'shift 3\nexec "$@"');
  wrapper('chown', 'exit 0');
  wrapper('npm', 'if [ "$1" = ci ] && [ "$FAIL_STAGE" = install ]; then exit 1; fi\nif [ "$1" = run ] && [ "$FAIL_STAGE" = migration ]; then exit 1; fi\nexit 0');
  wrapper('systemctl', 'if [ "$1" = restart ] && [ "$FAIL_STAGE" = startup ] && [ ! -e "$MANHWA_SHARED_DIR/startup-failed" ]; then touch "$MANHWA_SHARED_DIR/startup-failed"; exit 1; fi\nexit 0');
  wrapper('curl', 'if [ "$FAIL_STAGE" = health ]; then exit 22; fi\ncase " $* " in *"%{http_code}"*) printf 101;; esac\nexit 0');
  wrapper('pg_dump', 'for arg in "$@"; do case "$arg" in *.dump) dd if=/dev/zero of="$arg" bs=1024 count=2 status=none;; esac; done\nexit 0');
  wrapper('pg_restore', 'exit 0');

  const source = path.join(root, 'source');
  for (const component of ['api', 'frontend', 'presence']) fs.mkdirSync(path.join(source, component), { recursive: true });
  const api = path.join(source, 'api');
  fs.mkdirSync(path.join(api, 'scripts'));
  fs.mkdirSync(path.join(api, 'src', 'config'), { recursive: true });
  fs.mkdirSync(path.join(api, 'node_modules'));
  fs.copyFileSync(path.join(repo, 'manhwa-api', 'scripts', 'backup-db.js'), path.join(api, 'scripts', 'backup-db.js'));
  fs.copyFileSync(path.join(repo, 'manhwa-api', 'src', 'config', 'validateRuntime.js'), path.join(api, 'src', 'config', 'validateRuntime.js'));
  fs.symlinkSync(path.join(repo, 'manhwa-api', 'node_modules', 'dotenv'), path.join(api, 'node_modules', 'dotenv'));
  fs.writeFileSync(path.join(source, 'frontend', 'server.js'), '');
  fs.writeFileSync(path.join(source, 'presence', 'index.js'), '');
  for (const component of ['api', 'frontend', 'presence']) {
    const archive = path.join(archives, `manhwa-${releaseId}-${component}.tar.gz`);
    if (component === 'frontend') run('tar', ['-czf', archive, '-C', path.join(source, component), '.']);
    else run('tar', ['-czf', archive, '-C', source, component]);
  }
  return { root, env, releaseRoot, shared };
}

for (const stage of ['install', 'migration', 'startup', 'health']) {
  test(`release retains previous code when ${stage} fails`, () => {
    const { root, env, releaseRoot, shared } = fixture();
    try {
      const old = Object.fromEntries(['api', 'frontend', 'presence'].map((component) =>
        [component, fs.realpathSync(env[`MANHWA_CURRENT_${component.toUpperCase()}`])]));
      const result = spawnSync('bash', [path.join(deployDir, 'remote-release.sh'), 'activate', releaseId], {
        env: { ...env, FAIL_STAGE: stage }, encoding: 'utf8',
      });
      assert.notEqual(result.status, 0, result.stdout + result.stderr);
      for (const component of ['api', 'frontend', 'presence']) {
        assert.equal(fs.realpathSync(env[`MANHWA_CURRENT_${component.toUpperCase()}`]), old[component]);
      }
      if (['migration', 'startup', 'health'].includes(stage)) {
        assert.ok(fs.existsSync(path.join(shared, 'backups', `${releaseId}.dump`)), result.stdout + result.stderr);
      }
      assert.ok(fs.existsSync(path.join(releaseRoot, 'api', 'releases', releaseId)));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
}

test('release activates all components after verified preparation', () => {
  const { root, env, releaseRoot, shared } = fixture();
  try {
    const result = spawnSync('bash', [path.join(deployDir, 'remote-release.sh'), 'activate', releaseId], {
      env, encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    for (const component of ['api', 'frontend', 'presence']) {
      assert.equal(fs.realpathSync(env[`MANHWA_CURRENT_${component.toUpperCase()}`]),
        path.join(releaseRoot, component, 'releases', releaseId));
    }
    assert.ok(fs.existsSync(path.join(shared, 'backups', `${releaseId}.dump`)));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('copied local deploy script stops when the build fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'manhwa-build-failure-'));
  try {
    const bin = path.join(root, 'bin');
    fs.mkdirSync(bin);
    fs.mkdirSync(path.join(root, 'manhwa-nextjs'));
    fs.writeFileSync(path.join(root, 'manhwa-nextjs', 'package.json'), '{}');
    fs.copyFileSync(path.join(repo, 'deploy.sh'), path.join(root, 'deploy.sh'));
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nif [ "$1" = run ] && [ "$2" = build ]; then exit 23; fi\nexit 0\n', { mode: 0o755 });
    fs.writeFileSync(path.join(bin, 'git'), '#!/bin/sh\nprintf abcdef\n', { mode: 0o755 });
    const result = spawnSync('bash', [path.join(root, 'deploy.sh'), '--preflight'], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8',
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout + result.stderr, /Preparing frontend/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
