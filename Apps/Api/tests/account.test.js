// Customer accounts of the website (/shop/account) against a real PostgreSQL loaded with seed_data.sql.
// Run on a THROWAWAY database: the tests create accounts, prescriptions and reviews.
//   DATABASE_URL=postgres://…/eyeloop_test node --test --test-concurrency=1 test/*.test.js
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, test } from "node:test";

process.env.CORS_ORIGINS ??= "http://localhost:3000";
const { createApp } = await import("../src/app.js");
const { pool } = await import("../src/db.js");

let server;
let base;
before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  server.close();
  await pool.end();
});

const PASSWORD = "Eyeloop@2026";
const DEMO = "khach.demo@eyeloop.vn"; // seeded, has fulfilled orders (AT112, khăn lau)
const OTHER = "bao.chau@eyeloop.vn"; // seeded, no fulfilled order

/** A tiny browser: keeps cookies, sends the CSRF header like the website does. Each one has its own IP. */
function browser() {
  const jar = new Map();
  const ip = `10.9.${crypto.randomInt(255)}.${crypto.randomInt(1, 255)}`;
  const call = async (method, path, body, headers = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const h = { Accept: "application/json", Cookie: cookie, "X-Forwarded-For": ip, ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (method !== "GET" && !("X-CSRF-Token" in headers)) {
      const csrf = jar.get("eyeloop_shop_csrf") ?? jar.get("eyeloop_admin_csrf");
      if (csrf) h["X-CSRF-Token"] = decodeURIComponent(csrf);
    }
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split("; ");
      const [k, v] = pair.split("=");
      if (attrs.some((a) => a === "Max-Age=0")) jar.delete(k);
      else jar.set(k, v);
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
  };
  return {
    jar,
    ip,
    get: (p, h) => call("GET", p, undefined, h),
    post: (p, b, h) => call("POST", p, b, h),
    put: (p, b, h) => call("PUT", p, b, h),
    del: (p, h) => call("DELETE", p, undefined, h),
    login: async (login, password = PASSWORD) => {
      const r = await call("POST", "/shop/account/login", { login, password });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body;
    },
  };
}

const uniquePhone = () => `09${String(crypto.randomInt(10_000_000, 99_999_999))}`;
const fieldsOf = (r) => Object.fromEntries((r.body?.details?.fields ?? []).map((f) => [f.field, f.error]));

describe("register, login, logout", () => {
  test("register validates every field with 422 details", async () => {
    const r = await browser().post("/shop/account/register", { full_name: "A", email: "khong-phai-email", phone: "123", password: "abcdefgh" });
    assert.equal(r.status, 422);
    const f = fieldsOf(r);
    for (const k of ["full_name", "email", "phone", "password", "accept_terms"]) assert.ok(f[k], `missing error for ${k}`);
  });

  test("register signs in, me answers, logout ends the session", async () => {
    const b = browser();
    const email = `khach.${crypto.randomUUID().slice(0, 8)}@example.com`;
    const r = await b.post("/shop/account/register", { full_name: "Khách Mới", email, phone: uniquePhone(), password: "matkhau123", accept_terms: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.me.email, email);
    assert.ok(r.body.csrf);
    assert.equal(decodeURIComponent(b.jar.get("eyeloop_shop_csrf")), r.body.csrf);
    assert.ok(b.jar.get("eyeloop_shop_session"));
    const me = await b.get("/shop/account/me");
    assert.equal(me.status, 200);
    assert.equal(me.body.me.full_name, "Khách Mới");
    // the password is stored as a bcrypt hash, never as text
    const row = await pool.query(`SELECT password_hash FROM customer_logins WHERE email = $1`, [email]);
    assert.match(row.rows[0].password_hash, /^\$2[aby]\$/);
    // same email again = 409 on the field
    const again = await browser().post("/shop/account/register", { full_name: "Khách Khác", email, phone: uniquePhone(), password: "matkhau123", accept_terms: true });
    assert.equal(again.status, 409);
    assert.ok(fieldsOf(again).email);
    // logout
    const saved = b.jar.get("eyeloop_shop_session");
    assert.equal((await b.post("/shop/account/logout")).status, 204);
    assert.equal((await b.get("/shop/account/me")).status, 401);
    // the old cookie is dead even if replayed
    assert.equal((await b.get("/shop/account/me", { Cookie: `eyeloop_shop_session=${saved}` })).status, 401);
  });

  test("register links an existing store customer with the same phone (no login yet)", async () => {
    // a customer the counter knows (with an order), no website account yet
    const phone = uniquePhone();
    const known = (await pool.query(`INSERT INTO customers (full_name, phone, source) VALUES ('Khách Quầy', $1, 'pos') RETURNING id`, [phone])).rows[0].id;
    const order = (await pool.query(`SELECT id, code FROM orders WHERE channel = 'pos' LIMIT 1`)).rows[0];
    const code = `WO-TEST-${crypto.randomInt(1e6)}`;
    await pool.query(
      `INSERT INTO orders (code, channel, location_id, customer_id, status, subtotal_vnd, total_vnd) SELECT $1, 'pos', location_id, $2, 'fulfilled', 45000, 45000 FROM orders WHERE id = $3`,
      [code, known, order.id],
    );
    const b = browser();
    const r = await b.post("/shop/account/register", { full_name: "Khách Quầy", email: `quay.${crypto.randomUUID().slice(0, 6)}@example.com`, phone, password: "khach2026x", accept_terms: true });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.me.id, known, "the same customer record");
    const orders = await b.get("/shop/account/orders");
    assert.ok(orders.body.some((o) => o.code === code), "the counter order shows up in the account");
    // the phone now has a login
    const dup = await browser().post("/shop/account/register", { full_name: "Ai Đó", email: `x.${crypto.randomUUID().slice(0, 6)}@example.com`, phone, password: "abc12345", accept_terms: true });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.code, "PHONE_TAKEN");
  });

  test("login by email or phone; a wrong password gets the same generic error as an unknown login", async () => {
    await browser().login(DEMO);
    await browser().login("0938111402");
    const wrong = await browser().post("/shop/account/login", { login: DEMO, password: "sai-mat-khau-1" });
    const unknown = await browser().post("/shop/account/login", { login: "khong-co@example.com", password: "sai-mat-khau-1" });
    assert.equal(wrong.status, 401);
    assert.equal(unknown.status, 401);
    assert.equal(wrong.body.message, unknown.body.message);
  });

  test("5 wrong passwords lock the account for 15 minutes", async () => {
    const b = browser();
    const email = `lock.${crypto.randomUUID().slice(0, 8)}@example.com`;
    await b.post("/shop/account/register", { full_name: "Khách Khóa", email, phone: uniquePhone(), password: "dungmatkhau1", accept_terms: true });
    for (let i = 0; i < 5; i++) assert.equal((await browser().post("/shop/account/login", { login: email, password: "sai-mat-khau-1" })).status, 401);
    const locked = await browser().post("/shop/account/login", { login: email, password: "dungmatkhau1" });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.code, "LOCKED");
  });

  test("login is rate limited per IP", async () => {
    const ip = `10.250.${crypto.randomInt(255)}.${crypto.randomInt(1, 255)}`;
    let last;
    for (let i = 0; i < 31; i++) last = await browser().post("/shop/account/login", { login: "khong-co@example.com", password: "x1234567" }, { "X-Forwarded-For": ip });
    assert.equal(last.status, 429);
    assert.equal(last.body.code, "RATE_LIMITED");
  });

  test("change password: wrong current = 422 on the field; other browsers are signed out", async () => {
    const a = browser();
    const email = `pw.${crypto.randomUUID().slice(0, 8)}@example.com`;
    await a.post("/shop/account/register", { full_name: "Đổi Mật Khẩu", email, phone: uniquePhone(), password: "cu123456", accept_terms: true });
    const other = browser();
    await other.login(email, "cu123456");
    const bad = await a.post("/shop/account/password", { current: "sai12345", next: "moi123456" });
    assert.equal(bad.status, 422);
    assert.ok(fieldsOf(bad).current);
    const weak = await a.post("/shop/account/password", { current: "cu123456", next: "chicochu" });
    assert.equal(weak.status, 422);
    assert.ok(fieldsOf(weak).next);
    assert.equal((await a.post("/shop/account/password", { current: "cu123456", next: "moi123456" })).status, 204);
    assert.equal((await a.get("/shop/account/me")).status, 200, "this browser stays signed in");
    assert.equal((await other.get("/shop/account/me")).status, 401, "the other one is signed out");
    await browser().login(email, "moi123456");
  });
});

