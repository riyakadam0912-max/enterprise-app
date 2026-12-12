import { BadRequestException, Injectable } from '@nestjs/common';
import { Role } from '../common/enums/role.enum';
import type { AuthUser } from '../common/types/auth';
import { PrismaService } from '../prisma/prisma.service';

export type DispatchDocument = {
  customerId?: number | null;
  businessUnitId?: number | null;
  businessUnit?: { senderEmail?: string | null } | null;
  organizationId: number;
};

export type SenderResolution = {
  from: string;
  needsApproval: boolean;
  reason: string;
};

@Injectable()
export class SenderResolver {
  constructor(private readonly prisma: PrismaService) {}

  private isGroupAdmin(user: AuthUser) {
    return (
      user.role === Role.ADMIN ||
      user.role === Role.SUPER_ADMIN ||
      user.roles.includes(Role.ADMIN) ||
      user.roles.includes(Role.SUPER_ADMIN)
    );
  }

  private allowedSenders() {
    return (process.env.GMAIL_ALLOWED_SENDERS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean);
  }

  async resolve(
    document: DispatchDocument,
    actor: AuthUser,
  ): Promise<SenderResolution> {
    const unitIds = document.customerId
      ? (
          await this.prisma.customerBusinessUnit.findMany({
            where: { customerId: document.customerId },
            select: { businessUnitId: true },
          })
        ).map((row) => row.businessUnitId)
      : document.businessUnitId
        ? [document.businessUnitId]
        : [];
    if (unitIds.length === 0)
      throw new BadRequestException(
        'The document customer has no business unit',
      );

    const groupSender = (
      process.env.GROUP_SENDER_EMAIL ?? 'edadmin@ekdrishti.com'
    )
      .trim()
      .toLowerCase();
    const from =
      unitIds.length > 1
        ? groupSender
        : (document.businessUnit?.senderEmail ?? '').trim().toLowerCase();
    if (!from)
      throw new BadRequestException('The business unit has no sender mailbox');
    if (!this.allowedSenders().includes(from))
      throw new BadRequestException('The sender mailbox is not approved');

    return {
      from,
      needsApproval: from === groupSender && !this.isGroupAdmin(actor),
      reason:
        unitIds.length > 1
          ? 'Customer belongs to multiple business units'
          : 'Single business unit sender',
    };
  }
}
