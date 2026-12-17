// End-to-end tests of the API against a real PostgreSQL loaded with seed_data.sql.
// Run on a THROWAWAY database: the tests write orders, payments and stock.
//   DATABASE_URL=postgres://…/eyeloop_test npm test -w @eyeloop/api
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

process.env.CORS_ORIGINS ??= "http://localhost:3001";
process.env.SEPAY_API_KEY ??= "test-sepay-key";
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

/** A tiny browser: keeps cookies and sends the CSRF header like the admin does. */
function browser() {
  const jar = new Map();
  const call = async (method, path, body, headers = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
    const h = { Accept: "application/json", Cookie: cookie, ...headers };
    if (body !== undefined) h["Content-Type"] = "application/json";
    if (method !== "GET" && jar.has("eyeloop_admin_csrf") && !("X-CSRF-Token" in headers)) h["X-CSRF-Token"] = decodeURIComponent(jar.get("eyeloop_admin_csrf"));
    const res = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const line of res.headers.getSetCookie()) {
      const [pair, ...attrs] = line.split("; ");
      const [k, v] = pair.split("=");
      if (attrs.some((a) => a === "Max-Age=0")) jar.delete(k);
      else jar.set(k, v);
    }
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return {
    jar,
    get: (p, h) => call("GET", p, undefined, h),
    post: (p, b, h) => call("POST", p, b, h),
    put: (p, b, h) => call("PUT", p, b, h),
    login: async (username) => {
      const r = await call("POST", "/admin/auth/login", { username, password: PASSWORD });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body.me;
    },
  };
}
const key = () => ({ "Idempotency-Key": crypto.randomUUID() });

describe("auth", () => {
  test("wrong password is refused, right one signs in and /me answers", async () => {
    const b = browser();
    assert.equal((await b.post("/admin/auth/login", { username: "lan", password: "sai-mat-khau-123" })).status, 401);
    const me = await b.login("lan");
    assert.deepEqual(me.roles, ["cashier"]);
    assert.ok(me.permissions.includes("orders.collect"));
    assert.equal((await b.get("/admin/me")).body.username, "lan");
  });
  test("no cookie = 401, write without CSRF header = 403", async () => {
    assert.equal((await browser().get("/admin/me")).status, 401);
    const b = browser();
    await b.login("lan");
    const r = await b.post("/admin/orders/x/note", { note: "a" }, { "X-CSRF-Token": "wrong" });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "CSRF_FAILED");
  });
  test("refresh rotates the session; logout ends it", async () => {
    const b = browser();
    await b.login("ha");
    const before = b.jar.get("eyeloop_admin_access");
    assert.equal((await b.post("/admin/auth/refresh")).status, 204);
    assert.notEqual(b.jar.get("eyeloop_admin_access"), before);
    assert.equal((await b.post("/admin/auth/logout")).status, 204);
    assert.equal((await b.get("/admin/me")).status, 401);
  });
  test("a cashier only sees her store", async () => {
    const b = browser();
    await b.login("lan");
    const stores = (await b.get("/admin/locations")).body;
    assert.deepEqual(stores.map((s) => s.code), ["q5"]);
    const all = browser();
    await all.login("minh.kt");
    const pn = (await all.get("/admin/locations")).body.find((s) => s.code === "pn");
    assert.equal((await b.get(`/admin/orders?location_id=${pn.id}`)).status, 403);
  });
});

