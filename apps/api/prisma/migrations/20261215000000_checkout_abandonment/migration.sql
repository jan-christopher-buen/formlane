-- CreateTable
CREATE TABLE "CheckoutAbandonment" (
    "customerId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CheckoutAbandonment_pkey" PRIMARY KEY ("customerId","key")
);

-- AddForeignKey
ALTER TABLE "CheckoutAbandonment" ADD CONSTRAINT "CheckoutAbandonment_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

