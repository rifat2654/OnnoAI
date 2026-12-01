# Onno AI — Payment Companion App (Android)

Owner-only Android app for the dedicated payment-receiving phone. It
forwards **only recognized mobile-banking payment notification SMS**
(bKash, Nagad, Rocket, Upay) to the Onno AI backend, where the
server-side matching engine verifies them against pending payments.

## Honest status

**Source complete. NOT compiled and NOT tested on a real device yet**
(no Android SDK on the build server). Build it with Android Studio,
install it on the owner's phone, pair it, and run one small real
payment per provider before relying on automatic verification.

## How it works

1. Owner generates a one-time **pairing code** in the Onno AI Owner
   Dashboard (MFS Payments card) — valid 15 minutes, single use.
2. In the app: enter the server URL + pairing code. The app exchanges
   the code for its own **device token** (stored in
   EncryptedSharedPreferences; revocable from the Dashboard at any
   time). No API secrets live in the app.
3. The app asks for the SMS permission with a plain-language consent
   screen. It processes **incoming SMS from the four providers'
   sender IDs only** — it never reads the inbox, never touches OTP /
   PIN / personal messages, and ignores everything else.
4. Recognized payment SMS are queued in a local outbox (SQLite) and
   sent over HTTPS to `POST /api/mfs/sms-ingest`. If the phone is
   offline, they stay queued and retry when connectivity returns.
   Duplicates are prevented locally (hash of sender+body+timestamp)
   and again on the server (unique provider transaction ID).
5. The **server** parses and matches. The app never decides that a
   payment is valid — it only delivers evidence.

## Permissions (only these)

- `RECEIVE_SMS` — to receive provider payment notifications.
- `INTERNET`, `ACCESS_NETWORK_STATE` — to sync and retry.

## Distribution note

Google Play restricts SMS permissions to default-handler apps. This
app is intended for **private, owner-only distribution** (direct APK
install on the owner's dedicated phone), which is the compliant route
for this use case. Do not submit it to Google Play as-is.

## Build

Open the folder in Android Studio (Hedgehog or newer), let Gradle
sync, then **Build → Build APK(s)**. Install the APK on the payment
phone, open it, and pair it.
