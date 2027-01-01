// DEV-08 | cv-management | repository (all database access lives here)
import mongoose, { Types } from "mongoose";
import { CvDocument, type ICvDocument } from "./cv-management.model";
import type { ParsedProfile } from "./cv-management.profile";
import type { CvParsingStatus } from "./cv-management.types";

type NewCv = Omit<
  ICvDocument,
  | "_id" | "createdAt" | "updatedAt" | "status" | "parsingStatus" | "confidence" | "errorMessage"
  | "parserModelVersion" | "ocrUsed" | "parsedAt" | "verifiedAt" | "parsedProfile" | "reviewedProfile" | "reviewedFields" | "draftSavedAt"
>;

export const cvRepository = {
  listActiveByUser(userId: string): Promise<ICvDocument[]> {
    return CvDocument.find({ userId, status: "ACTIVE" }).sort({ isPrimary: -1, createdAt: -1 }).lean<ICvDocument[]>().exec();
  },

  /** Active and archived versions (deleted ones are hidden). */
  listByUser(userId: string): Promise<ICvDocument[]> {
    return CvDocument.find({ userId, status: { $in: ["ACTIVE", "ARCHIVED"] } })
      .sort({ isPrimary: -1, createdAt: -1 })
      .lean<ICvDocument[]>()
      .exec();
  },

  /**
   * How many applications use each CV, counted from CVSnapshot (DEV-13 applications).
   * Returns zeros until the CVSnapshot model exists.
   */
  async countApplications(cvIds: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    const Snapshot = mongoose.models.CVSnapshot;
    if (!Snapshot || cvIds.length === 0) return counts;
    const rows: { _id: Types.ObjectId; n: number }[] = await Snapshot.aggregate([
      { $match: { cvDocumentId: { $in: cvIds.map((id) => new Types.ObjectId(id)) }, "source.applicationId": { $ne: null } } },
      { $group: { _id: "$cvDocumentId", n: { $sum: 1 } } },
    ]);
    rows.forEach((r) => counts.set(String(r._id), r.n));
    return counts;
  },

  async rename(id: string, userId: string, versionName: string): Promise<ICvDocument | null> {
    return CvDocument.findOneAndUpdate(
      { _id: id, userId, status: { $in: ["ACTIVE", "ARCHIVED"] } },
      { $set: { versionName } },
      { returnDocument: "after" }
    ).lean<ICvDocument>().exec();
  },

  async setStatus(id: string, userId: string, status: "ACTIVE" | "ARCHIVED" | "DELETED", isPrimary = false): Promise<ICvDocument | null> {
    return CvDocument.findOneAndUpdate({ _id: id, userId }, { $set: { status, isPrimary } }, { returnDocument: "after" })
      .lean<ICvDocument>()
      .exec();
  },

  async setPrimary(id: string, userId: string): Promise<void> {
    await CvDocument.updateOne({ _id: id, userId, status: "ACTIVE" }, { $set: { isPrimary: true } }).exec();
    await CvDocument.updateMany({ userId, _id: { $ne: id }, isPrimary: true }, { $set: { isPrimary: false } }).exec();
  },

  /** Newest active CV other than `exceptId` (used to pick a new primary). */
  findNewestActive(userId: string, exceptId: string): Promise<ICvDocument | null> {
    return CvDocument.findOne({ userId, status: "ACTIVE", _id: { $ne: exceptId } }).sort({ createdAt: -1 }).lean<ICvDocument>().exec();
  },

  countActiveByUser(userId: string): Promise<number> {
    return CvDocument.countDocuments({ userId, status: "ACTIVE" }).exec();
  },

  findActiveDuplicate(userId: string, fileSha256: string): Promise<ICvDocument | null> {
    return CvDocument.findOne({ userId, fileSha256, status: "ACTIVE" }).lean<ICvDocument>().exec();
  },

  findOwned(id: string, userId: string): Promise<ICvDocument | null> {
    return CvDocument.findOne({ _id: id, userId, status: { $ne: "DELETED" } }).lean<ICvDocument>().exec();
  },

  async create(data: NewCv): Promise<ICvDocument> {
    const doc = await CvDocument.create({ ...data, status: "ACTIVE", parsingStatus: "QUEUED" });
    return doc.toObject() as ICvDocument;
  },

  /** Only one primary CV per candidate. */
  async clearOtherPrimary(userId: string, keepId: string): Promise<void> {
    await CvDocument.updateMany({ userId, _id: { $ne: keepId }, isPrimary: true }, { $set: { isPrimary: false } }).exec();
  },

  async setParsing(
    id: string,
    patch: { parsingStatus: CvParsingStatus; confidence?: number | null; errorMessage?: string | null; parsedAt?: Date | null; parsedProfile?: ParsedProfile | null; parserModelVersion?: string | null }
  ): Promise<void> {
    await CvDocument.updateOne({ _id: id }, { $set: patch }).exec();
  },

  async saveDraft(id: string, userId: string, profile: ParsedProfile, reviewedFields: string[]): Promise<ICvDocument | null> {
    return CvDocument.findOneAndUpdate(
      { _id: id, userId, status: "ACTIVE" },
      { $set: { reviewedProfile: profile, reviewedFields, draftSavedAt: new Date() } },
      { returnDocument: "after" }
    ).lean<ICvDocument>().exec();
  },

  async markVerified(id: string, userId: string, profile: ParsedProfile, reviewedFields: string[]): Promise<ICvDocument | null> {
    const now = new Date();
    return CvDocument.findOneAndUpdate(
      { _id: id, userId, status: "ACTIVE" },
      { $set: { reviewedProfile: profile, reviewedFields, draftSavedAt: now, verifiedAt: now, parsingStatus: "VERIFIED" } },
      { returnDocument: "after" }
    ).lean<ICvDocument>().exec();
  },
};