// DEV-10 | skill-taxonomy | repository
// This file defines the MongoDB models. Database queries will be added here later.
import { randomUUID } from 'crypto';
import mongoose, { Document, Model, Schema } from 'mongoose';
import {
  CreateProposalInput,
  CreateRelationInput,
  CreateSkillInput,
  ListProposalsFilter,
  ListSkillsFilter,
  PROPOSAL_SOURCES,
  PROPOSAL_STATUSES,
  ProficiencyCriteria,
  ProposalSource,
  ProposalStatus,
  SKILL_CATEGORIES,
  SKILL_RELATION_TYPES,
  SKILL_STATUSES,
  SkillHistoryItem,
  SkillCategory,
  SkillRelationType,
  SkillStatus,
} from './skill-taxonomy.types';

// =====================================================
// 1. MasterSkillTaxonomy - the official skill dictionary
// =====================================================

// Interface: tells TypeScript which fields a skill has
export interface MasterSkillDocument extends Document {
  skillId: string;
  name: string;
  normalizedName: string;
  category: SkillCategory;
  domain: string;
  description?: string;
  proficiencyCriteria?: ProficiencyCriteria;
  learningTopicTags: string[];
  status: SkillStatus;
  version: number;
  history?: SkillHistoryItem[];
  createdAt: Date;
  updatedAt: Date;
}

// Small schema stored inside a skill, so it does not need its own _id
const ProficiencyCriteriaSchema = new Schema<ProficiencyCriteria>(
  {
    beginner: { type: String, trim: true },
    intermediate: { type: String, trim: true },
    advanced: { type: String, trim: true },
    expert: { type: String, trim: true },
  },
  { _id: false }
);

// Old versions of a skill, so past match results can still be explained (FR-ADM-003)
const SkillHistorySchema = new Schema<SkillHistoryItem>(
  {
    version: { type: Number, required: true },
    name: { type: String, required: true },
    category: { type: String, required: true },
    domain: { type: String, required: true },
    description: { type: String },
    proficiencyCriteria: { type: ProficiencyCriteriaSchema },
    learningTopicTags: [{ type: String }],
    status: { type: String, required: true },
    replacedAt: { type: Date, required: true },
  },
  { _id: false }
);

// Schema: tells MongoDB/Mongoose the rules for each field
const MasterSkillSchema = new Schema<MasterSkillDocument>(
  {
    // Official skill ID (UUID). Other modules must save this value.
    skillId: {
      type: String,
      required: true,
      unique: true,
      immutable: true, // cannot be changed after creation
      default: () => randomUUID(), // created automatically
    },
    // Name shown to users, e.g. "Kubernetes"
    name: { type: String, required: true, trim: true },
    // Lowercase version used for searching, e.g. "kubernetes"
    normalizedName: { type: String, required: true, unique: true },
    // enum: only the listed categories are accepted
    category: { type: String, required: true, enum: SKILL_CATEGORIES },
    // Wider area of the skill, e.g. "Web Development"
    domain: { type: String, required: true, trim: true },
    description: { type: String, trim: true },
    proficiencyCriteria: { type: ProficiencyCriteriaSchema },
    // Topics used for learning recommendations
    learningTopicTags: [{ type: String, trim: true }],
    status: { type: String, required: true, enum: SKILL_STATUSES, default: 'ACTIVE' },
    // Goes up when the skill is changed (FR-ADM-003 versioning)
    version: { type: Number, required: true, min: 1, default: 1 },
    // select: false = not loaded in normal queries, to keep them fast
    history: { type: [SkillHistorySchema], select: false },
  },
  { timestamps: true } // adds createdAt and updatedAt automatically
);

// Index: makes listing by status and category faster
MasterSkillSchema.index({ status: 1, category: 1, name: 1 });

// Reuse the model if it already exists, otherwise create it
export const MasterSkillModel: Model<MasterSkillDocument> =
  mongoose.models.MasterSkillTaxonomy ||
  mongoose.model<MasterSkillDocument>('MasterSkillTaxonomy', MasterSkillSchema);

// =====================================================
// 2. SkillSynonymAlias - other names for a skill
// Example: "K8s" -> Kubernetes
// =====================================================
export interface SkillAliasDocument extends Document {
  skillId: string;
  aliasText: string;
  normalizedAlias: string;
  createdAt: Date;
  updatedAt: Date;
}

const SkillAliasSchema = new Schema<SkillAliasDocument>(
  {
    // The official skill this alias belongs to
    skillId: { type: String, required: true, index: true },
    // Alias as written, e.g. "K8s"
    aliasText: { type: String, required: true, trim: true },
    // Lowercase version, e.g. "k8s"
    // unique: one alias can belong to only one skill
    normalizedAlias: { type: String, required: true, unique: true },
  },
  { timestamps: true }
);

