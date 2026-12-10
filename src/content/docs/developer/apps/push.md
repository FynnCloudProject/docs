---
title: Zero-Knowledge Push (HPKE)
description: Register mobile push devices via /api/push/devices and decrypt post-quantum X-Wing (ML-KEM-768 + X25519) HPKE push payloads on iOS, macOS, and Android.
---

FynnCloud includes a built-in **Zero-Knowledge Post-Quantum HPKE Push broker** (`/api/push/devices`) so third-party apps never handle raw Apple APNs `.p8` keys or Firebase credentials, and external push relays never see plaintext notification titles, bodies, or keys.

## 1. Declare Push Permissions in `manifest.json`

```json
{
  "permissions": ["notifications:send", "rtc:rooms"],
  "native": {
    "oauth": {
      "redirect_uris": ["fynncloud-talk://auth"]
    },
    "push": {
      "gateways": ["https://push.fynncloud.ch/v1/push"]
    }
  }
}
```

- **`permissions: ["notifications:send"]`** is all that is required for standard push alerts — if you **omit `native.push`**, FynnCloud automatically defaults to the host's configured core push gateway (`https://push.fynncloud.ch/v1/push` or `PUSH_CORE_GATEWAYS`).
- **`native.push.gateways`** *(optional, 1–5 public `https://` URLs)*: Only needed when your companion app runs its own PushRelay server. Administrators can override per app with `PUSH_GATEWAY_OVERRIDES`.
- **iOS PushKit VoIP (`apns-voip`):** Automatically unlocked when `permissions` includes both **`notifications:send`** and **`rtc:rooms`** (no separate `push.voip` flag or scope).

---

## 2. Generate Device X-Wing Keypair & Register (`/api/push/devices`)

On first launch (and whenever the OS rotates the push token), the native companion client generates an **X-Wing (`ML-KEM-768 + X25519`)** keypair (`XWingMLKEM768X25519.PrivateKey`), stores the private key in the device Keychain / App Group Keychain (shared with your iOS `UNNotificationServiceExtension`), and registers the raw **1,216-byte** base64 public key:

```http
PUT /api/push/devices
Authorization: Bearer <AppAccessToken with notifications:send>
Content-Type: application/json

{
  "installationId": "iphone-16-pro-abc123",
  "platform": "ios",
  "transport": "apns",
  "environment": "production",
  "target": "ch.fynncloud.talk",
  "token": "<64-256 lowercase hex APNs token>",
  "keyId": "k1-2026",
  "publicKey": "<base64 of 1,216-byte X-Wing (ML-KEM-768 + X25519) public key>",
  "gatewayUrl": "https://push.fynncloud.ch/v1/push"
}
```

### Transport & Validation Rules

| Transport | Platforms | `target` Format | Token Format | Keypair Required? | Notes |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `apns` | `ios`, `macos` | Bundle ID (must **not** end in `.voip` or `.pushkit.fileprovider`) | 64–256 even hex chars | **Yes** | Standard alert & silent background dismiss |
| `apns-voip` | **`ios` only** | Must end with `.voip` | 64–256 even hex chars | **Yes** | Requires `notifications:send` + `rtc:rooms` |
| `apns-fileprovider` | `ios`, `macos` | Must end with `.pushkit.fileprovider` | 64–256 even hex chars | Optional | Official core client only; optional `domain` (1–256 chars) |
| `fcm` | `android` | Android package ID | 16–512 non-whitespace chars | **Yes** | Data-only HPKE encrypted push |
| `unifiedpush` | `android` *(etc.)* | App target string | 1–512 non-whitespace chars | **Yes** | Requires server `PUSH_ALLOW_UNIFIEDPUSH=true` & public `https://` `gatewayUrl` |

- **Account-switch safety:** Re-registering an existing `(transport, target, token)` row reassigns ownership to the current user/app so notifications never leak across accounts on a shared device.
- **Listing & Cleanup:**
  - `GET /api/push/devices` — List registrations for the current `(user, appId)`.
  - `DELETE /api/push/devices/:deviceID` — Delete one registration.
  - `DELETE /api/push/devices/installation/:installationID` — Delete all transports (e.g. both `apns` and `apns-voip`) for an installation on sign-out.

