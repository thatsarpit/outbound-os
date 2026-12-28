CREATE TABLE "BrevoCredential" (
  "senderId" INTEGER NOT NULL PRIMARY KEY,
  "sealedKey" BLOB NOT NULL,
  CONSTRAINT "BrevoCredential_senderId_fkey" FOREIGN KEY ("senderId") REFERENCES "EmailAccount" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
