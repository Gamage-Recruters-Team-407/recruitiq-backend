// DEV-06 | departments | service
import { AppError } from '../../utils/errors';
import { DepartmentsRepository } from './departments.repository';
import {
  CreateDepartmentInput,
  DepartmentListQuery,
  IDepartment,
  UpdateDepartmentInput,
} from './departments.types';

export class DepartmentsService {
  constructor(private readonly repository = new DepartmentsRepository()) {}

  async createDepartment(input: CreateDepartmentInput): Promise<IDepartment> {
    const existing = await this.repository.findByCompanyAndCode(input.companyId, input.code);
    if (existing) {
      throw new AppError(
        `Department with code "${input.code}" already exists for this company`,
        409,
        'DEPARTMENT_CODE_EXISTS'
      );
    }

    return this.repository.create(input);
  }

  async listDepartments(query: DepartmentListQuery): Promise<IDepartment[]> {
    return this.repository.findAll(query);
  }

  async getDepartmentById(id: string): Promise<IDepartment> {
    const department = await this.repository.findById(id);
    if (!department) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    return department;
  }

  async updateDepartment(id: string, input: UpdateDepartmentInput): Promise<IDepartment> {
    const existing = await this.getDepartmentById(id);

    if (input.code && input.code !== existing.code) {
      const duplicate = await this.repository.findByCompanyAndCode(
        existing.companyId,
        input.code
      );
      if (duplicate) {
        throw new AppError(
          `Department with code "${input.code}" already exists for this company`,
          409,
          'DEPARTMENT_CODE_EXISTS'
        );
      }
    }

    const updated = await this.repository.updateById(id, input);
    if (!updated) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
    return updated;
  }

  async deleteDepartment(id: string): Promise<void> {
    const deleted = await this.repository.deleteById(id);
    if (!deleted) {
      throw new AppError('Department not found', 404, 'DEPARTMENT_NOT_FOUND');
    }
  }
}
