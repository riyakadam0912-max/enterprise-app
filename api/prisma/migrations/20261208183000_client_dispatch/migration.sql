ALTER TABLE "BusinessUnit" ADD COLUMN "legalName" TEXT, ADD COLUMN "gstin" TEXT, ADD COLUMN "pan" TEXT, ADD COLUMN "addressLines" TEXT, ADD COLUMN "phone" TEXT, ADD COLUMN "website" TEXT, ADD COLUMN "bankDetails" JSONB, ADD COLUMN "upiId" TEXT, ADD COLUMN "senderEmail" TEXT, ADD COLUMN "senderName" TEXT, ADD COLUMN "emailSignature" TEXT, ADD COLUMN "defaultEmailMessage" TEXT, ADD COLUMN "defaultWhatsappMessage" TEXT;
ALTER TABLE "Invoice" ADD COLUMN "businessUnitId" INTEGER;
ALTER TABLE "Quote" ADD COLUMN "businessUnitId" INTEGER;

CREATE TABLE "CustomerBusinessUnit" (
  "customerId" INTEGER NOT NULL,
  "businessUnitId" INTEGER NOT NULL,
  "organizationId" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerBusinessUnit_pkey" PRIMARY KEY ("customerId", "businessUnitId")
);
CREATE INDEX "CustomerBusinessUnit_organizationId_businessUnitId_idx" ON "CustomerBusinessUnit"("organizationId", "businessUnitId");
ALTER TABLE "CustomerBusinessUnit" ADD CONSTRAINT "CustomerBusinessUnit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerBusinessUnit" ADD CONSTRAINT "CustomerBusinessUnit_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerBusinessUnit" ADD CONSTRAINT "CustomerBusinessUnit_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "InvoicePublicLink" (
  "id" SERIAL NOT NULL,
  "invoiceId" INTEGER NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastAccessedAt" TIMESTAMP(3),
  CONSTRAINT "InvoicePublicLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "InvoicePublicLink_invoiceId_key" ON "InvoicePublicLink"("invoiceId");
CREATE UNIQUE INDEX "InvoicePublicLink_tokenHash_key" ON "InvoicePublicLink"("tokenHash");
CREATE INDEX "InvoicePublicLink_expiresAt_idx" ON "InvoicePublicLink"("expiresAt");
ALTER TABLE "InvoicePublicLink" ADD CONSTRAINT "InvoicePublicLink_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "DocumentDispatch" (
  "id" SERIAL NOT NULL,
  "organizationId" INTEGER NOT NULL,
  "businessUnitId" INTEGER NOT NULL,
  "documentType" TEXT NOT NULL,
  "documentId" INTEGER NOT NULL,
  "documentHash" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "needsApproval" BOOLEAN NOT NULL,
  "fromEmail" TEXT,
  "toEmails" TEXT[] NOT NULL,
  "ccEmails" TEXT[] NOT NULL,
  "subject" TEXT,
  "bodyText" TEXT,
  "whatsappNumber" TEXT,
  "whatsappText" TEXT,
  "requestedById" INTEGER NOT NULL,
  "decidedById" INTEGER,
  "decidedAt" TIMESTAMP(3),
  "rejectReason" TEXT,
  "providerMessageId" TEXT,
  "errorMessage" TEXT,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DocumentDispatch_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "DocumentDispatch_organizationId_status_idx" ON "DocumentDispatch"("organizationId", "status");
CREATE INDEX "DocumentDispatch_documentType_documentId_idx" ON "DocumentDispatch"("documentType", "documentId");
CREATE INDEX "DocumentDispatch_businessUnitId_createdAt_idx" ON "DocumentDispatch"("businessUnitId", "createdAt");
ALTER TABLE "DocumentDispatch" ADD CONSTRAINT "DocumentDispatch_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentDispatch" ADD CONSTRAINT "DocumentDispatch_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Quote" ADD CONSTRAINT "Quote_businessUnitId_fkey" FOREIGN KEY ("businessUnitId") REFERENCES "BusinessUnit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "Invoice_organizationId_businessUnitId_idx" ON "Invoice"("organizationId", "businessUnitId");
CREATE INDEX "Quote_organizationId_businessUnitId_idx" ON "Quote"("organizationId", "businessUnitId");
