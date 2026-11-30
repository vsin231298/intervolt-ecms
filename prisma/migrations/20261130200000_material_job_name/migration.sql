-- AlterTable
ALTER TABLE "MaterialRequest" ADD COLUMN     "jobName" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'REQUEST',
ALTER COLUMN "projectId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "MaterialRequestFile" (
    "id" TEXT NOT NULL,
    "materialRequestId" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'PHOTO',
    "fileName" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageKey" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MaterialRequestFile_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MaterialRequestFile_materialRequestId_idx" ON "MaterialRequestFile"("materialRequestId");

-- AddForeignKey
ALTER TABLE "MaterialRequestFile" ADD CONSTRAINT "MaterialRequestFile_materialRequestId_fkey" FOREIGN KEY ("materialRequestId") REFERENCES "MaterialRequest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

