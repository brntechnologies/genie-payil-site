#!/usr/bin/env node
// Preview checks for the Genie Payil marketing site.
// Link check, HTML validation, axe (if Chrome is available), and waitlist
// form wiring against a local mock of POST /api/waitlist.
import { createServer } from "node:http";
import zlib from "node:zlib";
import { readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { HtmlValidate } from "html-validate";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import { forbiddenPhrases, catalogueDrift } from "./audit-claims.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const chromePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";

const results = {
  ok: true,
  checks: [],
};

function record(name, ok, details) {
  results.checks.push({ name, ok, details });
  if (!ok) results.ok = false;
  const mark = ok ? "PASS" : "FAIL";
  console.log(`${mark}  ${name}${details ? ` — ${details}` : ""}`);
}

async function pathExists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function walkHtml(dir, out = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walkHtml(full, out);
    else if (entry.name.endsWith(".html")) out.push(full);
  }
  return out;
}

function mime(file) {
  const ext = path.extname(file).toLowerCase();
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".json": "application/json",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".webp": "image/webp",
      ".ico": "image/x-icon",
      ".woff2": "font/woff2",
      ".txt": "text/plain; charset=utf-8",
      ".xml": "application/xml",
    }[ext] || "application/octet-stream"
  );
}

function startStatic(rootDir, port) {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(rootDir, rel));
    if (!file.startsWith(rootDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    try {
      let data = await readFile(file);
      const headers = { "Content-Type": mime(file) };
      // Hostinger compresses text responses, so compress them here too for a fair Lighthouse run.
      const compressible = /\.(html|css|js|svg|json|xml|txt)$/i.test(file);
      if (compressible && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
        data = zlib.gzipSync(data);
        headers["Content-Encoding"] = "gzip";
        headers["Vary"] = "Accept-Encoding";
      }
      res.writeHead(200, headers);
      res.end(data);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not found");
    }
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function startMock(port, hooks) {
  const server = createServer((req, res) => {
    const origin = req.headers.origin || "http://127.0.0.1";
    const cors = {
      "Access-Control-Allow-Origin": origin,
      Vary: "Origin",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    };
    if (req.method === "OPTIONS" && req.url === "/api/waitlist") {
      res.writeHead(204, cors);
      res.end();
      return;
    }
    if (req.method !== "POST" || req.url !== "/api/waitlist") {
      res.writeHead(404, { "Content-Type": "application/json", ...cors });
      res.end(JSON.stringify({ error: "Not found" }));
      return;
    }
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        res.writeHead(400, { "Content-Type": "application/json", ...cors });
        res.end(JSON.stringify({ error: "Invalid JSON" }));
        return;
      }
      hooks.requests.push({ body, headers: req.headers });
      const mode = hooks.mode;
      if (mode === "202") {
        res.writeHead(202, { "Content-Type": "application/json", ...cors });
        res.end(JSON.stringify({ ok: true, message: "Thank you! You are on the Genie Payil beta waitlist. If a place is approved, we will personally send you an invite link, for example on WhatsApp or by message. Email updates are coming later." }));
        return;
      }
      if (mode === "400") {
        res.writeHead(400, { "Content-Type": "application/json", ...cors });
        res.end(JSON.stringify({ error: "Please enter a valid email.", field: "email" }));
        return;
      }
      if (mode === "429") {
        res.writeHead(429, { "Content-Type": "application/json", ...cors });
        res.end(JSON.stringify({ error: "Too many requests. Please try again in a few minutes." }));
        return;
      }
      if (mode === "down") {
        res.writeHead(502, { "Content-Type": "application/json", ...cors });
        res.end(JSON.stringify({ error: "Bad gateway" }));
        return;
      }
      res.writeHead(500, { "Content-Type": "application/json", ...cors });
      res.end(JSON.stringify({ error: "Unhandled mock mode" }));
    });
  });
  return new Promise((resolve) => {
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

const REQUIRED_FIELDS = [
  "parentName",
  "email",
  "city",
  "childGrades",
  "childrenCount",
  "consent",
  "website",
];

function payloadIssues(body) {
  const issues = [];
  for (const key of REQUIRED_FIELDS) {
    if (!(key in body)) issues.push(`missing ${key}`);
  }
  const extra = Object.keys(body).filter(
    (key) => !REQUIRED_FIELDS.includes(key) && key !== "phone" && key !== "school"
  );
  if (extra.length) issues.push(`unexpected fields: ${extra.join(", ")}`);
  if (body.parentName !== "Priya Raman") issues.push("parentName mismatch");
  if (body.email !== "priya@example.com") issues.push("email mismatch");
  if (body.phone !== "+91 9876543210") issues.push("phone mismatch");
  if (body.city !== "Chennai") issues.push("city mismatch");
  if (body.school !== "Example School") issues.push("school mismatch");
  if (!Array.isArray(body.childGrades) || body.childGrades.join() !== "5,7") {
    issues.push(`childGrades should be [5,7], got ${JSON.stringify(body.childGrades)}`);
  }
  if (body.childrenCount !== 2) issues.push(`childrenCount should be 2, got ${body.childrenCount}`);
  if (body.consent !== true) issues.push("consent should be boolean true");
  if (body.website !== "") issues.push("website honeypot should be empty string");
  return issues;
}

async function fillForm(page, overrides = {}) {
  await page.evaluate((extra) => {
    const form = document.querySelector("[data-waitlist-form]");
    form.querySelector("#parentName").value = extra.parentName ?? "Priya Raman";
    form.querySelector("#email").value = extra.email ?? "priya@example.com";
    form.querySelector("#phone").value = extra.phone ?? "+91 9876543210";
    form.querySelector("#city").value = extra.city ?? "Chennai";
    form.querySelector("#childrenCount").value = String(extra.childrenCount ?? 2);
    form.querySelector("#school").value = extra.school ?? "Example School";
    form.querySelectorAll('input[name="childGrades"]').forEach((box) => {
      box.checked = (extra.childGrades ?? ["5", "7"]).includes(box.value);
    });
    form.querySelector('input[name="consent"]').checked = extra.consent !== false;
    form.querySelector('input[name="website"]').value = extra.website ?? "";
  }, overrides);
}

async function bannerText(page) {
  return page.$eval("[data-form-status]", (el) => el.textContent.trim());
}

async function runBrowserChecks() {
  let puppeteer;
  try {
    puppeteer = await import("puppeteer-core");
  } catch (error) {
    record("browser checks", false, `puppeteer-core missing: ${error.message}`);
    return;
  }
  if (!(await pathExists(chromePath))) {
    record("browser checks", false, `Chrome not found at ${chromePath}`);
    return;
  }

  const hooks = { mode: "202", requests: [] };
  const sitePort = 4173;
  const apiPort = 4174;
  const site = await startStatic(dist, sitePort);
  const api = await startMock(apiPort, hooks);

  const browser = await puppeteer.default.launch({
    executablePath: chromePath,
    headless: "new",
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1440, height: 900 });

    // Patch config.js so the form talks to the mock, not the live app.
    await page.setRequestInterception(true);
    page.on("request", (request) => {
      if (request.url().endsWith("/config.js")) {
        request.respond({
          status: 200,
          contentType: "application/javascript",
          body: `window.GENIE_PAYIL_CONFIG = { siteUrl: "http://127.0.0.1:${sitePort}", waitlistApi: "http://127.0.0.1:${apiPort}/api/waitlist" };`,
        });
        return;
      }
      request.continue();
    });

    await page.goto(`http://127.0.0.1:${sitePort}/`, { waitUntil: "networkidle0", timeout: 30000 });
    const noindex = await page.$eval('meta[name="robots"]', (el) => el.getAttribute("content") || "");
    record("preview noindex meta", /noindex/i.test(noindex), noindex || "missing");

    // Success path
    hooks.mode = "202";
    hooks.requests.length = 0;
    await fillForm(page);
    await page.click("[data-submit]");
    await page.waitForFunction(
      () => document.querySelector("[data-form-status]")?.textContent.includes("waitlist"),
      { timeout: 8000 }
    );
    const successBanner = await bannerText(page);
    const posted = hooks.requests[0]?.body;
    const issues = posted ? payloadIssues(posted) : ["no request received"];
    record(
      "form POST field contract",
      issues.length === 0,
      issues.length ? issues.join("; ") : "parentName,email,phone,city,childGrades,childrenCount,school,consent,website"
    );
    record("form success state (202)", /thank you|waitlist/i.test(successBanner), successBanner);

    // 400 field error
    await page.reload({ waitUntil: "networkidle0" });
    hooks.mode = "400";
    hooks.requests.length = 0;
    await fillForm(page, { email: "priya@example.com" });
    await page.click("[data-submit]");
    await page.waitForFunction(
      () => document.querySelector('[data-field="email"] [data-error]:not([hidden])'),
      { timeout: 8000 }
    );
    const emailError = await page.$eval('[data-field="email"] [data-error]', (el) => el.textContent.trim());
    record("form field error (400)", emailError.includes("valid email"), emailError);

    // 429
    await page.reload({ waitUntil: "networkidle0" });
    hooks.mode = "429";
    hooks.requests.length = 0;
    await fillForm(page);
    await page.click("[data-submit]");
    await page.waitForFunction(
      () => /few minutes|too many/i.test(document.querySelector("[data-form-status]")?.textContent || ""),
      { timeout: 8000 }
    );
    record("form rate limit (429)", true, await bannerText(page));

    // Unreachable / 502 fallback
    await page.reload({ waitUntil: "networkidle0" });
    hooks.mode = "down";
    hooks.requests.length = 0;
    await fillForm(page);
    await page.click("[data-submit]");
    await page.waitForFunction(
      () => /could not reach the waitlist/i.test(document.querySelector("[data-form-status]")?.textContent || ""),
      { timeout: 8000 }
    );
    record("form unreachable fallback", true, await bannerText(page));

    // Client-side validation: empty submit should not post
    await page.reload({ waitUntil: "networkidle0" });
    hooks.mode = "202";
    hooks.requests.length = 0;
    await page.click("[data-submit]");
    await page.waitForFunction(
      () => /highlighted fields/i.test(document.querySelector("[data-form-status]")?.textContent || ""),
      { timeout: 8000 }
    );
    record("form client validation (no POST)", hooks.requests.length === 0, `requests=${hooks.requests.length}`);

    // axe
    const axeSource = await readFile(path.join(root, "node_modules/axe-core/axe.min.js"), "utf8");
    const pagesToScan = [
      ["home", `http://127.0.0.1:${sitePort}/`],
      ["privacy", `http://127.0.0.1:${sitePort}/privacy/`],
      ["terms", `http://127.0.0.1:${sitePort}/terms/`],
    ];
    for (const [name, url] of pagesToScan) {
      const scan = await browser.newPage();
      await scan.setViewport({ width: 1440, height: 900 });
      await scan.goto(url, { waitUntil: "networkidle0", timeout: 30000 });
      await scan.evaluate(axeSource);
      const axe = await scan.evaluate(async () => {
        const out = await window.axe.run(document, {
          runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
        });
        return {
          violations: out.violations.map((v) => ({
            id: v.id,
            impact: v.impact,
            nodes: v.nodes.length,
            help: v.help,
          })),
        };
      });
      await scan.close();
      const serious = axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
      record(
        `axe ${name}`,
        serious.length === 0,
        serious.length
          ? serious.map((v) => `${v.id} (${v.impact}, ${v.nodes})`).join("; ")
          : `${axe.violations.length} minor/moderate, 0 serious/critical`
      );
      if (axe.violations.length) {
        results.checks[results.checks.length - 1].violations = axe.violations;
      }
    }
  } finally {
    await browser.close();
    site.close();
    api.close();
  }
}

async function linkCheck(files) {
  const broken = [];
  const seen = new Set();
  for (const file of files) {
    const html = await readFile(file, "utf8");
    const hrefs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    for (const href of hrefs) {
      if (!href || href.startsWith("mailto:") || href.startsWith("tel:") || href.startsWith("data:") || href.startsWith("#")) {
        continue;
      }
      if (/^https?:\/\//i.test(href)) {
        const allowed = [
          "https://payil.brn.co.in",
          "https://geniepayil.brn.co.in",
          "https://brn.co.in/",
          "https://schema.org",
        ];
        if (!allowed.some((prefix) => href === prefix || href.startsWith(prefix))) {
          // External links other than our origins are fine if listed; flag unexpected ones only if clearly typo.
          if (!href.startsWith("https://brn.co.in") && !href.startsWith("https://schema.org")) {
            // Allow remaining https links but record them.
            seen.add(href);
          }
        }
        continue;
      }
      const cleaned = href.split("#")[0].split("?")[0];
      if (!cleaned) continue;
      const target = path.normalize(path.join(dist, cleaned));
      if (!target.startsWith(dist)) {
        broken.push(`${path.relative(dist, file)} -> ${href} (escaped dist)`);
        continue;
      }
      if (!(await pathExists(target))) {
        // Directory URLs resolve to index.html because of trailingSlash: always
        const asIndex = path.join(target, "index.html");
        if (!(await pathExists(asIndex))) {
          broken.push(`${path.relative(dist, file)} -> ${href}`);
        }
      }
    }
  }
  record("internal link check", broken.length === 0, broken.length ? broken.join("; ") : `${files.length} HTML files`);
}

async function htmlValidate(files) {
  const htmlvalidate = new HtmlValidate({
    extends: ["html-validate:recommended"],
    elements: ["html5"],
    rules: {
      "no-trailing-whitespace": "off",
      "no-inline-style": "off",
      "void-style": "off",
      "no-trailing-slash": "off",
      "attr-quotes": "off",
      "script-type": "off",
      "element-required-content": "off",
      "no-unknown-elements": "error",
      "wcag/h30": "error",
      "wcag/h32": "off",
      "form-dup-name": "off",  // checkbox groups share name="childGrades" on purpose
    },
  });
  const problems = [];
  for (const file of files) {
    const report = await htmlvalidate.validateFile(file);
    if (!report.valid) {
      for (const msg of report.results.flatMap((r) => r.messages).filter((m) => m.severity >= 2)) {
        problems.push(`${path.relative(dist, file)}:${msg.line} ${msg.ruleId} ${msg.message}`);
      }
    }
  }
  record("HTML validation", problems.length === 0, problems.length ? problems.slice(0, 12).join("; ") : `${files.length} files`);
  if (problems.length > 12) {
    results.checks[results.checks.length - 1].details += ` … +${problems.length - 12} more`;
  }
}


// ---------- Audit round 1 (PR-S) checks: waitlist labels, banned claims, catalogue drift, Lighthouse ----------

const cataloguePath = path.join(root, "src/data/launch-catalogue.json");
const GRADE_NAME = /^Grade \d+$/;

async function readCatalogue() {
  return JSON.parse(await readFile(cataloguePath, "utf8"));
}

/** Accessible names of the waitlist grade checkboxes, read from Chrome's accessibility tree. */
async function gradeCheckboxNames(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });
    const snap = await page.accessibility.snapshot();
    const names = [];
    (function walk(n) {
      if (n.role === "checkbox") names.push((n.name || "").trim());
      (n.children || []).forEach(walk);
    })(snap);
    // Drop the consent checkbox, which is not a grade choice.
    return names.filter((n) => !/parent or legal guardian/i.test(n));
  } finally {
    await page.close();
  }
}

