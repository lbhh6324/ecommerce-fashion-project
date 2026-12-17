// Staff accounts for the admin.
//   npm run staff:create -w @eyeloop/api            creates the team below (skips usernames that exist)
//   npm run staff:create -w @eyeloop/api -- --list  lists the accounts in the database
//   npm run staff:create -w @eyeloop/api -- --disable-demo   turns off the sample accounts (shared sample password)
//   npm run staff:add -w @eyeloop/api -- --username ten.dang.nhap --name "Họ tên" --role cashier --stores q5
// Passwords are typed in the terminal (not shown, never stored in a file): one for the top admin,
// one shared by the members. Everybody changes it after the first sign-in (Tài khoản > Đổi mật khẩu).
import bcrypt from "bcryptjs";
import pg from "pg";

const ROLES = ["cashier", "optometrist", "store_manager", "area_manager", "accountant", "director", "ecom_ops", "content_editor", "crm_staff", "admin"];

/**
 * The team: one account per member of the project group (roles follow the task split), and one top
 * admin with every right in every store. stores: null = all stores.
 */
export const TEAM = [
  { username: "quantri", full_name: "Quản trị cao nhất", roles: ["admin"], stores: null, top: true },
  // Member 1: catalogue, home page, AI Stylist UI -> products and web content
  { username: "bichha", full_name: "Lữ Bích Hà", roles: ["content_editor", "ecom_ops"], stores: null },
  // Member 2: prescription form, cart, checkout, admin UI -> online orders, prices, promotions
  { username: "huuthien", full_name: "Trần Hữu Thiện", roles: ["ecom_ops", "crm_staff"], stores: null },
  // Member 3: database, core business rules, administration -> sees and approves everything
  { username: "huynhnhu", full_name: "Huỳnh Thị Huỳnh Như", roles: ["director"], stores: null },
  // Member 4: payments (VNPay), AI integration, deploy -> payments and reconciliation
  { username: "thienan", full_name: "Nguyễn Quỳnh Thiên An", roles: ["accountant", "ecom_ops"], stores: null },
  // Member 5: sample data, documents, QA -> store side end to end, for testing every flow
  { username: "thanhtrinh", full_name: "Phạm Thiện Thiên Thành Trình", roles: ["store_manager", "crm_staff"], stores: null },
];

function args() {
  const out = {};
  const list = process.argv.slice(2);
  for (let i = 0; i < list.length; i++) {
    if (!list[i].startsWith("--")) continue;
    const key = list[i].slice(2);
    out[key] = list[i + 1] && !list[i + 1].startsWith("--") ? list[++i] : true;
  }
  return out;
}

