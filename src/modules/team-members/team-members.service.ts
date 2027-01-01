// DEV-06 | team-members | service
import { AppError } from '../../utils/errors';
import { TeamMembersRepository } from './team-members.repository';
import {
  CreateTeamMemberInput,
  ITeamMember,
  TeamMemberListQuery,
  UpdateTeamMemberInput,
} from './team-members.types';

export class TeamMembersService {
  constructor(private readonly repository = new TeamMembersRepository()) {}

  async createTeamMember(input: CreateTeamMemberInput): Promise<ITeamMember> {
    const existing = await this.repository.findByCompanyAndEmail(input.companyId, input.email);
    if (existing) {
      throw new AppError(
        `Team member with email "${input.email}" already exists in this company`,
        409,
        'TEAM_MEMBER_EXISTS'
      );
    }

    return this.repository.create(input);
  }

  async listTeamMembers(query: TeamMemberListQuery): Promise<ITeamMember[]> {
    return this.repository.findAll(query);
  }

  async getTeamMemberById(id: string): Promise<ITeamMember> {
    const member = await this.repository.findById(id);
    if (!member) {
      throw new AppError('Team member not found', 404, 'TEAM_MEMBER_NOT_FOUND');
    }
    return member;
  }

  async updateTeamMember(id: string, input: UpdateTeamMemberInput): Promise<ITeamMember> {
    const existing = await this.getTeamMemberById(id);

    const isRemovingAdminPrivilege =
      existing.role === 'ADMIN' &&
      existing.status === 'ACTIVE' &&
      ((input.role !== undefined && input.role !== 'ADMIN') ||
        (input.status !== undefined && input.status !== 'ACTIVE'));

    if (isRemovingAdminPrivilege) {
      const activeAdmins = await this.repository.countActiveAdmins(existing.companyId);
      if (activeAdmins <= 1) {
        throw new AppError(
          'Cannot deactivate or demote the sole remaining active Company Admin',
          400,
          'LAST_ADMIN_PROTECTED'
        );
      }
    }

    const updated = await this.repository.updateById(id, input);
    if (!updated) {
      throw new AppError('Team member not found', 404, 'TEAM_MEMBER_NOT_FOUND');
    }
    return updated;
  }

  async deleteTeamMember(id: string): Promise<void> {
    const existing = await this.getTeamMemberById(id);
    if (existing.role === 'ADMIN' && existing.status === 'ACTIVE') {
      const activeAdmins = await this.repository.countActiveAdmins(existing.companyId);
      if (activeAdmins <= 1) {
        throw new AppError(
          'Cannot remove the sole remaining active Company Admin',
          400,
          'LAST_ADMIN_PROTECTED'
        );
      }
    }

    const deleted = await this.repository.deleteById(id);
    if (!deleted) {
      throw new AppError('Team member not found', 404, 'TEAM_MEMBER_NOT_FOUND');
    }
  }
}
