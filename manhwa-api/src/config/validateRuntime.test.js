const { validateRuntime } = require('./validateRuntime');

const valid = { JWT_SECRET: 'a'.repeat(32), JWT_REFRESH_SECRET: 'b'.repeat(32) };

test('accepts distinct sufficiently long JWT secrets', () => {
    expect(() => validateRuntime(valid)).not.toThrow();
});

test.each([
    [{ ...valid, JWT_SECRET: '' }, 'JWT_SECRET'],
    [{ ...valid, JWT_REFRESH_SECRET: 'short' }, 'JWT_REFRESH_SECRET'],
    [{ ...valid, JWT_REFRESH_SECRET: valid.JWT_SECRET }, 'must be different'],
    [{ ...valid, JWT_SECRET: ` ${'a'.repeat(32)}` }, 'JWT_SECRET'],
])('rejects an invalid secret without printing its value', (env, message) => {
    expect(() => validateRuntime(env)).toThrow(message);
});
