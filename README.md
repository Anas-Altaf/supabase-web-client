# Supabase Web Client

A static, zero-build web client for Supabase. Plain HTML, CSS and JavaScript, no frameworks and no CDN dependencies. Use it to browse and edit data, test every Auth flow, manage Storage, watch Realtime and call Edge Functions straight from the browser.

## Run it

Any static server works. Serving over `http(s)` is required for OAuth, magic-link and PKCE redirects to come back to the app:

```bash
python3 -m http.server 8080   # then open http://localhost:8080
```

You can also open `index.html` directly (`file://`). Everything works except auth redirects.

Add `http://localhost:8080` (or wherever you host it) under **Auth → URL Configuration → Redirect URLs** in your Supabase dashboard.

## Features

| Area | What you can do |
| --- | --- |
| **Connections** | Multiple projects, legacy JWT keys **and** new `sb_publishable_…` / `sb_secret_…` keys, optional secret key, custom token, per-connection schema, test, import/export, duplicate |
| **Role switcher** | Send each request as *auto*, *anon*, *user session*, *service/secret* or *custom token*. The headers are built correctly for both key formats |
| **Schema** | Tables, views, columns, types, PKs, FKs and relationships, plus functions with their parameters. Download the OpenAPI spec. Falls back to the secret key when the project limits the spec to secret keys |
| **Table Editor** | Data grid with sorting, a filter builder (all PostgREST operators plus `not`), custom `select` (embedded relations), pagination with exact, planned or estimated count. Insert by form or bulk JSON, upsert or ignore duplicates with `on_conflict`, edit and delete by primary key, bulk update and delete on filters, CSV/JSON export, copy as cURL |
| **RPC** | Parameter forms generated from the schema. GET or POST, count, single-object responses, extra query options |
| **Auth** | Sign in with email or phone and password, magic link and OTP (email, SMS, WhatsApp), verify with a code or `token_hash`, OAuth with **PKCE** or implicit flow, anonymous sign-in, SAML SSO, ID token sign-in, sign up, password recovery, resend, update user, reauthenticate, identities, refresh and auto-refresh, sign out (local/global/others), paste a session |
| **MFA** | AAL/AMR status, TOTP enrollment with a QR code, phone factors, challenge and verify, unenroll |
| **Admin** (secret key) | List, create, edit, ban, delete and invite users, generate links |
| **Storage** | Buckets (create, edit, empty, delete), folder browser, drag-and-drop upload, overwrite, preview for image, video, audio, PDF and text, download, signed and public URLs, move, copy, delete |
| **Realtime** | Join a channel and listen to Postgres changes, send broadcasts, track presence, view a live message log |
| **Edge Functions** | Invoke with any method, sub-path, headers, body or region |
| **API Console** | Send a raw request to any endpoint. Includes presets, role override, copy as cURL, and <kbd>Ctrl/⌘ + Enter</kbd> to send |
| **History** | Last 100 requests with status and timing. Copy any of them as cURL or reopen it in the console |

The app also has light and dark themes, a mobile layout, toasts, and keyboard shortcuts (<kbd>1</kbd>–<kbd>9</kbd> switch views).

## Structure

```
index.html            app shell
css/app.css           design tokens, layout, components (light/dark)
js/core.js            state, localStorage, events, HTTP client, auth headers, DOM helper
js/ui.js              toasts, modals, JSON tree, response panel, data grid, schema loader
js/auth.js            GoTrue session handling, PKCE, redirects, auto-refresh
js/app.js             router, top bar, boot
js/views/*.js         one file per screen
```

Scripts are classic (not ES modules), so the app also runs from `file://`. Each view registers itself on `App.views` with `{ title, icon, section, render(root, params) }`.

## Security notes

- Keys, sessions and history are kept in this browser's `localStorage` only.
- A **secret / service_role key bypasses RLS**. Only add one on a machine you trust.
- Export leaves out secret keys.
