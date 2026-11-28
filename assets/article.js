/*
 * نبض نينوى — صفحة تفاصيل الخبر.
 * تعرض الخبر الكامل، ومساحة «داخل الخبر»، والأخبار ذات الصلة.
 */
(function () {
  "use strict";

  var CFG = window.NABD_CONFIG || {};
  var TABLE = CFG.NEWS_TABLE || "news";
  var ALL = "الكل";

  var db = null;
  try {
    if (window.supabase && typeof window.supabase.createClient === "function" && CFG.SUPABASE_URL) {
      db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
    }
  } catch (err) {
    db = null;
  }

  var dom = {
    wrap: document.getElementById("articleWrap"),
    related: document.getElementById("relatedSection"),
    relatedGrid: document.getElementById("relatedGrid"),
    adTop: document.getElementById("ad-top"),
    adBottom: document.getElementById("ad-bottom"),
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("searchInput")
  };

  var adsConfig = null;
  var inArticleDone = false;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function formatDate(value) {
    if (!value) return "";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    try {
      return date.toLocaleDateString("ar", { year: "numeric", month: "long", day: "numeric" });
    } catch (err) {
      return date.toISOString().slice(0, 10);
    }
  }

  function articleUrl(id) {
    return "article.html?id=" + encodeURIComponent(String(id));
  }

  function normalizeCategory(value) {
    return String(value || "").trim() || "أخبار";
  }

  function getParam(name) {
    try {
      return new URLSearchParams(window.location.search).get(name);
    } catch (err) {
      return null;
    }
  }

  function readingTime(text) {
    var words = String(text || "").trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 180));
  }

  function showNotFound(message) {
    dom.wrap.innerHTML = "";
    var crumb = el("div", "breadcrumb");
    var home = el("a", null, "الرئيسية");
    home.href = "index.html";
    crumb.appendChild(home);
    crumb.appendChild(el("span", null, "/"));
    crumb.appendChild(el("span", null, "الخبر غير موجود"));
    dom.wrap.appendChild(crumb);

    dom.wrap.appendChild(el("h1", "article-title", "تعذر عرض الخبر"));
    var box = el("div", "empty-state");
    box.appendChild(el("strong", null, "الخبر غير متاح"));
    box.appendChild(el("span", null, message));
    dom.wrap.appendChild(box);

    var actions = el("div", "article-actions");
    var back = el("a", "btn btn-primary", "العودة إلى آخر الأخبار");
    back.href = "index.html";
    actions.appendChild(back);
    dom.wrap.appendChild(actions);
  }

  function renderArticle(item) {
    document.title = (item.title || "الخبر") + " — نبض نينوى";

    dom.wrap.innerHTML = "";

    var category = normalizeCategory(item.category);

    var crumb = el("div", "breadcrumb");
    var home = el("a", null, "الرئيسية");
    home.href = "index.html";
    crumb.appendChild(home);
    crumb.appendChild(el("span", null, "/"));

    var catLink = el("a", null, category);
    catLink.href = "index.html";
    crumb.appendChild(catLink);
    crumb.appendChild(el("span", null, "/"));
    crumb.appendChild(el("span", null, "تفاصيل الخبر"));
    dom.wrap.appendChild(crumb);

    dom.wrap.appendChild(el("span", "badge", category));
    dom.wrap.appendChild(el("h1", "article-title", item.title || "بدون عنوان"));

    var meta = el("div", "article-meta");
    meta.appendChild(el("span", null, "نُشر في " + (formatDate(item.created_at) || "—")));
    meta.appendChild(el("span", "dot"));
    meta.appendChild(el("span", null, "قراءة " + readingTime(item.content) + " دقيقة"));
    dom.wrap.appendChild(meta);

    if (item.image_url) {
      var figure = el("figure", "article-figure");
      var img = el("img");
      img.src = item.image_url;
      img.alt = item.title || "صورة الخبر";
      img.addEventListener("error", function () { figure.removeChild(img); });
      figure.appendChild(img);
      dom.wrap.appendChild(figure);
    }

    var body = el("div", "article-body");
    var paragraphs = String(item.content || "").replace(/\r\n/g, "\n").split(/\n+/).filter(function (line) {
      return line.trim().length > 0;
    });

    if (!paragraphs.length) {
      paragraphs = [""];
    }

    paragraphs.forEach(function (text, index) {
      body.appendChild(el("p", null, text.trim()));

      if (index === 0 && adsConfig && !inArticleDone) {
        var slot = window.NabdAds.createSlotElement("in_article");
        slot.classList.add("ad-slot--between");
        body.appendChild(slot);
        window.NabdAds.renderSlot(slot, "in_article", adsConfig);
        inArticleDone = true;
      }
    });

    dom.wrap.appendChild(body);

    var actions = el("div", "article-actions");
    var back = el("a", "btn btn-ghost", "→ العودة إلى آخر الأخبار");
    back.href = "index.html";
    actions.appendChild(back);

    var catBtn = el("a", "btn btn-primary", "المزيد من " + category);
    catBtn.href = "index.html";
    catBtn.addEventListener("click", function (event) {
      event.preventDefault();
      window.location.href = "index.html";
    });
    actions.appendChild(catBtn);
    dom.wrap.appendChild(actions);
  }

  function buildRelatedCard(item) {
    var card = el("article", "card");
    var link = el("a", "card-media");
    link.href = articleUrl(item.id);

    if (item.image_url) {
      var img = el("img");
      img.src = item.image_url;
      img.alt = item.title || "";
      img.loading = "lazy";
      link.appendChild(img);
    } else {
      link.style.display = "none";
    }
    card.appendChild(link);

    var body = el("div", "card-body");
    body.appendChild(el("span", "badge", normalizeCategory(item.category)));
    var title = el("a", "card-title", item.title || "بدون عنوان");
    title.href = articleUrl(item.id);
    body.appendChild(title);
    body.appendChild(el("div", "card-meta", formatDate(item.created_at) || "—"));
    card.appendChild(body);
    return card;
  }

  function renderRelated(items, current) {
    if (!items.length) return;

    dom.relatedGrid.innerHTML = "";
    items.slice(0, 3).forEach(function (item) {
      dom.relatedGrid.appendChild(buildRelatedCard(item));
    });
    dom.related.classList.remove("hidden");
  }

  function loadRelated(current) {
    return db.from(TABLE).select("*").order("created_at", { ascending: false }).limit(12)
      .then(function (res) {
        if (res.error || !Array.isArray(res.data)) return;
        var category = normalizeCategory(current.category);
        var related = res.data.filter(function (item) {
          return String(item.id) !== String(current.id) && normalizeCategory(item.category) === category;
        });
        if (related.length < 3) {
          res.data.forEach(function (item) {
            if (related.length >= 3) return;
            if (String(item.id) === String(current.id)) return;
            if (related.indexOf(item) !== -1) return;
            related.push(item);
          });
        }
        renderRelated(related, current);
      })
      .catch(function () { /* الأخبار ذات الصلة تحسين اختياري */ });
  }

  function loadAds() {
    if (!window.NabdAds) return Promise.resolve();
    return window.NabdAds.loadConfig(db).then(function (result) {
      adsConfig = result.config;
      window.NabdAds.renderSlot(dom.adTop, "top", adsConfig);
      window.NabdAds.renderSlot(dom.adBottom, "bottom", adsConfig);
    });
  }

  function loadArticle() {
    var id = getParam("id");

    if (!id) {
      showNotFound("لم يتم تحديد رقم الخبر في الرابط.");
      return Promise.resolve();
    }

    if (!db) {
      showNotFound("تعذر الاتصال بقاعدة البيانات. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.");
      return Promise.resolve();
    }

    return db.from(TABLE).select("*").eq("id", id).maybeSingle()
      .then(function (res) {
        if (res.error) {
          console.error(res.error);
          showNotFound("تعذر تحميل الخبر من قاعدة البيانات. حاول مرة أخرى بعد قليل.");
          return;
        }
        if (!res.data) {
          showNotFound("قد يكون الخبر قد حُذف أو أن الرابط غير صحيح.");
          return;
        }

        renderArticle(res.data);
        return loadRelated(res.data);
      })
      .catch(function (err) {
        console.error(err);
        showNotFound("تعذر تحميل الخبر. تحقق من اتصال الإنترنت ثم أعد المحاولة.");
      });
  }

  (function init() {
    var now = new Date();
    try {
      document.getElementById("todayDate").textContent = now.toLocaleDateString("ar", {
        weekday: "long", year: "numeric", month: "long", day: "numeric"
      });
    } catch (err) {
      document.getElementById("todayDate").textContent = now.toISOString().slice(0, 10);
    }
    document.getElementById("yearNow").textContent = String(now.getFullYear());

    dom.searchForm.addEventListener("submit", function (event) {
      event.preventDefault();
      var q = dom.searchInput.value.trim();
      window.location.href = q ? "index.html?q=" + encodeURIComponent(q) : "index.html";
    });

    loadAds().then(loadArticle);
  })();
})();
