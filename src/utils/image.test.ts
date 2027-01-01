import { Blob as NodeBlob } from 'node:buffer';
import {
  FIRST_COMPRESS_LONG_EDGE,
  FIRST_COMPRESS_QUALITY,
  FALLBACK_COMPRESS_LONG_EDGE,
  FALLBACK_COMPRESS_QUALITY,
  FALLBACK_TRIGGER_BYTES,
  MAX_IMAGE_BYTES,
  computeTargetSize,
  detectImageMimeType,
  getOrientationTransform,
  isHeicFile,
  looksLikeHeicBytes,
  parseExifOrientation,
  prepareBeanImage
} from './image';

const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
const HEIC_BYTES = new Uint8Array([
  0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00
]);

function buildExifJpeg(orientation: number, littleEndian = true): Uint8Array {
  const tiff = new Uint8Array(26);
  const view = new DataView(tiff.buffer);
  if (littleEndian) {
    tiff[0] = 0x49;
    tiff[1] = 0x49;
    view.setUint16(2, 42, true);
    view.setUint32(4, 8, true);
    view.setUint16(8, 1, true);
    view.setUint16(10, 0x0112, true);
    view.setUint16(12, 3, true);
    view.setUint32(14, 1, true);
    view.setUint16(18, orientation, true);
    view.setUint32(22, 0, true);
  } else {
    tiff[0] = 0x4d;
    tiff[1] = 0x4d;
    view.setUint16(2, 42, false);
    view.setUint32(4, 8, false);
    view.setUint16(8, 1, false);
    view.setUint16(10, 0x0112, false);
    view.setUint16(12, 3, false);
    view.setUint32(14, 1, false);
    view.setUint16(18, orientation, false);
    view.setUint32(22, 0, false);
  }
  const exifHeader = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]; // Exif\0\0
  const payloadLength = exifHeader.length + tiff.length;
  const segmentLength = payloadLength + 2;
  const bytes = new Uint8Array(2 + 2 + segmentLength + 2);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe1;
  bytes[4] = (segmentLength >> 8) & 0xff;
  bytes[5] = segmentLength & 0xff;
  bytes.set(exifHeader, 6);
  bytes.set(tiff, 12);
  bytes[bytes.length - 2] = 0xff;
  bytes[bytes.length - 1] = 0xd9;
  return bytes;
}

describe('utils/image pure helpers', () => {
  it('uses the planned compression thresholds', () => {
    expect(FIRST_COMPRESS_LONG_EDGE).toBe(1600);
    expect(FIRST_COMPRESS_QUALITY).toBe(0.85);
    expect(FALLBACK_TRIGGER_BYTES).toBe(1024 * 1024);
    expect(FALLBACK_COMPRESS_LONG_EDGE).toBe(1024);
    expect(FALLBACK_COMPRESS_QUALITY).toBe(0.7);
    expect(MAX_IMAGE_BYTES).toBe(2 * 1024 * 1024);
  });

  it('detects HEIC by extension/mime and magic bytes', () => {
    expect(isHeicFile({ name: 'photo.HEIC' })).toBe(true);
    expect(isHeicFile({ type: 'image/heic' })).toBe(true);
    expect(isHeicFile({ type: 'image/heif' })).toBe(true);
    expect(isHeicFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
    expect(looksLikeHeicBytes(HEIC_BYTES)).toBe(true);
    expect(looksLikeHeicBytes(JPEG_BYTES)).toBe(false);
    expect(looksLikeHeicBytes(PNG_BYTES)).toBe(false);
  });

  it('detects JPEG/PNG magic bytes', () => {
    expect(detectImageMimeType(JPEG_BYTES)).toBe('image/jpeg');
    expect(detectImageMimeType(PNG_BYTES)).toBe('image/png');
    expect(detectImageMimeType(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('parses EXIF orientation in little and big endian TIFF headers', () => {
    expect(parseExifOrientation(buildExifJpeg(6, true))).toBe(6);
    expect(parseExifOrientation(buildExifJpeg(8, false))).toBe(8);
    expect(parseExifOrientation(buildExifJpeg(1, true))).toBe(1);
    // 无 EXIF / 非 JPEG / 截断数据安全返回 1
    expect(parseExifOrientation(JPEG_BYTES)).toBe(1);
    expect(parseExifOrientation(PNG_BYTES)).toBe(1);
    expect(parseExifOrientation(new Uint8Array(0))).toBe(1);
    expect(parseExifOrientation(buildExifJpeg(6).slice(0, 15))).toBe(1);
    // 非法 orientation 值归 1
    expect(parseExifOrientation(buildExifJpeg(99, true))).toBe(1);
  });

  it('computes target sizes preserving aspect ratio and never upscales', () => {
    expect(computeTargetSize(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(computeTargetSize(3000, 4000, 1600)).toEqual({ width: 1200, height: 1600 });
    expect(computeTargetSize(800, 600, 1600)).toEqual({ width: 800, height: 600 });
    expect(computeTargetSize(4000, 3000, 1024)).toEqual({ width: 1024, height: 768 });
    expect(computeTargetSize(0, 100, 1600)).toEqual({ width: 0, height: 0 });
  });

  it('returns EXIF orientation transforms matching display dimensions', () => {
    expect(getOrientationTransform(1, 100, 200)).toEqual([1, 0, 0, 1, 0, 0]);
    expect(getOrientationTransform(2, 100, 200)).toEqual([-1, 0, 0, 1, 100, 0]);
    expect(getOrientationTransform(3, 100, 200)).toEqual([-1, 0, 0, -1, 100, 200]);
    expect(getOrientationTransform(4, 100, 200)).toEqual([1, 0, 0, -1, 0, 200]);
    expect(getOrientationTransform(5, 100, 200)).toEqual([0, 1, 1, 0, 0, 0]);
    expect(getOrientationTransform(6, 100, 200)).toEqual([0, 1, -1, 0, 200, 0]);
    expect(getOrientationTransform(7, 100, 200)).toEqual([0, -1, -1, 0, 200, 100]);
    expect(getOrientationTransform(8, 100, 200)).toEqual([0, -1, 1, 0, 0, 100]);
  });
});

describe('prepareBeanImage validation', () => {
  const makeBlob = (bytes: Uint8Array, type = '') =>
    new NodeBlob([bytes], { type }) as unknown as Blob;

  it('rejects HEIC with a clear message before canvas work', async () => {
    const byName = makeBlob(JPEG_BYTES, 'image/jpeg');
    await expect(prepareBeanImage(byName, { name: 'bean.heic' })).rejects.toMatchObject({
      code: 'HEIC_UNSUPPORTED',
      status: 400
    });
    const byBytes = makeBlob(HEIC_BYTES, 'image/heic');
    await expect(prepareBeanImage(byBytes)).rejects.toMatchObject({
      code: 'HEIC_UNSUPPORTED'
    });
    const byMagic = makeBlob(HEIC_BYTES, 'application/octet-stream');
    await expect(prepareBeanImage(byMagic)).rejects.toMatchObject({
      code: 'HEIC_UNSUPPORTED'
    });
  });

  it('rejects unsupported image bytes', async () => {
    const blob = makeBlob(new Uint8Array([1, 2, 3, 4]), 'image/webp');
    await expect(prepareBeanImage(blob, { name: 'x.webp' })).rejects.toMatchObject({
      code: 'UNSUPPORTED_IMAGE_TYPE',
      status: 400
    });
  });
});