describe("store orders and money", () => {
  let lan;
  let q5;
  before(async () => {
    lan = browser();
    await lan.login("lan");
    q5 = (await lan.get("/admin/locations")).body[0].id;
  });

  test("list with groups and counts, masked phones", async () => {
    const r = await lan.get(`/admin/orders?location_id=${q5}&group=all&period=month&limit=50`);
    assert.equal(r.status, 200);
    assert.ok(r.body.rows.length >= 5);
    assert.ok(r.body.counts.debt >= 1 && r.body.counts.approval >= 1);
    assert.match(r.body.rows[0].customer.phone_masked, /^\d{4} xxx \d{3}$/);
    const debt = await lan.get(`/admin/orders?location_id=${q5}&group=debt&period=month`);
    assert.ok(debt.body.rows.every((o) => o.payment_label.startsWith("Còn nợ")));
  });

  test("deposit, then pay in full, then hand over", async () => {
    const list = (await lan.get(`/admin/orders?location_id=${q5}&q=Trần Hữu Tài`)).body.rows;
    const code = list[0].code;
    let o = (await lan.get(`/admin/orders/${code}`)).body;
    assert.equal(o.paid_vnd, 1000000);
    // too much for a deposit
    assert.equal((await lan.post(`/admin/orders/${code}/deposits`, { amount_vnd: o.balance_vnd, method_code: "cash" }, key())).body.code, "AMOUNT_TOO_HIGH");
    // can not hand over before a sale document
    assert.equal((await lan.post(`/admin/orders/${code}/fulfill`, undefined, key())).body.code, "NO_SALES_DOC");
    const k = key();
    const paid = await lan.post(`/admin/orders/${code}/sales-doc`, { amount_vnd: o.balance_vnd, method_code: "cash" }, k);
    assert.equal(paid.status, 200, JSON.stringify(paid.body));
    assert.equal(paid.body.balance_vnd, 0);
    assert.equal(paid.body.payment_label, "Đã thu đủ");
    // the same click again: same answer, no second payment
    const again = await lan.post(`/admin/orders/${code}/sales-doc`, { amount_vnd: o.balance_vnd, method_code: "cash" }, k);
    assert.equal(again.body.payments.length, paid.body.payments.length);
    o = (await lan.post(`/admin/orders/${code}/fulfill`, undefined, key())).body;
    assert.equal(o.status, "fulfilled");
    assert.equal(o.fulfillments.length, 1);
  });

  test("debt: invoice, part payment, debts list", async () => {
    const debts = (await lan.get(`/admin/debts?location_id=${q5}`)).body;
    assert.ok(debts.length >= 1);
    const order = debts[0].orders[0];
    assert.ok(order.overdue);
    const r = await lan.post(`/admin/orders/${order.code}/payments`, { amount_vnd: 200000, method_code: "transfer" }, key());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.balance_vnd, order.balance_vnd - 200000);
    assert.equal((await lan.post(`/admin/orders/${order.code}/payments`, { amount_vnd: 99_000_000, method_code: "cash" }, key())).body.code, "OVERPAYMENT");
    const cust = (await lan.get(`/admin/customers/${debts[0].customer.id}/debts`)).body;
    assert.equal(cust[0].orders[0].balance_vnd, order.balance_vnd - 200000);
  });

  test("receipt: first print, then a marked reprint", async () => {
    const code = (await lan.get(`/admin/orders?location_id=${q5}&q=Lê Ngọc Như`)).body.rows[0].code;
    const first = (await lan.get(`/admin/orders/${code}/receipt?print=1`)).body;
    const second = (await lan.get(`/admin/orders/${code}/receipt?print=1`)).body;
    assert.equal(first.is_reprint, false);
    assert.equal(second.is_reprint, true);
    assert.equal(second.print_count, first.print_count + 1);
    assert.ok(second.tax_vnd > 0);
  });

  test("cashier cancel becomes a request; manager approves; maker can not self-approve", async () => {
    const created = await lan.post(`/shop/orders`, { name: "Khách Thử", phone: "0911000111", delivery: "pickup", payment: "transfer", store: "q5", lines: [{ slug: "khan-lau-kinh-microfiber", qty: 1 }] });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const code = created.body.code;
    const r = await lan.post(`/admin/orders/${code}/cancel`, { reason: "Khách gọi báo không lấy nữa" }, key());
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok(r.body.cancel_approval_code);
    assert.equal(r.body.status, "awaiting_payment");
    const self = await lan.post(`/admin/approvals/${r.body.cancel_approval_code}/decision`, { approve: true }, key());
    assert.equal(self.status, 403);
    const boss = browser();
    await boss.login("thu.minh");
    const item = (await boss.get(`/admin/approvals/${r.body.cancel_approval_code}`)).body;
    assert.equal(item.can_decide, true);
    const d = await boss.post(`/admin/approvals/${item.code}/decision`, { approve: true, note: "OK" }, key());
    assert.equal(d.body.status, "approved");
    assert.equal((await boss.get(`/admin/orders/${code}`)).body.status, "cancelled");
  });

  test("cash shift: open, take cash, close with the difference", async () => {
    const dung = browser();
    await dung.login("dung");
    const open = await dung.post("/admin/shifts/open", { location_id: q5, opening_cash_vnd: 500000 });
    assert.equal(open.status, 200, JSON.stringify(open.body));
    assert.equal((await dung.post("/admin/shifts/open", { location_id: q5, opening_cash_vnd: 1 })).body.code, "SHIFT_OPEN");
    const closed = (await dung.post("/admin/shifts/close", { location_id: q5, counted_cash_vnd: 490000, note: "thiếu 10k" })).body;
    assert.equal(closed.status, "closed");
    assert.equal(closed.diff_vnd, -10000);
  });
});

