/*
 * نبض نينوى — منطق الصفحة العامة (الرئيسية).
 * يعتمد على: assets/config.js، assets/ads.js، مكتبة Supabase.
 */
(function () {
  "use strict";

  var CFG = window.NABD_CONFIG || {};
  var TABLE = CFG.NEWS_TABLE || "news";
  var PAGE_SIZE = CFG.PAGE_SIZE || 9;
  var CATEGORIES = Array.isArray(CFG.CATEGORIES) ? CFG.CATEGORIES.slice() : [];
  var ALL = "الكل";

  var db = null;
  try {
    if (window.supabase && typeof window.supabase.createClient === "function" && CFG.SUPABASE_URL) {
      db = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
    }
  } catch (err) {
    db = null;
  }

  var state = {
    news: [],
    category: ALL,
    query: "",
    limit: PAGE_SIZE,
    adsConfig: null,
    adsUsed: { between: false, in_article: false }
  };

  var dom = {
    grid: document.getElementById("newsGrid"),
    hero: document.getElementById("heroArea"),
    catNav: document.getElementById("catNav"),
    sideCats: document.getElementById("sideCats"),
    footerCats: document.getElementById("footerCats"),
    rankList: document.getElementById("rankList"),
    empty: document.getElementById("emptyState"),
    emptyHint: document.getElementById("emptyHint"),
    count: document.getElementById("newsCount"),
    listTitle: document.getElementById("listTitle"),
    loadMoreWrap: document.getElementById("loadMoreWrap"),
    loadMoreBtn: document.getElementById("loadMoreBtn"),
    searchForm: document.getElementById("searchForm"),
    searchInput: document.getElementById("searchInput"),
    tickerText: document.getElementById("tickerText"),
    adTop: document.getElementById("ad-top"),
    adBottom: document.getElementById("ad-bottom")
  };

  /* ---------- أدوات مساعدة ---------- */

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

  function excerpt(text, max) {
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    return clean.slice(0, max).replace(/\s+\S*$/, "") + "…";
  }

  function articleUrl(id) {
    return "article.html?id=" + encodeURIComponent(String(id));
  }

  function normalizeCategory(value) {
    var text = String(value || "").trim();
    return text || "أخبار";
  }

  /* ---------- بناء العناصر ---------- */

  function buildCard(item) {
    var card = el("article", "card");
    var category = normalizeCategory(item.category);

    if (item.image_url) {
      var media = el("a", "card-media");
      media.href = articleUrl(item.id);
      var img = el("img");
      img.src = item.image_url;
      img.alt = item.title || "صورة الخبر";
      img.loading = "lazy";
      img.addEventListener("error", function () { media.removeChild(img); });
      media.appendChild(img);
      media.appendChild(el("span", "badge badge-light", category));
      card.appendChild(media);
    }

    var body = el("div", "card-body");

    if (!item.image_url) {
      body.appendChild(el("span", "badge", category));
    }

    var titleLink = el("a", "card-title", item.title || "بدون عنوان");
    titleLink.href = articleUrl(item.id);
    body.appendChild(titleLink);

    var text = excerpt(item.content, 150);
    if (text) body.appendChild(el("p", "card-excerpt", text));

    var meta = el("div", "card-meta");
    meta.appendChild(el("span", null, formatDate(item.created_at) || "—"));
    meta.appendChild(el("span", "dot"));
    var read = el("a", null, "اقرأ الخبر");
    read.href = articleUrl(item.id);
    meta.appendChild(read);
    body.appendChild(meta);

    card.appendChild(body);
    return card;
  }

  function buildHero(filtered) {
    dom.hero.innerHTML = "";

    var lead = filtered[0];
    var side = filtered.slice(1, 3);

    var main = el("a", "hero-card");
    main.href = articleUrl(lead.id);

    if (lead.image_url) {
      var img = el("img");
      img.src = lead.image_url;
      img.alt = lead.title || "صورة الخبر";
      main.appendChild(img);
    }

    var body = el("div", "hero-body");
    body.appendChild(el("span", "badge badge-light", normalizeCategory(lead.category)));
    body.appendChild(el("h2", "hero-title", lead.title || "بدون عنوان"));
    var leadText = excerpt(lead.content, 180);
    if (leadText) body.appendChild(el("p", "hero-excerpt", leadText));
    main.appendChild(body);
    dom.hero.appendChild(main);

    if (side.length) {
      var sideBox = el("div", "hero-side");
      side.forEach(function (item) {
        var mini = el("a", "hero-mini");
        mini.href = articleUrl(item.id);

        var thumb = el("div", "card-media");
        if (item.image_url) {
          var miniImg = el("img");
          miniImg.src = item.image_url;
          miniImg.alt = item.title || "";
          miniImg.loading = "lazy";
          thumb.appendChild(miniImg);
        } else {
          thumb.style.minHeight = "88px";
          thumb.style.borderRadius = "10px";
        }
        mini.appendChild(thumb);

        var miniBody = el("div", "hero-mini-body");
        miniBody.appendChild(el("h3", "hero-mini-title", item.title || "بدون عنوان"));
        miniBody.appendChild(el("span", "hero-mini-meta", formatDate(item.created_at) || "—"));
        mini.appendChild(miniBody);

        sideBox.appendChild(mini);
      });
      dom.hero.appendChild(sideBox);
    }

    dom.hero.classList.remove("hidden");
  }

  function buildChips() {
    var seen = {};
    var list = [ALL].concat(CATEGORIES);

    state.news.forEach(function (item) {
      var cat = normalizeCategory(item.category);
      if (list.indexOf(cat) === -1 && !seen[cat]) {
        seen[cat] = true;
        list.push(cat);
      }
    });

    dom.catNav.innerHTML = "";
    list.forEach(function (name) {
      var chip = el("button", "chip" + (name === state.category ? " active" : ""), name);
      chip.type = "button";
      chip.setAttribute("data-cat", name);
      chip.addEventListener("click", function () { selectCategory(name); });
      dom.catNav.appendChild(chip);
    });

    dom.sideCats.innerHTML = "";
    list.forEach(function (name) {
      if (name === ALL) return;
      var pill = el("a", "cat-pill", name);
      pill.href = "#";
      pill.addEventListener("click", function (event) {
        event.preventDefault();
        selectCategory(name);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      dom.sideCats.appendChild(pill);
    });

    dom.footerCats.innerHTML = "";
    list.slice(0, 6).forEach(function (name) {
      if (name === ALL) return;
      var link = el("a", null, name);
      link.href = "#";
      link.addEventListener("click", function (event) {
        event.preventDefault();
        selectCategory(name);
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
      dom.footerCats.appendChild(link);
    });
  }

  function buildRankList() {
    dom.rankList.innerHTML = "";
    state.news.slice(0, 5).forEach(function (item, index) {
      var li = el("li", "rank-item");
      li.appendChild(el("span", "rank-num", String(index + 1)));
      var link = el("a", "rank-link", item.title || "بدون عنوان");
      link.href = articleUrl(item.id);
      li.appendChild(link);
      dom.rankList.appendChild(li);
    });
  }

  function updateTicker() {
    var latest = state.news[0];
    if (latest && latest.title) {
      dom.tickerText.textContent = latest.title;
    }
  }

  /* ---------- التصفية والعرض ---------- */

  function filteredNews() {
    var q = state.query.trim().toLowerCase();

    return state.news.filter(function (item) {
      var category = normalizeCategory(item.category);
      var catMatch = state.category === ALL || category === state.category;
      if (!catMatch) return false;
      if (!q) return true;
      var title = String(item.title || "").toLowerCase();
      var content = String(item.content || "").toLowerCase();
      return title.indexOf(q) !== -1 || content.indexOf(q) !== -1;
    });
  }

  function render() {
    var filtered = filteredNews();
    var useHero = state.category === ALL && !state.query.trim() && filtered.length >= 3;

    dom.grid.innerHTML = "";
    state.adsUsed = { between: false, in_article: false };

    if (useHero) {
      buildHero(filtered);
    } else {
      dom.hero.innerHTML = "";
      dom.hero.classList.add("hidden");
    }

    var gridItems = useHero ? filtered.slice(3) : filtered;
    var visible = gridItems.slice(0, state.limit);

    visible.forEach(function (item, index) {
      var card = buildCard(item);

      if (index === 0 && state.adsConfig && !state.adsUsed.in_article) {
        var inArticle = window.NabdAds.createSlotElement("in_article");
        inArticle.classList.add("ad-slot--between");
        card.querySelector(".card-body").appendChild(inArticle);
        window.NabdAds.renderSlot(inArticle, "in_article", state.adsConfig);
        state.adsUsed.in_article = true;
      }

      dom.grid.appendChild(card);

      if (index === 1 && state.adsConfig && !state.adsUsed.between) {
        var between = window.NabdAds.createSlotElement("between");
        between.classList.add("ad-slot--between");
        dom.grid.appendChild(between);
        window.NabdAds.renderSlot(between, "between", state.adsConfig);
        state.adsUsed.between = true;
      }
    });

    var isEmpty = visible.length === 0;
    dom.empty.classList.toggle("hidden", !isEmpty);
    if (isEmpty) {
      dom.emptyHint.textContent = state.query.trim()
        ? "لا توجد نتائج مطابقة لبحثك. جرّب كلمات أخرى أو اختر تصنيفاً مختلفاً."
        : "لم يُنشر أي خبر في هذا القسم بعد.";
    }

    dom.count.textContent = filtered.length
      ? filtered.length + " خبر"
      : "";

    dom.listTitle.textContent = state.query.trim()
      ? "نتائج البحث"
      : (state.category === ALL ? "آخر الأخبار" : "أخبار " + state.category);

    var remaining = gridItems.length - visible.length;
    dom.loadMoreWrap.hidden = remaining <= 0;
    if (remaining > 0) {
      dom.loadMoreBtn.textContent = "عرض المزيد (" + remaining + ")";
    }
  }

  function selectCategory(name) {
    state.category = name;
    state.limit = PAGE_SIZE;
    Array.prototype.forEach.call(dom.catNav.children, function (chip) {
      chip.classList.toggle("active", chip.getAttribute("data-cat") === name);
    });
    render();
  }

  /* ---------- تحميل البيانات ---------- */

  function showError(message) {
    dom.grid.innerHTML = "";
    dom.hero.classList.add("hidden");
    dom.empty.classList.remove("hidden");
    dom.emptyHint.textContent = message;
    dom.count.textContent = "";
    dom.loadMoreWrap.hidden = true;
  }

  function loadNews() {
    if (!db) {
      showError("تعذر الاتصال بقاعدة البيانات. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.");
      return Promise.resolve();
    }

    return db.from(TABLE).select("*").order("created_at", { ascending: false })
      .then(function (res) {
        if (res.error) {
          console.error(res.error);
          showError("تعذر تحميل الأخبار من قاعدة البيانات. تحقق من إعدادات Supabase.");
          return;
        }
        state.news = Array.isArray(res.data) ? res.data : [];
        buildChips();
        buildRankList();
        updateTicker();
        render();
      })
      .catch(function (err) {
        console.error(err);
        showError("تعذر تحميل الأخبار. تحقق من اتصال الإنترنت ثم أعد المحاولة.");
      });
  }

  function loadAds() {
    if (!window.NabdAds) return Promise.resolve();

    return window.NabdAds.loadConfig(db).then(function (result) {
      state.adsConfig = result.config;
      window.NabdAds.renderSlot(dom.adTop, "top", state.adsConfig);
      window.NabdAds.renderSlot(dom.adBottom, "bottom", state.adsConfig);
      render();
    });
  }

  /* ---------- الأحداث ---------- */

  var searchTimer = null;

  dom.searchInput.addEventListener("input", function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(function () {
      state.query = dom.searchInput.value;
      state.limit = PAGE_SIZE;
      render();
    }, 180);
  });

  dom.searchForm.addEventListener("submit", function (event) {
    event.preventDefault();
    state.query = dom.searchInput.value;
    state.limit = PAGE_SIZE;
    render();
  });

  dom.loadMoreBtn.addEventListener("click", function () {
    state.limit += PAGE_SIZE;
    render();
  });

  /* ---------- التهيئة ---------- */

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

    buildChips();
    loadNews().then(loadAds);
  })();
})();
