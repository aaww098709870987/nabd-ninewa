"use strict";

/*
 * خادم ثابت خفيف لموقع نبض نينوى — بدون أي حزم خارجية.
 * يخدم index.html و article.html و admin.html وأصول assets فقط.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const ROOT = __dirname;

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".sql": "text/plain; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json"
};

/* الملفات العامة المسموح تقديمها فقط (لا ملفات إعداد أو مصدر) */
const ALLOWED = new Set([
  "/index.html",
  "/admin.html",
  "/article.html"
]);

/* أصول الواجهة: أنماط، سكربتات الموقع، وصور محلية */
const ASSET_RE = /^\/assets\/[A-Za-z0-9._-]+\.(js|css|svg|png|jpg|jpeg|webp|ico)$/;

function resolveFile(urlPath) {
  let pathname;
  try {
    pathname = decodeURIComponent(urlPath.split("?")[0]);
  } catch (err) {
    return null;
  }

  if (pathname === "/" || pathname === "") pathname = "/index.html";
  if (pathname === "/admin") pathname = "/admin.html";
  if (pathname === "/article") pathname = "/article.html";

  const allowed = ALLOWED.has(pathname) || ASSET_RE.test(pathname);
  if (!allowed) return null;

  const filePath = path.join(ROOT, pathname);
  const resolved = path.resolve(filePath);

  if (!resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN"
  }, headers || {}));
  if (body === null) {
    res.end();
    return;
  }
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== "GET" && req.method !== "HEAD") {
    send(res, 405, "Method Not Allowed", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD" });
    return;
  }

  const filePath = resolveFile(req.url || "/");

  if (!filePath) {
    send(res, 404, "الصفحة غير موجودة", { "Content-Type": "text/html; charset=utf-8" });
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      send(res, 404, "الصفحة غير موجودة", { "Content-Type": "text/html; charset=utf-8" });
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const isHtml = ext === ".html";

    send(res, 200, req.method === "HEAD" ? null : data, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": isHtml ? "no-cache" : "public, max-age=3600"
    });
  });
});

server.listen(PORT, HOST, () => {
  console.log("نبض نينوى يعمل على المنفذ " + PORT);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
