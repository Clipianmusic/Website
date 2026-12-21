# Clipian website

Cloudflare Workers + static assets, with D1 for gigs and mailing-list confirmation records. No framework or build step is required. The source includes only the new site and the supplied photograph; the database migration starts empty.

## First deployment

1. Install Node.js (22.13+ for the SQLite-backed test suite), then run `npm install` from this directory.
2. Sign in to your own Cloudflare account with `npx wrangler login`. Run `npx wrangler d1 create clipian-website` to create a **new, empty** D1 database. Replace the all-zero database ID in `wrangler.jsonc` with the returned ID. Do not reuse a previous site's database.
3. Run `npx wrangler d1 migrations apply clipian-website --remote`.
4. Configure the variables below on the new Worker. Use Wrangler secrets for the sensitive keys (for example `npx wrangler secret put RESEND_API_KEY`); values can also be entered through the Cloudflare dashboard. Public configuration can be supplied in a `vars` object in `wrangler.jsonc` or through the dashboard. If configuring vars in the dashboard, add `"keep_vars": true` to the config to retain them across deployments.
5. On Cloudflare Zero Trust, create a self-hosted Access application covering both `/admin` and `/admin/*` on the new hostname. Give only authorised band members access, and use the application's audience tag and the team's Access domain below. The Worker validates the signed Access JWT on the admin page **and all admin API calls**; it denies access if configuration or authentication is missing.
6. Run `npm run deploy`, attach the new domain if needed, and verify the domain in the Turnstile widget. Confirm the website and protected admin route on the actual hostname. Add gigs from `/admin`.

## Configuration

| Name | Purpose |
| --- | --- |
| RESEND_API_KEY (secret) | A new Resend key with sending access to your verified sender domain. |
| RESEND_MAILING_API_KEY (secret) | A new Resend key permitting contact/segment management. |
| RESEND_SEGMENT_ID | ID of an empty Clipian segment in Resend. |
| RESEND_FROM | Verified sender e.g. `Clipian <news@YOUR-VERIFIED-DOMAIN>`. |
| TURNSTILE_SITE_KEY | Public site key of a new Cloudflare Turnstile widget for your hostname. |
| TURNSTILE_SECRET_KEY (secret) | Matching verification secret. |
| ACCESS_TEAM_DOMAIN | Full Cloudflare Access team URL, e.g. `https://YOUR-TEAM.cloudflareaccess.com`. |
| ACCESS_AUD | The Access application's audience tag. |
| SITE_ORIGIN | Canonical public origin, e.g. `https://YOUR-DOMAIN`, used in confirmation emails. If unset, the request origin is used. |

Never place secrets in client-side files or commit them. If using a local preview, copy `.dev.vars.example` to `.dev.vars` and populate values specifically for the development environment; avoid live contacts and live mailing segments while testing.

## Using the website

- **Gigs:** `/admin` lets authorised band members add, edit and delete dates. The public list reads from D1 and automatically hides past dates (UK time). No gig records are preloaded.
- **Contact:** messages are addressed exactly to `clipianmusic@gmail.co.uk` with the visitor's address as Reply-To. Confirm that this is the intended working mailbox before deployment; no live delivery has been tested.
- **Mailing list:** a distinct opt-in form sends a confirmation email. After the recipient confirms, their contact is added to the specified Resend segment. It is not added merely because they sent a contact enquiry. Use Resend's Broadcasts to send updates, include an unsubscribe link in each broadcast, and manage unsubscribes there.
- **Watch:** the video is click-to-load to avoid loading the third-party player before the visitor chooses to play. The player loads just the supplied video ID, not a playlist. Thumbnail images are proxied by the Worker, and the direct YouTube link remains available.
- **Shop:** `public/shop/index.html` is an empty retained page. The Worker returns HTTP 404 for all shop requests, and its static-file allowlist also excludes the shop. When merchandise is available, implement the new catalogue/payment flow and explicitly permit that route; this version contains no payment or product data.

## Testing

Run `npm test` for the Worker tests. Tests use a local SQLite D1 adapter and mocked external API calls; they never contact live Resend or Cloudflare. For manual local testing, run `npx wrangler d1 migrations apply clipian-website --local`, then `npm run dev`. Admin routes intentionally require a valid Access JWT, even locally. The forms also intentionally fail closed without a configured Turnstile widget and appropriate email keys.

Before the site goes live, test real mail delivery, mailing-list confirmation, admin sign-in, mobile layout, and the video playback. Review and publish the band's privacy information for contact messages, mailing-list records, Turnstile and YouTube as appropriate. The site intentionally contains no tracking integration. This source package neither deploys nor deletes anything on the old live site or its external services.
