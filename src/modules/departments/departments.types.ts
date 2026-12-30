// DEV-06 | departments | types

export interface IDepartment {
  id: string;
  companyId: string;
  name: string;
  code: string;
  description?: string;
  headUserId?: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateDepartmentInput {
  companyId: string;
  name: string;
  code: string;
  description?: string;
  headUserId?: string;
}

export interface UpdateDepartmentInput {
  name?: string;
  code?: string;
  description?: string;
  headUserId?: string;
  isActive?: boolean;
}

export interface DepartmentListQuery {
  companyId?: string;
  isActive?: boolean;
  search?: string;
}
