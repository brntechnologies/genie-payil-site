# Genie Payil marketing website

Static marketing and beta-waitlist site for **Genie Payil**, an AI tutor from
[BRN Technologies](https://brn.co.in/) for Indian school children. The intended
public URL is [https://payil.brn.co.in](https://payil.brn.co.in). The tutor app
lives at [https://geniepayil.brn.co.in](https://geniepayil.brn.co.in).

This folder is its own git repository. It is independent of the tutor app in
`../m2-combined` and must not be used to edit that app.

The site is built for https://payil.brn.co.in. Privacy and terms pages are
still drafts pending legal review, so production builds stay noindexed until
that review is done.

## Pages

| URL | Purpose |
| --- | --- |
| `/` | Homepage: hero, how it works (placement check, clues, voice, parent dashboard), subjects and grades, safety, waitlist form, FAQ |
| `/privacy/` | Privacy policy (**DRAFT – pending legal review**) |
| `/terms/` | Terms of use (**DRAFT – pending legal review**) |
| `404.html` | Not-found page |

## Local development

```bash
cd /workspace/genielearn/website
npm install
npm run dev                     # http://127.0.0.1:4321
PUBLIC_SITE_URL=https://payil.brn.co.in npm run build
npm run check                   # links, HTML, axe, waitlist form against a mock
npm run preview
```

The default build stays noindexed while the privacy and terms pages are drafts:
`<meta name="robots" content="noindex, nofollow">`, `robots.txt` Disallow, and
an `X-Robots-Tag` header. For a public launch build only, after legal review
and approval:

```bash
PUBLIC_SITE_URL=https://payil.brn.co.in PUBLIC_INDEX=1 npm run build
```

Then remove the `X-Robots-Tag` line from `.htaccess` and switch `robots.txt`
to allow indexing. Do not do that until legal review is complete.

## Waitlist form

The form POSTs JSON to `https://geniepayil.brn.co.in/api/waitlist`, set in
`public/config.js` (`window.GENIE_PAYIL_CONFIG.waitlistApi`). Field names match
the app contract in `../m2-combined/docs/waitlist-api.md`:

`parentName`, `email`, `phone`, `city`, `childGrades`, `childrenCount`,
`school`, `consent`, `website` (honeypot).

If the waitlist request cannot be reached, the form shows a fallback:
details stay on the page and are not stored elsewhere, and the parent is
asked to try again or write to ceo@payil.brn.co.in. See `DEPLOY.md` for the
app-server changes needed before submissions can succeed. Do not change the
live app server from this repo.

## Brand

Colours: Tamil Blue `#0B2D6B`, Heritage Maroon `#B22222`, Knowledge Gold
`#F4B400`, Wisdom Cream `#FAF7F0`.

The wordmark is a stacked serif “Genie” / “Payil” with a gold open book and
star, set in self-hosted [Playfair Display](public/fonts/PlayfairDisplay-OFL.txt)
(SIL Open Font License). Body type is [Nunito](public/fonts/Nunito-OFL.txt);
Tamil lines use [Noto Sans Tamil](public/fonts/NotoSansTamil-OFL.txt).

The kit child mascot is the marketing companion on this site. The blue Genie
is reserved for the tutor app.

Public taglines: **Learn • Practice • Excel**, **Built for a brighter future**,
**Heritage-inspired. Global learning.** Do not use “Rooted in Tamil” in public
copy, meta or lockups.

Contact: ceo@payil.brn.co.in. Company: BRN Technologies (https://brn.co.in/).

## What this repo does not do

- It does not deploy itself, buy a domain, change DNS, or contact anyone.
- It does not implement the waitlist API, parent accounts or the hidden admin
  onboarding page. Those belong to the main app.
- It does not invent testimonials, user counts, school logos or prices.
