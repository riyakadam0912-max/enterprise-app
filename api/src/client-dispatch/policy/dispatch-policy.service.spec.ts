import { Role } from '../../common/enums/role.enum';
import { DispatchPolicy } from './dispatch-policy.service';

const user = (role: Role, organizationId = 1) => ({
  userId: 7,
  id: 7,
  role,
  roles: [role],
  organizationId,
  email: 'x@example.com',
  name: 'x',
  permissions: [],
  employeeId: null,
  tokenType: 'access',
  jti: null,
});

describe('DispatchPolicy', () => {
  it.each([Role.ADMIN, Role.SUPER_ADMIN])(
    'allows group role %s for any unit',
    async (role) => {
      const prisma = { businessUnitAdmin: { findFirst: jest.fn() } } as any;
      await expect(
        new DispatchPolicy(prisma).canSend(user(role), {
          organizationId: 1,
          businessUnitId: 99,
        }),
      ).resolves.toBe(true);
      expect(prisma.businessUnitAdmin.findFirst).not.toHaveBeenCalled();
    },
  );
  it('allows only the assigned unit admin and rejects other scopes', async () => {
    const prisma = {
      businessUnitAdmin: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    } as any;
    const policy = new DispatchPolicy(prisma);
    await expect(
      policy.canSend(user(Role.MANAGER), {
        organizationId: 1,
        businessUnitId: 2,
      }),
    ).resolves.toBe(true);
    await expect(
      policy.canSend(user(Role.MANAGER), {
        organizationId: 2,
        businessUnitId: 2,
      }),
    ).resolves.toBe(false);
    await expect(
      policy.canSend(user(Role.EMPLOYEE), {
        organizationId: 1,
        businessUnitId: null,
      }),
    ).resolves.toBe(false);
  });
});
