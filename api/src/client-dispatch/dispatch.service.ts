import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  HttpException,
  HttpStatus,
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

@Injectable()
export class DispatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly policy: DispatchPolicy,
    private readonly resolver: SenderResolver,
    private readonly hasher: DocumentHasher,
    private readonly gmail: GmailSender,
    private readonly audit: AuditLogsService,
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
    return {
      type,
      id,
      from: resolution.from,
      needsApproval: resolution.needsApproval,
      reason: resolution.reason,
      recipients: recipient ? [recipient] : [],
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
}
