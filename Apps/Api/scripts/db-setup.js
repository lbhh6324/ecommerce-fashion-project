// Creates the database named in DATABASE_URL (if it does not exist), then loads schema.sql and seed_data.sql.
//   npm run db:setup -w @eyeloop/api              first install
//   npm run db:setup -w @eyeloop/api -- --reset   DROPS every table and loads everything again (demo data only!)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { setupContent } from "./content-setup.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Copy apps/api/.env.example to apps/api/.env and fill it in.");
  process.exit(1);
}
const reset = process.argv.includes("--reset");
const target = new URL(url);
const dbName = decodeURIComponent(target.pathname.slice(1));

async function ensureDatabase() {
  const admin = new URL(url);
  admin.pathname = "/postgres";
  const client = new pg.Client({ connectionString: admin.toString() });
  try {
    await client.connect();
  } catch (e) {
    // a hosted database (Neon, Supabase) already exists and may not allow this connection
    console.log(`(skip create database: ${e.message})`);
    return;
  }
  const found = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
  if (!found.rowCount) {
    await client.query(`CREATE DATABASE "${dbName.replace(/"/g, '""')}"`);
    console.log(`created database ${dbName}`);
  }
  await client.end();
}

await ensureDatabase();
const client = new pg.Client({ connectionString: url, ssl: /sslmode=require|neon\.tech|supabase\.co/.test(url) ? { rejectUnauthorized: false } : undefined });
await client.connect();
const existing = await client.query("SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'orders'");
if (existing.rowCount && !reset) {
  console.log("The database already has the EYELOOP tables. Nothing changed. Use --reset to drop and reload the demo data.");
  await client.end();
  process.exit(0);
}
if (reset) {
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  console.log("dropped every table (reset)");
}
await client.query(fs.readFileSync(path.join(here, "..", "db", "schema.sql"), "utf8"));
console.log("loaded schema.sql");
await client.query(fs.readFileSync(path.join(here, "..", "db", "seed_data.sql"), "utf8"));
console.log("loaded seed_data.sql");
await setupContent(client);
const counts = await client.query("SELECT (SELECT count(*) FROM items) AS items, (SELECT count(*) FROM orders) AS orders, (SELECT count(*) FROM staff) AS staff");
console.log(counts.rows[0]);
await client.end();