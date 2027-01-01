import { randomUUID } from 'node:crypto';
import type { RequestHandler, Response } from 'express';
import type { ZodType } from 'zod';
import type { EvaluationAuthenticatedRequest } from '../evaluations/evaluations.auth';
import type {
  SkillGapCorrectionInput,
  SkillGapReport,
  SkillGapVerifiedIdentity,
} from './skill-gap.types';
import { SkillGapService, SkillGapServiceError } from './skill-gap.service';

export interface SkillGapValidatedRequest extends EvaluationAuthenticatedRequest {
  validatedParams?: Record<string, string>;
  validatedBody?: unknown;
}

export interface SkillGapRequestSchemas {
  params?: ZodType<unknown>;
  body?: ZodType<unknown>;
}

export function validateSkillGapRequest(
  schemas: SkillGapRequestSchemas,
): RequestHandler {
  return (req, res, next) => {
    const validatedReq = req as SkillGapValidatedRequest;
    if (schemas.params) {
      const parsed = schemas.params.safeParse(req.params);
      if (!parsed.success) {
        return sendSkillGapError(
          res,
          400,
          'VALIDATION_ERROR',
          'Request path contains invalid parameters',
          parsed.error.issues.map((issue) => ({
            field: issue.path.map(String).join('.') || 'params',
            issue: issue.message,
          })),
        );
      }
      validatedReq.validatedParams = parsed.data as Record<string, string>;
    }

    if (schemas.body) {
      const parsed = schemas.body.safeParse(req.body ?? {});
      if (!parsed.success) {
        return sendSkillGapError(
          res,
          400,
          'VALIDATION_ERROR',
          'Request body does not match the skill-gap contract',
          parsed.error.issues.map((issue) => ({
            field: issue.path.map(String).join('.') || 'body',
            issue: issue.message,
          })),
        );
      }
      validatedReq.validatedBody = parsed.data;
    }
    return next();
  };
}