describe("session check", () => {
  test("/session answers 200 with me = null for a guest and the customer once signed in", async () => {
    const b = browser();
    const guest = await b.get("/shop/account/session");
    assert.equal(guest.status, 200);
    assert.equal(guest.body.me, null);
    assert.ok(guest.body.csrf);
    await b.login(DEMO);
    const signed = await b.get("/shop/account/session");
    assert.equal(signed.status, 200);
    assert.equal(signed.body.me.email, DEMO);
  });
});

describe("CSRF and the RBAC split", () => {
  test("a write without the CSRF header is refused", async () => {
    const b = browser();
    await b.login(DEMO);
    const r = await b.put("/shop/account/me", { full_name: "Lê Ngọc Như" }, { "X-CSRF-Token": "sai" });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "CSRF_FAILED");
    const none = await b.post("/shop/account/wishlist", { slug: "gong-kinh-eyeloop-at101" }, { "X-CSRF-Token": "" });
    assert.equal(none.status, 403);
  });

  test("a customer session never opens the admin", async () => {
    const b = browser();
    await b.login(DEMO);
    assert.equal((await b.get("/admin/me")).status, 401);
    assert.equal((await b.get("/admin/orders")).status, 401);
    // even the customer's token put into the staff cookie name is unknown there
    const t = b.jar.get("eyeloop_shop_session");
    assert.equal((await b.get("/admin/me", { Cookie: `eyeloop_admin_access=${t}` })).status, 401);
  });

  test("a staff session never opens /shop/account", async () => {
    const s = browser();
    const r = await s.post("/admin/auth/login", { username: "minh.kt", password: PASSWORD });
    assert.equal(r.status, 200);
    assert.equal((await s.get("/shop/account/me")).status, 401);
    assert.equal((await s.get("/shop/account/orders")).status, 401);
    const t = s.jar.get("eyeloop_admin_access");
    assert.equal((await s.get("/shop/account/me", { Cookie: `eyeloop_shop_session=${t}` })).status, 401);
    // and staff credentials do not sign in as a customer
    assert.equal((await browser().post("/shop/account/login", { login: "minh.kt", password: PASSWORD })).status, 401);
  });

  test("no session = 401 on every account route", async () => {
    const b = browser();
    for (const p of ["/shop/account/me", "/shop/account/prescriptions", "/shop/account/wishlist", "/shop/account/recently-viewed", "/shop/account/orders", "/shop/account/reviews"])
      assert.equal((await b.get(p)).status, 401, p);
  });
});

