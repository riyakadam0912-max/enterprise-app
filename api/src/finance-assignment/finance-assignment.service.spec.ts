import { Role } from '../common/enums/role.enum';
import { FinanceAssignmentService } from './finance-assignment.service';

const admin = {
  userId: 1,
  id: 1,
  role: Role.ADMIN,
  roles: [Role.ADMIN],
  organizationId: 1,
} as any;
const employee = { ...admin, role: Role.EMPLOYEE, roles: [Role.EMPLOYEE] };

describe('FinanceAssignmentService', () => {
  it('rejects non-group admins', async () => {
    const service = new FinanceAssignmentService({} as any, {} as any);
    await expect(service.unassigned(employee)).rejects.toThrow(
      'Only group admins',
    );
  });

  it('returns unassigned records and units', async () => {
    const prisma = {
      customer: { findMany: jest.fn().mockResolvedValue([{ id: 1 }]) },
      quote: { findMany: jest.fn().mockResolvedValue([{ id: 2 }]) },
      invoice: { findMany: jest.fn().mockResolvedValue([{ id: 3 }]) },
      businessUnit: { findMany: jest.fn().mockResolvedValue([{ id: 4 }]) },
    };
    const result = await new FinanceAssignmentService(
      prisma as any,
      {} as any,
    ).unassigned(admin);
    expect(result.counts).toEqual({ customers: 1, quotes: 1, invoices: 1 });
    expect(result.units).toHaveLength(1);
  });

  it('rejects a unit from another organization before transaction', async () => {
    const prisma = {
      businessUnit: { findMany: jest.fn().mockResolvedValue([]) },
      $transaction: jest.fn(),
    };
    await expect(
      new FinanceAssignmentService(prisma as any, {} as any).assign(
        { invoices: [{ documentId: 3, businessUnitId: 9 }] },
        admin,
      ),
    ).rejects.toThrow('belong to the organization');
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });
});
