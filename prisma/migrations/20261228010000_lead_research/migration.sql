CREATE TABLE "LeadResearch" (
    "leadId" INTEGER NOT NULL PRIMARY KEY,
    "version" INTEGER NOT NULL DEFAULT 1,
    "researchNotes" TEXT,
    "decisionMaker" TEXT,
    "decisionMakerRole" TEXT,
    "website" TEXT,
    "instagram" TEXT,
    "linkedIn" TEXT,
    "googleRating" REAL,
    "googleReviewCount" INTEGER,
    "angle" TEXT,
    "competitor" TEXT,
    "competitorGap" TEXT,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LeadResearch_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "Lead" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