export function createSkillGapHandlers(service: SkillGapService) {
  const getReport: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    setPrivateResponseHeaders(res);
    try {
      const report = await service.getReport(identityFromRequest(request), request.validatedParams!.id);
      return res.status(200).json(report);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  const getApplicationReport: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    setPrivateResponseHeaders(res);
    try {
      const report = await service.getApplicationReport(
        identityFromRequest(request),
        request.validatedParams!.id,
      );
      return res.status(200).json(report);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  const getMyLatestReport: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    setPrivateResponseHeaders(res);
    try {
      const report = await service.getMyLatestReport(identityFromRequest(request));
      return res.status(200).json(report);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  const postPreApplicationCheck: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    setPrivateResponseHeaders(res);
    try {
      const actor = await service.resolveContext(identityFromRequest(request));
      const { jobId } = request.validatedBody as { jobId: string };
      const analysis = await service.runPreApplicationCheck(actor, jobId);
      return res.status(200).json(analysis);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  const correctReport: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    try {
      const report = await service.correctReport(
        identityFromRequest(request),
        request.validatedParams!.id,
        request.validatedBody as SkillGapCorrectionInput,
      );
      return res.status(200).json(report);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  const exportReport: RequestHandler = async (req, res) => {
    const request = req as SkillGapValidatedRequest;
    setPrivateResponseHeaders(res);
    try {
      const { report, audience, blindScreening } =
        await service.getReportForExport(
          identityFromRequest(request),
          request.validatedParams!.id,
        );
      const pdf = renderSkillGapReportPdf(report, audience, blindScreening);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="skill-gap-report-${safeFilename(report.reportId)}.pdf"`,
      );
      res.setHeader('Content-Length', pdf.length);
      return res.status(200).send(pdf);
    } catch (error: unknown) {
      return handleSkillGapError(res, error);
    }
  };

  return {
    getReport,
    getApplicationReport,
    getMyLatestReport,
    postPreApplicationCheck,
    correctReport,
    exportReport,
  };
}

function identityFromRequest(req: SkillGapValidatedRequest): SkillGapVerifiedIdentity {
  if (!req.evalActor) {
    throw new SkillGapServiceError(401, 'UNAUTHORIZED', 'Authentication required');
  }
  return {
    userId: req.evalActor.userId,
    role: req.evalActor.actorRole,
    tenantId: req.evalActor.tenantId ?? null,
    tenantSource: req.evalActor.tenantSource,
  };
}

function handleSkillGapError(res: Response, error: unknown): Response {
  if (error instanceof SkillGapServiceError) {
    return sendSkillGapError(res, error.statusCode, error.code, error.message);
  }
  return sendSkillGapError(
    res,
    500,
    'INTERNAL_SERVER_ERROR',
    'An unexpected error occurred while processing the skill-gap request',
  );
}

function sendSkillGapError(
  res: Response,
  statusCode: number,
  code: string,
  message: string,
  details?: Array<{ field: string; issue: string }>,
): Response {
  return res.status(statusCode).json({
    error: {
      code,
      message,
      requestId: randomUUID(),
      ...(details ? { details } : {}),
    },
  });
}

function setPrivateResponseHeaders(res: Response): void {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');
}

function safeFilename(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 100) || 'report';
}

function renderSkillGapReportPdf(
  report: SkillGapReport,
  audience: 'CANDIDATE' | 'STAFF',
  blindScreening: boolean,
): Buffer {
  const sourceLines = [
    'Skill Gap Report',
    `Report: ${report.reportId}`,
    `Job: ${report.jobId}`,
    ...(audience === 'STAFF' && blindScreening
      ? ['Candidate identity: Hidden by blind-screening policy']
      : []),
    `Created: ${report.createdAt}`,
    `Requirement version: ${report.requirementVersion}`,
    `Readiness: ${report.readinessScore}% (${report.readinessTier})`,
    `Mandatory coverage: ${report.mandatoryCoveragePct}%`,
    `Preferred coverage: ${report.preferredCoveragePct}%`,
    `Outdated: ${report.isOutdated ? 'Yes' : 'No'}`,
    '',
    ...(audience === 'CANDIDATE' && report.candidateGrowthReport
      ? ['Growth report', report.candidateGrowthReport, '']
      : []),
    ...(audience === 'STAFF' && report.recruiterTrainabilityBrief
      ? ['Trainability brief', report.recruiterTrainabilityBrief, '']
      : []),
    '',
    ...report.items.flatMap((item) => [
      `${item.skillName} — ${item.requirementType}`,
      `Status: ${item.gapStatus}; evidence: ${item.evidenceState}; target: ${item.targetLevel}; actual: ${item.actualLevel ?? 'Not reported'}`,
      `Severity: ${item.severity ?? 'Not classified'}; ramp-up: ${item.rampUp ?? 'Not estimated'}`,
      `Rationale: ${item.rationale}`,
      ...(audience === 'STAFF' && item.verificationQuestion
        ? [`Verification: ${item.verificationQuestion}`]
        : []),
      '',
    ]),
  ];

  const wrappedLines = sourceLines.flatMap((line) => wrapPdfLine(line, 92));
  const pages: string[][] = [];
  for (let index = 0; index < wrappedLines.length; index += 48) {
    pages.push(wrappedLines.slice(index, index + 48));
  }
  if (pages.length === 0) pages.push([]);

  const fontObjectId = 3 + pages.length * 2;
  const objects: string[] = [
    '',
    `<< /Type /Catalog /Pages 2 0 R >>`,
    `<< /Type /Pages /Kids [${pages
      .map((_, index) => `${3 + index * 2} 0 R`)
      .join(' ')}] /Count ${pages.length} >>`,
  ];

  pages.forEach((lines, index) => {
    const pageObjectId = 3 + index * 2;
    const contentObjectId = pageObjectId + 1;
    const commands = [
      'BT',
      '/F1 10 Tf',
      '50 790 Td',
      '14 TL',
      ...lines.map((line, lineIndex) =>
        `${lineIndex === 0 ? '' : 'T* ' }(${escapePdfText(line)}) Tj`,
      ),
      'ET',
    ].join('\n');
    const streamLength = Buffer.byteLength(commands, 'ascii');
    objects[pageObjectId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] ` +
      `/Resources << /Font << /F1 ${fontObjectId} 0 R >> >> ` +
      `/Contents ${contentObjectId} 0 R >>`;
    objects[contentObjectId] =
      `<< /Length ${streamLength} >>\nstream\n${commands}\nendstream`;
  });
  objects[fontObjectId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';

  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (let objectId = 1; objectId < objects.length; objectId += 1) {
    offsets[objectId] = Buffer.byteLength(document, 'ascii');
    document += `${objectId} 0 obj\n${objects[objectId]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document, 'ascii');
  document += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let objectId = 1; objectId < objects.length; objectId += 1) {
    document += `${String(offsets[objectId]).padStart(10, '0')} 00000 n \n`;
  }
  document +=
    `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\n` +
    `startxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(document, 'ascii');
}

function wrapPdfLine(line: string, maximumLength: number): string[] {
  if (line.length <= maximumLength) return [line];
  const result: string[] = [];
  for (let index = 0; index < line.length; index += maximumLength) {
    result.push(line.slice(index, index + maximumLength));
  }
  return result;
}

function escapePdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, '?')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}
