---
title: Zero-Knowledge Push (HPKE)
description: Register mobile push devices via /api/push/devices and decrypt RFC 9180 HPKE (X25519 / AES-256-GCM) push payloads on iOS, macOS, and Android.
---

FynnCloud includes a built-in **Zero-Knowledge HPKE Push broker** (`/api/push/devices`) so third-party apps never handle raw Apple APNs `.p8` keys or Firebase credentials, and external push relays never see plaintext notification titles, bodies, or keys.

## 1. Declare Push Support in `manifest.json`

```json
{
  "permissions": ["notifications:send", "rtc:rooms"],
  "push": {
    "gateways": ["https://push.fynncloud.ch/v1/push"],
    "voip": true
  }
}
```

- `push.gateways`: 1–5 public `https://` PushRelay URLs allowed for your companion clients. (Administrators can override per app with `PUSH_GATEWAY_OVERRIDES`.)
- `push.voip`: Required alongside `notifications:send` + `rtc:rooms` to permit `apns-voip` registrations on iOS.

---

## 2. Generate Device X25519 Keypair & Register (`/api/push/devices`)

On first launch (and whenever the OS rotates the push token), the native companion client generates a Curve25519 keypair (`Curve25519.KeyAgreement.PrivateKey`), stores the private key in the device Keychain / App Group Keychain (shared with your iOS `UNNotificationServiceExtension`), and registers the raw 32-byte base64 public key:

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
  "publicKey": "<base64 of 32-byte raw X25519 public key>",
  "gatewayUrl": "https://push.fynncloud.ch/v1/push"
}
```

### Transport & Validation Rules

| Transport | Platforms | `target` Format | Token Format | Keypair Required? | Notes |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `apns` | `ios`, `macos` | Bundle ID (must **not** end in `.voip` or `.pushkit.fileprovider`) | 64–256 even hex chars | **Yes** | Standard alert & silent background dismiss |
| `apns-voip` | **`ios` only** | Must end with `.voip` | 64–256 even hex chars | **Yes** | Requires `notifications:send` + `rtc:rooms` + `push.voip: true` |
| `apns-fileprovider` | `ios`, `macos` | Must end with `.pushkit.fileprovider` | 64–256 even hex chars | Optional | Official core client only; optional `domain` (1–256 chars) |
| `fcm` | `android` | Android package ID | 16–512 non-whitespace chars | **Yes** | Data-only HPKE encrypted push |
| `unifiedpush` | `android` *(etc.)* | App target string | 1–512 non-whitespace chars | **Yes** | Requires server `PUSH_ALLOW_UNIFIEDPUSH=true` & public `https://` `gatewayUrl` |

- **Account-switch safety:** Re-registering an existing `(transport, target, token)` row reassigns ownership to the current user/app so notifications never leak across accounts on a shared device.
- **Listing & Cleanup:**
  - `GET /api/push/devices` — List registrations for the current `(user, appId)`.
  - `DELETE /api/push/devices/:deviceID` — Delete one registration.
  - `DELETE /api/push/devices/installation/:installationID` — Delete all transports (e.g. both `apns` and `apns-voip`) for an installation on sign-out.

---

## 3. HPKE Encryption Wire Format (`PushCrypto`)

Whenever your backend sends or dismisses a notification via [`POST /api/apps/notifications`](/developer/apps/notifications-and-presence/), `PushDispatchService` automatically seals an `EncryptedPushPayload` (`v: 1`) individually for every registered device of each recipient:

- **Ciphersuite (RFC 9180 Base Mode):**
  - KEM: `DHKEM(X25519, HKDF-SHA256)`
  - KDF: `HKDF-SHA256`
  - AEAD: `AES-256-GCM`
  - Domain info string: **`"fynncloud-push-v1"`** (UTF-8 bytes)
- **Wire encoding (`ciphertext`):** `base64(encapsulatedKey[32 bytes] || aeadCiphertextAndTag)`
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

func decryptFynnCloudPush(ciphertextBase64: String, privateKey: Curve25519.KeyAgreement.PrivateKey) throws -> Data {
    guard let wire = Data(base64Encoded: ciphertextBase64), wire.count > 32 + 16 else {
        throw NSError(domain: "PushCrypto", code: 1)
    }
    let ciphersuite = HPKE.Ciphersuite(
        kem: .Curve25519_HKDF_SHA256,
        kdf: .HKDF_SHA256,
        aead: .AES_GCM_256
    )
    let encapsulatedKey = wire.prefix(32)
    let ciphertext = wire.dropFirst(32)
    var recipient = try HPKE.Recipient(
        privateKey: privateKey,
        ciphersuite: ciphersuite,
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
