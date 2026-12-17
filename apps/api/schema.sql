-- =====================================================================
-- EYELOOP - SCHEMA CSDL QUAN HỆ (PostgreSQL)
-- 15 bảng cốt lõi theo bảng phân công Nhóm 9 (đã loại bỏ hoàn toàn ArUrl)
-- =====================================================================

-- 1. Bảng Roles (Phân quyền RBAC: Admin, Customer)
CREATE TABLE IF NOT EXISTS roles (
    id SERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL UNIQUE, -- 'admin', 'customer'
    description VARCHAR(255)
);

-- 2. Bảng Users (Tài khoản người dùng)
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    role_id INT NOT NULL REFERENCES roles(id),
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(150) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    phone VARCHAR(20),
    address TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Bảng Categories (Danh mục: Gọng kính, Tròng kính, Kính mát)
CREATE TABLE IF NOT EXISTS categories (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    slug VARCHAR(120) NOT NULL UNIQUE,
    description TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Bảng Products (Sản phẩm kính mắt)
CREATE TABLE IF NOT EXISTS products (
    id SERIAL PRIMARY KEY,
    category_id INT NOT NULL REFERENCES categories(id),
    name VARCHAR(200) NOT NULL,
    slug VARCHAR(220) NOT NULL UNIQUE,
    description TEXT,
    original_price NUMERIC(12, 2) NOT NULL CHECK (original_price >= 0),
    sale_price NUMERIC(12, 2) CHECK (sale_price IS NULL OR sale_price >= 0),
    -- Thuộc tính lọc ngành kính (không có cột ArUrl)
    frame_shape VARCHAR(50),          -- Browline, Mắt mèo, Oval, Tròn, Vuông
    material VARCHAR(50),             -- Titan, Nhựa Acetate, Thép không gỉ
    nose_pad_type VARCHAR(50),        -- Asian Fit, European Fit
    -- Thông số kỹ thuật gọng (mm)
    lens_width_mm NUMERIC(5, 1),
    bridge_width_mm NUMERIC(5, 1),
    temple_length_mm NUMERIC(5, 1),
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    is_bestseller BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Bảng ProductVariants (Biến thể màu sắc & tồn kho gọng kính)
CREATE TABLE IF NOT EXISTS product_variants (
    id SERIAL PRIMARY KEY,
    product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    sku VARCHAR(80) NOT NULL UNIQUE,
    color_name VARCHAR(60) NOT NULL,
    color_hex VARCHAR(7),
    image_url TEXT,
    stock_quantity INT NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    additional_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 6. Bảng LensOptions (Bảng giá chiết suất tròng kính: 1.56 / 1.61 / 1.67)
CREATE TABLE IF NOT EXISTS lens_options (
    id SERIAL PRIMARY KEY,
    refractive_index VARCHAR(10) NOT NULL UNIQUE, -- '1.56', '1.61', '1.67'
    name VARCHAR(120) NOT NULL,
    description TEXT,
    min_abs_power NUMERIC(4, 2) NOT NULL,         -- Ngưỡng độ quy đổi tối thiểu
    max_abs_power NUMERIC(4, 2) NOT NULL,         -- Ngưỡng độ quy đổi tối đa
    price NUMERIC(12, 2) NOT NULL CHECK (price >= 0),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 7. Bảng Prescriptions (Sổ hồ sơ thị lực của khách hàng)
CREATE TABLE IF NOT EXISTS prescriptions (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    label VARCHAR(100) NOT NULL,                  -- VD: "Độ cận 2026"
    -- Mắt phải (OD)
    od_sph NUMERIC(4, 2) NOT NULL DEFAULT 0.00,
    od_cyl NUMERIC(4, 2) NOT NULL DEFAULT 0.00,
    od_axis INT CHECK (od_axis IS NULL OR (od_axis >= 0 AND od_axis <= 180)),
    -- Mắt trái (OS)
    os_sph NUMERIC(4, 2) NOT NULL DEFAULT 0.00,
    os_cyl NUMERIC(4, 2) NOT NULL DEFAULT 0.00,
    os_axis INT CHECK (os_axis IS NULL OR (os_axis >= 0 AND os_axis <= 180)),
    -- Khoảng cách đồng tử (PD)
    pd NUMERIC(4, 1) CHECK (pd IS NULL OR (pd >= 45 AND pd <= 80)),
    recommended_index VARCHAR(10),                -- 1.56 / 1.61 / 1.67
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Bảng Carts (Giỏ hàng)
CREATE TABLE IF NOT EXISTS carts (
    id SERIAL PRIMARY KEY,
    user_id INT UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    session_token VARCHAR(128) UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Bảng CartItems (Chi tiết giỏ hàng: gọng + cấu hình tròng/độ cận)
CREATE TABLE IF NOT EXISTS cart_items (
    id SERIAL PRIMARY KEY,
    cart_id INT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    variant_id INT NOT NULL REFERENCES product_variants(id),
    lens_option_id INT REFERENCES lens_options(id),
    prescription_id INT REFERENCES prescriptions(id) ON DELETE SET NULL,
    prescription_snapshot JSONB,                  -- Lưu nhanh SPH/CYL/AXIS/PD tại thời điểm thêm
    quantity INT NOT NULL DEFAULT 1 CHECK (quantity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Bảng Vouchers (Mã giảm giá)
CREATE TABLE IF NOT EXISTS vouchers (
    id SERIAL PRIMARY KEY,
    code VARCHAR(50) NOT NULL UNIQUE,
    discount_type VARCHAR(20) NOT NULL CHECK (discount_type IN ('percent', 'fixed')),
    discount_value NUMERIC(12, 2) NOT NULL CHECK (discount_value > 0),
    max_discount_amount NUMERIC(12, 2),           -- Trần giảm cho loại %
    min_order_value NUMERIC(12, 2) NOT NULL DEFAULT 0,
    usage_limit INT,
    used_count INT NOT NULL DEFAULT 0 CHECK (used_count >= 0),
    start_date TIMESTAMPTZ NOT NULL,
    end_date TIMESTAMPTZ NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 11. Bảng ShippingRates (Biểu phí vận chuyển theo khu vực)
CREATE TABLE IF NOT EXISTS shipping_rates (
    id SERIAL PRIMARY KEY,
    region_code VARCHAR(30) NOT NULL UNIQUE,      -- 'hcm_inner', 'hcm_outer', 'other_province'
    region_name VARCHAR(100) NOT NULL,
    fee NUMERIC(12, 2) NOT NULL CHECK (fee >= 0),
    free_shipping_threshold NUMERIC(12, 2),
    is_active BOOLEAN NOT NULL DEFAULT TRUE
);

-- 12. Bảng Orders (Đơn hàng)
CREATE TABLE IF NOT EXISTS orders (
    id SERIAL PRIMARY KEY,
    order_code VARCHAR(40) NOT NULL UNIQUE,
    user_id INT REFERENCES users(id),
    voucher_id INT REFERENCES vouchers(id),
    shipping_rate_id INT REFERENCES shipping_rates(id),
    receiver_name VARCHAR(120) NOT NULL,
    receiver_phone VARCHAR(20) NOT NULL,
    shipping_address TEXT NOT NULL,
    region_code VARCHAR(30) NOT NULL,
    subtotal_amount NUMERIC(12, 2) NOT NULL CHECK (subtotal_amount >= 0),
    discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    shipping_fee NUMERIC(12, 2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12, 2) NOT NULL CHECK (total_amount >= 0),
    payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('COD', 'VNPAY')),
    payment_status VARCHAR(20) NOT NULL DEFAULT 'pending'
        CHECK (payment_status IN ('pending', 'paid', 'failed', 'cancelled')),
    order_status VARCHAR(30) NOT NULL DEFAULT 'new'
        CHECK (order_status IN ('new', 'pending_payment', 'confirmed', 'preparing', 'ready', 'shipping', 'delivered', 'cancelled')),
    vnp_transaction_no VARCHAR(100),
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. Bảng OrderItems (Chi tiết đơn hàng - snapshot giá & tròng)
CREATE TABLE IF NOT EXISTS order_items (
    id SERIAL PRIMARY KEY,
    order_id INT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INT NOT NULL REFERENCES products(id),
    variant_id INT NOT NULL REFERENCES product_variants(id),
    lens_option_id INT REFERENCES lens_options(id),
    product_name_snapshot VARCHAR(200) NOT NULL,
    variant_color_snapshot VARCHAR(60) NOT NULL,
    lens_index_snapshot VARCHAR(10),
    prescription_snapshot JSONB,
    frame_unit_price NUMERIC(12, 2) NOT NULL,
    lens_unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
    quantity INT NOT NULL CHECK (quantity > 0),
    line_total NUMERIC(12, 2) NOT NULL
);

-- 14. Bảng Reviews (Đánh giá & chấm sao)
CREATE TABLE IF NOT EXISTS reviews (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    order_id INT REFERENCES orders(id) ON DELETE SET NULL,
    rating INT NOT NULL CHECK (rating >= 1 AND rating <= 5),
    comment TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. Bảng Wishlists (Danh sách yêu thích)
CREATE TABLE IF NOT EXISTS wishlists (
    id SERIAL PRIMARY KEY,
    user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, product_id)
);

-- Index hỗ trợ tìm kiếm & lọc nhanh
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_filters ON products(frame_shape, material, nose_pad_type);
CREATE INDEX IF NOT EXISTS idx_variants_product ON product_variants(product_id);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(order_status);
