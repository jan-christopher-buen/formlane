ALTER TABLE "Inventory" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
CREATE TRIGGER "Inventory_version_increment" BEFORE UPDATE ON "Inventory" FOR EACH ROW EXECUTE FUNCTION formlane_increment_catalog_version();

CREATE TABLE "InventoryMovement" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "inventoryId" TEXT NOT NULL REFERENCES "Inventory"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "quantityBefore" INTEGER NOT NULL,
  "adjustment" INTEGER NOT NULL,
  "quantityAfter" INTEGER NOT NULL,
  "reason" TEXT NOT NULL,
  "notes" TEXT,
  "actorId" TEXT,
  "actorKind" TEXT NOT NULL,
  "reference" TEXT,
  "idempotencyKey" TEXT,
  "requestHash" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InventoryMovement_balance_check" CHECK ("quantityBefore" >= 0 AND "quantityAfter" >= 0 AND "quantityBefore"::bigint + "adjustment"::bigint = "quantityAfter"::bigint)
);
CREATE UNIQUE INDEX "InventoryMovement_actorId_idempotencyKey_key" ON "InventoryMovement"("actorId", "idempotencyKey");
CREATE INDEX "InventoryMovement_inventoryId_createdAt_id_idx" ON "InventoryMovement"("inventoryId", "createdAt", "id");
INSERT INTO "InventoryMovement" ("id", "inventoryId", "quantityBefore", "adjustment", "quantityAfter", "reason", "actorKind")
SELECT 'opening-' || id, id, 0, quantity, quantity, 'OPENING_BALANCE', 'SYSTEM' FROM "Inventory";
CREATE FUNCTION formlane_inventory_movement_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'Inventory movements are append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "InventoryMovement_immutable" BEFORE UPDATE OR DELETE ON "InventoryMovement" FOR EACH ROW EXECUTE FUNCTION formlane_inventory_movement_immutable();
CREATE TRIGGER "InventoryMovement_no_truncate" BEFORE TRUNCATE ON "InventoryMovement" FOR EACH STATEMENT EXECUTE FUNCTION formlane_inventory_movement_immutable();
