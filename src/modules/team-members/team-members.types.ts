// DEV-06 | team-members | types

export type TeamMemberRole =
  | 'ADMIN'
  | 'HR_MANAGER'
  | 'HIRING_MANAGER'
  | 'INTERVIEWER'
  | 'RECRUITER';

export type TeamMemberStatus = 'INVITED' | 'ACTIVE' | 'INACTIVE';

export interface ITeamMember {
  id: string;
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

export interface CreateTeamMemberInput {
  companyId: string;
  departmentId?: string;
  userId?: string;
  name: string;
  email: string;
  role: TeamMemberRole;
  status?: TeamMemberStatus;
  invitedBy?: string;
}

export interface UpdateTeamMemberInput {
  departmentId?: string;
  name?: string;
  role?: TeamMemberRole;
  status?: TeamMemberStatus;
}

export interface TeamMemberListQuery {
  companyId?: string;
  departmentId?: string;
  role?: TeamMemberRole;
  status?: TeamMemberStatus;
  search?: string;
}
