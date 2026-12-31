import { createHash } from 'node:crypto';
import {
  SkillGapCompletedEventSchema,
} from '../evaluations/evaluations.validation';
import type { SkillGapCompletedEvent } from '../evaluations/evaluations.types';
import {
  buildMatchCompletionIdempotencyKey,
  buildSkillGapOutputIdempotencyKey,
  createSkillGapRecordedEvent,
  type MatchCompletedEventSource,
  MatchCompletedEventSchema,
  type MatchCompletedEvent,
  type SkillGapEventPublisher,
} from './skill-gap.events';
import type { SkillGapReport } from './skill-gap.types';
import { SkillGapService } from './skill-gap.service';

export class SkillGapMatchCompletedConsumer {
  constructor(
    private readonly service: SkillGapService,
    private readonly publisher: SkillGapEventPublisher,
  ) {}

  async consume(input: unknown): Promise<SkillGapReport> {
    const event = MatchCompletedEventSchema.parse(input);
    const report = await this.service.processMatchCompleted(event);
    const matchCompletionKey = buildMatchCompletionIdempotencyKey(event);

    const completedEvent: SkillGapCompletedEvent =
      SkillGapCompletedEventSchema.parse({
        event_type: 'skill_gap.completed',
        event_id: `sg-completed-${createHash('sha256')
          .update(matchCompletionKey)
          .digest('hex')
          .slice(0, 48)}`,
        tenant_id: event.tenant_id,
        application_id: event.application_id,
        job_id: event.job_id,
        match_id: event.match_id,
        gap_report_id: report.reportId,
        cv_snapshot_id: event.cv_snapshot_id,
        requirement_version: event.requirement_version,
        occurred_at: report.createdAt,
      });

    await this.publisher.publish(completedEvent, {
      idempotencyKey: buildSkillGapOutputIdempotencyKey(
        matchCompletionKey,
        completedEvent.event_type,
      ),
    });

    const recordedEvent = createSkillGapRecordedEvent({
      tenantId: report.tenantId,
      jobId: report.jobId,
      requirementVersion: event.requirement_version,
      readinessTier: report.readinessTier,
      mandatorySkillCount: report.items.filter(
        (item) => item.requirementType === 'MANDATORY',
      ).length,
      preferredSkillCount: report.items.filter(
        (item) => item.requirementType === 'PREFERRED',
      ).length,
      criticalCount: report.criticalCount,
      moderateCount: report.moderateCount,
      minorCount: report.minorCount,
    });
    await this.publisher.publish(recordedEvent, {
      idempotencyKey: buildSkillGapOutputIdempotencyKey(
        matchCompletionKey,
        recordedEvent.event_type,
      ),
    });

    return report;
  }
}

export function createSkillGapMatchCompletedConsumer(
  service: SkillGapService,
  publisher: SkillGapEventPublisher,
): (event: unknown) => Promise<SkillGapReport> {
  const consumer = new SkillGapMatchCompletedConsumer(service, publisher);
  return (event) => consumer.consume(event);
}

export function registerSkillGapMatchCompletedConsumer(
  source: MatchCompletedEventSource,
  service: SkillGapService,
  publisher: SkillGapEventPublisher,
): () => void {
  return source.subscribeMatchCompleted(
    createSkillGapMatchCompletedConsumer(service, publisher),
  );
}
