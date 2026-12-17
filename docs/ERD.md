# Sơ đồ ERD — Hệ thống TMĐT kính mắt Eyeloop

Sơ đồ thực thể - quan hệ (ERD) cho **15 bảng cốt lõi** trong `Apps/Api/schema.sql` (PostgreSQL, đã loại bỏ hoàn toàn cột `ArUrl`).

```mermaid
erDiagram
    ROLES ||--o{ USERS : has
    USERS ||--o{ PRESCRIPTIONS : saves
    USERS ||--o{ WISHLISTS : likes
    USERS ||--o{ REVIEWS : writes
    USERS ||--o| CARTS : owns
    USERS ||--o{ ORDERS : places

    CATEGORIES ||--o{ PRODUCTS : contains
    PRODUCTS ||--o{ PRODUCT_VARIANTS : has
    PRODUCTS ||--o{ REVIEWS : receives
    PRODUCTS ||--o{ WISHLISTS : in

    CARTS ||--o{ CART_ITEMS : contains
    PRODUCT_VARIANTS ||--o{ CART_ITEMS : selected_in
    LENS_OPTIONS ||--o{ CART_ITEMS : applied_to
    PRESCRIPTIONS ||--o{ CART_ITEMS : linked_to

    VOUCHERS ||--o{ ORDERS : discounts
    SHIPPING_RATES ||--o{ ORDERS : calculates
    ORDERS ||--o{ ORDER_ITEMS : contains
    PRODUCT_VARIANTS ||--o{ ORDER_ITEMS : ordered_in
    LENS_OPTIONS ||--o{ ORDER_ITEMS : ordered_with