---

## 3. Hybrid Post-Quantum HPKE Wire Format (`PushCrypto`)

Whenever your backend sends or dismisses a notification via [`POST /api/apps/notifications`](/developer/apps/notifications-and-presence/), `PushDispatchService` seals an `EncryptedPushPayload` (`v: 1`) individually for every registered device of each recipient:

- **Algorithm (`xwing-mlkem768-x25519`):**
  - Ciphersuite: `XWingMLKEM768X25519_SHA256_AES_GCM_256` (hybrid `ML-KEM-768 + X25519` KEM, `HKDF-SHA256`, `AES-256-GCM`)
  - Public key size: **1,216 bytes** (`1,184 B` ML-KEM-768 encapsulation key || `32 B` X25519 public key)
  - Encapsulated key size: **1,120 bytes** (`1,088 B` ML-KEM-768 ciphertext || `32 B` ephemeral X25519 public key)
  - Domain info string: **`"fynncloud-push-v1"`** (UTF-8 bytes)
- **Wire encoding (`ciphertext`):** `base64(encapsulatedKey[1,120 bytes] || aeadCiphertextAndTag)`
- **Collapse ID:** `hex(SHA256("<appId>:<key>")[0..<16])` (32 lowercase hex chars — never exposes plaintext `key` to relays)
- **Plaintext JSON (`EncryptedPushPayload` v1):**

```json
{
  "v": 1,
  "event": "upsert",
  "appId": "talk",
  "key": "msg:room-42",
  "kind": "message",
  "title": "Alice",
  "body": "See you in 5 minutes!",
  "route": "/rooms/room-42",
  "sound": "chime",
  "priority": "normal",
  "metadata": { "roomId": "room-42" },
  "expiresAt": 1796225000
}
```

For dismiss events (`POST /api/apps/notifications/dismiss`), `event` is `"dismiss"` with `{ "v": 1, "event": "dismiss", "appId": "...", "key": "..." }`, sent as `kind: "background"` with `ttlSeconds: 30`.

---

## 4. On-Device Decryption (Swift `CryptoKit`)

```swift
import CryptoKit
import Foundation

@available(iOS 26.0, macOS 26.0, *)
func decryptFynnCloudPush(
    ciphertextBase64: String,
    privateKey: XWingMLKEM768X25519.PrivateKey
) throws -> Data {
    let encapsulatedKeySize = 1120
    let aeadTagSize = 16
    guard let wire = Data(base64Encoded: ciphertextBase64),
          wire.count > encapsulatedKeySize + aeadTagSize
    else {
        throw NSError(domain: "PushCrypto", code: 1)
    }
    let encapsulatedKey = wire.prefix(encapsulatedKeySize)
    let ciphertext = wire.dropFirst(encapsulatedKeySize)
    var recipient = try HPKE.Recipient(
        privateKey: privateKey,
        ciphersuite: .XWingMLKEM768X25519_SHA256_AES_GCM_256,
        info: Data("fynncloud-push-v1".utf8),
        encapsulatedKey: encapsulatedKey
    )
    return try recipient.open(ciphertext)
}
```

---

## 5. Routing Behavior for Ringing Calls vs Alerts

- When `descriptor.kind == "call"` and `effectiveSound != "none"` (not muted by DND):
  - On **iOS**, dispatch targets **`apns-voip` exclusively** (`kind: "voip"`, `urgency: "call"`, `ttlSeconds: min(remaining ?? 45, 60)`, `collapseId: nil`) so CallKit rings immediately.
  - Non-call pushes **never** use `apns-voip`.
  - Call pushes do **not** fall back to `core` app devices — only the calling app's native companion devices receive them.
- Non-call alerts target the app's registered companion devices if the user has any, otherwise falling back to `core` (`FynnCloud-Apple`) devices.
- PushRelay returns HTTP `410` (`unregistered: true`) on dead APNs/FCM tokens, and FynnCloud automatically prunes them from `push_devices`.
