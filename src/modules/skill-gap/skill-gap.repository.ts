import type { UpdateWithAggregationPipeline } from 'mongoose';
import {
  SkillGapReportModel,
  type NewSkillGapReportInput,
  type SkillGapReportRecord,
  type SkillGapStoredCorrection,
} from './skill-gap.model';

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

export class SkillGapReportRepository {
  findByIdempotencyKey(
    tenantId: string,
    idempotencyKey: string,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOne({
      tenantId,
      idempotencyKey,
      isErased: false,
    })
      .lean()
      .exec();
  }

  async upsertReport(input: NewSkillGapReportInput): Promise<SkillGapReportRecord> {
    const filter = {
      tenantId: input.tenantId,
      idempotencyKey: input.idempotencyKey,
    };
    const insertOnly = {
      ...input,
      isOutdated: false,
      isErased: false,
      erasedAt: null,
      corrections: [],
    };

    try {
      const report = await SkillGapReportModel.findOneAndUpdate(
        filter,
        { $setOnInsert: insertOnly },
        {
          upsert: true,
          returnDocument: 'after',
          runValidators: true,
          setDefaultsOnInsert: true,
        },
      )
        .lean()
        .exec();

      if (!report) {
        throw new Error('Skill gap report upsert returned no document');
      }

      return report;
    } catch (error) {
      if (!isDuplicateKeyError(error)) {
        throw error;
      }

      const existing = await SkillGapReportModel.findOne(filter).lean().exec();
      if (!existing) {
        throw error;
      }

      return existing;
    }
  }

  findByIdForTenant(
    tenantId: string,
    reportId: string,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOne({
      _id: reportId,
      tenantId,
      candidateId: { $ne: null },
      isErased: false,
    })
      .lean()
      .exec();
  }

  findByIdForCandidate(
    candidateId: string,
    reportId: string,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOne({
      _id: reportId,
      candidateId,
      isErased: false,
    })
      .lean()
      .exec();
  }

  findByApplicationForTenant(
    tenantId: string,
    applicationId: string,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOne({
      tenantId,
      applicationId,
      candidateId: { $ne: null },
      isErased: false,
    })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  findLatestForCandidate(
    tenantId: string,
    candidateId: string,
    jobId?: string,
  ): Promise<SkillGapReportRecord | null> {
    const filter = {
      tenantId,
      candidateId,
      isErased: false,
      ...(jobId ? { jobId } : {}),
    };

    return SkillGapReportModel.findOne(filter)
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  findLatestForCandidateAcrossTenants(
    candidateId: string,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOne({
      candidateId,
      candidateVisibleAt: { $ne: null },
      isErased: false,
    })
      .sort({ createdAt: -1 })
      .lean()
      .exec();
  }

  async markOutdatedReports(
    tenantId: string,
    jobId: string,
    currentRequirementVersion: string,
  ): Promise<number> {
    const result = await SkillGapReportModel.updateMany(
      {
        tenantId,
        jobId,
        requirementVersion: { $ne: currentRequirementVersion },
        isErased: false,
        isOutdated: false,
      },
      { $set: { isOutdated: true } },
      { runValidators: true },
    ).exec();

    return result.modifiedCount;
  }

  appendCorrection(
    tenantId: string,
    reportId: string,
    correction: SkillGapStoredCorrection,
  ): Promise<SkillGapReportRecord | null> {
    return SkillGapReportModel.findOneAndUpdate(
      {
        _id: reportId,
        tenantId,
        isErased: false,
      },
      { $push: { corrections: correction } },
      { returnDocument: 'after', runValidators: true },
    )
      .lean()
      .exec();
  }

  applyCorrection(
    tenantId: string,
    reportId: string,
    itemSkillName: string,
    field: SkillGapStoredCorrection['field'],
    expectedPreviousValue: string | null,
    correction: SkillGapStoredCorrection,
  ): Promise<SkillGapReportRecord | null> {
    const itemFilter = {
      skillName: itemSkillName,
      [field]: expectedPreviousValue,
    };

    return SkillGapReportModel.findOneAndUpdate(
      {
        _id: reportId,
        tenantId,
        isErased: false,
        items: { $elemMatch: itemFilter },
      },
      {
        $set: { [`items.$[item].${field}`]: correction.correctedValue },
        $push: { corrections: correction },
      },
      {
        arrayFilters: [{ 'item.skillName': itemSkillName, [`item.${field}`]: expectedPreviousValue }],
        returnDocument: 'after',
        runValidators: true,
      },
    )
      .lean()
      .exec();
  }

  async eraseCandidateData(
    tenantId: string,
    candidateId: string,
    erasedAt: Date,
  ): Promise<number> {
    const pipeline: UpdateWithAggregationPipeline = [
      {
        $set: {
          candidateId: null,
          applicationId: null,
          idempotencyKey: { $concat: ['erased:', { $toString: '$_id' }] },
          readinessScore: null,
          readinessTier: null,
          mandatoryCoveragePct: null,
          preferredCoveragePct: null,
          candidateVisibleAt: null,
          items: [],
          corrections: {
            $map: {
              input: { $ifNull: ['$corrections', []] },
              as: 'correction',
              in: {
                correctionId: '$$correction.correctionId',
                itemSkillName: null,
                field: '$$correction.field',
                previousValue: null,
                correctedValue: null,
                source: '$$correction.source',
                reviewerId: '$$correction.reviewerId',
                correctedAt: '$$correction.correctedAt',
              },
            },
          },
          isErased: true,
          erasedAt,
          updatedAt: erasedAt,
        },
      },
    ];

    const result = await SkillGapReportModel.updateMany(
      { tenantId, candidateId, isErased: false },
      pipeline,
    ).exec();

    return result.modifiedCount;
  }
}
