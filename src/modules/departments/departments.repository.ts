// DEV-06 | departments | repository
import mongoose, { Document, Schema } from 'mongoose';
import {
  CreateDepartmentInput,
  DepartmentListQuery,
  IDepartment,
  UpdateDepartmentInput,
} from './departments.types';

interface DepartmentDocument extends Document {
  companyId: string;
  name: string;
  code: string;
  description?: string;
  headUserId?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const departmentSchema = new Schema<DepartmentDocument>(
  {
    companyId: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true },
    code: { type: String, required: true, trim: true, uppercase: true },
    description: { type: String, trim: true },
    headUserId: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

departmentSchema.index({ companyId: 1, code: 1 }, { unique: true });

export const DepartmentModel =
  mongoose.models.Department ||
  mongoose.model<DepartmentDocument>('Department', departmentSchema);

function toDepartment(doc: DepartmentDocument): IDepartment {
  return {
    id: String(doc._id),
    companyId: doc.companyId,
    name: doc.name,
    code: doc.code,
    description: doc.description,
    headUserId: doc.headUserId,
    isActive: doc.isActive,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export class DepartmentsRepository {
  async create(input: CreateDepartmentInput): Promise<IDepartment> {
    const created = await DepartmentModel.create(input);
    return toDepartment(created);
  }

  async findAll(query: DepartmentListQuery = {}): Promise<IDepartment[]> {
    const filter: Record<string, unknown> = {};
    if (query.companyId) filter.companyId = query.companyId;
    if (typeof query.isActive === 'boolean') filter.isActive = query.isActive;
    if (query.search) {
      filter.$or = [
        { name: { $regex: query.search, $options: 'i' } },
        { code: { $regex: query.search, $options: 'i' } },
      ];
    }

    const docs = await DepartmentModel.find(filter).sort({ createdAt: -1 });
    return docs.map(toDepartment);
  }

  async findById(id: string): Promise<IDepartment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await DepartmentModel.findById(id);
    return doc ? toDepartment(doc) : null;
  }

  async findByCompanyAndCode(companyId: string, code: string): Promise<IDepartment | null> {
    const doc = await DepartmentModel.findOne({ companyId, code: code.toUpperCase() });
    return doc ? toDepartment(doc) : null;
  }

  async updateById(id: string, input: UpdateDepartmentInput): Promise<IDepartment | null> {
    if (!mongoose.Types.ObjectId.isValid(id)) return null;
    const doc = await DepartmentModel.findByIdAndUpdate(id, input, {
      new: true,
      runValidators: true,
    });
    return doc ? toDepartment(doc) : null;
  }

  async deleteById(id: string): Promise<boolean> {
    if (!mongoose.Types.ObjectId.isValid(id)) return false;
    const deleted = await DepartmentModel.findByIdAndDelete(id);
    return Boolean(deleted);
  }
}
