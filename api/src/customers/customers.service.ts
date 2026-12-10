import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/types/auth';
import { Permission } from '../common/enums/permissions.enum';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import { OrganizationScopeService } from '../organizations/organization-scope.service';
import { BusinessUnitsService } from '../business-units/business-units.service';
import { Optional } from '@nestjs/common';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly organizationScope: OrganizationScopeService,
    @Optional() private readonly businessUnits?: BusinessUnitsService,
  ) {}

  private organizationId(user: AuthUser): number {
    if (!user.organizationId)
      throw new ForbiddenException('User has no associated organization');
    return user.organizationId;
  }

  private assertAccess(user: AuthUser, permission: Permission): void {
    const elevated = [
      Role.ADMIN,
      Role.SUPER_ADMIN,
      Role.COMPLIANCE_MANAGER,
    ].some((role) => role === user.role);
    if (!elevated && !user.permissions?.includes(permission)) {
      throw new ForbiddenException('Missing required customer permission');
    }
  }

  async create(dto: CreateCustomerDto, user: AuthUser) {
    this.assertAccess(user, Permission.CUSTOMER_CREATE);
    const organizationId = this.organizationId(user);
    if (
      this.businessUnits &&
      (!dto.businessUnitIds || dto.businessUnitIds.length === 0)
    ) {
      throw new BadRequestException('At least one business unit is required');
    }
    if (this.businessUnits && dto.businessUnitIds) {
      const units = await this.prisma.businessUnit.findMany({
        where: {
          id: { in: dto.businessUnitIds },
          organizationId,
          status: 'ACTIVE',
        },
        select: { id: true },
      });
      if (units.length !== new Set(dto.businessUnitIds).size) {
        throw new BadRequestException(
          'Business units must belong to the same organization',
        );
      }
    }
    const customer = await this.prisma.customer.create({
      data: {
        organizationId,
        customerName: dto.customerName.trim(),
        ...(dto.customerType && {
          customerType: dto.customerType,
        }),
        shortName: dto.shortName?.trim() || null,
        addressLine1: dto.addressLine1?.trim() || null,
        addressLine2: dto.addressLine2?.trim() || null,
        city: dto.city?.trim() || null,
        state: dto.state?.trim() || null,
        country: dto.country?.trim() || null,
        zipCode: dto.zipCode?.trim() || null,
        webAddress: dto.webAddress?.trim() || null,
        email: dto.email?.trim().toLowerCase() || null,
        phoneNumber: dto.phoneNumber?.trim() || null,
      },
    });
    if (this.businessUnits && dto.businessUnitIds) {
      const scope = await this.businessUnits.resolveScope(user);
      if (
        !scope.allUnits &&
        dto.businessUnitIds.some((id) => !scope.unitIds.includes(id))
      ) {
        throw new ForbiddenException(
          'You can only assign customers to accessible business units',
        );
      }
      await this.prisma.customerBusinessUnit.createMany({
        data: dto.businessUnitIds.map((businessUnitId) => ({
          customerId: customer.id,
          businessUnitId,
          organizationId,
        })),
      });
    }
    return customer;
  }

  async findAll(user: AuthUser) {
    const organizationId = this.organizationId(user);
    const organizationIds =
      await this.organizationScope.getRelatedOrganizationIds(organizationId);
    const scope = this.businessUnits
      ? await this.businessUnits.resolveScope(user)
      : null;
    return this.prisma.customer.findMany({
      where: {
        organizationId: { in: organizationIds },
        deletedAt: null,
        ...(scope && !scope.allUnits
          ? {
              businessUnitAssignments: {
                some: { businessUnitId: { in: scope.unitIds } },
              },
            }
          : {}),
      },
      include: { _count: { select: { projects: true, clientProfiles: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async findOne(id: number, user: AuthUser) {
    const organizationIds =
      await this.organizationScope.getRelatedOrganizationIds(
        this.organizationId(user),
      );
    const scope = this.businessUnits
      ? await this.businessUnits.resolveScope(user)
      : null;
    const customer = await this.prisma.customer.findFirst({
      where: {
        id,
        organizationId: { in: organizationIds },
        deletedAt: null,
        ...(scope && !scope.allUnits
          ? {
              businessUnitAssignments: {
                some: { businessUnitId: { in: scope.unitIds } },
              },
            }
          : {}),
      },
      include: {
        projects: { select: { id: true, projectName: true, status: true } },
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }

  async update(id: number, dto: UpdateCustomerDto, user: AuthUser) {
    this.assertAccess(user, Permission.CUSTOMER_UPDATE);
    await this.findOwnedOne(id, user);
    return this.prisma.customer.update({
      where: { id },
      data: {
        ...(dto.customerName !== undefined && {
          customerName: dto.customerName.trim(),
        }),
        ...(dto.shortName !== undefined && {
          shortName: dto.shortName?.trim() || null,
        }),
        ...(dto.customerType !== undefined && {
          customerType: dto.customerType,
        }),
        ...(dto.addressLine1 !== undefined && {
          addressLine1: dto.addressLine1.trim(),
        }),
        ...(dto.addressLine2 !== undefined && {
          addressLine2: dto.addressLine2?.trim() || null,
        }),
        ...(dto.city !== undefined && { city: dto.city.trim() }),
        ...(dto.state !== undefined && { state: dto.state.trim() }),
        ...(dto.country !== undefined && { country: dto.country.trim() }),
        ...(dto.zipCode !== undefined && { zipCode: dto.zipCode.trim() }),
        ...(dto.webAddress !== undefined && {
          webAddress: dto.webAddress?.trim() || null,
        }),
        ...(dto.email !== undefined && {
          email: dto.email?.trim().toLowerCase() || null,
        }),
        ...(dto.phoneNumber !== undefined && {
          phoneNumber: dto.phoneNumber?.trim() || null,
        }),
      },
    });
  }

  async remove(id: number, user: AuthUser) {
    this.assertAccess(user, Permission.CUSTOMER_DELETE);
    await this.findOwnedOne(id, user);
    return this.prisma.customer.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
  }

  private async findOwnedOne(id: number, user: AuthUser) {
    const scope = this.businessUnits
      ? await this.businessUnits.resolveScope(user)
      : null;
    const customer = await this.prisma.customer.findFirst({
      where: {
        id,
        organizationId: this.organizationId(user),
        deletedAt: null,
        ...(scope && !scope.allUnits
          ? {
              businessUnitAssignments: {
                some: { businessUnitId: { in: scope.unitIds } },
              },
            }
          : {}),
      },
    });
    if (!customer) throw new NotFoundException('Customer not found');
    return customer;
  }
}
