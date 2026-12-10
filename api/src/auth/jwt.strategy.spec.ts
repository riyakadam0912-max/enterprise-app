import { JwtStrategy } from './jwt.strategy';
import { Role } from '../common/enums/role.enum';

describe('JwtStrategy current authorization', () => {
  it('uses current role assignments instead of stale token permissions', async () => {
    const user = {
      isActive: true,
      deletedAt: null,
      role: Role.MANAGER,
      userRoles: [
        {
          role: {
            name: 'MANAGER',
            rolePermissions: [
              { permission: { key: 'module.employee-management.view' } },
            ],
          },
        },
      ],
    };
    const prisma = { user: { findUnique: jest.fn().mockResolvedValue(user) } };
    const config = { get: jest.fn().mockReturnValue('test-secret') };
    const strategy = new JwtStrategy(config as any, prisma as any);
    const payload = {
      sub: 1,
      role: Role.EMPLOYEE,
      roles: ['EMPLOYEE'],
      permissions: ['obsolete'],
    };

    const result = await strategy.validate(payload as any);
    expect(result.role).toBe(Role.MANAGER);
    expect(result.roles).toEqual(['MANAGER']);
    expect(result.permissions).toEqual(['module.employee-management.view']);

    user.userRoles = [];
    const afterRevocation = await strategy.validate(payload as any);
    expect(afterRevocation.permissions).toEqual([]);
  });
});
