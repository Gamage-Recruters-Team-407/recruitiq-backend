import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SkillGapCompletedEvent } from '../evaluations/evaluations.types';
import { SkillGapCompletedEventSchema } from '../evaluations/evaluations.validation';
import type { ReadinessTier } from './skill-gap.types';

const EventIdentifierSchema = z.string().trim().min(1).max(128);
const RequirementVersionSchema = z
  .number()
  .int()
  .min(1)
  .refine(Number.isSafeInteger);

export const MatchCompletedEventSchema = z
  .object({
    event_type: z.literal('match.completed'),
    event_id: EventIdentifierSchema,
    tenant_id: EventIdentifierSchema,
    candidate_id: EventIdentifierSchema,
    application_id: EventIdentifierSchema,
    job_id: EventIdentifierSchema,
    match_id: EventIdentifierSchema,
    cv_snapshot_id: EventIdentifierSchema,
    requirement_version: RequirementVersionSchema,
    correlation_id: z.string().trim().min(1).max(128).nullable().optional(),
    occurred_at: z.iso.datetime({ offset: true }),
  })
  .strict();

export const SkillGapRecordedEventSchema = z
  .object({
    event_type: z.literal('skill_gap.recorded'),
    event_id: EventIdentifierSchema,
    tenant_id: EventIdentifierSchema,
    job_id: EventIdentifierSchema,
    requirement_version: RequirementVersionSchema,
    schema_version: z.literal('1.0.0'),
    readiness_tier: z.enum([
      'ROLE_READY',
      'NEAR_READY_TRAINABLE',
      'DEVELOPING_FIT',
      'SIGNIFICANT_GAP',
    ]),
    mandatory_skill_count: z.number().int().min(0),
    preferred_skill_count: z.number().int().min(0),
    critical_count: z.number().int().min(0),
    moderate_count: z.number().int().min(0),
    minor_count: z.number().int().min(0),
  })
  .strict();

export type MatchCompletedEvent = z.infer<typeof MatchCompletedEventSchema>;
export type SkillGapRecordedEvent = z.infer<typeof SkillGapRecordedEventSchema>;
export type SkillGapOutputEvent = SkillGapCompletedEvent | SkillGapRecordedEvent;

export interface SkillGapEventPublisher {
  /** Implementations must durably deduplicate deliveries by this key across retries. */
  publish(
    event: SkillGapOutputEvent,
    options: { idempotencyKey: string },
  ): Promise<void>;
}

export interface MatchCompletedEventSource {
  subscribeMatchCompleted(
    handler: (event: unknown) => Promise<unknown>,
  ): () => void;
}

export function buildMatchCompletionIdempotencyKey(
  event: Pick<
    MatchCompletedEvent,
    | 'tenant_id'
    | 'candidate_id'
    | 'application_id'
    | 'job_id'
    | 'match_id'
    | 'cv_snapshot_id'
    | 'requirement_version'
  >,
): string {
  const identity = [
    event.tenant_id,
    event.candidate_id,
    event.application_id,
    event.job_id,
    event.match_id,
    event.cv_snapshot_id,
    event.requirement_version,
  ];
  return `match-completed:${createHash('sha256')
    .update(JSON.stringify(identity))
    .digest('hex')}`;
}

export function buildSkillGapOutputIdempotencyKey(
  matchCompletionKey: string,
  eventType: SkillGapOutputEvent['event_type'],
): string {
  return `${matchCompletionKey}:${eventType}`;
}

export function createSkillGapRecordedEvent(input: {
  tenantId: string;
  jobId: string;
  requirementVersion: number;
  readinessTier: ReadinessTier;
  mandatorySkillCount: number;
  preferredSkillCount: number;
  criticalCount: number;
  moderateCount: number;
  minorCount: number;
}): SkillGapRecordedEvent {
  return SkillGapRecordedEventSchema.parse({
    event_type: 'skill_gap.recorded',
    event_id: randomUUID(),
    tenant_id: input.tenantId,
    job_id: input.jobId,
    requirement_version: input.requirementVersion,
    schema_version: '1.0.0',
    readiness_tier: input.readinessTier,
    mandatory_skill_count: input.mandatorySkillCount,
    preferred_skill_count: input.preferredSkillCount,
    critical_count: input.criticalCount,
    moderate_count: input.moderateCount,
    minor_count: input.minorCount,
  });
}

export class InMemorySkillGapEventBus
  implements SkillGapEventPublisher, MatchCompletedEventSource
{
  private readonly events: SkillGapOutputEvent[] = [];
  private readonly deliveries = new Map<string, string>();
  private readonly matchCompletedHandlers = new Set<
    (event: unknown) => Promise<unknown>
  >();

  async publish(
    event: SkillGapOutputEvent,
    options: { idempotencyKey: string },
  ): Promise<void> {
    const parsed =
      event.event_type === 'skill_gap.completed'
        ? SkillGapCompletedEventSchema.parse(event)
        : SkillGapRecordedEventSchema.parse(event);
    const fingerprint = JSON.stringify({ ...parsed, event_id: undefined });
    const previous = this.deliveries.get(options.idempotencyKey);

    if (previous !== undefined) {
      if (previous !== fingerprint) {
        throw new Error('Skill-gap event idempotency key reused for different output');
      }
      return;
    }

    this.deliveries.set(options.idempotencyKey, fingerprint);
    this.events.push(parsed);
  }

  getEvents(): SkillGapOutputEvent[] {
    return this.events.map((event) => ({ ...event }));
  }

  subscribeMatchCompleted(
    handler: (event: unknown) => Promise<unknown>,
  ): () => void {
    this.matchCompletedHandlers.add(handler);
    return () => this.matchCompletedHandlers.delete(handler);
  }

  async dispatchMatchCompleted(input: unknown): Promise<unknown[]> {
    const event = MatchCompletedEventSchema.parse(input);
    const results: unknown[] = [];
    for (const handler of this.matchCompletedHandlers) {
      results.push(await handler(event));
    }
    return results;
  }
}
