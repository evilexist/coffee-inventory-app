jest.mock('@vercel/blob', () => ({
  put: jest.fn()
}));

import { put } from '@vercel/blob';
import {
  buildBeanImagePathname,
  getAllowedBlobHost,
  isBlobConfigured,
  uploadBeanImage,
  validateImageUrl
} from '../../shared/blob-store';

const putMock = put as unknown as jest.Mock;

const ENV = {
  BLOB_STORE_ID: 'store123',
  VERCEL_OIDC_TOKEN: 'oidc-token'
} as NodeJS.ProcessEnv;

const VALID_URL =
  'https://store123.public.blob.vercel-storage.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg';

describe('shared/blob-store', () => {
  beforeEach(() => {
    putMock.mockReset();
  });

  it('builds paths as beans/YYYY-MM-DD/<uuid>.<ext> with Asia/Shanghai date', () => {
    const pathname = buildBeanImagePathname('image/jpeg', {
      date: new Date('2026-12-31T16:30:00.000Z'),
      uuid: '123e4567-e89b-12d3-a456-426614174000'
    });
    expect(pathname).toBe('beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg');

    const png = buildBeanImagePathname('image/png', {
      date: new Date('2027-01-01T01:00:00.000Z')
    });
    expect(png).toMatch(/^beans\/2027-01-01\/[0-9a-f-]{36}\.png$/);
  });

  it('derives allowed host from BLOB_STORE_HOST, BLOB_STORE_ID or token', () => {
    expect(getAllowedBlobHost({ BLOB_STORE_HOST: 'https://cdn.example.com/' } as any)).toBe(
      'cdn.example.com'
    );
    expect(getAllowedBlobHost({ BLOB_STORE_ID: 'store123' } as any)).toBe(
      'store123.public.blob.vercel-storage.com'
    );
    expect(getAllowedBlobHost({ BLOB_STORE_ID: 'store_AbCdEf' } as any)).toBe(
      'abcdef.public.blob.vercel-storage.com'
    );
    expect(
      validateImageUrl(
        'https://abcdef.public.blob.vercel-storage.com/beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg',
        { BLOB_STORE_ID: 'store_AbCdEf', VERCEL_OIDC_TOKEN: 'oidc' } as any
      )
    ).toBe(true);
    expect(
      getAllowedBlobHost({ BLOB_READ_WRITE_TOKEN: 'vercel_blob_rw_storeABC_secret' } as any)
    ).toBe('storeabc.public.blob.vercel-storage.com');
    expect(getAllowedBlobHost({} as any)).toBeNull();
  });

  it('recognizes configured blob auth via OIDC or read-write token', () => {
    expect(isBlobConfigured(ENV)).toBe(true);
    expect(isBlobConfigured({ BLOB_STORE_ID: 's' } as any)).toBe(false);
    expect(isBlobConfigured({ BLOB_READ_WRITE_TOKEN: 't' } as any)).toBe(true);
  });

  it('validates image URLs against own store host and beans path only', () => {
    expect(validateImageUrl(VALID_URL, ENV)).toBe(true);
    expect(validateImageUrl(VALID_URL.replace('https:', 'http:'), ENV)).toBe(false);
    expect(validateImageUrl(VALID_URL.replace('store123', 'other'), ENV)).toBe(false);
    expect(validateImageUrl(`${VALID_URL}?x=1`, ENV)).toBe(false);
    expect(validateImageUrl(`${VALID_URL}#x`, ENV)).toBe(false);
    expect(
      validateImageUrl(
        'https://store123.public.blob.vercel-storage.com/beans/2027-01-01/evil.txt',
        ENV
      )
    ).toBe(false);
    expect(
      validateImageUrl(
        'https://store123.public.blob.vercel-storage.com/beans/2027-01-01/%2e%2e%2f123e4567-e89b-12d3-a456-426614174000.jpg',
        ENV
      )
    ).toBe(false);
    expect(validateImageUrl('not a url', ENV)).toBe(false);
    expect(validateImageUrl(VALID_URL, {} as any)).toBe(false);
  });

  it('uploads with public access, exact content type and no random suffix', async () => {
    putMock.mockResolvedValue({ url: VALID_URL });
    const result = await uploadBeanImage(Buffer.from('abc'), 'image/jpeg', {
      env: ENV,
      date: new Date('2027-01-01T00:00:00.000Z'),
      uuid: '123e4567-e89b-12d3-a456-426614174000'
    });
    expect(putMock).toHaveBeenCalledTimes(1);
    const [pathname, body, options] = putMock.mock.calls[0];
    expect(pathname).toBe('beans/2027-01-01/123e4567-e89b-12d3-a456-426614174000.jpg');
    expect(Buffer.isBuffer(body)).toBe(true);
    expect(options).toMatchObject({
      access: 'public',
      contentType: 'image/jpeg',
      addRandomSuffix: false
    });
    expect(result).toEqual({
      url: VALID_URL,
      mimeType: 'image/jpeg',
      sizeBytes: 3
    });
  });

  it('throws BLOB_NOT_CONFIGURED when blob credentials are absent', async () => {
    await expect(
      uploadBeanImage(Buffer.from('abc'), 'image/jpeg', { env: {} as any })
    ).rejects.toMatchObject({ status: 500, code: 'BLOB_NOT_CONFIGURED' });
    expect(putMock).not.toHaveBeenCalled();
  });
});
