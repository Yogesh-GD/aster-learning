# Aster Learning

A browser based education site built with Next.js App Router, strict TypeScript, and Tailwind CSS. Its private area supports two paired participant devices and audio-only WebRTC calls.

## Project specification

`PROJECT_SPECIFICATION.md` was requested but is not present in this repository. The supplied project writing block and the Phase 1–7 prompts are the project context. The latest prompt's phase boundaries take precedence over the older phase plan.

## Implemented phases

- **Phases 1–2:** public Home, Courses, course details, About, Contact, and inquiry entry.
- **Phase 3:** shared-password Argon2id authentication, server sessions, and database-backed login rate limits.
- **Phase 4:** two permanent participant slots, A/B device credentials, Participant A approval for Participant B, status, revocation, and re-pairing.
- **Phase 5:** Supabase Realtime presence, server-authorized call-state transitions, private signaling tickets, expiry, and cleanup.
- **Phase 6:** accept-before-microphone audio-only WebRTC; no video, recording, or audio storage.
- **Phase 7:** mute, duration, connection and microphone diagnostics, supported output selection, device-change handling, network recovery, and best-effort Screen Wake Lock.
- **Phase 8:** encrypted device-bound Web Push subscriptions, generic incoming-call notifications, server-side call revalidation, and service-worker click handling.
- **Phase 9:** correlation IDs, structured redacted events, protected diagnostics, and a safe application/database/configuration health endpoint.

## Run locally

```bash
npm install
npm run dev
```

The public website works without external services. Private features fail closed until Supabase and authentication settings are configured.

## Supabase setup

Use a separate test Supabase project before deployment. Apply these migrations in order:

1. `supabase/migrations/20261204000000_private_auth.sql`
2. `supabase/migrations/20261205000000_pairing_realtime_calls.sql`
3. `supabase/migrations/20261206000000_push_and_diagnostics.sql`

Then copy `.env.example` to `.env.local` and set:

