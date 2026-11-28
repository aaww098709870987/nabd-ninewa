/*
 * فحص انحدار لنظام إعلانات نبض نينوى.
 * يتحقق من: عدم ظهور أي إعلان قبل إعداد صالح، ظهور المساحات الأربع في مواضعها،
 * الإخفاء المؤقت والاستئناف التلقائي، والتجاوب على شاشة 390px.
 *
 * التشغيل: node tests/ads-render-check.cjs
 * ملاحظة: تُعوّض بيانات Supabase ببيانات اختبار محلية فقط لثبات الفحص.
 */
"use strict";

const path = require("path");
const { spawn } = require("child_process");
const { chromium } = require("/opt/appjet/browser/node_modules/playwright");

const PORT = 4183;
const BASE = "http://127.0.0.1:" + PORT;
const ROOT = path.resolve(__dirname, "..");
const STORAGE_KEY = "nabd_ads_config_v1";
const CLIENT = "ca-pub-1234567890123456";

const NEWS = [
  { id: 1, title: "خبر أول عن نينوى", content: "تفاصيل الخبر الأول", category: "نينوى", created_at: "2026-11-01T10:00:00Z" },
  { id: 2, title: "خبر ثانٍ عن الموصل", content: "تفاصيل الخبر الثاني", category: "الموصل", created_at: "2026-11-02T10:00:00Z" },
  { id: 3, title: "خبر ثالث عن العراق", content: "تفاصيل الخبر الثالث", category: "العراق", created_at: "2026-11-03T10:00:00Z" }
];

const DB_STUB = `(() => {
  const NEWS = ${JSON.stringify(NEWS)};
  function makeClient() {
    return {
      from(table) {
        const api = {
          select() { return api; },
          eq() { return api; },
          order() { return Promise.resolve({ data: table === "news" ? NEWS : [], error: null }); },
          maybeSingle() { return Promise.resolve({ data: null, error: null }); },
          upsert() { return Promise.resolve({ data: null, error: null }); }
        };
        return api;
      },
      auth: {
        getSession() { return Promise.resolve({ data: { session: null } }); },
        signInWithPassword() { return Promise.resolve({ error: { message: "invalid login credentials" } }); },
        signOut() { return Promise.resolve({}); },
        onAuthStateChange() {}
      }
    };
  }
  window.supabase = { createClient: makeClient };
})();`;

const results = [];
let failures = 0;

function check(name, condition, detail) {
  results.push({ name, ok: !!condition, detail });
  if (!condition) failures++;
  console.log((condition ? "PASS  " : "FAIL  ") + name + (condition || detail === undefined ? "" : "  ← " + JSON.stringify(detail)));
}

function baseSlot(slotId, format) {
  return { enabled: true, paused: false, pausedUntil: null, slot: slotId, format: format || "auto" };
}

function makeConfig(overrides) {
  const slots = {
    top: baseSlot("1234567890", "auto"),
    between: baseSlot("2222222222", "horizontal"),
    in_article: baseSlot("3333333333", "rectangle"),
    bottom: baseSlot("4444444444", "vertical")
  };
  const o = overrides || {};
  if (o.slots) {
    Object.keys(o.slots).forEach((key) => {
      slots[key] = Object.assign({}, slots[key], o.slots[key]);
    });
  }
  return {
    version: 1,
    client: o.client === undefined ? CLIENT : o.client,
    updatedAt: "2026-11-28T10:00:00.000Z",
    slots
  };
}

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(BASE + "/index.html");
      if (res.ok) return;
    } catch (err) {
      /* الخادم لم يجهز بعد */
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("تعذر تشغيل خادم الفحص المحلي");
}

async function openPage(browser, options) {
  const context = await browser.newContext({ viewport: options.viewport || { width: 1280, height: 900 } });
  await context.addInitScript(DB_STUB);

  if (options.config) {
    const payload = JSON.stringify(options.config);
    await context.addInitScript("localStorage.setItem(" + JSON.stringify(STORAGE_KEY) + ", " + JSON.stringify(payload) + ");");
  } else {
    await context.addInitScript("localStorage.removeItem(" + JSON.stringify(STORAGE_KEY) + ");");
  }

  await context.route("https://cdn.jsdelivr.net/**", (route) => route.abort());

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));

  await page.goto(BASE + (options.url || "/index.html"), { waitUntil: "load" });
  await page.waitForFunction(() => document.querySelectorAll("#news .card").length >= 3, null, { timeout: 15000 });
  await page.waitForTimeout(250);

  return { context, page, errors };
}

