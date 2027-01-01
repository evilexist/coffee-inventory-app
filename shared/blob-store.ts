import { randomUUID } from 'crypto';
import { ApiError } from '../src/utils/error';
import type { ImageMimeType } from './bean-recognition';

const IMAGE_PATH_PATTERN =
  /^\/beans\/\d{4}-\d{2}-\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png)$/;

const EXTENSION_BY_MIME: Record<ImageMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png'
};

function shanghaiDate(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
      .formatToParts(date)
      .filter(part => part.type !== 'literal')
      .map(part => [part.type, part.value])
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function normalizeHost(value: string | undefined | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed.includes('://') ? trimmed : `https://${trimmed}`);
    return url.hostname.toLowerCase();
  } catch {
    return trimmed.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null;
  }
}

function getStoreIdFromReadWriteToken(token: string | undefined): string | null {
  if (!token) return null;
  const parts = token.trim().split('_');
  return parts.length >= 4 && parts[3] ? parts[3] : null;
}

// 与 @vercel/blob 的 normalizeStoreId 保持一致：BLOB_STORE_ID 可能带 store_ 前缀，
// 但实际 Blob 访问域名不带该前缀（https://<storeId>.public.blob.vercel-storage.com）。
function normalizeStoreId(storeId: string): string {
  const trimmed = storeId.trim().toLowerCase();
  return trimmed.startsWith('store_') ? trimmed.slice('store_'.length) : trimmed;
}

export function getAllowedBlobHost(env: NodeJS.ProcessEnv = process.env): string | null {
  const fromHost = normalizeHost(env.BLOB_STORE_HOST);
  if (fromHost) return fromHost;

  const storeId = env.BLOB_STORE_ID?.trim() || getStoreIdFromReadWriteToken(env.BLOB_READ_WRITE_TOKEN);
  if (!storeId) return null;
  const normalizedStoreId = normalizeStoreId(storeId);
  if (!normalizedStoreId) return null;
  if (normalizedStoreId.includes('.')) {
    return normalizeHost(normalizedStoreId);
  }
  return `${normalizedStoreId}.public.blob.vercel-storage.com`;
}

export function isBlobConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.BLOB_READ_WRITE_TOKEN?.trim()) return true;
  return Boolean(env.BLOB_STORE_ID?.trim() && env.VERCEL_OIDC_TOKEN?.trim());
}

export function validateImageUrl(url: unknown, env: NodeJS.ProcessEnv = process.env): boolean {
  if (typeof url !== 'string') return false;
  if (url.length > 2048) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.search || parsed.hash) return false;

  const allowedHost = getAllowedBlobHost(env);
  if (!allowedHost) return false;
  if (parsed.hostname.toLowerCase() !== allowedHost) return false;

  return IMAGE_PATH_PATTERN.test(parsed.pathname);
}

export function buildBeanImagePathname(
  mimeType: ImageMimeType,
  options: { date?: Date; uuid?: string } = {}
): string {
  const ext = EXTENSION_BY_MIME[mimeType];
  if (!ext) {
    throw new ApiError(400, 'UNSUPPORTED_IMAGE_TYPE', '仅支持 JPEG 或 PNG 图片');
  }
  const id = options.uuid || randomUUID();
  const date = options.date || new Date();
  return `beans/${shanghaiDate(date)}/${id}.${ext}`;
}

export interface BeanImageUploadResult {
  url: string;
  mimeType: ImageMimeType;
  sizeBytes: number;
}

export async function uploadBeanImage(
  buffer: Buffer,
  mimeType: ImageMimeType,
  options: { env?: NodeJS.ProcessEnv; date?: Date; uuid?: string } = {}
): Promise<BeanImageUploadResult> {
  const env = options.env ?? process.env;
  if (!isBlobConfigured(env)) {
    throw new ApiError(500, 'BLOB_NOT_CONFIGURED', '图片存储未配置');
  }

  const pathname = buildBeanImagePathname(mimeType, options);
  // 延迟加载，避免仅做 URL 校验的调用方（与单元测试）加载 Blob SDK
  const { put } = await import('@vercel/blob');
  const result = await put(pathname, buffer, {
    access: 'public',
    contentType: mimeType,
    addRandomSuffix: false
  });

  return {
    url: result.url,
    mimeType,
    sizeBytes: buffer.length
  };
}
