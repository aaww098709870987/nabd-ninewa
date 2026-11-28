/*!
 * نبض نينوى — محرّك مساحات إعلانات Google AdSense
 * يُستخدم في الصفحة العامة وفي لوحة تحكم المدير.
 * القاعدة الأساسية: لا يُعرض أي إعلان قبل وجود معرّف ناشر ورقم وحدة إعلان صحيحين.
 */
(function (global) {
  "use strict";

  var TABLE = "ad_settings";
  var ROW_ID = "site";
  var STORAGE_KEY = "nabd_ads_config_v1";
  var SCRIPT_FLAG = "data-nabd-adsense";

  var SLOT_KEYS = ["top", "between", "in_article", "bottom"];

  var SLOT_LABELS = {
    top: "أعلى الصفحة",
    between: "بين الأخبار",
    in_article: "داخل الخبر",
    bottom: "أسفل الصفحة"
  };

  var SLOT_HINTS = {
    top: "يظهر أعلى الصفحة قبل عنوان آخر الأخبار.",
    between: "يظهر بين بطاقات الأخبار بعد الخبر الثاني.",
    in_article: "يظهر داخل أول خبر معروض في القائمة.",
    bottom: "يظهر بعد آخر خبر وقبل التذييل."
  };

  var FORMATS = ["auto", "horizontal", "rectangle", "vertical"];

  var CLIENT_RE = /^ca-pub-\d{16}$/i;
  var SLOT_ID_RE = /^\d{6,}$/;

  function trimString(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  function normalizeClient(value) {
    return trimString(value).toLowerCase();
  }

  function emptySlot() {
    return {
      enabled: false,
      paused: false,
      pausedUntil: null,
      slot: "",
      format: "auto"
    };
  }

  function defaultConfig() {
    var slots = {};
    SLOT_KEYS.forEach(function (key) {
      slots[key] = emptySlot();
    });
    return { version: 1, client: "", slots: slots, updatedAt: null };
  }

  function normalizeConfig(raw) {
    var config = defaultConfig();
    if (!raw || typeof raw !== "object") return config;

    config.client = normalizeClient(raw.client);
    if (raw.updatedAt) config.updatedAt = String(raw.updatedAt);

    if (raw.slots && typeof raw.slots === "object") {
      SLOT_KEYS.forEach(function (key) {
        var slot = raw.slots[key];
        if (!slot || typeof slot !== "object") return;
        config.slots[key] = {
          enabled: slot.enabled === true,
          paused: slot.paused === true,
          pausedUntil: trimString(slot.pausedUntil) || null,
          slot: trimString(slot.slot),
          format: FORMATS.indexOf(slot.format) >= 0 ? slot.format : "auto"
        };
      });
    }

    return config;
  }

  function isValidClient(value) {
    return CLIENT_RE.test(trimString(value));
  }

  function isValidSlotId(value) {
    return SLOT_ID_RE.test(trimString(value));
  }

  function isPausedNow(slotConfig, now) {
    if (!slotConfig || !slotConfig.paused) return false;
    if (!slotConfig.pausedUntil) return true;
    var until = Date.parse(slotConfig.pausedUntil);
    if (isNaN(until)) return true;
    return (typeof now === "number" ? now : Date.now()) < until;
  }

  /*
   * الحالات:
   * off        = المساحة متوقفة
   * paused     = مخفية مؤقتاً (مع استئناف تلقائي اختياري)
   * incomplete = مفعّلة لكن بيانات AdSense ناقصة، لذلك لا يظهر شيء
   * ready      = جاهزة لعرض إعلان AdSense حقيقي
   */
  function slotStatus(config, key, now) {
    var cfg = config || defaultConfig();
    var slot = cfg.slots && cfg.slots[key];
    if (!slot || !slot.enabled) return "off";
    if (isPausedNow(slot, now)) return "paused";
    if (!isValidClient(cfg.client) || !isValidSlotId(slot.slot)) return "incomplete";
    return "ready";
  }

  function parseAdSenseCode(text) {
    var out = { client: "", slot: "", format: "" };
    if (!text || typeof text !== "string") return out;

    var clientMatch = text.match(/data-ad-client\s*=\s*["']([^"']+)["']/i);
    if (clientMatch) out.client = normalizeClient(clientMatch[1]);
    if (!out.client) {
      var bareClient = text.match(/ca-pub-\d{16}/i);
      if (bareClient) out.client = normalizeClient(bareClient[0]);
    }

    var slotMatch = text.match(/data-ad-slot\s*=\s*["']([^"']+)["']/i);
    if (slotMatch) out.slot = trimString(slotMatch[1]);
    if (!out.slot) {
      var legacySlot = text.match(/google_ad_slot\s*=\s*["']([^"']+)["']/i);
      if (legacySlot) out.slot = trimString(legacySlot[1]);
    }

    var formatMatch = text.match(/data-ad-format\s*=\s*["']([^"']+)["']/i);
    if (formatMatch && FORMATS.indexOf(formatMatch[1]) >= 0) {
      out.format = formatMatch[1];
    }

    return out;
  }

  function readLocal() {
    try {
      var raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  function writeLocal(config) {
    try {
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
      return true;
    } catch (err) {
      return false;
    }
  }

  /*
   * ترتيب مصادر الإعدادات:
   * 1) جدول Supabase (يظهر لجميع الزوار)
   * 2) نسخة هذا المتصفح (معاينة محلية)
   * 3) إعدادات ثابتة اختيارية عبر window.NABD_ADS_CONFIG
   */
  function loadConfig(db) {
    var remoteError = null;
    var remoteRequest = Promise.resolve(null);

    if (db && typeof db.from === "function") {
      remoteRequest = Promise.resolve()
        .then(function () {
          return db.from(TABLE).select("config, updated_at").eq("id", ROW_ID).maybeSingle();
        })
        .then(function (res) {
          if (res && res.error) {
            remoteError = res.error;
            return null;
          }
          if (res && res.data && res.data.config) {
            var cfg = normalizeConfig(res.data.config);
            if (!cfg.updatedAt && res.data.updated_at) {
              cfg.updatedAt = res.data.updated_at;
            }
            return cfg;
          }
          return null;
        })
        .catch(function (err) {
          remoteError = err;
          return null;
        });
    }

    return remoteRequest.then(function (remoteConfig) {
      if (remoteConfig) {
        return { config: remoteConfig, source: "supabase", error: null };
      }

      /* احتياطي: إعدادات محفوظة على خادم الموقع — تعمل دون جدول في Supabase */
      return loadServerConfig(remoteError);
    });
  }

  function loadServerConfig(previousError) {
    if (typeof global.fetch !== "function") return Promise.resolve(null);

    return fetch("/api/ads", { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(function (res) {
        if (!res || !res.ok) return null;
        return res.json();
      })
      .then(function (data) {
        if (data && data.config && typeof data.config === "object") {
          return { config: normalizeConfig(data.config), source: "server", error: previousError || null };
        }
        return null;
      })
      .catch(function () {
        return null;
      })
      .then(function (result) {
        if (result) return result;

        var local = readLocal();
        if (local) {
          return { config: normalizeConfig(local), source: "local", error: previousError || null };
        }

        if (global.NABD_ADS_CONFIG) {
          return { config: normalizeConfig(global.NABD_ADS_CONFIG), source: "static", error: previousError || null };
        }

        return { config: defaultConfig(), source: "default", error: previousError || null };
      });
  }

  function saveServerConfig(cfg, token, previousError, localOk) {
    if (typeof global.fetch !== "function") {
      return Promise.resolve({ ok: localOk, source: "local", error: previousError || null });
    }

    var headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = "Bearer " + token;

    return fetch("/api/ads", {
      method: "PUT",
      headers: headers,
      body: JSON.stringify({ config: cfg })
    })
      .then(function (res) {
        if (!res || !res.ok) {
          return { ok: localOk, source: "local", error: previousError || { message: "server_save_failed" } };
        }
        return { ok: true, source: "server", error: null };
      })
      .catch(function (err) {
        return { ok: localOk, source: "local", error: previousError || err };
      });
  }

  /*
   * الحفظ: جدول Supabase أولاً (إن وُجد)، ثم خادم الموقع، ثم نسخة المتصفح.
   * هذا يجعل الإعلانات مشتركة بين الزوار حتى قبل تنفيذ ملف SQL.
   */
  function saveConfig(db, config, token) {
    var cfg = normalizeConfig(config);
    cfg.updatedAt = new Date().toISOString();
    var localOk = writeLocal(cfg);

    if (!db || typeof db.from !== "function") {
      return saveServerConfig(cfg, token, null, localOk);
    }

    return Promise.resolve()
      .then(function () {
        return db.from(TABLE).upsert(
          { id: ROW_ID, config: cfg, updated_at: cfg.updatedAt },
          { onConflict: "id" }
        );
      })
      .then(function (res) {
        if (res && res.error) {
          return saveServerConfig(cfg, token, res.error, localOk);
        }
        return { ok: true, source: "supabase", error: null };
      })
      .catch(function (err) {
        return saveServerConfig(cfg, token, err, localOk);
      });
  }

  var scriptState = { client: null, loading: false };

  function ensureAdSenseScript(client) {
    if (!isValidClient(client)) return;

    if (document.querySelector("script[" + SCRIPT_FLAG + "]")) return;
    if (scriptState.client === client && scriptState.loading) return;

    scriptState.client = client;
    scriptState.loading = true;

    var script = document.createElement("script");
    script.async = true;
    script.src =
      "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=" +
      encodeURIComponent(client);
    script.crossOrigin = "anonymous";
    script.setAttribute(SCRIPT_FLAG, "1");
    script.onload = function () {
      scriptState.loading = false;
    };
    script.onerror = function () {
      scriptState.loading = false;
    };
    document.head.appendChild(script);
  }

  function createSlotElement(key) {
    var el = document.createElement("div");
    el.className = "ad-slot";
    el.setAttribute("data-ad-slot", key);
    el.hidden = true;
    return el;
  }

  /*
   * يرسم المساحة فقط عندما تكون "ready".
   * في كل الحالات الأخرى تبقى الحاوية فارغة ومخفية تماماً،
   * فلا يظهر أي شكل إعلان تجريبي للزائر.
   */
  function renderSlot(container, key, config) {
    if (!container) return false;

    var cfg = config || defaultConfig();
    var status = slotStatus(cfg, key);

    container.innerHTML = "";
    container.hidden = true;
    container.classList.remove("ad-slot--ready");
    container.setAttribute("data-ad-status", status);

    if (status !== "ready") return false;

    var slot = cfg.slots[key];

    var label = document.createElement("span");
    label.className = "ad-slot__label";
    label.textContent = "إعلان";

    var ins = document.createElement("ins");
    ins.className = "adsbygoogle";
    ins.style.display = "block";
    ins.setAttribute("data-ad-client", cfg.client);
    ins.setAttribute("data-ad-slot", trimString(slot.slot));
    ins.setAttribute("data-ad-format", slot.format || "auto");
    ins.setAttribute("data-full-width-responsive", "true");

    container.appendChild(label);
    container.appendChild(ins);
    container.hidden = false;
    container.classList.add("ad-slot--ready");

    ensureAdSenseScript(cfg.client);

    try {
      (global.adsbygoogle = global.adsbygoogle || []).push({});
    } catch (err) {
      /* تبقى المساحة فارغة إذا فشل تحميل إعلان Google. */
    }

    return true;
  }

  global.NabdAds = {
    TABLE: TABLE,
    ROW_ID: ROW_ID,
    STORAGE_KEY: STORAGE_KEY,
    SLOT_KEYS: SLOT_KEYS,
    SLOT_LABELS: SLOT_LABELS,
    SLOT_HINTS: SLOT_HINTS,
    FORMATS: FORMATS,
    defaultConfig: defaultConfig,
    normalizeConfig: normalizeConfig,
    normalizeClient: normalizeClient,
    isValidClient: isValidClient,
    isValidSlotId: isValidSlotId,
    isPausedNow: isPausedNow,
    slotStatus: slotStatus,
    parseAdSenseCode: parseAdSenseCode,
    readLocal: readLocal,
    loadConfig: loadConfig,
    saveConfig: saveConfig,
    createSlotElement: createSlotElement,
    renderSlot: renderSlot
  };
})(window);
