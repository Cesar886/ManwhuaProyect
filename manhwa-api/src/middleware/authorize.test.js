const { requirePermission, requireRole } = require('./authorize');

function check(middleware, user) {
  const req = { user };
  const res = { statusCode: 200 };
  res.status = jest.fn(code => { res.statusCode = code; return res; });
  res.json = jest.fn(() => res);
  const next = jest.fn();
  middleware(req, res, next);
  return { res, next };
}

test('admin user list rejects anonymous and ordinary readers, permits admin', () => {
  const middleware = requirePermission('admin:users');
  expect(check(middleware, null).res.statusCode).toBe(401);
  expect(check(middleware, { role: 'reader' }).res.statusCode).toBe(403);
  expect(check(middleware, { role: 'admin' }).next).toHaveBeenCalledTimes(1);
});

test('superadmin maintenance rejects admin and permits superadmin', () => {
  const middleware = requireRole('superadmin');
  expect(check(middleware, { role: 'admin' }).res.statusCode).toBe(403);
  expect(check(middleware, { role: 'superadmin' }).next).toHaveBeenCalledTimes(1);
});