export const SkillAliasModel: Model<SkillAliasDocument> =
  mongoose.models.SkillSynonymAlias ||
  mongoose.model<SkillAliasDocument>('SkillSynonymAlias', SkillAliasSchema);

// =====================================================
// 3. SkillOntologyRelation - link between two skills
// Example: PostgreSQL <-> MySQL, weight 0.8
// =====================================================
export interface SkillRelationDocument extends Document {
  sourceSkillId: string;
  targetSkillId: string;
  relationType: SkillRelationType;
  proximityWeight: number;
  createdAt: Date;
  updatedAt: Date;
}

const SkillRelationSchema = new Schema<SkillRelationDocument>(
  {
    // For PARENT_CHILD: source = parent, target = child
    sourceSkillId: { type: String, required: true },
    targetSkillId: { type: String, required: true, index: true },
    relationType: { type: String, required: true, enum: SKILL_RELATION_TYPES },
    // How similar they are: 0 = not similar, 1 = same (SRS 19.6)
    proximityWeight: { type: Number, required: true, min: 0, max: 1 },
  },
  { timestamps: true }
);

// The same source -> target link cannot be saved twice
SkillRelationSchema.index({ sourceSkillId: 1, targetSkillId: 1 }, { unique: true });

export const SkillRelationModel: Model<SkillRelationDocument> =
  mongoose.models.SkillOntologyRelation ||
  mongoose.model<SkillRelationDocument>('SkillOntologyRelation', SkillRelationSchema);

// =====================================================
// 4. UnmappedSkillProposal - unknown skills waiting for Super Admin review
// =====================================================
export interface SkillProposalDocument extends Document {
  proposedName: string;
  normalizedName: string;
  source: ProposalSource;
  tenantId?: string;
  proposedBy?: string;
  status: ProposalStatus;
  resolvedSkillId?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const SkillProposalSchema = new Schema<SkillProposalDocument>(
  {
    // Skill name as submitted
    proposedName: { type: String, required: true, trim: true },
    // Lowercase version, used to find duplicates
    normalizedName: { type: String, required: true, index: true },
    source: { type: String, required: true, enum: PROPOSAL_SOURCES },
    // Company and user who proposed it (empty when AI found it)
    tenantId: { type: String, index: true },
    proposedBy: { type: String },
    // Every new proposal starts as PENDING
    status: { type: String, required: true, enum: PROPOSAL_STATUSES, default: 'PENDING' },
    // APPROVED: the new skill's ID / MERGED: the existing skill's ID
    resolvedSkillId: { type: String },
    // Super Admin who made the decision, and when
    reviewedBy: { type: String },
    reviewedAt: { type: Date },
  },
  { timestamps: true }
);

// Makes the review queue faster: filter by status, newest first
SkillProposalSchema.index({ status: 1, createdAt: -1 });

export const SkillProposalModel: Model<SkillProposalDocument> =
  mongoose.models.UnmappedSkillProposal ||
  mongoose.model<SkillProposalDocument>('UnmappedSkillProposal', SkillProposalSchema);

  
// =====================================================
// Database queries
// =====================================================
export class SkillTaxonomyRepository {
  // Returns one page of skills, and the total number of matching skills
  async findSkills(filter: ListSkillsFilter) {
    const query: Record<string, unknown> = { status: filter.status };
    if (filter.category) query.category = filter.category;

    // Page 1 skips 0 skills, page 2 skips the first 20, and so on
    const skip = (filter.page - 1) * filter.limit;

    // Promise.all runs both queries at the same time
    const [items, total] = await Promise.all([
      MasterSkillModel.find(query)
        .sort({ normalizedName: 1 }) // A to Z
        .skip(skip)
        .limit(filter.limit)
        .exec(),
      MasterSkillModel.countDocuments(query).exec(),
    ]);

    return { items, total };
  }

  // Saves a new skill. skillId, status and version are added by the schema defaults.
  async createSkill(input: CreateSkillInput, normalizedName: string) {
    return MasterSkillModel.create({ ...input, normalizedName });
  }

  // Returns one page of proposals, newest first
  async findProposals(filter: ListProposalsFilter) {
    const query: Record<string, unknown> = { status: filter.status };
    if (filter.source) query.source = filter.source;

    const [items, total] = await Promise.all([
      SkillProposalModel.find(query)
        .sort({ createdAt: -1 })
        .skip((filter.page - 1) * filter.limit)
        .limit(filter.limit)
        .exec(),
      SkillProposalModel.countDocuments(query).exec(),
    ]);

    return { items, total };
  }

  // Finds one proposal. Returns null if the ID format is wrong.
  async findProposalById(proposalId: string) {
    if (!mongoose.isValidObjectId(proposalId)) return null;
    return SkillProposalModel.findById(proposalId).exec();
  }

