import { describe, expect, it } from 'vitest';
import {
  canPerformEvaluationAction,
  deriveRoleCapabilities,
  EVALUATION_ACTIONS,
  EVALUATION_RBAC_MATRIX,
  isAssignedToApplication,
  isRoleEligibleForAction,
  mapUserRoleToActorRole,
  type EvaluationAction,
  type EvaluationAccessScope,
  type EvaluationStageAssignmentContext,
} from '../../src/modules/evaluations/evaluations.rbac';
import { ACTOR_ROLES, type ActorRole } from '../../src/modules/evaluations/evaluations.types';

const TENANT_ID = 'tenant-acme-001';
const OTHER_TENANT_ID = 'tenant-medcore-002';

const STAGE_CONTEXT: EvaluationStageAssignmentContext = {
  tenant_id: TENANT_ID,
  assigned_recruiter_ids: ['rec-1'],
  assigned_hiring_manager_ids: ['hm-assigned-1'],
  assigned_interviewer_ids: ['int-assigned-1'],
};

describe('DEV-16 RBAC Role Mapping (DEV-04 UserRole -> SRS ActorRole)', () => {
  it('maps all 6 DEV-04 roles and canonical SRS aliases accurately', () => {
    // DEV-04 UserRole values
    expect(mapUserRoleToActorRole('JOB_SEEKER')).toBe('CANDIDATE');
    expect(mapUserRoleToActorRole('HR_MANAGER')).toBe('RECRUITER');
    expect(mapUserRoleToActorRole('HIRING_MANAGER')).toBe('HIRING_MANAGER');
    expect(mapUserRoleToActorRole('INTERVIEWER')).toBe('INTERVIEWER');
    expect(mapUserRoleToActorRole('ADMIN')).toBe('COMPANY_ADMIN');
    expect(mapUserRoleToActorRole('SUPER_ADMIN')).toBe('SUPER_ADMIN');

    // Canonical SRS ActorRole aliases (case-insensitive + trimmed)
    expect(mapUserRoleToActorRole('CANDIDATE')).toBe('CANDIDATE');
    expect(mapUserRoleToActorRole('RECRUITER')).toBe('RECRUITER');
    expect(mapUserRoleToActorRole('COMPANY_ADMIN')).toBe('COMPANY_ADMIN');
    expect(mapUserRoleToActorRole('  hr_manager  ')).toBe('RECRUITER');
  });

  it('fails closed (returns null) for unknown, blank, null, or undefined roles', () => {
    expect(mapUserRoleToActorRole('')).toBeNull();
    expect(mapUserRoleToActorRole('   ')).toBeNull();
    expect(mapUserRoleToActorRole(null)).toBeNull();
    expect(mapUserRoleToActorRole(undefined)).toBeNull();
    expect(mapUserRoleToActorRole('GUEST')).toBeNull();
    expect(mapUserRoleToActorRole('ROOT')).toBeNull();
    expect(mapUserRoleToActorRole('SYSTEM_ADMIN')).toBeNull();
  });
});

