import { BadRequestException } from '@nestjs/common';
import { Role } from '../common/enums/role.enum';
import { SenderResolver } from './sender-resolver.service';

const actor = (role: Role) => ({ role, roles: [role], userId: 1 }) as any;

describe('SenderResolver', () => {
  const original = process.env.GMAIL_ALLOWED_SENDERS;
  beforeEach(() => {
    process.env.GMAIL_ALLOWED_SENDERS =
      'edadmin@ekdrishti.com,lalit@ekdrishti.com,shreya@ekdrishti.com';
  });
  afterAll(() => {
    if (original === undefined) delete process.env.GMAIL_ALLOWED_SENDERS;
    else process.env.GMAIL_ALLOWED_SENDERS = original;
  });

  it('uses the unit mailbox for a single-unit customer', async () => {
    const prisma = {
      customerBusinessUnit: {
        findMany: jest.fn().mockResolvedValue([{ businessUnitId: 2 }]),
      },
    } as any;
    await expect(
      new SenderResolver(prisma).resolve(
        {
          customerId: 5,
          organizationId: 1,
          businessUnit: { senderEmail: 'lalit@ekdrishti.com' },
        },
        actor(Role.MANAGER),
      ),
    ).resolves.toEqual({
      from: 'lalit@ekdrishti.com',
      needsApproval: false,
      reason: 'Single business unit sender',
    });
  });

  it('requires approval for a shared customer sent by a unit admin', async () => {
    const prisma = {
      customerBusinessUnit: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ businessUnitId: 2 }, { businessUnitId: 3 }]),
      },
    } as any;
    await expect(
      new SenderResolver(prisma).resolve(
        { customerId: 5, organizationId: 1 },
        actor(Role.MANAGER),
      ),
    ).resolves.toMatchObject({
      from: 'edadmin@ekdrishti.com',
      needsApproval: true,
    });
  });

  it('allows the group admin to send a shared customer', async () => {
    const prisma = {
      customerBusinessUnit: {
        findMany: jest
          .fn()
          .mockResolvedValue([{ businessUnitId: 2 }, { businessUnitId: 3 }]),
      },
    } as any;
    await expect(
      new SenderResolver(prisma).resolve(
        { customerId: 5, organizationId: 1 },
        actor(Role.ADMIN),
      ),
    ).resolves.toMatchObject({ needsApproval: false });
  });

  it('rejects an unapproved or missing sender', async () => {
    const prisma = {
      customerBusinessUnit: {
        findMany: jest.fn().mockResolvedValue([{ businessUnitId: 2 }]),
      },
    } as any;
    await expect(
      new SenderResolver(prisma).resolve(
        { customerId: 5, organizationId: 1 },
        actor(Role.ADMIN),
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
