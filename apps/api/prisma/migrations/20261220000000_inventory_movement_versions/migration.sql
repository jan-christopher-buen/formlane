BEGIN;
LOCK TABLE "InventoryMovement" IN ACCESS EXCLUSIVE MODE;
ALTER TABLE "InventoryMovement" ADD COLUMN "resultingVersion" INTEGER;
-- Opening entries were created with the initial inventory version. Other
-- legacy movements have no recorded version and cannot be reconstructed safely.
DROP TRIGGER "InventoryMovement_immutable" ON "InventoryMovement";
UPDATE "InventoryMovement" SET "resultingVersion" = 1 WHERE "reason" = 'OPENING_BALANCE' AND "actorKind" = 'SYSTEM';
CREATE TRIGGER "InventoryMovement_immutable" BEFORE UPDATE OR DELETE ON "InventoryMovement" FOR EACH ROW EXECUTE FUNCTION formlane_inventory_movement_immutable();
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_version_positive" CHECK ("resultingVersion" IS NULL OR "resultingVersion" > 0);
CREATE UNIQUE INDEX "InventoryMovement_inventoryId_resultingVersion_key" ON "InventoryMovement"("inventoryId", "resultingVersion");
CREATE FUNCTION formlane_inventory_movement_version_required() RETURNS trigger AS $$
BEGIN
  IF NEW."resultingVersion" IS NULL THEN
    RAISE EXCEPTION 'New inventory movements require a resulting version';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "InventoryMovement_version_required" BEFORE INSERT ON "InventoryMovement" FOR EACH ROW EXECUTE FUNCTION formlane_inventory_movement_version_required();
COMMIT;
