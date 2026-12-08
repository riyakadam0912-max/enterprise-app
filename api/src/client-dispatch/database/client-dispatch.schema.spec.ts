import { PrismaClient } from '@prisma/client';

describe('Client Dispatch schema', () => {
  it('exposes the new Prisma models', () => {
    const prisma = new PrismaClient();
    expect(prisma.customerBusinessUnit).toBeDefined();
    expect(prisma.invoicePublicLink).toBeDefined();
    expect(prisma.documentDispatch).toBeDefined();
    return prisma.$disconnect();
  });
});
