"use strict";

/*
 * خادم موقع نبض نينوى — بدون أي حزم خارجية.
 *
 * يخدم:
 *   - الصفحات العامة (index.html, article.html, admin.html) وأصول assets
 *   - الصور المرفوعة من لوحة التحكم عبر /uploads
 *   - إعدادات الإعلانات المشتركة عبر /api/ads (بدل الاعتماد على جدول في Supabase)
 *   - رفع الصور عبر /api/upload (يُستخدم تلقائياً إذا لم تكن حاوية Supabase جاهزة)
 *
 * الكتابة في /api/ads و /api/upload محصورة بحساب مدير مسجّل في Supabase:
 * يُتحقق من رمز الدخول عبر خدمة المصادقة في Supabase نفسها.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const ROOT = __dirname;

const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(ROOT, "uploads");
const ADS_FILE = path.join(DATA_DIR, "ads.json");

const MAX_JSON_BYTES = 9 * 1024 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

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
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json"
};

/* الملفات العامة المسموح تقديمها فقط (لا ملفات إعداد أو مصدر) */
const ALLOWED = new Set([
  "/index.html",
  "/admin.html",
  "/article.html"
]);

/* أصول الواجهة: أنماط، سكربتات الموقع (بما فيها assets/vendor)، وصور محلية */
const ASSET_RE = /^\/assets\/(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]+\.(js|css|svg|png|jpg|jpeg|webp|gif|ico)$/;

/* صور مرفوعة من لوحة التحكم */
const UPLOAD_RE = /^\/uploads\/[A-Za-z0-9._-]+\.(png|jpg|jpeg|webp|gif)$/;

const IMAGE_EXT = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

const SLOT_KEYS = ["top", "between", "in_article", "bottom"];
const FORMATS = ["auto", "horizontal", "rectangle", "vertical"];

/* ------------------------------------------------------------------ */
/* تهيئة المجلدات                                                     */
/* ------------------------------------------------------------------ */

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    return true;
  } catch (err) {
    return false;
  }
}

const canWriteUploads = ensureDir(UPLOAD_DIR);
const canWriteData = ensureDir(DATA_DIR);

/* ------------------------------------------------------------------ */
/* إعدادات Supabase (من متغيرات البيئة أو ملف الإعدادات العام)         */
/* ------------------------------------------------------------------ */

function readSupabaseConfig() {
  const url = process.env.SUPABASE_URL || "";
  const key = process.env.SUPABASE_KEY || "";
  if (url && key) return { url: url.replace(/\/+$/, ""), key: key };

  try {
    const src = fs.readFileSync(path.join(ROOT, "assets", "config.js"), "utf8");
    const urlMatch = src.match(/SUPABASE_URL:\s*"([^"]+)"/);
    const keyMatch = src.match(/SUPABASE_KEY:\s*"([^"]+)"/);
    if (urlMatch && keyMatch) {
      return { url: urlMatch[1].replace(/\/+$/, ""), key: keyMatch[1] };
    }
  } catch (err) {
    /* لا إعدادات */
  }
  return null;
}

function bearerToken(req) {
  const header = req.headers["authorization"] || "";
  if (typeof header !== "string" || header.slice(0, 7).toLowerCase() !== "bearer ") return "";
  return header.slice(7).trim();
}

