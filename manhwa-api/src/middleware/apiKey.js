/**
 * Middleware de API Key
 * Protege rutas públicas contra acceso no autorizado.
 * Acepta JWT (usuarios autenticados) O una API key interna para operaciones
 * de confianza.
 *
 * Explicitly public reads use allowPublicRead; the User-Agent never grants access.
 */

const jwt = require('jsonwebtoken');
const logger = require('../utils/logger');

/**
 * Requiere API Key O JWT válido.
 * - Header: x-api-key
 * - Header: Authorization: Bearer <jwt>
 * - Cookie: token (JWT)
 *
 * Si ninguno es válido, retorna 401.
 */
const requireApiKeyOrAuth = (req, res, next) => {
    // El catálogo de Spaces es de solo lectura y público; permitir cargarlo
    // localmente incluso si el bundle del frontend conserva una API key vieja.
    if (
        process.env.NODE_ENV === 'development' &&
        req.method === 'GET' &&
        req.path.startsWith('/manhwas')
    ) {
        return next();
    }

    // 1. Verificar API key
    const apiKey = req.headers['x-api-key'];
    if (apiKey && process.env.INTERNAL_API_KEY && apiKey === process.env.INTERNAL_API_KEY) {
        return next();
    }

    // 2. Verificar JWT (header o cookie)
    let token = null;
    if (req.headers.authorization?.startsWith('Bearer ')) {
        token = req.headers.authorization.split(' ')[1];
    } else if (req.cookies?.token) {
        token = req.cookies.token;
    }

    if (token) {
        try {
            jwt.verify(token, process.env.JWT_SECRET);
            return next();
        } catch (err) {
            // Token inválido, continuar al rechazo
        }
    }

    // 3. Ninguna credencial válida
    logger.warn(`API access denied: ${req.method} ${req.originalUrl} from ${req.ip}`);
    return res.status(401).json({
        success: false,
        message: 'Acceso denegado. Se requiere API key o token de autenticación.',
        code: 'UNAUTHORIZED'
    });
};

// Úsese explícitamente solo en rutas de lectura que hayan sido auditadas como
// públicas. No es un bypass global: cualquier GET nuevo sigue protegido hasta
// que la ruta declare esta intención.
const allowPublicRead = (req, res, next) => {
    if (req.method === 'GET') return next();
    return requireApiKeyOrAuth(req, res, next);
};

const requireInternalApiKey = (req, res, next) => {
    const configured = process.env.INTERNAL_API_KEY;
    if (configured && req.headers['x-api-key'] === configured) return next();
    return res.status(401).end();
};

module.exports = { requireApiKeyOrAuth, allowPublicRead, requireInternalApiKey };
