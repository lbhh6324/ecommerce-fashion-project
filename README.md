# EYELOOP

Website thương mại điện tử kính mắt EYELOOP: bán gọng, tròng, kính mát; tích hợp **AI Stylist** (Gemini) gợi ý gọng và **trình cấu hình đơn thị lực** tư vấn chiết suất tròng (1.56 / 1.61 / 1.67). Đồ án nhóm 9, học phần Phát triển ứng dụng TMĐT.

Hệ thống gồm ba ứng dụng trong một kho mã (npm workspaces):

| Thư mục | Gói | Vai trò | Cổng dev |
|---|---|---|---|
| `apps/web` | `@eyeloop/web` | Website khách hàng (Next.js 15, React 19, TypeScript, SCSS Modules) | 3000 |
| `apps/admin` | `@eyeloop/admin` | Trang quản trị cho nhân viên (Next.js 15) | 3001 |
| `apps/api` | `@eyeloop/api` | Máy chủ API (Node.js 22, Express 5, PostgreSQL, `pg`, `bcryptjs`) | 4000 |
| `packages/ui-tokens` | `@eyeloop/ui-tokens` | Màu, font, khoảng cách dùng chung | — |

## Tính năng chính (đối chiếu đề tài)

| Mục đề tài | Tính năng | Vị trí chính |
|---|---|---|
| 2.1 Trang chủ | Banner/slider, sản phẩm nổi bật, giá gốc, giá khuyến mãi, % giảm | `apps/web/src/app/(shop)/page.tsx`, `components/ProductCard.tsx` |
| 2.1 Danh mục & tìm kiếm | Từ khóa, loại, sắp xếp (phổ biến/mới/giá/bán chạy), phân trang, 5 bộ lọc: kiểu dáng, chất liệu, màu, khoảng giá, đệm mũi | `GET /shop/products`, `app/(shop)/san-pham/ProductBrowser.tsx` |
| 2.1 Chi tiết sản phẩm | Thông số gọng (mắt, cầu, càng), chọn màu, ảnh phóng to, đánh giá, sản phẩm liên quan, vừa xem | `app/(shop)/san-pham/[slug]`, `GET /shop/products/:slug(/reviews)` |
| 2.1 Giỏ hàng & tài khoản | Giỏ kèm thông số độ và chiết suất, mã giảm giá; hồ sơ, sổ đơn kính, yêu thích, vừa xem, lịch sử đơn, đánh giá sau mua | `app/(shop)/gio-hang`, `app/(shop)/tai-khoan`, `/shop/account/*` |
| 2.1 UI/UX | Màu thương hiệu #1D1D1F/#B8AFA6/#A39382/#CACACA, responsive, thanh tiến độ freeship, phóng to ảnh, Quick View | `packages/ui-tokens`, `components/QuickView.tsx` |
| 2.2 Thanh toán | VNPay Sandbox: tạo URL, kiểm `vnp_SecureHash`, IPN + Return, 3 trạng thái; COD; chuyển khoản (SePay) | `/shop/payments/vnpay/*`, `src/services/vnpay.js` |
| 2.2 Vận chuyển | Phí theo khu vực (nội thành / ngoại thành TP.HCM / tỉnh khác), miễn phí theo ngưỡng; trang chính sách giao hàng theo khu vực | `shipping_rates`, `src/services/shipping.js` |
| 2.2 Voucher | Thời hạn, đơn tối thiểu, % (có trần) hoặc số tiền, giới hạn lượt, giới hạn mỗi khách; đơn web bị hủy thì trả lại lượt dùng | `promotions`, `src/services/pricing.js` |
| 2.2 Quản trị | CRUD sản phẩm (thêm, sửa, màu, danh mục, ngừng bán/xóa), danh mục, bảng giá tròng, phí vận chuyển, voucher (giới hạn lượt, trần giảm), đơn hàng (hủy thay cho xóa, giữ nhật ký), nhân viên, tài khoản web của khách; dashboard KPI (doanh thu, số đơn, bán chạy, đơn chờ giao, khách) có biểu đồ và xuất CSV | `apps/admin/src/app/(admin)/(b)/tmdt/*`, `/admin/*`, `src/routes/admin-manage.js` |
| 2.2 Bảo mật | RBAC tách khách/nhân viên, CSRF, cookie HttpOnly, SQL tham số hóa, chống IDOR, khóa tài khoản, giới hạn tần suất | `src/lib/auth.js`, `src/lib/customerAuth.js` |
| 2.3 AI Stylist | Mô tả hoặc ảnh chân dung → Gemini chọn 2–3 gọng có thật trong CSDL; lỗi/hết giờ/không có khóa → gợi ý dự phòng | `POST /shop/stylist`, `app/(shop)/ai-stylist` |
| 2.3 Đơn thị lực | Nhập SPH/CYL/AXIS/PD hai mắt, 3 nút mẫu (-1.50/-3.25/-6.50), tư vấn chiết suất, cộng giá gọng + tròng, lưu sổ đơn kính, đọc ảnh đơn kính (OCR) | `POST /shop/lens-quote`, `src/services/lens.js`, `san-pham/[slug]/PrescriptionDialog.tsx` |

## Cài đặt nhanh

Yêu cầu: Node.js ≥ 22, PostgreSQL ≥ 14.

```powershell
npm install
copy apps\api\.env.example apps\api\.env     # rồi điền DATABASE_URL, SESSION_SECRET...
npm run db:setup -w @eyeloop/api             # tạo CSDL, nạp schema.sql + seed_data.sql (thêm -- --reset để nạp lại từ đầu)
npm run dev -w @eyeloop/api                  # API: http://localhost:4000
```

Chạy web và admin nối vào API:

