/*
 * فحص سلوكي لموقع نبض نينوى.
 *
 * يستخدم متصفح Chromium حقيقياً مع قاعدة بيانات محاكاة (stub) بدلاً من Supabase،
 * حتى لا يُنشئ أو يعدّل أو يحذف أي بيانات حقيقية في مشروعك.
 *
 * يغطي: الصفحة الرئيسية، البحث، التصنيفات، مساحات الإعلانات، صفحة الخبر،
 *        بوابة تسجيل الدخول، إضافة/تعديل/حذف خبر، رفع صورة، وحفظ إعدادات الإعلانات.
 *
 * التشغيل: node tests/site-check.cjs
 */

"use strict";

const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const PLAYWRIGHT = "/opt/appjet/browser/node_modules/playwright";
const PORT = Number(process.env.CHECK_PORT) || 4599;
const BASE = "http://127.0.0.1:" + PORT;
const ADMIN_EMAIL = "admin@nabd.test";
const ADMIN_PASSWORD = "Passw0rd!demo";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64"
);

const NEWS = [
  {
    id: "1",
    title: "افتتاح مشروع ماء الموصل بعد إعادة تأهيله",
    content: "أعلنت الجهات المحلية في نينوى افتتاح مشروع ماء الموصل بعد أشهر من إعادة التأهيل.\nالمشروع يخدم أكثر من مئة ألف مواطن في الجانب الأيمن من المدينة.\nويأتي ضمن خطة إعادة بناء البنية التحتية.",
    category: "نينوى",
    image_url: "https://images.example.com/mosul-water.jpg",
    created_at: "2026-11-27T09:00:00.000Z"
  },
  {
    id: "2",
    title: "فوز فريق نينوى في الدوري العراقي",
    content: "حقق فريق نينوى فوزاً مهماً على ملعبه أمام منافسه في الجولة الأخيرة من الدوري.",
    category: "رياضة",
    image_url: "",
    created_at: "2026-11-26T15:30:00.000Z"
  },
  {
    id: "3",
    title: "تطورات اقتصادية في أسواق الموصل",
    content: "شهدت أسواق الموصل حركة تجارية نشطة مع بدء موسم التسوق الجديد.",
    category: "اقتصاد",
    image_url: "",
    created_at: "2026-11-25T11:00:00.000Z"
  },
  {
    id: "4",
    title: "مهرجان ثقافي يحتفي بتراث نينوى",
    content: "انطلقت فعاليات مهرجان ثقافي في الموصل يحتفي بالتراث الموسيقي والحرفي للمدينة.",
    category: "ثقافة",
    image_url: "",
    created_at: "2026-11-24T08:15:00.000Z"
  },
  {
    id: "5",
    title: "جهود محلية لإعادة تأهيل الحدائق العامة",
    content: "تواصل الفرق البلدية أعمال إعادة تأهيل الحدائق العامة في أحياء نينوى.",
    category: "نينوى",
    image_url: "",
    created_at: "2026-11-23T12:45:00.000Z"
  }
];

const ADS_CONFIG = {
  version: 1,
  client: "ca-pub-1234567890123456",
  updatedAt: "2026-11-28T10:00:00.000Z",
  slots: {
    top: { enabled: true, paused: false, pausedUntil: null, slot: "1234567890", format: "auto" },
    between: { enabled: true, paused: false, pausedUntil: null, slot: "2234567890", format: "auto" },
    in_article: { enabled: true, paused: false, pausedUntil: null, slot: "3234567890", format: "auto" },
    bottom: { enabled: false, paused: false, pausedUntil: null, slot: "", format: "auto" }
  }
};

/* ------------------------------------------------------------------ */
/* قاعدة بيانات محاكاة داخل المتصفح                                    */
/* ------------------------------------------------------------------ */

