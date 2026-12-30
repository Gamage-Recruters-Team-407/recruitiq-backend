// DEV-16 | evaluations | SRS §12.6 Role-Based Access Control (RBAC) Matrix & Capabilities
import type { UserRole } from '../users/users.types';
import type {
  ActorRole,
  ApplicationStageContext,
  RoleCapabilities,
} from './evaluations.types';

export const EVALUATION_ACTIONS = [
  'VIEW_LEADERBOARD',
  'VIEW_SCORECARD',
  'VIEW_QUESTIONS',
  'MANAGE_QUESTIONS',
  'SUBMIT_OVERRIDE',
  'VIEW_HISTORY',
  'VIEW_ASSESSMENT_SUMMARY',
  'TRIGGER_RESCORE',
  'VIEW_REASON_CODES',
  'VIEW_UNMASKED_PII',
] as const;

export type EvaluationAction = (typeof EVALUATION_ACTIONS)[number];

export type EvaluationAccessScope =
  | 'DENIED'
  | 'TENANT'
  | 'ASSIGNED'
  | 'AUDIT_ONLY'
  | 'STAGE_GATED'
  | 'GLOBAL_STAFF';

export interface EvaluationRbacActor {
  userId: string;
  actorRole: ActorRole;
  tenantId?: string;
}

export type EvaluationStageAssignmentContext = Pick<
  ApplicationStageContext,
  | 'tenant_id'
  | 'assigned_recruiter_ids'
  | 'assigned_hiring_manager_ids'
  | 'assigned_interviewer_ids'
>;

export interface EvaluationRbacResource {
  tenantId?: string;
  stageContext?: EvaluationStageAssignmentContext;
  assignedUserIds?: readonly string[];
  hiringManagerOverrideAllowed?: boolean;
  isLocked?: boolean;
  blindModeEnabled?: boolean;
  isUnmaskStageReached?: boolean;
}

/**
 * Maps DEV-04 JWT `UserRole` values (and canonical SRS `ActorRole` aliases)
 * to SRS §12.6 `ActorRole`. Fails closed (returns `null`) on unknown values.
 */
const USER_ROLE_TO_ACTOR_ROLE: Readonly<Record<UserRole | ActorRole, ActorRole>> = {
  JOB_SEEKER: 'CANDIDATE',
  CANDIDATE: 'CANDIDATE',
  HR_MANAGER: 'RECRUITER',
  RECRUITER: 'RECRUITER',
  HIRING_MANAGER: 'HIRING_MANAGER',
  INTERVIEWER: 'INTERVIEWER',
  ADMIN: 'COMPANY_ADMIN',
  COMPANY_ADMIN: 'COMPANY_ADMIN',
  SUPER_ADMIN: 'SUPER_ADMIN',
};

export function mapUserRoleToActorRole(
  role: string | null | undefined,
): ActorRole | null {
  if (!role || typeof role !== 'string') {
    return null;
  }
  const normalized = role.trim().toUpperCase();
  if (normalized in USER_ROLE_TO_ACTOR_ROLE) {
    return USER_ROLE_TO_ACTOR_ROLE[normalized as UserRole | ActorRole];
  }
  return null;
}

/**
 * Authoritative SRS §12.6 Module Access Control Matrix (AI Candidate Evaluation).
 * Stored as declarative data so unit tests and middleware share one source of truth.
 */
export const EVALUATION_RBAC_MATRIX: Readonly<
  Record<ActorRole, Readonly<Record<EvaluationAction, EvaluationAccessScope>>>
