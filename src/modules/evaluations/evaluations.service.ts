// DEV-16 | evaluations | service
// Config-aligned override reason codes (matching ai-service/.../config/reason_codes.yaml)
// plus Phase 1 service entrypoints ready for Phases 2-5 repository & AI client wiring.
import type { ReasonCodesResponse } from './evaluations.types';

const OVERRIDE_REASON_CODES_CATALOG: ReasonCodesResponse = {
  version: '1.0.0',
  items: [
    {
      code: 'DOMAIN_NUANCE_MISSED_BY_AI',
      label: 'Domain nuance missed by AI',
      description:
        'Candidate holds relevant industry or technical domain depth that automated matching did not fully capture.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'PORTFOLIO_STRONGER_THAN_CV',
      label: 'Portfolio / GitHub stronger than CV',
      description:
        'External work samples, repositories, or portfolio artifacts demonstrate stronger capability than the resume text.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'CV_OVERSTATED_ACTUAL_SKILL',
      label: 'CV overstated actual skill',
      description:
        'Screening review or supporting evidence indicates actual proficiency is lower than keyword presence suggests.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'NON_STANDARD_CAREER_PATH',
      label: 'Non-standard career path',
      description:
        'Career trajectory, entrepreneurship, or cross-functional transition provides strong fit despite unconventional progression.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'SCREENING_CALL_CLARIFICATION',
      label: 'Clarified during screening call',
      description:
        'Initial recruiter screening call resolved factual ambiguities or verified competencies absent from the CV.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'TRANSFERABLE_EXPERIENCE_RELEVANT',
      label: 'Transferable experience relevant',
      description:
        'Adjacent tools, platforms, or methodologies transfer cleanly to the target requisition.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'INTERNAL_REFERRAL_CONTEXT',
      label: 'Verified referral or work-sample context',
      description:
        'Structured internal feedback or pre-screening assessment provided additional objective fit signal.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'OCR_OR_PARSING_DEFECT',
      label: 'CV formatting or OCR parsing defect',
      description:
        'Complex layout or OCR extraction artifacts caused under-representation of candidate qualifications.',
      requires_commentary: false,
      active: true,
    },
    {
      code: 'OTHER_DOCUMENTED_RATIONALE',
      label: 'Other documented rationale',
      description:
        'Objective hiring rationale outside standard categories; written commentary is mandatory.',
      requires_commentary: true,
      active: true,
    },
  ],
};

export class EvaluationsService {
  /**
   * Returns active config-driven override reason codes so the frontend never hard-codes them.
   */
  getReasonCodes(): ReasonCodesResponse {
    return {
      version: OVERRIDE_REASON_CODES_CATALOG.version,
      items: OVERRIDE_REASON_CODES_CATALOG.items.map((item) => ({ ...item })),
    };
  }
}

export const evaluationsService = new EvaluationsService();
