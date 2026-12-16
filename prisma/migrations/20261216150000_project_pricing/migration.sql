-- Work order pricing from the office's priced sheet
ALTER TABLE "Project" ADD COLUMN "priceStatus" TEXT;
ALTER TABLE "Project" ADD COLUMN "priceAmount" DECIMAL(14,2);
ALTER TABLE "Project" ADD COLUMN "priceNote" TEXT;
CREATE INDEX "Project_priceStatus_idx" ON "Project"("priceStatus");
