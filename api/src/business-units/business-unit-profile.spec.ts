import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Role } from '../common/enums/role.enum';
import { BusinessUnitsService } from './business-units.service';

function admin() {
  return {
    userId: 7,
    organizationId: 1,
    role: Role.ADMIN,
    roles: [Role.ADMIN],
    permissions: [],
  } as any;
}

function prismaMock() {
  return {
    organization: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    businessUnit: {
      findFirst: jest.fn().mockResolvedValue({ id: 4, organizationId: 1 }),
      update: jest
        .fn()
        .mockResolvedValue({ id: 4, senderEmail: 'unit@ekdrishti.com' }),
    },
  } as any;
}

describe('BusinessUnitsService profile', () => {
  const original = process.env.GMAIL_ALLOWED_SENDERS;

  afterEach(() => {
    if (original === undefined) delete process.env.GMAIL_ALLOWED_SENDERS;
    else process.env.GMAIL_ALLOWED_SENDERS = original;
  });

  it('rejects a profile sender outside the server allowlist', async () => {
    process.env.GMAIL_ALLOWED_SENDERS = 'unit@ekdrishti.com';
    const prisma = prismaMock();
    const service = new BusinessUnitsService(prisma);

    await expect(
      service.updateProfile(
        4,
        1,
        { senderEmail: 'other@ekdrishti.com' },
        admin(),
      ),
    ).rejects.toThrow(BadRequestException);
    expect(prisma.businessUnit.update).not.toHaveBeenCalled();
  });

  it('requires a group admin and persists the approved unit identity', async () => {
    process.env.GMAIL_ALLOWED_SENDERS = 'unit@ekdrishti.com';
    const prisma = prismaMock();
    const service = new BusinessUnitsService(prisma);

    await service.updateProfile(
      4,
      1,
      {
        legalName: 'Unit Legal Name',
        gstin: 'GSTIN123',
        senderEmail: 'UNIT@EKDRISHTI.COM',
        bankDetails: { account: 'test-only' },
      },
      admin(),
    );

    expect(prisma.businessUnit.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 4 },
        data: expect.objectContaining({
          legalName: 'Unit Legal Name',
          gstin: 'GSTIN123',
          senderEmail: 'unit@ekdrishti.com',
        }),
      }),
    );

    await expect(
      service.updateProfile(
        4,
        1,
        {},
        { ...admin(), role: Role.MANAGER, roles: [Role.MANAGER] },
      ),
    ).rejects.toThrow(ForbiddenException);
  });
});
