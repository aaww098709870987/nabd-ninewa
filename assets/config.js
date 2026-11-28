/*
 * إعدادات موقع نبض نينوى المشتركة.
 * ملاحظة: المفتاح المستخدم هو المفتاح العام (publishable/anon) المصمّم للاستخدام في المتصفح،
 * والحماية الحقيقية للبيانات تأتي من سياسات RLS في Supabase (انظر supabase/setup.sql).
 */
window.NABD_CONFIG = {
  SUPABASE_URL: "https://cwetpbizqmcbvuufoacw.supabase.co",
  SUPABASE_KEY: "sb_publishable_IOz0CKl6TWjORSsRZf86NQ_QlnH3MNl",
  SITE_NAME: "نبض نينوى",
  SITE_TAGLINE: "صوت نينوى.. نبض العراق",
  NEWS_TABLE: "news",
  IMAGE_BUCKET: "news-images",
  PAGE_SIZE: 9,
  CATEGORIES: [
    "نينوى",
    "الموصل",
    "العراق",
    "سياسة",
    "اقتصاد",
    "رياضة",
    "ثقافة",
    "عالم"
  ]
};
