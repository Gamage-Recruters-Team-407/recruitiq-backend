// DEV-16 | evaluations | Typed Express -> FastAPI AI Service Client (Service JWT + 15s Timeout)
import crypto from 'node:crypto';
import axios, { type AxiosInstance } from 'axios';
import { ZodError } from 'zod';
import { mintServiceJwt } from './evaluations.auth';
import type {
  CandidateEvaluation,
  InternalRankJobResponse,
} from './evaluations.types';
import {
  CandidateEvaluationSchema,
  InternalRankJobResponseSchema,
} from './evaluations.validation';

const DEFAULT_AI_SERVICE_BASE_URL = 'http://127.0.0.1:8000';
const DEFAULT_AI_SERVICE_TIMEOUT_MS = 15_000;

export class AiServiceClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly referenceId?: string;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    referenceId?: string,
  ) {
    super(message);
    this.name = 'AiServiceClientError';
    this.statusCode = statusCode;
    this.code = code;
    if (referenceId !== undefined) {
      this.referenceId = referenceId;
    }
  }
}

export interface EvaluationsAiClientOptions {
  baseUrl?: string;
  timeoutMs?: number;
  axiosInstance?: AxiosInstance;
}

export interface RankJobAiParams {
  job_id: string;
  tenant_id: string;
  scoring_policy_version?: string;
  top_k?: number;
  requirement_version?: number;
  match_results?: readonly Record<string, unknown>[];
  skill_gap_reports?: readonly Record<string, unknown>[];
  tenant_policy?: Record<string, unknown>;
}

export interface AiClientCallOptions {
  correlationId?: string;
}

interface UpstreamErrorEnvelope {
  error?: {
    code?: unknown;
    message?: unknown;
    referenceId?: unknown;
  };
}

function extractUpstreamError(
  data: unknown,
): { code: string; message: string; referenceId?: string } | null {
  if (!data || typeof data !== 'object') return null;
  const envelope = data as UpstreamErrorEnvelope;
  if (!envelope.error || typeof envelope.error !== 'object') return null;

  const code =
    typeof envelope.error.code === 'string' && envelope.error.code.trim().length > 0
      ? envelope.error.code.trim()
      : 'AI_SERVICE_ERROR';
  const message =
    typeof envelope.error.message === 'string' && envelope.error.message.trim().length > 0
      ? envelope.error.message.trim()
      : 'AI service returned an error response';
  const referenceId =
    typeof envelope.error.referenceId === 'string' && envelope.error.referenceId.trim().length > 0
      ? envelope.error.referenceId.trim()
      : undefined;

  return { code, message, ...(referenceId !== undefined ? { referenceId } : {}) };
}

function mapClientError(err: unknown, fallbackMessage: string): AiServiceClientError {
  if (err instanceof AiServiceClientError) {
    return err;
  }

  if (err instanceof ZodError) {
    return new AiServiceClientError(
      502,
      'AI_SERVICE_INVALID_RESPONSE',
      `${fallbackMessage}: schema validation failed (${err.issues.length} issue(s))`,
    );
  }

  if (axios.isAxiosError(err)) {
    if (err.code === 'ECONNABORTED' || err.code === 'ETIMEDOUT') {
      return new AiServiceClientError(
        504,
        'AI_SERVICE_TIMEOUT',
        `${fallbackMessage}: upstream AI service timed out`,
      );
    }

    if (err.response) {
      const upstream = extractUpstreamError(err.response.data);
      const status = err.response.status || 502;
      if (upstream) {
        return new AiServiceClientError(
          status,
          upstream.code,
          upstream.message,
          upstream.referenceId,
        );
      }
      return new AiServiceClientError(
        status,
        'AI_SERVICE_HTTP_ERROR',
        `${fallbackMessage}: AI service responded with HTTP ${status}`,
      );
    }

    return new AiServiceClientError(
      503,
      'AI_SERVICE_UNAVAILABLE',
      `${fallbackMessage}: unable to reach AI service`,
    );
  }

  return new AiServiceClientError(
    502,
    'AI_SERVICE_UNEXPECTED_ERROR',
    fallbackMessage,
  );
}

