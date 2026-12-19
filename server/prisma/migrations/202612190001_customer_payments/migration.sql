ALTER TABLE "User" ADD COLUMN "sessionHash" TEXT;
ALTER TABLE "User" ADD COLUMN "sessionUntil" DATETIME;
CREATE UNIQUE INDEX "User_sessionHash_key" ON "User"("sessionHash");
ALTER TABLE "Order" ADD COLUMN "paymentRef" TEXT;
CREATE UNIQUE INDEX "Order_paymentRef_key" ON "Order"("paymentRef");
