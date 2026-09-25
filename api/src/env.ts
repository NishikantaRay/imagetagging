import { existsSync } from 'node:fs';

/** Load `.env` before any other module reads `process.env`. Several modules
 *  read it at import time (the default provider, the database path), so this
 *  must be the first import in server.ts. Variables already set in the real
 *  environment win over the file. */
if (existsSync('.env')) process.loadEnvFile('.env');
