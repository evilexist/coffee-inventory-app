import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticate } from '../auth/middleware';
import sql from '../db';
import { ApiError } from '../../src/utils/error';
import { ensureAiSchemaReady } from '../db/init';
import { decodeImagePayload } from '../../shared/bean-recognition';
import { consumeAiQuota } from '../../shared/ai-quota';
import { isBlobConfigured, uploadBeanImage } from '../../shared/blob-store';

export const config = {
  maxDuration: 30
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed', error_code: 'METHOD_NOT_ALLOWED' });
  }

  const userId = await authenticate(req, res);
  if (!userId) return;

  try {
    await ensureAiSchemaReady();

    const image = decodeImagePayload(req.body);

    if (!isBlobConfigured()) {
      throw new ApiError(500, 'BLOB_NOT_CONFIGURED', '图片存储未配置');
    }

    // 图片上传沿用识图限额：与 /api/beans/recognize 共用同一每日计数与上限
    await consumeAiQuota(sql, userId);

    const uploaded = await uploadBeanImage(image.buffer, image.mimeType);

    return res.status(200).json({
      success: true,
      imageUrl: uploaded.url,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes
    });
  } catch (error: any) {
    if (error instanceof ApiError) {
      return res.status(error.status).json({
        error: error.message,
        error_code: error.code,
        ...(error.details ? { details: error.details } : {})
      });
    }

    console.error('图片上传接口错误:', String(error?.message || error).slice(0, 200));
    return res.status(500).json({ error: '图片上传失败', error_code: 'INTERNAL_ERROR' });
  }
}
