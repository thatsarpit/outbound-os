import { once } from 'node:events';
import app from '../../src/api.js';
import prisma from '../../src/utils/prismaClient.js';

const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');

const { port } = server.address();
process.stdout.write(`READY ${JSON.stringify({ origin: `http://127.0.0.1:${port}` })}\n`);

async function shutdown() {
  await new Promise(resolve => server.close(resolve));
  await prisma.$disconnect().catch(() => {});
  process.exit(0);
}

process.on('SIGTERM', () => { void shutdown(); });
process.on('SIGINT', () => { void shutdown(); });
