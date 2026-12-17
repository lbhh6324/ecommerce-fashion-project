// Local / long-running server. On a serverless host, import createApp() from app.js instead.
import { createApp } from "./app.js";
import { pool, tx } from "./db.js";
import { publishDue } from "./routes/content.js";
import { sweepExpiredHolds } from "./services/orders.js";

const port = Number(process.env.PORT ?? 4000);
// HOST=127.0.0.1 behind a reverse proxy: the API is then not reachable from outside the machine. Unset = every address.
const host = process.env.HOST || undefined;
const server = createApp().listen({ port, host }, () => console.log(`[api] EYELOOP API on http://${host ?? "localhost"}:${port}`));

// transfer orders whose hold ended are cancelled every minute (lists also sweep when they load)
const timer = setInterval(() => tx(sweepExpiredHolds).catch((e) => console.error("[api] sweep failed", e)), 60_000);
// scheduled articles go on the website within a minute of their time
const articleTimer = setInterval(() => publishDue().catch((e) => console.error("[api] scheduled articles failed", e.message)), 60_000);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => {
    clearInterval(timer);
    clearInterval(articleTimer);
    server.close(() => pool.end().then(() => process.exit(0)));
  });
}
