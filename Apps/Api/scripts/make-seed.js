// Writes db/seed_data.sql: demo stores, staff, catalogue, customers, orders with money and stock, appointments,
// approvals and bank transfers. Times are written relative to now() so "today" stays today whenever it is loaded.
//   node scripts/make-seed.js        (npm run db:seed-sql -w @eyeloop/api)
// Every demo account has the password DEMO_PASSWORD below. Change them before any real use.
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEMO_PASSWORD = "Eyeloop@2026";
const here = path.dirname(fileURLToPath(import.meta.url));

/** Stable uuid from a name, so the file is the same every time it is generated. */
const id = (name) => {
  const h = crypto.createHash("md5").update(`eyeloop:${name}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};
const lit = (v) => {
  if (v === null || v === undefined) return "NULL";
  if (typeof v === "number") return String(v);
  if (typeof v === "boolean") return v ? "true" : "false";
  if (v instanceof Raw) return v.sql;
  if (Array.isArray(v) && !v.length) return "'{}'";
  if (Array.isArray(v)) return `ARRAY[${v.map(lit).join(", ")}]::${typeof v[0] === "number" ? "int" : "text"}[]`;
  if (typeof v === "object") return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  return `'${String(v).replace(/'/g, "''")}'`;
};
class Raw {
  constructor(sql) {
    this.sql = sql;
  }
}
const raw = (sql) => new Raw(sql);
const ago = (minutes) => raw(`now() - interval '${minutes} minutes'`);
const inMin = (minutes) => raw(`now() + interval '${minutes} minutes'`);
const vnToday = (hhmm, dayOffset = 0) => raw(`((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + ${dayOffset} + time '${hhmm}') AT TIME ZONE 'Asia/Ho_Chi_Minh'`);
const dateFromToday = (days) => raw(`(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date + ${days}`);
const uuids = (list) => raw(`ARRAY[${list.map((x) => `'${x}'`).join(", ")}]::uuid[]`);

const out = [];
const insert = (table, rows) => {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  out.push(`INSERT INTO ${table} (${cols.join(", ")}) VALUES\n${rows.map((r) => `  (${cols.map((c) => lit(r[c])).join(", ")})`).join(",\n")};\n`);
};

// ------------------------------------------------------------------ stores
const STORES = [
  { code: "q5", name: "EYELOOP 1 - Q.5", address: "Quận 5, TP.HCM", phone: "1900 0000", sells: true, fulfils: true },
  { code: "pn", name: "EYELOOP 2 - Phú Nhuận", address: "Quận Phú Nhuận, TP.HCM", phone: "1900 0000", sells: true, fulfils: true },
  { code: "td", name: "EYELOOP 3 - Thủ Đức", address: "TP. Thủ Đức, TP.HCM", phone: "1900 0000", sells: true, fulfils: false },
  { code: "hn", name: "EYELOOP 4 - Hà Nội", address: "Hà Nội", phone: "1900 0000", sells: false, fulfils: false },
];
const L = Object.fromEntries(STORES.map((s) => [s.code, id(`location:${s.code}`)]));
insert(
  "locations",
  STORES.map((s) => ({ id: L[s.code], code: s.code, name: s.name, address: s.address, phone: s.phone, is_active: true, sells_online: s.sells, fulfills_online: s.fulfils })),
);

// ------------------------------------------------------------------ staff (same logins as the admin's demo accounts)
const hash = bcrypt.hashSync(DEMO_PASSWORD, 10);
const STAFF = [
  ["minh.kt", "Minh", ["admin"], null],
  ["lan", "Lan", ["cashier"], ["q5"]],
  ["dung", "Dung", ["cashier"], ["q5"]],
  ["hoang.khoa", "Hoàng Khoa", ["optometrist"], ["q5"]],
  ["thu.minh", "Thu Minh", ["store_manager"], ["q5"]],
  ["quoc.viet", "Quốc Việt", ["area_manager"], ["q5", "pn", "td"]],
  ["ha", "Hà", ["ecom_ops", "content_editor", "crm_staff"], null],
  ["thao", "Thảo", ["accountant"], null],
  ["giam.doc", "Giám đốc", ["director"], null],
];
const S = Object.fromEntries(STAFF.map(([u]) => [u, id(`staff:${u}`)]));
insert(
  "staff",
  STAFF.map(([username, name, roles, stores]) => ({ id: S[username], username, full_name: name, password_hash: hash, roles, location_ids: stores ? uuids(stores.map((c) => L[c])) : null })),
);

insert("payment_methods", [
  { code: "cash", name: "Tiền mặt", kind: "cash", is_active: true },
  { code: "transfer", name: "Chuyển khoản", kind: "transfer", is_active: true },
  { code: "card", name: "Thẻ", kind: "card", is_active: true },
  { code: "momo", name: "Ví MoMo", kind: "other", is_active: true },
  { code: "vnpay", name: "VNPay", kind: "other", is_active: true }, // web orders paid through the VNPay gateway
  { code: "cod", name: "Thu hộ (COD)", kind: "cod", is_active: true },
]);

// ------------------------------------------------------------------ catalogue (the website's products + a few store-only items)
const black = { name: "Đen nhám", hex: "#151515" };
const brown = { name: "Nâu đồi mồi", hex: "#7a4a2a" };
const silver = { name: "Bạc", hex: "#c9ccd1" };
const rose = { name: "Hồng nhạt", hex: "#d9c4bd" };
const grey = { name: "Xám khói", hex: "#736f69" };
const clear = { name: "Trong suốt", hex: "#e9ecef" };
const olive = { name: "Xanh rêu", hex: "#5c6a58" };
const tan = { name: "Be", hex: "#c8a084" };
const gold = { name: "Vàng gold", hex: "#c9a44c" };
const navy = { name: "Xanh navy", hex: "#2b3a55" };

// [key, sku, name, type, web category, subtitle, price, was, rating, reviews, colors, image, badge, slug, sizes]
const ITEMS = [
  ["at101", "AT-101-BK", "Gọng kính EYELOOP AT101", "frame", "Kính gọng", "Titanium siêu nhẹ", 1490000, 1890000, 4.9, 128, [black, brown, silver], "/images/list-p1.jpg", "Bán chạy", "gong-kinh-eyeloop-at101", [138, 53, 18, 145, 42]],
  ["s102", "AT-S102", "Kính mát EYELOOP S102", "sunglasses", "Kính mát", "Chống UV400", 1290000, 1590000, 4.8, 96, [black, brown], "/images/list-p2.jpg", null, "kinh-mat-eyeloop-s102", [142, 55, 18, 145, 46]],
  ["at203", "AT-203", "Gọng kính EYELOOP AT203", "frame", "Kính gọng", "Phong cách tối giản", 1690000, null, 4.9, 76, [rose, tan, silver], "/images/list-p3.jpg", null, "gong-kinh-eyeloop-at203", [136, 50, 19, 145, 40]],
  ["s205", "AT-S205", "Kính mát EYELOOP S205", "sunglasses", "Kính mát", "Thời trang, chống chói", 1390000, 1690000, 4.9, 142, [black, brown, silver], "/images/list-p4.jpg", null, "kinh-mat-eyeloop-s205", null],
  ["bluelight", "AT-LENS-BL", "Tròng kính Blue Light", "lens", "Tròng kính", "Lọc ánh sáng xanh", 790000, 990000, 4.9, 210, [], "/images/list-p5.jpg", null, "trong-kinh-blue-light", null],
  ["at305", "AT-305", "Gọng titanium AT305", "frame", "Kính gọng", "Nhẹ, bền và linh hoạt", 2290000, null, 4.9, 88, [black, silver, clear], "/images/list-p6.jpg", "Mới", "gong-titanium-at305", null],
  ["at208", "AT-208", "Gọng kính EYELOOP AT208", "frame", "Kính gọng", "Cổ điển hiện đại", 1590000, null, 4.8, 64, [brown, silver, tan], "/images/list-p7.jpg", null, "gong-kinh-eyeloop-at208", null],
  ["s301", "AT-S301", "Kính mát EYELOOP S301", "sunglasses", "Kính mát", "Dáng phi công thời thượng", 1790000, null, 4.9, 120, [grey, clear, tan], "/images/list-p8.jpg", null, "kinh-mat-eyeloop-s301", null],
  ["at112", "AT-112", "Gọng kính EYELOOP AT112", "frame", "Kính cận", "Trẻ trung, nhẹ nhàng", 1290000, 1490000, 4.8, 52, [clear, brown, grey], "/images/list-p9.jpg", null, "gong-kinh-eyeloop-at112", null],
  ["at118", "AT-118", "Gọng kính EYELOOP AT118", "frame", "Kính cận", "Phong cách Hàn Quốc", 1390000, null, 4.9, 105, [black, clear, tan], "/images/list-p10.jpg", null, "gong-kinh-eyeloop-at118", null],
  ["s209", "AT-S209", "Kính mát EYELOOP S209", "sunglasses", "Kính mát", "Chống UV, chống chói", 1490000, 1790000, 4.8, 67, [black, olive], "/images/list-p11.jpg", null, "kinh-mat-eyeloop-s209", null],
  ["at306", "AT-306", "Gọng kính EYELOOP AT306", "frame", "Kính cận", "Thanh lịch, nhẹ nhàng", 1690000, null, 4.9, 91, [black, rose, clear], "/images/list-p12.jpg", null, "gong-kinh-eyeloop-at306", null],
  // store items, not on the website
  ["bal375", "AT-BAL375", "Gọng BANACOCO BAL375-C3", "frame", null, "Nhựa acetate", 990000, null, null, 0, [], "/images/list-p7.jpg", null, "gong-banacoco-bal375-c3", null],
  ["vx160", "AT-VX160AS", "Tròng VISIONX 1.60AS", "lens", null, "Chiết suất 1.60, phi cầu", 720000, null, null, 0, [], "/images/list-p5.jpg", null, "trong-visionx-160as", null],
  ["case", "AT-CASE-DA", "Hộp kính da EYELOOP", "accessory", "Phụ kiện", "Quà tặng khi mua gọng", 150000, null, null, 0, [], "/images/cat-phu-kien.jpg", null, null, null],
  ["cloth", "AT-CLOTH", "Khăn lau kính microfiber", "accessory", "Phụ kiện", "Mềm, không trầy tròng", 45000, null, 4.7, 30, [], "/images/cat-phu-kien.jpg", null, "khan-lau-kinh-microfiber", null],
];

