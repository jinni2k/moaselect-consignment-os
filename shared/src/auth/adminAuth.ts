import type { AdminAccountRecord, PlatformIntegrationConfig } from '../types.js';

const PBKDF2_ITERATIONS = 100_000;
const SESSION_PREFIX = 'msadm';
const DEFAULT_SESSION_TTL_SEC = 7 * 24 * 60 * 60; // 7 days

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
    return null;
  }
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array<ArrayBuffer> | null {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (input.length % 4)) % 4);
    const binary = atob(padded);
    const out = new Uint8Array(new ArrayBuffer(binary.length));
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i]! ^ b[i]!;
  }
  return diff === 0;
}

function passwordFingerprint(passwordHash: string): string {
  const parts = passwordHash.split('$');
  const hashPart = parts[3] ?? passwordHash;
  return hashPart.slice(0, 16);
}

export function validateAdminUsername(raw: string): { ok: boolean; normalized: string; message?: string } {
  const normalized = raw.trim();
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(normalized)) {
    return {
      ok: false,
      normalized,
      message: '어드민 아이디는 영문·숫자·._- 조합 3~32자로 입력하세요.',
    };
  }
  return { ok: true, normalized };
}

export function validateAdminPassword(raw: string): { ok: boolean; message?: string } {
  if (typeof raw !== 'string' || raw.length < 8 || raw.length > 128) {
    return {
      ok: false,
      message: '비밀번호는 8자 이상 128자 이하로 입력하세요.',
    };
  }
  return { ok: true };
}

export async function hashAdminPassword(password: string): Promise<string> {
  const salt = new Uint8Array(16);
  globalThis.crypto.getRandomValues(salt);
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256,
  );
  return `pbkdf2_sha256$${PBKDF2_ITERATIONS}$${bytesToHex(salt)}$${bytesToHex(new Uint8Array(derived))}`;
}

export async function verifyAdminPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2_sha256') {
    return false;
  }
  const iterations = Number(parts[1]);
  const salt = hexToBytes(parts[2] ?? '');
  const expected = hexToBytes(parts[3] ?? '');
  if (!Number.isFinite(iterations) || iterations < 10_000 || iterations > 300_000 || !salt || !expected) {
    return false;
  }
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  const derived = await globalThis.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    expected.length * 8,
  );
  return timingSafeEqualBytes(new Uint8Array(derived), expected);
}

async function importHmacKey(secret: string) {
  return globalThis.crypto.subtle.importKey(
    'raw',
    encoder.encode(`moaselect-admin-session-v1:${secret}`),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function issueAdminSessionToken(params: {
  username: string;
  passwordHash: string;
  secret: string;
  ttlSec?: number;
}): Promise<{ token: string; expiresAt: string }> {
  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = nowSec + (params.ttlSec ?? DEFAULT_SESSION_TTL_SEC);
  const payloadObj = {
    u: params.username,
    iat: nowSec,
    exp: expSec,
    pv: passwordFingerprint(params.passwordHash),
  };
  const payloadB64 = bytesToBase64Url(encoder.encode(JSON.stringify(payloadObj)));
  const signingInput = `${SESSION_PREFIX}.${payloadB64}`;
  const key = await importHmacKey(params.secret);
  const sigBuf = await globalThis.crypto.subtle.sign('HMAC', key, encoder.encode(signingInput));
  const sigB64 = bytesToBase64Url(new Uint8Array(sigBuf));
  return {
    token: `${signingInput}.${sigB64}`,
    expiresAt: new Date(expSec * 1000).toISOString(),
  };
}

export async function verifyAdminSessionToken(params: {
  token: string;
  account: AdminAccountRecord | null;
  secret: string;
}): Promise<{ valid: boolean; username: string | null; expiresAt: string | null }> {
  if (!params.token || !params.account || !params.secret) {
    return { valid: false, username: null, expiresAt: null };
  }
  const parts = params.token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== SESSION_PREFIX) {
    return { valid: false, username: null, expiresAt: null };
  }
  const payloadB64 = parts[1] ?? '';
  const sigBytes = base64UrlToBytes(parts[2] ?? '');
  if (!payloadB64 || !sigBytes) {
    return { valid: false, username: null, expiresAt: null };
  }
  const key = await importHmacKey(params.secret);
  const sigValid = await globalThis.crypto.subtle.verify(
    'HMAC',
    key,
    sigBytes,
    encoder.encode(`${SESSION_PREFIX}.${payloadB64}`),
  );
  if (!sigValid) {
    return { valid: false, username: null, expiresAt: null };
  }
  const payloadBytes = base64UrlToBytes(payloadB64);
  if (!payloadBytes) {
    return { valid: false, username: null, expiresAt: null };
  }
  try {
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as {
      u?: string;
      exp?: number;
      pv?: string;
    };
    const nowSec = Math.floor(Date.now() / 1000);
    if (
      typeof parsed.u !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowSec ||
      parsed.u !== params.account.username ||
      parsed.pv !== passwordFingerprint(params.account.passwordHash)
    ) {
      return { valid: false, username: null, expiresAt: null };
    }
    return {
      valid: true,
      username: parsed.u,
      expiresAt: new Date(parsed.exp * 1000).toISOString(),
    };
  } catch {
    return { valid: false, username: null, expiresAt: null };
  }
}

export function sanitizeConfigForViewer(config: PlatformIntegrationConfig): PlatformIntegrationConfig {
  return {
    ...config,
    userId: '',
    ownerclanUserId: '',
    onchannelUserId: '',
    dometopiaUserId: '',
    zentradeUserId: '',
    coupangVendorId: '',
    coupangOutboundCode: '',
    coupangReturnCenterCode: '',
    esmMasterId: '',
    kakaoSellerId: '',
    lotteOnSellerId: '',
  };
}
