# Hướng dẫn cấu hình truy cập Overleaf bằng Keycloak Role

Tài liệu này mô tả cách dùng **realm role** trong Keycloak để kiểm soát ai được phép đăng nhập Overleaf. Đây là cách được khuyến nghị vì role thường đã có sẵn trong access token mà không cần cấu hình mapper bổ sung như group.

## Tổng quan luồng

1. User đăng nhập qua Keycloak (OIDC).
2. Overleaf nhận access token và đọc claim `realm_access.roles`.
3. Nếu user có role `overleaf_access` → cho phép vào `/project`.
4. Nếu không có role → redirect tới `/account-pending`.

```mermaid
sequenceDiagram
    participant U as User
    participant O as Overleaf
    participant K as Keycloak

    U->>O: GET /auth/keycloak
    O->>K: OIDC authorize
    U->>K: Đăng nhập
    K->>O: callback + authorization code
    O->>K: Đổi code lấy access token
    K-->>O: access_token (có realm_access.roles)
    alt Có role overleaf_access
        O->>U: Redirect /project
    else Không có role
        O->>U: Redirect /account-pending
    end
```

---

## Yêu cầu trước khi bắt đầu

| Thành phần | Giá trị mẫu (production) |
|------------|--------------------------|
| Keycloak URL | `https://keycloak.iaihub.uet.edu.vn` |
| Realm | `overleaf` |
| Client ID | `overleaf` |
| Client Secret | Lấy từ Keycloak → Clients → overleaf → **Credentials** |
| Overleaf URL | `https://overleaf.iaihub.uet.edu.vn` |
| Callback URL | `https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback` |

> **Lưu ý:** `Client ID` là `overleaf`, **không phải** chuỗi secret. Secret chỉ dùng cho biến `OVERLEAF_KEYCLOAK_CLIENT_SECRET`.

---

## Phần 1 — Cấu hình Keycloak Client `overleaf`

### 1.1. Mở client

1. Đăng nhập **Keycloak Admin Console**.
2. Chọn realm **`overleaf`**.
3. Vào **Clients** → chọn client **`overleaf`**.

### 1.2. Tab Settings (General)

| Cài đặt | Giá trị |
|---------|---------|
| **Client authentication** | **ON** (confidential client) |
| **Standard flow** | **ON** |
| **Direct access grants** | OFF (khuyến nghị) |
| **Root URL** | `https://overleaf.iaihub.uet.edu.vn` |
| **Valid redirect URIs** | `https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback` |
| **Valid post logout redirect URIs** | `https://overleaf.iaihub.uet.edu.vn/auth/keycloak/logged-out` |
| **Web origins** | `https://overleaf.iaihub.uet.edu.vn` |

Nhấn **Save**.

### 1.3. Tab Credentials

1. Copy **Client secret**.
2. Dán vào biến môi trường `OVERLEAF_KEYCLOAK_CLIENT_SECRET` trên server/pod Overleaf.
3. Nếu secret bị regenerate, phải cập nhật lại trên Overleaf và restart pod.

### 1.4. Tab Client scopes — đảm bảo role có trong token

Realm role mặc định được đưa vào access token qua client scope **`roles`** (assigned default).

Kiểm tra:

1. **Clients** → **overleaf** → tab **Client scopes**.
2. Trong **Assigned default client scopes**, phải có scope tên **`roles`**.
3. Vào **Client scopes** (menu trái) → **roles** → tab **Mappers**.
4. Phải có mapper **realm roles** (hoặc tương đương) với:
   - **Add to access token**: ON
   - **Add to userinfo** (tùy chọn): ON

Nếu thiếu scope `roles`, realm role sẽ **không** xuất hiện trong token và Overleaf sẽ luôn chặn user.

---

## Phần 2 — Tạo realm role `overleaf_access`

### 2.1. Tạo role

1. Keycloak Admin → realm **overleaf**.
2. **Realm roles** → **Create role**.
3. Điền:
   - **Role name**: `overleaf_access` (phải khớp chính xác với env Overleaf)
   - **Description** (tùy chọn): `Users allowed to access Overleaf`
4. Nhấn **Save**.

### 2.2. (Tùy chọn) Gán role mặc định cho user mới

Nếu muốn mọi user mới đăng ký qua Keycloak đều có quyền:

1. **Realm roles** → **default-roles-overleaf** (hoặc default roles của realm).
2. Tab **Action** → **Add associated roles**.
3. Chọn **`overleaf_access`** → **Assign**.

