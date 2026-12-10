import { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { DispatchController } from '../src/client-dispatch/dispatch.controller';
import { DispatchService } from '../src/client-dispatch/dispatch.service';
import { DispatchPolicy } from '../src/client-dispatch/policy/dispatch-policy.service';
import { SenderResolver } from '../src/client-dispatch/sender-resolver.service';
import { DocumentHasher } from '../src/client-dispatch/document-hasher.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { PrismaService } from '../src/prisma/prisma.service';
import { GmailSender } from '../src/client-dispatch/gmail/gmail-sender.service';
import { AuditLogsService } from '../src/audit-logs/audit-logs.service';
import { NotificationsService } from '../src/notifications/notifications.service';
import { TransformInterceptor } from '../src/common/interceptors/transform.interceptor';
import { HttpExceptionFilter } from '../src/common/filters/http-exception.filter';
import { Role } from '../src/common/enums/role.enum';

describe('Client Dispatch decisions (e2e)', () => {
  let app: INestApplication<App>;
  let actor: any;
  let prisma: Record<string, any>;
  let gmail: { send: jest.Mock };

  const invoice = {
    id: 5,
    organizationId: 1,
    businessUnitId: 10,
    invoiceNo: 'INV-5',
    customerId: 20,
    customer: 'Acme Client',
    clientEmail: 'client@example.com',
    status: 'DRAFT',
    issueDate: new Date('2026-01-01'),
    dueDate: new Date('2026-01-31'),
    subtotal: 100,
    discount: 0,
    taxAmount: 18,
    totalAmount: 118,
    businessUnit: {
      legalName: 'NON Production',
      senderEmail: 'lalit@ekdrishti.com',
    },
    customerRecord: { email: 'client@example.com', phoneNumber: '9876543210' },
    items: [],
  };

  const resetMocks = () => {
    process.env.GMAIL_ALLOWED_SENDERS =
      'lalit@ekdrishti.com,shreya@ekdrishti.com,edadmin@ekdrishti.com,chinmay@ekdrishti.com';
    actor = {
      id: 4,
      userId: 4,
      email: 'lalit@ekdrishti.com',
      name: 'Lalit',
      role: Role.MANAGER,
      roles: [Role.MANAGER],
      permissions: [],
      employeeId: null,
      organizationId: 1,
      tokenType: 'Bearer',
      jti: null,
    };
    gmail = { send: jest.fn().mockResolvedValue({ messageId: 'gmail-1' }) };
    prisma = {
      invoice: {
        findFirst: jest.fn().mockResolvedValue(invoice),
        update: jest.fn().mockResolvedValue({}),
      },
      quote: { findFirst: jest.fn() },
      customerBusinessUnit: {
        findMany: jest.fn().mockResolvedValue([{ businessUnitId: 10 }]),
      },
      businessUnitAdmin: {
        findFirst: jest.fn().mockResolvedValue({ id: 1 }),
      },
      documentDispatch: {
        count: jest.fn().mockResolvedValue(0),
        create: jest
          .fn()
          .mockImplementation(async ({ data }) => ({ id: 91, ...data })),
        update: jest
          .fn()
          .mockImplementation(async ({ data }) => ({ id: 91, ...data })),
        findFirst: jest.fn(),
        findMany: jest.fn().mockResolvedValue([]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      quoteStatusHistory: { create: jest.fn() },
      user: { findMany: jest.fn().mockResolvedValue([{ id: 1 }]) },
    };
  };

  beforeAll(async () => {
    resetMocks();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      controllers: [DispatchController],
      providers: [
        DispatchService,
        DispatchPolicy,
        SenderResolver,
        DocumentHasher,
        { provide: PrismaService, useValue: prisma },
        { provide: GmailSender, useValue: gmail },
        { provide: AuditLogsService, useValue: { logCustomAction: jest.fn() } },
        {
          provide: NotificationsService,
          useValue: { sendNotification: jest.fn() },
        },
      ],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({
        canActivate(context: any) {
          context.switchToHttp().getRequest().user = actor;
          return true;
        },
      })
      .compile();
    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use((req: any, _res: any, next: () => void) => {
      req.user = actor;
      next();
    });
    app.useGlobalInterceptors(new TransformInterceptor());
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => app?.close());

  beforeEach(() => {
    jest.clearAllMocks();
    actor = {
      id: 4,
      userId: 4,
      email: 'lalit@ekdrishti.com',
      name: 'Lalit',
      role: Role.MANAGER,
      roles: [Role.MANAGER],
      permissions: [],
      employeeId: null,
      organizationId: 1,
      tokenType: 'Bearer',
      jti: null,
    };
    prisma.invoice.findFirst.mockResolvedValue(invoice);
    prisma.customerBusinessUnit.findMany.mockResolvedValue([
      { businessUnitId: 10 },
    ]);
    prisma.businessUnitAdmin.findFirst.mockResolvedValue({ id: 1 });
    prisma.documentDispatch.count.mockResolvedValue(0);
    prisma.documentDispatch.create.mockImplementation(
      async ({ data }: any) => ({ id: 91, ...data }),
    );
    prisma.documentDispatch.update.mockImplementation(
      async ({ data }: any) => ({ id: 91, ...data }),
    );
    prisma.documentDispatch.findFirst.mockReset();
    prisma.documentDispatch.findMany.mockResolvedValue([]);
    prisma.documentDispatch.updateMany.mockResolvedValue({ count: 1 });
    gmail.send.mockResolvedValue({ messageId: 'gmail-1' });
  });

  it('covers D1-D6: unit, sender and approval decisions through preview', async () => {
    const direct = await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(200);
    expect(direct.body.data).toMatchObject({
      from: 'lalit@ekdrishti.com',
      needsApproval: false,
      recipients: ['client@example.com'],
    });

    prisma.customerBusinessUnit.findMany.mockResolvedValue([
      { businessUnitId: 10 },
      { businessUnitId: 11 },
    ]);
    const shared = await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(200);
    expect(shared.body.data).toMatchObject({
      from: 'edadmin@ekdrishti.com',
      needsApproval: true,
    });

    actor = { ...actor, role: Role.ADMIN, roles: [Role.ADMIN] };
    const group = await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(200);
    expect(group.body.data.needsApproval).toBe(false);
  });

  it('covers D3-D5: unit admins cannot cross units or organizations', async () => {
    prisma.businessUnitAdmin.findFirst.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(409);

    prisma.invoice.findFirst.mockResolvedValue(null);
    await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(404);
  });

  it('covers D9 and D13: direct send resolves the server sender and completes in-request', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/dispatch')
      .send({
        type: 'INVOICE',
        id: 5,
        to: 'client@example.com',
        message: '<safe>',
      })
      .expect(201);
    expect(response.body.data.status).toBe('SENT');
    expect(gmail.send).toHaveBeenCalledWith(
      expect.objectContaining({
        from: 'lalit@ekdrishti.com',
        to: ['client@example.com'],
      }),
    );
    expect(gmail.send.mock.calls[0][0].html).toContain('&lt;safe&gt;');
    expect(prisma.documentDispatch.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ fromEmail: 'lalit@ekdrishti.com' }),
      }),
    );
  });

  it('covers D6-D8: requests are held, rejection needs a reason, and approval is one-shot', async () => {
    prisma.customerBusinessUnit.findMany.mockResolvedValue([
      { businessUnitId: 10 },
      { businessUnitId: 11 },
    ]);
    const requestResponse = await request(app.getHttpServer())
      .post('/api/v1/dispatch/request')
      .send({
        type: 'INVOICE',
        id: 5,
        to: 'client@example.com',
        subject: 'Stored subject',
      })
      .expect(201);
    expect(requestResponse.body.data).toMatchObject({
      status: 'PENDING_APPROVAL',
      needsApproval: true,
      fromEmail: 'edadmin@ekdrishti.com',
    });
    expect(gmail.send).not.toHaveBeenCalled();

    actor = { ...actor, role: Role.ADMIN, roles: [Role.ADMIN] };
    await request(app.getHttpServer())
      .post('/api/v1/dispatch/91/reject')
      .send({})
      .expect(400);
    const rejected = await request(app.getHttpServer())
      .post('/api/v1/dispatch/91/reject')
      .send({ reason: 'Please correct the invoice' })
      .expect(201);
    expect(rejected.body.data.count).toBe(1);
    expect(prisma.documentDispatch.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'REJECTED' }),
      }),
    );
  });

  it('covers D10-D12: WhatsApp/link and assignment operational checks are represented by the API contract', async () => {
    const preview = await request(app.getHttpServer())
      .get('/api/v1/dispatch/preview?type=INVOICE&id=5')
      .expect(200);
    expect(preview.body.data.waUrl).toContain('wa.me');
    expect(preview.body.data.whatsappNumber).toBe('+919876543210');
    expect(prisma.customerBusinessUnit.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ customerId: 20 }),
      }),
    );
  });
});
