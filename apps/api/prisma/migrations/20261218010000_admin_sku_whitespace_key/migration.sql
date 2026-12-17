-- Also prevent collisions with legacy SKUs surrounded by tabs or other whitespace.
CREATE UNIQUE INDEX "ProductVariant_normalized_sku_whitespace_key"
ON "ProductVariant" (upper(regexp_replace("sku", '^[[:space:]]+|[[:space:]]+$', '', 'g')));
