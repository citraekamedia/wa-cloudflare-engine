# Actual test results — 2026-12-29
Environment: Node v24.24.0, npm 11.21.3, Wrangler 4.177.0, Workers local workerd 2026-12-17.
- npm test: 9 passed, 0 failed. Includes 7 policy tests and 2 mocked WebSocket transport tests.
- npm run typecheck: exit 0.
- npm run build: dry-run succeeded, total upload 8908.24 KiB / gzip 1400.40 KiB. No actual deployment.
- Local workerd smoke: /health 200, /status unauthenticated 401, /status authenticated 200, /probe 200 (crypto:true and storage:true), /inbox 200, /send offline 409. The local sandbox initially prevented os.networkInterfaces(); a temporary test-only loopback shim allowed Wrangler startup. This does not change application source and is not needed on a normal system.
- npm audit --omit=dev: no known advisories reported on audit date; not a security guarantee.
- Real WhatsApp outbound upgrade / QR / pairing / live messaging / restart reconnect / production Cloudflare deployment / Free CPU and 24h usage: NOT TESTED. No account used or modified; no paid service enabled.

## Retest 2026-12-30 — GitHub deployment configuration
- npm test: 9 passed, 0 failed.
- npm run typecheck: exit 0.
- npm run build: dry-run succeeded; custom build executed pinned patch; 8908.24 KiB upload / gzip 1400.40 KiB.
- No cloud deployment or live WhatsApp test performed.

## v0.2.0 — online test dashboard (2026-12-30)
- Unit tests: 12 passed; TypeScript check passed.
- Wrangler dry-run: 8984.23 KiB upload (1418.30 KiB gzip), existing SESSION binding and SQLite migration unchanged.
- Local workerd HTTP smoke: dashboard HTML/CSS/JS and health 200; all nine protected routes rejected missing token (401); authenticated status, probe (crypto:true, storage:true), diagnostics, inbox and offline disconnect returned 200; QR SVG when offline and send offline returned 409. Local-only sandbox networkInterfaces shim used again.
- Synthetic QR SVG generation passed; browser interaction and actual WhatsApp QR, send/receive, reconnect and 24-hour Free runtime remain unverified. No live messaging performed; no cloud paid service configured.
