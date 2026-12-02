CREATE TYPE "ResignationStatus" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN', 'OFFBOARDING_SCHEDULED', 'COMPLETED');

CREATE TABLE "Resignation" (
    "id" SERIAL NOT NULL,
    "employeeId" INTEGER NOT NULL,
    "organizationId" INTEGER NOT NULL,
    "resignationDate" DATE NOT NULL,
    "proposedLastWorkingDate" DATE NOT NULL,
    "confirmedLastWorkingDate" DATE,
    "reason" TEXT NOT NULL,
    "remarks" TEXT,
    "status" "ResignationStatus" NOT NULL DEFAULT 'SUBMITTED',
    "submittedByUserId" INTEGER NOT NULL,
    "reviewedByUserId" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "rejectionReason" TEXT,
    "offboardingSummary" JSONB,
    "completedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Resignation_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Resignation_organizationId_status_createdAt_idx" ON "Resignation"("organizationId", "status", "createdAt");
CREATE INDEX "Resignation_employeeId_status_idx" ON "Resignation"("employeeId", "status");

ALTER TABLE "Resignation" ADD CONSTRAINT "Resignation_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Resignation" ADD CONSTRAINT "Resignation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Resignation" ADD CONSTRAINT "Resignation_submittedByUserId_fkey" FOREIGN KEY ("submittedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Resignation" ADD CONSTRAINT "Resignation_reviewedByUserId_fkey" FOREIGN KEY ("reviewedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
