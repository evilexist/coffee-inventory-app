import { ApiError } from './error';
import type { PreparedBeanImage } from '../types';

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
export const FIRST_COMPRESS_LONG_EDGE = 1600;
export const FIRST_COMPRESS_QUALITY = 0.85;
export const FALLBACK_TRIGGER_BYTES = 1024 * 1024;
export const FALLBACK_COMPRESS_LONG_EDGE = 1024;
export const FALLBACK_COMPRESS_QUALITY = 0.7;

export interface ImageSourceMeta {
  name?: string;
  type?: string;
}

export function isHeicFile(input: { name?: string | null; type?: string | null } = {}): boolean {
  const type = (input.type || '').toLowerCase();
  if (
    type === 'image/heic' ||
    type === 'image/heif' ||
    type.includes('heic') ||
    type.includes('heif')
  ) {
    return true;
  }
  return /\.(heic|heif)$/i.test(input.name || '');
}

export function detectImageMimeType(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (
    bytes.length >= pngSignature.length &&
    pngSignature.every((byte, index) => bytes[index] === byte)
  ) {
    return 'image/png';
  }
  return null;
}

function asciiAt(bytes: Uint8Array, start: number, length: number): string {
  if (start < 0 || start + length > bytes.length) return '';
  let text = '';
  for (let i = 0; i < length; i++) text += String.fromCharCode(bytes[start + i]);
  return text;
}

export function looksLikeHeicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  if (asciiAt(bytes, 4, 4) !== 'ftyp') return false;
  const brand = asciiAt(bytes, 8, 4).toLowerCase();
  return ['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'hevm', 'hevs', 'mif1', 'msf1'].includes(
    brand
  );
}

function isJpegExifTiff(payload: Uint8Array): boolean {
  if (payload.length < 6) return false;
  return (
    payload[0] === 0x45 && // E
    payload[1] === 0x78 && // x
    payload[2] === 0x69 && // i
    payload[3] === 0x66 && // f
    payload[4] === 0x00 &&
    payload[5] === 0x00
  );
}

/**
 * 解析 JPEG APP1 EXIF 中的 Orientation（1-8），失败或无 EXIF 时返回 1。
 */
export function parseExifOrientation(input: ArrayBuffer | Uint8Array): number {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return 1;

  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    let marker = bytes[offset + 1];
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1;
      marker = bytes[offset + 1];
    }
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    if (offset + 4 > bytes.length) break;

    const segmentLength = (bytes[offset + 2] << 8) | bytes[offset + 3];
    if (segmentLength < 2) break;
    const payloadStart = offset + 4;
    const segmentEnd = offset + 2 + segmentLength;
    if (segmentEnd > bytes.length) break;

    if (marker === 0xe1) {
      const payload = bytes.subarray(payloadStart, segmentEnd);
      if (isJpegExifTiff(payload)) {
        const orientation = parseTiffOrientation(payload.subarray(6));
        if (orientation) return orientation;
      }
    }
    offset = segmentEnd;
  }
  return 1;
}

function parseTiffOrientation(tiff: Uint8Array): number {
  if (tiff.length < 8) return 1;
  const byteOrder = asciiAt(tiff, 0, 2);
  if (byteOrder !== 'II' && byteOrder !== 'MM') return 1;
  const little = byteOrder === 'II';

  const readU16 = (offset: number): number => {
    if (offset < 0 || offset + 2 > tiff.length) return 0;
    return little
      ? tiff[offset] | (tiff[offset + 1] << 8)
      : (tiff[offset] << 8) | tiff[offset + 1];
  };
  const readU32 = (offset: number): number => {
    if (offset < 0 || offset + 4 > tiff.length) return 0;
    return little
      ? ((tiff[offset] |
          (tiff[offset + 1] << 8) |
          (tiff[offset + 2] << 16) |
          (tiff[offset + 3] << 24)) >>>
          0)
      : (((tiff[offset] << 24) |
          (tiff[offset + 1] << 16) |
          (tiff[offset + 2] << 8) |
          tiff[offset + 3]) >>>
          0);
  };

  if (readU16(2) !== 42) return 1;
  const ifdOffset = readU32(4);
  if (ifdOffset < 8 || ifdOffset + 2 > tiff.length) return 1;
  const entryCount = readU16(ifdOffset);
  for (let i = 0; i < entryCount; i++) {
    const entry = ifdOffset + 2 + i * 12;
    if (entry + 12 > tiff.length) break;
    const tag = readU16(entry);
    if (tag !== 0x0112) continue;
    const type = readU16(entry + 2);
    const count = readU32(entry + 4);
    if (type !== 3 || count < 1) return 1;
    const value = readU16(entry + 8);
    return value >= 1 && value <= 8 ? value : 1;
  }
  return 1;
}

