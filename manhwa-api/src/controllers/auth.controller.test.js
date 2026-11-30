jest.mock('../config/database', () => ({
    query: jest.fn(),
    transaction: jest.fn()
}));
jest.mock('../middleware/auth', () => ({
    generateTokens: jest.fn(() => ({ accessToken: 'access', refreshToken: 'refresh' })),
    verifyRefreshToken: jest.fn()
}));

const bcrypt = require('bcryptjs');
const { query } = require('../config/database');
const { login, changePassword } = require('./auth.controller');

const response = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
    cookie: jest.fn(),
    setHeader: jest.fn()
});

describe('autenticación con cuentas sin contraseña local', () => {
    beforeEach(() => jest.clearAllMocks());

    test('login de cuenta OAuth devuelve 401 en vez de error interno', async () => {
        query.mockResolvedValueOnce({ rows: [{ password_hash: null }] });
        const compare = jest.spyOn(bcrypt, 'compare');
        const res = response();
        const next = jest.fn();

        await login({ body: { login: 'lector@example.com', password: 'incorrecta' } }, res, next);

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ success: false, message: 'Credenciales inválidas' });
        expect(compare).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
        compare.mockRestore();
    });

    test('cambiar contraseña sin una contraseña local devuelve error claro', async () => {
        query.mockResolvedValueOnce({ rows: [{ password_hash: null }] });
        const compare = jest.spyOn(bcrypt, 'compare');
        const res = response();
        const next = jest.fn();

        await changePassword({
            user: { id: 'user-id' },
            body: { currentPassword: 'anterior', newPassword: 'Nueva1234' }
        }, res, next);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({
            success: false,
            message: 'Tu cuenta no tiene una contraseña configurada'
        });
        expect(compare).not.toHaveBeenCalled();
        expect(next).not.toHaveBeenCalled();
        compare.mockRestore();
    });

    test('login con contraseña válida mantiene el inicio de sesión', async () => {
        const user = {
            id: 'user-id', username: 'lector', email: 'lector@example.com',
            password_hash: bcrypt.hashSync('Correcta123', 4),
            role: 'user', status: 'active', is_premium: false
        };
        query.mockResolvedValueOnce({ rows: [user] })
            .mockResolvedValueOnce({ rowCount: 1 })
            .mockResolvedValueOnce({ rowCount: 1 });
        const req = {
            body: { login: 'lector@example.com', password: 'Correcta123' },
            ip: '127.0.0.1', get: jest.fn(() => 'test')
        };
        const res = response();
        const next = jest.fn();

        await login(req, res, next);

        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(res.cookie).toHaveBeenCalledTimes(2);
        expect(next).not.toHaveBeenCalled();
    });
});
