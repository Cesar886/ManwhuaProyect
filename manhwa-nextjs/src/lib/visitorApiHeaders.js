import { isIP } from 'node:net';
import { headers } from 'next/headers';

// For dynamic visitor-triggered server calls only. Never use with shared
// private caches or as an API authorization credential.
export function visitorApiHeaders(request) {
  const ip = request.headers.get('cf-connecting-ip')?.trim();
  return ip && isIP(ip) ? { 'cf-connecting-ip': ip } : {};
}

export async function currentVisitorApiHeaders() {
  return visitorApiHeaders({ headers: await headers() });
}