> Khuyến nghị production: **không** gán mặc định; admin gán thủ công từng user.

---

## Phần 3 — Gán role cho user

### 3.1. Gán cho một user

1. **Users** → tìm user (ví dụ `daovietanh99`).
2. Tab **Role mapping**.
3. Nhấn **Assign role**.
4. Lọc **Filter by realm roles**.
5. Chọn **`overleaf_access`** → **Assign**.

### 3.2. Gán hàng loạt (nhiều user)

1. **Groups** (nếu dùng group nội bộ Keycloak để quản lý) → tạo group admin.
2. Hoặc dùng **Realm roles** → **overleaf_access** → tab **Users in role** → **Assign**.

### 3.3. Buộc user nhận role mới

Sau khi gán role, user **phải đăng xuất hết session Keycloak** rồi login lại:

1. **Users** → chọn user → tab **Sessions**.
2. Nhấn **Sign out all sessions**.
3. User login lại Overleaf.

Token cũ không có role mới; chỉ token sau khi login lại mới có `overleaf_access`.

---

## Phần 4 — Cấu hình Overleaf

### 4.1. Biến môi trường bắt buộc

```yaml
OVERLEAF_KEYCLOAK_ENABLED: 'true'
OVERLEAF_KEYCLOAK_ONLY: 'true'
OVERLEAF_KEYCLOAK_ISSUER: 'https://keycloak.iaihub.uet.edu.vn/realms/overleaf'
OVERLEAF_KEYCLOAK_CLIENT_ID: 'overleaf'
OVERLEAF_KEYCLOAK_CLIENT_SECRET: '<client-secret-từ-keycloak>'
OVERLEAF_SITE_URL: 'https://overleaf.iaihub.uet.edu.vn'
OVERLEAF_KEYCLOAK_CALLBACK_URL: 'https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback'

# Bật kiểm tra quyền truy cập
OVERLEAF_KEYCLOAK_REQUIRE_ACCESS_ENABLED: 'true'

# Dùng ROLE (không dùng group)
OVERLEAF_KEYCLOAK_REQUIRED_ROLE: 'overleaf_access'
OVERLEAF_KEYCLOAK_REQUIRED_GROUP: ''
```

### 4.2. Kubernetes — ví dụ cập nhật deployment

```bash
kubectl set env deployment/<tên-deployment-overleaf> -n dohub \
  OVERLEAF_KEYCLOAK_CLIENT_ID='overleaf' \
  OVERLEAF_KEYCLOAK_CLIENT_SECRET='<secret-thật>' \
  OVERLEAF_KEYCLOAK_REQUIRED_ROLE='overleaf_access' \
  OVERLEAF_KEYCLOAK_REQUIRED_GROUP=''

kubectl rollout restart deployment/<tên-deployment-overleaf> -n dohub
```

### 4.3. Kiểm tra env trên pod

```bash
kubectl exec -n dohub <pod-overleaf> -- printenv | grep OVERLEAF_KEYCLOAK
```

Kết quả mong đợi:

- `OVERLEAF_KEYCLOAK_CLIENT_ID=overleaf`
- `OVERLEAF_KEYCLOAK_CLIENT_SECRET` = secret thật (không phải `your-client-secret`)
- `OVERLEAF_KEYCLOAK_REQUIRED_ROLE=overleaf_access`
- `OVERLEAF_KEYCLOAK_REQUIRED_GROUP` rỗng hoặc không set

### 4.4. Build và deploy image

Sau khi sửa code module `keycloak-auth`:

```bash
cd server-ce
make build-community
# deploy image mới lên K8s / docker compose
```

---

## Phần 5 — Kiểm tra sau cấu hình

### 5.1. Kiểm tra token (khuyến nghị)

