// Adds the content tables (db/content.sql) and fills the ones that are empty from db/content-seed.json.
// Runs at every release: it never changes content that is already there.
//   npm run db:content -w @eyeloop/api
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import pg from "pg";

const file = (name) => fs.readFileSync(new URL(`../db/${name}`, import.meta.url), "utf8");

export async function setupContent(client) {
  await client.query(file("content.sql"));
  const seed = JSON.parse(file("content-seed.json"));
  // the stores come from the store list of this database, not from the file
  const { rows: stores } = await client.query("SELECT code, name FROM locations WHERE is_active ORDER BY code");
  const note = "Giờ mở cửa là giả định, chờ EYELOOP xác nhận";
  seed.docs["cua-hang"] = { items: stores.map((s) => ({ id: `s-${s.code}`, title: s.name, detail: "08:30 – 19:00 hằng ngày", link: s.code, visible: true, draft: false, note })) };
  let added = 0;
  for (const [key, data] of Object.entries(seed.docs)) {
    const r = await client.query(`INSERT INTO content_docs (key, draft, published, status, version) VALUES ($1, $2, $2, 'published', 1) ON CONFLICT DO NOTHING`, [key, data]);
    if (r.rowCount) await client.query(`INSERT INTO content_versions (key, version, data) VALUES ($1, 1, $2)`, [key, data]);
    added += r.rowCount;
  }
  // policies start as drafts: the website keeps its built-in page until a complete text is approved
  for (const [slug, body] of Object.entries(seed.policies)) {
    const r = await client.query(`INSERT INTO content_docs (key, draft) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [`policy:${slug}`, { body }]);
    added += r.rowCount;
  }
  const { rows } = await client.query("SELECT count(*)::int AS n FROM articles");
  if (!rows[0].n) {
    for (const a of seed.articles) {
      const at = `${a.live.date}T08:00:00+07:00`;
      await client.query(
        `INSERT INTO articles (slug, title, summary, category, cover, cover_alt, takeaways, body, faq, products, featured, status, author_name, published_at, live, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'published','Ban biên tập',$12,$13,$12)`,
        [a.slug, a.title, a.summary, a.category, a.cover, a.cover_alt, a.takeaways, a.body, a.faq, a.products, a.featured, at, a.live],
      );
    }
    added += seed.articles.length;
  }
  console.log(`content: ${added} new entries`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set.");
  const client = new pg.Client({ connectionString: url, ssl: /sslmode=require|neon\.tech|supabase\.co/.test(url) ? { rejectUnauthorized: false } : undefined });
  await client.connect();
  try {
    await client.query("BEGIN");
    await setupContent(client);
    await client.query("COMMIT");
  } finally {
    await client.end();
  }
}
