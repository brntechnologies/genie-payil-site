/* Genie Payil site runtime config.
 * Edit this file on the server after upload — no rebuild required.
 */
window.GENIE_PAYIL_CONFIG = {
  // Full origin of this website, no trailing slash.
  siteUrl: "https://payil.brn.co.in",

  // POST endpoint for the beta interest form. Field names must match the
  // app's POST /api/waitlist contract (see docs/waitlist-api.md in the app).
  // For this request to succeed, the app must allow this origin in SITE_ORIGIN
  // and the reverse proxy must let POST and OPTIONS /api/waitlist through
  // without the family basic-auth gate.
  waitlistApi: "https://geniepayil.brn.co.in/api/waitlist",
};
