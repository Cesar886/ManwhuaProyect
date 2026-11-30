// Create and verify a physical release checkpoint before any schema change.
// Usage: node scripts/backup-db.js /path/to/backup.dump
require('dotenv').config();
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');

const target = process.argv[2];
if (!target || !target.endsWith('.dump')) {
    console.error('A .dump output path is required');
    process.exit(2);
}

const required = ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD'];
for (const name of required) {
    if (!process.env[name]) {
        console.error(`Missing database backup setting: ${name}`);
        process.exit(2);
    }
}

const pgEnv = {
    ...process.env,
    PGHOST: process.env.DB_HOST,
    PGPORT: process.env.DB_PORT,
    PGDATABASE: process.env.DB_NAME,
    PGUSER: process.env.DB_USER,
    PGPASSWORD: process.env.DB_PASSWORD,
};

const dump = spawnSync('pg_dump', ['--format=custom', '--no-owner', '--file', target], {
    env: pgEnv, stdio: ['ignore', 'ignore', 'pipe'],
});
if (dump.status !== 0) {
    console.error(`pg_dump failed (${dump.status ?? dump.error?.code ?? 'unknown'})`);
    process.exit(1);
}
fs.chmodSync(target, 0o600);
if (fs.statSync(target).size < 1024) {
    console.error('Database backup is unexpectedly small');
    process.exit(1);
}
const verify = spawnSync('pg_restore', ['--list', target], { stdio: ['ignore', 'ignore', 'pipe'] });
if (verify.status !== 0) {
    console.error('Database backup verification failed');
    process.exit(1);
}
console.log('Verified database backup created');
