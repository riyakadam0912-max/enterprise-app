import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import type { AuthUser } from '../common/types/auth';
import { PrismaService } from '../prisma/prisma.service';
import { AuditLogsService } from '../audit-logs/audit-logs.service';
import { GmailSender } from './gmail/gmail-sender.service';
import { DispatchPolicy } from './policy/dispatch-policy.service';
import { SenderResolver } from './sender-resolver.service';
import { DocumentHasher } from './document-hasher.service';
import { buildInvoicePdfBuffer } from '../invoices/invoice-pdf.utils';
import { buildQuotePdfBuffer } from '../quotes/quote-pdf.utils';
import { CreateDispatchDto, DispatchDocumentType } from './dispatch.dto';
import { Role } from '../common/enums/role.enum';
import { NotificationsService } from '../notifications/notifications.service';
import {
  createPublicQuoteToken,
  publicQuoteExpiry,
  publicQuoteUrl,
  hashPublicQuoteToken,
} from '../quotes/quote-public-token.utils';
import { normalisePhone, whatsappUrl } from './phone.utils';

@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: DispatchPolicy,
    private readonly resolver: SenderResolver,
    private readonly hasher: DocumentHasher,
    private readonly gmail: GmailSender,
    private readonly audit: AuditLogsService,
    @Optional() private readonly notifications?: NotificationsService,
  ) {}

  private async document(
    type: DispatchDocumentType,
    id: number,
    user: AuthUser,
  ) {
    if (user.organizationId == null)
      throw new BadRequestException('An organization is required');
    const where = { id, organizationId: user.organizationId, deletedAt: null };
    const result =
      type === DispatchDocumentType.INVOICE
        ? await this.prisma.invoice.findFirst({
            where,
            include: { businessUnit: true, customerRecord: true, items: true },
          })
        : await this.prisma.quote.findFirst({
            where,
            include: { businessUnit: true, customer: true, items: true },
          });
    if (!result) throw new NotFoundException(`${type} not found`);
    const doc = result as any;
    if (!(await this.policy.canSend(user, doc)))
      throw new ConflictException('You cannot send this document');
    return doc;
  }

  private hashable(type: DispatchDocumentType, doc: any) {
    return {
      type,
      id: doc.id,
      invoiceNo: doc.invoiceNo,
      quoteNo: doc.quoteNumber,
      name: doc.name,
      customerId: doc.customerId,
      customer: doc.customer,
      items: doc.items,
      subtotal: doc.subtotal,
      discount: doc.discount ?? doc.discountAmount,
      tax: doc.taxAmount,
      total: doc.totalAmount ?? doc.total,
      notes: doc.notes,
      terms: doc.termsAndConditions,
    };
  }

  async preview(type: DispatchDocumentType, id: number, user: AuthUser) {
    const doc = await this.document(type, id, user);
    const resolution = await this.resolver.resolve(doc, user);
    const recipient =
      doc.clientEmail ?? doc.customer?.email ?? doc.customerRecord?.email ?? '';
    const phone = doc.customerRecord?.phoneNumber ?? doc.customer?.phoneNumber;
    const whatsappText = `Hello ${doc.customer ?? doc.customer?.customerName ?? 'there'}, your ${type.toLowerCase()} is ready.`;
    let whatsappNumber: string | undefined;
    let waUrl: string | undefined;
    if (phone && !resolution.needsApproval) {
      whatsappNumber = normalisePhone(phone);
      waUrl = whatsappUrl(whatsappNumber, whatsappText);
    }
    return {
      type,
      id,
      from: resolution.from,
      needsApproval: resolution.needsApproval,
      reason: resolution.reason,
      recipients: recipient ? [recipient] : [],
      whatsappNumber,
      whatsappText: resolution.needsApproval ? undefined : whatsappText,
      waUrl,
    };
  }

  async sendEmail(dto: CreateDispatchDto, user: AuthUser) {
    if (user.organizationId == null)
      throw new BadRequestException('An organization is required');
    const doc = await this.document(dto.type, dto.id, user);
    const recent = await this.prisma.documentDispatch.count({
      where: {
        requestedById: user.userId,
        createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) },
        channel: 'EMAIL',
      },
    });
    if (recent >= 30)
      throw new HttpException(
        'Client dispatch rate limit exceeded',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const resolution = await this.resolver.resolve(doc, user);
    if (resolution.needsApproval)
      throw new ConflictException(
        'This send requires approval; create a request instead',
      );
    const to = dto.to.trim();
    const subject =
      dto.subject?.trim() ||
      `${dto.type === DispatchDocumentType.INVOICE ? 'Invoice' : 'Quote'} ${doc.invoiceNo ?? doc.id}`;
    const text =
      dto.message?.trim() ||
      `Please find your ${dto.type.toLowerCase()} attached.`;
    const pdf =
      dto.type === DispatchDocumentType.INVOICE
        ? await buildInvoicePdfBuffer({
            invoiceNo: doc.invoiceNo,
            customer:
              doc.customer ?? doc.customerRecord?.customerName ?? 'Customer',
            issueDate: String(doc.issueDate ?? '').slice(0, 10),
            dueDate: String(doc.dueDate ?? '').slice(0, 10),
            subtotal: String(doc.subtotal ?? 0),
            discount: String(doc.discount ?? 0),
            tax: String(doc.taxAmount ?? 0),
            totalAmount: String(doc.totalAmount ?? 0),
            companyName: doc.businessUnit?.legalName ?? 'Enterprise ERP',
            items: doc.items,
          })
        : await buildQuotePdfBuffer({
            quoteNumber: String(doc.id),
            quoteDate: String(doc.quoteDate ?? '').slice(0, 10),
            validTill: String(doc.validTill ?? '').slice(0, 10),
            customer: doc.customer?.customerName ?? 'Customer',
            companyName: doc.businessUnit?.legalName ?? 'Enterprise ERP',
            items: doc.items ?? [],
            subtotal: String(doc.subtotal ?? 0),
            discount: String(doc.discountAmount ?? 0),
            tax: String(doc.taxAmount ?? 0),
            adjustment: String(doc.adjustmentAmount ?? 0),
            total: String(doc.total ?? 0),
          });
    const hash = this.hasher.hash(this.hashable(dto.type, doc));
    if (doc.businessUnitId == null)
      throw new BadRequestException('The document has no business unit');
    const row = await this.prisma.documentDispatch.create({
      data: {
        organizationId: user.organizationId,
        businessUnitId: doc.businessUnitId,
        documentType: dto.type,
        documentId: doc.id,
        documentHash: hash,
        channel: 'EMAIL',
        status: 'SENDING',
        needsApproval: false,
        fromEmail: resolution.from,
        toEmails: [to],
        ccEmails: [],
        subject,
        bodyText: text,
        requestedById: user.userId,
        attempts: 1,
      },
    });
    try {
      const sent = await this.gmail.send({
        from: resolution.from,
        to: [to],
        subject,
        text,
        html: `<p>${text.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
        attachment: {
          filename: `${doc.invoiceNo ?? doc.id}.pdf`,
          content: pdf,
          contentType: 'application/pdf',
        },
      });
      const updated = await this.prisma.documentDispatch.update({
        where: { id: row.id },
        data: {
          status: 'SENT',
          providerMessageId: sent.messageId,
          sentAt: new Date(),
        },
      });
      if (dto.type === DispatchDocumentType.INVOICE && doc.status === 'DRAFT') {
        await this.prisma.invoice.update({
          where: { id: doc.id, organizationId: user.organizationId },
          data: { status: 'SENT' },
        });
      }
      if (dto.type === DispatchDocumentType.QUOTE && doc.status === 'DRAFT') {
        await this.prisma.quote.update({
          where: { id: doc.id, organizationId: user.organizationId },
          data: { status: 'SENT' },
        });
        await this.prisma.quoteStatusHistory.create({
          data: { quoteId: doc.id, status: 'SENT', source: 'DISPATCH' },
        });
      }
      await this.audit.logCustomAction({
        userId: user.userId,
        organizationId: user.organizationId,
        module: 'Client Dispatch',
        entityType: dto.type,
        entityId: doc.id,
        action: 'DISPATCH_SENT',
        description: `Client document sent from ${resolution.from}`,
        status: 'SUCCESS',
      });
      return updated;
    } catch (error) {
      await this.prisma.documentDispatch.update({
        where: { id: row.id },
        data: {
          status: 'FAILED',
          errorMessage:
            error instanceof Error ? error.message : 'Gmail send failed',
        },
      });
      throw error;
    }
  }

  async history(type: DispatchDocumentType, id: number, user: AuthUser) {
    await this.document(type, id, user);
    return this.prisma.documentDispatch.findMany({
      where: {
        organizationId: user.organizationId!,
        documentType: type,
        documentId: id,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async retry(id: number, user: AuthUser) {
    const row = await this.prisma.documentDispatch.findFirst({
      where: {
        id,
        organizationId: user.organizationId!,
        status: 'FAILED',
        channel: 'EMAIL',
      },
    });
    if (!row) throw new NotFoundException('Failed dispatch not found');
    return this.sendEmail(
      {
        type: row.documentType as DispatchDocumentType,
        id: row.documentId,
        to: row.toEmails[0],
        subject: row.subject ?? undefined,
        message: row.bodyText ?? undefined,
      },
      user,
    );
  }

  async requestApproval(dto: CreateDispatchDto, user: AuthUser) {
    if (user.organizationId == null)
      throw new BadRequestException('An organization is required');
    const doc = await this.document(dto.type, dto.id, user);
    const resolution = await this.resolver.resolve(doc, user);
    if (!resolution.needsApproval)
      throw new ConflictException('This document can be sent directly');
    const pdf =
      dto.type === DispatchDocumentType.INVOICE
        ? await buildInvoicePdfBuffer({
            invoiceNo: doc.invoiceNo,
            customer:
              doc.customer ?? doc.customerRecord?.customerName ?? 'Customer',
            issueDate: String(doc.issueDate ?? '').slice(0, 10),
            dueDate: String(doc.dueDate ?? '').slice(0, 10),
            subtotal: String(doc.subtotal ?? 0),
            discount: String(doc.discount ?? 0),
            tax: String(doc.taxAmount ?? 0),
            totalAmount: String(doc.totalAmount ?? 0),
            companyName: doc.businessUnit?.legalName ?? 'Enterprise ERP',
            items: doc.items,
          })
        : await buildQuotePdfBuffer({
            quoteNumber: String(doc.id),
            quoteDate: String(doc.quoteDate ?? '').slice(0, 10),
            validTill: String(doc.validTill ?? '').slice(0, 10),
            customer: doc.customer?.customerName ?? 'Customer',
            companyName: doc.businessUnit?.legalName ?? 'Enterprise ERP',
            items: doc.items ?? [],
            subtotal: String(doc.subtotal ?? 0),
            discount: String(doc.discountAmount ?? 0),
            tax: String(doc.taxAmount ?? 0),
            adjustment: String(doc.adjustmentAmount ?? 0),
            total: String(doc.total ?? 0),
          });
    const bodyText =
      dto.message?.trim() ||
      `Please find your ${dto.type.toLowerCase()} attached.`;
    const storedContent = JSON.stringify({
      text: bodyText,
      html: `<p>${bodyText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
      filename: `${doc.invoiceNo ?? doc.id}.pdf`,
      pdf: pdf.toString('base64'),
    });
    const row = await this.prisma.documentDispatch.create({
      data: {
        organizationId: user.organizationId,
        businessUnitId: doc.businessUnitId,
        documentType: dto.type,
        documentId: doc.id,
        documentHash: this.hasher.hash(this.hashable(dto.type, doc)),
        channel: 'EMAIL',
        status: 'PENDING_APPROVAL',
        needsApproval: true,
        fromEmail: resolution.from,
        toEmails: [dto.to],
        ccEmails: [],
        subject:
          dto.subject?.trim() || `${dto.type} ${doc.invoiceNo ?? doc.id}`,
        bodyText: storedContent,
        requestedById: user.userId,
      },
    });
    if (this.notifications) {
      const admins = await this.prisma.user.findMany({
        where: {
          organizationId: user.organizationId,
          role: { in: [Role.ADMIN, Role.SUPER_ADMIN] },
        },
        select: { id: true },
      });
      await this.notifications.sendNotification({
        organizationId: user.organizationId,
        recipientIds: admins.map((admin: { id: number }) => admin.id),
        type: 'APPROVAL',
        title: 'Client dispatch approval requested',
        message: `A ${dto.type.toLowerCase()} is waiting for approval.`,
        module: 'Client Dispatch',
        entityType: dto.type,
        entityId: doc.id,
      });
    }
    return row;
  }

  private isGroupAdmin(user: AuthUser) {
    return [Role.ADMIN, Role.SUPER_ADMIN].some(
      (role) => user.role === role || user.roles.includes(role),
    );
  }

  async requests(user: AuthUser) {
    if (!this.isGroupAdmin(user))
      throw new ConflictException('Only group admins can approve sends');
    return this.prisma.documentDispatch.findMany({
      where: {
        organizationId: user.organizationId!,
        status: 'PENDING_APPROVAL',
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async reject(id: number, reason: string | undefined, user: AuthUser) {
    if (!this.isGroupAdmin(user))
      throw new ConflictException('Only group admins can reject sends');
    if (!reason?.trim())
      throw new BadRequestException('A rejection reason is required');
    const pending = await this.prisma.documentDispatch.findFirst({
      where: {
        id,
        organizationId: user.organizationId!,
        status: 'PENDING_APPROVAL',
      },
      select: { requestedById: true, documentType: true, documentId: true },
    });
    const result = await this.prisma.documentDispatch.updateMany({
      where: {
        id,
        organizationId: user.organizationId!,
        status: 'PENDING_APPROVAL',
      },
      data: {
        status: 'REJECTED',
        rejectReason: reason.trim(),
        decidedById: user.userId,
        decidedAt: new Date(),
      },
    });
    if (pending)
      await this.notifications?.sendNotification({
        organizationId: user.organizationId!,
        recipientIds: [pending.requestedById],
        type: 'WARNING',
        title: 'Client dispatch rejected',
        message: reason.trim(),
        module: 'Client Dispatch',
        entityType: pending.documentType,
        entityId: pending.documentId,
      });
    return result;
  }

  async cancel(id: number, user: AuthUser) {
    return this.prisma.documentDispatch.updateMany({
      where: {
        id,
        organizationId: user.organizationId!,
        requestedById: user.userId,
        status: 'PENDING_APPROVAL',
      },
      data: {
        status: 'CANCELLED',
        decidedById: user.userId,
        decidedAt: new Date(),
      },
    });
  }

  async approve(id: number, user: AuthUser) {
    if (!this.isGroupAdmin(user))
      throw new ConflictException('Only group admins can approve sends');
    const row = await this.prisma.documentDispatch.findFirst({
      where: {
        id,
        organizationId: user.organizationId!,
      },
    });
    if (!row) throw new NotFoundException('Pending dispatch not found');
    if (row.status !== 'PENDING_APPROVAL')
      throw new ConflictException(
        'This approval request has already been decided',
      );
    const doc = await this.document(
      row.documentType as DispatchDocumentType,
      row.documentId,
      user,
    );
    if (
      this.hasher.hash(
        this.hashable(row.documentType as DispatchDocumentType, doc),
      ) !== row.documentHash
    ) {
      await this.prisma.documentDispatch.update({
        where: { id },
        data: {
          status: 'CANCELLED',
          decidedById: user.userId,
          decidedAt: new Date(),
          errorMessage: 'Document changed after approval request',
        },
      });
      throw new ConflictException(
        'Document changed after the request; approval was cancelled',
      );
    }
    try {
      const stored = (() => {
        try {
          return JSON.parse(row.bodyText ?? '{}') as {
            text?: string;
            html?: string;
            filename?: string;
            pdf?: string;
          };
        } catch {
          return {};
        }
      })();
      const gmailResult = await this.gmail.send({
        from: row.fromEmail ?? 'edadmin@ekdrishti.com',
        to: row.toEmails,
        cc: row.ccEmails,
        subject: row.subject ?? 'Client document',
        text: stored.text ?? row.bodyText ?? '',
        html:
          stored.html ??
          `<p>${(row.bodyText ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>`,
        attachment: stored.pdf
          ? {
              filename: stored.filename ?? 'document.pdf',
              content: Buffer.from(stored.pdf, 'base64'),
              contentType: 'application/pdf',
            }
          : undefined,
      });
      const updated = await this.prisma.documentDispatch.update({
        where: { id },
        data: {
          status: 'SENT',
          providerMessageId: gmailResult.messageId,
          decidedById: user.userId,
          decidedAt: new Date(),
          sentAt: new Date(),
          attempts: { increment: 1 },
        },
      });
      await this.notifications?.sendNotification({
        organizationId: user.organizationId!,
        recipientIds: [row.requestedById],
        type: 'SUCCESS',
        title: 'Client dispatch approved',
        message: 'Your client document dispatch was approved and sent.',
        module: 'Client Dispatch',
        entityType: row.documentType,
        entityId: row.documentId,
      });
      return updated;
    } catch (error) {
      await this.prisma.documentDispatch.update({
        where: { id },
        data: {
          status: 'FAILED',
          errorMessage:
            error instanceof Error ? error.message : 'Gmail send failed',
          decidedById: user.userId,
          decidedAt: new Date(),
          attempts: { increment: 1 },
        },
      });
      throw error;
    }
  }

  async createInvoicePublicLink(id: number, user: AuthUser) {
    const doc = await this.document(DispatchDocumentType.INVOICE, id, user);
    const token = createPublicQuoteToken();
    const expiresAt = publicQuoteExpiry(
      doc.dueDate ?? new Date(Date.now() + 30 * 86400000),
    );
    await this.prisma.invoicePublicLink.upsert({
      where: { invoiceId: id },
      create: { invoiceId: id, tokenHash: token.tokenHash, expiresAt },
      update: {
        tokenHash: token.tokenHash,
        expiresAt,
        revokedAt: null,
        lastAccessedAt: null,
      },
    });
    return { url: publicQuoteUrl(token.token), expiresAt };
  }

  async publicInvoice(token: string) {
    const link = await this.prisma.invoicePublicLink.findUnique({
      where: { tokenHash: hashPublicQuoteToken(token) },
      include: {
        invoice: {
          include: {
            customerRecord: true,
            items: true,
            organization: {
              select: { name: true, logoUrl: true, currency: true },
            },
          },
        },
      },
    });
    if (!link || link.revokedAt)
      throw new NotFoundException('Public invoice link not found');
    if (link.expiresAt <= new Date())
      throw new ConflictException('This invoice link has expired');
    await this.prisma.invoicePublicLink.update({
      where: { id: link.id },
      data: { lastAccessedAt: new Date() },
    });
    return {
      ...link.invoice,
      publicLink: { expiresAt: link.expiresAt, lastAccessedAt: new Date() },
    };
  }

  async publicInvoicePdf(token: string) {
    const invoice = await this.publicInvoice(token);
    return buildInvoicePdfBuffer({
      invoiceNo: invoice.invoiceNo,
      customer:
        invoice.customer ?? invoice.customerRecord?.customerName ?? 'Customer',
      issueDate: String(invoice.issueDate ?? '').slice(0, 10),
      dueDate: String(invoice.dueDate ?? '').slice(0, 10),
      subtotal: String(invoice.subtotal ?? 0),
      discount: String(invoice.discount ?? 0),
      tax: String(invoice.taxAmount ?? 0),
      totalAmount: String(invoice.totalAmount ?? 0),
      companyName: invoice.organization?.name ?? 'Enterprise ERP',
      items: invoice.items.map((item: any) => ({
        name: item.name,
        description: item.description,
        unit: item.unit,
        quantity: item.quantity,
        price: item.price,
        total: Math.max(0, item.quantity * item.price - item.discountAmount),
      })),
    });
  }

  async whatsappOpened(id: number, user: AuthUser) {
    const doc = await this.document(DispatchDocumentType.INVOICE, id, user);
    if (doc.businessUnitId == null)
      throw new BadRequestException('The document has no business unit');
    return this.prisma.documentDispatch.create({
      data: {
        organizationId: user.organizationId!,
        businessUnitId: doc.businessUnitId,
        documentType: 'INVOICE',
        documentId: id,
        documentHash: this.hasher.hash(
          this.hashable(DispatchDocumentType.INVOICE, doc),
        ),
        channel: 'WHATSAPP',
        status: 'WHATSAPP_OPENED',
        needsApproval: false,
        fromEmail: null,
        toEmails: [],
        ccEmails: [],
        subject: null,
        bodyText: null,
        requestedById: user.userId,
      },
    });
  }
}