/** Reads one line; on a terminal the typed characters are hidden. */
function ask(question) {
  return new Promise((resolve) => {
    const input = process.stdin;
    process.stdout.write(question);
    if (!input.isTTY) {
      // piped input: read one line at a time (earlier chunks may already hold the next lines)
      const take = () => {
        const at = (ask.buffer ?? "").indexOf("\n");
        if (at < 0) return false;
        const line = ask.buffer.slice(0, at).replace(/\r$/, "");
        ask.buffer = ask.buffer.slice(at + 1);
        process.stdout.write("\n");
        resolve(line);
        return true;
      };
      if (take()) return;
      if (ask.ended) {
        console.error("\nThiếu dữ liệu nhập.");
        process.exit(1);
      }
      const onData = (chunk) => {
        ask.buffer = (ask.buffer ?? "") + chunk;
        if (!take()) return;
        input.off("data", onData);
        input.off("end", onEnd);
        input.pause();
      };
      const onEnd = () => {
        ask.ended = true;
        input.off("data", onData);
        ask.buffer = (ask.buffer ?? "") + "\n";
        if (ask.buffer === "\n") {
          console.error("\nThiếu dữ liệu nhập.");
          process.exit(1);
        }
        take();
      };
      input.setEncoding("utf8");
      input.on("data", onData);
      input.once("end", onEnd);
      input.resume();
      return;
    }
    let value = "";
    input.setRawMode(true);
    input.setEncoding("utf8");
    input.resume();
    const onKey = (key) => {
      for (const ch of key) {
        if (ch === "\r" || ch === "\n") {
          input.off("data", onKey);
          input.setRawMode(false);
          input.pause();
          process.stdout.write("\n");
          return resolve(value);
        }
        if (ch === "\u0003") process.exit(130);
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    };
    input.on("data", onKey);
  });
}

function checkPassword(p) {
  if (p.length < 10) return "Mật khẩu cần ít nhất 10 ký tự.";
  if (!/[a-zA-Z]/.test(p) || !/\d/.test(p)) return "Mật khẩu cần có cả chữ và số.";
  if (p === "Eyeloop@2026") return "Đây là mật khẩu của dữ liệu mẫu, hãy chọn mật khẩu khác.";
  return null;
}

async function askPassword(label) {
  for (;;) {
    const p = await ask(`${label}: `);
    const problem = checkPassword(p);
    if (problem) {
      console.log(problem);
      continue;
    }
    const again = await ask("Nhập lại để xác nhận: ");
    if (again === p) return p;
    console.log("Hai lần nhập không khớp, nhập lại.");
  }
}

async function storeIds(client, codes) {
  if (!codes) return null;
  const { rows } = await client.query(`SELECT id, code FROM locations WHERE code = ANY($1)`, [codes]);
  const missing = codes.filter((c) => !rows.some((r) => r.code === c));
  if (missing.length) throw new Error(`Không có cửa hàng mã: ${missing.join(", ")}`);
  return codes.map((c) => rows.find((r) => r.code === c).id);
}

async function insert(client, a, hash) {
  const ids = await storeIds(client, a.stores);
  const { rowCount } = await client.query(
    `INSERT INTO staff (username, full_name, password_hash, roles, location_ids) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (username) DO NOTHING`,
    [a.username, a.full_name, hash, a.roles, ids],
  );
  return rowCount === 1;
}

async function main() {
  const opt = args();
  if (!process.env.DATABASE_URL) throw new Error("Chưa có DATABASE_URL (điền trong apps/api/.env).");
  const ssl = /neon\.tech|supabase\.co|sslmode=require/.test(process.env.DATABASE_URL) ? { rejectUnauthorized: false } : undefined;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl });
  await client.connect();
  try {
    if (opt.list) {
      const { rows } = await client.query(
        `SELECT s.username, s.full_name, array_to_string(s.roles, ', ') AS roles,
                COALESCE((SELECT string_agg(l.code, ', ') FROM locations l WHERE l.id = ANY(s.location_ids)), 'tất cả') AS stores,
                s.is_active
           FROM staff s ORDER BY s.created_at, s.username`,
      );
      console.table(rows);
      return;
    }
    if (opt["disable-demo"]) {
      const { rowCount } = await client.query(
        `UPDATE staff SET is_active = false WHERE username = ANY($1) AND is_active`,
        [["minh.kt", "lan", "dung", "hoang.khoa", "thu.minh", "quoc.viet", "ha", "thao", "giam.doc"]],
      );
      await client.query(`DELETE FROM admin_sessions WHERE staff_id IN (SELECT id FROM staff WHERE NOT is_active)`);
      console.log(`Đã tắt ${rowCount} tài khoản mẫu.`);
      return;
    }
    if (opt.username) {
      const role = String(opt.role ?? "");
      if (!ROLES.includes(role)) throw new Error(`--role phải là một trong: ${ROLES.join(", ")}`);
      if (!/^[a-z0-9._-]{3,40}$/.test(String(opt.username))) throw new Error("--username chỉ gồm chữ thường không dấu, số, dấu chấm, gạch (3–40 ký tự).");
      const account = { username: String(opt.username), full_name: String(opt.name ?? opt.username), roles: [role], stores: opt.stores ? String(opt.stores).split(",") : null };
      const hash = await bcrypt.hash(await askPassword(`Mật khẩu cho ${account.username}`), 10);
      console.log((await insert(client, account, hash)) ? `Đã tạo ${account.username}.` : `${account.username} đã có, không thay đổi.`);
      return;
    }
    const { rows } = await client.query(`SELECT username FROM staff WHERE username = ANY($1)`, [TEAM.map((a) => a.username)]);
    const todo = TEAM.filter((a) => !rows.some((r) => r.username === a.username));
    if (!todo.length) {
      console.log("Mọi tài khoản trong danh sách đã có. Không thay đổi gì.");
      return;
    }
    const top = todo.find((a) => a.top);
    const topHash = top ? await bcrypt.hash(await askPassword(`Mật khẩu cho tài khoản cao nhất (${top.username})`), 10) : null;
    const rest = todo.filter((a) => !a.top);
    const teamHash = rest.length ? await bcrypt.hash(await askPassword(`Mật khẩu chung cho ${rest.length} tài khoản thành viên (mỗi người tự đổi sau khi đăng nhập)`), 10) : null;
    await client.query("BEGIN");
    for (const a of todo) await insert(client, a, a.top ? topHash : teamHash);
    await client.query("COMMIT");
    console.log(`Đã tạo ${todo.length} tài khoản: ${todo.map((a) => a.username).join(", ")}`);
  } finally {
    await client.end();
  }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
