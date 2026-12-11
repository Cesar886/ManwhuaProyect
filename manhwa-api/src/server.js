/**
 * MANHWA API - Servidor Principal
 */

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { requireInternalApiKey } = require('./middleware/apiKey');
const path = require('path');

const { pool, query, testConnection } = require('./config/database');
const { validateRuntime } = require('./config/validateRuntime');
const { authenticate } = require('./middleware/auth');
const { requireRole } = require('./middleware/authorize');
const errorHandler = require('./middleware/errorHandler');
const notFound = require('./middleware/notFound');
const { requireValidOrigin, isAllowedSearchBot } = require('./middleware/security');
const logger = require('./utils/logger');
const { startIndexingDaemon, stopIndexingDaemon } = require('./services/googleIndexing');
const { startIndexNowDaemon, stopIndexNowDaemon } = require('./services/indexNowDaemon');
const { getClientIp } = require('./utils/clientIp');

// Importar rutas
const authRoutes = require('./routes/auth.routes');
const userRoutes = require('./routes/user.routes');
const seriesRoutes = require('./routes/series.routes');
const chapterRoutes = require('./routes/chapter.routes');
const commentRoutes = require('./routes/comment.routes');
const webhookRoutes = require('./routes/webhook.routes');
const collectionRoutes = require('./routes/collection.routes');
const requestRoutes = require('./routes/request.routes');
const bookmarkRoutes = require('./routes/bookmark.routes');
const genreRoutes = require('./routes/genre.routes');
const searchRoutes = require('./routes/search.routes');
const adminRoutes = require('./routes/admin.routes');
const uploadRoutes = require('./routes/upload.routes');
const spacesRoutes = require('./routes/spaces.routes');
const homeRowsRoutes = require('./routes/homeRows.routes');
const progressRoutes = require('./routes/progress.routes');
const donationRoutes = require('./routes/donation.routes');
const stripeRoutes = require('./routes/stripe.routes');
const achievementRoutes = require('./routes/achievement.routes');
const presenceRoutes = require('./routes/presence.routes');
const trackingRoutes = require('./routes/tracking.routes');
const trackRoutes = require('./routes/track.routes');
const notificationRoutes = require('./routes/notification.routes');


const app = express();
// Apache es el único salto local y no reescribe X-Forwarded-For. No confiar en
// cabeceras del cliente/Cloudflare para que req.ip no pueda cambiar el contador.
app.set('trust proxy', false);

// Normalize cover fields in every API response so clients receive all available
// snake_case and camelCase variants, with the documented source priority.
const normalizeCoverResponse = (value) => {
    if (Array.isArray(value)) return value.map(normalizeCoverResponse);
    if (!value || typeof value !== 'object') return value;
    if (value instanceof Date) return value;

    const normalized = Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, normalizeCoverResponse(item)])
    );
    const hasCoverFields = [
        'cover_url', 'cover_url_web', 'cover_url_tmo', 'cover_url_oni',
        'coverUrl', 'coverUrlWeb', 'coverUrlTmo', 'coverUrlOni', 'cover',
    ].some((key) => Object.prototype.hasOwnProperty.call(normalized, key));
    if (!hasCoverFields) return normalized;

    const cover_url = normalized.cover_url ?? normalized.coverUrl ?? null;
    const cover_url_web = normalized.cover_url_web ?? normalized.coverUrlWeb ?? null;
    const cover_url_tmo = normalized.cover_url_tmo ?? normalized.coverUrlTmo ?? null;
    const cover_url_oni = normalized.cover_url_oni ?? normalized.coverUrlOni ?? null;
    const effectiveCover = cover_url || cover_url_web || cover_url_tmo || cover_url_oni || normalized.cover || normalized.coverUrl || null;

    return {
        ...normalized,
        cover_url, cover_url_web, cover_url_tmo, cover_url_oni,
        cover: effectiveCover,
        coverUrl: effectiveCover,
        coverUrlWeb: cover_url_web,
        coverUrlTmo: cover_url_tmo,
        coverUrlOni: cover_url_oni,
    };
};

app.use((req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => json(normalizeCoverResponse(body));
    next();
});

// Lista de clientes SSE conectados (comentarios)
app.locals.sseClients = []

// Lista de clientes SSE para actualizaciones de racha (por usuario)
app.locals.streakClients = []

