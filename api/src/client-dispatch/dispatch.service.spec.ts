import { DispatchService } from './dispatch.service';
import { DispatchDocumentType } from './dispatch.dto';
import { DispatchPolicy } from './policy/dispatch-policy.service';
import { SenderResolver } from './sender-resolver.service';
import { DocumentHasher } from './document-hasher.service';
import { Role } from '../common/enums/role.enum';

const user = {
  userId: 7,
  organizationId: 1,
  role: Role.ADMIN,
  roles: [Role.ADMIN],
} as any;

function mocks() {
  const invoice = {
    id: 22,
    organizationId: 1,
    businessUnitId: 3,
    status: 'DRAFT',
    invoiceNo: 'INV-22',
    customerId: 9,
    customer: 'Acme',
    clientEmail: 'client@example.com',
    issueDate: new Date('2026-01-01'),
    dueDate: new Date('2026-01-31'),
    subtotal: 100,
    discount: 0,
    taxAmount: 18,
    totalAmount: 118,
    notes: 'Thanks',
    termsAndConditions: 'Due in 30 days',
    businessUnit: {
      legalName: 'NON Legal',
      senderEmail: 'lalit@ekdrishti.com',
    },
    customerRecord: { email: 'client@example.com', customerName: 'Acme' },
    items: [
      {
        name: 'Service',
        quantity: 1,
        price: 100,
        total: 100,
        discountAmount: 0,
      },
    ],
  };
  const prisma = {
    invoice: {
      findFirst: jest.fn().mockResolvedValue(invoice),
      update: jest.fn(),
    },
    quote: {
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
      update: jest.fn(),
      quoteStatusHistory: { create: jest.fn() },
    },
    customerBusinessUnit: {
      findMany: jest.fn().mockResolvedValue([{ businessUnitId: 3 }]),
    },
    businessUnitAdmin: { findFirst: jest.fn() },
    documentDispatch: {
      create: jest.fn().mockResolvedValue({ id: 8 }),
      update: jest.fn().mockResolvedValue({ id: 8, status: 'SENT' }),
      findMany: jest.fn(),
      findFirst: jest.fn(),
      count: jest.fn().mockResolvedValue(0),
    },
  } as any;
  return { prisma, invoice };
}

describe('DispatchService', () => {
  beforeEach(() => {
    process.env.GMAIL_ALLOWED_SENDERS = 'lalit@ekdrishti.com';
  });

  it('sends through Gmail, records SENT, and moves a draft invoice to SENT', async () => {
    const { prisma } = mocks();
    const gmail = {
      send: jest.fn().mockResolvedValue({ messageId: 'gmail-22' }),
    } as any;
    const audit = {
      logCustomAction: jest.fn().mockResolvedValue(undefined),
    } as any;
    const service = new DispatchService(
      prisma,
      new DispatchPolicy(prisma),
      new SenderResolver(prisma),
      new DocumentHasher(),
      gmail,
      audit,
    );

    await expect(
      service.sendEmail(
        {
          type: DispatchDocumentType.INVOICE,
          id: 22,
          to: 'client@example.com',
        },
        user,
      ),
    ).resolves.toMatchObject({ status: 'SENT' });
    expect(gmail.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'lalit@ekdrishti.com',
        to: ['client@example.com'],
      }),
    );
    expect(prisma.documentDispatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'SENT',
          providerMessageId: 'gmail-22',
        }),
      }),
    );
    expect(prisma.invoice.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'SENT' } }),
    );
  });

  it('records FAILED when Gmail rejects the send', async () => {
    const { prisma } = mocks();
    const gmail = {
      send: jest.fn().mockRejectedValue(new Error('Gmail unavailable')),
    } as any;
    const service = new DispatchService(
      prisma,
      new DispatchPolicy(prisma),
      new SenderResolver(prisma),
      new DocumentHasher(),
      gmail,
      { logCustomAction: jest.fn() } as any,
    );

    await expect(
      service.sendEmail(
        {
          type: DispatchDocumentType.INVOICE,
          id: 22,
          to: 'client@example.com',
        },
        user,
      ),
    ).rejects.toThrow('Gmail unavailable');
    expect(prisma.documentDispatch.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          errorMessage: 'Gmail unavailable',
        }),
      }),
    );
  });
});