Dùng script hoặc [jwt.io](https://jwt.io) decode **access token** sau khi login. Trong payload phải có:

```json
{
  "realm_access": {
    "roles": [
      "offline_access",
      "default-roles-overleaf",
      "uma_authorization",
      "overleaf_access"
    ]
  }
}
```

Nếu **không** thấy `overleaf_access` trong `realm_access.roles`:

- User chưa được gán role, hoặc
- Chưa logout/login lại, hoặc
- Client scope `roles` chưa bật mapper access token.

### 5.2. Kiểm tra bằng curl (đổi code lấy token)

Sau khi lấy `code` từ browser (URL callback), chạy:

```bash
curl -s -X POST "https://keycloak.iaihub.uet.edu.vn/realms/overleaf/protocol/openid-connect/token" \
  -H "Content-Type: application/x-www-form-urlencoded" \
  -d "grant_type=authorization_code" \
  -d "client_id=overleaf" \
  -d "client_secret=<SECRET>" \
  -d "redirect_uri=https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback" \
  -d "code=<CODE>" | jq .
```

Response phải có `access_token`. Decode token và kiểm tra `realm_access.roles`.

### 5.3. Kiểm tra trên Overleaf

| Hành vi | Kết quả mong đợi |
|---------|------------------|
| User **có** role `overleaf_access` | Redirect tới `/project` |
| User **không có** role | Redirect tới `/account-pending` |
| Sai client secret | `/login?auth_error=callback`, lỗi `unauthorized_client` |
| Hủy login tại Keycloak | `/login?auth_error=denied` |

---

## Phần 6 — Role vs Group (tránh nhầm lẫn)

| | **Role** (hướng dẫn này) | **Group** |
|---|--------------------------|-----------|
| Gán ở Keycloak | Users → Role mapping | Users → Groups |
| Claim trong token | `realm_access.roles` | `groups` (cần mapper) |
| Env Overleaf | `OVERLEAF_KEYCLOAK_REQUIRED_ROLE=overleaf_access` | `OVERLEAF_KEYCLOAK_REQUIRED_GROUP=/ten-group` |
| Cấu hình thêm | Thường không cần | Cần Group Membership mapper |

Nếu bạn add user vào **group** `overleaf_access` nhưng Overleaf cấu hình `REQUIRED_ROLE`, hệ thống **sẽ không** công nhận. Phải gán **realm role** cùng tên hoặc đổi sang cấu hình group.

---

## Phần 7 — Xử lý sự cố

### `unauthorized_client`

**Nguyên nhân:** Client secret sai hoặc client chưa bật Client authentication.

**Cách sửa:**

1. Keycloak → Clients → overleaf → **Client authentication: ON**.
2. Copy secret từ tab **Credentials**.
3. Cập nhật `OVERLEAF_KEYCLOAK_CLIENT_SECRET` trên pod.
4. Restart pod.

### Login OK nhưng vào `/account-pending`

**Nguyên nhân:** User không có role `overleaf_access` trong access token.

**Cách sửa:**

1. Gán realm role `overleaf_access` cho user (không chỉ group).
2. **Sign out all sessions** trong Keycloak.
3. Login lại và decode token kiểm tra `realm_access.roles`.

### `invalid_grant` / redirect URI

**Nguyên nhân:** Redirect URI không khớp.

**Cách sửa:** Keycloak client phải có chính xác:

```
https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback
```

Và env Overleaf:

```
OVERLEAF_KEYCLOAK_CALLBACK_URL=https://overleaf.iaihub.uet.edu.vn/auth/keycloak/callback
```

### Admin Overleaf (`isAdmin`)

User có `isAdmin: true` trong MongoDB Overleaf **luôn** được phép truy cập, bất kể role Keycloak.

---

## Phần 8 — Checklist triển khai

- [ ] Client `overleaf`: Client authentication ON, Standard flow ON
- [ ] Valid redirect URIs và post logout redirect URIs đúng
- [ ] Client secret đã copy vào `OVERLEAF_KEYCLOAK_CLIENT_SECRET`
- [ ] Client scope `roles` có mapper đưa realm roles vào access token
- [ ] Realm role `overleaf_access` đã tạo
- [ ] User được gán role qua **Role mapping** (không chỉ group)
- [ ] User đã sign out all sessions và login lại
- [ ] Overleaf env: `REQUIRED_ROLE=overleaf_access`, `REQUIRED_GROUP` rỗng
- [ ] Decode access token thấy `overleaf_access` trong `realm_access.roles`
- [ ] Login thành công → `/project`

---

## Tham chiếu code Overleaf

Logic kiểm tra role nằm trong module `keycloak-auth`:

- `services/web/modules/keycloak-auth/app/src/KeycloakConfig.mjs` — `hasRole()`, `resolveOverleafAccessEnabled()`
- `services/web/modules/keycloak-auth/app/src/KeycloakStrategy.mjs` — đọc access token khi login
- `services/web/modules/keycloak-auth/app/src/KeycloakAuthController.mjs` — redirect `/account-pending` nếu không đủ quyền

Tài liệu Keycloak OIDC: [https://www.keycloak.org/docs/latest/securing_apps/](https://www.keycloak.org/docs/latest/securing_apps/)
