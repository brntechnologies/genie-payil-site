# Deploying the Genie Payil website on Hostinger

The public URL will be **https://payil.brn.co.in**. This is a static site.
Hostinger shared hosting can serve it with no Node.js process.

Anthony approved publishing to https://payil.brn.co.in on 15 Nov 2026.
Privacy and terms remain drafts, so the package stays noindexed
(`robots` meta, `robots.txt` Disallow, `X-Robots-Tag`). Nothing in this
guide purchases a domain.

The pre-built zip is `/workspace/genielearn/website-dist.zip`. It contains the
files that belong in the subdomain’s document root, with `index.html` at the
zip root.

## App server changes needed before the waitlist form can succeed

The form already posts to
`https://geniepayil.brn.co.in/api/waitlist`. That will fail on the current
family-beta server until two changes are made **on the app side**. Do not apply
them from this website repo, and do not apply them without Anthony’s approval.

1. **CORS origin.** Set the app environment variable:

   ```
   SITE_ORIGIN=https://payil.brn.co.in
   ```

   If a `www` host is also used, add it as a comma-separated exact origin:
   `https://payil.brn.co.in,https://www.payil.brn.co.in`. Other origins receive
   `403`. Also confirm `PUBLIC_BASE_URL=https://geniepayil.brn.co.in` so invite
   links in a personal message point at the app. Email updates are coming later.

2. **Let the waitlist through Caddy basic auth.** The app is currently behind a
   family passcode (`basic_auth` user `family`). A browser on
   `payil.brn.co.in` will not have that passcode, so `POST /api/waitlist` and
   the CORS preflight `OPTIONS /api/waitlist` must be excluded from the gate.
   Leave basic auth in place for the rest of the app until outside families are
   invited and the passcode is removed on purpose.

   A Caddy snippet in this spirit (to be reviewed against the live Caddyfile,
   not applied from here):

   ```
   @waitlist {
     method POST OPTIONS
     path /api/waitlist
   }
   handle @waitlist {
     reverse_proxy 127.0.0.1:3200
   }
   ```

   Then keep the existing `basic_auth` + reverse_proxy for everything else.

Until those two changes are live, a failed or unreachable request shows a
fallback (details stay on the page and are not stored or emailed elsewhere)
and asks the parent to try again or write to ceo@payil.brn.co.in.

## After approval: upload

1. Create the `payil` subdomain in hPanel for **brn.co.in**, and note the
   document root hPanel assigns (often `public_html/payil` or a folder named
   `payil.brn.co.in`).
2. Upload the unzipped files so `index.html` sits in that document root.
3. Confirm HTTPS. Keep noindex in place until legal review of privacy and
   terms is complete. Only then rebuild with `PUBLIC_INDEX=1`, remove the
   `X-Robots-Tag` line from `.htaccess`, and switch `robots.txt` to allow
   indexing.
4. Keep `config.js` pointed at `https://geniepayil.brn.co.in/api/waitlist`.

## What this guide does not do

It does not deploy the site, change DNS, contact anyone, or modify the AWS
app server.