export function computeTargetSize(
  width: number,
  height: number,
  longEdge: number
): { width: number; height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return { width: 0, height: 0 };
  }
  const maxSide = Math.max(width, height);
  if (maxSide <= longEdge) {
    return { width: Math.round(width), height: Math.round(height) };
  }
  const scale = longEdge / maxSide;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale))
  };
}

export function getOrientationTransform(
  orientation: number,
  sourceWidth: number,
  sourceHeight: number
): [number, number, number, number, number, number] {
  switch (orientation) {
    case 2:
      return [-1, 0, 0, 1, sourceWidth, 0];
    case 3:
      return [-1, 0, 0, -1, sourceWidth, sourceHeight];
    case 4:
      return [1, 0, 0, -1, 0, sourceHeight];
    case 5:
      return [0, 1, 1, 0, 0, 0];
    case 6:
      return [0, 1, -1, 0, sourceHeight, 0];
    case 7:
      return [0, -1, -1, 0, sourceHeight, sourceWidth];
    case 8:
      return [0, -1, 1, 0, 0, sourceWidth];
    default:
      return [1, 0, 0, 1, 0, 0];
  }
}

interface DecodedSource {
  source: CanvasImageSource;
  width: number;
  height: number;
  /** 浏览器解码时已自动应用 EXIF 方向，则绘制时不再重复变换 */
  preOriented: boolean;
  close?: () => void;
}

function heicError(): ApiError {
  return new ApiError(
    400,
    'HEIC_UNSUPPORTED',
    '暂不支持 HEIC 格式，请在手机相机设置中选择「兼容性最佳」或转换为 JPG/PNG 后重试'
  );
}

async function decodeWithImageElement(blob: Blob): Promise<DecodedSource> {
  if (typeof Image === 'undefined' || typeof URL === 'undefined') {
    throw new ApiError(400, 'PLATFORM_NOT_SUPPORTED', '当前平台暂不支持豆袋图片处理');
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        preOriented: true
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new ApiError(400, 'INVALID_IMAGE_PAYLOAD', '图片解码失败，请更换图片'));
    };
    img.src = url;
  });
}

async function decodeImageSource(blob: Blob, orientation: number): Promise<DecodedSource> {
  const createBitmap = (globalThis as any).createImageBitmap;
  if (typeof createBitmap === 'function') {
    if (orientation > 1) {
      try {
        const bitmap = await createBitmap(blob, { imageOrientation: 'none' });
        return {
          source: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          preOriented: false,
          close: () => bitmap.close?.()
        };
      } catch {
        // 选项不受支持时退回默认解码
      }
    }
    try {
      const bitmap = await createBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        preOriented: true,
        close: () => bitmap.close?.()
      };
    } catch {
      // 继续尝试 HTMLImageElement
    }
  }
  return decodeWithImageElement(blob);
}

