import { AppError } from '../../utils/errors';
import { UsersRepository, toUserDTO } from './users.repository';
import { USER_ROLES, USER_ROLE_LABELS, UserDTO } from './users.types';

export class UsersService {
  constructor(private readonly repository = new UsersRepository()) {}

  async getById(userId: string): Promise<UserDTO> {
    const user = await this.repository.findById(userId);
    if (!user) {
      throw new AppError('User not found', 404, 'USER_NOT_FOUND');
    }
    return toUserDTO(user);
  }

  getAvailableRoles() {
    return USER_ROLES.map((value) => ({
      value,
      label: USER_ROLE_LABELS[value],
    }));
  }
}
