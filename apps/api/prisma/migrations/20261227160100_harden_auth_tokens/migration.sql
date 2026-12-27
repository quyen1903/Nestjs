-- Store only digests of refresh tokens and reset tokens.
-- Not reversible: raw tokens cannot be recovered. Rolling back means restoring a
-- backup, or re-adding the column and having users log in again.
UPDATE "key_tokens" SET "refresh_token" = encode(sha256(convert_to("refresh_token", 'UTF8')), 'hex');
UPDATE "refresh_tokens_used" SET "refresh_token" = encode(sha256(convert_to("refresh_token", 'UTF8')), 'hex');

-- Provider tokens are not used by the application.
UPDATE "social_authentication" SET "access_token" = NULL, "refresh_token" = NULL;

-- Outstanding reset links live for one hour and used another digest, so drop them.
DELETE FROM "password_resets" WHERE "is_used" = false;

ALTER TABLE "password_resets" DROP COLUMN "token";
ALTER TABLE "password_resets" ADD COLUMN "is_active" BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX "password_resets_token_hash_key" ON "password_resets"("token_hash");