// More frames and sunglasses for the shop filters. Also written to db/catalog-extra.json for the website.
// [key, sku, name, type, web category, subtitle, price, was, rating, reviews, colors, [image, 2nd image], badge, slug, sizes, shape, material, nose pad, sold, days since added]
const EXTRA = [
  ["at120", "AT-120", "Gọng kính EYELOOP AT120", "frame", "Kính cận", "Dáng mắt mèo thanh lịch", 1390000, null, 4.8, 18, [black, rose, brown], ["/images/home-p1.jpg", "/images/list-p12.jpg"], "Mới", "gong-kinh-eyeloop-at120", [138, 52, 17, 145, 41], "cat_eye", "acetate", "asian_fit", 34, 6],
  ["at125", "AT-125", "Gọng kính EYELOOP AT125", "frame", "Kính cận", "Dáng tròn vintage", 1190000, 1390000, 4.8, 73, [brown, black, tan], ["/images/home-p2.jpg", "/images/list-p9.jpg"], null, "gong-kinh-eyeloop-at125", [134, 48, 20, 145, 44], "round", "acetate", "asian_fit", 156, 40],
  ["at130", "AT-130", "Gọng kính EYELOOP AT130", "frame", "Kính gọng", "Browline cổ điển", 1790000, null, 4.9, 41, [black, brown, gold], ["/images/home-p3.jpg", "/images/list-p7.jpg"], null, "gong-kinh-eyeloop-at130", [141, 51, 20, 145, 40], "browline", "mixed", "european_fit", 72, 25],
  ["at215", "AT-215", "Gọng titanium EYELOOP AT215", "frame", "Kính gọng", "Titanium nguyên khối, chỉ 9 gram", 2490000, 2790000, 4.9, 164, [silver, black, grey], ["/images/home-p4.jpg", "/images/list-p6.jpg"], "Bán chạy", "gong-titanium-eyeloop-at215", [139, 53, 18, 145, 36], "rectangle", "titanium", "asian_fit", 241, 90],
  ["at220", "AT-220", "Gọng kính EYELOOP AT220", "frame", "Kính cận", "Nhựa dẻo TR90 cho học sinh", 890000, null, 4.7, 97, [black, navy, clear], ["/images/list-p9.jpg", "/images/list-p10.jpg"], null, "gong-kinh-eyeloop-at220", [128, 48, 16, 135, 34], "rectangle", "tr90", "asian_fit", 188, 60],
  ["at225", "AT-225", "Gọng kính EYELOOP AT225", "frame", "Kính gọng", "Oval kim loại mảnh", 1290000, null, 4.8, 29, [silver, rose, gold], ["/images/list-p12.jpg", "/images/list-p3.jpg"], null, "gong-kinh-eyeloop-at225", [136, 50, 19, 145, 38], "oval", "stainless_steel", "european_fit", 45, 15],
  ["at230", "AT-230", "Gọng kính EYELOOP AT230", "frame", "Kính cận", "Vuông bản to cá tính", 1490000, null, 4.8, 58, [black, brown, clear], ["/images/list-p10.jpg", "/images/home-p2.jpg"], null, "gong-kinh-eyeloop-at230", [142, 52, 18, 145, 45], "square", "acetate", "asian_fit", 98, 30],
  ["at310", "AT-310", "Gọng titanium AT310", "frame", "Kính gọng", "Gọng tròn titanium siêu nhẹ", 2590000, null, 5.0, 12, [silver, black, gold], ["/images/list-p6.jpg", "/images/home-p4.jpg"], "Mới", "gong-titanium-at310", [134, 47, 21, 145, 42], "round", "titanium", "european_fit", 21, 3],
  ["at315", "AT-315", "Gọng kính EYELOOP AT315", "frame", "Kính gọng", "Dáng phi công kim loại", 1690000, null, 4.7, 26, [silver, gold], ["/images/list-p1.jpg", "/images/list-p8.jpg"], null, "gong-kinh-eyeloop-at315", [140, 55, 15, 145, 48], "aviator", "stainless_steel", "european_fit", 37, 12],
  ["at320", "AT-320", "Gọng kính EYELOOP AT320", "frame", "Kính cận", "Nửa viền thanh lịch cho dân văn phòng", 1590000, 1790000, 4.9, 47, [black, silver, navy], ["/images/list-p7.jpg", "/images/home-p3.jpg"], null, "gong-kinh-eyeloop-at320", [140, 52, 18, 145, 38], "browline", "mixed", "asian_fit", 63, 45],
  ["s110", "AT-S110", "Kính mát EYELOOP S110", "sunglasses", "Kính mát", "Mắt mèo chống UV400", 1390000, null, 4.8, 22, [black, brown, rose], ["/images/list-p2.jpg", "/images/list-p4.jpg"], "Mới", "kinh-mat-eyeloop-s110", [140, 53, 18, 145, 44], "cat_eye", "acetate", "asian_fit", 29, 8],
  ["s215", "AT-S215", "Kính mát EYELOOP S215", "sunglasses", "Kính mát", "Khung tròn, tròng phân cực", 1590000, 1890000, 4.8, 54, [black, olive, tan], ["/images/list-p4.jpg", "/images/list-p2.jpg"], null, "kinh-mat-eyeloop-s215", [138, 50, 21, 145, 46], "round", "acetate", "european_fit", 84, 50],
  ["s220", "AT-S220", "Kính mát EYELOOP S220", "sunglasses", "Kính mát", "Phi công tròng phân cực", 1890000, null, 4.9, 133, [silver, gold, grey], ["/images/list-p8.jpg", "/images/list-p1.jpg"], "Bán chạy", "kinh-mat-eyeloop-s220", [142, 58, 14, 145, 50], "aviator", "stainless_steel", "european_fit", 210, 120],
  ["s305", "AT-S305", "Kính mát EYELOOP S305", "sunglasses", "Kính mát", "Thể thao TR90, ôm mặt", 990000, 1190000, 4.7, 61, [black, grey, navy], ["/images/list-p11.jpg", "/images/list-p8.jpg"], null, "kinh-mat-eyeloop-s305", [144, 56, 17, 140, 45], "square", "tr90", "asian_fit", 102, 70],
  ["s310", "AT-S310", "Kính mát EYELOOP S310", "sunglasses", "Kính mát", "Chữ nhật titanium, tròng khói", 2390000, null, 4.9, 19, [grey, black], ["/images/home-p1.jpg", "/images/list-p11.jpg"], null, "kinh-mat-eyeloop-s310", [141, 54, 17, 145, 40], "rectangle", "titanium", "asian_fit", 18, 10],
];
// frame attributes of the original items: [shape, material, nose pad, sold, days since added]
const ATTR = {
  at101: ["rectangle", "titanium", "asian_fit", 320, 400],
  s102: ["square", "acetate", "asian_fit", 150, 380],
  at203: ["oval", "acetate", "asian_fit", 110, 360],
  s205: ["cat_eye", "acetate", "european_fit", 175, 340],
  bluelight: [null, null, null, 260, 330],
  at305: ["round", "titanium", "european_fit", 95, 20],
  at208: ["browline", "mixed", "asian_fit", 80, 300],
  s301: ["aviator", "stainless_steel", "european_fit", 140, 280],
  at112: ["round", "tr90", "asian_fit", 70, 260],
  at118: ["square", "acetate", "asian_fit", 130, 240],
  s209: ["rectangle", "tr90", "asian_fit", 60, 220],
  at306: ["cat_eye", "acetate", "asian_fit", 115, 200],
  bal375: ["rectangle", "acetate", "asian_fit", 12, 500],
};
const EXTRA_IMAGES = {};
for (const x of EXTRA) {
  const [key, sku, name, type, cat, subtitle, price, was, rating, reviews, colors, images, badge, slug, sizes, shape, material, nose, sold, days] = x;
  ITEMS.push([key, sku, name, type, cat, subtitle, price, was, rating, reviews, colors, images[0], badge, slug, sizes]);
  EXTRA_IMAGES[key] = images;
  ATTR[key] = [shape, material, nose, sold, days];
}
fs.writeFileSync(
  path.join(here, "..", "db", "catalog-extra.json"),
  `${JSON.stringify(
    EXTRA.map(([, sku, name, , category, subtitle, price, oldPrice, rating, reviews, colors, images, badge, slug, sizes, frame_shape, material, nose_pad]) => ({
      slug,
      sku,
      name,
      subtitle,
      category,
      price,
      oldPrice,
      rating,
      reviews,
      colors,
      image: images[0],
      images,
      badge,
      frame_shape,
      material,
      nose_pad,
      sizes: { frame_width_mm: sizes[0], lens_width_mm: sizes[1], bridge_mm: sizes[2], temple_mm: sizes[3], lens_height_mm: sizes[4] },
    })),
    null,
    2,
  )}\n`,
);
const I = Object.fromEntries(ITEMS.map((x) => [x[0], { id: id(`item:${x[0]}`), sku: x[1], name: x[2], type: x[3], price: x[6] }]));
insert(
  "items",
  ITEMS.map(([key, sku, name, type, cat, subtitle, price, was, rating, reviews, colors, image, badge, slug, sizes], n) => ({
    id: I[key].id,
    sku,
    barcode: `893${String(100000000 + n).padStart(9, "0")}`,
    base_name: name,
    item_type: type,
    brand: name.includes("BANACOCO") ? "BANACOCO" : name.includes("VISIONX") ? "VISIONX" : "EYELOOP",
    uom: type === "lens" ? "Cặp" : "Cái",
    base_price_vnd: price,
    tax_rate_percent: 10,
    is_active: true,
    display_name: name,
    slug,
    short_desc: subtitle,
    description: `${name}: ${subtitle.toLowerCase()}. Bảo hành 12 tháng, đo mắt miễn phí tại hệ thống cửa hàng EYELOOP.`,
    seo_title: `${name} | EYELOOP`,
    seo_desc: `${name} chính hãng, ${subtitle.toLowerCase()}. Đo mắt miễn phí, nhận tại cửa hàng EYELOOP.`,
    images: EXTRA_IMAGES[key] ?? (image ? [image] : []),
    is_visible: !!cat && !!slug,
    sort_weight: 100 - n,
    frame_width_mm: sizes?.[0] ?? null,
    lens_width_mm: sizes?.[1] ?? null,
    bridge_mm: sizes?.[2] ?? null,
    temple_mm: sizes?.[3] ?? null,
    lens_height_mm: sizes?.[4] ?? null,
    web_category: cat,
    subtitle,
    colors: raw(`'${JSON.stringify(colors)}'::jsonb`),
    compare_at_vnd: was,
    badge,
    rating,
    reviews,
    frame_shape: ATTR[key]?.[0] ?? null,
    material: ATTR[key]?.[1] ?? null,
    nose_pad: ATTR[key]?.[2] ?? null,
    sold_count: ATTR[key]?.[3] ?? 0,
    created_at: ATTR[key] ? ago(60 * 24 * ATTR[key][4]) : ago(60 * 24 * 450),
  })),
);
const CATS = [
  ["gong", "Gọng kính", ["at101", "at203", "at305", "at208", "at112", "at118", "at306", "bal375", ...EXTRA.filter((x) => x[3] === "frame").map((x) => x[0])]],
  ["kinh-mat", "Kính mát", ["s102", "s205", "s301", "s209", ...EXTRA.filter((x) => x[3] === "sunglasses").map((x) => x[0])]],
  ["trong", "Tròng kính", ["bluelight", "vx160"]],
  ["phu-kien", "Phụ kiện", ["case", "cloth"]],
];
insert("categories", CATS.map(([slug, name]) => ({ id: id(`cat:${slug}`), name, slug })));
insert("item_categories", CATS.flatMap(([slug, , keys]) => keys.map((k) => ({ item_id: I[k].id, category_id: id(`cat:${slug}`) }))));