export class EvaluationsAiClient {
  private readonly http: AxiosInstance;
  private readonly timeoutMs: number;

  constructor(options: EvaluationsAiClientOptions = {}) {
    const resolvedBaseUrl = (
      options.baseUrl ??
      process.env.AI_SERVICE_URL ??
      DEFAULT_AI_SERVICE_BASE_URL
    )
      .trim()
      .replace(/\/+$/, '');

    this.timeoutMs = options.timeoutMs ?? DEFAULT_AI_SERVICE_TIMEOUT_MS;
    this.http =
      options.axiosInstance ??
      axios.create({
        baseURL: resolvedBaseUrl,
        timeout: this.timeoutMs,
        headers: {
          'Content-Type': 'application/json',
        },
      });
  }

  private buildHeaders(correlationId?: string): Record<string, string> {
    const token = mintServiceJwt({
      sub: 'recruitiq-express-api',
      iss: 'recruitiq-backend',
      aud: 'recruitiq-ai-service',
    });
    return {
      Authorization: `Bearer ${token}`,
      'X-Correlation-Id': correlationId?.trim() || crypto.randomUUID(),
    };
  }

  /**
   * Calls FastAPI `POST /internal/v1/jobs/{job_id}/rank` and validates the response
   * strictly against `InternalRankJobResponseSchema`.
   */
  public async rankJob(
    params: RankJobAiParams,
    options: AiClientCallOptions = {},
  ): Promise<InternalRankJobResponse> {
    const correlationId = options.correlationId?.trim() || crypto.randomUUID();
    const requestBody: Record<string, unknown> = {
      tenant_id: params.tenant_id,
      requirement_version: params.requirement_version ?? 1,
      scoring_policy_version: params.scoring_policy_version ?? '1.0.0',
      ...(params.top_k !== undefined ? { top_k_rerank: params.top_k } : {}),
      ...(params.match_results !== undefined ? { match_results: params.match_results } : {}),
      ...(params.skill_gap_reports !== undefined
        ? { skill_gap_reports: params.skill_gap_reports }
        : {}),
      ...(params.tenant_policy !== undefined ? { tenant_policy: params.tenant_policy } : {}),
      correlation_id: correlationId,
    };

    try {
      const response = await this.http.post<unknown>(
        `/internal/v1/jobs/${encodeURIComponent(params.job_id)}/rank`,
        requestBody,
        {
          timeout: this.timeoutMs,
          headers: this.buildHeaders(correlationId),
        },
      );
      return InternalRankJobResponseSchema.parse(response.data);
    } catch (err: unknown) {
      throw mapClientError(err, `Failed to rank job '${params.job_id}' via AI service`);
    }
  }

  /**
   * Calls FastAPI `POST /ai/v1/evaluations/generate` and validates the returned
   * `CandidateEvaluation` strictly against `CandidateEvaluationSchema`.
   */
  public async generateEvaluation(
    payload: Record<string, unknown>,
    options: AiClientCallOptions = {},
  ): Promise<CandidateEvaluation> {
    const correlationId = options.correlationId?.trim() || crypto.randomUUID();
    const requestBody: Record<string, unknown> = {
      ...payload,
      correlation_id:
        typeof payload.correlation_id === 'string' && payload.correlation_id.trim().length > 0
          ? payload.correlation_id
          : correlationId,
    };

    try {
      const response = await this.http.post<unknown>(
        '/ai/v1/evaluations/generate',
        requestBody,
        {
          timeout: this.timeoutMs,
          headers: this.buildHeaders(correlationId),
        },
      );

      const raw = response.data;
      const candidateEvalPayload =
        raw !== null &&
        typeof raw === 'object' &&
        'evaluation' in raw &&
        (raw as { evaluation: unknown }).evaluation !== undefined
          ? (raw as { evaluation: unknown }).evaluation
          : raw;

      return CandidateEvaluationSchema.parse(candidateEvalPayload);
    } catch (err: unknown) {
      throw mapClientError(err, 'Failed to generate candidate evaluation via AI service');
    }
  }
}