describe("profile", () => {
  test("PUT me saves fields and addresses; bad values = 422 with field paths", async () => {
    const b = browser();
    await b.post("/shop/account/register", { full_name: "Hồ Sơ", email: `hs.${crypto.randomUUID().slice(0, 8)}@example.com`, phone: uniquePhone(), password: "hoso12345", accept_terms: true });
    const bad = await b.put("/shop/account/me", { birthday: "15/03/1990", gender: "x", addresses: [{ name: "A", phone: "1", address: "ngắn" }] });
    assert.equal(bad.status, 422);
    const f = fieldsOf(bad);
    for (const k of ["birthday", "gender", "addresses.0.name", "addresses.0.phone", "addresses.0.address"]) assert.ok(f[k], k);
    const ok = await b.put("/shop/account/me", {
      full_name: "Hồ Sơ Mới",
      birthday: "1995-03-15",
      gender: "female",
      addresses: [
        { label: "Nhà", name: "Hồ Sơ", phone: "0912 000 111", address: "1 Đường A, Quận 1, TP.HCM", zone: "hcm_inner" },
        { label: "Công ty", name: "Hồ Sơ", phone: "0912000111", address: "2 Đường B, Quận 3, TP.HCM", zone: "from5to10", is_default: true }, // old code, saved as hcm_inner
      ],
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(ok.body.me.full_name, "Hồ Sơ Mới");
    assert.equal(ok.body.me.birthday, "1995-03-15");
    assert.equal(ok.body.me.addresses[0].phone, "0912000111");
    assert.deepEqual(ok.body.me.addresses.map((a) => a.is_default), [false, true]);
    assert.deepEqual(ok.body.me.addresses.map((a) => a.zone), ["hcm_inner", "hcm_inner"]);
    // an email already used by another account
    const taken = await b.put("/shop/account/me", { email: DEMO });
    assert.equal(taken.status, 409);
    assert.ok(fieldsOf(taken).email);
  });
});

describe("prescription book", () => {
  test("CRUD of own prescriptions, validation, and 404 for someone else's", async () => {
    const a = browser();
    await a.login(DEMO);
    const list = await a.get("/shop/account/prescriptions");
    assert.equal(list.status, 200);
    assert.ok(list.body.length >= 2, "seeded prescriptions");

    const bad = await a.post("/shop/account/prescriptions", { label: "", od: { sph: -2.3, cyl: -0.5 }, os: { sph: 30 }, pd: 10 });
    assert.equal(bad.status, 422);
    const f = fieldsOf(bad);
    for (const k of ["label", "od.sph", "od.axis", "os.sph", "pd"]) assert.ok(f[k], k);

    const made = await a.post("/shop/account/prescriptions", { label: "Đơn mới", od: { sph: "-1.75", cyl: -0.5, axis: 90 }, os: { sph: -1.5, cyl: 0 }, pd: 61.5, measured_at: "2026-01-10", note: "Thử" });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    assert.deepEqual(made.body.od, { sph: -1.75, cyl: -0.5, axis: 90 });
    assert.equal(made.body.pd, 61.5);
    const id = made.body.id;

    const upd = await a.put(`/shop/account/prescriptions/${id}`, { label: "Đơn mới (sửa)", od: { sph: -2, cyl: 0 }, os: { sph: -1.5, cyl: 0 }, source: "ocr" });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.label, "Đơn mới (sửa)");
    assert.equal(upd.body.source, "ocr");

    // another customer cannot read, change or delete it: 404 as if it did not exist
    const b = browser();
    await b.login(OTHER);
    assert.equal((await b.get(`/shop/account/prescriptions/${id}`)).status, 404);
    assert.equal((await b.put(`/shop/account/prescriptions/${id}`, { label: "Hack", od: { sph: 0 }, os: { sph: 0 } })).status, 404);
    assert.equal((await b.del(`/shop/account/prescriptions/${id}`)).status, 404);
    assert.ok(!(await b.get("/shop/account/prescriptions")).body.some((x) => x.id === id));
    assert.equal((await a.get(`/shop/account/prescriptions/${id}`)).status, 200, "still there for its owner");

    assert.equal((await a.del(`/shop/account/prescriptions/${id}`)).status, 204);
    assert.equal((await a.get(`/shop/account/prescriptions/${id}`)).status, 404);
    assert.equal((await a.get(`/shop/account/prescriptions/not-a-uuid`)).status, 404);
  });
});

describe("wishlist and recently viewed", () => {
  test("wishlist add (idempotent), list, remove; unknown product = 422", async () => {
    const b = browser();
    await b.post("/shop/account/register", { full_name: "Yêu Thích", email: `wl.${crypto.randomUUID().slice(0, 8)}@example.com`, phone: uniquePhone(), password: "yeuthich1", accept_terms: true });
    assert.equal((await b.post("/shop/account/wishlist", { slug: "gong-kinh-eyeloop-at101" })).status, 201);
    assert.equal((await b.post("/shop/account/wishlist", { slug: "gong-kinh-eyeloop-at101" })).status, 200);
    assert.equal((await b.post("/shop/account/wishlist", { slug: "kinh-mat-eyeloop-s102" })).status, 201);
    const bad = await b.post("/shop/account/wishlist", { slug: "khong-co-san-pham-nay" });
    assert.equal(bad.status, 422);
    let list = (await b.get("/shop/account/wishlist")).body;
    assert.deepEqual(list.map((x) => x.slug).sort(), ["gong-kinh-eyeloop-at101", "kinh-mat-eyeloop-s102"]);
    assert.ok(list[0].name && list[0].price > 0);
    assert.equal((await b.del("/shop/account/wishlist/gong-kinh-eyeloop-at101")).status, 204);
    list = (await b.get("/shop/account/wishlist")).body;
    assert.deepEqual(list.map((x) => x.slug), ["kinh-mat-eyeloop-s102"]);
    // the seeded demo account has its own 3, untouched
    const d = browser();
    await d.login(DEMO);
    assert.ok((await d.get("/shop/account/wishlist")).body.length >= 3);
  });

  test("recently viewed keeps the newest first, without duplicates, at most 20", async () => {
    const b = browser();
    await b.post("/shop/account/register", { full_name: "Vừa Xem", email: `rv.${crypto.randomUUID().slice(0, 8)}@example.com`, phone: uniquePhone(), password: "vuaxem123", accept_terms: true });
    for (const slug of ["gong-kinh-eyeloop-at101", "kinh-mat-eyeloop-s102", "gong-kinh-eyeloop-at101"]) assert.equal((await b.post("/shop/account/recently-viewed", { slug })).status, 204);
    const list = (await b.get("/shop/account/recently-viewed")).body;
    assert.deepEqual(list.map((x) => x.slug), ["gong-kinh-eyeloop-at101", "kinh-mat-eyeloop-s102"]);
    assert.equal((await b.post("/shop/account/recently-viewed", { slug: "khong-co" })).status, 422);
    // the cap: view every visible product, never more than 20 rows kept
    const me = (await b.get("/shop/account/me")).body.me;
    const slugs = (await pool.query(`SELECT slug FROM items WHERE is_visible AND is_active AND slug IS NOT NULL`)).rows.map((r) => r.slug);
    for (const slug of slugs) await b.post("/shop/account/recently-viewed", { slug });
    const n = await pool.query(`SELECT count(*)::int AS n FROM recently_viewed WHERE customer_id = $1`, [me.id]);
    assert.equal(n.rows[0].n, Math.min(slugs.length, 20));
  });
});

describe("own orders", () => {
  test("lists only own orders; detail of another customer's order = 404", async () => {
    const a = browser();
    await a.login(DEMO);
    const list = await a.get("/shop/account/orders");
    assert.equal(list.status, 200);
    assert.ok(list.body.length >= 2);
    const nhu = (await pool.query(`SELECT id FROM customers WHERE phone = '0938111402'`)).rows[0].id;
    const own = (await pool.query(`SELECT code FROM orders WHERE customer_id = $1`, [nhu])).rows.map((r) => r.code).sort();
    assert.deepEqual(list.body.map((o) => o.code).sort(), own);
    const done = list.body.find((o) => o.status === "fulfilled" && o.channel === "web");
    const detail = await a.get(`/shop/account/orders/${done.code}`);
    assert.equal(detail.status, 200);
    assert.ok(detail.body.lines[0].slug);
    assert.ok(Array.isArray(detail.body.history));
    // someone else's order
    const other = (await pool.query(`SELECT code FROM orders WHERE customer_id <> $1 LIMIT 1`, [nhu])).rows[0].code;
    assert.equal((await a.get(`/shop/account/orders/${other}`)).status, 404);
    const b = browser();
    await b.login(OTHER);
    assert.equal((await b.get(`/shop/account/orders/${done.code}`)).status, 404);
  });

  test("an order placed while signed in belongs to the account, even with another phone on it", async () => {
    const b = browser();
    const phone = uniquePhone();
    const reg = await b.post("/shop/account/register", { full_name: "Khách Đặt Online", email: `dat.${crypto.randomUUID().slice(0, 6)}@example.com`, phone, password: "datonline2026", accept_terms: true });
    assert.equal(reg.status, 201, JSON.stringify(reg.body));
    const placed = await b.post("/shop/orders", { name: "Người nhận khác", phone: uniquePhone(), delivery: "pickup", payment: "transfer", store: "q5", lines: [{ slug: "gong-kinh-eyeloop-at225", qty: 1 }] });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    const mine = await b.get("/shop/account/orders");
    assert.ok(mine.body.some((o) => o.code === placed.body.code), "the order shows up in the account");
    // a guest (no session) with the same body is not linked to the account
    const guest = await browser().post("/shop/orders", { name: "Khách vãng lai", phone: uniquePhone(), delivery: "pickup", payment: "transfer", store: "q5", lines: [{ slug: "gong-kinh-eyeloop-at225", qty: 1 }] });
    assert.equal(guest.status, 201, JSON.stringify(guest.body));
    assert.ok(!(await b.get("/shop/account/orders")).body.some((o) => o.code === guest.body.code));
  });
});

describe("reviews (verified purchase)", () => {
  test("only after a fulfilled order with the item, once per item", async () => {
    // throwaway database: start from no review by the demo account (the test may run twice)
    await pool.query(`DELETE FROM reviews WHERE customer_id = (SELECT id FROM customers WHERE phone = '0938111402' AND status = 'active')`);
    const a = browser();
    await a.login(DEMO);
    const state = (await a.get("/shop/account/reviews")).body;
    assert.ok(state.pending.some((p) => p.product.slug === "gong-kinh-eyeloop-at112"), "AT112 waits for a review");

    const bad = await a.post("/shop/account/reviews", { slug: "gong-kinh-eyeloop-at112", rating: 7, body: "ngắn" });
    assert.equal(bad.status, 422);
    assert.ok(fieldsOf(bad).rating && fieldsOf(bad).body);

    const notBought = await a.post("/shop/account/reviews", { slug: "gong-titanium-at305", rating: 5, body: "Chưa mua nhưng muốn khen." });
    assert.equal(notBought.status, 403);
    assert.equal(notBought.body.code, "NOT_PURCHASED");

    const ok = await a.post("/shop/account/reviews", { slug: "gong-kinh-eyeloop-at112", rating: 5, title: "Rất nhẹ", body: "Gọng nhẹ, đeo cả ngày không đau mũi." });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const row = (await pool.query(`SELECT order_id, status FROM reviews WHERE id = $1`, [ok.body.id])).rows[0];
    assert.ok(row.order_id, "linked to the order it was bought in");

    const twice = await a.post("/shop/account/reviews", { slug: "gong-kinh-eyeloop-at112", rating: 4, body: "Viết thêm một lần nữa." });
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, "ALREADY_REVIEWED");
    const after = (await a.get("/shop/account/reviews")).body;
    assert.ok(after.reviews.some((r) => r.product.slug === "gong-kinh-eyeloop-at112"));
    assert.ok(!after.pending.some((p) => p.product.slug === "gong-kinh-eyeloop-at112"));

    // a customer whose orders are not fulfilled yet cannot review what is in them
    const b = browser();
    await b.login(OTHER);
    const early = await b.post("/shop/account/reviews", { slug: "gong-titanium-at305", rating: 5, body: "Đơn còn đang chuẩn bị." });
    assert.equal(early.status, 403);
  });
});