describe("online orders and bank", () => {
  let ha;
  before(async () => {
    ha = browser();
    await ha.login("ha");
  });

  test("COD order: confirm by hand, prepare, ready", async () => {
    const list = (await ha.get(`/admin/orders?channel=web&status=new`)).body.rows;
    const cod = list.find((o) => o.payment_label.includes("COD"));
    assert.ok(cod, "seed has a new COD order");
    for (const to of ["confirmed", "preparing", "ready"]) {
      const r = await ha.post(`/admin/orders/${cod.code}/transition`, { to }, key());
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.status, to);
    }
    assert.equal((await ha.post(`/admin/orders/${cod.code}/transition`, { to: "preparing" }, key())).body.code, "INVALID_TRANSITION");
  });

  test("overview of 7 days", async () => {
    const r = (await ha.get(`/admin/orders/overview`)).body;
    assert.equal(r.days.length, 7);
    assert.ok(Object.keys(r.statuses).length >= 1);
  });

  test("SePay webhook matches a transfer by the code in the content", async () => {
    const order = await ha.post(`/shop/orders`, { name: "Người Mua Online", phone: "0922000222", delivery: "delivery", zone: "le5", address: "1 Đường Thử, Quận 1", payment: "transfer", lines: [{ slug: "gong-kinh-eyeloop-at112", qty: 1 }] });
    assert.equal(order.status, 201, JSON.stringify(order.body));
    const code = order.body.code;
    const content = `Thanh toan ${code.replace(/-/g, "")} cam on`;
    const bad = await fetch(`${base}/webhooks/sepay`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Apikey wrong" }, body: "{}" });
    assert.equal(bad.status, 401);
    const hook = await fetch(`${base}/webhooks/sepay`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Apikey test-sepay-key" },
      body: JSON.stringify({ id: 990001, transferType: "in", transferAmount: order.body.total_vnd, content, accountNumber: "0071000123456", transactionDate: "2026-12-14 10:00:00" }),
    });
    assert.equal((await hook.json()).match_status, "matched");
    const o = (await ha.get(`/admin/orders/${code}`)).body;
    assert.equal(o.status, "confirmed");
    assert.equal(o.payment_label, "Đã thu đủ");
  });

  test("manual match refuses a wrong amount and accepts the right order", async () => {
    const txns = (await ha.get(`/admin/bank-transactions?status=unmatched`)).body;
    const wrong = txns.find((t) => t.match_note === "AMOUNT_MISMATCH");
    assert.match(wrong.content, /xxx/);
    const target = (await ha.get(`/admin/orders?channel=web&status=awaiting_payment`)).body.rows.find((o) => o.total_vnd !== wrong.amount_vnd);
    assert.equal((await ha.post(`/admin/bank-transactions/${wrong.id}/match`, { order_code: target.code }, key())).body.code, "AMOUNT_MISMATCH");
  });
});

describe("customers and eye care", () => {
  test("find-or-create, edit, lookup", async () => {
    const lan = browser();
    await lan.login("lan");
    const a = await lan.post("/admin/customers", { phone: "0933 123 456", full_name: "Khách Mới Thử", birthday: "1990-01-02" });
    assert.equal(a.status, 201);
    const b = await lan.post("/admin/customers", { phone: "+84933123456", full_name: "Tên khác" });
    assert.equal(b.body.created, false);
    assert.equal(b.body.customer.id, a.body.customer.id);
    assert.equal(b.body.customer.phone_masked, "0933 xxx 456");
    const u = await lan.put(`/admin/customers/${a.body.customer.id}`, { full_name: "Khách Mới Đã Sửa", birthday: null, gender: "male", email: "moi@example.com" });
    assert.equal(u.body.email_masked, "mo***@example.com");
    assert.equal((await lan.get(`/admin/customers/lookup?phone=0999999999`)).status, 404);
  });

  test("appointment flow and the eye exam consent rule", async () => {
    const lan = browser();
    await lan.login("lan");
    const q5 = (await lan.get("/admin/locations")).body[0].id;
    const cust = (await lan.post("/admin/customers", { phone: "0944555666", full_name: "Khách Đo Mắt" })).body.customer;
    const walk = await lan.post("/admin/appointments", { customer_id: cust.id, location_id: q5, service: "eye_exam", walk_in: true }, key());
    assert.equal(walk.status, 201, JSON.stringify(walk.body));
    assert.equal(walk.body.status, "checked_in");
    const opt = browser();
    await opt.login("hoang.khoa");
    const exam = { location_id: q5, appointment_code: walk.body.code, od: { sph: -1.5, cyl: -0.5, axis: 90 }, os: { sph: -1.25 }, pd: { far: 62 } };
    assert.equal((await opt.post(`/admin/customers/${cust.id}/eye-exams`, exam, key())).body.code, "CONSENT_REQUIRED");
    assert.equal((await lan.post(`/admin/customers/${cust.id}/consents`, { purpose: "eye_data", granted: true })).status, 204);
    const saved = await opt.post(`/admin/customers/${cust.id}/eye-exams`, exam, key());
    assert.equal(saved.status, 201, JSON.stringify(saved.body));
    assert.equal((await opt.post(`/admin/appointments/${walk.body.code}/done`)).body.status, "done");
    assert.equal((await opt.post(`/admin/appointments/${walk.body.code}/done`)).body.code, "INVALID_TRANSITION");
    // store staff read the values; the director needs a reason
    assert.equal((await opt.get(`/admin/customers/${cust.id}/eye-exams`)).body[0].payload.od.sph, -1.5);
    const boss = browser();
    await boss.login("giam.doc");
    assert.equal((await boss.get(`/admin/customers/${cust.id}/eye-exams`)).body.code, "REASON_REQUIRED");
    assert.equal((await boss.get(`/admin/customers/${cust.id}/eye-exams?reason=${encodeURIComponent("Khách khiếu nại độ kính")}`)).status, 200);
    const timeline = (await lan.get(`/admin/customers/${cust.id}/timeline`)).body;
    assert.ok(timeline.some((e) => e.kind === "eye_exam") && timeline.every((e) => !("payload" in e)));
  });

  test("today's calendar", async () => {
    const lan = browser();
    await lan.login("lan");
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
    const rows = (await lan.get(`/admin/appointments?date=${day}`)).body;
    assert.ok(rows.length >= 4);
    assert.match(rows[0].customer_phone_masked, /xxx/);
  });
});

