// DEV-08 | cv-management | CVSnapshot database access
import type { ClientSession } from "mongoose";
import { CvDocument, type ICvDocument } from "./cv-management.model";
import { CvSnapshot, type ICvSnapshot } from "./cv-management.snapshot.model";

type NewSnapshot = Omit<ICvSnapshot, "_id" | "createdAt">;

export const cvSnapshotRepository = {
  /** The CV to copy, read inside the caller's transaction when one is given. */
  findCv(cvId: string, userId: string, session?: ClientSession | null): Promise<ICvDocument | null> {
    return CvDocument.findOne({ _id: cvId, userId, status: { $ne: "DELETED" } })
      .session(session ?? null)
      .lean<ICvDocument>()
      .exec();
  },

  findByApplication(applicationId: string, session?: ClientSession | null): Promise<ICvSnapshot | null> {
    return CvSnapshot.findOne({ "source.applicationId": applicationId }).session(session ?? null).lean<ICvSnapshot>().exec();
  },

  async create(data: NewSnapshot, session?: ClientSession | null): Promise<ICvSnapshot> {
    const [doc] = await CvSnapshot.create([data], { session: session ?? undefined });
    return doc.toObject() as ICvSnapshot;
  },

  findById(id: string): Promise<ICvSnapshot | null> {
    return CvSnapshot.findById(id).lean<ICvSnapshot>().exec();
  },

  findOwned(id: string, userId: string): Promise<ICvSnapshot | null> {
    return CvSnapshot.findOne({ _id: id, userId }).lean<ICvSnapshot>().exec();
  },

  /** Newest first. */
  listByCv(cvId: string, userId: string): Promise<ICvSnapshot[]> {
    return CvSnapshot.find({ cvDocumentId: cvId, userId }).sort({ createdAt: -1 }).lean<ICvSnapshot[]>().exec();
  },
};