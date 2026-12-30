// DEV-05 | administration | model
import { Schema, model, Types, type Document } from "mongoose";

export interface IPlatformConfig extends Document {
  _id: Types.ObjectId;
  singletonKey: string;
  maxJobPostsPerCompany: number;
  maxCvFileSizeMB: number;
  maxBulkCvUploadCount: number;
  allowedCvFileTypes: string[];
  requireCompanyVerification: boolean;
  maintenanceMode: boolean;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const platformConfigSchema = new Schema<IPlatformConfig>(
  {
    singletonKey: {
      type: String,
      default: "GLOBAL_CONFIG",
      unique: true,
      immutable: true,
    },
    maxJobPostsPerCompany: {
      type: Number,
      default: 50,
      min: 1,
      max: 10000,
    },
    maxCvFileSizeMB: {
      type: Number,
      default: 10,
      min: 1,
      max: 50,
    },
    maxBulkCvUploadCount: {
      type: Number,
      default: 100,
      min: 1,
      max: 1000,
    },
    allowedCvFileTypes: {
      type: [String],
      default: ["pdf", "docx"],
    },
    requireCompanyVerification: {
      type: Boolean,
      default: true,
    },
    maintenanceMode: {
      type: Boolean,
      default: false,
    },
    updatedBy: {
      type: String,
      default: null,
    },
  },
  { timestamps: true }
);

export const PlatformConfig = model<IPlatformConfig>(
  "PlatformConfig",
  platformConfigSchema
);