```powershell
$env:NEXT_PUBLIC_SHOP_API_URL="http://localhost:4000"; npm run dev:web     # http://localhost:3000
$env:NEXT_PUBLIC_API_BASE_URL="http://localhost:4000"; npm run dev:admin   # http://localhost:3001
```

Bỏ trống hai biến trên thì web và admin chạy bằng dữ liệu mẫu (không cần API). Địa chỉ của web/admin phải có trong `CORS_ORIGINS` của API.

Build production: `npm run build:web`, `npm run build:admin` (build lần lượt, tắt server dev trước).

## Kiểm thử

| Bộ test | Lệnh | Số test |
|---|---|---|
| API (node:test, PostgreSQL thật, CSDL thử riêng đã nạp seed) | `$env:DATABASE_URL="postgres://postgres:MAT_KHAU@localhost:5432/eyeloop_test"; npm test -w @eyeloop/api` | 82 (account 19, admin-manage 8, api 29, payments 9, pricing 7, stylist 10) |
| Admin — unit | `npm run test:admin` | 100 |
| Admin — e2e giao diện (Playwright) | `npm run test:admin:e2e` | |
| Admin — với API thật (cần `EYELOOP_SEED_PASSWORD`) | `npm run test:live -w @eyeloop/admin` | 39 |
| Web — luật tròng (unit) | `node --test --experimental-strip-types apps/web/tests/lens.test.ts` | 8 |
| Kiểm tra kiểu web / admin | `npx tsc --noEmit -p apps/web`, `npx tsc --noEmit -p apps/admin` | |

Kịch bản kiểm thử: `docs/TestCases.xlsx`, kế hoạch: `docs/TEST_PLAN.md`.

## Tài khoản

- **Khách hàng mẫu** (chỉ để thử): `khach.demo@eyeloop.vn`, `bao.chau@eyeloop.vn`.
- **Nhân viên mẫu**: `minh.kt` (quản trị), `lan`, `dung` (thu ngân), `hoang.khoa`, `thu.minh`, `quoc.viet`, `ha` (vận hành online), `thao`, `giam.doc`.
- Mật khẩu chung của mọi tài khoản mẫu là `Eyeloop@2026` — **chỉ dùng để thử**, không dùng khi chạy thật.
- **Tài khoản nhóm**: `npm run staff:create -w @eyeloop/api` tạo tài khoản cho 5 thành viên và một tài khoản quản trị; mật khẩu được gõ trong terminal (không hiện, không lưu file). Sau đó `npm run staff:create -w @eyeloop/api -- --disable-demo` để tắt tài khoản mẫu. Thêm từng người: `npm run staff:add -w @eyeloop/api -- --username ten --name "Họ tên" --role cashier`, hoặc trên admin tại `TMĐT › Cấu hình › Nhân viên` (chỉ quản trị).
- **Voucher thử**: `GIAM10` (10%, tối đa 300.000₫, đơn từ 1.000.000₫, 1 lần/khách), `EYELOOP10`, `GIAM15`, `HETHAN`, `HETLUOT`.

## Biến môi trường (`apps/api/.env`)

| Biến | Ý nghĩa |
|---|---|
| `DATABASE_URL`, `SESSION_SECRET`, `PORT`, `CORS_ORIGINS`, `COOKIE_SECURE`, `COOKIE_PATH_PREFIX`, `DB_POOL_MAX` | Kết nối CSDL, khóa băm phiên, cổng, nguồn được gọi API, cookie |
| `VNPAY_TMN_CODE`, `VNPAY_HASH_SECRET` | Mã website và khóa bí mật VNPay Sandbox. Bỏ trống → nút VNPay trả 503 "chưa được cấu hình" |
| `VNPAY_URL`, `VNPAY_RETURN_URL`, `VNPAY_WEB_RESULT_URL`, `PUBLIC_API_URL` | Trang thanh toán, trang kết quả trên web, địa chỉ công khai của API để đăng ký IPN |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT_MS` | AI Stylist và đọc ảnh đơn kính. Bỏ trống khóa → AI Stylist dùng gợi ý dự phòng, OCR báo "nhập tay" |
| `SEPAY_API_KEY` | Xác thực webhook chuyển khoản SePay (`POST /webhooks/sepay`) |
| `SHOP_BANK_NAME`, `SHOP_BANK_ACCOUNT`, `SHOP_BANK_HOLDER` | Tài khoản nhận chuyển khoản hiển thị cho khách |

Web: `NEXT_PUBLIC_SHOP_API_URL`, `NEXT_PUBLIC_WEB_URL`. Admin: `NEXT_PUBLIC_API_BASE_URL`, `NEXT_PUBLIC_WEB_URL`. Không đưa file `.env` lên git.

## Tài liệu

| File | Nội dung |
|---|---|
| `docs/REQUIREMENTS.md` | Yêu cầu chức năng / phi chức năng, vai trò |
| `docs/ARCHITECTURE.md` | Kiến trúc, luồng xử lý, bảo mật, triển khai |
| `docs/DATABASE_DESIGN.md` | ERD và mô tả bảng |
| `docs/business-workflow.md` | Quy trình đặt hàng và xử lý đơn |
| `docs/PROJECT_PLAN.md` | Phân công, mốc, tiến độ, rủi ro |
| `docs/TEST_PLAN.md`, `docs/TestCases.xlsx` | Kế hoạch và kịch bản kiểm thử |
| `docs/AI_LOG.md` | Nhật ký sử dụng AI |
| `docs/CHANGELOG.md` | Lịch sử thay đổi |
| `docs/BAO-CAO-KY-THUAT-TRIEN-KHAI.md` | Báo cáo kỹ thuật và triển khai chi tiết |
