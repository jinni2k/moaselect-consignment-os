import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { StoreProduct } from '../../../shared/src/index.js';

const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const MIN_IMAGE_BYTES = 500;
const FETCH_TIMEOUT_MS = 10_000;

export function getMediaMirrorDir(): string {
  const dir = process.env.MEDIA_CACHE_DIR?.trim()
    ? path.resolve(process.env.MEDIA_CACHE_DIR.trim())
    : path.resolve(process.cwd(), 'data', 'media');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

export function getPublicMediaBaseUrl(): string {
  const raw =
    process.env.PUBLIC_MEDIA_BASE_URL?.trim() ||
    process.env.PUBLIC_BASE_URL?.trim() ||
    'https://35-212-218-148.sslip.io';
  return raw.replace(/\/+$/, '');
}

export function detectImageExtension(buf: Buffer): 'jpg' | 'png' | null {
  if (buf.length < 8) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'png';
  }
  return null;
}

export function needsCoupangMediaMirror(url: string): boolean {
  const trimmed = String(url ?? '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return false;
  const publicBase = getPublicMediaBaseUrl();
  if (trimmed.startsWith(`${publicBase}/api/media/`)) return false;
  // Domeggook's official CDN is already directly accepted by Coupang crawler;
  // Ownerclan (~, token paths) and third-party wholesale servers frequently fail Coupang crawler checks.
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.endsWith('domeggook.com') || host.endsWith('domeme.com')) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function cacheExternalImageLocally(
  rawUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  const url = String(rawUrl ?? '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'image/jpeg,image/png,image/*;q=0.8,*/*;q=0.5',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < MIN_IMAGE_BYTES || buf.length > MAX_IMAGE_BYTES) return null;
    const ext = detectImageExtension(buf);
    if (!ext) return null;

    const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
    const fileName = `${hash}.${ext}`;
    const targetPath = path.join(getMediaMirrorDir(), fileName);
    if (!fs.existsSync(targetPath)) {
      fs.writeFileSync(targetPath, buf);
    }
    return `${getPublicMediaBaseUrl()}/api/media/${fileName}`;
  } catch {
    return null;
  }
}

/**
 * Mirrors external wholesale images (Ownerclan CDN & third-party supplier detail servers)
 * onto our own fixed-IP HTTPS server (/api/media/<sha256>.jpg) so Coupang's crawler
 * never hits hotlink/tilde/timeout rejections, and cleanly drops dead detail images.
 */
export async function mirrorProductImagesForCoupang(
  product: StoreProduct,
  fetchImpl: typeof fetch = fetch,
): Promise<StoreProduct> {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) {
    return product;
  }

  let nextThumb = product.thumbnailUrl;
  if (needsCoupangMediaMirror(product.thumbnailUrl)) {
    const mirrored = await cacheExternalImageLocally(product.thumbnailUrl, fetchImpl);
    if (mirrored) {
      nextThumb = mirrored;
    }
  }

  const rawDetails = Array.from(
    new Set([
      ...(Array.isArray(product.detailImageUrls) ? product.detailImageUrls : []),
      ...(Array.isArray(product.imageUrls) ? product.imageUrls.slice(1) : []),
    ]),
  );
  const nextDetails: string[] = [];
  for (const detailUrl of rawDetails.slice(0, 12)) {
    if (!needsCoupangMediaMirror(detailUrl)) {
      nextDetails.push(detailUrl);
      continue;
    }
    const mirrored = await cacheExternalImageLocally(detailUrl, fetchImpl);
    if (mirrored && !nextDetails.includes(mirrored)) {
      nextDetails.push(mirrored);
    }
    // If mirroring fails (404/timeout/invalid image on third-party wholesale host),
    // omit the dead image instead of letting Coupang reject the listing.
  }

  return {
    ...product,
    thumbnailUrl: nextThumb,
    imageUrls: [nextThumb, ...nextDetails.slice(0, 6)],
    detailImageUrls: nextDetails,
    pageBlueprint: undefined,
  };
}