insert("promotions", [
  { id: id("promo:gift"), code: "KM_5111_T8", name: "Tặng hộp kính da khi mua gọng", kind: "gift", value: 100, starts_at: raw("now() - interval '13 days'"), ends_at: raw("now() + interval '17 days'"), conditions: { buy_type: "frame", gift_sku: "AT-CASE-DA" }, stackable: true, source: "admin", is_active: true, item_ids: uuids([I.case.id]) },
  { id: id("promo:lens10"), code: "KM_TRONG_10", name: "Giảm 10% tròng kính", kind: "percent", value: 10, starts_at: raw("now() - interval '5 days'"), ends_at: raw("now() + interval '25 days'"), conditions: null, stackable: false, source: "admin", is_active: true, item_ids: uuids([I.bluelight.id, I.vx160.id]) },
  { id: id("promo:coupon"), code: "EYELOOP10", name: "Mã giảm 100.000₫ cho đơn online từ 1.000.000₫", kind: "amount", value: 100000, starts_at: null, ends_at: null, conditions: { min_order_vnd: 1000000, channel: "web" }, stackable: false, source: "admin", is_active: true, item_ids: null },
  { id: id("promo:giam10"), code: "GIAM10", name: "Giảm 10% (tối đa 300.000₫) cho đơn đầu tiên từ 1.000.000₫", kind: "percent", value: 10, starts_at: null, ends_at: null, conditions: { min_order_vnd: 1000000, channel: "web" }, stackable: false, source: "admin", is_active: true, item_ids: null, per_customer_limit: 1, max_discount_vnd: 300000 },
  { id: id("promo:tet"), code: "KM_TET_2027", name: "Tết 2027: giảm 15% kính mát", kind: "percent", value: 15, starts_at: raw("now() + interval '30 days'"), ends_at: raw("now() + interval '60 days'"), conditions: null, stackable: false, source: "admin", is_active: true, item_ids: uuids([I.s102.id, I.s205.id, I.s301.id, I.s209.id]) },
  { id: id("promo:bf"), code: "KM_BF_2026", name: "Black Friday: giảm 200.000₫ gọng titanium", kind: "amount", value: 200000, starts_at: raw("now() - interval '25 days'"), ends_at: raw("now() - interval '15 days'"), conditions: null, stackable: false, source: "admin", is_active: true, item_ids: uuids([I.at101.id, I.at305.id]) },
  // web vouchers with limits (HETHAN and HETLUOT exist so the checkout errors can be tried)
  { id: id("promo:giam15"), code: "GIAM15", name: "Giảm 15% (tối đa 300.000₫) cho đơn online từ 1.500.000₫", kind: "percent", value: 15, starts_at: raw("now() - interval '10 days'"), ends_at: raw("now() + interval '50 days'"), conditions: { min_order_vnd: 1500000, channel: "web" }, stackable: false, source: "admin", is_active: true, item_ids: null, usage_limit: 100, used_count: 12, per_customer_limit: 1, max_discount_vnd: 300000 },
  { id: id("promo:hethan"), code: "HETHAN", name: "Mã thử: đã hết hạn", kind: "amount", value: 50000, starts_at: raw("now() - interval '40 days'"), ends_at: raw("now() - interval '10 days'"), conditions: { channel: "web" }, stackable: false, source: "admin", is_active: true, item_ids: null },
  { id: id("promo:hetluot"), code: "HETLUOT", name: "Mã thử: đã hết lượt", kind: "amount", value: 50000, starts_at: null, ends_at: null, conditions: { channel: "web" }, stackable: false, source: "admin", is_active: true, item_ids: null, usage_limit: 5, used_count: 5 },
].map((p) => ({ usage_limit: null, used_count: 0, per_customer_limit: null, max_discount_vnd: null, ...p })));

