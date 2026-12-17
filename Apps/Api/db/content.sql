-- Website content edited in the admin (banner, home page, menu, FAQ, campaigns, stores, quiz, policies, articles).
-- Safe to run again on a live database: every statement can be repeated. Loaded by scripts/content-setup.js.

-- One row per piece of content. `draft` is what the admin edits, `published` is what visitors see.
CREATE TABLE IF NOT EXISTS content_docs (
  key          text PRIMARY KEY,
  draft        jsonb NOT NULL,
  published    jsonb,                                   -- null = never published: the website shows its built-in content
  status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','published')),
  rev          int NOT NULL DEFAULT 1,                  -- +1 on every save: two people never overwrite each other silently
  version      int NOT NULL DEFAULT 0,                  -- number of the published version
  submitted_by uuid REFERENCES staff(id),
  return_note  text,
  updated_by   uuid REFERENCES staff(id),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS content_versions (
  key          text NOT NULL REFERENCES content_docs(key) ON DELETE CASCADE,
  version      int NOT NULL,
  data         jsonb NOT NULL,
  published_by uuid REFERENCES staff(id),
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (key, version)
);

-- Uploaded pictures and short videos, kept in the database so one backup holds everything. Content names them "media:<id>".
CREATE TABLE IF NOT EXISTS content_media (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mime       text NOT NULL,
  name       text NOT NULL,
  size       int NOT NULL,
  bytes      bytea NOT NULL,
  created_by uuid REFERENCES staff(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Articles. The columns are the working copy; `live` is the copy visitors read (null = not on the website).
CREATE TABLE IF NOT EXISTS articles (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no             int GENERATED ALWAYS AS IDENTITY UNIQUE,
  slug           text NOT NULL UNIQUE,
  title          text NOT NULL,
  summary        text NOT NULL DEFAULT '',
  category       text NOT NULL,
  cover          text NOT NULL DEFAULT '',
  cover_alt      text NOT NULL DEFAULT '',
  takeaways      text NOT NULL DEFAULT '',              -- one line each
  body           text NOT NULL DEFAULT '',              -- format: src/lib/richtext.js
  faq            text NOT NULL DEFAULT '',              -- "question | answer", one line each
  products       text[] NOT NULL DEFAULT '{}',
  featured       boolean NOT NULL DEFAULT false,
  status         text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','scheduled','published','removed')),
  rev            int NOT NULL DEFAULT 1,
  author_id      uuid REFERENCES staff(id),
  author_name    text NOT NULL,
  reviewed       boolean,                               -- the optometrist's opinion was given (null = unknown)
  return_note    text,
  publish_at     timestamptz,                           -- wanted time; null = as soon as it is approved
  published_at   timestamptz,
  live           jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS articles_scheduled ON articles (publish_at) WHERE status = 'scheduled';

-- 17/12/2026: the camera try-on was removed. Drops its two (always empty) columns and the sentence that advertised it.
ALTER TABLE items DROP COLUMN IF EXISTS tryon_model_url, DROP COLUMN IF EXISTS tryon_model_type;
UPDATE articles SET
  faq  = replace(faq, 'Có. Bạn có thể đeo thử bằng camera ngay trên trang sản phẩm, hoặc giữ mẫu để thử tại cửa hàng.', 'Có. Bạn có thể giữ mẫu để đeo thử tại cửa hàng trước khi quyết định.'),
  live = replace(live::text, 'Có. Bạn có thể đeo thử bằng camera ngay trên trang sản phẩm, hoặc giữ mẫu để thử tại cửa hàng.', 'Có. Bạn có thể giữ mẫu để đeo thử tại cửa hàng trước khi quyết định.')::jsonb
WHERE faq LIKE '%đeo thử bằng camera%' OR live::text LIKE '%đeo thử bằng camera%';
