// Unit tests of the pure pricing rules (no database): lens index, shipping fee, voucher checks.
import assert from "node:assert/strict";
import { describe, test } from "node:test";

process.env.DATABASE_URL ??= "postgres://unused@127.0.0.1:1/unused"; // db.js needs it set; nothing connects here
const { chooseLens, eyePower, indexForPower, recommendIndex, validatePrescription } = await import("../src/services/lens.js");
const { normalizeZone, shippingFor } = await import("../src/services/shipping.js");
const { voucherDiscount, voucherProblem } = await import("../src/services/pricing.js");

const rx = (sph, cyl = 0, axis = null, os = null) => ({ od: { sph, cyl, axis }, os: os ?? { sph, cyl, axis } });

describe("lens index rule", () => {
  test("boundaries and presets", () => {
    const cases = [
      [0, "1.56"],
      [-1.5, "1.56"],
      [-2, "1.56"],
      [-2.25, "1.61"],
      [-2.5, "1.61"],
      [-3.25, "1.61"],
      [-4, "1.61"],
      [-4.25, "1.67"],
      [-6.5, "1.67"],
      [3.5, "1.61"], // plus lenses use the magnitude too
    ];
    for (const [sph, index] of cases) assert.equal(recommendIndex(rx(sph)).index, index, `SPH ${sph}`);
    assert.equal(indexForPower(2), "1.56");
    assert.equal(indexForPower(4), "1.61");
    assert.equal(indexForPower(4.01), "1.67");
  });

  test("half the cylinder counts, the stronger eye decides", () => {
    assert.equal(eyePower({ sph: -1.75, cyl: -1 }), 2.25);
    assert.equal(recommendIndex(rx(-1.75, -1, 90)).index, "1.61");
    assert.equal(recommendIndex(rx(-1.75, -0.5, 90)).index, "1.56");
    const r = recommendIndex({ od: { sph: -1, cyl: 0 }, os: { sph: -3.75, cyl: -0.75 } });
    assert.deepEqual([r.index, r.power, r.eye], ["1.67", 4.125, "os"]);
  });

  test("validation", () => {
    const ok = validatePrescription({ od: { sph: "-1,50", cyl: -0.75, axis: 180 }, os: { sph: 0 }, pd: 62.5 });
    assert.deepEqual(ok.errors, []);
    assert.equal(ok.value.od.sph, -1.5);
    const fields = (input, opts) => validatePrescription(input, opts).errors.map((e) => e.field).sort();
    assert.deepEqual(fields({ od: { sph: -1.3 }, os: { sph: -25 } }), ["od.sph", "os.sph"]);
    assert.deepEqual(fields({ od: { sph: 0, cyl: 0.5 }, os: { sph: 0, cyl: -6.25 } }), ["od.cyl", "os.cyl"]);
    assert.deepEqual(fields({ od: { sph: -1, cyl: -1 }, os: { sph: -1, cyl: -1, axis: 181 } }), ["od.axis", "os.axis"]);
    assert.deepEqual(fields({ od: { sph: -1 }, os: { sph: -1, cyl: -1, axis: 45.5 } }), ["os.axis"]);
    assert.deepEqual(fields({ od: { sph: 12.25 }, os: { sph: -20 }, pd: 45 }), ["od.sph", "pd"]);
    assert.deepEqual(fields({ od: { sph: 0 }, os: { sph: 0 } }, { requirePd: true }), ["pd"]);
    assert.deepEqual(fields({ od: { sph: 0 } }, { prefix: "lines.0.lens." }), ["lines.0.lens.os"]);
  });

  test("choice, override and options", () => {
    const options = [
      { code: "L161", lens_index: "1.61", name: "1.61", price_vnd: 690000 },
      { code: "L156", lens_index: "1.56", name: "1.56", price_vnd: 390000 },
      { code: "L167", lens_index: "1.67", name: "1.67", price_vnd: 1190000 },
    ];
    const pick = chooseLens(rx(-3.25), options);
    assert.equal(pick.chosen.code, "L161");
    assert.deepEqual(pick.options.map((o) => [o.index, o.recommended]), [["1.56", false], ["1.61", true], ["1.67", false]]);
    assert.match(pick.reason, /3,25 D/);
    const lower = chooseLens(rx(-6.5), options, "1.56");
    assert.equal(lower.chosen.price_vnd, 390000);
    assert.ok(lower.warning);
    assert.equal(chooseLens(rx(-1), options, "1.67").warning, null);
  });
});

