CREATE TYPE "CustomerRole" AS ENUM ('CUSTOMER', 'ADMIN');
ALTER TABLE "Customer" ADD COLUMN "role" "CustomerRole" NOT NULL DEFAULT 'CUSTOMER';
CREATE TABLE "AdminActivity" (
  "id" TEXT NOT NULL,
  "actorId" TEXT,
  "actorKind" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "resourceType" TEXT NOT NULL,
  "resourceId" TEXT NOT NULL,
  "summary" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AdminActivity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AdminActivity_actor_check" CHECK (("actorKind" = 'ADMIN' AND "actorId" IS NOT NULL) OR ("actorKind" = 'LOCAL_PROVISIONER' AND "actorId" IS NULL)),
  CONSTRAINT "AdminActivity_summary_object" CHECK (jsonb_typeof("summary") = 'object')
);
CREATE INDEX "AdminActivity_createdAt_id_idx" ON "AdminActivity"("createdAt", "id");
CREATE INDEX "AdminActivity_actorId_createdAt_idx" ON "AdminActivity"("actorId", "createdAt");
CREATE FUNCTION formlane_prevent_activity_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Administrative activity is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "AdminActivity_append_only" BEFORE UPDATE OR DELETE ON "AdminActivity" FOR EACH ROW EXECUTE FUNCTION formlane_prevent_activity_change();