/* يتحقق من رمز الدخول عبر Supabase نفسها: رمز صالح ⇒ مستخدم مسجّل */
async function isAdmin(req) {
  const token = bearerToken(req);
  if (!token) return false;

  const cfg = readSupabaseConfig();
  if (!cfg) return false;

  try {
    const res = await fetch(cfg.url + "/auth/v1/user", {
      headers: { apikey: cfg.key, Authorization: "Bearer " + token }
    });
    return res.ok;
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* أدوات                                                              */
/* ------------------------------------------------------------------ */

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

  const allowed = ALLOWED.has(pathname) || ASSET_RE.test(pathname) || UPLOAD_RE.test(pathname);
  if (!allowed) return null;

  const filePath = path.join(ROOT, pathname);
  const resolved = path.resolve(filePath);

  if (!resolved.startsWith(ROOT + path.sep)) return null;
  return resolved;
}

function baseHeaders(extra) {
  return Object.assign({
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "X-Frame-Options": "SAMEORIGIN"
  }, extra || {});
}

function send(res, status, body, headers) {
  res.writeHead(status, baseHeaders(headers));
  if (body === null) {
    res.end();
    return;
  }
  res.end(body);
}

function sendJson(res, status, payload, headers) {
  const body = JSON.stringify(payload);
  send(res, status, body, Object.assign({
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store"
  }, headers || {}));
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];

    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("too_large"), { code: "too_large" }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function trimString(value) {
  return typeof value === "string" ? value.trim() : "";
}

/* تنقية إعدادات الإعلانات قبل حفظها: لا تُخزَّن إلا الحقول المعروفة */
function normalizeAdsConfig(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const slots = {};
  const rawSlots = source.slots && typeof source.slots === "object" ? source.slots : {};

  SLOT_KEYS.forEach((key) => {
    const slot = rawSlots[key] && typeof rawSlots[key] === "object" ? rawSlots[key] : {};
    slots[key] = {
      enabled: slot.enabled === true,
      paused: slot.paused === true,
      pausedUntil: trimString(slot.pausedUntil) || null,
      slot: trimString(slot.slot).slice(0, 40),
      format: FORMATS.indexOf(slot.format) >= 0 ? slot.format : "auto"
    };
  });

  return {
    version: 1,
    client: trimString(source.client).toLowerCase().slice(0, 40),
    slots: slots,
    updatedAt: trimString(source.updatedAt) || new Date().toISOString()
  };
}

function readAdsFile() {
  try {
    const raw = fs.readFileSync(ADS_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") return normalizeAdsConfig(parsed);
  } catch (err) {
    /* لا ملف بعد */
  }
  return null;
}

function writeAdsFile(config) {
  if (!canWriteData) return false;
  try {
    const tmp = ADS_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(config, null, 2), "utf8");
    fs.renameSync(tmp, ADS_FILE);
    return true;
  } catch (err) {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* نقاط النهاية                                                       */
/* ------------------------------------------------------------------ */

async function handleApi(req, res, pathname) {
  if (pathname === "/api/health") {
    sendJson(res, 200, {
      ok: true,
      ads: canWriteData,
      uploads: canWriteUploads,
      supabase: Boolean(readSupabaseConfig())
    });
    return true;
  }

  if (pathname === "/api/ads") {
    if (req.method === "GET" || req.method === "HEAD") {
      sendJson(res, 200, { config: readAdsFile() });
      return true;
    }

    if (req.method === "PUT" || req.method === "POST") {
      if (!(await isAdmin(req))) {
        sendJson(res, 401, { error: "غير مصرح — سجّل الدخول كمدير أولاً." });
        return true;
      }

      let payload;
      try {
        const body = await readBody(req, MAX_JSON_BYTES);
        payload = JSON.parse(body.toString("utf8") || "{}");
      } catch (err) {
        const tooLarge = err && err.code === "too_large";
        sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? "الطلب أكبر من المسموح." : "صيغة الطلب غير صحيحة." });
        return true;
      }

      const config = normalizeAdsConfig(payload && payload.config ? payload.config : payload);
      if (!writeAdsFile(config)) {
        sendJson(res, 503, { error: "تعذر حفظ إعدادات الإعلانات على الخادم." });
        return true;
      }

      sendJson(res, 200, { ok: true, config: config });
      return true;
    }

    send(res, 405, "Method Not Allowed", { "Content-Type": "text/plain; charset=utf-8", Allow: "GET, HEAD, PUT" });
    return true;
  }

  if (pathname === "/api/upload") {
    if (req.method !== "POST") {
      send(res, 405, "Method Not Allowed", { "Content-Type": "text/plain; charset=utf-8", Allow: "POST" });
      return true;
    }

    if (!(await isAdmin(req))) {
      sendJson(res, 401, { error: "غير مصرح — سجّل الدخول كمدير أولاً." });
      return true;
    }

    if (!canWriteUploads) {
      sendJson(res, 503, { error: "مجلد الصور غير قابل للكتابة على الخادم." });
      return true;
    }

    let payload;
    try {
      const body = await readBody(req, MAX_JSON_BYTES);
      payload = JSON.parse(body.toString("utf8") || "{}");
    } catch (err) {
      const tooLarge = err && err.code === "too_large";
      sendJson(res, tooLarge ? 413 : 400, { error: tooLarge ? "حجم الصورة أكبر من المسموح." : "صيغة الطلب غير صحيحة." });
      return true;
    }

    const type = trimString(payload && payload.type).toLowerCase();
    const ext = IMAGE_EXT[type];
    if (!ext) {
      sendJson(res, 415, { error: "نوع الصورة غير مدعوم. استخدم PNG أو JPG أو WEBP أو GIF." });
      return true;
    }

    const data = trimString(payload && payload.data).replace(/^data:[^,]*,/, "");
    if (!data) {
      sendJson(res, 400, { error: "لا توجد بيانات صورة في الطلب." });
      return true;
    }

    let buffer;
    try {
      buffer = Buffer.from(data, "base64");
    } catch (err) {
      sendJson(res, 400, { error: "تعذر قراءة بيانات الصورة." });
      return true;
    }

    if (!buffer.length) {
      sendJson(res, 400, { error: "الصورة فارغة." });
      return true;
    }
    if (buffer.length > MAX_IMAGE_BYTES) {
      sendJson(res, 413, { error: "حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر." });
      return true;
    }

    const name = Date.now() + "-" + crypto.randomBytes(5).toString("hex") + "." + ext;
    const target = path.join(UPLOAD_DIR, name);

    try {
      fs.writeFileSync(target, buffer);
    } catch (err) {
      sendJson(res, 503, { error: "تعذر حفظ الصورة على الخادم." });
      return true;
    }

    sendJson(res, 200, { ok: true, url: "/uploads/" + name, size: buffer.length });
    return true;
  }

  if (pathname.indexOf("/api/") === 0) {
    sendJson(res, 404, { error: "نقطة النهاية غير موجودة." });
    return true;
  }

  return false;
}

/* ------------------------------------------------------------------ */
/* الخادم                                                             */
/* ------------------------------------------------------------------ */

const server = http.createServer((req, res) => {
  let pathname = "/";
  try {
    pathname = decodeURIComponent((req.url || "/").split("?")[0]);
  } catch (err) {
    send(res, 400, "طلب غير صحيح", { "Content-Type": "text/plain; charset=utf-8" });
    return;
  }

  if (pathname.indexOf("/api/") === 0) {
    handleApi(req, res, pathname).catch(() => {
      sendJson(res, 500, { error: "خطأ غير متوقع في الخادم." });
    });
    return;
  }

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
    const isUpload = filePath.startsWith(UPLOAD_DIR + path.sep);

    send(res, 200, req.method === "HEAD" ? null : data, {
      "Content-Type": MIME[ext] || "application/octet-stream",
      "Content-Length": data.length,
      "Cache-Control": isHtml ? "no-cache" : isUpload ? "public, max-age=604800" : "public, max-age=3600"
    });
  });
});

server.listen(PORT, HOST, () => {
  console.log("نبض نينوى يعمل على المنفذ " + PORT);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
