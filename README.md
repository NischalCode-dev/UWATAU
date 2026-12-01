# Orbit — Creator Link Website

Orbit is a responsive YouTube creator website with an Express backend, SQLite content storage, a protected-link workflow, and a private administrator dashboard. Visitors do not need an account and never need to subscribe to unlock a link. A Cloudflare Turnstile challenge is verified by the server before a short-lived signed unlock token can reveal a destination.

## Requirements

- Node.js 22 or newer and npm
- A Cloudflare Turnstile site key and secret key for protected-link unlocking
- HTTPS and persistent storage for production

The public site is plain HTML, CSS, and vanilla JavaScript. GSAP 3 and ScrollTrigger are loaded from CDN; there is no frontend framework or build step.

## Install and start locally

From the project directory:

```powershell
npm install
Copy-Item .env.example .env
```

Generate a session secret and paste its output into `.env` as `SESSION_SECRET`:

```powershell
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
```

Set `PORT`, `DATABASE_PATH`, `UPLOAD_DIR`, and `PUBLIC_BASE_URL` as needed. For local testing, the example values in `.env.example` are suitable except for the session secret and Turnstile keys. Start the server:

```powershell
npm start
```

Open [http://localhost:3000](http://localhost:3000). `npm run dev` starts Node's watch mode. The server creates the SQLite database and tables on first start.

## Create the administrator

Create the first administrator from the project directory:

```powershell
npm run create-admin -- owner
```

Choose a unique username and a password of at least 12 characters. Password input is hidden in an interactive terminal. Credentials are stored as bcrypt hashes; the command will fail if the username is already taken. Open `/admin/login.html` to sign in. The dashboard session is stored in SQLite and expires after eight hours.

Do not expose the dashboard to the public internet until you have set a strong session secret and configured HTTPS. Back up the database and uploaded files together.

## Configure Cloudflare Turnstile

1. Add your production hostname in the Cloudflare Turnstile dashboard and create a widget.
2. Set `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the server's environment. The site key is public; the secret key must stay server-side.
3. Restart the server and verify the challenge on a protected-link page.

For local development, Cloudflare publishes test keys that always pass/fail in a predictable way. Use a documented Turnstile test site key and its matching test secret only in local development; replace both with real keys before deployment. If either production key is missing, the unlock page displays a configuration error and the API refuses verification rather than bypassing CAPTCHA.

The backend sends each challenge token to Cloudflare's Siteverify API, checks its result, and only then issues a signed token that expires after five minutes. The destination is absent from public resource and unlock-page data until the browser presents that token to the server.

## Add your channel information and images

Sign in to the dashboard and use **Channel & website** to set your channel name, handle, description, YouTube channel URL, and contact email. The default content is clearly marked placeholder information. The profile-image and banner upload controls accept JPEG, PNG, or WebP images up to 3 MB; file content is checked before it is stored in `uploads/`.

The built-in placeholder SVGs live in `assets/images/`. Uploaded channel images are saved in `uploads/` and referenced from the SQLite settings table.

## Add YouTube videos

In **YouTube videos**, enter a video URL (standard, short, embed, or Shorts URL) or the 11-character video ID. The dashboard previews the generated `hqdefault.jpg` thumbnail before saving. Add a title and optional description. Videos are stored in SQLite and can be edited or deleted from the list.

## Generate and manage protected links

In **Protected links**, add a resource title, optional description, destination URL, and optional thumbnail. The server validates HTTP(S) destinations, creates a random unique slug, and stores the original URL in SQLite. Copy the resulting `/l/<slug>` URL from the list and share that protected link.

You can edit or remove a link, enable or disable it, and see its visit count. Disabled and deleted links cannot be unlocked. Public APIs only return resource metadata and slugs, never destination URLs. Link visits are counted when the unlock page loads.

Each resource click on the homepage displays an optional channel reminder. The channel link is immediately available; the continue and close options appear after 45 seconds. No countdown is displayed, and continuing does not require visiting or subscribing.

## Advertisement placements

The site includes labeled placeholder blocks below the homepage hero, between videos and resources, near the footer, and on the unlock page. Replace the placeholder contents in `index.html` and `public/unlock.html` with an advertising provider's approved markup when ready. Review and update `privacy.html` before enabling third-party advertising or tracking scripts. Update the Content Security Policy in `server.js` only for the exact provider domains you need.

Advertising is passive: there are no fake clicks, forced redirects, or ad-based unlock conditions.

## Project layout

```text
server.js
database/database.js
routes/                 Authentication, admin, and public unlock APIs
middleware/             Admin authorization, rate limiting, SQLite sessions
scripts/create-admin.js Administrator provisioning
public/                 Unlock and administrator pages/scripts/styles
assets/                 Existing public homepage and site assets
uploads/                Validated channel and link images
tests/                  Node test suite
```

## Deployment

- Deploy on a Node.js 22+ host with HTTPS and a persistent writable disk (or adapt storage to a durable service before using ephemeral hosting).
- Set `NODE_ENV=production`, `PORT`, a unique random `SESSION_SECRET`, real Turnstile keys, `PUBLIC_BASE_URL`, `DATABASE_PATH`, and `UPLOAD_DIR` in the host's secret/environment settings. Never commit `.env`.
- If TLS terminates at a trusted reverse proxy, set `TRUST_PROXY=true` so secure cookies, client IP rate limits, and origin checks use the external request. Do not enable this unless the app is behind a trusted proxy.
- Provision the administrator using `npm run create-admin -- <username>` on the deployed instance.
- Persist and back up the SQLite database and `uploads/` directory. Restrict filesystem access to the application account.
- Serve only over HTTPS. The admin session cookie is HTTP-only, Secure in production, and SameSite Strict.
- Run `npm test` and `npm audit --omit=dev` before releases. Keep Node.js and dependencies patched.

## Tests

Run the project's automated tests with:

```powershell
npm test
```

There is no production CAPTCHA bypass. Local manual tests can use Cloudflare's published Turnstile test keys; test invalid tokens, disabled links, and expiry behavior before launch.