// Presencia en tiempo real: Map<userId, Set<Response>>
app.locals.onlineUsers = new Map()
// Watchers de presencia: [{ userId, res, connectedAt }]
app.locals.presenceWatchers = []
// Lectores por capítulo: Map<"slug_numero", Set<reader>>
app.locals.chapterReaders = new Map()
// Lectores por manhwa (detalle + capítulos): Map<"slug", Set<reader>>
app.locals.manhwaReaders = new Map()
// Watchers SSE de detalles de manhwa: Map<"slug", Set<{res, connectedAt}>>
app.locals.manhwaDetailWatchers = new Map()

// ============================================
// CONFIGURACIÓN DE SEGURIDAD
// ============================================

// Helmet - Headers de seguridad
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'"],
            styleSrc: ["'self'", "'unsafe-inline'"],
            imgSrc: ["'self'", "data:", "https:"],
            connectSrc: ["'self'"],
            fontSrc: ["'self'"],
            objectSrc: ["'none'"],
            frameAncestors: ["'none'"],
        }
    },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    hsts: {
        maxAge: 63072000,
        includeSubDomains: true,
        preload: true
    },
    frameguard: { action: "deny" }
}));

// Limpiar headers CORS duplicados de CDN/proxy
app.use((req, res, next) => {
    res.removeHeader('Access-Control-Allow-Origin');
    res.removeHeader('Access-Control-Allow-Methods');
    res.removeHeader('Access-Control-Allow-Headers');
    res.removeHeader('Access-Control-Allow-Credentials');
    next();
});

// Configuración CORS
const allowedOrigins = [
    'https://manhwa.website',
    'https://www.manhwa.website',
    'http://localhost:5173',
    'http://localhost:3000'
];

app.use(cors({
    origin: function (origin, callback) {
        // Requests sin Origin (server-to-server) no están sujetos a CORS en el navegador.
        // La protección real contra acceso no autorizado es JWT, no CORS.
        if (!origin) return callback(null, true);

        if (allowedOrigins.indexOf(origin) !== -1) {
            callback(null, true);
        } else {
            // La validación de Origin/Referer de abajo devuelve 403. Un error
            // del middleware CORS se traducía erróneamente en HTTP 500.
            callback(null, false);
        }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Cache-Control', 'x-api-key', 'x-timezone', 'x-device-id', 'x-search-context', 'x-lang'],
    exposedHeaders: ['Content-Type', 'Cache-Control', 'ETag',
        'X-IA-Guest-Limit', 'X-IA-Guest-Used', 'X-IA-Guest-Remaining',
        'X-IA-User-Limit', 'X-IA-User-Used', 'X-IA-User-Remaining',
        'Retry-After']
}));

// Middleware de seguridad estricta para Origin/Referer
app.use((req, res, next) => {
    // Excluir webhooks, callback de auth y assets estáticos si los hay
    if (req.path === '/api/stripe/webhook' || req.path.startsWith('/webhooks') || req.path.includes('/auth/callback')) return next();

    // CAMBIO: Permitir crawlers de motores de búsqueda legítimos (Googlebot, Bingbot, etc.)
    // Sin esto, los crawlers que no envían Origin/Referer recibían 403 en producción.
    const ua = req.headers['user-agent'] || '';
    if (isAllowedSearchBot(ua)) return next();

    // Permitir acceso a imágenes/recursos públicos sin validación estricta de origen
    if (req.method === 'GET' && !req.path.startsWith('/api/admin')) return next();

    const origin = req.headers.origin;
    const referer = req.headers.referer;

    // Verificar si el origen o referer coinciden con los permitidos
    // Usamos allowedOrigins definido arriba para consistencia
    const isAllowedOrigin = origin && allowedOrigins.some(domain => origin === domain || origin.startsWith(domain));
    const isAllowedReferer = referer && allowedOrigins.some(domain => referer.startsWith(domain));

    // Si hay Origin, debe ser válido
    if (origin && !isAllowedOrigin) {
        return res.status(403).json({ 
            success: false, 
            message: 'Origen no permitido',
            code: 'INVALID_ORIGIN'
        });
    }

    // Para métodos mutables (POST, PUT, DELETE, PATCH), EXIGIR Origin o Referer válido
    // Esto previene ataques CSRF y uso no autorizado de la API desde herramientas externas
    if (['POST', 'PUT', 'DELETE', 'PATCH'].includes(req.method)) {
        if (!isAllowedOrigin && !isAllowedReferer) {
            // Permitir localhost/Postman solo en desarrollo si es necesario, 
            // pero en producción bloquear si no hay origin/referer válido.
            if (process.env.NODE_ENV === 'production') {
                return res.status(403).json({ 
                    success: false, 
                    message: 'Acceso denegado: Se requiere origen válido para esta operación',
                    code: 'MISSING_ORIGIN'
                });
            }
        }
    }

    next();
});

// Proteccion adicional de Origen/Referer
app.use((req, res, next) => req.path === '/api/stripe/webhook' ? next() : requireValidOrigin(req, res, next));

// Internal server-to-API calls arrive over loopback without Cloudflare's
// client-IP header. Keep them out of the public per-IP quotas; public requests
// forwarded by Apache carry CF-Connecting-IP and continue to be rate limited.
const isInternalLoopbackRequest = (req) => {
    const socketIp = String(req.socket?.remoteAddress || '').replace(/^::ffff:/, '');
    const isLoopback = socketIp === '127.0.0.1' || socketIp === '::1';
    return isLoopback && !req.get('CF-Connecting-IP');
};

// `/auth/me` is a session-status probe used on navigation. Give it an
// independent, short-window limit so a visitor who reaches the general API
// quota can still discover that their session is valid/expired.
const authSessionLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: parseInt(process.env.AUTH_SESSION_RATE_LIMIT) || 60,
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    skip: isInternalLoopbackRequest,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        code: 'AUTH_SESSION_RATE_LIMIT',
        message: 'Demasiadas comprobaciones de sesión; inténtalo en un momento'
    },
});
app.use('/api/auth/me', authSessionLimiter);

