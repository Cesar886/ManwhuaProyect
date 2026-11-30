jest.mock('../config/database', () => ({ query: jest.fn(), transaction: jest.fn() }));
jest.mock('../config/roles', () => ({
    canModifyUser: jest.fn(() => true),
    getAssignableRoles: jest.fn(() => ['admin'])
}));
jest.mock('../middleware/auth', () => ({ invalidateUserCache: jest.fn() }));

const { query } = require('../config/database');
const { invalidateUserCache } = require('../middleware/auth');
const { updateUserRole, updateUserStatus } = require('./user.controller');

const response = () => ({ status: jest.fn().mockReturnThis(), json: jest.fn() });

describe('cambios de permisos invalidan la caché de autenticación', () => {
    beforeEach(() => jest.clearAllMocks());

    test('cambio de rol', async () => {
        query.mockResolvedValueOnce({ rows: [{ id: 'target-id', role: 'user' }] })
            .mockResolvedValue({ rowCount: 1 });
        const res = response();
        const next = jest.fn();
        await updateUserRole({ params: { username: 'test' }, body: { role: 'admin' },
            user: { id: 'actor-id', role: 'superadmin' }, ip: '127.0.0.1' }, res, next);
        expect(invalidateUserCache).toHaveBeenCalledWith('target-id');
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(next).not.toHaveBeenCalled();
    });

    test('suspensión o baneo', async () => {
        query.mockResolvedValueOnce({ rows: [{ id: 'target-id', role: 'user', status: 'active' }] })
            .mockResolvedValue({ rowCount: 1 });
        const res = response();
        const next = jest.fn();
        await updateUserStatus({ params: { username: 'test' }, body: { status: 'suspended' },
            user: { id: 'actor-id', role: 'superadmin' }, ip: '127.0.0.1' }, res, next);
        expect(invalidateUserCache).toHaveBeenCalledWith('target-id');
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
        expect(next).not.toHaveBeenCalled();
    });
});
