import { Injectable } from '@nestjs/common';
import { Role } from '../../common/enums/role.enum';
import type { AuthUser } from '../../common/types/auth';
import { PrismaService } from '../../prisma/prisma.service';

export interface DispatchDocument {
  organizationId: number;
  businessUnitId: number | null | undefined;
}

@Injectable()
export class DispatchPolicy {
  constructor(private readonly prisma: PrismaService) {}
  isGroupAdmin(user: AuthUser): boolean {
    const wide = new Set<Role>([Role.ADMIN, Role.SUPER_ADMIN]);
    return (
      wide.has(user.role) || user.roles.some((role) => wide.has(role as Role))
    );
  }
  async canSend(user: AuthUser, document: DispatchDocument): Promise<boolean> {
    if (
      user.organizationId !== document.organizationId ||
      this.isGroupAdmin(user)
    )
      return (
        user.organizationId === document.organizationId &&
        this.isGroupAdmin(user)
      );
    if (document.businessUnitId == null) return false;
    const assignment = await this.prisma.businessUnitAdmin.findFirst({
      where: {
        userId: user.userId,
        organizationId: document.organizationId,
        businessUnitId: document.businessUnitId,
      },
      select: { id: true },
    });
    return Boolean(assignment);
  }
}