(async () => {
  const server = spawn("python3", ["-m", "http.server", String(PORT), "--bind", "127.0.0.1"], {
    cwd: ROOT,
    stdio: "ignore"
  });

  let browser = null;

  try {
    await waitForServer();
    browser = await chromium.launch({ args: ["--no-sandbox"] });

    /* ---------- 1) الوضع الافتراضي: لا إعلان على الإطلاق ---------- */
    {
      const { context, page, errors } = await openPage(browser, {});
      const state = await page.evaluate(() => ({
        visibleSlots: Array.from(document.querySelectorAll(".ad-slot")).filter((el) => !el.hidden).length,
        adsenseUnits: document.querySelectorAll("ins.adsbygoogle").length,
        topStatus: document.getElementById("ad-top").getAttribute("data-ad-status"),
        cards: document.querySelectorAll("#news .card").length,
        text: document.body.innerText
      }));

      check("1.1 لا تظهر أي مساحة إعلانية قبل إعداد AdSense", state.visibleSlots === 0, state.visibleSlots);
      check("1.2 لا توجد وحدة AdSense في الصفحة قبل الإعداد", state.adsenseUnits === 0, state.adsenseUnits);
      check("1.3 المساحة العلوية بحالة off", state.topStatus === "off", state.topStatus);
      check("1.4 الأخبار الحالية تُعرض كما هي", state.cards === 3, state.cards);
      check("1.5 لا يوجد نص إعلان تجريبي", !/إعلان تجريبي|مساحة تجريبية/.test(state.text));
      check("1.6 لا أخطاء JavaScript في الصفحة", errors.length === 0, errors);
      await context.close();
    }

    /* ---------- 2) إعداد صالح: المساحات الأربع في مواضعها ---------- */
    {
      const { context, page, errors } = await openPage(browser, { config: makeConfig() });
      const state = await page.evaluate(() => {
        const slots = Array.from(document.querySelectorAll(".ad-slot"));
        const visible = slots.filter((el) => !el.hidden);
        const units = visible.map((el) => {
          const ins = el.querySelector("ins.adsbygoogle");
          return {
            key: el.getAttribute("data-ad-slot"),
            status: el.getAttribute("data-ad-status"),
            client: ins && ins.getAttribute("data-ad-client"),
            slotId: ins && ins.getAttribute("data-ad-slot"),
            format: ins && ins.getAttribute("data-ad-format"),
            responsive: ins && ins.getAttribute("data-full-width-responsive"),
            label: el.querySelector(".ad-slot__label") && el.querySelector(".ad-slot__label").textContent
          };
        });

        const cards = Array.from(document.querySelectorAll("#news .card"));
        const betweenEl = document.querySelector('#news > .ad-slot[data-ad-slot="between"]');
        const mainSlots = Array.from(document.querySelectorAll("main .ad-slot"));

        return {
          count: visible.length,
          units,
          inArticleInsideFirstCard: !!(cards[0] && cards[0].querySelector('.ad-slot[data-ad-slot="in_article"]')),
          betweenAfterSecondCard: !!(
            betweenEl &&
            betweenEl.previousElementSibling &&
            betweenEl.previousElementSibling.classList.contains("card") &&
            betweenEl.nextElementSibling &&
            betweenEl.nextElementSibling.classList.contains("card")
          ),
          topIsFirstInMain: mainSlots[0] === document.getElementById("ad-top"),
          bottomIsLastInMain: mainSlots[mainSlots.length - 1] === document.getElementById("ad-bottom"),
          order: Array.from(document.querySelectorAll("#news > *")).map((el) =>
            el.classList.contains("ad-slot") ? "AD:" + el.getAttribute("data-ad-slot") : "CARD"
          )
        };
      });

      check("2.1 تظهر المساحات الأربع عند اكتمال الإعداد", state.count === 4, state.count);
      check("2.2 كل وحدة تحمل معرّف الناشر الصحيح", state.units.every((u) => u.client === CLIENT), state.units.map((u) => u.client));
      check(
        "2.3 أرقام وحدات الإعلان مطابقة للإعدادات",
        JSON.stringify(state.units.map((u) => u.slotId).sort()) ===
          JSON.stringify(["1234567890", "2222222222", "3333333333", "4444444444"].sort()),
        state.units.map((u) => u.slotId)
      );
      check("2.4 جميع الوحدات متجاوبة بالكامل", state.units.every((u) => u.responsive === "true"));
      check("2.5 حالة العرض ready لكل مساحة", state.units.every((u) => u.status === "ready"));
      check("2.6 وسم الإعلان ظاهر", state.units.every((u) => u.label === "إعلان"));
      check("2.7 مساحة «داخل الخبر» داخل أول خبر", state.inArticleInsideFirstCard);
      check("2.8 مساحة «بين الأخبار» بعد الخبر الثاني", state.betweenAfterSecondCard, state.order);
      check("2.9 مساحة أعلى الصفحة في أول الصفحة", state.topIsFirstInMain);
      check("2.10 مساحة أسفل الصفحة في آخر الصفحة", state.bottomIsLastInMain);
      check("2.11 ترتيب الأخبار لم يتغير والمساحة بعد الخبر الثاني", state.order.join(",") === "CARD,CARD,AD:between,CARD", state.order);
      check("2.12 لا أخطاء JavaScript", errors.length === 0, errors);
      await context.close();
    }

    /* ---------- 3) بيانات ناقصة: لا يظهر شيء ---------- */
    {
      const badSlot = await openPage(browser, { config: makeConfig({ slots: { top: { slot: "12" } } }) });
      const slotState = await badSlot.page.evaluate(() => ({
        visible: Array.from(document.querySelectorAll(".ad-slot")).filter((el) => !el.hidden).length,
        topHidden: document.getElementById("ad-top").hidden,
        topStatus: document.getElementById("ad-top").getAttribute("data-ad-status"),
        topUnits: document.querySelectorAll("#ad-top ins.adsbygoogle").length
      }));
      check(
        "3.1 رقم وحدة غير صالح يعطّل مساحته فقط ولا يعرض إعلاناً فيها",
        slotState.topHidden && slotState.topUnits === 0 && slotState.visible === 3,
        slotState
      );
      check("3.2 حالة المساحة incomplete", slotState.topStatus === "incomplete", slotState.topStatus);
      await badSlot.context.close();

      const badClient = await openPage(browser, { config: makeConfig({ client: "ca-pub-123" }) });
      const clientState = await badClient.page.evaluate(() => ({
        visible: Array.from(document.querySelectorAll(".ad-slot")).filter((el) => !el.hidden).length,
        units: document.querySelectorAll("ins.adsbygoogle").length
      }));
      check("3.3 معرّف ناشر غير صالح يمنع كل الإعلانات", clientState.visible === 0 && clientState.units === 0, clientState);
      await badClient.context.close();
    }

    /* ---------- 4) الإخفاء المؤقت والاستئناف التلقائي ---------- */
    {
      const { context, page } = await openPage(browser, {
        config: makeConfig({
          slots: {
            top: { paused: true, pausedUntil: "2099-01-01T00:00:00.000Z" },
            bottom: { paused: true, pausedUntil: "2020-01-01T00:00:00.000Z" }
          }
        })
      });
      const state = await page.evaluate(() => ({
        topHidden: document.getElementById("ad-top").hidden,
        topStatus: document.getElementById("ad-top").getAttribute("data-ad-status"),
        bottomVisible: !document.getElementById("ad-bottom").hidden,
        bottomStatus: document.getElementById("ad-bottom").getAttribute("data-ad-status"),
        visible: Array.from(document.querySelectorAll(".ad-slot")).filter((el) => !el.hidden).length
      }));
      check("4.1 المساحة المخفية مؤقتاً لا تظهر", state.topHidden && state.topStatus === "paused", state);
      check("4.2 المساحة تعود تلقائياً بعد انتهاء مدة الإخفاء", state.bottomVisible && state.bottomStatus === "ready", state);
      check("4.3 عدد المساحات الظاهرة صحيح", state.visible === 3, state.visible);
      await context.close();
    }

    /* ---------- 5) التجاوب على الهاتف 390px ---------- */
    {
      const { context, page } = await openPage(browser, { config: makeConfig(), viewport: { width: 390, height: 844 } });
      const state = await page.evaluate(() => {
        const widths = Array.from(document.querySelectorAll(".ad-slot"))
          .filter((el) => !el.hidden)
          .map((el) => Math.round(el.getBoundingClientRect().width));
        return {
          widths,
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        };
      });
      check("5.1 كل المساحات تظهر على الهاتف", state.widths.length === 4, state.widths);
      check("5.2 لا تجاوز أفقي للشاشة", state.scrollWidth <= state.innerWidth + 1, state);
      check("5.3 عرض كل مساحة داخل الشاشة", state.widths.every((w) => w > 0 && w <= 390), state.widths);
      await context.close();
    }

    /* ---------- 6) لوحة التحكم محمية ---------- */
    {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.addInitScript(DB_STUB);
      await context.route("https://cdn.jsdelivr.net/**", (route) => route.abort());
      const page = await context.newPage();
      await page.goto(BASE + "/admin.html", { waitUntil: "load" });
      await page.waitForSelector("#loginForm", { timeout: 10000 });

      const state = await page.evaluate(() => ({
        loginVisible: !document.getElementById("loginView").hidden,
        adminHidden: document.getElementById("adminView").hidden,
        hasLoginInputs: !!document.getElementById("loginEmail") && !!document.getElementById("loginPassword"),
        title: document.querySelector("#loginView h1") && document.querySelector("#loginView h1").textContent
      }));

      check("6.1 لوحة التحكم تطلب تسجيل الدخول أولاً", state.loginVisible && state.adminHidden, state);
      check("6.2 حقول الدخول موجودة", state.hasLoginInputs);
      check("6.3 عنوان صفحة الدخول صحيح", /تسجيل دخول المدير/.test(state.title || ""), state.title);
      await context.close();
    }

    console.log("\n" + (failures === 0 ? "نجحت جميع الفحوص" : "فشل " + failures + " فحصاً") + " (" + results.length + " فحصاً)");
  } catch (err) {
    console.error("خطأ في تشغيل الفحص:", err);
    failures++;
  } finally {
    if (browser) await browser.close();
    server.kill("SIGTERM");
  }

  process.exit(failures === 0 ? 0 : 1);
})();