> = {
  CANDIDATE: {
    VIEW_LEADERBOARD: 'DENIED',
    VIEW_SCORECARD: 'DENIED',
    VIEW_QUESTIONS: 'DENIED',
    MANAGE_QUESTIONS: 'DENIED',
    SUBMIT_OVERRIDE: 'DENIED',
    VIEW_HISTORY: 'DENIED',
    VIEW_ASSESSMENT_SUMMARY: 'DENIED',
    TRIGGER_RESCORE: 'DENIED',
    VIEW_REASON_CODES: 'DENIED',
    VIEW_UNMASKED_PII: 'DENIED',
  },
  RECRUITER: {
    VIEW_LEADERBOARD: 'TENANT',
    VIEW_SCORECARD: 'TENANT',
    VIEW_QUESTIONS: 'TENANT',
    MANAGE_QUESTIONS: 'TENANT',
    SUBMIT_OVERRIDE: 'TENANT',
    VIEW_HISTORY: 'TENANT',
    VIEW_ASSESSMENT_SUMMARY: 'TENANT',
    TRIGGER_RESCORE: 'TENANT',
    VIEW_REASON_CODES: 'GLOBAL_STAFF',
    VIEW_UNMASKED_PII: 'STAGE_GATED',
  },
  HIRING_MANAGER: {
    VIEW_LEADERBOARD: 'ASSIGNED',
    VIEW_SCORECARD: 'ASSIGNED',
    VIEW_QUESTIONS: 'ASSIGNED',
    MANAGE_QUESTIONS: 'ASSIGNED',
    SUBMIT_OVERRIDE: 'ASSIGNED',
    VIEW_HISTORY: 'ASSIGNED',
    VIEW_ASSESSMENT_SUMMARY: 'ASSIGNED',
    TRIGGER_RESCORE: 'DENIED',
    VIEW_REASON_CODES: 'GLOBAL_STAFF',
    VIEW_UNMASKED_PII: 'STAGE_GATED',
  },
  INTERVIEWER: {
    VIEW_LEADERBOARD: 'DENIED',
    VIEW_SCORECARD: 'ASSIGNED',
    VIEW_QUESTIONS: 'ASSIGNED',
    MANAGE_QUESTIONS: 'DENIED',
    SUBMIT_OVERRIDE: 'DENIED',
    VIEW_HISTORY: 'DENIED',
    VIEW_ASSESSMENT_SUMMARY: 'DENIED',
    TRIGGER_RESCORE: 'DENIED',
    VIEW_REASON_CODES: 'GLOBAL_STAFF',
    VIEW_UNMASKED_PII: 'STAGE_GATED',
  },
  COMPANY_ADMIN: {
    VIEW_LEADERBOARD: 'TENANT',
    VIEW_SCORECARD: 'TENANT',
    VIEW_QUESTIONS: 'TENANT',
    MANAGE_QUESTIONS: 'DENIED',
    SUBMIT_OVERRIDE: 'TENANT',
    VIEW_HISTORY: 'TENANT',
    VIEW_ASSESSMENT_SUMMARY: 'DENIED',
    TRIGGER_RESCORE: 'DENIED',
    VIEW_REASON_CODES: 'GLOBAL_STAFF',
    VIEW_UNMASKED_PII: 'STAGE_GATED',
  },
  SUPER_ADMIN: {
    VIEW_LEADERBOARD: 'DENIED',
    VIEW_SCORECARD: 'AUDIT_ONLY',
    VIEW_QUESTIONS: 'DENIED',
    MANAGE_QUESTIONS: 'DENIED',
    SUBMIT_OVERRIDE: 'DENIED',
    VIEW_HISTORY: 'AUDIT_ONLY',
    VIEW_ASSESSMENT_SUMMARY: 'DENIED',
    TRIGGER_RESCORE: 'DENIED',
    VIEW_REASON_CODES: 'GLOBAL_STAFF',
    VIEW_UNMASKED_PII: 'AUDIT_ONLY',
  },
};

export function isRoleEligibleForAction(
  actorRole: ActorRole,
  action: EvaluationAction,
): boolean {
  return EVALUATION_RBAC_MATRIX[actorRole][action] !== 'DENIED';
}

/**
 * Verifies whether an actor is assigned to an application per DEV-14 stage context.
 * Enforces tenant match first (fail closed).
 */
export function isAssignedToApplication(
  actor: EvaluationRbacActor,
  stageContext: EvaluationStageAssignmentContext,
): boolean {
  if (actor.actorRole !== 'SUPER_ADMIN') {
    if (!actor.tenantId || actor.tenantId !== stageContext.tenant_id) {
      return false;
    }
  }

  switch (actor.actorRole) {
    case 'RECRUITER':
    case 'COMPANY_ADMIN':
      return true;
    case 'HIRING_MANAGER':
      return stageContext.assigned_hiring_manager_ids.includes(actor.userId);
    case 'INTERVIEWER':
      return stageContext.assigned_interviewer_ids.includes(actor.userId);
    case 'SUPER_ADMIN':
    case 'CANDIDATE':
    default:
      return false;
  }
}

