-- EYELOOP database schema (PostgreSQL 14+).
-- Run once on an empty database: psql -d eyeloop -f schema.sql   (or: npm run db:setup -w @eyeloop/api)
-- Money is whole VND in bigint. Times are timestamptz (stored in UTC, shown in Asia/Ho_Chi_Minh).

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------ stores and staff
CREATE TABLE locations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE,            -- "q5", "pn"… (the admin names stores by code)
  name            text NOT NULL,
  address         text,
  phone           text,
  is_active       boolean NOT NULL DEFAULT true,
  sells_online    boolean NOT NULL DEFAULT false,  -- its stock is shown on the website
  fulfills_online boolean NOT NULL DEFAULT false   -- it takes web orders
);

CREATE TABLE staff (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username            text NOT NULL UNIQUE,
  full_name           text NOT NULL,
  password_hash       text NOT NULL,
  roles               text[] NOT NULL,
  location_ids        uuid[],                      -- NULL = every store
  is_active           boolean NOT NULL DEFAULT true,
  failed_logins       int NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT staff_roles_known CHECK (roles <@ ARRAY['cashier','optometrist','store_manager','area_manager','accountant','director','ecom_ops','content_editor','crm_staff','admin']::text[])
);

-- One row per signed-in browser. Only hashes of the tokens are stored.
CREATE TABLE admin_sessions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  staff_id        uuid NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  access_hash     text NOT NULL UNIQUE,
  access_expires  timestamptz NOT NULL,
  refresh_hash    text NOT NULL UNIQUE,
  refresh_expires timestamptz NOT NULL,
  revoked_at      timestamptz,
  user_agent      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_sessions_staff ON admin_sessions (staff_id);

-- ------------------------------------------------------------------ catalogue
CREATE TABLE items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku              text NOT NULL UNIQUE,
  barcode          text UNIQUE,
  base_name        text NOT NULL,
  item_type        text NOT NULL CHECK (item_type IN ('frame','sunglasses','lens','contact_lens','accessory','service','promo','other')),
  brand            text,
  uom              text DEFAULT 'Cái',
  base_price_vnd   bigint NOT NULL CHECK (base_price_vnd >= 0),
  tax_rate_percent numeric(5,2) NOT NULL DEFAULT 10,
  is_active        boolean NOT NULL DEFAULT true,
  -- web part (edited by the content team)
  display_name     text,
  slug             text UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  short_desc       text,
  description      text,
  seo_title        text,
  seo_desc         text,
  images           text[] NOT NULL DEFAULT '{}',
  is_visible       boolean NOT NULL DEFAULT false,
  sort_weight      int NOT NULL DEFAULT 0,
  frame_width_mm   numeric(5,1),
  lens_width_mm    numeric(5,1),
  bridge_mm        numeric(5,1),
  temple_mm        numeric(5,1),
  lens_height_mm   numeric(5,1),
  tryon_model_url  text,
  tryon_model_type text,
  -- shown by the shop only
  web_category     text,           -- "Kính gọng", "Kính mát"…
  subtitle         text,
  colors           jsonb NOT NULL DEFAULT '[]',   -- [{ "name": "Đen nhám", "hex": "#151515" }]
  compare_at_vnd   bigint,         -- crossed-out "was" price on the website
  badge            text,
  rating           numeric(2,1),
  reviews          int NOT NULL DEFAULT 0,
  -- frame attributes used by the shop filters
  frame_shape      text CHECK (frame_shape IN ('browline','cat_eye','oval','round','square','rectangle','aviator')),
  material         text CHECK (material IN ('titanium','acetate','stainless_steel','tr90','mixed')),
  nose_pad         text CHECK (nose_pad IN ('asian_fit','european_fit')),
  sold_count       int NOT NULL DEFAULT 0 CHECK (sold_count >= 0),   -- units handed over ("bán chạy")
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX items_type ON items (item_type);

CREATE TABLE categories (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  sort int NOT NULL DEFAULT 0     -- display order (smaller first), set on the admin's category screen
);
CREATE TABLE item_categories (
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  PRIMARY KEY (item_id, category_id)
);

