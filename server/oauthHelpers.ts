import crypto from 'crypto';
import type { Request } from 'express';

export interface DiscordUserSession {
  id: string;
  username: string;
  globalName?: string;
  avatar?: string | null;
  connectedAt: number;
}

interface OAuthGlobalStore {
  secret: string;
  usedNonces: Map<string, number>;
  rpcStateByUser: Map<
    string,
    {
      enabled: boolean;
      format: 'full' | 'track_artist' | 'minimal';
      title?: string;
      artist?: string;
      album?: string;
      artwork?: string;
      updatedAt: number;
    }
  >;
}

const globalRef = globalThis as typeof globalThis & { __heavenOAuthStore?: OAuthGlobalStore };

if (!globalRef.__heavenOAuthStore) {
  globalRef.__heavenOAuthStore = {
    secret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
    usedNonces: new Map(),
    rpcStateByUser: new Map(),
  };
}

export const oauthStore = globalRef.__heavenOAuthStore;

export function resolveRequestOrigin(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

export function isAllowedRequestOrigin(req: Request): boolean {
  const origin = req.headers.origin;
  if (!origin || typeof origin !== 'string') return false;
  try {
    const parsedOrigin = new URL(origin);
    const currentOrigin = resolveRequestOrigin(req);
    if (origin === currentOrigin) return true;
    const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host');
    if (host && parsedOrigin.host === host) return true;
    const extraAllowed = (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((s) => s.trim().replace(/\/+$/, ''))
      .filter(Boolean);
    if (extraAllowed.includes(origin)) return true;
    if (parsedOrigin.protocol === 'http:' && (parsedOrigin.hostname === 'localhost' || parsedOrigin.hostname === '127.0.0.1')) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createOAuthNonce(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function signToken(payload: Record<string, unknown>): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', oauthStore.secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken<T extends Record<string, unknown>>(token?: string): T | null {
  if (!token || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expected = crypto.createHmac('sha256', oauthStore.secret).update(encoded).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    return parsed;
  } catch {
    return null;
  }
}

export function getDiscordCallbackUrls(req: Request): string[] {
  const origin = resolveRequestOrigin(req);
  const urls = new Set<string>([`${origin}/auth/callback`]);
  if (origin.includes('ais-dev-')) {
    urls.add(`${origin.replace('ais-dev-', 'ais-pre-')}/auth/callback`);
  }
  return Array.from(urls);
}