describe('DEV-16 SRS §12.6 Exhaustive 10 Actions x 6 Roles RBAC Matrix', () => {
  const expectedMatrix: Record<ActorRole, Record<EvaluationAction, EvaluationAccessScope>> = {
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

  it('matches all 60 cells of the authoritative SRS §12.6 matrix', () => {
    expect(ACTOR_ROLES).toHaveLength(6);
    expect(EVALUATION_ACTIONS).toHaveLength(10);

    for (const role of ACTOR_ROLES) {
      for (const action of EVALUATION_ACTIONS) {
        expect(
          EVALUATION_RBAC_MATRIX[role][action],
          `Matrix cell mismatch for ${role}.${action}`,
        ).toBe(expectedMatrix[role][action]);
        expect(isRoleEligibleForAction(role, action)).toBe(
          expectedMatrix[role][action] !== 'DENIED',
        );
      }
    }
  });

  it('evaluates canPerformEvaluationAction across all 60 cells with assigned vs unassigned contexts', () => {
    const assignedUserForRole: Record<ActorRole, string> = {
      CANDIDATE: 'cand-1',
      RECRUITER: 'rec-1',
      HIRING_MANAGER: 'hm-assigned-1',
      INTERVIEWER: 'int-assigned-1',
      COMPANY_ADMIN: 'admin-1',
      SUPER_ADMIN: 'sa-1',
    };

    for (const role of ACTOR_ROLES) {
      for (const action of EVALUATION_ACTIONS) {
        const scope = expectedMatrix[role][action];
        const actor = {
          userId: assignedUserForRole[role],
          actorRole: role,
          tenantId: TENANT_ID,
        };

        const allowed = canPerformEvaluationAction(actor, action, {
          tenantId: TENANT_ID,
          stageContext: STAGE_CONTEXT,
          hiringManagerOverrideAllowed: true,
          isLocked: false,
          blindModeEnabled: true,
          isUnmaskStageReached: true,
        });

        const expectedAllowed =
          scope !== 'DENIED' && !(scope === 'AUDIT_ONLY' && action === 'VIEW_UNMASKED_PII');
        expect(
          allowed,
          `Assigned check failed for ${role}.${action} (scope=${scope})`,
        ).toBe(expectedAllowed);
      }
    }
  });

  it('fails closed when HIRING_MANAGER or INTERVIEWER is unassigned or cross-tenant', () => {
    const unassignedHm = {
      userId: 'hm-unassigned-999',
      actorRole: 'HIRING_MANAGER' as const,
      tenantId: TENANT_ID,
    };
    const unassignedInterviewer = {
      userId: 'int-unassigned-999',
      actorRole: 'INTERVIEWER' as const,
      tenantId: TENANT_ID,
    };

    expect(isAssignedToApplication(unassignedHm, STAGE_CONTEXT)).toBe(false);
    expect(isAssignedToApplication(unassignedInterviewer, STAGE_CONTEXT)).toBe(false);

    for (const action of [
      'VIEW_LEADERBOARD',
      'VIEW_SCORECARD',
      'VIEW_QUESTIONS',
      'MANAGE_QUESTIONS',
      'SUBMIT_OVERRIDE',
      'VIEW_HISTORY',
      'VIEW_ASSESSMENT_SUMMARY',
    ] as const) {
      expect(
        canPerformEvaluationAction(unassignedHm, action, { stageContext: STAGE_CONTEXT }),
      ).toBe(false);
    }

    for (const action of ['VIEW_SCORECARD', 'VIEW_QUESTIONS'] as const) {
      expect(
        canPerformEvaluationAction(unassignedInterviewer, action, {
          stageContext: STAGE_CONTEXT,
        }),
      ).toBe(false);
    }

    // Cross-tenant recruiter and company admin fail closed
    for (const role of ['RECRUITER', 'COMPANY_ADMIN'] as const) {
      const crossTenantActor = {
        userId: 'user-other-tenant',
        actorRole: role,
        tenantId: OTHER_TENANT_ID,
      };
      expect(isAssignedToApplication(crossTenantActor, STAGE_CONTEXT)).toBe(false);
      expect(
        canPerformEvaluationAction(crossTenantActor, 'VIEW_SCORECARD', {
          tenantId: TENANT_ID,
          stageContext: STAGE_CONTEXT,
        }),
      ).toBe(false);
    }
  });

  it('enforces hiringManagerOverrideAllowed policy toggle, lock state, and blind-mode PII gate', () => {
    const assignedHm = {
      userId: 'hm-assigned-1',
      actorRole: 'HIRING_MANAGER' as const,
      tenantId: TENANT_ID,
    };
    const recruiter = {
      userId: 'rec-1',
      actorRole: 'RECRUITER' as const,
      tenantId: TENANT_ID,
    };

    // Policy toggle blocks HM overrides but NOT Recruiter overrides
    expect(
      canPerformEvaluationAction(assignedHm, 'SUBMIT_OVERRIDE', {
        stageContext: STAGE_CONTEXT,
        hiringManagerOverrideAllowed: false,
      }),
    ).toBe(false);
    expect(
      canPerformEvaluationAction(recruiter, 'SUBMIT_OVERRIDE', {
        stageContext: STAGE_CONTEXT,
        hiringManagerOverrideAllowed: false,
      }),
    ).toBe(true);

    // Locked evaluation blocks ALL overrides
    expect(
      canPerformEvaluationAction(recruiter, 'SUBMIT_OVERRIDE', {
        stageContext: STAGE_CONTEXT,
        isLocked: true,
      }),
    ).toBe(false);

    // Blind-mode PII fails closed unless blindModeEnabled === false OR isUnmaskStageReached === true
    expect(
      canPerformEvaluationAction(recruiter, 'VIEW_UNMASKED_PII', {
        tenantId: TENANT_ID,
        blindModeEnabled: true,
        isUnmaskStageReached: false,
      }),
    ).toBe(false);
    expect(
      canPerformEvaluationAction(recruiter, 'VIEW_UNMASKED_PII', {
        tenantId: TENANT_ID,
        blindModeEnabled: true,
        isUnmaskStageReached: true,
      }),
    ).toBe(true);
    expect(
      canPerformEvaluationAction(recruiter, 'VIEW_UNMASKED_PII', {
        tenantId: TENANT_ID,
        blindModeEnabled: false,
      }),
    ).toBe(true);
    // SUPER_ADMIN audit-only never gets unmasked PII via VIEW_UNMASKED_PII
    expect(
      canPerformEvaluationAction(
        { userId: 'sa-1', actorRole: 'SUPER_ADMIN' },
        'VIEW_UNMASKED_PII',
        { tenantId: TENANT_ID, blindModeEnabled: false },
      ),
    ).toBe(false);
  });

  it('derives accurate RoleCapabilities for all 6 roles', () => {
    expect(deriveRoleCapabilities('CANDIDATE')).toEqual({
      can_view_scorecard: false,
      can_view_questions: false,
      can_edit_questions: false,
      can_override: false,
      can_view_history: false,
      can_rescore: false,
      can_view_unmasked_pii: false,
      is_audit_only: false,
    });

    expect(deriveRoleCapabilities('RECRUITER')).toEqual({
      can_view_scorecard: true,
      can_view_questions: true,
      can_edit_questions: true,
      can_override: true,
      can_view_history: true,
      can_rescore: true,
      can_view_unmasked_pii: false,
      is_audit_only: false,
    });

    expect(deriveRoleCapabilities('HIRING_MANAGER')).toEqual({
      can_view_scorecard: true,
      can_view_questions: true,
      can_edit_questions: true,
      can_override: true,
      can_view_history: true,
      can_rescore: false,
      can_view_unmasked_pii: false,
      is_audit_only: false,
    });

    expect(
      deriveRoleCapabilities('HIRING_MANAGER', { hiringManagerOverrideAllowed: false }),
    ).toMatchObject({ can_override: false });

    expect(deriveRoleCapabilities('INTERVIEWER')).toEqual({
      can_view_scorecard: true,
      can_view_questions: true,
      can_edit_questions: false,
      can_override: false,
      can_view_history: false,
      can_rescore: false,
      can_view_unmasked_pii: false,
      is_audit_only: false,
    });

    expect(deriveRoleCapabilities('COMPANY_ADMIN')).toEqual({
      can_view_scorecard: true,
      can_view_questions: true,
      can_edit_questions: false,
      can_override: true,
      can_view_history: true,
      can_rescore: false,
      can_view_unmasked_pii: false,
      is_audit_only: false,
    });

    expect(deriveRoleCapabilities('SUPER_ADMIN')).toEqual({
      can_view_scorecard: true,
      can_view_questions: false,
      can_edit_questions: false,
      can_override: false,
      can_view_history: true,
      can_rescore: false,
      can_view_unmasked_pii: false,
      is_audit_only: true,
    });
  });
});
