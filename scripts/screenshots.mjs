#!/usr/bin/env node
// Capture preview screenshots at desktop 1440, iPad 810 and iPhone 390.
import { createServer } from "node:http";
import { readFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dist = path.join(root, "dist");
const outDir = process.env.SHOT_DIR || "/workspace/genielearn/brand-preview/website";
const chromePath = process.env.CHROME_PATH || "/usr/bin/google-chrome";
const port = Number(process.env.SHOT_PORT || 4175);

function mime(file) {
  const ext = path.extname(file).toLowerCase();
  return (
    {
      ".html": "text/html; charset=utf-8",
      ".js": "application/javascript; charset=utf-8",
      ".css": "text/css; charset=utf-8",
      ".svg": "image/svg+xml",
      ".png": "image/png",
      ".webp": "image/webp",
      ".ico": "image/x-icon",
      ".woff2": "font/woff2",
      ".txt": "text/plain; charset=utf-8",
    }[ext] || "application/octet-stream"
  );
}

function startStatic() {
  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(dist, rel));
    if (!file.startsWith(dist)) {
      res.writeHead(403);
      res.end();
      return;
    }
    try {
      const data = await readFile(file);
      res.writeHead(200, { "Content-Type": mime(file) });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("Not found");
    }
  });
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

const viewports = [
  { name: "desktop-1440", width: 1440, height: 900 },
  { name: "ipad-810", width: 810, height: 1080 },
  { name: "iphone-390", width: 390, height: 844 },
];

const pages = [
  { id: "home", path: "/", fullPage: true },
  { id: "waitlist", path: "/#waitlist", fullPage: false, waitFor: "[data-waitlist-form]" },
  { id: "privacy", path: "/privacy/", fullPage: true },
];

const server = await startStatic();
await mkdir(outDir, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: "new",
  args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage"],
});

try {
  for (const viewport of viewports) {
    for (const pageSpec of pages) {
      if (pageSpec.id !== "home" && viewport.name !== "desktop-1440" && !(pageSpec.id === "waitlist" && viewport.name === "iphone-390")) {
        continue;
      }
      const page = await browser.newPage();
      await page.setViewport({ width: viewport.width, height: viewport.height, deviceScaleFactor: 2 });
      const url = `http://127.0.0.1:${port}${pageSpec.path}`;
      await page.goto(url, { waitUntil: "networkidle0", timeout: 30000 });
      await page.evaluate(async () => {
        const imgs = Array.from(document.images);
        imgs.forEach((img) => { img.loading = "eager"; });
        await Promise.all(
          imgs.map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise((resolve) => {
                  img.addEventListener("load", resolve, { once: true });
                  img.addEventListener("error", resolve, { once: true });
                })
          )
        );
      });
      if (pageSpec.waitFor) {
        await page.waitForSelector(pageSpec.waitFor, { timeout: 5000 });
        await page.$eval(pageSpec.waitFor, (el) => el.scrollIntoView({ block: "start" }));
        await new Promise((r) => setTimeout(r, 300));
      }
      // Let webfonts settle.
      await new Promise((r) => setTimeout(r, 250));
      const file = path.join(outDir, `${pageSpec.id}-${viewport.name}.png`);
      if (pageSpec.fullPage) {
        const height = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
        await page.setViewport({ width: viewport.width, height: Math.min(height, 16000), deviceScaleFactor: 2 });
        await page.evaluate(() => window.scrollTo(0, 0));
        await new Promise((r) => setTimeout(r, 200));
        await page.screenshot({ path: file, fullPage: false, type: "png", captureBeyondViewport: true, clip: { x: 0, y: 0, width: viewport.width, height: Math.min(height, 16000) } });
      } else {
        await page.screenshot({ path: file, fullPage: false, type: "png" });
      }
      console.log("wrote", file);
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
