// Copy the Vite build into the repo root so Cloudflare Pages (empty build
// command, output directory = root) serves the React app as-is.
import { cpSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from "node:fs";
if (!existsSync("dist/app.html")) { console.error("dist/app.html missing — run vite build first"); process.exit(1); }
rmSync("assets", { recursive: true, force: true });
cpSync("dist/assets", "assets", { recursive: true });

// Vite bundles the <link> references to manifest/logo/touch-icon as hashed
// assets; point them back at the canonical root files (PWA manifest, icons
// and images already live in the repo root) and drop the duplicates.
let html = readFileSync("dist/app.html", "utf8");
html = html
  .replace(/\.\/assets\/manifest-[^"]+\.webmanifest/g, "manifest.webmanifest")
  .replace(/\.\/assets\/logo-[^"]+\.svg/g, "icons/logo.svg")
  .replace(/\.\/assets\/toonel2-[^"]+\.jpg/g, "img/toonel2.jpg");
writeFileSync("index.html", html);
for (const file of readdirSync("assets")) {
  if (/^(manifest-.*\.webmanifest|logo-.*\.svg|toonel2-.*\.jpg)$/.test(file)) {
    rmSync(`assets/${file}`);
  }
}
console.log("React build copied to repo root (index.html + assets/)");