- `NEXT_PUBLIC_APP_URL`
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable/anon key only)
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `SHARED_PASSWORD_HASH` (generate with `node scripts/hash-shared-password.mjs`)
- `SUPABASE_JWT_SECRET` (server only; must match an active Supabase HS256 shared signing key accepted by Realtime)
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` for Web Push. Generate them and a push encryption key with `node scripts/generate-vapid-keys.mjs`; put output in server-only `.env.local`/deployment secrets. Never prefix the private/encryption keys with `NEXT_PUBLIC_`.
- `PUSH_ENCRYPTION_KEY` is a 32-byte base64url key used to encrypt endpoint and browser subscription keys in the database. Back it up securely; rotating it requires re-registering subscriptions or a planned re-encryption.

Enable Realtime private-channel authorization and disable public channel access in the project settings. The migration adds policies for the `aster:participants` topic. Realtime JWTs include a device and session ID, expire after 60 seconds, and are refreshed by an authenticated server endpoint. Never expose either signing key or the service-role key to the browser.

Optional audio settings:

- `STUN_SERVER_URL` (defaults to `stun:stun.l.google.com:19302`)
- `TURN_SERVER_URL`, `TURN_USERNAME`, and `TURN_CREDENTIAL`

TURN may be necessary for networks that block direct peer connections; hosting and bandwidth can incur costs. STUN alone does not guarantee connectivity. Keep TURN credentials private at rest; the authenticated ICE configuration endpoint returns them only to a paired participant after call acceptance.

## Pairing and call behavior

1. Sign in on the first device, start pairing, and confirm it as Participant A.
2. Sign in on the second device and start pairing. Participant A approves the request from **Manage devices**; the second device becomes Participant B.
3. A participant starts a call request. The other participant explicitly accepts before either browser asks for microphone access.
4. Either participant can end the call. Mute and supported output selection are available while connected.

## Manual two-device verification

Use a test project and a development URL with HTTPS on physical devices (`localhost` is allowed for local desktop testing). Sign in and pair Participant A on one browser and Participant B on a separate device/browser. Confirm both status screens show the expected identities, revoke B and verify its session and Realtime connection lose access, then approve a replacement B device.

For audio, initiate from A and verify A has no microphone track before B accepts. Accept on B and verify both browsers request microphone access. Test decline, permission denial, mute/unmute, end from either side, browser refresh, Wi-Fi/mobile network interruption, device removal, and TURN fallback. Confirm tracks stop after failed setup or call end. Check output selection and Wake Lock only where the browser exposes those APIs.

Repeat the checklist on Android Chrome, Android Firefox, iPhone Safari, iOS Home Screen web app, Desktop Chrome, Desktop Firefox, and Desktop Safari where available. Record device/OS/browser version, permission result, audio route, lock/background behavior, and network result. The automated Playwright suite does not substitute for this physical-device verification.

## Web Push notifications (Phase 8)

Apply the third migration above before enabling push. A user must enable notifications from the authenticated private area on each paired device. Subscription records are bound to the server-validated device, their endpoint is indexed by SHA-256, and the full subscription is AES-256-GCM encrypted at rest. Push is sent only after the server creates a ringing call and reserves a unique call/device delivery row. Push content is generic; the call UUID is carried only as an opaque routing value and the service worker must confirm the authenticated call is still ringing before showing a notification. Clicking opens the connection page and never accepts the call or enables a microphone.

Android supported browsers and supported desktop browsers can receive Web Push when permission is granted and the browser/OS permits delivery. On iOS/iPadOS, install the site as a Home Screen web app and grant notification permission there. Behavior is best effort: delivery can be disabled, delayed, or blocked by force-stop, browser suspension, network, or operating-system policy. This is not native push, full-screen calling, or persistent WebRTC.

| Platform | Expected support | Verification in this task | Limits |
| --- | --- | --- | --- |
| Android Chrome | Web Push where Push API, service workers, and notifications are enabled | Not tested on a physical device | Delivery can be restricted by OS/browser settings or force-stop |
| Android Firefox | Standard Web Push support varies by browser/version | Not tested on a physical device | Confirm current browser support before rollout |
| Desktop Chrome/Firefox | Web Push in supported versions with permission granted | Not tested on physical devices | Browser must permit background push delivery |
| macOS Safari | Web Push on supported Safari/macOS versions | Not tested on a Mac | Requires Safari notification permission |
| iPhone/iPad | iOS/iPadOS 16.4+ Home Screen web app | Not tested on a physical device | Add to Home Screen and grant permission from a user gesture |

Apple documents Home Screen Web Push on iOS/iPadOS 16.4+ and requires a user interaction to request permission: [WebKit Web Push overview](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/). The implementation feature-detects Service Worker, PushManager, and Notifications; browsers without these APIs show an unsupported message.

### Push acceptance checklist

On a deployed HTTPS test site, configure the VAPID and encryption keys, apply migrations, and enable push independently on both paired devices. Test permission granted and denied, browser subscription update and disable, provider rejection/expiry, an incoming call while the app is visible, backgrounded, and closed, tapping the notification, and an expired/declined call notification. Confirm foreground applications receive the normal backend call state without an extra notification, and that no notification auto-accepts or starts microphone access. Repeat on Android Chrome, Android Firefox, supported desktop browsers, macOS Safari, and an iOS/iPadOS Home Screen web app. No physical-device push delivery was performed during this task; browser and OS delivery results remain unverified.

## Diagnostics, monitoring, and retention (Phase 9)

`/inquiry/diagnostics` requires an authenticated paired device. It shows session-safe health and browser state only. `GET /api/health` reports application, database, Realtime configuration, and push configuration as coarse status values; it does not return secrets or stack traces. Logs use JSON with timestamp, severity, category, event, correlation ID, stage, stable error code, retryability, environment, and optional call/participant. Credential-like fields are redacted. `x-correlation-id` is attached to API requests and responses; call and push events share the same ID. No monitoring vendor is enabled by default; configure a vendor only with server-side scrubbing of cookies, credentials, URLs, and any media-related data.

Stable push/health error codes include `PUSH_UNAVAILABLE`, `PUSH_SUBSCRIPTION_INVALID`, `PUSH_STORAGE_UNAVAILABLE`, `PUSH_RATE_LIMITED`, `PUSH_DELIVERY_UNAVAILABLE`, `PUSH_SUBSCRIPTION_EXPIRED`, and `DATABASE_UNAVAILABLE`. Call and authentication errors are documented in their API responses (`CALL_*`, `DEVICE_UNAUTHORIZED`, and `AUTH_*`).

Expired push subscriptions are marked revoked during cleanup. Invalid provider endpoints are removed after HTTP 404/410. Delivery deduplication rows are retained for 30 days then pruned by the database cleanup RPC; call records retain their existing 30-day cleanup. The migration schedules daily cleanup at 03:15 UTC when Supabase `pg_cron` is already enabled. The application also runs cleanup during push delivery as a fallback. Browser diagnostics are in-memory only. Physical Android/iOS Web Push tests were not run here, so platform behavior remains unverified on actual devices.

Logout revokes the browser session but keeps its HttpOnly paired-device credential for the next login. Revoking a device disables its credential and sessions immediately. Participant A can approve a replacement Participant B device. Revoked slots remain in the database as history; only one active device per participant is allowed.

## Mobile and browser limits

`setSinkId`, device enumeration, and Screen Wake Lock are feature-detected. Browsers decide audio routing, and a website cannot universally select earpiece, speaker, or Bluetooth routes like a native phone app. Screen Wake Lock does not keep microphone or WebRTC active while the screen is locked or a browser is suspended. Background calling is not guaranteed. No physical Android, iPhone, or desktop device verification was available during this implementation.

## Database and retention

Device credentials are 256-bit random values; only SHA-256 hashes are stored. Session credentials are also hashed. Pair assignment and call transitions are serialized in database RPC transactions, with partial unique indexes preventing two active devices in the same participant slot or overlapping active calls. RLS is enabled on private tables, and privileged writes use the server-only service role. Transient SDP/ICE data is sent over private Realtime broadcast and is not persisted. Expired calls are marked on authenticated status/state requests; terminal call rows older than 30 days are cleaned during the same operation. No scheduled Supabase cron job is configured.

Automated tests use fake credentials and a mocked database adapter. They do not apply migrations to a live Supabase project or prove its RLS behavior. Before deployment, apply migrations to a test project, configure private Realtime access and signing, then test login, pairing, revocation, presence, and calls on two physical devices.

After applying Phase 8, run `supabase/tests/push_security.sql` in that test project to verify RLS, server-only RPC grants, and call/device delivery uniqueness. Database migration execution was not available in the local workspace because no Supabase CLI, PostgreSQL client, or `.env.local` project credentials were configured.

## Checks

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e
```

For a fresh Playwright installation, install Chromium once with `npx playwright install chromium`.

## Stack

- Next.js App Router, React, TypeScript, Tailwind CSS 4
- Supabase PostgREST and Realtime
- Argon2id, Zod, and Web Crypto/Node cryptography
- WebRTC audio (`RTCPeerConnection`)
- Web Push (`web-push`, VAPID)
- Playwright and Vitest
