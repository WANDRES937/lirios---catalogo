# Security Specification & Payload-First TDD

## 1. Data Invariants
1. **Catalog Isolation**: Only active products (`active == true`) are readable by public storefront visitors; paused products, costs, orders, expenses, and Workspace configuration are restricted to verified admins (`isAdmin()`).
2. **PII Protection on Orders**: Customer phone numbers, emails, and addresses live exclusively in `/orders/{orderId}`. Public visitors may `create` a new pending order from the storefront (`status == 'pending'`, `channel == 'catalogo'`, `paymentMethod == 'Pendiente'`, `sheetsSynced == false`), but `get`, `list`, `update`, and `delete` on `/orders` are strictly restricted to `isAdmin()`.
3. **Immutable Order Identity & Temporal Integrity**: `createdAt` must equal `request.time` on creation and never change on update. `updatedAt` must equal `request.time` on every write. `orderCode` is immutable after creation.
4. **Strict Schema Enforcement & ID Hardening**: Every single-document operation validates `isValidId()` (`^[a-zA-Z0-9_\-]+$`, max 128 chars) and calls its dedicated `isValid[Entity]()` helper enforcing `keys().hasAll(...)` and `keys().hasOnly(...)` with strict string `.size()` limits and bounded arrays (`items.size() >= 1 && items.size() <= 20`).
5. **Verified Email Admin Gate**: `isAdmin()` mandates `request.auth != null && request.auth.token.email_verified == true` alongside either the bootstrapped owner email or an existing `/admins/{uid}` document.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Product Mutation**: `POST /products/prod-1` with `{ name: "Hack", price: 1 }` -> Denied (`!isAdmin()`).
2. **Shadow Field Injection on Order Create**: `POST /orders/ord-1` with valid fields + `ghostAdmin: true` -> Denied (`hasOnly()` check in `isValidOrder`).
3. **Closed Order Forgery by Customer**: `POST /orders/ord-2` unauthenticated with `status: "closed"` -> Denied (`incoming().status == 'pending'` required for public create).
4. **Customer PII Enumeration**: `LIST /orders` unauthenticated or signed in as non-admin -> Denied (`allow list: if isAdmin()`).
5. **Email Spoofing Without Verification**: `GET /orders/ord-1` with `email: "andreschocue99@gmail.com"`, `email_verified: false` -> Denied (`email_verified == true` required).
6. **ID Poisoning**: `POST /orders/bad$id..1500chars` -> Denied (`isValidId()` regex & length check).
7. **Timestamp Forgery**: `POST /orders/ord-3` with backdated `createdAt` (`!= request.time`) -> Denied (`incoming().createdAt == request.time`).
8. **Unbounded Array Exhaustion**: `POST /orders/ord-4` with 25 items in `items` -> Denied (`items.size() <= 20`).
9. **Type Poisoning on Stock Update**: `PATCH /products/prod-1` with `stock: "ten"` -> Denied (`isValidProduct` enforces `int`).
10. **Expense Injection by Non-Admin**: `POST /expenses/exp-1` by non-admin user -> Denied (`isAdmin()`).
11. **Private Workspace Config Read by Public**: `GET /ownerConfig/workspace` unauthenticated -> Denied (`isAdmin()`).
12. **Self-Assigned Admin Escalation**: `PUT /admins/attackerUid` with `{ role: "owner" }` -> Denied (`allow create, update, delete: if false`).