// Rate limiting general. No UA-based bypass: the client controls User-Agent.
const limiter = rateLimit({
    windowMs: Math.max(parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 30 * 60 * 1000, 30 * 60 * 1000),
    // Browser navigation can make many API reads, and the quota is shared by
    // everyone behind the same public IP (including carrier/NAT networks).
    // Keep a useful per-IP ceiling without blocking ordinary profile browsing.
    max: Math.max(parseInt(process.env.RATE_LIMIT_MAX) || 1000, 1000),
    // req.ip is the loopback address for every public request because Apache
    // is the trusted local proxy. Separate public visitors by their verified IP.
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    message: {
        success: false,
        code: 'GENERAL_RATE_LIMIT',
        message: 'Demasiadas peticiones, intenta de nuevo más tarde'
    },
    standardHeaders: true,
    legacyHeaders: false,
    // The session probe has its own stricter per-minute limiter above.
    skip: (req) => req.path === '/auth/me' || isInternalLoopbackRequest(req),
});
app.use('/api/', limiter);

// Rate limiting estricto para auth
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 10,
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    message: {
        success: false,
        message: 'Demasiados intentos de autenticación'
    }
});
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);

// Rate limiting para búsqueda (anti-scraping)
  const searchLimiter = rateLimit({                                                                                                                                                           
      windowMs: 1 * 60 * 1000,                              
      max: 120,   // era 30 — aumentado para búsquedas IA con cache hits duplicados
      keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
      message: {
          success: false,
          code: 'SEARCH_RATE_LIMIT',
          message: 'Demasiadas búsquedas, intenta de nuevo en un momento'                                                                                                                     
      }                                                                                                                                                                                       
  });

app.use('/api/search', searchLimiter);

// Rate limiting anti-scraping para catálogo de series y spaces.
const catalogLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minuto
    max: parseInt(process.env.CATALOG_RATE_LIMIT) || 40, // 40 req/min
    message: {
        success: false,
        message: 'Demasiadas peticiones al catálogo. Intenta de nuevo en un momento.',
        code: 'RATE_LIMITED'
    },
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    skip: isInternalLoopbackRequest,
});
app.use('/api/series', catalogLimiter);
app.use('/api/spaces', catalogLimiter);

// Rate limiting para reset de password (anti email bombing)
const passwordResetLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    message: {
        success: false,
        message: 'Demasiadas solicitudes de restablecimiento de contraseña'
    }
});
app.use('/api/auth/forgot-password', passwordResetLimiter);
app.use('/api/auth/reset-password', passwordResetLimiter);