function renderOrientedCanvas(
  decoded: DecodedSource,
  rawOrientation: number,
  longEdge: number
): HTMLCanvasElement {
  const orientation = decoded.preOriented ? 1 : rawOrientation;
  const sw = decoded.width;
  const sh = decoded.height;
  if (!sw || !sh) {
    throw new ApiError(400, 'INVALID_IMAGE_PAYLOAD', '图片尺寸无效');
  }
  const swap = orientation >= 5;
  const displayWidth = swap ? sh : sw;
  const displayHeight = swap ? sw : sh;
  const target = computeTargetSize(displayWidth, displayHeight, longEdge);
  if (!target.width || !target.height) {
    throw new ApiError(400, 'INVALID_IMAGE_PAYLOAD', '图片尺寸无效');
  }

  const canvas = document.createElement('canvas');
  canvas.width = target.width;
  canvas.height = target.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new ApiError(500, 'IMAGE_PROCESS_FAILED', '图片压缩失败，请重试');
  }
  // PNG 透明区域转 JPEG 时铺白底
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, target.width, target.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const scale = Math.min(target.width / displayWidth, target.height / displayHeight) || 1;
  ctx.save();
  ctx.scale(scale, scale);
  const [a, b, c, d, e, f] = getOrientationTransform(orientation, sw, sh);
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(decoded.source, 0, 0, sw, sh);
  ctx.restore();
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    if (typeof canvas.toBlob !== 'function') {
      reject(new ApiError(500, 'IMAGE_PROCESS_FAILED', '图片压缩失败，请重试'));
      return;
    }
    canvas.toBlob(
      blob => {
        if (blob) resolve(blob);
        else reject(new ApiError(500, 'IMAGE_PROCESS_FAILED', '图片压缩失败，请重试'));
      },
      'image/jpeg',
      quality
    );
  });
}

async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== 'undefined') {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const comma = result.indexOf(',');
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => reject(new ApiError(500, 'IMAGE_PROCESS_FAILED', '图片读取失败，请重试'));
      reader.readAsDataURL(blob);
    });
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

async function prepareBeanImageH5(
  source: Blob,
  meta: ImageSourceMeta
): Promise<PreparedBeanImage> {
  const name = meta.name || (source as any).name || '';
  const type = meta.type || (source as any).type || '';
  if (isHeicFile({ name, type })) {
    throw heicError();
  }

  const bytes = new Uint8Array(await source.arrayBuffer());
  if (looksLikeHeicBytes(bytes)) {
    throw heicError();
  }
  const detected = detectImageMimeType(bytes);
  if (!detected) {
    throw new ApiError(400, 'UNSUPPORTED_IMAGE_TYPE', '仅支持 JPG/PNG 图片');
  }
  if (typeof document === 'undefined') {
    throw new ApiError(400, 'PLATFORM_NOT_SUPPORTED', '当前平台暂不支持豆袋图片处理');
  }

  const orientation = detected === 'image/jpeg' ? parseExifOrientation(bytes) : 1;
  const decoded = await decodeImageSource(source, orientation);
  try {
    let canvas = renderOrientedCanvas(decoded, orientation, FIRST_COMPRESS_LONG_EDGE);
    let blob = await canvasToBlob(canvas, FIRST_COMPRESS_QUALITY);
    if (blob.size > FALLBACK_TRIGGER_BYTES) {
      canvas = renderOrientedCanvas(decoded, orientation, FALLBACK_COMPRESS_LONG_EDGE);
      blob = await canvasToBlob(canvas, FALLBACK_COMPRESS_QUALITY);
    }
    if (blob.size > MAX_IMAGE_BYTES) {
      throw new ApiError(400, 'IMAGE_TOO_LARGE', '图片仍然过大，请更换一张图片后再试');
    }
    const base64 = await blobToBase64(blob);
    return {
      base64,
      mimeType: 'image/jpeg',
      sizeBytes: blob.size,
      width: canvas.width,
      height: canvas.height,
      previewUrl: `data:image/jpeg;base64,${base64}`
    };
  } finally {
    decoded.close?.();
  }
}

/**
 * 压缩待识别的豆袋图片（H5 canvas；非 H5 由条件编译保留占位错误）。
 * 长边 1600 / 质量 0.85，输出超过 1MB 时降到长边 1024 / 质量 0.7，仍超过 2MB 则提示换图。
 */
export async function prepareBeanImage(
  source: Blob,
  meta: ImageSourceMeta = {}
): Promise<PreparedBeanImage> {
  // #ifdef H5
  return prepareBeanImageH5(source, meta);
  // #endif
  // #ifndef H5
  throw new ApiError(400, 'PLATFORM_NOT_SUPPORTED', '当前平台暂不支持豆袋图片处理');
  // #endif
}