function browserStub(data) {
  var store = {
    news: (data.news || []).map(function (row) { return JSON.parse(JSON.stringify(row)); }),
    adsRow: data.ads ? { id: "site", config: JSON.parse(JSON.stringify(data.ads)), updated_at: data.ads.updatedAt } : null,
    uploads: [],
    session: null,
    counter: 100
  };
  window.__STUB__ = store;

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function matches(row, filters) {
    return filters.every(function (filter) {
      var key = filter[0];
      var value = filter[1];
      var negate = false;
      if (key.indexOf(":neq") > -1) { key = key.slice(0, -4); negate = true; }
      var actual = row[key] === null || row[key] === undefined ? "" : String(row[key]);
      return negate ? actual !== String(value) : actual === String(value);
    });
  }

  function rowsFor(name) {
    if (!store[name]) store[name] = [];
    return store[name];
  }

  function makeQuery(name) {
    var st = { op: "select", filters: [], payload: null, order: null, limit: null, single: false };

    function run() {
      var list = rowsFor(name);

      if (name === "ad_settings") {
        if (st.op === "upsert") {
          store.adsRow = { id: "site", config: clone(st.payload.config), updated_at: st.payload.updated_at };
          return Promise.resolve({ data: clone(store.adsRow), error: null });
        }
        return Promise.resolve({ data: store.adsRow ? clone(store.adsRow) : null, error: null });
      }

      if (st.op === "insert") {
        var record = Object.assign({}, st.payload);
        if (record.id === undefined || record.id === null) {
          record.id = "gen-" + (++store.counter);
        }
        if (!record.created_at) record.created_at = new Date().toISOString();
        list.unshift(record);
        return Promise.resolve({ data: st.single ? clone(record) : [clone(record)], error: null });
      }

      if (st.op === "update") {
        var updated = list.filter(function (row) { return matches(row, st.filters); });
        updated.forEach(function (row) { Object.assign(row, st.payload); });
        return Promise.resolve({
          data: st.single ? (updated[0] ? clone(updated[0]) : null) : updated.map(clone),
          error: null
        });
      }

      if (st.op === "delete") {
        var removed = list.filter(function (row) { return matches(row, st.filters); });
        store[name] = list.filter(function (row) { return !matches(row, st.filters); });
        return Promise.resolve({ data: removed.map(clone), error: null });
      }

      var rows = list.filter(function (row) { return matches(row, st.filters); });

      if (st.order) {
        var column = st.order.column;
        var ascending = st.order.ascending !== false;
        rows = rows.slice().sort(function (a, b) {
          var left = String(a[column] === undefined ? "" : a[column]);
          var right = String(b[column] === undefined ? "" : b[column]);
          var diff = left < right ? -1 : left > right ? 1 : 0;
          return ascending ? diff : -diff;
        });
      }
      if (st.limit) rows = rows.slice(0, st.limit);

      return Promise.resolve({
        data: st.single ? (rows[0] ? clone(rows[0]) : null) : rows.map(clone),
        error: null
      });
    }

    var query = {};
    query.select = function () { return query; };
    query.insert = function (payload) { st.op = "insert"; st.payload = payload; return query; };
    query.update = function (payload) { st.op = "update"; st.payload = payload; return query; };
    query.delete = function () { st.op = "delete"; return query; };
    query.upsert = function (payload) { st.op = "upsert"; st.payload = payload; return query; };
    query.eq = function (column, value) { st.filters.push([column, value]); return query; };
    query.neq = function (column, value) { st.filters.push([column + ":neq", value]); return query; };
    query.order = function (column, options) {
      st.order = { column: column, ascending: !(options && options.ascending === false) };
      return query;
    };
    query.limit = function (n) { st.limit = n; return query; };
    query.single = function () { st.single = true; return run(); };
    query.maybeSingle = function () { st.single = true; return run(); };
    query.then = function (resolve, reject) { return run().then(resolve, reject); };

    return query;
  }

  var client = {
    from: makeQuery,
    storage: {
      from: function (bucket) {
        return {
          upload: function (objectPath, file) {
            store.uploads.push({ bucket: bucket, path: objectPath, name: file && file.name });
            return Promise.resolve({ data: { path: objectPath }, error: null });
          },
          getPublicUrl: function (objectPath) {
            return {
              data: {
                publicUrl: "https://stub.supabase.co/storage/v1/object/public/" + bucket + "/" + objectPath
              }
            };
          }
        };
      }
    },
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: store.session }, error: null }); },
      getUser: function () {
        return Promise.resolve({ data: { user: store.session ? store.session.user : null }, error: null });
      },
      signInWithPassword: function (credentials) {
        if (!credentials || credentials.password !== data.password) {
          return Promise.resolve({ data: null, error: { message: "Invalid login credentials" } });
        }
        store.session = { user: { id: "admin-1", email: credentials.email } };
        return Promise.resolve({ data: { user: store.session.user, session: store.session }, error: null });
      },
      signOut: function () {
        store.session = null;
        return Promise.resolve({ error: null });
      },
      onAuthStateChange: function () {
        return { data: { subscription: { unsubscribe: function () {} } } };
      }
    }
  };

  window.supabase = { createClient: function () { return client; } };
}