describe("shipping fee", () => {
  const rates = [
    { zone: "hcm_inner", label: "Nội thành TP.HCM", fee_vnd: 20000, free_from_vnd: 500000 },
    { zone: "hcm_outer", label: "Ngoại thành TP.HCM", fee_vnd: 30000, free_from_vnd: 1500000 },
    { zone: "province", label: "Tỉnh/thành khác", fee_vnd: 40000, free_from_vnd: 2500000 },
  ];
  test("per zone, free threshold, pickup, legacy zones", () => {
    assert.equal(shippingFor({ delivery: "delivery", zone: "hcm_inner", value: 499999, rates }).shipping_vnd, 20000);
    assert.equal(shippingFor({ delivery: "delivery", zone: "hcm_inner", value: 500000, rates }).shipping_vnd, 0);
    assert.equal(shippingFor({ delivery: "delivery", zone: "hcm_outer", value: 1490000, rates }).free_shipping_remaining_vnd, 10000);
    assert.equal(shippingFor({ delivery: "delivery", zone: "province", value: 2490000, rates }).shipping_vnd, 40000);
    assert.equal(shippingFor({ delivery: "delivery", zone: "province", value: 2500000, rates }).shipping_vnd, 0);
    assert.equal(shippingFor({ delivery: "pickup", zone: "province", value: 1, rates }).shipping_vnd, 0);
    assert.equal(shippingFor({ delivery: "delivery", zone: "mars", value: 1, rates }), null);
    assert.deepEqual(["le5", "from5to10", "over10", "province"].map(normalizeZone), ["hcm_inner", "hcm_inner", "hcm_outer", "province"]);
  });
});

describe("voucher rules", () => {
  const base = { code: "X", kind: "amount", value: 100000, is_active: true, starts_at: null, ends_at: null, conditions: { min_order_vnd: 1000000 }, usage_limit: null, used_count: 0, per_customer_limit: null, max_discount_vnd: null };
  const problem = (p, ctx) => voucherProblem({ ...base, ...p }, { subtotal: 2000000, eligible: 2000000, ...ctx })?.code ?? null;
  test("valid, expired, not started, minimum, used up, per customer, pos only", () => {
    assert.equal(problem({}), null);
    assert.equal(problem({ ends_at: new Date(Date.now() - 1000) }), "COUPON_EXPIRED");
    assert.equal(problem({ starts_at: new Date(Date.now() + 60000) }), "COUPON_NOT_STARTED");
    assert.equal(problem({}, { subtotal: 999999 }), "COUPON_MIN");
    assert.equal(problem({ usage_limit: 5, used_count: 5 }), "COUPON_USED_UP");
    assert.equal(problem({ usage_limit: 5, used_count: 4 }), null);
    assert.equal(problem({ per_customer_limit: 1 }, { usedByCustomer: 1 }), "COUPON_CUSTOMER_LIMIT");
    assert.equal(problem({ conditions: { channel: "pos" } }), "COUPON_INVALID");
    assert.equal(problem({ is_active: false }), "COUPON_INVALID");
    assert.equal(problem({}, { eligible: 0 }), "COUPON_NOT_APPLICABLE");
    assert.equal(voucherProblem(null, { subtotal: 1, eligible: 1 }).code, "COUPON_INVALID");
  });
  test("discount: amount capped by the order, percent capped by max_discount_vnd", () => {
    assert.equal(voucherDiscount(base, 2000000), 100000);
    assert.equal(voucherDiscount(base, 50000), 50000);
    assert.equal(voucherDiscount({ ...base, kind: "percent", value: 15, max_discount_vnd: 300000 }, 1500000), 225000);
    assert.equal(voucherDiscount({ ...base, kind: "percent", value: 15, max_discount_vnd: 300000 }, 2290000), 300000);
  });
});
