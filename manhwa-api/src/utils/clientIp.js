const { isIP } = require('node:net');

/**
 * Apache proxies public traffic to the API over loopback. Trust Cloudflare's
 * client IP only after that trusted local hop. Direct connections always use
 * their socket address, even when they send a forged CF-Connecting-IP header.
 *
 * This relies on the deployment boundary being enforced too: port 3000 must
 * not be reachable externally, and Apache must accept public traffic only
 * from Cloudflare's published networks before forwarding it here.
 */
function getClientIp(req) {
  const socketIp = req.socket?.remoteAddress || null;
  const normalizedSocketIp = socketIp?.replace(/^::ffff:/, '');
  const isLocalProxy = normalizedSocketIp === '127.0.0.1' || normalizedSocketIp === '::1';
  const cloudflareIp = String(req.get?.('CF-Connecting-IP') || '').trim();

  if (isLocalProxy && isIP(cloudflareIp)) return cloudflareIp;
  return normalizedSocketIp || req.ip || null;
}

module.exports = { getClientIp };
