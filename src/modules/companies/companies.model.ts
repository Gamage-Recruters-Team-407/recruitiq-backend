// DEV-05 | companies | model
import { Schema, model, Types, type Document } from "mongoose";
import {
  ACCOUNT_STATUSES,
  COMPANY_SIZES,
  VERIFICATION_STATUSES,
  type AccountStatus,
  type CompanyLocation,
  type CompanySize,
  type CompanySocialLinks,
  type VerificationStatus,
} from "./companies.types";

export interface ICompanyTenant extends Document {
  _id: Types.ObjectId;
  legalName: string;
  registrationNumber: string;
  businessEmail: string;
  domain: string | null;
  verificationStatus: VerificationStatus;
  rejectionReason: string | null;
  verifiedBy: string | null;
  verifiedAt: Date | null;
  accountStatus: AccountStatus;
  statusReason: string | null;
  ownerUserId: string;
  createdAt: Date;
  updatedAt: Date;
}

const companyTenantSchema = new Schema<ICompanyTenant>(
  {
    legalName: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    registrationNumber: {
      type: String,
      required: true,
      trim: true,
      unique: true,
    },
    businessEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      unique: true,
    },
    domain: {
      type: String,
      trim: true,
      lowercase: true,
      default: null,
    },
    verificationStatus: {
      type: String,
      enum: VERIFICATION_STATUSES,
      default: "PENDING",
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: null,
    },
    verifiedBy: {
      type: String,
      default: null,
    },
    verifiedAt: {
      type: Date,
      default: null,
    },
    accountStatus: {
      type: String,
      enum: ACCOUNT_STATUSES,
      default: "ACTIVE",
    },
    statusReason: {
      type: String,
      trim: true,
      default: null,
    },
    ownerUserId: {
      type: String,
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

export interface ICompanyProfile extends Document {
  _id: Types.ObjectId;
  tenantId: Types.ObjectId;
  displayName: string;
  tagline: string;
  description: string;
  industry: string;
  companySize: CompanySize;
  website: string;
  location: CompanyLocation;
  logoUrl: string | null;
  bannerUrl: string | null;
  brandColor: string | null;
  socialLinks: CompanySocialLinks;
  onboardingCompleted: boolean;
  isPublic: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const companyProfileSchema = new Schema<ICompanyProfile>(
  {
    tenantId: {
      type: Schema.Types.ObjectId,
      ref: "CompanyTenant",
      required: true,
      unique: true,
      index: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    tagline: {
      type: String,
      trim: true,
      maxlength: 160,
      default: "",
    },
    description: {
      type: String,
      trim: true,
      maxlength: 3000,
      default: "",
    },
    industry: {
      type: String,
      required: true,
      trim: true,
    },
    companySize: {
      type: String,
      enum: COMPANY_SIZES,
      required: true,
    },
    website: {
      type: String,
      trim: true,
      default: "",
    },
    location: {
      address: { type: String, trim: true, default: "" },
      city: { type: String, trim: true, default: "" },
      country: { type: String, trim: true, default: "" },
    },
    logoUrl: {
      type: String,
      default: null,
    },
    bannerUrl: {
      type: String,
      default: null,
    },
    brandColor: {
      type: String,
      trim: true,
      default: null,
    },
    socialLinks: {
      linkedin: { type: String, trim: true, default: "" },
      twitter: { type: String, trim: true, default: "" },
      facebook: { type: String, trim: true, default: "" },
      github: { type: String, trim: true, default: "" },
    },
    onboardingCompleted: {
      type: Boolean,
      default: false,
    },
    isPublic: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export const CompanyTenant = model<ICompanyTenant>(
  "CompanyTenant",
  companyTenantSchema
);

export const CompanyProfile = model<ICompanyProfile>(
  "CompanyProfile",
  companyProfileSchema
);