// Rate limiting para uploads (anti abuso)
const uploadLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    keyGenerator: (req) => getClientIp(req) || 'unknown-ip',
    message: {
        success: false,
        message: 'Demasiadas subidas, intenta de nuevo más tarde'
    }
});
app.use('/api/upload', uploadLimiter);

// ============================================
// MIDDLEWARE GENERAL
// ============================================

app.use(compression());
// Stripe signature verification needs the exact bytes received over HTTP.
app.use('/api/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser(process.env.COOKIE_SECRET));

// Logging
if (process.env.NODE_ENV === 'development') {
    app.use(morgan('dev'));
} else {
    app.use(morgan('combined'));
}

// Archivos estáticos (uploads)
app.use('/uploads', express.static(path.join(__dirname, '..', process.env.UPLOAD_DIR || 'uploads')));

// ============================================
// RUTAS DE LA API
// ============================================

app.get('/api', (req, res) => {
    res.json({
        success: true,
        message: 'Manhwa API v1.0',
        version: '1.0.0'
    });
});

// Health check
app.get('/api/health', async (req, res) => {
    try {
        await pool.query('SELECT 1');
        res.json({
            success: true,
            status: 'healthy',
            timestamp: new Date().toISOString()
        });
    } catch (error) {
        res.status(503).json({
            success: false,
            status: 'unhealthy'
        });
    }
});

// Monitoreo detallado — solo admins autenticados
app.get('/api/health/detailed', authenticate, requireRole('admin'), async (req, res) => {
    try {
        const { getPoolStats } = require('./config/database');
        const { getAuthCacheStats } = require('./middleware/auth');
        const spacesController = require('./controllers/spaces.controller');

        const dbStart = Date.now();
        await pool.query('SELECT 1');
        const dbLatency = Date.now() - dbStart;

        res.json({
            success: true,
            status: 'healthy',
            timestamp: new Date().toISOString(),
            uptime: process.uptime(),
            memory: {
                heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + 'MB',
                heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024) + 'MB',
                rss: Math.round(process.memoryUsage().rss / 1024 / 1024) + 'MB'
            },
            database: {
                status: 'connected',
                latency: dbLatency + 'ms',
                pool: getPoolStats()
            },
            caches: {
                auth: getAuthCacheStats(),
                spaces: spacesController.getCacheStats()
            },
            sse: {
                spacesClients: app.locals.spacesClients?.length || 0,
                commentClients: app.locals.sseClients?.length || 0,
                streakClients: app.locals.streakClients?.length || 0
            }
        });
    } catch (error) {
        res.status(503).json({
            success: false,
            status: 'unhealthy',
            error: 'Health check failed'
        });
    }
});

// Rutas de la API
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/series', seriesRoutes);
app.use('/api/chapters', chapterRoutes);

