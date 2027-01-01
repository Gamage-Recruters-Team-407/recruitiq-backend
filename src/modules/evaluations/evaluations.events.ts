// DEV-16 | evaluations | Zero-PII Domain Events & Idempotency Key Builder (Build Plan §4.4)
import crypto from 'node:crypto';
import type {
  ActorRole,
  ConfidenceBand,
  Dev16DomainEvent,
  EvaluationCompletedEvent,
  EvaluationLowConfidenceEvent,
  EvaluationOverriddenEvent,
  EvaluationStatus,
  MatchTier,
  OverrideRating,
} from './evaluations.types';
import {
  Dev16DomainEventSchema,
  EvaluationCompletedEventSchema,
  EvaluationLowConfidenceEventSchema,
  EvaluationOverriddenEventSchema,
} from './evaluations.validation';

export const FORBIDDEN_EVENT_PII_KEYS = [
  'candidate_name',
  'candidate_display_name',
  'email',
  'phone',
  'address',
  'cv_text',
  'raw_cv',
  'commentary',
] as const;

const FORBIDDEN_PII_KEY_SET = new Set<string>(FORBIDDEN_EVENT_PII_KEYS);

export interface EvaluationIdempotencyKeyInput {
  application_id: string;
  cv_snapshot_id: string;
  requirement_version: number;
  scoring_policy_version: string;
}

/**
 * Builds the canonical DEV-16 idempotency key:
 * `${application_id}:${cv_snapshot_id}:${requirement_version}:${scoring_policy_version}`.
 */
export function buildEvaluationIdempotencyKey(
  input: EvaluationIdempotencyKeyInput,
): string {
  const applicationId = input.application_id.trim();
  const cvSnapshotId = input.cv_snapshot_id.trim();
  const scoringPolicyVersion = input.scoring_policy_version.trim();

  if (!applicationId || !cvSnapshotId || !scoringPolicyVersion) {
    throw new Error('Idempotency key components must be non-empty strings');
  }
  if (!Number.isInteger(input.requirement_version) || input.requirement_version < 1) {
    throw new Error('requirement_version must be a positive integer');
  }

  return `${applicationId}:${cvSnapshotId}:${input.requirement_version}:${scoringPolicyVersion}`;
}

export class ForbiddenEventPiiError extends Error {
  public readonly forbiddenKeys: readonly string[];

  constructor(forbiddenKeys: readonly string[]) {
    super(
      `Domain event payload violates zero-PII invariant (forbidden keys: ${forbiddenKeys.join(', ')})`,
    );
    this.name = 'ForbiddenEventPiiError';
    this.forbiddenKeys = forbiddenKeys;
  }
}

function collectForbiddenPiiKeys(value: unknown, pathPrefix: string, found: string[]): void {
  if (value === null || typeof value !== 'object') return;

  if (Array.isArray(value)) {
    for (let idx = 0; idx < value.length; idx += 1) {
      collectForbiddenPiiKeys(value[idx], `${pathPrefix}[${idx}]`, found);
    }
    return;
  }

  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    const qualified = pathPrefix ? `${pathPrefix}.${key}` : key;
    if (FORBIDDEN_PII_KEY_SET.has(key.toLowerCase())) {
      found.push(qualified);
    }
    collectForbiddenPiiKeys(nested, qualified, found);
  }
}

/**
 * Rejects any event payload containing forbidden PII keys at any nesting depth.
 */
export function assertNoForbiddenEventPiiKeys(payload: unknown): void {
  const found: string[] = [];
  collectForbiddenPiiKeys(payload, '', found);
  if (found.length > 0) {
    throw new ForbiddenEventPiiError(found);
  }
}

export interface EvaluationsEventPublisher {
  publish(event: Dev16DomainEvent): Promise<void>;
}

export type EvaluationsEventSubscriber = (event: Dev16DomainEvent) => void | Promise<void>;

export interface GetEventsFilter {
  tenant_id?: string;
  event_type?: Dev16DomainEvent['event_type'];
}

/**
 * In-memory zero-PII domain event bus validating every published event against
 * `Dev16DomainEventSchema` and rejecting forbidden PII fields.
 */
export class InMemoryEvaluationsEventBus implements EvaluationsEventPublisher {
  private readonly events: Dev16DomainEvent[] = [];
  private readonly subscribers = new Set<EvaluationsEventSubscriber>();

  public async publish(event: Dev16DomainEvent): Promise<void> {
    assertNoForbiddenEventPiiKeys(event);
    const validated = Dev16DomainEventSchema.parse(event);
    const stored: Dev16DomainEvent = { ...validated };
    this.events.push(stored);

    for (const subscriber of this.subscribers) {
      await subscriber({ ...stored });
    }
  }

  public subscribe(handler: EvaluationsEventSubscriber): () => void {
    this.subscribers.add(handler);
    return () => {
      this.subscribers.delete(handler);
    };
  }