// ------------------------------------------------------------------ customers
const CUSTOMERS = [
  ["minhanh", "Nguyễn Minh Anh", "0912345678", "minhanh@example.com", "1994-03-12", "female", "pos"],
  ["tai", "Trần Hữu Tài", "0903222115", null, "1988-07-01", "male", "pos"],
  ["nhu", "Lê Ngọc Như", "0938111402", "ngocnhu@example.com", null, "female", "pos"],
  ["thao", "Phạm Thảo", "0971555230", null, null, "female", "pos"],
  ["khanh", "Võ Khánh", "0988777014", null, null, "male", "pos"],
  ["nam", "Lê Hoàng Nam", "0907333115", "hoangnam@example.com", "1985-11-20", "male", "pos"],
  ["trang", "Phạm Thu Trang", "0974666330", "thutrang@example.com", "1999-05-08", "female", "web"],
  ["huy", "Đặng Quốc Huy", "0913444820", null, null, "male", "web"],
  ["chau", "Trần Bảo Châu", "0938999204", "baochau@example.com", "1996-09-30", "female", "web"],
  ["linh", "Ngô Thùy Linh", "0909888123", null, null, "female", "zalo"],
];
const C = Object.fromEntries(CUSTOMERS.map(([k]) => [k, id(`customer:${k}`)]));
insert(
  "customers",
  CUSTOMERS.map(([k, name, phone, email, birthday, gender, source], n) => ({ id: C[k], full_name: name, phone, email, birthday, gender, source, created_at: ago(60 * 24 * (200 - n * 15)) })),
);
insert("customer_consents", [
  { customer_id: C.minhanh, purpose: "eye_data", granted: true, recorded_by: S.lan, recorded_at: ago(60 * 24 * 30) },
  { customer_id: C.minhanh, purpose: "zalo", granted: true, recorded_by: S.lan, recorded_at: ago(60 * 24 * 30) },
  { customer_id: C.tai, purpose: "eye_data", granted: true, recorded_by: S.lan, recorded_at: ago(60 * 24 * 2) },
  { customer_id: C.nhu, purpose: "zalo", granted: true, recorded_by: S.dung, recorded_at: ago(60 * 24 * 60) },
  { customer_id: C.chau, purpose: "eye_data", granted: true, recorded_by: S.lan, recorded_at: ago(60 * 24 * 90) },
]);

// ------------------------------------------------------------------ stock: opening balances
const balances = new Map();
const bal = (store, item) => {
  const key = `${store}:${item}`;
  if (!balances.has(key)) balances.set(key, { location_id: L[store], item_id: I[item].id, opening_qty: 0, receipts_qty: 0, reserved_qty: 0, fulfilled_qty: 0 });
  return balances.get(key);
};
const OPENING = { q5: 8, pn: 5, td: 3, hn: 2 };
for (const store of Object.keys(OPENING))
  for (const key of Object.keys(I)) {
    if (store === "q5" && key === "bal375") continue; // out of stock at Q.5
    bal(store, key).opening_qty = key === "case" || key === "cloth" ? OPENING[store] * 5 : key === "at208" && store === "q5" ? 2 : OPENING[store];
  }
const ledger = [];
for (const b of balances.values()) ledger.push({ location_id: b.location_id, item_id: b.item_id, movement: "opening", qty: b.opening_qty, ref_type: "opening", ref_code: null, note: "Tồn đầu kỳ", created_by: S["minh.kt"], created_at: ago(60 * 24 * 40) });

// ------------------------------------------------------------------ orders
const yymm = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()).slice(2, 7).replace("-", "");
const orderRows = [];
const lineRows = [];
const paymentRows = [];
const docRows = [];
const fulfilRows = [];
const historyRows = [];
const approvalRows = [];
let pay = 0;
let doc = 0;
let xk = 0;

/**
 * One order with everything that happened to it. `money`: [kind, method, amount, minutesAgo][].
 * `doc`: "cash_sale" | "invoice" | null. `path`: statuses after the first one, in order.
 */
function order(o) {
  const code = `WO-${yymm}-${o.n}`;
  const oid = id(`order:${code}`);
  const lines = o.lines.map(([key, qty, discount = 0, gift = false, promo = null], i) => {
    const it = I[key];
    const gross = it.price * qty;
    return { order_id: oid, line_no: i + 1, item_id: it.id, sku: it.sku, name: it.name, color: null, qty, unit_price_vnd: it.price, line_discount_vnd: discount, line_total_vnd: gross - discount, is_gift: gift, promotion_code: promo };
  });
  const subtotal = lines.reduce((s, l) => s + l.unit_price_vnd * l.qty, 0);
  const discount = lines.reduce((s, l) => s + l.line_discount_vnd, 0);
  const total = subtotal - discount;
  const created = o.at;
  const status = o.path.at(-1) ?? o.first;
  orderRows.push({
    id: oid,
    code,
    channel: o.channel ?? "pos",
    location_id: L[o.store ?? "q5"],
    customer_id: C[o.customer],
    seller_id: o.seller ? S[o.seller] : null,
    status,
    cod: !!o.cod,
    delivery_method: o.delivery ?? (o.channel === "web" ? "delivery" : null),
    shipping_address: o.delivery === "delivery" || (o.channel === "web" && o.delivery !== "pickup") ? { name: CUSTOMERS.find((c) => c[0] === o.customer)[1], address: "12 Đường mẫu, Phường 1, Quận 3, TP.HCM", zone: "le5" } : null,
    has_lens: lines.some((l) => I[Object.keys(I).find((k) => I[k].id === l.item_id)].type === "lens"),
    note: o.note ?? null,
    internal_note: o.internal ?? null,
    subtotal_vnd: subtotal,
    discount_vnd: 0,
    total_vnd: total,
    due_date: o.due ?? null,
    hold_expires_at: o.hold ?? null,
    pending_approval_code: o.approval ?? null,
    cancelled_at: status === "cancelled" ? ago(o.atMin - 30) : null,
    cancel_reason: status === "cancelled" ? o.cancelReason : null,
    created_at: ago(o.atMin),
    updated_at: ago(Math.max(o.atMin - 60, 1)),
  });
  lineRows.push(...lines);
  let step = o.atMin;
  historyRows.push({ order_id: oid, from_status: null, to_status: o.first, at: ago(step), by_type: o.channel === "web" ? "customer" : "staff", by_id: o.channel === "web" ? null : S[o.seller], note: null });
  let prev = o.first;
  for (const to of o.path) {
    step = Math.max(step - Math.ceil(o.atMin / (o.path.length + 2)), 1);
    historyRows.push({ order_id: oid, from_status: prev, to_status: to, at: ago(step), by_type: o.byBank && to === "confirmed" ? "system" : "staff", by_id: o.byBank && to === "confirmed" ? null : S[o.seller ?? "ha"], note: to === "cancelled" ? o.cancelReason : null });
    prev = to;
  }
  for (const [kind, method, amount, minutes, viaBank] of o.money ?? []) {
    pay += 1;
    paymentRows.push({ code: `PT-${yymm}-${String(pay).padStart(6, "0")}`, order_id: oid, kind, method_code: method, amount_vnd: amount, status: "confirmed", via_bank: !!viaBank, received_by: viaBank ? null : S[o.seller ?? "lan"], received_at: ago(minutes) });
  }
  if (o.doc) {
    doc += 1;
    docRows.push({ code: `HD-${yymm}-${String(doc).padStart(6, "0")}`, order_id: oid, doc_type: o.doc, total_vnd: total, due_date: o.doc === "invoice" ? (o.due ?? null) : null, issued_by: S[o.seller ?? "lan"], issued_at: ago(o.atMin - 5) });
  }
  // stock: open orders hold their goods, handed-over orders took them out
  const store = o.store ?? "q5";
  for (const l of lines) {
    const key = Object.keys(I).find((k) => I[k].id === l.item_id);
    if (status === "cancelled") continue;
    if (status === "fulfilled") {
      bal(store, key).fulfilled_qty += l.qty;
      ledger.push({ location_id: L[store], item_id: l.item_id, movement: "fulfill", qty: -l.qty, ref_type: "order", ref_code: code, note: null, created_by: S[o.seller ?? "lan"], created_at: ago(Math.max(o.atMin - 60, 1)) });
    } else {
      bal(store, key).reserved_qty += l.qty;
      ledger.push({ location_id: L[store], item_id: l.item_id, movement: "reserve", qty: -l.qty, ref_type: "order", ref_code: code, note: null, created_by: S[o.seller ?? "lan"], created_at: ago(o.atMin) });
    }
  }
  if (status === "fulfilled") {
    xk += 1;
    fulfilRows.push({ code: `XK-${yymm}-${String(xk).padStart(6, "0")}`, order_id: oid, fulfilled_by: S[o.seller ?? "lan"], fulfilled_at: ago(Math.max(o.atMin - 60, 1)) });
  }
  return { code, oid, total };
}

