import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { Role } from '../common/enums/role.enum';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { MailService } from '../mail/mail.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { renderInvoiceLetter } from './invoice-email.utils';
import { SendInvoiceDto } from './dto/send-invoice.dto';
import { AuthUser } from '../common/types/auth';
import { calculateQuoteTotals } from '../quotes/quote-calculations';
import { buildInvoicePdfBuffer } from './invoice-pdf.utils';
import { loadPdfLogo } from '../common/utils/pdf-logo.utils';
import { FileManagementService } from '../file-management/file-management.service';
import { BusinessUnitsService } from '../business-units/business-units.service';
import { Optional } from '@nestjs/common';

const STATUSES = [
  'DRAFT',
  'SENT',
  'ISSUED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CANCELLED',
  'REFUNDED',
  'VOIDED',
] as const;

const includeRelations = {
  user: { select: { id: true, name: true, email: true } },
  customerRecord: true,
  items: true,
  payments: {
    orderBy: { createdAt: 'desc' as const },
  },
  businessUnit: { include: { parent: true } },
} satisfies Prisma.InvoiceInclude;

function parseNotes(notes?: string | null) {
  const text = notes?.trim() ?? '';
  if (!text) return { clientEmail: '', body: '' };

  const lines = text.split(/\r?\n/);
  const body: string[] = [];
  let clientEmail = '';

  for (const line of lines) {
    const normalized = line.trim();
    if (!normalized) {
      body.push('');
      continue;
    }
    if (normalized.toLowerCase().startsWith('client email:')) {
      clientEmail = normalized.slice('client email:'.length).trim();
      continue;
    }
    body.push(line);
  }

  const result = { clientEmail, body: body.join('\n').trim() };
  return result;
}

@Injectable()
export class InvoicesService {
  private readonly logger = new Logger(InvoicesService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailService: MailService,
    private readonly auditLogsService: AuditLogsService,
    private readonly configService: ConfigService,
    private readonly fileManagementService: FileManagementService,
    @Optional() private readonly businessUnits?: BusinessUnitsService,
  ) {}

  private isPlatformAdmin(user: AuthUser): boolean {
    return (
      user?.role === Role.SUPER_ADMIN ||
      user?.isSuperAdmin === true ||
      user?.isPlatformAdmin === true ||
      (Array.isArray(user?.roles) && user.roles.includes(Role.SUPER_ADMIN))
    );
  }

  private resolveReadScope(user: AuthUser): number | null {
    if (this.isPlatformAdmin(user) && !user.organizationId) {
      return null;
    }
    if (!user.organizationId) {
      throw new ForbiddenException('User has no associated organization');
    }
    return user.organizationId;
  }

  private requireWriteOrganization(user: AuthUser): number {
    if (!user.organizationId) {
      if (this.isPlatformAdmin(user)) {
        throw new ForbiddenException(
          'Select an organization before modifying data',
        );
      }
      throw new ForbiddenException('User has no associated organization');
    }
    return user.organizationId;
  }

