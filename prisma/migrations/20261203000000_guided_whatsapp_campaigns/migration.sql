ALTER TABLE "Campaign" ADD COLUMN "waTemplateConfig" TEXT;
ALTER TABLE "Campaign" ADD COLUMN "draftRequestId" TEXT;
ALTER TABLE "CampaignLead" ADD COLUMN "approvedRecipientHash" TEXT;

CREATE UNIQUE INDEX "Campaign_draftRequestId_key" ON "Campaign"("draftRequestId");
