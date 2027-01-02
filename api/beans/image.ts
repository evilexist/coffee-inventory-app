import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticate } from '../auth/middleware';
import sql from '../db';
import { ApiError } from '../../src/utils/error';
import { ensureAiSchemaReady } from '../db/init';
import { decodeImagePayload, type DecodedImagePayload } from '../../shared/bean-recognition';
import { consumeAiQuota } from '../../shared/ai-quota';
import { writeAiRecognitionLog } from '../../shared/ai-log';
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

  const startedAt = Date.now();
  let decoded: DecodedImagePayload | null = null;
  let logRecorded = false;

  const recordLog = async (input: {
    success: boolean;
    errorCode?: string | null;
    imageUrl?: string | null;
  }) => {
    if (!decoded || logRecorded) return;
    logRecorded = true;
    await writeAiRecognitionLog(sql, {
      userId,
      kind: 'image',
      model: null,
      fallbackUsed: false,
      success: input.success,
      errorCode: input.success ? null : input.errorCode ?? null,
      latencyMs: Date.now() - startedAt,
      imageSizeBytes: decoded.sizeBytes,
      imageUrl: input.success ? input.imageUrl ?? null : null,
      result: null
    });
  };

  try {
    await ensureAiSchemaReady();

    decoded = decodeImagePayload(req.body);

    if (!isBlobConfigured()) {
      throw new ApiError(500, 'BLOB_NOT_CONFIGURED', '图片存储未配置');
    }

    // 图片上传沿用识图限额：与 /api/beans/recognize 共用同一每日计数与上限
    await consumeAiQuota(sql, userId);

    const uploaded = await uploadBeanImage(decoded.buffer, decoded.mimeType);

    await recordLog({
      success: true,
      imageUrl: uploaded.url
    });

    return res.status(200).json({
      success: true,
      imageUrl: uploaded.url,
      mimeType: uploaded.mimeType,
      sizeBytes: uploaded.sizeBytes
    });
  } catch (error: any) {
    if (decoded) {
      await recordLog({
        success: false,
        errorCode: error instanceof ApiError ? error.code : 'INTERNAL_ERROR'
      });
    }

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