describe("catalogue and stock", () => {
  test("items list, web edit with slug conflict, price edit", async () => {
    const ha = browser();
    await ha.login("ha");
    const items = (await ha.get(`/admin/items?type=frame&limit=50`)).body;
    assert.ok(items.length >= 5);
    const [a, b] = items;
    const taken = await ha.put(`/admin/items/${a.id}/web`, { slug: b.web.slug });
    assert.equal(taken.body.code, "SLUG_TAKEN");
    const bad = await ha.put(`/admin/items/${a.id}/web`, { slug: "Có Dấu" });
    assert.equal(bad.status, 422);
    assert.equal(bad.body.details.fields[0].field, "slug");
    const ok = await ha.put(`/admin/items/${a.id}/web`, { short_desc: "Mô tả mới", lens_width_mm: "52.5" });
    assert.equal(ok.body.web.short_desc, "Mô tả mới");
    const price = await ha.put(`/admin/items/${a.id}`, { base_price_vnd: a.base_price_vnd + 10000, reason: "Điều chỉnh giá" });
    assert.equal(price.body.base_price_vnd, a.base_price_vnd + 10000);
    // the website sees the new price
    const web = await (await fetch(`${base}/shop/products/${a.web.slug}`)).json();
    assert.equal(web.price, a.base_price_vnd + 10000);
    const log = (await browser().get("/admin/audit-log")).status;
    assert.equal(log, 401);
  });

  test("promotions: create, edit, live flag", async () => {
    const ha = browser();
    await ha.login("ha");
    const created = await ha.post("/admin/promotions", { code: "KM_TEST_1", name: "Thử", kind: "percent", value: 120 });
    assert.equal(created.status, 422);
    const p = (await ha.post("/admin/promotions", { code: "KM_TEST_1", name: "Thử", kind: "percent", value: 12 })).body;
    assert.equal(p.is_live, true);
    const off = (await ha.put(`/admin/promotions/${p.id}`, { is_active: false })).body;
    assert.equal(off.is_live, false);
    assert.ok((await ha.get("/admin/promotions")).body.length >= 6);
  });

  test("temporary receipt: draft, post by the manager, stock goes up; adjust", async () => {
    const lan = browser();
    await lan.login("lan");
    const q5 = (await lan.get("/admin/locations")).body[0].id;
    const before = (await lan.get(`/admin/inventory?location_id=${q5}&q=AT-208`)).body[0];
    const draft = await lan.post("/admin/inventory/temp-receipts", { location_id: q5, po_ref: "PO-TEST", lines: [{ item_id: before.item_id, qty: 3 }] }, key());
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    assert.equal((await lan.post(`/admin/inventory/temp-receipts/${draft.body.code}/post`, undefined, key())).status, 403);
    const boss = browser();
    await boss.login("thu.minh");
    assert.equal((await boss.post(`/admin/inventory/temp-receipts/${draft.body.code}/post`, undefined, key())).body.status, "posted");
    const afterRow = (await lan.get(`/admin/inventory?location_id=${q5}&q=AT-208`)).body[0];
    assert.equal(afterRow.sellable_qty, before.sellable_qty + 3);
    const adj = await boss.post("/admin/inventory/adjust", { location_id: q5, item_id: before.item_id, qty_delta: -1, reason: "Kiểm kê thiếu 1" }, key());
    assert.equal(adj.body.sellable_qty, afterRow.sellable_qty - 1);
    assert.equal((await boss.post("/admin/inventory/adjust", { location_id: q5, item_id: before.item_id, qty_delta: -999, reason: "Quá tay nhập sai" }, key())).body.code, "NEGATIVE_STOCK");
    assert.ok((await boss.get(`/admin/inventory/ledger?location_id=${q5}`)).body.some((l) => l.movement === "adjust"));
  });

  test("audit log records the writes", async () => {
    const admin = browser();
    await admin.login("minh.kt");
    const rows = (await admin.get("/admin/audit-log?entity_type=item")).body;
    assert.ok(rows.some((r) => r.action === "item.price.update" && r.actor_name === "Hà"));
  });
});

