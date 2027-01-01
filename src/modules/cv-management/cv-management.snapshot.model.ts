// DEV-08 | cv-management | CVSnapshot model (SRS FR-CND-006)
// A locked copy of a CV, made when the CV is sent with a job application (DEV-13)
// or added by a recruiter (bulk ingestion). It is never changed after it is created,
// so employers and AI matching (DEV-15) always see exactly what was sent.
import { Schema, model, type ClientSession, type Types } from "mongoose";
import { CV_FILE_TYPES, type CvFileType } from "./cv-management.types";
import type { ParsedProfile } from "./cv-management.profile";

export const CV_SNAPSHOT_SOURCES = ["APPLICATION", "BULK_INGESTION"] as const;
export type CvSnapshotSource = (typeof CV_SNAPSHOT_SOURCES)[number];

export interface ICvSnapshot {
  _id: Types.ObjectId;
  // Ownership (same values as the CV it was copied from)
  userId: string; // DEV-04 user id (req.user.id)
  candidateId: string | null; // DEV-07 CandidateProfile id, null until that module exists
  tenantScopeId: string | null; // null = self-registered candidate

  // Which CV version it was copied from
  cvDocumentId: Types.ObjectId;
  versionName: string;

  // Its own copy of the encrypted file (storageKey is never sent to the frontend)
  file: {
    storageKey: string;
    iv: string;
    authTag: string;
    fileSha256: string;
    originalFileName: string;
    mimeType: string;
    fileType: CvFileType;
    fileSize: number;
  };

  // The verified profile at the moment it was sent
  parsedProfile: ParsedProfile;
  verifiedAt: Date;

  // Why it was created
  source: {
    type: CvSnapshotSource;
    applicationId: Types.ObjectId | null; // DEV-13 JobApplication _id
  };

  createdAt: Date;
}

const cvSnapshotSchema = new Schema<ICvSnapshot>(
  {
    userId: { type: String, required: true, index: true },
    candidateId: { type: String, default: null, index: true },
    tenantScopeId: { type: String, default: null },

    cvDocumentId: { type: Schema.Types.ObjectId, ref: "CVDocument", required: true, index: true },
    versionName: { type: String, required: true },

    file: {
      storageKey: { type: String, required: true },
      iv: { type: String, required: true },
      authTag: { type: String, required: true },
      fileSha256: { type: String, required: true },
      originalFileName: { type: String, required: true },
      mimeType: { type: String, required: true },
      fileType: { type: String, enum: CV_FILE_TYPES, required: true },
      fileSize: { type: Number, required: true },
    },

    parsedProfile: { type: Schema.Types.Mixed, required: true },
    verifiedAt: { type: Date, required: true },

    source: {
      type: { type: String, enum: CV_SNAPSHOT_SOURCES, required: true },
      applicationId: { type: Schema.Types.ObjectId, ref: "JobApplication", default: null },
    },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: "cv_snapshots" }
);

// One snapshot per application
cvSnapshotSchema.index({ "source.applicationId": 1 }, { unique: true, partialFilterExpression: { "source.applicationId": { $type: "objectId" } } });
cvSnapshotSchema.index({ cvDocumentId: 1, createdAt: -1 });

// Snapshots are read-only once created
function blockChange(): never {
  throw new Error("CVSnapshot records can't be changed after they are created");
}
cvSnapshotSchema.pre(["updateOne", "updateMany", "findOneAndUpdate", "findOneAndReplace", "replaceOne"], blockChange);
cvSnapshotSchema.pre("save", function () {
  if (!this.isNew) blockChange();
});

export const CvSnapshot = model<ICvSnapshot>("CVSnapshot", cvSnapshotSchema);
export type { ClientSession };