-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "MaterialRequestStatus" ADD VALUE 'PROCESSED';
ALTER TYPE "MaterialRequestStatus" ADD VALUE 'DELIVERED';
ALTER TYPE "MaterialRequestStatus" ADD VALUE 'RECEIVED';

-- AlterTable
ALTER TABLE "MaterialRequest" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "deliveredById" TEXT,
ADD COLUMN     "officeNote" TEXT,
ADD COLUMN     "processedAt" TIMESTAMP(3),
ADD COLUMN     "processedById" TEXT,
ADD COLUMN     "receivedAt" TIMESTAMP(3),
ADD COLUMN     "receivedById" TEXT,
ADD COLUMN     "receivedNote" TEXT;