  async create(dto: CreateInvoiceDto, user: AuthUser) {
    const organizationId = this.requireWriteOrganization(user);
    if (this.businessUnits) {
      if (dto.businessUnitId == null)
        throw new BadRequestException('A business unit is required');
      const unit = await this.prisma.businessUnit.findFirst({
        where: {
          id: dto.businessUnitId,
          organizationId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      if (!unit)
        throw new BadRequestException(
          'Business unit is not in this organization',
        );
      const scope = await this.businessUnits.resolveScope(user);
      await this.businessUnits.assertRecordAccessible(
        scope,
        dto.businessUnitId,
        'business unit',
      );
    }
    const items = dto.items;
    if (items?.length) {
      await this.validateInvoiceItems(items, organizationId);
    }
    const customerRecord = dto.customerId
      ? await this.findInvoiceCustomer(dto.customerId, organizationId)
      : null;
    const totals = items?.length
      ? calculateQuoteTotals(items, {
          discountAmount: dto.discountAmount ?? dto.discount,
          discountRate: dto.discountRate,
          discountType: dto.discountType,
          adjustmentAmount: dto.adjustmentAmount,
          adjustmentRate: dto.adjustmentRate,
          adjustmentType: dto.adjustmentType,
          tdsEnabled: dto.tdsEnabled,
          tdsRate: dto.tdsRate,
          tcsEnabled: dto.tcsEnabled,
          tcsRate: dto.tcsRate,
          explicitTaxAmount: dto.taxAmount,
        })
      : null;

    return this.prisma.invoice.create({
      data: {
        organization: { connect: { id: organizationId } },
        invoiceNo: dto.invoiceNo,
        businessUnit: dto.businessUnitId
          ? { connect: { id: dto.businessUnitId } }
          : undefined,
        name: dto.name,
        issueDate: dto.issueDate ? new Date(dto.issueDate) : undefined,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : undefined,
        status: dto.status ?? 'DRAFT',
        customer: dto.customer ?? customerRecord?.customerName,
        customerRecord: customerRecord
          ? { connect: { id: customerRecord.id } }
          : undefined,
        customerAddress:
          dto.customerAddress ??
          (customerRecord
            ? [
                customerRecord.addressLine1,
                customerRecord.addressLine2,
                customerRecord.city,
                customerRecord.state,
                customerRecord.zipCode,
              ]
                .filter(Boolean)
                .join(', ')
            : undefined),
        clientEmail: dto.clientEmail ?? customerRecord?.email,
        subtotal:
          totals?.subtotal ??
          Math.max(
            0,
            (dto.totalAmount ?? 0) - (dto.taxAmount ?? 0) + (dto.discount ?? 0),
          ),
        totalAmount: totals?.total ?? dto.totalAmount ?? 0,
        taxAmount: totals?.taxAmount ?? dto.taxAmount ?? 0,
        discount:
          totals?.discountAmount ?? dto.discountAmount ?? dto.discount ?? 0,
        discountType: dto.discountType ?? 'AMOUNT',
        discountRate: dto.discountRate ?? 0,
        adjustmentAmount: totals?.adjustmentAmount ?? dto.adjustmentAmount ?? 0,
        adjustmentType: dto.adjustmentType ?? 'AMOUNT',
        adjustmentRate: dto.adjustmentRate ?? 0,
        tdsEnabled: dto.tdsEnabled ?? false,
        tdsRate: dto.tdsRate ?? 0,
        tdsAmount: totals?.tdsAmount ?? 0,
        tcsEnabled: dto.tcsEnabled ?? false,
        tcsRate: dto.tcsRate ?? 0,
        tcsAmount: totals?.tcsAmount ?? 0,
        paymentMethod: dto.paymentMethod,
        notes: dto.notes,
        termsAndConditions: dto.termsAndConditions,
        templateKey: dto.templateKey ?? 'minimal',
        items: items?.length
          ? {
              create: items.map((item) => ({
                name: item.name.trim(),
                productId: item.productId,
                description: item.description,
                unit: item.unit ?? 'Unit',
                type: item.type ?? 'SERVICE',
                quantity: item.quantity,
                price: item.price,
                discountAmount: item.discountAmount ?? 0,
                taxRate: item.taxRate,
                organization: { connect: { id: organizationId } },
              })),
            }
          : undefined,
        user: { connect: { id: user.userId } },
      },
      include: includeRelations,
    });
  }

  async findAll(user: AuthUser) {
    const orgScope = this.resolveReadScope(user);
    const scope = this.businessUnits
      ? await this.businessUnits.resolveScope(user)
      : null;
    return this.prisma.invoice.findMany({
      where: {
        ...(orgScope !== null ? { organizationId: orgScope } : {}),
        deletedAt: null,
        ...(scope && !scope.allUnits
          ? { businessUnitId: { in: scope.unitIds } }
          : {}),
      },
      orderBy: { createdAt: 'desc' },
      include: includeRelations,
    });
  }

  async findOne(id: number, user: AuthUser) {
    const orgScope = this.resolveReadScope(user);
    const scope = this.businessUnits
      ? await this.businessUnits.resolveScope(user)
      : null;
    const inv = await this.prisma.invoice.findFirst({
      where: {
        id,
        ...(orgScope !== null ? { organizationId: orgScope } : {}),
        deletedAt: null,
      },
      include: includeRelations,
    });
    if (!inv) throw new NotFoundException(`Invoice #${id} not found`);
    if (scope)
      await this.businessUnits!.assertRecordAccessible(
        scope,
        inv.businessUnitId,
        'invoice',
      );
    return inv;
  }

  async update(id: number, dto: UpdateInvoiceDto, user: AuthUser) {
    const organizationId = this.requireWriteOrganization(user);
    const existing = await this.findOne(id, user);
    if ((this.prisma as any).documentDispatch?.updateMany) {
      await (this.prisma as any).documentDispatch.updateMany({
        where: {
          documentType: 'INVOICE',
          documentId: id,
          status: 'PENDING_APPROVAL',
        },
        data: {
          status: 'CANCELLED',
          errorMessage: 'Document edited after request',
        },
      });
    }
    const itemsChanged =
      dto.items !== undefined &&
      (dto.items.length !== existing.items.length ||
        dto.items.some((item, index) => {
          const current = existing.items[index];
          return (
            !current ||
            item.name.trim() !== current.name ||
            (item.productId ?? null) !== current.productId ||
            (item.description ?? null) !== current.description ||
            (item.unit ?? 'Unit') !== current.unit ||
            (item.type ?? 'SERVICE') !== current.type ||
            item.quantity !== current.quantity ||
            item.price !== current.price ||
            (item.discountAmount ?? 0) !== current.discountAmount ||
            Number(item.taxRate ?? 0) !== Number(current.taxRate ?? 0)
          );
        }));
    if (itemsChanged && (existing.payments?.length ?? 0) > 0) {
      throw new BadRequestException(
        'Invoice line items cannot be changed after payments have been recorded.',
      );
    }
    if (dto.items !== undefined && dto.items.length === 0) {
      throw new BadRequestException('Add at least one invoice line item.');
    }
    if (dto.items?.length) {
      await this.validateInvoiceItems(dto.items, organizationId);
    }
    const data: Prisma.InvoiceUpdateInput = {};
    if (dto.invoiceNo !== undefined) data.invoiceNo = dto.invoiceNo;
    if (dto.name !== undefined) data.name = dto.name;
    if (dto.issueDate !== undefined)
      data.issueDate = dto.issueDate ? new Date(dto.issueDate) : null;
    if (dto.dueDate !== undefined)
      data.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    if (dto.status !== undefined) data.status = dto.status;
    if (dto.customer !== undefined) data.customer = dto.customer;
    if (dto.customerId !== undefined) {
      if (dto.customerId) {
        const customer = await this.findInvoiceCustomer(
          dto.customerId,
          organizationId,
        );
        data.customerRecord = { connect: { id: customer.id } };
        if (dto.customer === undefined) data.customer = customer.customerName;
        if (dto.customerAddress === undefined) {
          data.customerAddress = [
            customer.addressLine1,
            customer.addressLine2,
            customer.city,
            customer.state,
            customer.zipCode,
          ]
            .filter(Boolean)
            .join(', ');
        }
      } else {
        data.customerRecord = { disconnect: true };
      }
    }
    if (dto.customerAddress !== undefined)
      data.customerAddress = dto.customerAddress;
    if (dto.clientEmail !== undefined) data.clientEmail = dto.clientEmail;
    if (dto.items?.length) {
      const totals = calculateQuoteTotals(dto.items, {
        discountAmount: dto.discountAmount ?? dto.discount,
        discountRate: dto.discountRate,
        discountType: dto.discountType,
        adjustmentAmount: dto.adjustmentAmount,
        adjustmentRate: dto.adjustmentRate,
        adjustmentType: dto.adjustmentType,
        tdsEnabled: dto.tdsEnabled,
        tdsRate: dto.tdsRate,
        tcsEnabled: dto.tcsEnabled,
        tcsRate: dto.tcsRate,
        explicitTaxAmount: dto.taxAmount,
      });
      data.subtotal = totals.subtotal;
      data.totalAmount = totals.total;
      data.taxAmount = totals.taxAmount;
      data.discount = totals.discountAmount;
      data.adjustmentAmount = totals.adjustmentAmount;
      data.tdsAmount = totals.tdsAmount;
      data.tcsAmount = totals.tcsAmount;
      data.tdsEnabled = dto.tdsEnabled ?? false;
      data.tdsRate = dto.tdsRate ?? 0;
      data.tcsEnabled = dto.tcsEnabled ?? false;
      data.tcsRate = dto.tcsRate ?? 0;
      if (itemsChanged) {
        data.items = {
          deleteMany: {},
          create: dto.items.map((item) => ({
            name: item.name.trim(),
            productId: item.productId,
            description: item.description,
            unit: item.unit ?? 'Unit',
            type: item.type ?? 'SERVICE',
            quantity: item.quantity,
            price: item.price,
            discountAmount: item.discountAmount ?? 0,
            taxRate: item.taxRate,
            organization: { connect: { id: organizationId } },
          })),
        };
      }
    } else {
      if (dto.totalAmount !== undefined) data.totalAmount = dto.totalAmount;
      if (dto.taxAmount !== undefined) data.taxAmount = dto.taxAmount;
      if (dto.discount !== undefined) data.discount = dto.discount;
    }
    if (!dto.items?.length && dto.discountAmount !== undefined)
      data.discount = dto.discountAmount;
    if (dto.discountType !== undefined) data.discountType = dto.discountType;
    if (dto.discountRate !== undefined) data.discountRate = dto.discountRate;
    if (dto.adjustmentAmount !== undefined)
      data.adjustmentAmount = dto.adjustmentAmount;
    if (dto.adjustmentType !== undefined)
      data.adjustmentType = dto.adjustmentType;
    if (dto.adjustmentRate !== undefined)
      data.adjustmentRate = dto.adjustmentRate;
    if (dto.tdsEnabled !== undefined) data.tdsEnabled = dto.tdsEnabled;
    if (dto.tdsRate !== undefined) data.tdsRate = dto.tdsRate;
    if (dto.tcsEnabled !== undefined) data.tcsEnabled = dto.tcsEnabled;
    if (dto.tcsRate !== undefined) data.tcsRate = dto.tcsRate;
    if (dto.paymentMethod !== undefined) data.paymentMethod = dto.paymentMethod;
    if (dto.notes !== undefined) data.notes = dto.notes;
    if (dto.termsAndConditions !== undefined)
      data.termsAndConditions = dto.termsAndConditions;
    if (dto.templateKey !== undefined) data.templateKey = dto.templateKey;

    return this.prisma.invoice.update({
      where: { id, organizationId },
      data,
      include: includeRelations,
    });
  }

  private async findInvoiceCustomer(
    customerId: number,
    organizationId: number,
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, organizationId, deletedAt: null },
      select: {
        id: true,
        customerName: true,
        addressLine1: true,
        addressLine2: true,
        city: true,
        state: true,
        zipCode: true,
        email: true,
      },
    });
    if (!customer)
      throw new NotFoundException(`Customer #${customerId} not found`);
    return customer;
  }