const today = (h) => {
  // minutes since a Vietnam clock time today; never in the future
  const now = new Date();
  const vn = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Ho_Chi_Minh" }));
  const t = new Date(vn);
  const [hh, mm] = h.split(":").map(Number);
  t.setHours(hh, mm, 0, 0);
  return Math.max(Math.round((vn - t) / 60000), 5);
};

// counter orders at Q.5
order({ n: "000131", customer: "minhanh", seller: "lan", atMin: today("10:24"), first: "new", path: ["confirmed", "preparing"], lines: [["at101", 1], ["vx160", 1], ["case", 1, 150000, true, "KM_5111_T8"]], money: [["payment", "cash", 2210000, today("10:24") - 3]], doc: "cash_sale" });
order({ n: "000129", customer: "tai", seller: "lan", atMin: today("09:51"), first: "new", path: ["confirmed", "preparing", "ready"], lines: [["at203", 1], ["vx160", 1]], money: [["deposit", "transfer", 1000000, today("09:51") - 2]], internal: "Khách muốn nhận sau 17h. Gọi trước 30 phút." });
order({ n: "000127", customer: "nhu", seller: "dung", atMin: today("09:10"), first: "new", path: ["confirmed", "ready", "fulfilled"], lines: [["cloth", 1]], money: [["payment", "cash", 45000, today("09:10") - 1]], doc: "cash_sale" });
order({ n: "000098", customer: "minhanh", seller: "lan", atMin: 60 * 24 * 31, first: "new", path: ["confirmed", "preparing", "ready"], lines: [["at305", 1]], money: [["deposit", "cash", 580000, 60 * 24 * 31 - 10]], doc: "invoice", due: dateFromToday(-3) });
order({ n: "000096", customer: "thao", seller: "dung", atMin: 60 * 24 * 14, first: "new", path: ["confirmed", "ready", "fulfilled"], lines: [["s102", 1, 310000]], money: [["payment", "card", 980000, 60 * 24 * 14 - 4]], doc: "cash_sale" });
const pendingDiscount = `DY-${yymm}-0001`;
const khanh = order({ n: "000090", customer: "khanh", seller: "lan", atMin: 60 * 24 * 2 + 200, first: "new", path: [], lines: [["at305", 1], ["bluelight", 1]], approval: pendingDiscount });
order({ n: "000088", customer: "nam", seller: "dung", store: "pn", atMin: 60 * 24 * 9, first: "new", path: ["confirmed", "ready", "fulfilled"], lines: [["at118", 1], ["vx160", 1]], money: [["deposit", "cash", 460000, 60 * 24 * 9 - 5]], doc: "invoice", due: dateFromToday(5) });
order({ n: "000085", customer: "linh", seller: "dung", atMin: 60 * 24 * 4, first: "new", path: ["cancelled"], lines: [["s301", 1]], cancelReason: "Khách đổi ý, chưa thu tiền" });
// web orders
order({ n: "000140", channel: "web", customer: "trang", atMin: 240, first: "awaiting_payment", path: [], lines: [["at203", 1]], hold: inMin(60 * 20), note: "Giao giờ hành chính giúp mình" });
order({ n: "000141", channel: "web", customer: "huy", atMin: 95, first: "new", path: [], cod: true, lines: [["s205", 1]] });
order({ n: "000138", channel: "web", customer: "chau", atMin: 60 * 26, first: "awaiting_payment", path: ["confirmed", "preparing"], byBank: true, lines: [["at305", 1]], money: [["payment", "transfer", 2290000, 60 * 25, true]], doc: "cash_sale" });
order({ n: "000135", channel: "web", customer: "nhu", atMin: 60 * 24 * 5, first: "awaiting_payment", path: ["confirmed", "preparing", "ready", "shipped", "fulfilled"], byBank: true, lines: [["at112", 1]], money: [["payment", "transfer", 1290000, 60 * 24 * 5 - 20, true]], doc: "cash_sale" });
order({ n: "000136", channel: "web", customer: "chau", delivery: "pickup", atMin: 60 * 3, first: "awaiting_payment", path: [], lines: [["cloth", 2]], hold: inMin(60 * 21) });

insert("orders", orderRows);
insert("order_lines", lineRows);
insert("payments", paymentRows);
insert("sales_docs", docRows);
insert("fulfillments", fulfilRows);
insert("order_history", historyRows);

