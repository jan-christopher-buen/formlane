-- Preflight existing data for case/whitespace SKU collisions before deployment.
ALTER TABLE "Product" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "ProductVariant" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX "ProductVariant_normalized_sku_key" ON "ProductVariant" (upper(btrim("sku")));
CREATE FUNCTION formlane_increment_catalog_version() RETURNS trigger AS $$
BEGIN
  NEW."version" := OLD."version" + 1;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "Product_version_increment" BEFORE UPDATE ON "Product" FOR EACH ROW EXECUTE FUNCTION formlane_increment_catalog_version();
CREATE TRIGGER "ProductVariant_version_increment" BEFORE UPDATE ON "ProductVariant" FOR EACH ROW EXECUTE FUNCTION formlane_increment_catalog_version();
