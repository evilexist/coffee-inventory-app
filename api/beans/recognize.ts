import type { VercelRequest, VercelResponse } from '@vercel/node';
import { authenticate } from '../auth/middleware';
import sql from '../db';
import { ApiError } from '../../src/utils/error';
import { ensureAiSchemaReady } from '../db/init';
import {
  decodeImagePayload,
  formatRecognitionErrorLog,
  getRecognitionErrorMeta,
  isAiConfigured,
  recognizeBeanImage,
  type DecodedImagePayload
} from '../../shared/bean-recognition';
import { consumeAiQuota, getAiQuotaStatus } from '../../shared/ai-quota';
import { writeAiRecognitionLog } from '../../shared/ai-log';

export const config = {
  maxDuration: 30
};

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ error: 'Method not allowed', error_code: 'METHOD_NOT_ALLOWED' });
  }

  const userId = await authenticate(req, res);
  if (!userId) return;

  const startedAt = Date.now();
  let decoded: DecodedImagePayload | null = null;
  let logRecorded = false;

  const recordLog = async (input: {
    success: boolean;
    model?: string | null;
    fallbackUsed?: boolean;
    errorCode?: string | null;
    result?: any;
  }) => {
    if (!decoded || logRecorded) return;
    logRecorded = true;
    await writeAiRecognitionLog(sql, {
      userId,
      kind: 'recognize',
      model: input.model ?? null,
      fallbackUsed: Boolean(input.fallbackUsed),
      success: input.success,
      errorCode: input.success ? null : input.errorCode ?? null,
      latencyMs: Date.now() - startedAt,
      imageSizeBytes: decoded.sizeBytes,
      imageUrl: null,
      result: input.success ? input.result : null
    });
  };

  try {
    await ensureAiSchemaReady();

    // GET：查询今日识图与图片上传共享额度（不消费额度，供 H5 拍豆袋区块展示）
    if (req.method === 'GET') {
      const quota = await getAiQuotaStatus(sql, userId);
      return res.status(200).json({ success: true, quota });
    }

    decoded = decodeImagePayload(req.body);

    if (!isAiConfigured()) {
      throw new ApiError(500, 'AI_NOT_CONFIGURED', '识图模型未配置');
    }

    await consumeAiQuota(sql, userId);

    const result = await recognizeBeanImage(decoded);

    await recordLog({
      success: true,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
      result: result.data
    });

    return res.status(200).json({
      success: true,
      model: result.model,
      fallbackUsed: result.fallbackUsed,
      latencyMs: result.latencyMs,
      data: result.data
    });
  } catch (error: any) {
    if (decoded) {
      const meta = getRecognitionErrorMeta(error);
      await recordLog({
        success: false,
        model: meta.model,
        fallbackUsed: meta.fallbackUsed,
        errorCode: error instanceof ApiError ? error.code : 'INTERNAL_ERROR'
      });
    }

    if (error instanceof ApiError) {
      if (error.code === 'MODEL_RATE_LIMITED') {
        const retryAfter = Number(error.details?.retryAfterSeconds) || 60;
        res.setHeader('Retry-After', String(retryAfter));
      }
      if (error.status >= 500 || error.code === 'MODEL_RATE_LIMITED') {
        // 仅记录错误码与状态，不记录请求体、base64 或密钥
        console.error('识图接口失败:', error.code, error.status);
      }
      return res.status(error.status).json({
        error: error.message,
        error_code: error.code,
        ...(error.details ? { details: error.details } : {})
      });
    }

    console.error('识图接口错误:', formatRecognitionErrorLog(error));
    return res.status(500).json({ error: '识图失败', error_code: 'INTERNAL_ERROR' });
  }
}