// ------------------------------------------------------------------ shop pricing: lenses, shipping, reviews
insert("lens_options", [
  { code: "L156", lens_index: "1.56", name: "Tròng 1.56 phủ chống lóa", price_vnd: 390000, description: "Phù hợp độ cầu tương đương đến 2,00 D. Phủ chống lóa, chống trầy.", sort: 1, is_active: true },
  { code: "L161", lens_index: "1.61", name: "Tròng 1.61 mỏng nhẹ", price_vnd: 690000, description: "Phù hợp 2,25 D đến 4,00 D. Mỏng hơn khoảng 20% so với 1.56, lọc ánh sáng xanh.", sort: 2, is_active: true },
  { code: "L167", lens_index: "1.67", name: "Tròng 1.67 siêu mỏng", price_vnd: 1190000, description: "Cho độ trên 4,00 D. Siêu mỏng, phi cầu, mép tròng gọn trong gọng.", sort: 3, is_active: true },
]);
insert("shipping_rates", [
  { zone: "hcm_inner", label: "Nội thành TP.HCM", fee_vnd: 20000, free_from_vnd: 500000, sort: 1, is_active: true },
  { zone: "hcm_outer", label: "Ngoại thành TP.HCM", fee_vnd: 30000, free_from_vnd: 1500000, sort: 2, is_active: true },
  { zone: "province", label: "Tỉnh/thành khác", fee_vnd: 40000, free_from_vnd: 2500000, sort: 3, is_active: true },
]);
// [item, customer, rating, title, body, order number (verified purchase, a FULFILLED order) or null, days ago, status]
// (no seeded review by the demo website accounts, so their own review flow stays testable)
const REVIEWS = [
  ["at101", "minhanh", 5, "Nhẹ như không đeo", "Gọng titanium rất nhẹ, đeo cả ngày không đau sống mũi. Nhân viên chỉnh gọng kỹ.", null, 1, "published"],
  ["at101", "tai", 5, "Đáng tiền", "Mua lần thứ hai, gọng bền, màu đen nhám sang.", null, 40, "published"],
  ["at101", "linh", 4, "Đẹp nhưng hơi rộng", "Mặt mình nhỏ nên phải chỉnh càng lại, sau đó đeo ổn.", null, 75, "published"],
  ["at101", "huy", 5, "Rất ưng", "Đo mắt miễn phí, lấy kính trong ngày.", null, 120, "published"],
  ["at305", "trang", 5, "Gọng tròn rất xinh", "Chuyển khoản xong được xác nhận ngay, giao nhanh.", null, 2, "published"],
  ["at305", "minhanh", 4, "Chất lượng tốt", "Gọng chắc, chỉ tiếc màu bạc hơi kén da.", null, 25, "published"],
  ["at112", "huy", 5, "Hợp sinh viên", "Giá mềm, nhựa dẻo không sợ gãy.", null, 3, "published"],
  ["at112", "trang", 4, "Nhẹ và dễ thương", "Màu trong suốt nhìn trẻ trung.", null, 30, "published"],
  ["at118", "nam", 5, "Chuẩn phong cách Hàn", "Đeo lên mặt gọn, đệm mũi vừa vặn.", "000088", 7, "published"],
  ["at118", "khanh", 4, "Ổn", "Gọng đẹp, giao hàng hơi chậm một ngày.", null, 50, "published"],
  ["s102", "thao", 5, "Chống nắng tốt", "Đi biển cả tuần không chói mắt.", "000096", 12, "published"],
  ["s102", "chau", 4, "Đẹp", "Kính hơi to so với mặt mình nhưng vẫn đẹp.", null, 60, "published"],
  ["s205", "trang", 5, "Thời trang", "Dáng mắt mèo lên ảnh rất đẹp.", null, 18, "published"],
  ["s205", "linh", 3, "Tạm được", "Tròng tốt nhưng gọng hơi nặng với mình.", null, 90, "published"],
  ["s301", "huy", 5, "Phi công đúng chất", "Đeo lái xe rất đã, không chói.", null, 22, "published"],
  ["s301", "nam", 4, "Đẹp", "Màu xám khói hợp với áo sơ mi.", null, 100, "published"],
  ["at203", "trang", 5, "Tối giản, sang", "Màu hồng nhạt rất nhẹ nhàng.", null, 15, "published"],
  ["at208", "tai", 4, "Cổ điển", "Gọng nửa viền nhìn lịch sự, hợp đi làm.", null, 33, "published"],
  ["at306", "linh", 5, "Thanh lịch", "Đeo đi làm được khen nhiều.", null, 9, "published"],
  ["cloth", "tai", 5, "Mềm", "Lau sạch vân tay, không để lại xơ vải.", null, 4, "published"],
  ["bluelight", "minhanh", 5, "Đỡ mỏi mắt", "Làm máy tính cả ngày thấy đỡ mỏi hơn hẳn.", null, 45, "published"],
  ["bluelight", "khanh", 4, "Hiệu quả", "Tròng hơi ánh xanh khi nhìn nghiêng, nhưng dùng tốt.", null, 80, "published"],
  ["at215", "tai", 5, "Siêu nhẹ", "9 gram thật, đeo quên luôn là đang đeo kính.", null, 14, "published"],
  ["at215", "khanh", 5, "Bán chạy là có lý do", "Gọng titanium mà giá hợp lý.", null, 55, "published"],
  ["at125", "linh", 4, "Vintage dễ thương", "Gọng tròn hợp mặt trái xoan.", null, 20, "published"],
  ["at220", "huy", 5, "Mua cho con", "Bé nghịch vẫn không gãy, rất đáng tiền.", null, 26, "published"],
  ["at220", "thao", 2, "Hơi chật", "Size nhỏ, người lớn đeo hơi chật thái dương.", null, 35, "published"],
  ["s220", "nam", 5, "Phân cực rất rõ", "Nhìn mặt nước không còn chói.", null, 11, "published"],
  ["s220", "chau", 4, "Đẹp", "Màu vàng gold hơi nổi nhưng chất lượng tốt.", null, 64, "published"],
  ["at310", "minhanh", 5, "Mới mà ưng", "Gọng tròn titanium nhẹ, màu vàng gold sang.", null, 1, "published"],
  ["at130", "tai", 1, "Spam", "Nội dung quảng cáo, đã ẩn.", null, 5, "hidden"],
];
insert(
  "reviews",
  REVIEWS.map(([item, customer, rating, title, body, orderN, days, status], n) => ({
    id: id(`review:${n}`),
    item_id: I[item].id,
    customer_id: C[customer],
    order_id: orderN ? id(`order:WO-${yymm}-${orderN}`) : null,
    rating,
    title,
    body,
    status,
    created_at: ago(60 * 24 * days + 30 + n),
  })),
);

approvalRows.push(
  { code: pendingDiscount, type: "discount", status: "pending", subject_type: "order", subject_ref: khanh.code, location_id: L.q5, amount_vnd: 310000, reason: "Khách quen, mua gọng + tròng, xin giảm 10%", required_level: 1, requested_by: S.lan, created_at: ago(60 * 24 * 2 + 190) },
  { code: `DY-${yymm}-0002`, type: "discount", status: "approved", subject_type: "order", subject_ref: `WO-${yymm}-000096`, location_id: L.q5, amount_vnd: 310000, reason: "Trầy nhẹ mắt kính trưng bày", required_level: 1, requested_by: S.dung, created_at: ago(60 * 24 * 14 + 10), decided_by: S["thu.minh"], decided_at: ago(60 * 24 * 14 + 5), decision_note: "Đồng ý" },
);
insert("approvals", approvalRows);

// ------------------------------------------------------------------ stock documents
insert("temp_receipts", [
  { id: id("tr:1"), code: `NT-${yymm}-0001`, location_id: L.q5, po_ref: "PO-2611-118", note: "Hàng về đợt 2", status: "posted", created_by: S.lan, posted_by: S["thu.minh"], posted_at: ago(60 * 24 * 3), created_at: ago(60 * 24 * 3 + 30) },
  { id: id("tr:2"), code: `NT-${yymm}-0002`, location_id: L.q5, po_ref: "PO-2612-004", note: "Chờ cửa hàng trưởng kiểm", status: "draft", created_by: S.lan, posted_by: null, posted_at: null, created_at: ago(90) },
]);
insert("temp_receipt_lines", [
  { receipt_id: id("tr:1"), item_id: I.at101.id, qty: 3 },
  { receipt_id: id("tr:1"), item_id: I.case.id, qty: 10 },
  { receipt_id: id("tr:2"), item_id: I.at208.id, qty: 4 },
  { receipt_id: id("tr:2"), item_id: I.bal375.id, qty: 2 },
]);
bal("q5", "at101").receipts_qty += 3;
bal("q5", "case").receipts_qty += 10;
ledger.push({ location_id: L.q5, item_id: I.at101.id, movement: "receipt", qty: 3, ref_type: "temp_receipt", ref_code: `NT-${yymm}-0001`, note: null, created_by: S["thu.minh"], created_at: ago(60 * 24 * 3) });
ledger.push({ location_id: L.q5, item_id: I.case.id, movement: "receipt", qty: 10, ref_type: "temp_receipt", ref_code: `NT-${yymm}-0001`, note: null, created_by: S["thu.minh"], created_at: ago(60 * 24 * 3) });
insert("stock_balances", [...balances.values()]);
insert("stock_ledger", ledger);

