import { DatabaseSync } from 'node:sqlite';
import '../src/bootstrapEnv.js';
import { databaseFilename } from '../src/utils/instanceSecrets.js';
import { sealBrowserChatContent } from '../src/utils/browserChatEncryption.js';

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the instance database.');
const db = new DatabaseSync(databaseFilename());
let updated = 0;
try {
  db.exec('PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;');
  const nextBatch = db.prepare(`SELECT id, content FROM Message
    WHERE channel = 'webchat' AND browserChatContent IS NULL AND content <> ''
    AND id > ? ORDER BY id LIMIT 200`);
  const encrypt = db.prepare("UPDATE Message SET content = '', browserChatContent = ? WHERE id = ?");
  let afterId = 0;
  while (true) {
    db.exec('BEGIN IMMEDIATE');
    let batch;
    try {
      batch = nextBatch.all(afterId);
      for (const message of batch) {
        encrypt.run(sealBrowserChatContent(message, message.content), message.id);
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    updated += batch.length;
    if (batch.length < 200) break;
    afterId = batch.at(-1).id;
  }
} finally {
  db.close();
}
console.log(`Encrypted ${updated} Browser chat messages.`);