/**
 * Evaluates full SRS §12.6 authorization for an actor + action + optional resource context.
 * Fails closed on denied roles, cross-tenant IDs, missing assignments, or locked overrides.
 */
export function canPerformEvaluationAction(
  actor: EvaluationRbacActor,
  action: EvaluationAction,
  resource?: EvaluationRbacResource,
): boolean {
  const scope = EVALUATION_RBAC_MATRIX[actor.actorRole][action];
  if (scope === 'DENIED') {
    return false;
  }

  if (scope === 'GLOBAL_STAFF') {
    return true;
  }

  // Enforce tenant boundary for all non-SUPER_ADMIN actors when resource tenant is known.
  const targetTenantId = resource?.tenantId ?? resource?.stageContext?.tenant_id;
  if (actor.actorRole !== 'SUPER_ADMIN' && targetTenantId !== undefined) {
    if (!actor.tenantId || actor.tenantId !== targetTenantId) {
      return false;
    }
  }

  // Override-specific governance checks (FR-EVL-007 / SRS §12.7 / §12.8).
  if (action === 'SUBMIT_OVERRIDE') {
    if (resource?.isLocked) {
      return false;
    }
    if (
      actor.actorRole === 'HIRING_MANAGER' &&
      resource?.hiringManagerOverrideAllowed === false
    ) {
      return false;
    }
  }

  if (scope === 'ASSIGNED') {
    if (resource?.stageContext) {
      return isAssignedToApplication(actor, resource.stageContext);
    }
    if (resource?.assignedUserIds) {
      return resource.assignedUserIds.includes(actor.userId);
    }
    // Route-level pre-check before resource load: actor's role is eligible.
    return resource === undefined;
  }

  if (scope === 'STAGE_GATED') {
    // Blind-mode PII check fails closed unless explicitly unmasked or blind mode disabled.
    if (!resource) {
      return false;
    }
    if (resource.blindModeEnabled === false) {
      return true;
    }
    return resource.isUnmaskStageReached === true;
  }

  if (scope === 'AUDIT_ONLY') {
    if (action === 'VIEW_UNMASKED_PII') {
      return false;
    }
    return true;
  }

  return true;
}

/**
 * Computes frontend capability hints matching Frontend Build Plan §5.
 * Note: UI affordances are for usability only; the Express API enforces RBAC server-side.
 */
export function deriveRoleCapabilities(
  actorRole: ActorRole,
  resource?: EvaluationRbacResource,
): RoleCapabilities {
  const actor: EvaluationRbacActor = {
    userId: resource?.assignedUserIds?.[0] ?? 'capability-probe',
    actorRole,
    tenantId: resource?.tenantId ?? resource?.stageContext?.tenant_id,
  };

  // When no specific assignment context is supplied, evaluate role-level affordances.
  const roleScopedResource: EvaluationRbacResource | undefined = resource
    ? {
        ...resource,
        assignedUserIds: resource.assignedUserIds,
      }
    : undefined;

  const canCheck = (action: EvaluationAction): boolean => {
    if (
      !roleScopedResource ||
      (!roleScopedResource.stageContext && !roleScopedResource.assignedUserIds)
    ) {
      if (action === 'VIEW_UNMASKED_PII') {
        return canPerformEvaluationAction(actor, action, roleScopedResource);
      }
      if (action === 'SUBMIT_OVERRIDE') {
        if (roleScopedResource?.isLocked) return false;
        if (
          actorRole === 'HIRING_MANAGER' &&
          roleScopedResource?.hiringManagerOverrideAllowed === false
        ) {
          return false;
        }
      }
      return isRoleEligibleForAction(actorRole, action);
    }
    return canPerformEvaluationAction(actor, action, roleScopedResource);
  };

  return {
    can_view_scorecard: canCheck('VIEW_SCORECARD'),
    can_view_questions: canCheck('VIEW_QUESTIONS'),
    can_edit_questions: canCheck('MANAGE_QUESTIONS'),
    can_override: canCheck('SUBMIT_OVERRIDE'),
    can_view_history: canCheck('VIEW_HISTORY'),
    can_rescore: canCheck('TRIGGER_RESCORE'),
    can_view_unmasked_pii: canCheck('VIEW_UNMASKED_PII'),
    is_audit_only: actorRole === 'SUPER_ADMIN',
  };
}
