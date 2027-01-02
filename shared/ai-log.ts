import { randomUUID } from 'crypto';
import type { BeanRecognitionData } from './bean-recognition';

export type AiRecognitionLogKind = 'recognize' | 'image';

export interface AiRecognitionLogInput {
  userId: string;
  kind: AiRecognitionLogKind;
  model?: string | null;
  fallbackUsed?: boolean;
  success: boolean;
  errorCode?: string | null;
  latencyMs: number;
  imageSizeBytes: number;
  imageUrl?: string | null;
  result?: BeanRecognitionData | null;
}

function cleanLogText(value: unknown, maxLength: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function nonNegativeInt(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n);
}

/**
 * 写入一条 AI 识图/图片上传调用日志。
 * - 只存已归一化的识别结果；不存图片本体、base64、密钥或请求头。
 * - 日志写入失败只打脱敏错误码，不抛出，避免影响接口返回。
 * - 调用方需在返回响应前 await，避免 serverless 任务被提前终止。
 */
export async function writeAiRecognitionLog(sql: any, input: AiRecognitionLogInput): Promise<void> {
  const id = randomUUID();
  const model = cleanLogText(input.model, 100);
  const errorCode = input.success ? null : cleanLogText(input.errorCode, 64);
  const imageUrl = cleanLogText(input.imageUrl, 2048);
  const resultJson =
    input.kind === 'recognize' && input.success && input.result
      ? JSON.stringify(input.result)
      : null;

  try {
    await sql`
      INSERT INTO ai_recognition_logs (
        id,
        user_id,
        kind,
        model,
        fallback_used,
        success,
        error_code,
        latency_ms,
        image_size_bytes,
        image_url,
        result_json,
        created_at
      ) VALUES (
        ${id},
        ${input.userId},
        ${input.kind},
        ${model},
        ${Boolean(input.fallbackUsed)},
        ${Boolean(input.success)},
        ${errorCode},
        ${nonNegativeInt(input.latencyMs)},
        ${nonNegativeInt(input.imageSizeBytes)},
        ${imageUrl},
        ${resultJson}::jsonb,
        NOW()
      )
    `;
  } catch (error: any) {
    // 只记录数据库错误码，避免把 SQL 参数（可能含识别结果）打进日志
    const safeCode = error?.code ? String(error.code).slice(0, 32) : 'LOG_WRITE_FAILED';
    console.error('AI 调用日志写入失败:', safeCode);
  }
}
