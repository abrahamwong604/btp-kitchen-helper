import { serve } from '@hono/node-server';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { ClassService } from './classes.js';
import { openDb } from './db.js';
import { buildPriceAllowlist, loadClasses } from './knowledge.js';
import { VenueBlocklist } from './venues.js';

try {
  process.loadEnvFile?.('.env');
} catch {
  // no .env file: use the process environment
}

const apiKey = process.env.TOOLS_API_KEY ?? '';
if (!apiKey) {
  console.error('TOOLS_API_KEY is not set. Copy .env.example to .env and set it.');
  process.exit(1);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const db = openDb(process.env.DB_PATH || path.join(root, 'data', 'tools.db'));
const venues = new VenueBlocklist();
const classes = new ClassService({
  classes: loadClasses(),
  db,
  venues,
  fetchImpl: fetch,
  live: process.env.ACTIVENET_LIVE !== 'false',
});

const app = createApp({
  apiKey,
  classes,
  db,
  venues,
  allowlist: buildPriceAllowlist(),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || undefined,
});

const port = Number(process.env.PORT || 8787);
// Loopback only by default: reach it through a tunnel (HTTPS) rather than exposing plain HTTP on the network.
const hostname = process.env.HOST || '127.0.0.1';
serve({ fetch: app.fetch, port, hostname }, () => {
  console.log(`BTP tools server on http://${hostname}:${port} (OpenAPI at /openapi.json)`);
});

classes.warm().then(
  ({ ok, failed }) => console.log(`ActiveNet warm-up: ${ok} classes refreshed, ${failed} fell back to "check the page"`),
  () => console.log('ActiveNet warm-up failed; seats fall back to "check the page"'),
);