describe("website", () => {
  test("catalogue, out-of-stock guard, coupon, tracking", async () => {
    // GET /shop/products answers { rows, total, page, limit, facets } (was a bare array)
    const list = await (await fetch(`${base}/shop/products?limit=60`)).json();
    const products = list.rows;
    assert.ok(list.total >= 12 && products.length === list.total);
    assert.ok(products.every((p) => p.slug && p.price > 0));
    assert.ok(!products.some((p) => p.sku === "AT-CASE-DA"), "store-only items stay hidden");
    const shop = browser();
    const tooMany = await shop.post("/shop/orders", { name: "Khách", phone: "0955000555", delivery: "pickup", payment: "transfer", store: "q5", lines: [{ slug: "gong-kinh-eyeloop-at208", qty: 10 }] });
    assert.equal(tooMany.body.code, "OUT_OF_STOCK");
    const placed = await shop.post("/shop/orders", { name: "Khách", phone: "0955000555", delivery: "pickup", payment: "transfer", store: "q5", coupon: "eyeloop10", lines: [{ slug: "gong-kinh-eyeloop-at306", qty: 1, color: "Đen nhám" }] });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    assert.equal(placed.body.discount_vnd, 100000);
    assert.equal(placed.body.payment.content, placed.body.code);
    assert.equal((await shop.get(`/shop/orders/${placed.body.code}?phone=0900000000`)).status, 404);
    const track = await shop.get(`/shop/orders/${placed.body.code}?phone=0955000555`);
    assert.equal(track.body.status, "awaiting_payment");
    assert.equal(track.body.lines[0].color, "Đen nhám");
  });
});