// ------------------------------------------------------------------ eye care
insert("appointments", [
  { code: `LH-${yymm}-0001`, customer_id: C.chau, location_id: L.q5, service: "eye_exam", start_at: vnToday("09:00"), end_at: vnToday("09:30"), status: "done", source: "web", note: null, created_by: null },
  { code: `LH-${yymm}-0002`, customer_id: C.tai, location_id: L.q5, service: "pickup", start_at: vnToday("10:30"), end_at: vnToday("10:45"), status: "checked_in", source: "pos", note: "Nhận kính đơn 000129", created_by: S.lan },
  { code: `LH-${yymm}-0003`, customer_id: C.minhanh, location_id: L.q5, service: "eye_exam", start_at: vnToday("14:00"), end_at: vnToday("14:30"), status: "confirmed", source: "zalo", note: "Tái khám 12 tháng", created_by: S.lan },
  { code: `LH-${yymm}-0004`, customer_id: C.trang, location_id: L.q5, service: "fitting", start_at: vnToday("16:00"), end_at: vnToday("16:20"), status: "booked", source: "web", note: null, created_by: null },
  { code: `LH-${yymm}-0005`, customer_id: C.huy, location_id: L.q5, service: "eye_exam", start_at: vnToday("10:00", 1), end_at: vnToday("10:30", 1), status: "booked", source: "phone", note: null, created_by: S.dung },
  { code: `LH-${yymm}-0006`, customer_id: C.nam, location_id: L.pn, service: "eye_exam", start_at: vnToday("11:00"), end_at: vnToday("11:30"), status: "booked", source: "pos", note: null, created_by: S["quoc.viet"] },
]);
insert("eye_exams", [
  {
    customer_id: C.minhanh,
    location_id: L.q5,
    appointment_code: null,
    exam_date: dateFromToday(-365),
    examiner_id: S["hoang.khoa"],
    payload: { od: { sph: -2.25, cyl: -0.5, axis: 180, add: null, prism: null, base: null, va_unaided: "3/10", va_aided: "10/10" }, os: { sph: -2.0, cyl: -0.75, axis: 170, add: null, prism: null, base: null, va_unaided: "4/10", va_aided: "10/10" }, pd: { far: 62, near: 59, right: 31, left: 31 }, seg_height: null, notes: "Cận nhẹ tăng 0.25 so với lần trước", device: "Topcon KR-800" },
  },
  {
    customer_id: C.chau,
    location_id: L.q5,
    appointment_code: `LH-${yymm}-0001`,
    exam_date: dateFromToday(0),
    examiner_id: S["hoang.khoa"],
    payload: { od: { sph: -1.25, cyl: null, axis: null, add: null, prism: null, base: null, va_unaided: "5/10", va_aided: "10/10" }, os: { sph: -1.5, cyl: -0.25, axis: 10, add: null, prism: null, base: null, va_unaided: "5/10", va_aided: "10/10" }, pd: { far: 60, near: 57, right: 30, left: 30 }, seg_height: null, notes: null, device: "Topcon KR-800" },
  },
]);

// ------------------------------------------------------------------ money desk
insert("shifts", [{ location_id: L.q5, staff_id: S.lan, status: "open", opened_at: vnToday("08:00"), opening_cash_vnd: 1000000, note: null }]);
insert("bank_transactions", [
  { provider: "sepay", provider_txn_id: "SP88240", account: "0071000123456", direction: "in", amount_vnd: 2290000, content: `CK WO${yymm}000138 Tran Bao Chau`, received_at: ago(60 * 25), match_status: "matched", match_note: null, matched_order_id: id(`order:WO-${yymm}-000138`), matched_at: ago(60 * 25) },
  { provider: "sepay", provider_txn_id: "SP88251", account: "0071000123456", direction: "in", amount_vnd: 1290000, content: `WO ${yymm} 000135 thanh toan`, received_at: ago(60 * 24 * 5 - 20), match_status: "matched", match_note: null, matched_order_id: id(`order:WO-${yymm}-000135`), matched_at: ago(60 * 24 * 5 - 20) },
  { provider: "sepay", provider_txn_id: "SP88302", account: "0071000123456", direction: "in", amount_vnd: 1600000, content: `WO-${yymm}-000140 Pham Thu Trang 0974666330`, received_at: ago(120), match_status: "unmatched", match_note: "AMOUNT_MISMATCH", matched_order_id: null, matched_at: null },
  { provider: "sepay", provider_txn_id: "SP88310", account: "0071000123456", direction: "in", amount_vnd: 500000, content: "chuyen tien coc kinh", received_at: ago(70), match_status: "unmatched", match_note: "NO_ORDER_CODE", matched_order_id: null, matched_at: null },
]);

// ------------------------------------------------------------------ CUSTOMER ACCOUNTS (website logins) — section owned by the account feature
// Test data only. Same DEMO_PASSWORD. "nhu" has fulfilled orders (AT112 online, khăn lau at the counter), so the
// verified-purchase review flow can be shown; "chau" has orders but none fulfilled yet.
const CUSTOMER_LOGINS = [
  ["nhu", "khach.demo@eyeloop.vn"],
  ["chau", "bao.chau@eyeloop.vn"],
];
function seedCustomerAccounts() {
  insert(
    "customer_logins",
    CUSTOMER_LOGINS.map(([k, email]) => ({ customer_id: C[k], email, password_hash: hash, email_verified: true, addresses: raw(`${lit(JSON.stringify([{ label: "Nhà riêng", name: CUSTOMERS.find((c) => c[0] === k)[1], phone: CUSTOMERS.find((c) => c[0] === k)[2], address: "12 Đường mẫu, Phường 1, Quận 3, TP.HCM", zone: "hcm_inner", is_default: true }]))}::jsonb`), accepted_terms_at: ago(60 * 24 * 40) })),
  );
  insert("prescriptions", [
    { id: id("rx:nhu:1"), customer_id: C.nhu, label: "Đo tại EYELOOP Q.5", od: { sph: -2.25, cyl: -0.5, axis: 180 }, os: { sph: -2, cyl: -0.25, axis: 170 }, pd: 62, source: "store", measured_at: dateFromToday(-40), note: "Cận nhẹ ổn định, nên dùng tròng lọc ánh sáng xanh." },
    { id: id("rx:nhu:2"), customer_id: C.nhu, label: "Đơn kính cũ (2025)", od: { sph: -2, cyl: -0.5, axis: 180 }, os: { sph: -1.75, cyl: 0, axis: null }, pd: 62, source: "manual", measured_at: dateFromToday(-400), note: null },
  ]);
  insert("wishlists", [
    { customer_id: C.nhu, item_id: I.at203.id, created_at: ago(60 * 24 * 3) },
    { customer_id: C.nhu, item_id: I.s301.id, created_at: ago(60 * 24 * 2) },
    { customer_id: C.nhu, item_id: I.at306.id, created_at: ago(60 * 5) },
  ]);
  insert("recently_viewed", [
    { customer_id: C.nhu, item_id: I.at101.id, viewed_at: ago(30) },
    { customer_id: C.nhu, item_id: I.s205.id, viewed_at: ago(90) },
    { customer_id: C.nhu, item_id: I.at306.id, viewed_at: ago(60 * 5) },
  ]);
}
seedCustomerAccounts();
// ------------------------------------------------------------------ end of CUSTOMER ACCOUNTS

// ------------------------------------------------------------------ WEBSITE BOOKINGS + INBOX — section owned by the web booking / contact feature
// Web bookings of the demo customer "nhu" (khach.demo@eyeloop.vn): two upcoming, one past. Codes continue after 0006.
const WEB_APPOINTMENTS = [
  { code: `LH-${yymm}-0007`, customer_id: C.nhu, location_id: L.q5, service: "eye_exam", start_at: vnToday("10:00", 2), end_at: vnToday("10:30", 2), status: "booked", source: "web", note: "Hay mỏi mắt khi làm máy tính", created_by: null },
  { code: `LH-${yymm}-0008`, customer_id: C.nhu, location_id: L.pn, service: "fitting", start_at: vnToday("17:30", 6), end_at: vnToday("17:50", 6), status: "confirmed", source: "web", note: null, created_by: null },
  { code: `LH-${yymm}-0009`, customer_id: C.nhu, location_id: L.q5, service: "eye_exam", start_at: vnToday("15:00", -40), end_at: vnToday("15:30", -40), status: "done", source: "web", note: null, created_by: null },
];
const LAST_LH = 9;
insert("appointments", WEB_APPOINTMENTS);
insert("contact_messages", [
  { kind: "contact", topic: "Tư vấn sản phẩm", name: "Trần Gia Hân", phone: "0905123456", email: null, store_code: "q5", job_slug: null, body: "Mình cận 3 độ, muốn tìm gọng titan nhẹ đeo cả ngày. Cửa hàng còn mẫu AT203 màu bạc không ạ?", status: "new", handled_by: null, handled_at: null, created_at: ago(45) },
  { kind: "contact", topic: "Bảo hành, đổi trả", name: "Lý Minh Khoa", phone: "0938765123", email: "minhkhoa@example.com", store_code: null, job_slug: null, body: "Kính mua tháng trước bị lỏng bản lề, mang qua cửa hàng chỉnh được không?", status: "new", handled_by: null, handled_at: null, created_at: ago(60 * 5) },
  { kind: "contact", topic: "Hóa đơn", name: "Công ty Minh Phát", phone: null, email: "ketoan@example.com", store_code: null, job_slug: null, body: "Nhờ xuất hóa đơn công ty cho đơn hàng tuần trước.", status: "handled", handled_by: S.ha, handled_at: ago(60 * 20), created_at: ago(60 * 26) },
  { kind: "job", topic: "Ứng tuyển", name: "Phạm Quỳnh Anh", phone: "0977111222", email: "quynhanh@example.com", store_code: null, job_slug: "chuyen-vien-khuc-xa", body: "Tốt nghiệp cử nhân khúc xạ, 2 năm kinh nghiệm đo mắt.\n\nCV: https://example.com/cv-quynh-anh.pdf", status: "new", handled_by: null, handled_at: null, created_at: ago(60 * 9) },
  { kind: "job", topic: "Ứng tuyển", name: "Đỗ Hải Long", phone: "0912000333", email: "hailong@example.com", store_code: null, job_slug: "chuyen-vien-khuc-xa", body: "Muốn làm ca tối.", status: "handled", handled_by: S.ha, handled_at: ago(60 * 24 * 2), created_at: ago(60 * 24 * 3) },
].map((m) => ({ handle_note: null, ...m })));
// ------------------------------------------------------------------ end of WEBSITE BOOKINGS + INBOX