  // Saves the Super Admin decision, only if the proposal is still PENDING
  async saveReview(
    proposalId: string,
    review: { status: ProposalStatus; resolvedSkillId?: string; reviewedBy?: string }
  ) {
    return SkillProposalModel.findOneAndUpdate(
      { _id: proposalId, status: 'PENDING' },
      { $set: { ...review, reviewedAt: new Date() } },
      { returnDocument: 'after', runValidators: true }
    ).exec();
  }

  // Finds a proposal with the same name that is still waiting for review
  async findPendingProposal(normalizedName: string) {
    return SkillProposalModel.findOne({ normalizedName, status: 'PENDING' }).exec();
  }

  // Saves a new proposal. status starts as PENDING (schema default).
  async createProposal(input: CreateProposalInput, normalizedName: string) {
    return SkillProposalModel.create({ ...input, normalizedName });
  }

  // Finds a link between two skills, in either direction
  async findRelationBetween(skillIdA: string, skillIdB: string) {
    return SkillRelationModel.findOne({
      $or: [
        { sourceSkillId: skillIdA, targetSkillId: skillIdB },
        { sourceSkillId: skillIdB, targetSkillId: skillIdA },
      ],
    }).exec();
  }

  // Finds all links of a skill, strongest first
  async findRelationsOfSkill(skillId: string) {
    return SkillRelationModel.find({
      $or: [{ sourceSkillId: skillId }, { targetSkillId: skillId }],
    })
      .sort({ proximityWeight: -1 })
      .exec();
  }

  // Finds active skills by their IDs
  async findActiveSkillsByIds(skillIds: string[]) {
    return MasterSkillModel.find({ skillId: { $in: skillIds }, status: 'ACTIVE' }).exec();
  }

  // Saves a new link between two skills
  async createRelation(sourceSkillId: string, input: CreateRelationInput) {
    return SkillRelationModel.create({ sourceSkillId, ...input });
  }

  // Finds one skill by its normalized name (active or archived)
  async findSkillByName(normalizedName: string) {
    return MasterSkillModel.findOne({ normalizedName }).exec();
  }

  // Saves a new alias for a skill
  async createAlias(skillId: string, aliasText: string, normalizedAlias: string) {
    return SkillAliasModel.create({ skillId, aliasText, normalizedAlias });
  }

  // Finds one skill by its official ID (active or archived)
  async findSkillById(skillId: string) {
    return MasterSkillModel.findOne({ skillId }).exec();
  }

  // Updates a skill, increases its version, and keeps the old definition.
  // Returns null if someone else changed the skill at the same time.
  async updateSkill(current: MasterSkillDocument, changes: Record<string, unknown>) {
    const oldDefinition: SkillHistoryItem = {
      version: current.version,
      name: current.name,
      category: current.category,
      domain: current.domain,
      description: current.description,
      proficiencyCriteria: current.proficiencyCriteria,
      learningTopicTags: current.learningTopicTags,
      status: current.status,
      replacedAt: new Date(),
    };

    return MasterSkillModel.findOneAndUpdate(
      { skillId: current.skillId, version: current.version }, // find this exact version
      {
        $set: changes, // new values
        $inc: { version: 1 }, // version + 1
        $push: { history: oldDefinition }, // keep the old values
      },
      { returnDocument: 'after', runValidators: true } // return the updated skill
    ).exec();
  }

  // Returns all aliases of the given skills in one query
  async findAliasesBySkillIds(skillIds: string[]) {
    return SkillAliasModel.find({ skillId: { $in: skillIds } })
      .sort({ normalizedAlias: 1 })
      .exec();
  }

  // Finds aliases that are exactly equal to one of the texts
  async findAliasesByExactText(texts: string[]) {
    return SkillAliasModel.find({ normalizedAlias: { $in: texts } }).exec();
  }

  // Finds active skills with exactly the same name, or by skill ID
  async findActiveSkillsByExactText(texts: string[], aliasSkillIds: string[]) {
    return MasterSkillModel.find({
      status: 'ACTIVE',
      $or: [{ normalizedName: { $in: texts } }, { skillId: { $in: aliasSkillIds } }],
    }).exec();
  }

  // Builds a "contains this text" pattern for MongoDB.
  // The replace() adds "\" before symbols like + and . so "C++" is searched as plain text.
  private containsPattern(text: string): RegExp {
    return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  }

  // Finds aliases that contain the text, e.g. "k8" -> "k8s"
  async findAliasesByText(text: string) {
    return SkillAliasModel.find({ normalizedAlias: this.containsPattern(text) }).exec();
  }

  // Finds active skills by name, or by the skill IDs found through aliases
  async findActiveSkillsByText(text: string, aliasSkillIds: string[]) {
    return MasterSkillModel.find({
      status: 'ACTIVE',
      $or: [{ normalizedName: this.containsPattern(text) }, { skillId: { $in: aliasSkillIds } }],
    }).exec();
  }
}