// SSE endpoint para comentarios en tiempo real (con límite de conexiones)
const MAX_SSE_CLIENTS = 200;
app.get('/api/comments/stream', (req, res) => {
    if (app.locals.sseClients.length >= MAX_SSE_CLIENTS) {
        return res.status(503).json({
            success: false,
            message: 'Demasiadas conexiones activas'
        });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')

    res.write(': connected\n\n')

    const client = { id: Date.now() + Math.random(), res, connectedAt: Date.now() }
    app.locals.sseClients.push(client)

    req.on('close', () => {
        try {
            app.locals.sseClients = app.locals.sseClients.filter(c => c !== client)
        } catch (e) { /* noop */ }
    })
});

app.use('/api/comments', commentRoutes);
// Read-only credential probe for rotation checks; JWTs do not authorize it.
app.get('/api/internal/key-check', requireInternalApiKey, (req, res) => res.status(204).end());
app.use('/api/webhooks', webhookRoutes);
app.use('/api/collections', collectionRoutes);
app.use('/api/requests', requestRoutes);
app.use('/api/bookmarks', bookmarkRoutes);
app.use('/api/genres', genreRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/spaces', spacesRoutes);
app.use('/api/home-rows', homeRowsRoutes);
app.use('/api/progress', progressRoutes);
app.use('/api/donations', donationRoutes);
app.use('/api/stripe', stripeRoutes);
app.use('/api/achievements', achievementRoutes);
app.use('/api/presence', presenceRoutes);
app.use('/api/tracking', trackingRoutes);
app.use('/api/track', trackRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/wall', require('./routes/wall.routes'));

// ============================================
// MANEJO DE ERRORES
// ============================================

app.use(notFound);
app.use(errorHandler);

// ============================================
// INICIAR SERVIDOR
// ============================================

const PORT = process.env.PORT || 3000;
const AI_GUEST_USAGE_RETENTION_DAYS = Math.max(1, parseInt(process.env.AI_GUEST_USAGE_RETENTION_DAYS, 10) || 30);
const AI_GUEST_USAGE_CLEANUP_INTERVAL_MS = Math.max(60 * 60 * 1000, parseInt(process.env.AI_GUEST_USAGE_CLEANUP_INTERVAL_MS, 10) || 24 * 60 * 60 * 1000);

let aiGuestUsageCleanupTableMissingLogged = false;

const cleanupAiGuestUsage = async () => {
    try {
        const result = await query(
            `DELETE FROM ai_guest_daily_usage
             WHERE usage_date < (CURRENT_DATE - ($1::int * INTERVAL '1 day'))::date`,
            [AI_GUEST_USAGE_RETENTION_DAYS]
        );

        const deletedRows = result?.rowCount || 0;
        if (deletedRows > 0) {
            logger.info(`Limpieza IA invitados: ${deletedRows} registros eliminados (retención ${AI_GUEST_USAGE_RETENTION_DAYS} días)`);
        }
    } catch (error) {
        // 42P01: undefined_table (migración no aplicada todavía)
        if (error?.code === '42P01') {
            if (!aiGuestUsageCleanupTableMissingLogged) {
                aiGuestUsageCleanupTableMissingLogged = true;
                logger.warn('Limpieza IA invitados omitida: la tabla ai_guest_daily_usage no existe todavía. Ejecuta la migración 005_add_ai_guest_daily_usage.sql.');
            }
            return;
        }

        logger.error('Error en limpieza IA invitados:', error);
    }
};

const startServer = async () => {
    try {
        validateRuntime();
        await testConnection();

        app.listen(PORT, '127.0.0.1', () => {
            logger.info(`MANHWA API v1.0 - Servidor corriendo en http://localhost:${PORT} - Entorno: ${process.env.NODE_ENV || 'development'}`);

            const spacesController = require('./controllers/spaces.controller');
            if (process.env.NODE_ENV === 'development') {
                if (process.env.SPACES_PRELOAD_IN_DEVELOPMENT === 'true') {
                    logger.info('Precarga del catálogo desde DigitalOcean Spaces activada para desarrollo');
                    spacesController.preloadCache();
                } else {
                    logger.info('Precarga de Spaces e IndexNow desactivados en desarrollo');
                }
            } else if (process.env.NODE_ENV !== 'test') {
                spacesController.preloadCache();
                spacesController.startAutoPreload();

                // IndexNow se mantiene solo fuera del entorno de desarrollo.
                startIndexNowDaemon();
            }

            // Google Indexing se ejecuta en cada arranque local o de producción.
            // Los tests no deben enviar solicitudes externas.
            if (process.env.NODE_ENV !== 'test') startIndexingDaemon();

            // Limpieza de registros antiguos del límite de IA para invitados
            cleanupAiGuestUsage();
            setInterval(cleanupAiGuestUsage, AI_GUEST_USAGE_CLEANUP_INTERVAL_MS);

            // Limpieza periódica de clientes SSE zombie
            const SSE_CLIENT_TIMEOUT = 60 * 1000; // 1 minuto para detectar conexiones muertas más rápido
            setInterval(() => {
                const now = Date.now();
                let zombiesRemoved = 0;

                if (app.locals.spacesClients?.length > 0) {
                    const beforeCount = app.locals.spacesClients.length;
                    app.locals.spacesClients = app.locals.spacesClients.filter(client => {
                        const age = now - (client.lastActivity || client.connectedAt);
                        if (age > SSE_CLIENT_TIMEOUT) {
                            return false;
                        }
                        return true;
                    });
                    zombiesRemoved += beforeCount - app.locals.spacesClients.length;
                }

                if (app.locals.sseClients?.length > 0) {
                    const beforeCount = app.locals.sseClients.length;
                    app.locals.sseClients = app.locals.sseClients.filter(client => {
                        const age = now - (client.connectedAt || now);
                        if (age > SSE_CLIENT_TIMEOUT) {
                            return false;
                        }
                        return true;
                    });
                    zombiesRemoved += beforeCount - app.locals.sseClients.length;
                }

                if (app.locals.streakClients?.length > 0) {
                    const beforeCount = app.locals.streakClients.length;
                    app.locals.streakClients = app.locals.streakClients.filter(client => {
                        const age = now - (client.connectedAt || now);
                        return age <= SSE_CLIENT_TIMEOUT;
                    });
                    zombiesRemoved += beforeCount - app.locals.streakClients.length;
                }

                if (app.locals.presenceWatchers?.length > 0) {
                    const beforeCount = app.locals.presenceWatchers.length;
                    app.locals.presenceWatchers = app.locals.presenceWatchers.filter(w => {
                        const age = now - (w.connectedAt || now);
                        return age <= SSE_CLIENT_TIMEOUT;
                    });
                    zombiesRemoved += beforeCount - app.locals.presenceWatchers.length;
                }

                // Limpieza de lectores de capítulos zombies
                if (app.locals.chapterReaders?.size > 0) {
                    for (const [key, set] of app.locals.chapterReaders.entries()) {
                        const before = set.size;
                        for (const r of set) {
                            // Eliminar si está muerto O si es viejo
                            const age = now - (r.connectedAt || now);
                            if (r.res?.writableEnded || r.res?.destroyed || age > SSE_CLIENT_TIMEOUT) {
                                set.delete(r);
                            }
                        }
                        if (set.size === 0) {
                            app.locals.chapterReaders.delete(key);
                        }
                        zombiesRemoved += before - set.size;
                    }
                }

                // Limpieza de lectores de manhwa zombies
                if (app.locals.manhwaReaders?.size > 0) {
                    for (const [key, set] of app.locals.manhwaReaders.entries()) {
                        const before = set.size;
                        for (const r of set) {
                            // Eliminar si está muerto O si es viejo
                            const age = now - (r.connectedAt || now);
                            if (r.res?.writableEnded || r.res?.destroyed || age > SSE_CLIENT_TIMEOUT) {
                                set.delete(r);
                            }
                        }
                        if (set.size === 0) {
                            app.locals.manhwaReaders.delete(key);
                        }
                        zombiesRemoved += before - set.size;
                    }
                }

                // Limpieza de watchers de detalles de manhwa zombies
                if (app.locals.manhwaDetailWatchers?.size > 0) {
                    for (const [slug, set] of app.locals.manhwaDetailWatchers.entries()) {
                        const before = set.size;
                        for (const w of set) {
                            // Eliminar si está muerto O si es viejo
                            const age = now - (w.connectedAt || now);
                            if (w.res?.writableEnded || w.res?.destroyed || age > SSE_CLIENT_TIMEOUT) {
                                set.delete(w);
                            }
                        }
                        if (set.size === 0) {
                            app.locals.manhwaDetailWatchers.delete(slug);
                        }
                        zombiesRemoved += before - set.size;
                    }
                }

                try {
                    const { getUpdateClientsMap } = spacesController;
                    if (getUpdateClientsMap) {
                        const updateClientsMap = getUpdateClientsMap();
                        if (updateClientsMap && updateClientsMap.size > 0) {
                            for (const [clientId, client] of updateClientsMap.entries()) {
                                const age = now - (client.lastActivity || client.connectedAt);
                                if (age > SSE_CLIENT_TIMEOUT) {
                                    updateClientsMap.delete(clientId);
                                    zombiesRemoved++;
                                }
                            }
                        }
                    }
                } catch (e) { /* noop */ }

                if (zombiesRemoved > 0) {
                    logger.info(`Limpieza SSE: ${zombiesRemoved} clientes zombie eliminados`);
                }
            }, 60000);
        });
    } catch (error) {
        console.error('Error iniciando servidor:', error);
        process.exit(1);
    }
};

if (require.main === module) {
    startServer();

    // Graceful shutdown
    const shutdown = (signal) => {
        logger.info(`${signal} recibido. Cerrando servidor...`);
        stopIndexingDaemon();
        stopIndexNowDaemon();
        process.exit(0);
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
}

module.exports = app;