  private async validateInvoiceItems(
    items: NonNullable<CreateInvoiceDto['items']>,
    organizationId: number,
  ) {
    for (const item of items) {
      if (item.productId) {
        const product = await this.prisma.product.findFirst({
          where: { id: item.productId, organizationId, isActive: true },
          select: { id: true },
        });
        if (!product) {
          throw new NotFoundException(`Product #${item.productId} not found`);
        }
      }
    }
  }

  async sendInvoice(id: number, dto: SendInvoiceDto = {}, user: AuthUser) {
    this.logger.log('[sendInvoice] Called with invoice id:', id);
    if (dto.senderEmail !== undefined) {
      throw new BadRequestException(
        'Sender email is resolved by the server and cannot be supplied in the request.',
      );
    }
    const organizationId = this.requireWriteOrganization(user);
    const invoice = await this.findOne(id, user);
    const parsedNotes = parseNotes(invoice.notes);
    const recipientEmail = String(
      dto.to ?? invoice?.clientEmail ?? parsedNotes.clientEmail ?? '',
    ).trim();
    const defaultSenderEmail =
      this.configService.get<string>('SMTP_FROM_EMAIL');
    const senderEmail = String(defaultSenderEmail ?? '').trim();
    const allowedSenders = (process.env.GMAIL_ALLOWED_SENDERS ?? '')
      .split(',')
      .map((address) => address.trim().toLowerCase())
      .filter(Boolean);
    if (!allowedSenders.includes(senderEmail.toLowerCase())) {
      throw new BadRequestException(
        'Configured sender is not an approved Client Dispatch sender.',
      );
    }
    const subject = dto.subject?.trim() || `Invoice ${invoice.invoiceNo}`;

    this.logger.log('[sendInvoice] Recipient email:', recipientEmail);
    this.logger.log('[sendInvoice] Sender email:', senderEmail);
    this.logger.log('[sendInvoice] Subject:', subject);

    if (!recipientEmail) {
      this.logger.error('[sendInvoice] Missing recipient email');
      throw new BadRequestException(
        'Invoice client email is missing. Add a client email before sending.',
      );
    }

    if (!senderEmail) {
      this.logger.error('[sendInvoice] Missing sender email');
      throw new BadRequestException(
        'Please enter a sender email address before sending.',
      );
    }

    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailPattern.test(senderEmail)) {
      this.logger.error('[sendInvoice] Invalid sender email:', senderEmail);
      throw new BadRequestException(
        'The sender email address is invalid. Enter a valid email address before sending.',
      );
    }