/* ------------------------------------------------------------------ */
/* أدوات الاختبار                                                      */
/* ------------------------------------------------------------------ */

const results = [];
function check(name, passed, detail) {
  results.push({ name: name, passed: Boolean(passed), detail: detail || "" });
}

function waitForServer(url, timeoutMs) {
  const deadline = Date.now() + (timeoutMs || 15000);
  return new Promise((resolve, reject) => {
    const attempt = () => {
      const request = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      request.on("error", () => {
        if (Date.now() > deadline) reject(new Error("الخادم لم يبدأ في الوقت المحدد"));
        else setTimeout(attempt, 200);
      });
      request.setTimeout(2000, () => request.destroy());
    };
    attempt();
  });
}

async function text(page, selector) {
  try {
    return (await page.textContent(selector, { timeout: 5000 })) || "";
  } catch (err) {
    return "";
  }
}

async function count(page, selector) {
  return page.locator(selector).count();
}

/* ------------------------------------------------------------------ */
/* التشغيل                                                             */
/* ------------------------------------------------------------------ */

async function main() {
  const root = path.join(__dirname, "..");
  const server = spawn(process.execPath, ["server.js"], {
    cwd: root,
    env: Object.assign({}, process.env, { PORT: String(PORT) }),
    stdio: "ignore"
  });

  let browser = null;

  try {
    await waitForServer(BASE + "/index.html");

    const { chromium } = require(PLAYWRIGHT);
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });

    // منع الشبكة الخارجية: مكتبة Supabase CDN، الخطوط، وإعلانات Google
    await context.route("**://cdn.jsdelivr.net/**", (route) => route.abort());
    await context.route("**://fonts.googleapis.com/**", (route) => route.abort());
    await context.route("**://fonts.gstatic.com/**", (route) => route.abort());
    await context.route("**://pagead2.googlesyndication.com/**", (route) => route.abort());
    await context.route("**://images.example.com/**", (route) => route.abort());

    await context.addInitScript(browserStub, {
      news: NEWS,
      ads: ADS_CONFIG,
      password: ADMIN_PASSWORD
    });

    /* ---------------- الصفحة الرئيسية ---------------- */
    const home = await context.newPage();
    const pageErrors = [];
    home.on("pageerror", (err) => pageErrors.push(String(err && err.message ? err.message : err)));
    await home.goto(BASE + "/index.html", { waitUntil: "domcontentloaded" });
    await home.waitForSelector("#newsGrid .card", { timeout: 10000 });

    check("الصفحة الرئيسية: لا أخطاء JavaScript", pageErrors.length === 0, pageErrors.join(" | "));
    check("الصفحة الرئيسية: عنوان الصفحة عربي", (await home.title()).indexOf("نبض نينوى") > -1);
    check("الصفحة الرئيسية: شريط التصنيفات مبني", (await count(home, "#catNav .chip")) >= 5);
    check("الصفحة الرئيسية: بطاقات الأخبار ظاهرة", (await count(home, "#newsGrid .card")) >= 2);
    check("الصفحة الرئيسية: عداد الأخبار يعرض العدد", (await text(home, "#newsCount")).indexOf("5") > -1);
    check(
      "الصفحة الرئيسية: الخبر الأبرز معروض",
      (await text(home, "#heroArea .hero-title")).indexOf("مشروع ماء الموصل") > -1
    );

    const htmlDir = await home.getAttribute("html", "dir");
    check("الصفحة الرئيسية: اتجاه الصفحة RTL", htmlDir === "rtl", "dir=" + htmlDir);

    /* التصنيفات */
    await home.click('#catNav .chip[data-cat="رياضة"]');
    await home.waitForTimeout(150);
    const sportsCards = await count(home, "#newsGrid .card");
    const sportsTitle = await text(home, "#listTitle");
    check("التصنيفات: تصفية قسم الرياضة", sportsCards === 1 && sportsTitle.indexOf("رياضة") > -1,
      "بطاقات=" + sportsCards + " عنوان=" + sportsTitle);

    await home.click('#catNav .chip[data-cat="الكل"]');
    await home.waitForTimeout(150);

    /* البحث */
    await home.fill("#searchInput", "اقتصادية");
    await home.waitForTimeout(450);
    const searchCards = await count(home, "#newsGrid .card");
    const searchTitle = await text(home, "#listTitle");
    check("البحث: تصفية النتائج", searchCards === 1 && searchTitle.indexOf("نتائج البحث") > -1,
      "بطاقات=" + searchCards + " عنوان=" + searchTitle);

    await home.fill("#searchInput", "");
    await home.waitForTimeout(450);

    /* مساحات الإعلانات */
    const topAd = await home.evaluate(() => {
      const box = document.getElementById("ad-top");
      if (!box) return { hidden: true, ins: 0 };
      return { hidden: box.hidden, ins: box.querySelectorAll("ins.adsbygoogle").length };
    });
    check("الإعلانات: مساحة أعلى الصفحة تُرسم عند اكتمال الإعداد", topAd.hidden === false && topAd.ins === 1,
      JSON.stringify(topAd));

    const bottomAd = await home.evaluate(() => {
      const box = document.getElementById("ad-bottom");
      return box ? { hidden: box.hidden, ins: box.querySelectorAll("ins.adsbygoogle").length } : null;
    });
    check("الإعلانات: المساحة المتوقفة لا تعرض شيئاً", bottomAd && bottomAd.hidden === true && bottomAd.ins === 0,
      JSON.stringify(bottomAd));

    const betweenAd = await home.evaluate(() => {
      const box = document.querySelector('#newsGrid .ad-slot[data-ad-slot="between"]');
      return box ? box.querySelectorAll("ins.adsbygoogle").length : -1;
    });
    check("الإعلانات: مساحة بين الأخبار تُرسم", betweenAd === 1, "ins=" + betweenAd);

    const inArticleAd = await home.evaluate(() => {
      const box = document.querySelector('#newsGrid .card-body .ad-slot[data-ad-slot="in_article"]');
      return box ? box.querySelectorAll("ins.adsbygoogle").length : -1;
    });
    check("الإعلانات: مساحة داخل الخبر تُرسم", inArticleAd === 1, "ins=" + inArticleAd);

    /* الهاتف */
    await home.setViewportSize({ width: 390, height: 844 });
    await home.waitForTimeout(250);
    const overflow = await home.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth
    }));
    check("التجاوب: لا يوجد تجاوز أفقي على 390px", overflow.scrollWidth <= overflow.innerWidth + 2,
      JSON.stringify(overflow));
    await home.setViewportSize({ width: 1280, height: 900 });

    /* ---------------- صفحة الخبر ---------------- */
    const article = await context.newPage();
    const articleErrors = [];
    article.on("pageerror", (err) => articleErrors.push(String(err && err.message ? err.message : err)));
    await article.goto(BASE + "/article.html?id=1", { waitUntil: "domcontentloaded" });
    await article.waitForSelector(".article-title", { timeout: 10000 });

    check("صفحة الخبر: لا أخطاء JavaScript", articleErrors.length === 0, articleErrors.join(" | "));
    check(
      "صفحة الخبر: العنوان والنص معروضان",
      (await text(article, ".article-title")).indexOf("مشروع ماء الموصل") > -1 &&
        (await count(article, ".article-body p")) >= 2
    );
    check("صفحة الخبر: مساحة «داخل الخبر» تُرسم",
      (await article.locator('.article-body .ad-slot[data-ad-slot="in_article"] ins.adsbygoogle').count()) === 1);
    check("صفحة الخبر: أخبار ذات صلة معروضة",
      (await count(article, "#relatedGrid .card")) >= 1);

    const missingArticle = await context.newPage();
    await missingArticle.goto(BASE + "/article.html?id=999", { waitUntil: "domcontentloaded" });
    await missingArticle.waitForSelector(".empty-state", { timeout: 10000 });
    check("صفحة الخبر: رسالة واضحة لخبر غير موجود",
      (await text(missingArticle, ".empty-state")).indexOf("غير متاح") > -1);

    /* ---------------- لوحة التحكم ---------------- */
    const admin = await context.newPage();
    const adminErrors = [];
    admin.on("pageerror", (err) => adminErrors.push(String(err && err.message ? err.message : err)));
    await admin.goto(BASE + "/admin.html", { waitUntil: "domcontentloaded" });
    await admin.waitForSelector("#loginView", { timeout: 10000 });
    await admin.waitForTimeout(300);

    check("لوحة التحكم: لا أخطاء JavaScript", adminErrors.length === 0, adminErrors.join(" | "));
    check("الأمان: لوحة التحكم مخفية قبل تسجيل الدخول",
      await admin.locator("#adminView").isHidden());

    /* كلمة مرور خاطئة */
    await admin.fill("#loginEmail", ADMIN_EMAIL);
    await admin.fill("#loginPassword", "wrong-password");
    await admin.click("#loginBtn");
    await admin.waitForTimeout(500);
    const loginErrorText = await text(admin, "#loginMsg");
    check("الأمان: رفض كلمة مرور خاطئة",
      loginErrorText.indexOf("غير صحيحة") > -1 && (await admin.locator("#adminView").isHidden()),
      loginErrorText);

    /* الدخول الصحيح */
    await admin.fill("#loginEmail", ADMIN_EMAIL);
    await admin.fill("#loginPassword", ADMIN_PASSWORD);
    await admin.click("#loginBtn");
    await admin.waitForSelector("#newsListWrap .news-row", { timeout: 10000 });

    check("الدخول: لوحة التحكم تظهر بعد المصادقة", await admin.locator("#adminView").isVisible());
    check("الدخول: بريد المدير معروض", (await text(admin, "#userEmail")).indexOf(ADMIN_EMAIL) > -1);
    check("الأخبار: القائمة الحالية محمّلة", (await count(admin, "#newsListWrap .news-row")) === NEWS.length);

    /* بحث اللوحة */
    await admin.fill("#newsSearch", "رياضة");
    await admin.waitForTimeout(250);
    check("الأخبار: بحث اللوحة يصفّي القائمة",
      (await count(admin, "#newsListWrap .news-row")) === 1);
    await admin.fill("#newsSearch", "");
    await admin.waitForTimeout(250);

    /* إضافة خبر مع صورة مرفوعة */
    await admin.click("#newNewsBtn");
    await admin.waitForSelector("#editor:not(.hidden)", { timeout: 5000 });
    check("المحرّر: يفتح لإضافة خبر جديد", (await text(admin, "#editorTitle")).indexOf("جديد") > -1);

    await admin.fill("#fTitle", "خبر اختباري جديد من لوحة التحكم");
    await admin.selectOption("#fCategory", "نينوى");
    await admin.fill("#fContent", "هذا نص تجريبي يُستخدم للتحقق من عمل لوحة التحكم في بيئة اختبار معزولة.");
    await admin.setInputFiles("#fImageFile", { name: "test.png", mimeType: "image/png", buffer: PNG });
    await admin.click("#saveNewsBtn");
    await admin.waitForSelector("#editor.hidden", { state: "attached", timeout: 10000 });
    await admin.waitForTimeout(600);

    const afterInsert = await admin.evaluate(() => {
      const rows = window.__STUB__.news;
      return {
        total: rows.length,
        first: rows[0],
        uploads: window.__STUB__.uploads.length
      };
    });
    check("الأخبار: إضافة خبر جديد", afterInsert.total === NEWS.length + 1 &&
      afterInsert.first.title === "خبر اختباري جديد من لوحة التحكم", JSON.stringify({ total: afterInsert.total }));
    check("الصور: رفع الصورة إلى حاوية news-images",
      afterInsert.uploads === 1 &&
        String(afterInsert.first.image_url).indexOf("/storage/v1/object/public/news-images/news/") > -1,
      String(afterInsert.first && afterInsert.first.image_url));

    /* تعديل الخبر */
    await admin.click('#newsListWrap .news-row[data-id="' + afterInsert.first.id + '"] [data-act="edit"]');
    await admin.waitForSelector("#editor:not(.hidden)", { timeout: 5000 });
    check("المحرّر: يعرض بيانات الخبر للتعديل",
      (await admin.inputValue("#fTitle")) === "خبر اختباري جديد من لوحة التحكم");

    await admin.fill("#fTitle", "خبر اختباري بعد التعديل");
    await admin.click("#saveNewsBtn");
    await admin.waitForSelector("#editor.hidden", { state: "attached", timeout: 10000 });
    await admin.waitForTimeout(600);

    const afterUpdate = await admin.evaluate((id) => {
      return window.__STUB__.news.filter(function (row) { return String(row.id) === String(id); })[0];
    }, afterInsert.first.id);
    check("الأخبار: تعديل خبر موجود", afterUpdate && afterUpdate.title === "خبر اختباري بعد التعديل",
      JSON.stringify(afterUpdate && afterUpdate.title));

    /* حذف الخبر */
    await admin.click('#newsListWrap .news-row[data-id="' + afterInsert.first.id + '"] [data-act="delete"]');
    await admin.waitForSelector("#confirmModal:not(.hidden)", { timeout: 5000 });
    check("الأخبار: تأكيد مطلوب قبل الحذف", (await text(admin, "#confirmText")).indexOf("نهائياً") > -1);
    await admin.click("#confirmOk");
    await admin.waitForTimeout(800);

    const afterDelete = await admin.evaluate((id) => {
      return {
        total: window.__STUB__.news.length,
        exists: window.__STUB__.news.some(function (row) { return String(row.id) === String(id); })
      };
    }, afterInsert.first.id);
    check("الأخبار: حذف الخبر بعد التأكيد", afterDelete.total === NEWS.length && afterDelete.exists === false,
      JSON.stringify(afterDelete));

    /* إدارة الإعلانات */
    await admin.click('.admin-nav-btn[data-tab="ads"]');
    await admin.waitForSelector("#panelAds:not(.hidden)", { timeout: 5000 });
    await admin.waitForSelector("#adsSlots .slot-card", { timeout: 5000 });

    check("الإعلانات: أربع مساحات في لوحة التحكم",
      (await count(admin, "#adsSlots .slot-card")) === 4);
    check("الإعلانات: معرّف الناشر محمّل من الإعدادات",
      (await admin.inputValue("#adsClient")) === ADS_CONFIG.client);
    check("الإعلانات: حالة «جاهز للعرض» تظهر للمساحة المكتملة",
      (await text(admin, '[data-slot="top"] .pill')).indexOf("جاهز") > -1);
    check("الإعلانات: حالة «متوقف» تظهر للمساحة المتوقفة",
      (await text(admin, '[data-slot="bottom"] .pill')).indexOf("متوقف") > -1);

    await admin.check('[data-slot="bottom"] [data-field="enabled"]');
    await admin.fill('[data-slot="bottom"] [data-field="slot"]', "9876543210");
    await admin.waitForTimeout(200);
    check("الإعلانات: الحالة تتحدث بعد التفعيل",
      (await text(admin, '[data-slot="bottom"] .pill')).indexOf("جاهز") > -1);

    await admin.click("#adsSaveBtn");
    await admin.waitForTimeout(900);

    const savedAds = await admin.evaluate(() => {
      const row = window.__STUB__.adsRow;
      return row ? { client: row.config.client, bottom: row.config.slots.bottom, top: row.config.slots.top } : null;
    });
    check("الإعلانات: حفظ الإعدادات في قاعدة البيانات",
      savedAds && savedAds.bottom.enabled === true && savedAds.bottom.slot === "9876543210",
      JSON.stringify(savedAds && savedAds.bottom));

    /* معرّف ناشر غير صالح يُرفض */
    await admin.fill("#adsClient", "pub-123");
    await admin.click("#adsSaveBtn");
    await admin.waitForTimeout(400);
    check("الإعلانات: رفض معرّف ناشر غير صالح",
      (await text(admin, "#adsClientMsg")).indexOf("غير صالح") > -1);

    /* ---------------- الخروج ---------------- */
    await admin.click("#logoutBtn");
    await admin.waitForTimeout(500);
    check("الأمان: تسجيل الخروج يعيد شاشة الدخول",
      (await admin.locator("#loginView").isVisible()) && (await admin.locator("#adminView").isHidden()));

    /* ---------------- صفحات الخادم ---------------- */
    const statuses = {};
    for (const route of ["/", "/index.html", "/article.html", "/admin.html", "/assets/styles.css",
      "/assets/admin.js", "/assets/ads.js", "/supabase/setup.sql", "/server.js"]) {
      const response = await home.request.get(BASE + route);
      statuses[route] = response.status();
    }
    check("الخادم: الصفحات والأصول تُخدم بنجاح",
      statuses["/"] === 200 && statuses["/index.html"] === 200 && statuses["/article.html"] === 200 &&
        statuses["/admin.html"] === 200 && statuses["/assets/styles.css"] === 200 &&
        statuses["/assets/admin.js"] === 200 && statuses["/assets/ads.js"] === 200,
      JSON.stringify(statuses));
    check("الأمان: الخادم لا يكشف ملفات الإعداد أو المصدر",
      statuses["/supabase/setup.sql"] === 404 && statuses["/server.js"] === 404,
      JSON.stringify({ sql: statuses["/supabase/setup.sql"], server: statuses["/server.js"] }));
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill("SIGTERM");
  }

  /* ---------------- التقرير ---------------- */
  const failed = results.filter((r) => !r.passed);
  results.forEach((r) => {
    console.log((r.passed ? "PASS" : "FAIL") + " — " + r.name + (r.detail ? "  [" + r.detail + "]" : ""));
  });
  console.log("\n" + (results.length - failed.length) + "/" + results.length + " فحصاً ناجحاً");

  if (failed.length) {
    console.error("\nفحوصات فاشلة:\n" + failed.map((r) => "- " + r.name).join("\n"));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("فشل الفحص:", err && err.stack ? err.stack : err);
  process.exit(1);
});
