// DEV-06 | team-members | repository
import mongoose, { Document, Schema } from 'mongoose';
import {
  CreateTeamMemberInput,
  ITeamMember,
  TeamMemberListQuery,
  TeamMemberRole,
  TeamMemberStatus,
  UpdateTeamMemberInput,
} from './team-members.types';

interface TeamMemberDocument extends Document {
  companyId: string;
  departmentId?: string;
  userId?: string;
  name: string;
  email: string;
  role: TeamMemberRole;
  status: TeamMemberStatus;
  invitedBy?: string;
  createdAt: Date;
  updatedAt: Date;
}

const teamMemberSchema = new Schema<TeamMemberDocument>(
  {
    companyId: { type: String, required: true, index: true },
    departmentId: { type: String, trim: true, index: true },
    userId: { type: String, trim: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, trim: true, lowercase: true },
    role: {
      type: String,
      enum: ['ADMIN', 'HR_MANAGER', 'HIRING_MANAGER', 'INTERVIEWER', 'RECRUITER'],
      required: true,
    },
    status: {
      type: String,
      enum: ['INVITED', 'ACTIVE', 'INACTIVE'],
      default: 'INVITED',
    },
    invitedBy: { type: String, trim: true },
  },
  { timestamps: true }
);

teamMemberSchema.index({ companyId: 1, email: 1 }, { unique: true });

export const TeamMemberModel =
  mongoose.models.TeamMember ||
  mongoose.model<TeamMemberDocument>('TeamMember', teamMemberSchema);

function toTeamMember(doc: TeamMemberDocument): ITeamMember {
  return {
    id: String(doc._id),
    companyId: doc.companyId,
    departmentId: doc.departmentId,
    userId: doc.userId,
    name: doc.name,
    email: doc.email,
    role: doc.role,
    status: doc.status,
    invitedBy: doc.invitedBy,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class TeamMembersRepository {
  async create(input: CreateTeamMemberInput): Promise<ITeamMember> {
    const created = await TeamMemberModel.create(input);
    return toTeamMember(created);
  }

  async findAll(query: TeamMemberListQuery = {}): Promise<ITeamMember[]> {
    const filter: Record<string, unknown> = {};
    if (query.companyId) filter.companyId = query.companyId;
    if (query.departmentId) filter.departmentId = query.departmentId;
    if (query.role) filter.role = query.role;
    if (query.status) filter.status = query.status;
    if (query.search) {
      filter.$or = [
        { name: { $regex: query.search, $options: 'i' } },
        { email: { $regex: query.search, $options: 'i' } },
      ];
    }

    const docs = await TeamMemberModel.find(filter).sort({ createdAt: -1 });
    return docs.map(toTeamMember);
  }

  async findById(id: string): Promise<ITeamMember | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await TeamMemberModel.findById(id);
    return doc ? toTeamMember(doc) : null;
  }

  async findByCompanyAndEmail(companyId: string, email: string): Promise<ITeamMember | null> {
    const doc = await TeamMemberModel.findOne({ companyId, email: email.toLowerCase() });
    return doc ? toTeamMember(doc) : null;
  }

  async countActiveAdmins(companyId: string): Promise<number> {
    return TeamMemberModel.countDocuments({
      companyId,
      role: 'ADMIN',
      status: 'ACTIVE',
    });
  }

  async updateById(id: string, input: UpdateTeamMemberInput): Promise<ITeamMember | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await TeamMemberModel.findByIdAndUpdate(id, input, {
      new: true,
      runValidators: true,
    });
    return doc ? toTeamMember(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const deleted = await TeamMemberModel.findByIdAndDelete(id);
    return Boolean(deleted);
  }
}
