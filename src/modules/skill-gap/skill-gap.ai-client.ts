import { randomUUID } from 'node:crypto';
import axios, { type AxiosInstance } from 'axios';
import { ZodError } from 'zod';
import { mintServiceJwt } from '../evaluations/evaluations.auth';
import {
  skillGapAnalysisResponseSchema,
} from './skill-gap.validation';
import type {
  SkillGapAnalysisRequest,
  SkillGapAnalysisResponse,
  SkillGapAiConfiguration,
} from './skill-gap.types';

const DEFAULT_AI_SERVICE_BASE_URL = 'http://127.0.0.1:8000';

export class SkillGapAiClientError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'SkillGapAiClientError';
  }
}

export interface SkillGapAiClientOptions {
  baseUrl?: string;
  axiosInstance?: AxiosInstance;
}

export interface SkillGapAnalyzer {
  analyze(
    request: SkillGapAnalysisRequest,
    configuration: SkillGapAiConfiguration,
  ): Promise<SkillGapAnalysisResponse>;
}

export class SkillGapAiClient implements SkillGapAnalyzer {
  private readonly http: AxiosInstance;

  constructor(options: SkillGapAiClientOptions = {}) {
    const baseUrl = (
      options.baseUrl ??
      process.env.AI_SERVICE_URL ??
      DEFAULT_AI_SERVICE_BASE_URL
    )
      .trim()
      .replace(/\/+$/, '');

    this.http =
      options.axiosInstance ??
      axios.create({
        baseURL: baseUrl,
        headers: { 'Content-Type': 'application/json' },
      });
  }

  async analyze(
    request: SkillGapAnalysisRequest,
    configuration: SkillGapAiConfiguration,
  ): Promise<SkillGapAnalysisResponse> {
    const safeRequest = sanitizeSkillGapAiRequest(request);
    try {
      const response = await this.http.post<unknown>(
        '/ai/v1/skill-gap/analyze',
        safeRequest,
        {
          timeout: configuration.timeoutMs,
          headers: {
            Authorization: `Bearer ${mintServiceJwt({
              sub: 'recruitiq-express-api',
              iss: 'recruitiq-backend',
              aud: 'recruitiq-ai-service',
            })}`,
          },
        },
      );
      return skillGapAnalysisResponseSchema.parse(response.data);
    } catch (error: unknown) {
      if (error instanceof SkillGapAiClientError) throw error;
      if (error instanceof ZodError) {
        throw new SkillGapAiClientError(
          502,
          'AI_SERVICE_INVALID_RESPONSE',
          'Skill-gap AI service returned an invalid response',
        );
      }
      if (axios.isAxiosError(error)) {
        if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
          throw new SkillGapAiClientError(
            504,
            'AI_SERVICE_TIMEOUT',
            'Skill-gap AI service timed out',
          );
        }
        if (error.response) {
          throw new SkillGapAiClientError(
            502,
            'AI_SERVICE_ERROR',
            'Skill-gap AI service could not complete the request',
          );
        }
        throw new SkillGapAiClientError(
          503,
          'AI_SERVICE_UNAVAILABLE',
          'Skill-gap AI service is unavailable',
        );
      }
      throw new SkillGapAiClientError(
        503,
        'AI_SERVICE_UNAVAILABLE',
        'Skill-gap AI service could not be reached',
      );
    }
  }
}

export function sanitizeSkillGapAiRequest(
  request: SkillGapAnalysisRequest,
): SkillGapAnalysisRequest {
  const skillIds = new Map(
    request.candidateSkills.map((skill, index) => [
      skill.candidateSkillId,
      `candidate-skill-${index + 1}`,
    ]),
  );

  return {
    ...request,
    candidateId: `anonymous-${randomUUID()}`,
    applicationId: null,
    candidateSkills: request.candidateSkills.map((skill, index) => ({
      ...skill,
      candidateSkillId: `candidate-skill-${index + 1}`,
      evidence: skill.evidence.map(({ source, confidence }) => ({
        source,
        summary: 'Structured skill evidence was supplied.',
        ...(confidence !== undefined ? { confidence } : {}),
      })),
    })),
    matchEvidence: request.matchEvidence.map((match) => ({
      ...match,
      candidateSkillId:
        match.candidateSkillId === null
          ? null
          : (skillIds.get(match.candidateSkillId) ?? null),
    })),
  };
}
