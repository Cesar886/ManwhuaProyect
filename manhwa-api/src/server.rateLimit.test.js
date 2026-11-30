const jwt = require('jsonwebtoken');

const previous = {
  RATE_LIMIT_MAX: process.env.RATE_LIMIT_MAX,
  CATALOG_RATE_LIMIT: process.env.CATALOG_RATE_LIMIT,
  INTERNAL_API_KEY: process.env.INTERNAL_API_KEY,
  JWT_SECRET: process.env.JWT_SECRET,
};
process.env.RATE_LIMIT_MAX = '12';
process.env.CATALOG_RATE_LIMIT = '3';
process.env.INTERNAL_API_KEY = 'local-current-test-key';
process.env.JWT_SECRET = 'local-jwt-test-secret';

const realSetInterval = global.setInterval;
const intervalSpy = jest.spyOn(global, 'setInterval').mockImplementation((...args) => {
  const timer = realSetInterval(...args);
  timer.unref?.();
  return timer;
});
const app = require('./server');
intervalSpy.mockRestore();
let server;
let base;

beforeAll(async () => {
  server = await new Promise((resolve) => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

async function request(path, ip, options = {}) {
  return fetch(`${base}${path}`, {
    ...options,
    headers: {
      Origin: 'https://manhwaimperial.site',
      'CF-Connecting-IP': ip,
      ...(options.headers || {}),
    },
  });
}

test('real catalog limiter separates visitors and does not exempt forged Googlebot UA', async () => {
  const path = '/api/spaces/__rate_limit_probe__';
  for (let i = 0; i < 3; i++) {
    expect((await request(path, '198.51.100.11', { headers: { 'User-Agent': 'Googlebot' } })).status).toBe(404);
  }
  expect((await request(path, '198.51.100.11', { headers: { 'User-Agent': 'Googlebot' } })).status).toBe(429);
  expect((await request(path, '198.51.100.12', { headers: { 'User-Agent': 'Googlebot' } })).status).toBe(404);
});

test('real general limiter separates visitors', async () => {
  for (let i = 0; i < 12; i++) {
    expect((await request('/api', '198.51.100.21')).status).toBe(200);
  }
  expect((await request('/api', '198.51.100.21')).status).toBe(429);
  expect((await request('/api', '198.51.100.22')).status).toBe(200);
});

test('AI quota 429 identifies the general limiter, not the daily quota', async () => {
  for (let i = 0; i < 12; i++) {
    expect((await request('/api', '198.51.100.23')).status).toBe(200);
  }
  const response = await request('/api/search/ai/quota', '198.51.100.23');
  expect(response.status).toBe(429);
  expect((await response.json()).code).toBe('GENERAL_RATE_LIMIT');
});

test('retired key does not authorize, but does not break public GET or valid JWT action', async () => {
  const retired = { 'x-api-key': 'local-retired-test-key' };
  expect((await request('/api', '198.51.100.31', { headers: retired })).status).toBe(200);
  expect((await request('/api/internal/key-check', '198.51.100.31', { headers: retired })).status).toBe(401);
  expect((await request('/api/comments/typing', '198.51.100.31', {
    method: 'POST', headers: { ...retired, 'Content-Type': 'application/json' }, body: '{}',
  })).status).toBe(401);
  const token = jwt.sign({ id: 'local-test-user' }, process.env.JWT_SECRET);
  expect((await request('/api/comments/typing', '198.51.100.31', {
    method: 'POST', headers: { ...retired, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
  })).status).toBe(204);
});

test('cross-origin mutation is rejected as 403 instead of an internal error', async () => {
  const response = await request('/api/comments/typing', '198.51.100.32', {
    method: 'POST',
    headers: { Origin: 'https://attacker.example', Cookie: 'token=fake-test-token', 'Content-Type': 'application/json' },
    body: '{}',
  });
  expect(response.status).toBe(403);
});