  public getEvents(filter: GetEventsFilter = {}): Dev16DomainEvent[] {
    return this.events
      .filter((evt) => {
        if (filter.tenant_id !== undefined && evt.tenant_id !== filter.tenant_id) {
          return false;
        }
        if (filter.event_type !== undefined && evt.event_type !== filter.event_type) {
          return false;
        }
        return true;
      })
      .map((evt) => ({ ...evt }));
  }

  public clear(): void {
    this.events.length = 0;
  }
}

export interface BuildEvaluationCompletedEventInput {
  event_id?: string;
  tenant_id: string;
  evaluation_id: string;
  application_id: string;
  job_id: string;
  match_id: string;
  gap_report_id: string;
  cv_snapshot_id: string;
  requirement_version: number;
  scoring_policy_version: string;
  evaluation_version: number;
  status: EvaluationStatus;
  match_tier: MatchTier;
  confidence_band: ConfidenceBand;
  low_confidence_alert_flag: boolean;
  schema_version?: string;
  correlation_id?: string | null;
  occurred_at?: string;
}

export function buildEvaluationCompletedEvent(
  input: BuildEvaluationCompletedEventInput,
): EvaluationCompletedEvent {
  assertNoForbiddenEventPiiKeys(input);
  return EvaluationCompletedEventSchema.parse({
    event_type: 'evaluation.completed',
    event_id: input.event_id ?? `evt-eval-${crypto.randomUUID()}`,
    tenant_id: input.tenant_id,
    evaluation_id: input.evaluation_id,
    application_id: input.application_id,
    job_id: input.job_id,
    match_id: input.match_id,
    gap_report_id: input.gap_report_id,
    cv_snapshot_id: input.cv_snapshot_id,
    requirement_version: input.requirement_version,
    scoring_policy_version: input.scoring_policy_version,
    evaluation_version: input.evaluation_version,
    status: input.status,
    match_tier: input.match_tier,
    confidence_band: input.confidence_band,
    low_confidence_alert_flag: input.low_confidence_alert_flag,
    schema_version: input.schema_version ?? '1.0.0',
    ...(input.correlation_id !== undefined ? { correlation_id: input.correlation_id } : {}),
    occurred_at: input.occurred_at ?? new Date().toISOString(),
  });
}

export interface BuildEvaluationLowConfidenceEventInput {
  event_id?: string;
  tenant_id: string;
  evaluation_id: string;
  application_id: string;
  job_id: string;
  cv_snapshot_id: string;
  requirement_version: number;
  evaluation_version: number;
  evaluation_confidence: number;
  confidence_band: ConfidenceBand;
  alert_threshold: number;
  prompt_model_version: string;
  correlation_id?: string | null;
  occurred_at?: string;
}

export function buildEvaluationLowConfidenceEvent(
  input: BuildEvaluationLowConfidenceEventInput,
): EvaluationLowConfidenceEvent {
  assertNoForbiddenEventPiiKeys(input);
  return EvaluationLowConfidenceEventSchema.parse({
    event_type: 'evaluation.low_confidence',
    event_id: input.event_id ?? `evt-lowconf-${crypto.randomUUID()}`,
    tenant_id: input.tenant_id,
    evaluation_id: input.evaluation_id,
    application_id: input.application_id,
    job_id: input.job_id,
    cv_snapshot_id: input.cv_snapshot_id,
    requirement_version: input.requirement_version,
    evaluation_version: input.evaluation_version,
    evaluation_confidence: input.evaluation_confidence,
    confidence_band: input.confidence_band,
    alert_threshold: input.alert_threshold,
    prompt_model_version: input.prompt_model_version,
    ...(input.correlation_id !== undefined ? { correlation_id: input.correlation_id } : {}),
    occurred_at: input.occurred_at ?? new Date().toISOString(),
  });
}

export interface BuildEvaluationOverriddenEventInput {
  event_id?: string;
  tenant_id: string;
  override_id: string;
  evaluation_id: string;
  application_id: string;
  job_id: string;
  evaluation_version: number;
  override_rating: OverrideRating;
  reason_code: string;
  overridden_by: string;
  actor_role: ActorRole;
  audit_log_id: string;
  correlation_id?: string | null;
  occurred_at?: string;
}

export function buildEvaluationOverriddenEvent(
  input: BuildEvaluationOverriddenEventInput,
): EvaluationOverriddenEvent {
  assertNoForbiddenEventPiiKeys(input);
  return EvaluationOverriddenEventSchema.parse({
    event_type: 'evaluation.overridden',
    event_id: input.event_id ?? `evt-override-${crypto.randomUUID()}`,
    tenant_id: input.tenant_id,
    override_id: input.override_id,
    evaluation_id: input.evaluation_id,
    application_id: input.application_id,
    job_id: input.job_id,
    evaluation_version: input.evaluation_version,
    override_rating: input.override_rating,
    reason_code: input.reason_code,
    overridden_by: input.overridden_by,
    actor_role: input.actor_role,
    audit_log_id: input.audit_log_id,
    ...(input.correlation_id !== undefined ? { correlation_id: input.correlation_id } : {}),
    occurred_at: input.occurred_at ?? new Date().toISOString(),
  });
}