CREATE TABLE promotions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code       text NOT NULL UNIQUE,
  name       text NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('percent','amount','gift','combo')),
  value      numeric(14,2) NOT NULL CHECK (value >= 0),   -- percent / gift: a percentage; amount: VND
  starts_at  timestamptz,
  ends_at    timestamptz,
  conditions jsonb,                                        -- e.g. { "min_order_vnd": 1000000 }
  stackable  boolean NOT NULL DEFAULT false,
  source     text NOT NULL DEFAULT 'admin',
  is_active  boolean NOT NULL DEFAULT true,
  item_ids   uuid[],                                       -- NULL = every item
  -- voucher limits (web coupons): NULL = no limit
  usage_limit        int CHECK (usage_limit IS NULL OR usage_limit > 0),
  used_count         int NOT NULL DEFAULT 0 CHECK (used_count >= 0),
  per_customer_limit int CHECK (per_customer_limit IS NULL OR per_customer_limit > 0),
  max_discount_vnd   bigint CHECK (max_discount_vnd IS NULL OR max_discount_vnd > 0),   -- cap of a percent discount
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT promotions_period CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at)
);

-- ------------------------------------------------------------------ customers
CREATE TABLE customers (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name   text NOT NULL,
  phone       text NOT NULL,            -- normalised "0912345678"; never sent whole to the admin
  email       text,
  birthday    date,
  gender      text CHECK (gender IN ('male','female','other')),
  source      text NOT NULL DEFAULT 'pos',   -- pos, web, zalo, phone
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','merged')),
  merged_into uuid REFERENCES customers(id),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX customers_phone_active ON customers (phone) WHERE status = 'active';

CREATE TABLE customer_consents (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  purpose     text NOT NULL,            -- eye_data, zalo, marketing
  granted     boolean NOT NULL,
  recorded_by uuid REFERENCES staff(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customer_consents_customer ON customer_consents (customer_id, purpose, recorded_at DESC);

-- ------------------------------------------------------------------ orders and money
CREATE TABLE payment_methods (
  code      text PRIMARY KEY,
  name      text NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('cash','transfer','card','cod','other')),
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE orders (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code                  text NOT NULL UNIQUE,          -- WO-YYMM-000123
  channel               text NOT NULL CHECK (channel IN ('pos','web')),
  location_id           uuid NOT NULL REFERENCES locations(id),
  customer_id           uuid REFERENCES customers(id),
  seller_id             uuid REFERENCES staff(id),
  status                text NOT NULL DEFAULT 'new' CHECK (status IN ('new','awaiting_payment','confirmed','preparing','ready','shipped','fulfilled','delivery_failed','cancelled','return_requested','returned')),
  cod                   boolean NOT NULL DEFAULT false,
  delivery_method       text CHECK (delivery_method IN ('pickup','delivery')),
  shipping_address      jsonb,
  has_lens              boolean NOT NULL DEFAULT false,
  note                  text,                           -- written by the customer
  internal_note         text,                           -- written by staff
  subtotal_vnd          bigint NOT NULL DEFAULT 0,
  discount_vnd          bigint NOT NULL DEFAULT 0,
  shipping_vnd          bigint NOT NULL DEFAULT 0,
  total_vnd             bigint NOT NULL DEFAULT 0 CHECK (total_vnd >= 0),
  due_date              date,
  hold_expires_at       timestamptz,
  pending_approval_code text,
  cancel_request_code   text,
  cancelled_at          timestamptz,
  cancel_reason         text,
  invoice_request       jsonb,
  receipt_print_count   int NOT NULL DEFAULT 0,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_location_created ON orders (location_id, created_at DESC);
CREATE INDEX orders_customer ON orders (customer_id);
CREATE INDEX orders_status ON orders (status);

CREATE TABLE order_lines (
  order_id          uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  line_no           int NOT NULL,
  item_id           uuid REFERENCES items(id),
  sku               text NOT NULL,
  name              text NOT NULL,
  color             text,
  qty               int NOT NULL CHECK (qty > 0),
  unit_price_vnd    bigint NOT NULL CHECK (unit_price_vnd >= 0),
  line_discount_vnd bigint NOT NULL DEFAULT 0 CHECK (line_discount_vnd >= 0),
  line_total_vnd    bigint NOT NULL CHECK (line_total_vnd >= 0),
  is_gift           boolean NOT NULL DEFAULT false,
  promotion_code    text,
  -- prescription lenses fitted to a frame: unit_price_vnd already INCLUDES lens_price_vnd (one pair per frame)
  lens_index        text CHECK (lens_index IN ('1.56','1.61','1.67')),
  lens_price_vnd    bigint NOT NULL DEFAULT 0 CHECK (lens_price_vnd >= 0),
  prescription      jsonb,                           -- { od: {sph, cyl, axis}, os: {…}, pd }
  PRIMARY KEY (order_id, line_no)
);

-- ------------------------------------------------------------------ shop pricing: lenses, shipping, reviews
-- Prescription lens options sold with a frame. Price is for the PAIR.
CREATE TABLE lens_options (
  code        text PRIMARY KEY,
  lens_index  text NOT NULL CHECK (lens_index IN ('1.56','1.61','1.67')),
  name        text NOT NULL,
  price_vnd   bigint NOT NULL CHECK (price_vnd >= 0),
  description text,
  sort        int NOT NULL DEFAULT 0,
  is_active   boolean NOT NULL DEFAULT true,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Delivery fee per zone; free when the order value reaches free_from_vnd (NULL = never free).
CREATE TABLE shipping_rates (
  zone          text PRIMARY KEY,
  label         text NOT NULL,
  fee_vnd       bigint NOT NULL CHECK (fee_vnd >= 0),
  free_from_vnd bigint CHECK (free_from_vnd IS NULL OR free_from_vnd >= 0),
  sort          int NOT NULL DEFAULT 0,
  is_active     boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reviews (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  customer_id uuid REFERENCES customers(id),
  order_id    uuid REFERENCES orders(id),             -- set = verified purchase
  rating      int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  title       text,
  body        text,
  status      text NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_item ON reviews (item_id, status, created_at DESC);

CREATE TABLE payments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,          -- PT-YYMM-000123
  order_id    uuid NOT NULL REFERENCES orders(id),
  kind        text NOT NULL CHECK (kind IN ('deposit','payment')),
  method_code text NOT NULL REFERENCES payment_methods(code),
  amount_vnd  bigint NOT NULL CHECK (amount_vnd > 0),
  status      text NOT NULL DEFAULT 'confirmed',
  via_bank    boolean NOT NULL DEFAULT false,
  received_by uuid REFERENCES staff(id),
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payments_order ON payments (order_id);

-- Sale document: cash_sale when paid in full, invoice when the rest is owed.
CREATE TABLE sales_docs (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code      text NOT NULL UNIQUE,
  order_id  uuid NOT NULL UNIQUE REFERENCES orders(id),
  doc_type  text NOT NULL CHECK (doc_type IN ('cash_sale','invoice')),
  total_vnd bigint NOT NULL,
  due_date  date,
  issued_by uuid REFERENCES staff(id),
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fulfillments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,
  order_id     uuid NOT NULL UNIQUE REFERENCES orders(id),
  fulfilled_by uuid REFERENCES staff(id),
  fulfilled_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE order_history (
  id         bigserial PRIMARY KEY,
  order_id   uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status text,
  to_status  text NOT NULL,
  at         timestamptz NOT NULL DEFAULT now(),
  by_type    text NOT NULL DEFAULT 'staff',   -- staff, customer, system
  by_id      uuid,
  note       text
);
CREATE INDEX order_history_order ON order_history (order_id, at);

CREATE TABLE shifts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  location_id      uuid NOT NULL REFERENCES locations(id),
  staff_id         uuid NOT NULL REFERENCES staff(id),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opened_at        timestamptz NOT NULL DEFAULT now(),
  closed_at        timestamptz,
  opening_cash_vnd bigint NOT NULL CHECK (opening_cash_vnd >= 0),
  counted_cash_vnd bigint,
  expected_cash_vnd bigint,
  note             text
);
CREATE UNIQUE INDEX shifts_one_open ON shifts (location_id, staff_id) WHERE status = 'open';

CREATE TABLE bank_transactions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider        text NOT NULL DEFAULT 'sepay',
  provider_txn_id text NOT NULL,
  account         text,
  direction       text NOT NULL CHECK (direction IN ('in','out')),
  amount_vnd      bigint NOT NULL,
  content         text,
  received_at     timestamptz NOT NULL DEFAULT now(),
  match_status    text NOT NULL DEFAULT 'unmatched' CHECK (match_status IN ('matched','unmatched','manual')),
  match_note      text,
  matched_order_id uuid REFERENCES orders(id),
  matched_at      timestamptz,
  matched_by      uuid REFERENCES staff(id),
  UNIQUE (provider, provider_txn_id)
);

-- ------------------------------------------------------------------ stock
CREATE TABLE stock_balances (
  location_id   uuid NOT NULL REFERENCES locations(id),
  item_id       uuid NOT NULL REFERENCES items(id),
  opening_qty   int NOT NULL DEFAULT 0,   -- counted stock (adjustments change it)
  receipts_qty  int NOT NULL DEFAULT 0,   -- posted temporary receipts not yet matched with the supplier document
  reserved_qty  int NOT NULL DEFAULT 0,   -- held by open orders
  fulfilled_qty int NOT NULL DEFAULT 0,   -- handed over to customers
  PRIMARY KEY (location_id, item_id)
);

CREATE TABLE stock_ledger (
  id         bigserial PRIMARY KEY,
  location_id uuid NOT NULL REFERENCES locations(id),
  item_id    uuid NOT NULL REFERENCES items(id),
  movement   text NOT NULL,   -- opening, receipt, reserve, release, fulfill, adjust
  qty        int NOT NULL,
  ref_type   text,
  ref_code   text,
  note       text,
  created_by uuid REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_ledger_location ON stock_ledger (location_id, created_at DESC);

CREATE TABLE temp_receipts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  location_id uuid NOT NULL REFERENCES locations(id),
  po_ref      text,
  note        text,
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','matched')),
  created_by  uuid REFERENCES staff(id),
  posted_by   uuid REFERENCES staff(id),
  posted_at   timestamptz,
  matched_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE temp_receipt_lines (
  receipt_id uuid NOT NULL REFERENCES temp_receipts(id) ON DELETE CASCADE,
  item_id    uuid NOT NULL REFERENCES items(id),
  qty        int NOT NULL CHECK (qty > 0),
  PRIMARY KEY (receipt_id, item_id)
);

-- ------------------------------------------------------------------ eye care
CREATE TABLE appointments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code          text NOT NULL UNIQUE,     -- LH-DDMM-000
  customer_id   uuid NOT NULL REFERENCES customers(id),
  location_id   uuid NOT NULL REFERENCES locations(id),
  service       text NOT NULL CHECK (service IN ('eye_exam','fitting','pickup','other')),
  start_at      timestamptz NOT NULL,
  end_at        timestamptz NOT NULL,
  status        text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','confirmed','checked_in','done','no_show','cancelled')),
  source        text NOT NULL DEFAULT 'pos',
  note          text,
  cancel_reason text,
  created_by    uuid REFERENCES staff(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointments_location_start ON appointments (location_id, start_at);

-- Eye exam values are health data: read only by the store's care roles, or with a written reason.
CREATE TABLE eye_exams (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id      uuid NOT NULL REFERENCES customers(id),
  location_id      uuid NOT NULL REFERENCES locations(id),
  appointment_code text,
  exam_date        date NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
  examiner_id      uuid NOT NULL REFERENCES staff(id),
  payload          jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX eye_exams_customer ON eye_exams (customer_id, exam_date DESC);

-- ------------------------------------------------------------------ control
CREATE TABLE approvals (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code           text NOT NULL UNIQUE,     -- DY-YYMM-0001
  type           text NOT NULL CHECK (type IN ('discount','cancel','refund','return','role_change')),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  subject_type   text NOT NULL,
  subject_ref    text NOT NULL,
  location_id    uuid REFERENCES locations(id),
  amount_vnd     bigint NOT NULL DEFAULT 0,
  reason         text NOT NULL,
  required_level int NOT NULL CHECK (required_level BETWEEN 1 AND 3),
  requested_by   uuid NOT NULL REFERENCES staff(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  decided_by     uuid REFERENCES staff(id),
  decided_at     timestamptz,
  decision_note  text
);

-- Append only: the API never updates or deletes rows here.
CREATE TABLE audit_log (
  id          bigserial PRIMARY KEY,
  at          timestamptz NOT NULL DEFAULT now(),
  actor_type  text NOT NULL,        -- staff, customer, system
  actor_id    uuid,
  action      text NOT NULL,
  entity_type text NOT NULL,
  entity_id   text NOT NULL,
  reason      text,
  before      jsonb,
  after       jsonb
);
CREATE INDEX audit_log_entity ON audit_log (entity_type, entity_id, at DESC);
CREATE INDEX audit_log_at ON audit_log (at DESC);

-- A repeated write with the same Idempotency-Key answers the stored result instead of running twice.
CREATE TABLE idempotency_keys (
  key         text NOT NULL,
  staff_id    uuid NOT NULL,
  method      text NOT NULL,
  path        text NOT NULL,
  status_code int NOT NULL,
  body        jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (staff_id, key)
);

-- Running numbers for document codes, one counter per prefix and month.
CREATE TABLE code_counters (
  prefix text PRIMARY KEY,
  value  int NOT NULL
);

-- ================================================================== CUSTOMER ACCOUNTS (website) — section owned by the account feature
-- Kept apart from staff on purpose (RBAC): customers sign in with their own table, sessions and cookies
-- (eyeloop_shop_session), so a customer session can never open /admin and a staff session never opens /shop/account.

-- The login of a customer: one row per customers row that has a website account.
CREATE TABLE IF NOT EXISTS customer_logins (
  customer_id         uuid PRIMARY KEY REFERENCES customers(id) ON DELETE CASCADE,
  email               text NOT NULL,
  password_hash       text NOT NULL,                 -- bcrypt
  email_verified      boolean NOT NULL DEFAULT false,
  addresses           jsonb NOT NULL DEFAULT '[]',   -- [{ label, name, phone, address, zone, is_default }]
  failed_logins       int NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  accepted_terms_at   timestamptz NOT NULL DEFAULT now(),
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  last_login_at       timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_logins_email ON customer_logins (lower(email));

-- One row per signed-in browser. Only the HMAC hash of the token is stored.
CREATE TABLE IF NOT EXISTS customer_sessions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  user_agent   text,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_sessions_customer ON customer_sessions (customer_id);

-- Prescription book kept by the customer (typed in, read from a photo, or copied from a store exam).
CREATE TABLE IF NOT EXISTS prescriptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  label       text NOT NULL,
  od          jsonb NOT NULL,                -- right eye { sph, cyl, axis, add? }
  os          jsonb NOT NULL,                -- left eye
  pd          numeric(4,1),
  source      text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','ocr','store')),
  measured_at date,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS prescriptions_customer ON prescriptions (customer_id, measured_at DESC);

CREATE TABLE IF NOT EXISTS wishlists (
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, item_id)
);

-- Last 20 products a customer opened (older rows are deleted on each new view).
CREATE TABLE IF NOT EXISTS recently_viewed (
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  item_id     uuid NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  viewed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, item_id)
);
CREATE INDEX IF NOT EXISTS recently_viewed_customer ON recently_viewed (customer_id, viewed_at DESC);

-- Product reviews (shared with the catalogue: GET reviews lives there). IF NOT EXISTS: the catalogue section may create it first.
CREATE TABLE IF NOT EXISTS reviews (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id     uuid REFERENCES items(id),
  customer_id uuid REFERENCES customers(id),
  order_id    uuid NULL REFERENCES orders(id),
  rating      int CHECK (rating BETWEEN 1 AND 5),
  title       text,
  body        text,
  status      text DEFAULT 'published',
  created_at  timestamptz DEFAULT now()
);
-- ================================================================== end of CUSTOMER ACCOUNTS

-- ================================================================== ONLINE PAYMENTS (VNPay)
-- One row per click on "Thanh toán VNPay": its own vnp_TxnRef, so a cancelled or failed try can be paid again.
-- The money itself is a normal payments row (method "vnpay") once VNPay confirms; this keeps the gateway trail.
CREATE TABLE IF NOT EXISTS payment_attempts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider       text NOT NULL DEFAULT 'vnpay',
  txn_ref        text NOT NULL UNIQUE,          -- vnp_TxnRef, e.g. WO2612000123V1
  order_id       uuid NOT NULL REFERENCES orders(id),
  amount_vnd     bigint NOT NULL CHECK (amount_vnd > 0),
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','success','failed','cancelled')),
  response_code  text,                          -- vnp_ResponseCode (00 ok, 24 cancelled by the customer, ...)
  transaction_no text,                          -- vnp_TransactionNo, the VNPay reference
  bank_code      text,
  payment_code   text,                          -- PT-... created when the money was applied
  note           text,                          -- NEEDS_REFUND:<reason> when money came for an order that could not take it
  client_ip      text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  completed_at   timestamptz
);
CREATE INDEX IF NOT EXISTS payment_attempts_order ON payment_attempts (order_id, created_at DESC);
-- ================================================================== end of ONLINE PAYMENTS

-- ================================================================== SERVICE REQUESTS (warranty / exchange / return) — section owned by the service-requests feature
-- A customer asks for warranty, an exchange or a return on ONE line of an own fulfilled order
-- (website: /shop/account/requests); staff move it new -> received -> processing -> done | rejected (/admin/requests).
-- history: [{ status, at, by_type, by_id, by_name, note }] in order, written by the API only.
CREATE TABLE IF NOT EXISTS service_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE,                       -- YC-YYMM-0001
  customer_id     uuid NOT NULL REFERENCES customers(id),
  order_id        uuid NOT NULL REFERENCES orders(id),
  line_no         int NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('warranty','exchange','return')),
  reason          text NOT NULL,
  description     text,
  photos          text[] NOT NULL DEFAULT '{}',               -- image URLs only, never uploaded files
  preferred_store uuid REFERENCES locations(id),
  status          text NOT NULL DEFAULT 'new' CHECK (status IN ('new','received','processing','done','rejected')),
  resolution      text,
  refund_vnd      bigint CHECK (refund_vnd IS NULL OR refund_vnd >= 0),
  handled_by      uuid REFERENCES staff(id),
  history         jsonb NOT NULL DEFAULT '[]',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  closed_at       timestamptz,
  FOREIGN KEY (order_id, line_no) REFERENCES order_lines(order_id, line_no)
);
-- one open request per order line
CREATE UNIQUE INDEX IF NOT EXISTS service_requests_one_open ON service_requests (order_id, line_no) WHERE status NOT IN ('done','rejected');
CREATE INDEX IF NOT EXISTS service_requests_customer ON service_requests (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS service_requests_status ON service_requests (status, created_at DESC);
-- ================================================================== end of SERVICE REQUESTS

-- ================================================================== WEBSITE INBOX (contact form + job applications)
-- Messages sent from the website's contact page and job pages. Staff with inbox.view read and mark them handled.
CREATE TABLE IF NOT EXISTS contact_messages (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('contact','job')),
  topic       text,
  name        text NOT NULL,
  phone       text,
  email       text,
  store_code  text,
  job_slug    text,
  body        text NOT NULL DEFAULT '',
  status      text NOT NULL DEFAULT 'new' CHECK (status IN ('new','handled')),
  handled_by  uuid REFERENCES staff(id),
  handled_at  timestamptz,
  handle_note text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contact_messages_status ON contact_messages (status, created_at DESC);
CREATE INDEX IF NOT EXISTS contact_messages_kind ON contact_messages (kind, created_at DESC);
-- ================================================================== end of WEBSITE INBOX

-- ================================================================== ACCOUNT EXTRAS (password reset, notifications) — section owned by the account-extra feature
-- "Quên mật khẩu": one row per reset link. Only the HMAC hash of the token is stored; single use, 30 minutes,
-- at most 3 per account and hour (checked in routes/account-extra.js).
CREATE TABLE IF NOT EXISTS customer_password_resets (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id  uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  token_hash   text NOT NULL UNIQUE,
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz,                 -- set when used, or when a newer link replaces it
  requested_ip text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_password_resets_customer ON customer_password_resets (customer_id, created_at DESC);
-- Notifications are derived from orders, payments, appointments and reviews; only "read up to" is stored.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS notifications_seen_at timestamptz;
-- ================================================================== end of ACCOUNT EXTRAS