    const providerType = (
      this.configService.get<string>('EMAIL_PROVIDER') || ''
    ).toLowerCase();
    const authorizedSenders = [
      'sendgrid',
      'ses',
      'resend',
      'nodemailer',
    ].includes(providerType)
      ? this.configService.get<string>('EMAIL_ALLOWED_SENDER_EMAILS') || ''
      : '';
    const normalizedAuthorizedSenders = authorizedSenders
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean);
    const defaultFrom = [
      this.configService.get<string>('SMTP_FROM_EMAIL'),
      this.configService.get<string>('SENDGRID_FROM_EMAIL'),
      this.configService.get<string>('RESEND_FROM_EMAIL'),
      this.configService.get<string>('AWS_SES_FROM_EMAIL'),
    ]
      .map((value) => value?.trim().toLowerCase())
      .filter(Boolean);

    const senderIsAuthorized =
      normalizedAuthorizedSenders.length > 0
        ? normalizedAuthorizedSenders.includes(senderEmail.toLowerCase())
        : defaultFrom.includes(senderEmail.toLowerCase());

    if (!senderIsAuthorized) {
      this.logger.error(
        '[sendInvoice] Sender email not authorized:',
        senderEmail,
      );
      throw new BadRequestException(
        `The sender email address ${senderEmail} is not configured for the active email provider. Use an authorized sender address before sending.`,
      );
    }

    if (!subject) {
      this.logger.error('[sendInvoice] Missing subject');
      throw new BadRequestException(
        'Please enter a subject line before sending.',
      );
    }

    this.logger.log(
      '[sendInvoice] Preparing invoice email',
      invoice.invoiceNo,
      'for',
      recipientEmail,
    );

    const issueDateText = invoice.issueDate
      ? new Date(invoice.issueDate).toLocaleDateString('en-GB')
      : '—';
    const dueDateText = invoice.dueDate
      ? new Date(invoice.dueDate).toLocaleDateString('en-GB')
      : '—';
    const totalAmountText = `₹${Number(invoice.totalAmount ?? 0).toLocaleString('en-IN')}`;
    const invoiceUser = invoice.user as { name?: unknown } | null | undefined;
    const senderName =
      typeof invoiceUser?.name === 'string'
        ? invoiceUser.name
        : 'Accounts Team';
    const companyName =
      dto.companyName?.trim() ||
      invoice.businessUnit?.legalName ||
      'Enterprise ERP';
    const defaultLetter = [
      'Dear {{CustomerName}},',
      '',
      'We hope you are doing well.',
      '',
      'Please find attached Invoice {{InvoiceNumber}} for the services/products provided.',
      'The invoice amount is {{TotalAmount}}.',
      'Kindly make payment before {{DueDate}}.',
      '',
      'If you have any questions, please feel free to contact us.',
      '',
      'Thank you for your business.',
      '',
      'Kind Regards,',
      '',
      '{{CompanyName}}',
    ].join('\n');
    const messageBody = renderInvoiceLetter(
      dto.message?.trim() || defaultLetter,
      {
        CustomerName: invoice.customer ?? 'Valued Customer',
        InvoiceNumber: invoice.invoiceNo,
        TotalAmount: totalAmountText,
        DueDate: dueDateText,
        CompanyName: companyName,
      },
    );

    const html = `
      <div style="font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; line-height: 1.6;">
        <div style="max-width: 760px; margin: 0 auto; padding: 28px; border: 1px solid #e2e8f0; border-radius: 16px; background: #ffffff;">
          <div style="display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px; margin-bottom: 20px;">
            <div>
              <div style="font-size: 24px; font-weight: 700; color: #0f172a;">${companyName}</div>
              <div style="font-size: 13px; color: #475569; margin-top: 4px;">Professional Invoicing • Accounts Receivable</div>
            </div>
            <div style="text-align: right; font-size: 13px; color: #475569;">
              <div><strong>Invoice</strong> ${invoice.invoiceNo}</div>
              <div>Issue Date: ${issueDateText}</div>
              <div>Due Date: ${dueDateText}</div>
            </div>
          </div>
          <div style="white-space: pre-wrap; font-size: 15px;">${messageBody.replace(/\n/g, '<br />')}</div>
          <div style="margin-top: 24px; padding: 16px; border-radius: 12px; background: #f8fafc; border: 1px solid #e2e8f0;">
            <div style="font-size: 14px; font-weight: 600; color: #0f172a;">Invoice Summary</div>
            <div style="margin-top: 8px; font-size: 14px; color: #475569;">Customer: ${invoice.customer ?? 'Valued Customer'}</div>
            <div style="font-size: 14px; color: #475569;">Total Amount: ${totalAmountText}</div>
            <div style="font-size: 14px; color: #475569;">Payment Terms: ${invoice.paymentMethod ?? 'Net 15 days'}</div>
          </div>
          <div style="margin-top: 24px; font-size: 13px; color: #64748b;">Regards,<br />${senderName}</div>
        </div>
      </div>
    `;

    const invoicePdf = await this.generatePdf(id, user);
    const attachments = [
      {
        filename: `${invoice.invoiceNo}.pdf`,
        content: invoicePdf,
        contentType: 'application/pdf',
      },
    ];

    try {
      this.logger.log('[sendInvoice] Calling MailService.sendEmail');
      const result = await this.mailService.sendEmail({
        to: recipientEmail,
        from: senderEmail,
        cc: (dto.cc ?? []).filter(Boolean),
        bcc: (dto.bcc ?? []).filter(Boolean),
        subject,
        html,
        text: messageBody,
        attachments,
        metadata: {
          invoiceId: invoice.id,
          invoiceNo: invoice.invoiceNo,
          recipient: recipientEmail,
          senderEmail,
          attachmentTypes: dto.attachmentTypes ?? ['invoice-pdf'],
        },
        tags: ['invoice', 'transactional'],
      });

      this.logger.log('[sendInvoice] MailService result:', result);

      if (!result.success) {
        this.logger.error(
          '[sendInvoice] Invoice email failed',
          invoice.invoiceNo,
          recipientEmail,
          result.error,
        );
        await this.auditLogsService.logCustomAction({
          userId: user.userId,
          module: 'Accounting',
          entityType: 'Invoice',
          entityId: invoice.id,
          action: 'INVOICE_EMAIL_FAILED',
          description: `Invoice email failed for ${invoice.invoiceNo}`,
          status: 'FAILURE',
        });
        throw new BadRequestException(
          result.error ?? 'Failed to send invoice email',
        );
      }

      await this.prisma.invoice.update({
        where: { id, organizationId },
        data: { status: 'SENT' },
      });

      await this.auditLogsService.logCustomAction({
        userId: user.userId,
        module: 'Accounting',
        entityType: 'Invoice',
        entityId: invoice.id,
        action: 'INVOICE_EMAIL_SENT',
        description: `Invoice ${invoice.invoiceNo} was sent to ${recipientEmail}`,
        status: 'SUCCESS',
      });

      this.logger.log('[sendInvoice] Invoice sent successfully');
      return {
        success: true,
        message: 'Invoice emailed successfully',
      };
    } catch (error) {
      this.logger.error(
        '[sendInvoice] Exception sending invoice email',
        invoice.invoiceNo,
        error,
      );
      throw error;
    }
  }

  async generatePdf(id: number, user: AuthUser): Promise<Buffer> {
    const invoice = await this.findOne(id, user);
    const customer = invoice.customerRecord;
    const organization = await this.prisma.organization.findUnique({
      where: { id: invoice.organizationId },
      select: {
        name: true,
        logoUrl: true,
        address: true,
        city: true,
        state: true,
        country: true,
        postalCode: true,
      },
    });
    const address =
      invoice.customerAddress ??
      (customer
        ? [
            customer.addressLine1,
            customer.addressLine2,
            customer.city,
            customer.state,
            customer.zipCode,
          ]
            .filter(Boolean)
            .join(', ')
        : null);
    const formatAmount = (amount: number | null | undefined) =>
      `INR ${Number(amount ?? 0).toFixed(2)}`;
    return buildInvoicePdfBuffer({
      name: invoice.name,
      invoiceNo: invoice.invoiceNo,
      customer:
        invoice.customer ?? customer?.customerName ?? 'Invoice customer',
      customerAddress: address,
      issueDate: invoice.issueDate?.toISOString().slice(0, 10) ?? '—',
      dueDate: invoice.dueDate?.toISOString().slice(0, 10) ?? '—',
      subtotal: formatAmount(invoice.subtotal),
      discount: formatAmount(invoice.discount),
      tax: formatAmount(invoice.taxAmount),
      adjustment: invoice.adjustmentAmount
        ? formatAmount(invoice.adjustmentAmount)
        : undefined,
      tds: invoice.tdsEnabled ? formatAmount(invoice.tdsAmount) : undefined,
      tcs: invoice.tcsEnabled ? formatAmount(invoice.tcsAmount) : undefined,
      totalAmount: formatAmount(invoice.totalAmount),
      companyName:
        invoice.businessUnit?.legalName ??
        invoice.businessUnit?.parent?.legalName ??
        organization?.name ??
        this.configService.get<string>('COMPANY_NAME') ??
        'Enterprise ERP',
      companyAddress:
        invoice.businessUnit?.addressLines ??
        invoice.businessUnit?.parent?.addressLines ??
        (organization
          ? [
              organization.address,
              organization.city,
              organization.state,
              organization.postalCode,
              organization.country,
            ]
              .filter(Boolean)
              .join(', ')
          : undefined),
      gstin: invoice.businessUnit?.gstin ?? null,
      logo:
        (await this.fileManagementService.getOrganizationLogoBuffer(
          invoice.organizationId,
          invoice.businessUnit?.logoUrl ??
            invoice.businessUnit?.parent?.logoUrl ??
            organization?.logoUrl,
        )) ??
        (await loadPdfLogo(
          invoice.businessUnit?.logoUrl ??
            invoice.businessUnit?.parent?.logoUrl ??
            organization?.logoUrl,
        )),
      items: invoice.items?.length
        ? invoice.items.map((item) => ({
            name: item.name,
            description: item.description,
            unit: item.unit,
            quantity: item.quantity,
            price: item.price,
            total: Math.max(
              0,
              item.quantity * item.price - item.discountAmount,
            ),
          }))
        : [
            {
              name: invoice.name || invoice.invoiceNo,
              description: invoice.notes,
              unit: 'Unit',
              quantity: 1,
              price:
                invoice.subtotal ??
                Math.max(
                  0,
                  invoice.totalAmount - invoice.taxAmount + invoice.discount,
                ),
              total:
                invoice.subtotal ??
                Math.max(
                  0,
                  invoice.totalAmount - invoice.taxAmount + invoice.discount,
                ),
            },
          ],
      notes: invoice.notes,
      terms: invoice.termsAndConditions,
      paymentInstructions: invoice.paymentMethod
        ? `Payment method: ${invoice.paymentMethod}`
        : undefined,
      bankDetails:
        (invoice.businessUnit?.bankDetails as Record<string, unknown> | null) ??
        (invoice.businessUnit?.parent?.bankDetails as Record<
          string,
          unknown
        > | null) ??
        null,
      upiId: invoice.businessUnit?.upiId ?? invoice.businessUnit?.parent?.upiId,
    });
  }

  async remove(id: number, user: AuthUser) {
    const organizationId = this.requireWriteOrganization(user);
    await this.findOne(id, user);
    if ((this.prisma as any).documentDispatch?.updateMany) {
      await (this.prisma as any).documentDispatch.updateMany({
        where: {
          documentType: 'INVOICE',
          documentId: id,
          status: 'PENDING_APPROVAL',
        },
        data: {
          status: 'CANCELLED',
          errorMessage: 'Document deleted after request',
        },
      });
    }
    return this.prisma.invoice.update({
      where: { id, organizationId },
      data: { deletedAt: new Date() },
    });
  }

  async importRecords(
    records: Array<Record<string, unknown>>,
    user: AuthUser,
  ): Promise<{ imported: number; errors: string[] }> {
    const organizationId = this.requireWriteOrganization(user);
    let imported = 0;
    const errors: string[] = [];
    for (let i = 0; i < records.length; i++) {
      const r = records[i];
      const invoiceNo = typeof r.invoiceNo === 'string' ? r.invoiceNo : '';
      if (!invoiceNo) {
        errors.push(`Row ${i + 1}: 'invoiceNo' is required`);
        continue;
      }
      try {
        const totalAmount =
          typeof r.totalAmount === 'number'
            ? r.totalAmount
            : typeof r.totalAmount === 'string'
              ? Number(r.totalAmount)
              : 0;
        const taxAmount =
          typeof r.taxAmount === 'number'
            ? r.taxAmount
            : typeof r.taxAmount === 'string'
              ? Number(r.taxAmount)
              : 0;
        const discount =
          typeof r.discount === 'number'
            ? r.discount
            : typeof r.discount === 'string'
              ? Number(r.discount)
              : 0;
        const data: Prisma.InvoiceCreateInput = {
          organization: { connect: { id: organizationId } },
          invoiceNo,
          issueDate:
            typeof r.issueDate === 'string' || r.issueDate instanceof Date
              ? new Date(String(r.issueDate))
              : undefined,
          dueDate:
            typeof r.dueDate === 'string' || r.dueDate instanceof Date
              ? new Date(String(r.dueDate))
              : undefined,
          status: typeof r.status === 'string' ? r.status : 'DRAFT',
          customer: typeof r.customer === 'string' ? r.customer : undefined,
          subtotal: Math.max(0, totalAmount - taxAmount + discount),
          totalAmount,
          taxAmount,
          discount,
          paymentMethod:
            typeof r.paymentMethod === 'string' ? r.paymentMethod : undefined,
          notes: typeof r.notes === 'string' ? r.notes : undefined,
          user: { connect: { id: user.userId } },
        };

        await this.prisma.invoice.create({
          data,
        });
        imported++;
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : 'Unknown error';
        errors.push(`Row ${i + 1}: ${message}`);
      }
    }
    return { imported, errors };
  }

  async getByStatus(user: AuthUser) {
    const orgScope = this.resolveReadScope(user);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        ...(orgScope !== null ? { organizationId: orgScope } : {}),
        deletedAt: null,
      },
      include: includeRelations,
      orderBy: { createdAt: 'desc' },
    });
    const grouped = Object.fromEntries(
      STATUSES.map((status) => [status, []]),
    ) as Record<
      string,
      Array<
        Prisma.InvoiceGetPayload<{
          include: typeof includeRelations;
        }>
      >
    >;
    for (const inv of invoices) {
      const key = inv.status.toUpperCase();
      if (key in grouped) grouped[key].push(inv);
    }
    return grouped;
  }
}