export function gradeNameProblems(names) {
  const problems = [];
  if (names.length < 12) problems.push(`expected 12 grade checkboxes, found ${names.length}`);
  for (const n of names) if (!GRADE_NAME.test(n)) problems.push(`grade checkbox accessible name "${n}" is not "Grade N"`);
  return problems;
}

/**
 * Run Lighthouse (mobile, simulated 3G: RTT 300 ms, 700 Kbps, 4x CPU) RUNS times and return the
 * median performance and accessibility scores (0-100). A single run is noisy when the machine is busy,
 * so the median of several runs is what the >= 90 gate uses.
 */
async function lighthouseScores(url, runs = Number(process.env.LH_RUNS || 3)) {
  const candidates = [
    process.env.LIGHTHOUSE_BIN,
    path.join(root, "node_modules/.bin/lighthouse"),
    "/workspace/ops/audit/tools/node_modules/.bin/lighthouse",
  ].filter(Boolean);
  let bin = null;
  for (const c of candidates) if (await pathExists(c)) { bin = c; break; }
  if (!bin) return { error: "lighthouse not found" };
  const dir = await mkdtemp(path.join(os.tmpdir(), "lh-"));
  const perf = [];
  const a11y = [];
  try {
    for (let i = 0; i < runs; i++) {
      const out = path.join(dir, `lh-${i}.json`);
      await new Promise((resolve) => {
        const child = spawn(bin, [
          url, "--quiet", "--output=json", `--output-path=${out}`,
          "--form-factor=mobile", "--throttling-method=simulate",
          "--throttling.rttMs=300", "--throttling.throughputKbps=700", "--throttling.cpuSlowdownMultiplier=4",
          "--only-categories=performance,accessibility",
          "--chrome-flags=--headless=new --no-sandbox",
        ], { stdio: "ignore", env: { ...process.env, CHROME_PATH: chromePath } });
        child.on("exit", resolve);
        child.on("error", resolve);
      });
      try {
        const d = JSON.parse(await readFile(out, "utf8"));
        perf.push(Math.round((d.categories.performance?.score ?? 0) * 100));
        a11y.push(Math.round((d.categories.accessibility?.score ?? 0) * 100));
      } catch { /* counted as a missing run below */ }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  if (!perf.length) return { error: "lighthouse produced no report" };
  const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
  return { performance: median(perf), accessibility: median(a11y), runs: perf };
}

async function auditRound1Checks(files) {
  const home = await readFile(path.join(dist, "index.html"), "utf8");
  const catalogue = await readCatalogue();

  // Check 2: banned claim phrases on every built page.
  const banned = [];
  for (const f of files) {
    const html = await readFile(f, "utf8");
    for (const p of forbiddenPhrases(html)) banned.push(`${path.relative(dist, f)}: ${p}`);
  }
  // Negative control: a page that still says "Ready" must be caught.
  const bannedNeg = forbiddenPhrases(home.replace("</main>", "<p>Grade 5 Maths Ready</p></main>"));
  record("audit: no 'Ready' / NCERT-claim wording", banned.length === 0, banned.join("; ") || `${files.length} pages clean`);
  record("audit: negative control, 'Ready' is detected", bannedNeg.length > 0, bannedNeg.join("; ") || "NOT detected");

  // Check 3: page rows equal launch-catalogue.json.
  const drift = catalogueDrift(home, catalogue);
  record("audit: catalogue rows match launch-catalogue.json", drift.length === 0, drift.slice(0, 6).join("; ") || `${catalogue.entries.length} entries, cards and table`);
  // Negative controls: a hand-edited status, and a hand-edited book title, must both be caught.
  const statusNeg = catalogueDrift(home.replace('data-status="In teacher review"', 'data-status="Available (teacher check pending)"'), catalogue);
  const titleNeg = catalogueDrift(home.replace('data-books="Together with e-Science 5"', 'data-books="Some Other Science 5"'), catalogue);
  record("audit: negative control, edited status is detected", statusNeg.length > 0, statusNeg.length ? "detected" : "NOT detected");
  record("audit: negative control, edited book title is detected", titleNeg.length > 0, titleNeg.length ? "detected" : "NOT detected");

  // Checks 1 and 4 need a browser and a local static server.
  let puppeteer;
  try { puppeteer = await import("puppeteer-core"); } catch { record("audit: browser checks", false, "puppeteer-core missing"); return; }
  const port = 4175;
  const site = await startStatic(dist, port);
  const browser = await puppeteer.default.launch({ executablePath: chromePath, headless: "new", args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  try {
    const url = `http://127.0.0.1:${port}/`;
    const names = await gradeCheckboxNames(browser, url);
    const problems = gradeNameProblems(names);
    record("audit: waitlist grade checkboxes named 'Grade N'", problems.length === 0, problems.join("; ") || names.join(", "));
  } finally {
    await browser.close();
  }
  // Negative control: the old bare-number labels must fail the name rule.
  const negNames = gradeNameProblems(["Grade 5", "Grade 7", "1", "2", "3", "4", "6", "8", "9", "10", "11", "12"]);
  record("audit: negative control, bare number labels are detected", negNames.length > 0, negNames.length ? `${negNames.length} bad names caught` : "NOT detected");

  const lh = await lighthouseScores(`http://127.0.0.1:${port}/`);
  site.close();
  if (lh.error) record("audit: Lighthouse mobile", false, lh.error);
  else {
    const ok = (lh.performance ?? 0) >= 90 && (lh.accessibility ?? 0) >= 90;
    record("audit: Lighthouse mobile performance and accessibility >= 90 (median)", ok, `median performance ${lh.performance}, accessibility ${lh.accessibility}; runs ${lh.runs.join("/")}`);
  }
}

async function main() {
  if (!(await pathExists(path.join(dist, "index.html")))) {
    console.error("dist/index.html is missing. Run npm run build first.");
    process.exit(1);
  }
  const files = await walkHtml(dist);
  await linkCheck(files);
  await htmlValidate(files);
  await runBrowserChecks();
  await auditRound1Checks(files);

  const out = path.join(root, "check-results.json");
  await (await import("node:fs/promises")).writeFile(out, JSON.stringify(results, null, 2));
  console.log(results.ok ? `\nAll checks passed. Wrote ${out}` : `\nSome checks failed. Wrote ${out}`);
  process.exit(results.ok ? 0 : 1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
