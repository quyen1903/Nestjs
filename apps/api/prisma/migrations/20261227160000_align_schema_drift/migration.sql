-- Bring migrated databases in line with schema.prisma.
-- RENAME preserves existing shops and keeps the foreign keys that point at them.
ALTER TABLE "shop_business" RENAME COLUMN "accountId" TO "account_id";
ALTER TABLE "shop_business" RENAME CONSTRAINT "shop_business_accountId_fkey" TO "shop_business_account_id_fkey";

-- Different shops may sell products with the same name.
DROP INDEX "Spu_name_brandId_key";
DROP INDEX "Spu_name_key";
