const MIN_SECRET_LENGTH = 32;

function validateRuntime(env = process.env) {
    const required = ['JWT_SECRET', 'JWT_REFRESH_SECRET'];
    for (const name of required) {
        const value = env[name];
        if (typeof value !== 'string' || value.trim().length < MIN_SECRET_LENGTH || value.trim() !== value) {
            throw new Error(`${name} must be at least ${MIN_SECRET_LENGTH} characters and contain no surrounding whitespace`);
        }
    }
    if (env.JWT_SECRET === env.JWT_REFRESH_SECRET) {
        throw new Error('JWT_SECRET and JWT_REFRESH_SECRET must be different');
    }
}

module.exports = { validateRuntime };
