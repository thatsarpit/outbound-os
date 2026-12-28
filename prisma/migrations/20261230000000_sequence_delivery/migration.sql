ALTER TABLE "SequenceEnrollment" ADD COLUMN "deliveryConfig" TEXT;
CREATE INDEX "SequenceEnrollment_status_dueAt_idx" ON "SequenceEnrollment"("status", "dueAt");
