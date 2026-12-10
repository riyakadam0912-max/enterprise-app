import { BadRequestException, ConflictException } from '@nestjs/common';
import { DispatchService } from './dispatch.service';
import { DispatchDocumentType } from './dispatch.dto';
import { DispatchPolicy } from './policy/dispatch-policy.service';
import { SenderResolver } from './sender-resolver.service';
import { DocumentHasher } from './document-hasher.service';
import { Role } from '../common/enums/role.enum';

const manager = {
  userId: 4,
  organizationId: 1,
  role: Role.MANAGER,
  roles: [Role.MANAGER],
} as any;
const admin = {
  userId: 1,
  organizationId: 1,
  role: Role.ADMIN,
  roles: [Role.ADMIN],
} as any;

function createService(overrides: any = {}) {
  const prisma = {
    documentDispatch: {
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn(),
      update: jest.fn().mockResolvedValue({ id: 9, status: 'SENT' }),
      create: jest.fn(),
    },
    ...overrides,
  } as any;
  return {
    prisma,
    service: new DispatchService(
      prisma,
      new DispatchPolicy(prisma),
      new SenderResolver(prisma),
      new DocumentHasher(),
      { send: jest.fn() } as any,
      { logCustomAction: jest.fn() } as any,
    ),
  };
}

describe('Dispatch approval lifecycle', () => {
  it('requires a reason to reject a request', async () => {
    const { service } = createService();
    await expect(service.reject(9, '', admin)).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lets only the requester cancel a pending request', async () => {
    const { prisma, service: dispatch } = createService();
    await dispatch.cancel(9, manager);
    expect(prisma.documentDispatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          requestedById: 4,
          status: 'PENDING_APPROVAL',
        }),
      }),
    );
  });

  it('cancels approval when the document hash changed', async () => {
    const row = {
      id: 9,
      organizationId: 1,
      status: 'PENDING_APPROVAL',
      documentType: 'INVOICE',
      documentId: 22,
      documentHash: 'old',
      requestedById: 4,
      fromEmail: 'edadmin@ekdrishti.com',
      toEmails: ['client@example.com'],
      ccEmails: [],
      subject: 'Invoice',
      bodyText: '{}',
    };
    const { prisma, service: dispatch } = createService({
      documentDispatch: {
        findFirst: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockResolvedValue({ ...row, status: 'CANCELLED' }),
      },
      invoice: {
        findFirst: jest.fn().mockResolvedValue({
          id: 22,
          organizationId: 1,
          businessUnitId: 3,
          invoiceNo: 'INV-22',
          customerId: 9,
          customer: 'Acme',
          status: 'DRAFT',
          businessUnit: { senderEmail: 'edadmin@ekdrishti.com' },
          items: [],
        }),
      },
      customerBusinessUnit: {
        findMany: jest.fn().mockResolvedValue([{ businessUnitId: 3 }]),
      },
    });
    process.env.GMAIL_ALLOWED_SENDERS = 'edadmin@ekdrishti.com';
    await expect(dispatch.approve(9, admin)).rejects.toThrow(ConflictException);
    expect(prisma.documentDispatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    );
  });
});
