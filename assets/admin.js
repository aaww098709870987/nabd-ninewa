/*
 * نبض نينوى — لوحة تحكم المدير.
 * تسجيل دخول آمن عبر Supabase Auth + إدارة الأخبار والصور + إدارة الإعلانات.
 */
(function () {
  "use strict";

  var CFG = window.NABD_CONFIG || {};
  var TABLE = CFG.NEWS_TABLE || "news";
  var BUCKET = CFG.IMAGE_BUCKET || "news-images";
  var CATEGORIES = Array.isArray(CFG.CATEGORIES) ? CFG.CATEGORIES.slice() : [];
  var MAX_IMAGE_BYTES = 5 * 1024 * 1024;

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
    editingId: null,
    session: null,
    adsConfig: null,
    adsSource: "default",
    confirmAction: null,
    busy: false
  };

  /* ---------------- مراجع DOM ---------------- */

  var $ = function (id) { return document.getElementById(id); };

  var dom = {
    loginView: $("loginView"),
    adminView: $("adminView"),
    loginForm: $("loginForm"),
    loginEmail: $("loginEmail"),
    loginPassword: $("loginPassword"),
    loginBtn: $("loginBtn"),
    signupBtn: $("signupBtn"),
    loginMsg: $("loginMsg"),
    userEmail: $("userEmail"),
    logoutBtn: $("logoutBtn"),
    pageTitle: $("pageTitle"),
    pageSub: $("pageSub"),
    globalMsg: $("globalMsg"),
    newNewsBtn: $("newNewsBtn"),
    panelNews: $("panelNews"),
    panelAds: $("panelAds"),
    newsSearch: $("newsSearch"),
    newsStats: $("newsStats"),
    newsListWrap: $("newsListWrap"),
    editor: $("editor"),
    editorTitle: $("editorTitle"),
    newsForm: $("newsForm"),
    fTitle: $("fTitle"),
    fCategory: $("fCategory"),
    fContent: $("fContent"),
    fImageUrl: $("fImageUrl"),
    fImageFile: $("fImageFile"),
    imgPreviewWrap: $("imgPreviewWrap"),
    imgPreview: $("imgPreview"),
    clearImageBtn: $("clearImageBtn"),
    formMsg: $("formMsg"),
    saveNewsBtn: $("saveNewsBtn"),
    closeEditorBtn: $("closeEditorBtn"),
    cancelEditBtn: $("cancelEditBtn"),
    adsClient: $("adsClient"),
    adsClientMsg: $("adsClientMsg"),
    adsBanner: $("adsBanner"),
    adsSlots: $("adsSlots"),
    adsMsg: $("adsMsg"),
    adsSaveBtn: $("adsSaveBtn"),
    adsHideAllBtn: $("adsHideAllBtn"),
    adsResetBtn: $("adsResetBtn"),
    adsLastSaved: $("adsLastSaved"),
    confirmModal: $("confirmModal"),
    confirmText: $("confirmText"),
    confirmOk: $("confirmOk"),
    confirmCancel: $("confirmCancel"),
    toastWrap: $("toastWrap")
  };

  /* ---------------- أدوات مساعدة ---------------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function normalizeCategory(value) {
    return String(value || "").trim() || "أخبار";
  }

  function formatDate(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "—";
    try {
      return date.toLocaleDateString("ar", { year: "numeric", month: "long", day: "numeric" });
    } catch (err) {
      return date.toISOString().slice(0, 10);
    }
  }

  function formatDateTime(value) {
    if (!value) return "—";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "—";
    try {
      return date.toLocaleString("ar", {
        year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"
      });
    } catch (err) {
      return date.toISOString();
    }
  }

  function toLocalInput(value) {
    if (!value) return "";
    var date = new Date(value);
    if (isNaN(date.getTime())) return "";
    var pad = function (n) { return String(n).padStart(2, "0"); };
    return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) +
      "T" + pad(date.getHours()) + ":" + pad(date.getMinutes());
  }

  function describeError(err, fallback) {
    var msg = err && (err.message || err.error_description || err.hint) ? String(err.message || err.error_description || err.hint) : "";
    var code = err && err.code ? String(err.code) : "";

    if (!msg) return fallback || "حدث خطأ غير متوقع.";
    if (/Invalid login credentials/i.test(msg)) return "بيانات الدخول غير صحيحة. تحقق من البريد الإلكتروني وكلمة المرور.";
    if (/Email not confirmed/i.test(msg)) return "لم يتم تأكيد البريد الإلكتروني لهذا الحساب. أكّده من Supabase ثم أعد المحاولة.";
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) return "تعذر الاتصال بالخادم. تحقق من اتصال الإنترنت ثم أعد المحاولة.";
    if (/row-level security|violates row-level/i.test(msg)) return "لا تملك صلاحية تنفيذ هذه العملية. تأكد من تنفيذ ملف supabase/setup.sql وتسجيل الدخول بحساب مدير.";
    if (/Bucket not found|bucket/i.test(msg)) return "حاوية الصور news-images غير موجودة في Supabase Storage. نفّذ ملف supabase/setup.sql.";
    if (/duplicate key/i.test(msg)) return "هذا السجل موجود مسبقاً.";
    if (/JWT|token/i.test(msg)) return "انتهت صلاحية الجلسة. سجّل الدخول من جديد.";
    if (code === "42P01") return "الجدول غير موجود في قاعدة البيانات. نفّذ ملف supabase/setup.sql أولاً.";
    return msg;
  }

  function setMsg(node, type, text) {
    if (!node) return;
    if (!text) {
      node.textContent = "";
      node.className = "alert hidden";
      return;
    }
    node.textContent = text;
    node.className = "alert alert-" + (type || "info");
  }

  function toast(text, type) {
    var item = el("div", "toast toast-" + (type || "info"), text);
    dom.toastWrap.appendChild(item);
    setTimeout(function () {
      item.classList.add("toast-out");
      setTimeout(function () { if (item.parentNode) item.parentNode.removeChild(item); }, 260);
    }, 3200);
  }

  function setBusy(button, busy, label) {
    if (!button) return;
    if (busy) {
      if (!button.getAttribute("data-label")) button.setAttribute("data-label", button.textContent);
      button.disabled = true;
      button.textContent = label || "جارٍ التنفيذ…";
    } else {
      button.disabled = false;
      var original = button.getAttribute("data-label");
      if (original) button.textContent = original;
    }
  }

  /* ---------------- المصادقة ---------------- */

  function showLogin() {
    dom.adminView.classList.add("hidden");
    dom.loginView.classList.remove("hidden");
  }

  function showAdmin(user) {
    dom.loginView.classList.add("hidden");
    dom.adminView.classList.remove("hidden");
    dom.userEmail.textContent = (user && user.email) || "";
    state.session = user || null;
  }

  async function handleLogin(event) {
    event.preventDefault();
    if (state.busy) return;

    var email = dom.loginEmail.value.trim();
    var password = dom.loginPassword.value;

    setMsg(dom.loginMsg, null, "");
    if (!email || !password) {
      setMsg(dom.loginMsg, "error", "أدخل البريد الإلكتروني وكلمة المرور.");
      return;
    }
    if (!db) {
      setMsg(dom.loginMsg, "error", "تعذر تهيئة الاتصال بـ Supabase. تحقق من الاتصال بالإنترنت ثم أعد تحميل الصفحة.");
      return;
    }

    state.busy = true;
    setBusy(dom.loginBtn, true, "جارٍ الدخول…");

    try {
      var res = await db.auth.signInWithPassword({ email: email, password: password });
      if (res.error) throw res.error;
      dom.loginPassword.value = "";
      showAdmin(res.data && res.data.user);
      setTab("news");
      await loadNews();
    } catch (err) {
      setMsg(dom.loginMsg, "error", describeError(err, "تعذر تسجيل الدخول."));
    } finally {
      state.busy = false;
      setBusy(dom.loginBtn, false);
    }
  }

  async function handleSignup() {
    if (state.busy) return;

    var email = dom.loginEmail.value.trim();
    var password = dom.loginPassword.value;

    setMsg(dom.loginMsg, null, "");
    if (!email || !password) {
      setMsg(dom.loginMsg, "error", "اكتب البريد الإلكتروني وكلمة المرور أولاً، ثم اضغط «إنشاء حساب المدير».");
      return;
    }
    if (password.length < 8) {
      setMsg(dom.loginMsg, "error", "كلمة المرور يجب أن تكون 8 أحرف على الأقل.");
      return;
    }
    if (!db || !db.auth.signUp) {
      setMsg(dom.loginMsg, "error", "تعذر تهيئة الاتصال بـ Supabase. أعد تحميل الصفحة ثم حاول مرة أخرى.");
      return;
    }

    state.busy = true;
    setBusy(dom.signupBtn, true, "جارٍ الإنشاء…");

    try {
      var res = await db.auth.signUp({ email: email, password: password });
      if (res.error) throw res.error;

      if (res.data && res.data.session) {
        dom.loginPassword.value = "";
        showAdmin(res.data.user);
        setTab("news");
        await loadNews();
        toast("تم إنشاء حساب المدير وتسجيل الدخول.", "success");
        return;
      }

      setMsg(
        dom.loginMsg,
        "info",
        "تم إنشاء الحساب. إذا كان تأكيد البريد مفعّلاً في Supabase، افتح رسالة التأكيد ثم سجّل الدخول من هنا."
      );
    } catch (err) {
      setMsg(dom.loginMsg, "error", describeError(err, "تعذر إنشاء حساب المدير."));
    } finally {
      state.busy = false;
      setBusy(dom.signupBtn, false);
    }
  }

  async function handleLogout() {
    try {
      if (db) await db.auth.signOut();
    } catch (err) {
      /* الخروج المحلي يكفي */
    }
    state.session = null;
    closeEditor();
    showLogin();
    toast("تم تسجيل الخروج.", "info");
  }

  /* ---------------- التنقل بين التبويبات ---------------- */

  function setTab(tab) {
    Array.prototype.forEach.call(document.querySelectorAll(".admin-nav-btn"), function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-tab") === tab);
    });

    dom.panelNews.classList.toggle("hidden", tab !== "news");
    dom.panelAds.classList.toggle("hidden", tab !== "ads");
    dom.newNewsBtn.classList.toggle("hidden", tab !== "news");

    if (tab === "ads") {
      dom.pageTitle.textContent = "إدارة الإعلانات";
      dom.pageSub.textContent = "أربع مساحات إعلانية: أعلى الصفحة، بين الأخبار، داخل الخبر، أسفل الصفحة.";
      closeEditor();
      loadAds();
    } else {
      dom.pageTitle.textContent = "إدارة الأخبار";
      dom.pageSub.textContent = "أضف الأخبار والصور، وعدّلها أو احذفها.";
    }
  }

  /* ---------------- الأخبار: القراءة والعرض ---------------- */

  function skeletonRows() {
    var wrap = el("div", "skeleton-list");
    wrap.setAttribute("aria-hidden", "true");
    for (var i = 0; i < 3; i++) wrap.appendChild(el("div", "skeleton-row"));
    return wrap;
  }

  function renderNewsEmpty(message) {
    dom.newsListWrap.innerHTML = "";
    var box = el("div", "empty-state");
    box.appendChild(el("strong", null, "لا توجد أخبار لعرضها"));
    box.appendChild(el("span", null, message || "ابدأ بإضافة أول خبر من زر «خبر جديد»."));
    var btn = el("button", "btn btn-primary", "+ إضافة خبر");
    btn.type = "button";
    btn.addEventListener("click", function () { openEditor(null); });
    box.appendChild(btn);
    dom.newsListWrap.appendChild(box);
    dom.newsStats.textContent = "0 خبر";
  }

  function newsRow(item) {
    var row = el("div", "news-row");
    row.setAttribute("data-id", String(item.id));

    if (item.image_url) {
      var img = el("img", "thumb");
      img.src = item.image_url;
      img.alt = item.title || "";
      img.loading = "lazy";
      img.addEventListener("error", function () { row.classList.add("no-thumb"); img.remove(); });
      row.appendChild(img);
    } else {
      var ph = el("div", "thumb thumb-empty", "لا صورة");
      row.appendChild(ph);
    }

    var main = el("div", "news-row-main");
    var title = el("a", "news-row-title", item.title || "بدون عنوان");
    title.href = "article.html?id=" + encodeURIComponent(String(item.id));
    title.target = "_blank";
    title.rel = "noopener";
    main.appendChild(title);

    var meta = el("div", "news-row-meta");
    meta.appendChild(el("span", "badge", normalizeCategory(item.category)));
    meta.appendChild(el("span", "muted", formatDate(item.created_at)));
    var words = String(item.content || "").trim().split(/\s+/).filter(Boolean).length;
    meta.appendChild(el("span", "muted", words + " كلمة"));
    main.appendChild(meta);
    row.appendChild(main);

    var actions = el("div", "news-row-actions");
    var editBtn = el("button", "btn btn-ghost btn-sm", "تعديل");
    editBtn.type = "button";
    editBtn.setAttribute("data-act", "edit");
    actions.appendChild(editBtn);

    var delBtn = el("button", "btn btn-danger btn-sm", "حذف");
    delBtn.type = "button";
    delBtn.setAttribute("data-act", "delete");
    actions.appendChild(delBtn);

    row.appendChild(actions);
    return row;
  }

  function currentFiltered() {
    var q = dom.newsSearch.value.trim().toLowerCase();
    if (!q) return state.news;
    return state.news.filter(function (item) {
      return [item.title, item.content, item.category].some(function (value) {
        return String(value || "").toLowerCase().indexOf(q) !== -1;
      });
    });
  }

  function renderNews() {
    var items = currentFiltered();
    dom.newsListWrap.innerHTML = "";

    if (!items.length) {
      if (!state.news.length) {
        renderNewsEmpty();
        return;
      }
      var box = el("div", "empty-state");
      box.appendChild(el("strong", null, "لا نتائج مطابقة"));
      box.appendChild(el("span", null, "جرّب كلمة بحث أخرى أو امسح حقل البحث."));
      dom.newsListWrap.appendChild(box);
      dom.newsStats.textContent = "0 من " + state.news.length;
      return;
    }

    var list = el("div", "news-list");
    items.forEach(function (item) { list.appendChild(newsRow(item)); });
    dom.newsListWrap.appendChild(list);
    dom.newsStats.textContent = items.length === state.news.length
      ? state.news.length + " خبر"
      : items.length + " من " + state.news.length;
  }

  async function loadNews() {
    if (!db) {
      renderNewsEmpty("تعذر الاتصال بقاعدة البيانات.");
      return;
    }
    dom.newsListWrap.innerHTML = "";
    dom.newsListWrap.appendChild(skeletonRows());

    try {
      var res = await db.from(TABLE).select("*").order("created_at", { ascending: false });
      if (res.error) throw res.error;
      state.news = Array.isArray(res.data) ? res.data : [];
      renderNews();
    } catch (err) {
      dom.newsListWrap.innerHTML = "";
      setMsg(dom.globalMsg, "error", describeError(err, "تعذر تحميل الأخبار."));
      renderNewsEmpty("تعذر تحميل الأخبار من قاعدة البيانات.");
    }
  }

  /* ---------------- الأخبار: المحرّر ---------------- */

  function fillCategories(selected) {
    dom.fCategory.innerHTML = "";
    var list = CATEGORIES.slice();
    var current = normalizeCategory(selected);
    if (list.indexOf(current) === -1) list.push(current);

    list.forEach(function (name) {
      var opt = el("option", null, name);
      opt.value = name;
      dom.fCategory.appendChild(opt);
    });
    dom.fCategory.value = current;
  }

  function updatePreview() {
    var url = dom.fImageUrl.value.trim() || (dom.fImageFile.files && dom.fImageFile.files[0] ? "" : "");
    if (!url && dom.fImageFile.files && dom.fImageFile.files[0]) {
      try {
        url = URL.createObjectURL(dom.fImageFile.files[0]);
      } catch (err) {
        url = "";
      }
    }
    if (url) {
      dom.imgPreview.src = url;
      dom.imgPreviewWrap.classList.remove("hidden");
    } else {
      dom.imgPreview.removeAttribute("src");
      dom.imgPreviewWrap.classList.add("hidden");
    }
  }

  function openEditor(item) {
    state.editingId = item ? item.id : null;
    dom.editorTitle.textContent = item ? "تعديل الخبر" : "خبر جديد";
    dom.fTitle.value = (item && item.title) || "";
    dom.fContent.value = (item && item.content) || "";
    dom.fImageUrl.value = (item && item.image_url) || "";
    dom.fImageFile.value = "";
    fillCategories(item ? item.category : CATEGORIES[0]);
    setMsg(dom.formMsg, null, "");
    updatePreview();

    dom.editor.classList.remove("hidden");
    dom.panelNews.classList.remove("hidden");
    dom.newNewsBtn.classList.add("hidden");

    if (dom.editor.scrollIntoView) dom.editor.scrollIntoView({ behavior: "smooth", block: "start" });
    dom.fTitle.focus();
  }

  function closeEditor() {
    state.editingId = null;
    dom.editor.classList.add("hidden");
    dom.newsForm.reset();
    dom.fImageFile.value = "";
    dom.imgPreview.removeAttribute("src");
    dom.imgPreviewWrap.classList.add("hidden");
    setMsg(dom.formMsg, null, "");
    if (dom.panelNews && !dom.panelNews.classList.contains("hidden")) {
      dom.newNewsBtn.classList.remove("hidden");
    }
  }

  function fileToBase64(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () {
        resolve(String(reader.result || "").replace(/^data:[^,]*,/, ""));
      };
      reader.onerror = function () {
        reject(new Error("تعذر قراءة ملف الصورة."));
      };
      reader.readAsDataURL(file);
    });
  }

  /* رفع احتياطي إلى خادم الموقع — يعمل حتى قبل إنشاء حاوية Supabase */
  async function uploadToServer(file) {
    var token = state.session && state.session.access_token;
    if (!token) return "";

    var data = await fileToBase64(file);
    var res = await fetch("/api/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ name: file.name, type: file.type || "image/jpeg", data: data })
    });

    if (!res.ok) {
      var message = "";
      try {
        var body = await res.json();
        message = body && body.error ? body.error : "";
      } catch (err) {
        message = "";
      }
      throw new Error(message || "تعذر رفع الصورة إلى الخادم.");
    }

    var out = await res.json();
    return (out && out.url) || "";
  }

  async function uploadImage(file) {
    if (!file) return "";
    if (!/^image\//.test(file.type)) throw new Error("الملف المختار ليس صورة.");
    if (file.size > MAX_IMAGE_BYTES) throw new Error("حجم الصورة أكبر من 5 ميغابايت. اختر صورة أصغر.");

    var ext = (String(file.name).split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "jpg";
    var path = "news/" + Date.now() + "-" + Math.random().toString(36).slice(2, 8) + "." + ext;

    var bucketError = null;
    if (db) {
      try {
        var up = await db.storage.from(BUCKET).upload(path, file, {
          cacheControl: "31536000",
          upsert: false,
          contentType: file.type || "image/jpeg"
        });
        if (up.error) throw up.error;

        var pub = db.storage.from(BUCKET).getPublicUrl(path);
        var publicUrl = (pub && pub.data && pub.data.publicUrl) || "";
        if (publicUrl) return publicUrl;
      } catch (err) {
        bucketError = err;
      }
    }

    var serverUrl = await uploadToServer(file);
    if (serverUrl) return serverUrl;
    throw bucketError || new Error("تعذر رفع الصورة.");
  }

  async function handleSave(event) {
    event.preventDefault();
    if (state.busy) return;

    var title = dom.fTitle.value.trim();
    var content = dom.fContent.value.trim();
    var category = dom.fCategory.value;

    if (title.length < 5) return setMsg(dom.formMsg, "error", "العنوان قصير جداً — اكتب 5 أحرف على الأقل.");
    if (content.length < 10) return setMsg(dom.formMsg, "error", "نص الخبر قصير جداً — اكتب 10 أحرف على الأقل.");
    if (!category) return setMsg(dom.formMsg, "error", "اختر تصنيفاً للخبر.");
    if (!db) return setMsg(dom.formMsg, "error", "تعذر الاتصال بقاعدة البيانات.");

    state.busy = true;
    setMsg(dom.formMsg, null, "");
    setBusy(dom.saveNewsBtn, true, "جارٍ الحفظ…");

    try {
      var imageUrl = dom.fImageUrl.value.trim();
      var file = dom.fImageFile.files && dom.fImageFile.files[0];
      if (file) imageUrl = await uploadImage(file);

      var payload = {
        title: title,
        content: content,
        category: category,
        image_url: imageUrl || null
      };

      var res;
      if (state.editingId) {
        res = await db.from(TABLE).update(payload).eq("id", state.editingId).select().maybeSingle();
      } else {
        res = await db.from(TABLE).insert(payload).select().maybeSingle();
      }
      if (res.error) throw res.error;

      var wasEditing = Boolean(state.editingId);
      closeEditor();
      setMsg(dom.globalMsg, null, "");
      toast(wasEditing ? "تم تحديث الخبر بنجاح." : "تم نشر الخبر بنجاح.", "success");
      await loadNews();
    } catch (err) {
      setMsg(dom.formMsg, "error", describeError(err, "تعذر حفظ الخبر."));
    } finally {
      state.busy = false;
      setBusy(dom.saveNewsBtn, false);
    }
  }

  /* ---------------- الأخبار: الحذف ---------------- */

  function askDelete(item) {
    state.confirmAction = async function () {
      try {
        var res = await db.from(TABLE).delete().eq("id", item.id);
        if (res.error) throw res.error;
        toast("تم حذف الخبر.", "success");
        await loadNews();
      } catch (err) {
        setMsg(dom.globalMsg, "error", describeError(err, "تعذر حذف الخبر."));
      }
    };

    dom.confirmText.textContent = "سيتم حذف «" + (item.title || "هذا الخبر") + "» نهائياً ولا يمكن التراجع.";
    dom.confirmModal.classList.remove("hidden");
    dom.confirmOk.focus();
  }

  function closeConfirm() {
    state.confirmAction = null;
    dom.confirmModal.classList.add("hidden");
  }

  /* ---------------- الإعلانات ---------------- */

  function slotPill(card, config, key) {
    var pill = card.querySelector(".pill");
    if (!pill || !window.NabdAds) return;
    var status = window.NabdAds.slotStatus(config, key);
    var map = {
      off: ["متوقف", "pill-off"],
      paused: ["مخفي مؤقتاً", "pill-warn"],
      incomplete: ["ينقص بيانات AdSense", "pill-warn"],
      ready: ["جاهز للعرض", "pill-ok"]
    };
    var info = map[status] || map.off;
    pill.textContent = info[0];
    pill.className = "pill " + info[1];
  }

  function buildSlotCard(key, slotConfig) {
    var Ads = window.NabdAds;
    var card = el("div", "slot-card");
    card.setAttribute("data-slot", key);

    var head = el("div", "slot-card-head");
    head.appendChild(el("h3", "slot-card-title", Ads.SLOT_LABELS[key] || key));
    head.appendChild(el("span", "pill pill-off", "متوقف"));
    card.appendChild(head);

    card.appendChild(el("p", "hint", Ads.SLOT_HINTS[key] || ""));

    var enableRow = el("label", "switch-row");
    var enableInput = el("input");
    enableInput.type = "checkbox";
    enableInput.setAttribute("data-field", "enabled");
    enableInput.checked = slotConfig.enabled === true;
    var enableTrack = el("span", "switch-track");
    enableRow.appendChild(enableInput);
    enableRow.appendChild(enableTrack);
    enableRow.appendChild(el("span", "switch-label", "تشغيل المساحة"));
    card.appendChild(enableRow);

    var pauseRow = el("label", "switch-row");
    var pauseInput = el("input");
    pauseInput.type = "checkbox";
    pauseInput.setAttribute("data-field", "paused");
    pauseInput.checked = slotConfig.paused === true;
    pauseRow.appendChild(pauseInput);
    pauseRow.appendChild(el("span", "switch-track"));
    pauseRow.appendChild(el("span", "switch-label", "إخفاء مؤقت"));
    card.appendChild(pauseRow);

    var slotField = el("div", "field");
    slotField.appendChild(el("label", "label", "رقم وحدة الإعلان"));
    var slotInput = el("input", "input");
    slotInput.setAttribute("data-field", "slot");
    slotInput.setAttribute("dir", "ltr");
    slotInput.placeholder = "1234567890";
    slotInput.value = slotConfig.slot || "";
    slotField.appendChild(slotInput);
    slotField.appendChild(el("p", "hint", "من AdSense: وحدات الإعلانات ← كود الوحدة ← data-ad-slot."));
    card.appendChild(slotField);

    var formatField = el("div", "field");
    formatField.appendChild(el("label", "label", "مقاس الإعلان"));
    var select = el("select", "select");
    select.setAttribute("data-field", "format");
    var formatLabels = {
      auto: "تلقائي متجاوب (موصى به)",
      horizontal: "أفقي",
      rectangle: "مستطيل",
      vertical: "عمودي"
    };
    (Ads.FORMATS || ["auto"]).forEach(function (fmt) {
      var opt = el("option", null, formatLabels[fmt] || fmt);
      opt.value = fmt;
      select.appendChild(opt);
    });
    select.value = slotConfig.format || "auto";
    formatField.appendChild(select);
    card.appendChild(formatField);

    var untilField = el("div", "field");
    untilField.appendChild(el("label", "label", "استئناف تلقائي بعد (اختياري)"));
    var untilInput = el("input", "input");
    untilInput.type = "datetime-local";
    untilInput.setAttribute("data-field", "pausedUntil");
    untilInput.value = toLocalInput(slotConfig.pausedUntil);
    untilField.appendChild(untilInput);
    card.appendChild(untilField);

    var details = el("details", "slot-paste");
    details.appendChild(el("summary", null, "لصق كود AdSense كامل"));
    var pasteArea = el("textarea", "textarea");
    pasteArea.setAttribute("data-paste", "");
    pasteArea.rows = 3;
    pasteArea.placeholder = '<ins class="adsbygoogle" data-ad-client="ca-pub-…" data-ad-slot="…"></ins>';
    details.appendChild(pasteArea);
    var applyBtn = el("button", "btn btn-ghost btn-sm", "استخراج المعرّفات");
    applyBtn.type = "button";
    applyBtn.setAttribute("data-apply-paste", "");
    details.appendChild(applyBtn);
    card.appendChild(details);

    return card;
  }

  function renderAds(result) {
    var Ads = window.NabdAds;
    if (!Ads) return;

    var cfg = state.adsConfig || Ads.defaultConfig();
    state.adsSource = result && result.source ? result.source : "default";

    dom.adsClient.value = cfg.client || "";
    dom.adsLastSaved.textContent = cfg.updatedAt ? "آخر حفظ: " + formatDateTime(cfg.updatedAt) : "لم تُحفظ الإعدادات بعد";

    if (result && result.error && state.adsSource === "local") {
      setMsg(dom.adsBanner, "warning", "تعذر قراءة الإعدادات من Supabase، لذلك تُحفظ في هذا المتصفح فقط ولن يراها الزوار. نفّذ ملف supabase/setup.sql ثم أعد المحاولة.");
    } else {
      setMsg(dom.adsBanner, "info", "لا يظهر أي إعلان للزوار حتى تُدخل معرّف ناشر AdSense صالحاً ورقم وحدة إعلان لكل مساحة تُشغّلها.");
    }

    dom.adsSlots.innerHTML = "";
    (Ads.SLOT_KEYS || []).forEach(function (key) {
      var slot = (cfg.slots && cfg.slots[key]) || { enabled: false, paused: false, pausedUntil: null, slot: "", format: "auto" };
      var card = buildSlotCard(key, slot);
      dom.adsSlots.appendChild(card);
      slotPill(card, cfg, key);
    });

    updateAdsStatuses();
  }

  function updateAdsStatuses() {
    var Ads = window.NabdAds;
    if (!Ads) return;
    var cfg = collectAds();
    Array.prototype.forEach.call(dom.adsSlots.querySelectorAll(".slot-card"), function (card) {
      slotPill(card, cfg, card.getAttribute("data-slot"));
    });
  }

  function collectAds() {
    var Ads = window.NabdAds;
    var cfg = Ads.normalizeConfig(state.adsConfig);
    cfg.client = dom.adsClient.value.trim().toLowerCase();

    Array.prototype.forEach.call(dom.adsSlots.querySelectorAll(".slot-card"), function (card) {
      var key = card.getAttribute("data-slot");
      var enabled = card.querySelector('[data-field="enabled"]');
      var paused = card.querySelector('[data-field="paused"]');
      var slotInput = card.querySelector('[data-field="slot"]');
      var formatInput = card.querySelector('[data-field="format"]');
      var untilInput = card.querySelector('[data-field="pausedUntil"]');

      cfg.slots[key] = {
        enabled: Boolean(enabled && enabled.checked),
        paused: Boolean(paused && paused.checked),
        pausedUntil: untilInput && untilInput.value ? new Date(untilInput.value).toISOString() : null,
        slot: slotInput ? slotInput.value.trim() : "",
        format: formatInput && formatInput.value ? formatInput.value : "auto"
      };
    });

    return cfg;
  }

  async function loadAds() {
    var Ads = window.NabdAds;
    if (!Ads) {
      setMsg(dom.adsBanner, "error", "تعذر تحميل محرّك الإعلانات.");
      return;
    }
    try {
      var result = await Ads.loadConfig(db);
      state.adsConfig = result.config;
      renderAds(result);
    } catch (err) {
      setMsg(dom.adsBanner, "error", describeError(err, "تعذر تحميل إعدادات الإعلانات."));
    }
  }

  async function saveAds() {
    var Ads = window.NabdAds;
    if (!Ads || !db) {
      setMsg(dom.adsMsg, "error", "تعذر الاتصال بقاعدة البيانات.");
      return;
    }

    var cfg = collectAds();
    setMsg(dom.adsMsg, null, "");
    setMsg(dom.adsClientMsg, null, "");

    if (cfg.client && !Ads.isValidClient(cfg.client)) {
      setMsg(dom.adsClientMsg, "error", "معرّف الناشر غير صالح. الصيغة الصحيحة: ca-pub- ثم 16 رقماً.");
      return;
    }

    var badSlot = Object.keys(cfg.slots).filter(function (key) {
      var slot = cfg.slots[key];
      return slot.enabled && slot.slot && !Ads.isValidSlotId(slot.slot);
    })[0];

    if (badSlot) {
      setMsg(dom.adsMsg, "error", "رقم وحدة الإعلان في «" + (Ads.SLOT_LABELS[badSlot] || badSlot) + "» غير صالح — يجب أن يكون أرقاماً فقط (6 أرقام أو أكثر).");
      return;
    }

    setBusy(dom.adsSaveBtn, true, "جارٍ الحفظ…");
    try {
      var res = await Ads.saveConfig(db, cfg, state.session && state.session.access_token);
      if (!res.ok || (res.source !== "supabase" && res.source !== "server")) {
        setMsg(dom.adsMsg, "warning", "تعذر حفظ الإعدادات على الخادم: " + describeError(res.error, "تحقق من صلاحيات الجلسة.") + " حُفظت نسخة في هذا المتصفح فقط.");
        return;
      }
      state.adsConfig = Ads.normalizeConfig(cfg);
      state.adsConfig.updatedAt = new Date().toISOString();
      dom.adsLastSaved.textContent = "آخر حفظ: " + formatDateTime(state.adsConfig.updatedAt);
      updateAdsStatuses();
      toast("تم حفظ إعدادات الإعلانات.", "success");
    } catch (err) {
      setMsg(dom.adsMsg, "error", describeError(err, "تعذر حفظ الإعدادات."));
    } finally {
      setBusy(dom.adsSaveBtn, false);
    }
  }

  async function hideAllAds() {
    var Ads = window.NabdAds;
    if (!Ads) return;
    var cfg = collectAds();
    Object.keys(cfg.slots).forEach(function (key) {
      cfg.slots[key].paused = true;
      cfg.slots[key].pausedUntil = null;
    });
    Array.prototype.forEach.call(dom.adsSlots.querySelectorAll('[data-field="paused"]'), function (input) {
      input.checked = true;
    });
    Array.prototype.forEach.call(dom.adsSlots.querySelectorAll('[data-field="pausedUntil"]'), function (input) {
      input.value = "";
    });
    updateAdsStatuses();

    if (!db) return;
    setBusy(dom.adsHideAllBtn, true, "جارٍ الإخفاء…");
    try {
      var res = await Ads.saveConfig(db, cfg, state.session && state.session.access_token);
      if (res.ok && (res.source === "supabase" || res.source === "server")) {
        state.adsConfig = Ads.normalizeConfig(cfg);
        toast("تم إخفاء جميع المساحات مؤقتاً.", "success");
      } else {
        setMsg(dom.adsMsg, "warning", "أُخفيت المساحات في هذا المتصفح فقط: " + describeError(res.error, "تعذر الحفظ في Supabase."));
      }
    } finally {
      setBusy(dom.adsHideAllBtn, false);
    }
  }

  function applyPastedCode(card) {
    var Ads = window.NabdAds;
    var area = card.querySelector("[data-paste]");
    var parsed = Ads.parseAdSenseCode(area ? area.value : "");
    var applied = [];

    if (parsed.client) {
      dom.adsClient.value = parsed.client;
      applied.push("معرّف الناشر");
    }
    if (parsed.slot) {
      card.querySelector('[data-field="slot"]').value = parsed.slot;
      applied.push("رقم الوحدة");
    }
    if (parsed.format) {
      card.querySelector('[data-field="format"]').value = parsed.format;
      applied.push("المقاس");
    }

    if (!applied.length) {
      toast("لم أجد معرّفات AdSense في الكود الملصق.", "error");
      return;
    }

    var enabled = card.querySelector('[data-field="enabled"]');
    if (enabled) enabled.checked = true;
    updateAdsStatuses();
    toast("تم استخراج: " + applied.join("، ") + ".", "success");
  }

  /* ---------------- ربط الأحداث ---------------- */

  function bindEvents() {
    dom.loginForm.addEventListener("submit", handleLogin);
    dom.logoutBtn.addEventListener("click", handleLogout);

    Array.prototype.forEach.call(document.querySelectorAll(".admin-nav-btn"), function (btn) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-tab")); });
    });

    dom.newNewsBtn.addEventListener("click", function () { openEditor(null); });
    dom.closeEditorBtn.addEventListener("click", closeEditor);
    dom.cancelEditBtn.addEventListener("click", closeEditor);
    dom.newsForm.addEventListener("submit", handleSave);
    if (dom.signupBtn) dom.signupBtn.addEventListener("click", handleSignup);
    dom.newsSearch.addEventListener("input", renderNews);

    dom.fImageUrl.addEventListener("input", updatePreview);
    dom.fImageFile.addEventListener("change", updatePreview);
    dom.clearImageBtn.addEventListener("click", function () {
      dom.fImageUrl.value = "";
      dom.fImageFile.value = "";
      updatePreview();
    });

    dom.newsListWrap.addEventListener("click", function (event) {
      var btn = event.target.closest ? event.target.closest("[data-act]") : null;
      if (!btn) return;
      var row = btn.closest(".news-row");
      if (!row) return;
      var id = row.getAttribute("data-id");
      var item = state.news.filter(function (n) { return String(n.id) === String(id); })[0];
      if (!item) return;

      if (btn.getAttribute("data-act") === "edit") openEditor(item);
      else askDelete(item);
    });

    dom.confirmCancel.addEventListener("click", closeConfirm);
    dom.confirmModal.addEventListener("click", function (event) {
      if (event.target === dom.confirmModal) closeConfirm();
    });
    dom.confirmOk.addEventListener("click", async function () {
      var action = state.confirmAction;
      closeConfirm();
      if (action) await action();
    });

    dom.adsSaveBtn.addEventListener("click", saveAds);
    dom.adsHideAllBtn.addEventListener("click", hideAllAds);
    dom.adsResetBtn.addEventListener("click", loadAds);
    dom.adsClient.addEventListener("input", updateAdsStatuses);

    dom.adsSlots.addEventListener("change", function (event) {
      if (event.target && event.target.getAttribute("data-field")) updateAdsStatuses();
    });

    /* تحديث فوري لشارة الحالة أثناء الكتابة (رقم الوحدة، معرّف الناشر) */
    dom.adsSlots.addEventListener("input", function (event) {
      if (event.target && event.target.getAttribute("data-field")) updateAdsStatuses();
    });

    dom.adsSlots.addEventListener("click", function (event) {
      var applyBtn = event.target.closest ? event.target.closest("[data-apply-paste]") : null;
      if (!applyBtn) return;
      var card = applyBtn.closest(".slot-card");
      if (card) applyPastedCode(card);
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape") {
        if (!dom.confirmModal.classList.contains("hidden")) closeConfirm();
        else if (!dom.editor.classList.contains("hidden")) closeEditor();
      }
    });
  }

  /* ---------------- التهيئة ---------------- */

  async function init() {
    bindEvents();

    if (!db) {
      setMsg(dom.loginMsg, "error", "تعذر تهيئة الاتصال بـ Supabase. تحقق من اتصال الإنترنت ثم أعد تحميل الصفحة.");
      return;
    }

    try {
      var res = await db.auth.getSession();
      var session = res && res.data ? res.data.session : null;
      if (session && session.user) {
        showAdmin(session.user);
        setTab("news");
        await loadNews();
      } else {
        showLogin();
      }
    } catch (err) {
      showLogin();
    }

    if (db.auth.onAuthStateChange) {
      db.auth.onAuthStateChange(function (event, session) {
        if (event === "SIGNED_OUT" || !session) showLogin();
      });
    }
  }

  init();
})();