describe("shop catalogue, lenses, shipping, vouchers, reviews", () => {
  const get = async (path) => {
    const res = await fetch(base + path);
    return { status: res.status, body: await res.json() };
  };
  const fieldsOf = (r) => (r.body.details?.fields ?? []).map((f) => f.field);
  // each test places its orders from its own address so the 10-orders rate limit is not shared
  const from = (ip) => ({ "X-Forwarded-For": ip });
  const lensRx = (sph, cyl = 0, axis = null) => ({ od: { sph, cyl, axis }, os: { sph, cyl, axis } });

  test("products: filters, sort, pagination, facets", async () => {
    const all = (await get("/shop/products?limit=60")).body;
    assert.ok(all.rows.filter((p) => ["frame", "sunglasses"].includes(p.type)).length >= 25, "at least 25 frames and sunglasses");
    assert.equal(all.limit, 60);
    const p1 = (await get("/shop/products?type=frame,sunglasses&limit=5&page=1")).body;
    const p2 = (await get("/shop/products?type=frame,sunglasses&limit=5&page=2")).body;
    assert.equal(p2.rows.length, 5);
    assert.equal(p2.page, 2);
    assert.ok(p1.total >= 25);
    assert.ok(!p2.rows.some((p) => p1.rows.some((q) => q.slug === p.slug)), "pages do not overlap");
    assert.equal((await get("/shop/products?limit=500")).body.limit, 60);

    const round = (await get("/shop/products?shape=round")).body;
    assert.ok(round.total >= 3 && round.rows.every((p) => p.frameShape === "round"));
    // a facet ignores its own filter: other shapes are still counted
    assert.ok(round.facets.shapes.some((f) => f.value === "cat_eye" && f.count > 0 && f.label === "Mắt mèo"));
    assert.equal(round.facets.materials.reduce((s, f) => s + f.count, 0), round.total);

    const ti = (await get("/shop/products?material=titanium&nose_pad=asian_fit")).body;
    assert.ok(ti.total >= 2 && ti.rows.every((p) => p.material === "titanium" && p.nosePad === "asian_fit"));
    const silver = (await get(`/shop/products?color=${encodeURIComponent("Bạc")}`)).body;
    assert.ok(silver.total >= 5 && silver.rows.every((p) => p.colors.some((c) => c.name.includes("Bạc"))));
    assert.ok(silver.facets.colors.some((c) => c.value === "Đen nhám" && c.hex === "#151515"));
    const mid = (await get("/shop/products?price_min=1000000&price_max=1500000&limit=60")).body;
    assert.ok(mid.total >= 5 && mid.rows.every((p) => p.price >= 1000000 && p.price <= 1500000));
    assert.ok(mid.facets.price.min < 1000000 && mid.facets.price.max > 1500000, "the price facet ignores the price filter");
    const found = (await get("/shop/products?q=AT215")).body;
    assert.deepEqual(found.rows.map((p) => p.slug), ["gong-titanium-eyeloop-at215"]);
    assert.equal((await get("/shop/products?q=khong-co-san-pham-nay")).body.total, 0);

    const sorted = async (sort, key, dir) => {
      const rows = (await get(`/shop/products?sort=${sort}&limit=60`)).body.rows;
      for (let i = 1; i < rows.length; i++) assert.ok(dir * (rows[i][key] > rows[i - 1][key] ? 1 : rows[i][key] < rows[i - 1][key] ? -1 : 0) >= 0, `${sort} at ${i}`);
    };
    await sorted("price_asc", "price", 1);
    await sorted("price_desc", "price", -1);
    await sorted("bestselling", "soldCount", -1);
    await sorted("newest", "createdAt", -1);

    const bad = await get("/shop/products?shape=hexagon&sort=cheap&price_min=abc");
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsOf(bad).sort(), ["price_min", "shape", "sort"]);

    const at101 = (await get("/shop/products/gong-kinh-eyeloop-at101")).body;
    assert.equal(at101.reviewCount, 4);
    assert.equal(at101.ratingAvg, 4.8);
    assert.equal(at101.frameShape, "rectangle");
    assert.equal(at101.material, "titanium");
  });

  test("lens options and the lens calculator", async () => {
    const options = (await get("/shop/lens-options")).body;
    assert.deepEqual(options.map((o) => o.index), ["1.56", "1.61", "1.67"]);
    const quote = (body) => fetch(`${base}/shop/lens-quote`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json() }));
    for (const [sph, index] of [
      [0, "1.56"],
      [-1.5, "1.56"],
      [-2.5, "1.61"],
      [-3.25, "1.61"],
      [-6.5, "1.67"],
    ]) {
      const r = await quote(lensRx(sph));
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.recommended_index, index, `SPH ${sph}`);
      assert.equal(r.body.options.filter((o) => o.recommended).length, 1);
      assert.equal(r.body.options.find((o) => o.recommended).index, index);
    }
    // the cylinder pushes -1.75 over 2.00
    assert.equal((await quote(lensRx(-1.75, -1, 90))).body.recommended_index, "1.61");
    const priced = (await quote({ ...lensRx(-3.25), pd: 62, frame_slug: "gong-kinh-eyeloop-at230" })).body;
    assert.deepEqual([priced.frame_price_vnd, priced.lens_price_vnd, priced.total_vnd], [1490000, 690000, 2180000]);
    assert.match(priced.reason, /1\.61/);
    const lower = (await quote({ ...lensRx(-6.5), index: "1.56" })).body;
    assert.equal(lower.recommended_index, "1.67");
    assert.equal(lower.lens_price_vnd, 390000);
    assert.ok(lower.warning);

    const bad = await quote({ od: { sph: -1.3, cyl: -1 }, os: { sph: -25, cyl: 0.5, axis: 200 }, pd: 45, index: "1.74" });
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsOf(bad).sort(), ["index", "od.axis", "od.sph", "os.cyl", "os.sph", "pd"]);
    assert.equal((await quote({ ...lensRx(-2), frame_slug: "kinh-mat-eyeloop-s102" })).body.code, "LENS_NOT_SUPPORTED");
    assert.equal((await quote({ ...lensRx(-2), frame_slug: "khong-co" })).status, 404);
  });

  test("shipping per zone, free threshold, legacy zones", async () => {
    const rates = (await get("/shop/shipping-rates")).body;
    assert.deepEqual(
      rates.rates.map((r) => [r.zone, r.fee_vnd, r.free_from_vnd]),
      [
        ["hcm_inner", 20000, 500000],
        ["hcm_outer", 30000, 1500000],
        ["province", 40000, 2500000],
      ],
    );
    const shop = browser();
    const ship = async (lines, delivery, zone) => (await shop.post("/shop/quote", { lines, delivery, zone })).body;
    const cloth = [{ slug: "khan-lau-kinh-microfiber", qty: 1 }];
    assert.equal((await ship(cloth, "delivery", "hcm_inner")).shipping_vnd, 20000);
    assert.equal((await ship(cloth, "delivery", "le5")).shipping_vnd, 20000);
    assert.equal((await ship(cloth, "delivery", "over10")).shipping_vnd, 30000);
    assert.equal((await ship(cloth, "delivery", "province")).shipping_vnd, 40000);
    const pickup = await ship(cloth, "pickup");
    assert.equal(pickup.shipping_vnd, 0);
    assert.equal(pickup.total_vnd, 45000);
    const outer = await ship([{ slug: "gong-kinh-eyeloop-at230", qty: 1 }], "delivery", "hcm_outer");
    assert.deepEqual([outer.shipping_vnd, outer.free_shipping_remaining_vnd, outer.total_vnd], [30000, 10000, 1520000]);
    const freeOuter = await ship([{ slug: "gong-kinh-eyeloop-at230", qty: 1 }, ...cloth], "delivery", "hcm_outer");
    assert.deepEqual([freeOuter.shipping_vnd, freeOuter.total_vnd], [0, 1535000]);
    assert.equal((await ship([{ slug: "gong-titanium-at310", qty: 1 }], "delivery", "province")).shipping_vnd, 0);
    assert.equal((await ship([{ slug: "gong-kinh-eyeloop-at230", qty: 1 }], "delivery", "province")).shipping_vnd, 40000);
    const noZone = await ship(cloth, "delivery");
    assert.equal(noZone.shipping_vnd, null);
    const bad = await shop.post("/shop/quote", { lines: cloth, delivery: "delivery", zone: "mars" });
    assert.equal(bad.status, 422);
    assert.deepEqual(fieldsOf(bad), ["zone"]);
  });

  test("vouchers: valid, expired, minimum, used up; used_count goes up with each order", async () => {
    const shop = browser();
    const at306 = [{ slug: "gong-kinh-eyeloop-at306", qty: 1 }];
    const coupon = async (code, lines = at306) => (await shop.post("/shop/quote", { lines, coupon: code, delivery: "pickup" })).body;
    const ok = await coupon("eyeloop10");
    assert.deepEqual([ok.coupon.valid, ok.coupon.code, ok.discount_vnd, ok.total_vnd], [true, "EYELOOP10", 100000, 1590000]);
    assert.equal((await coupon("EYELOOP10", [{ slug: "khan-lau-kinh-microfiber", qty: 1 }])).coupon.error_code, "COUPON_MIN");
    assert.equal((await coupon("HETHAN")).coupon.error_code, "COUPON_EXPIRED");
    assert.equal((await coupon("HETLUOT")).coupon.error_code, "COUPON_USED_UP");
    assert.equal((await coupon("KM_TET_2027")).coupon.error_code, "COUPON_NOT_STARTED");
    const none = await coupon("KHONGCOMANAY");
    assert.deepEqual([none.coupon.valid, none.coupon.error_code, none.discount_vnd], [false, "COUPON_INVALID", 0]);
    assert.ok(none.coupon.message);
    // 15% of 2.290.000 = 343.500, capped at 300.000
    assert.equal((await coupon("GIAM15", [{ slug: "gong-titanium-at305", qty: 1 }])).discount_vnd, 300000);

    const order = (code, phone) =>
      shop.post("/shop/orders", { name: "Khách Mã Giảm", phone, delivery: "pickup", payment: "transfer", store: "q5", coupon: code, lines: [{ slug: "gong-kinh-eyeloop-at225", qty: 1 }] }, from("10.20.0.1"));
    const usedUp = await order("HETLUOT", "0966100001");
    assert.equal(usedUp.status, 409);
    assert.equal(usedUp.body.code, "COUPON_USED_UP");

    const ha = browser();
    await ha.login("ha");
    const created = await ha.post("/admin/promotions", { code: "KM_TEST_ONCE", name: "Mã một lần", kind: "amount", value: 50000, usage_limit: 1, conditions: { channel: "web" } });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    assert.deepEqual([created.body.usage_limit, created.body.used_count, created.body.remaining], [1, 0, 1]);
    const first = await order("KM_TEST_ONCE", "0966100002");
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(first.body.discount_vnd, 50000);
    assert.equal(first.body.total_vnd, 1290000 - 50000);
    const after = (await ha.get(`/admin/promotions/${created.body.id}`)).body;
    assert.deepEqual([after.used_count, after.remaining], [1, 0]);
    const second = await order("KM_TEST_ONCE", "0966100003");
    assert.equal(second.status, 409);
    assert.equal(second.body.code, "COUPON_USED_UP");
    assert.equal((await ha.get(`/admin/promotions/${created.body.id}`)).body.used_count, 1, "a refused order does not use the voucher");
  });

  test("quote total equals the order total (lenses, voucher, shipping)", async () => {
    const shop = browser();
    const cart = {
      lines: [
        { slug: "gong-kinh-eyeloop-at230", qty: 1, color: "Nâu đồi mồi", lens: { od: { sph: -3.25, cyl: -0.5, axis: 90 }, os: { sph: -2.75 }, pd: 62 } },
        { slug: "khan-lau-kinh-microfiber", qty: 2 },
      ],
      coupon: "EYELOOP10",
      delivery: "delivery",
      zone: "province",
    };
    const quote = await shop.post("/shop/quote", cart);
    assert.equal(quote.status, 200, JSON.stringify(quote.body));
    const q = quote.body;
    assert.deepEqual(
      q.lines.map((l) => [l.unit_price_vnd, l.lens_price_vnd, l.line_total_vnd, l.lens?.index ?? null]),
      [
        [1490000, 690000, 2180000, "1.61"],
        [45000, 0, 90000, null],
      ],
    );
    assert.deepEqual([q.subtotal_vnd, q.discount_vnd, q.shipping_vnd, q.total_vnd], [2270000, 100000, 40000, 2210000]);
    const placed = await shop.post("/shop/orders", { ...cart, name: "Khách Đeo Kính", phone: "0966200001", address: "12 Đường Thử, TP. Cần Thơ", payment: "cod" }, from("10.20.0.2"));
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    assert.deepEqual([placed.body.subtotal_vnd, placed.body.discount_vnd, placed.body.shipping_vnd, placed.body.total_vnd], [q.subtotal_vnd, q.discount_vnd, q.shipping_vnd, q.total_vnd]);
    const ha = browser();
    await ha.login("ha");
    const o = (await ha.get(`/admin/orders/${placed.body.code}`)).body;
    assert.equal(o.total_vnd, q.total_vnd);
    assert.equal(o.shipping_vnd, 40000);
    assert.equal(o.has_lens, true);
    assert.equal(o.lines[0].lens_index, "1.61");
    assert.equal(o.lines[0].unit_price_vnd, 1490000 + 690000);
    assert.equal(o.lines[0].prescription.pd, 62);
    assert.equal(o.lines.reduce((s, l) => s + l.line_total_vnd, 0) + o.shipping_vnd, o.total_vnd);

    // an order needs the PD; lenses only go on frames
    const noPd = await shop.post("/shop/orders", { ...cart, lines: [{ slug: "gong-kinh-eyeloop-at230", qty: 1, lens: lensRx(-1) }], name: "Khách", phone: "0966200002", address: "12 Đường Thử, Quận 1", payment: "cod" }, from("10.20.0.2"));
    assert.equal(noPd.status, 422);
    assert.deepEqual(fieldsOf(noPd), ["lines.0.lens.pd"]);
    const sun = await shop.post("/shop/quote", { lines: [{ slug: "kinh-mat-eyeloop-s102", qty: 1, lens: { ...lensRx(-1), pd: 60 } }] });
    assert.equal(sun.status, 422);
    assert.deepEqual(fieldsOf(sun), ["lines.0.lens"]);
  });

  test("reviews of a product", async () => {
    const r = (await get("/shop/products/gong-kinh-eyeloop-at101/reviews")).body;
    assert.equal(r.count, 4);
    assert.equal(r.avg, 4.8);
    assert.deepEqual(r.histogram, { 1: 0, 2: 0, 3: 0, 4: 1, 5: 3 });
    assert.equal(r.rows.length, 4);
    assert.ok(r.rows.every((x) => x.author && !x.author.includes(" ")), "first name only");
    assert.ok(new Date(r.rows[0].created_at) >= new Date(r.rows[1].created_at));
    const verified = (await get("/shop/products/kinh-mat-eyeloop-s102/reviews")).body;
    assert.ok(verified.rows.some((x) => x.verified && x.author === "Thảo"));
    const hiddenOnly = (await get("/shop/products/gong-kinh-eyeloop-at130/reviews")).body;
    assert.deepEqual([hiddenOnly.count, hiddenOnly.avg, hiddenOnly.rows.length], [0, null, 0]);
    assert.equal((await get("/shop/products/khong-co/reviews")).status, 404);
  });

  test("admin: frame attributes, lens options, shipping rates", async () => {
    const ha = browser();
    await ha.login("ha");
    const item = (await ha.get(`/admin/items?q=AT-225`)).body[0];
    assert.equal(item.web.frame_shape, "oval");
    assert.equal(typeof item.sold_count, "number");
    const bad = await ha.put(`/admin/items/${item.id}/web`, { material: "gold" });
    assert.equal(bad.status, 422);
    const ok = await ha.put(`/admin/items/${item.id}/web`, { frame_shape: "round", nose_pad: "asian_fit" });
    assert.deepEqual([ok.body.web.frame_shape, ok.body.web.nose_pad], ["round", "asian_fit"]);
    assert.equal((await get("/shop/products/gong-kinh-eyeloop-at225")).body.frameShape, "round");
    await ha.put(`/admin/items/${item.id}/web`, { frame_shape: "oval", nose_pad: "european_fit" });

    assert.equal((await ha.get("/admin/lens-options")).body.length, 3);
    const lens = await ha.put("/admin/lens-options/L161", { price_vnd: 650000, reason: "Giá nhập giảm" });
    assert.equal(lens.status, 200, JSON.stringify(lens.body));
    assert.equal((await get("/shop/lens-options")).body.find((o) => o.code === "L161").price_vnd, 650000);
    await ha.put("/admin/lens-options/L161", { price_vnd: 690000 });
    assert.equal((await ha.put("/admin/lens-options/L174", { name: "Thiếu chiết suất" })).status, 422);

    const rate = await ha.put("/admin/shipping-rates/hcm_inner", { fee_vnd: 25000, free_from_vnd: null });
    assert.deepEqual([rate.body.fee_vnd, rate.body.free_from_vnd], [25000, null]);
    const paid = (await browser().post("/shop/quote", { lines: [{ slug: "gong-kinh-eyeloop-at230", qty: 1 }], zone: "hcm_inner" })).body;
    assert.equal(paid.shipping_vnd, 25000);
    await ha.put("/admin/shipping-rates/hcm_inner", { fee_vnd: 20000, free_from_vnd: 500000 });
    assert.equal((await ha.put("/admin/shipping-rates/mars", { fee_vnd: 1 })).status, 404);
    const cashier = browser();
    await cashier.login("lan");
    assert.equal((await cashier.put("/admin/shipping-rates/hcm_inner", { fee_vnd: 0 })).status, 403);
  });
});