// ------------------------------------------------------------------ SERVICE REQUESTS + INVOICE REQUESTS — section owned by the service-requests feature
// Warranty / exchange / return requests on fulfilled orders (routes/service-requests.js), and VAT invoice requests
// kept in orders.invoice_request. The demo website customer "nhu" has one closed request; the open ones belong to
// customers without a website login, so the website's own request flow stays testable.
const histStep = (status, minutesAgo, byType, by = null, note = null) =>
  `jsonb_build_object('status', ${lit(status)}, 'at', now() - interval '${minutesAgo} minutes', 'by_type', ${lit(byType)}, 'by_id', ${by ? lit(S[by]) : "NULL"}, 'by_name', ${by ? lit(STAFF.find(([u]) => u === by)[1]) : "NULL"}, 'note', ${lit(note)})`;
const SERVICE_REQUESTS = [
  // [n, order number, line, kind, reason, description, store, status, created minutes ago, steps [status, minutes ago, staff, note][], resolution, refund]
  [1, "000088", 1, "warranty", "Gọng lỏng bản lề", "Càng trái bị lỏng, đeo hay tuột xuống mũi.", "pn", "processing", 60 * 24 * 2, [["received", 60 * 24 * 2 - 90, "ha", "Khách mang kính đến cửa hàng"], ["processing", 60 * 24, "ha", "Đang thay ốc bản lề"]], null, null],
  [2, "000096", 1, "warranty", "Tròng bong lớp phủ", "Lớp phủ chống chói bị loang ở mắt phải sau 2 tuần.", "q5", "new", 60 * 3, [], null, null],
  [3, "000135", 1, "exchange", "Giao sai màu", "Đặt gọng màu trong suốt nhưng nhận màu nâu.", "q5", "done", 60 * 24 * 4, [["received", 60 * 24 * 4 - 120, "ha", null], ["processing", 60 * 24 * 4 - 180, "ha", null], ["done", 60 * 24 * 3, "ha", "Đã đổi gọng đúng màu tại cửa hàng"]], "Đổi gọng AT112 màu trong suốt", null],
  [4, "000088", 2, "return", "Không hợp số độ", "Tròng nhìn mờ, muốn trả.", "pn", "rejected", 60 * 24 * 8, [["rejected", 60 * 24 * 7, "ha", "Tròng đã cắt theo đơn kính riêng, không áp dụng trả hàng. Đã hẹn đo lại miễn phí."]], null, null],
];
const ORDER_CUSTOMER = Object.fromEntries(orderRows.map((o) => [o.code, o.customer_id]));
out.push(
  `INSERT INTO service_requests (code, customer_id, order_id, line_no, kind, reason, description, photos, preferred_store, status, resolution, refund_vnd, handled_by, history, created_at, updated_at, closed_at) VALUES\n${SERVICE_REQUESTS.map(
    ([n, orderN, line, kind, reason, description, store, status, at, steps, resolution, refund]) => {
      const code = `WO-${yymm}-${orderN}`;
      const last = steps.at(-1);
      const history = `jsonb_build_array(${[histStep("new", at, "customer"), ...steps.map(([s, m, by, note]) => histStep(s, m, "staff", by, note))].join(", ")})`;
      return `  (${[lit(`YC-${yymm}-${String(n).padStart(4, "0")}`), lit(ORDER_CUSTOMER[code]), lit(id(`order:${code}`)), line, lit(kind), lit(reason), lit(description), "'{}'", lit(L[store]), lit(status), lit(resolution), lit(refund), last ? lit(S[last[2]]) : "NULL", history, lit(ago(at)), lit(ago(last ? last[1] : at)), status === "done" || status === "rejected" ? lit(ago(last[1])) : "NULL"].join(", ")})`;
    },
  ).join(",\n")};\n`,
);
insert("code_counters", [{ prefix: `YC-${yymm}`, value: SERVICE_REQUESTS.length }]);
// VAT invoice requests: two waiting for the accountant, one issued
const INVOICE_REQUESTS = [
  ["000096", { buyer_type: "company", buyer_name: "Công ty TNHH Minh Phát", tax_code: "0312345678", email: "ketoan@example.com", address: "45 Đường mẫu, Phường 2, Quận 1, TP.HCM", status: "requested" }, 60 * 24 * 13],
  ["000138", { buyer_type: "person", buyer_name: "Trần Bảo Châu", tax_code: null, email: "baochau@example.com", address: null, status: "requested" }, 60 * 25],
  ["000135", { buyer_type: "company", buyer_name: "Công ty CP Ánh Dương", tax_code: "0109876543", email: "hoadon@example.com", address: "12 Đường mẫu, Phường 1, Quận 3, TP.HCM", status: "issued", invoice_no: "AA/26E-0000123", issued_by: S.thao, issued_by_name: "Thảo" }, 60 * 24 * 5 - 30],
];
for (const [orderN, inv, minutesAgo] of INVOICE_REQUESTS) {
  const extra = inv.status === "issued" ? `, 'issued_at', now() - interval '${minutesAgo - 60 * 24} minutes'` : "";
  out.push(`UPDATE orders SET invoice_request = ${lit(inv)} || jsonb_build_object('requested_at', now() - interval '${minutesAgo} minutes'${extra}) WHERE code = ${lit(`WO-${yymm}-${orderN}`)};\n`);
}
// ------------------------------------------------------------------ end of SERVICE REQUESTS + INVOICE REQUESTS

// counters continue after the codes used above
insert("code_counters", [
  { prefix: `WO-${yymm}`, value: 200 },
  { prefix: `PT-${yymm}`, value: pay },
  { prefix: `HD-${yymm}`, value: doc },
  { prefix: `XK-${yymm}`, value: xk },
  { prefix: `DY-${yymm}`, value: 2 },
  { prefix: `NT-${yymm}`, value: 2 },
  { prefix: `LH-${yymm}`, value: LAST_LH },
]);

const header = `-- EYELOOP demo data. Generated by scripts/make-seed.js: edit that file, not this one.
-- Load after schema.sql on an empty database. Times are relative to now(), so "today" is the day it is loaded.
-- Demo staff logins: ${STAFF.map(([u]) => u).join(", ")}. Password of every demo account: ${DEMO_PASSWORD}
-- (change it before any real use: POST /admin/auth/password).
-- Demo website customer logins (test data, same password): ${CUSTOMER_LOGINS.map(([, e]) => e).join(", ")} (or their phone numbers).

BEGIN;
`;
const file = path.join(here, "..", "db", "seed_data.sql");
fs.writeFileSync(file, `${header}\n${out.join("\n")}\nCOMMIT;\n`);
console.log(`wrote ${path.relative(process.cwd(), file)} (${orderRows.length} orders, ${ITEMS.length} items, ${CUSTOMERS.length} customers)`);
