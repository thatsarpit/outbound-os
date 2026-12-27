import 'dotenv/config';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { sqliteDatabaseUrl } from '../prisma/database-url.mjs';
import { maintainBrevoKeys } from '../src/services/brevoCredentialMigration.js';

let db;
try {
  const { values } = parseArgs({ options: {
    workspace: { type: 'string' }, apply: { type: 'boolean' }, rotate: { type: 'boolean' },
  } });
  if (!existsSync(sqliteDatabaseUrl().slice(5))) throw new Error();
  const { createPrismaClient } = await import('../src/utils/createPrismaClient.js');
  db = createPrismaClient();
  console.log(JSON.stringify(await maintainBrevoKeys(db, values)));
} catch {
  console.error('Stopped. Check the workspace ID, database, encryption keys and separate IMAP credentials.');
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
}
