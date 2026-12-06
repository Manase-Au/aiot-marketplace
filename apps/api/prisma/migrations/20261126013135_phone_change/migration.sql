-- AlterEnum
ALTER TYPE "TokenType" ADD VALUE 'PHONE_CHANGE';

-- AlterTable
ALTER TABLE "VerificationToken" ADD COLUMN     "payload" TEXT;
