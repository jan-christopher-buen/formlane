-- Support bounded dashboard date filters and deterministic recent-order retrieval.
CREATE INDEX "Order_createdAt_id_idx" ON "Order"("createdAt", "id");
