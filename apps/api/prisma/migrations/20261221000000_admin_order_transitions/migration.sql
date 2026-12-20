-- Add versioned administrator transitions without changing existing orders.
ALTER TABLE "Order" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
CREATE TRIGGER "Order_version_increment" BEFORE UPDATE ON "Order" FOR EACH ROW EXECUTE FUNCTION formlane_increment_catalog_version();
ALTER TABLE "OrderStatusHistory" ADD COLUMN "actorId" TEXT, ADD COLUMN "reason" TEXT;
CREATE TABLE "OrderAdminTransition" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "status" "OrderStatus" NOT NULL,
  "version" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "OrderAdminTransition_actorId_idempotencyKey_key" ON "OrderAdminTransition"("actorId", "idempotencyKey");
CREATE INDEX "OrderAdminTransition_orderId_idx" ON "OrderAdminTransition"("orderId");
