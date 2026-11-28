-- =====================================================================
--  نبض نينوى — إعداد قاعدة البيانات (آمن وغير مدمّر)
--
--  هذا الملف لا يحذف ولا يعدّل أي خبر أو أي صف موجود.
--  يضيف فقط: سياسات أمان (RLS)، وحاوية تخزين للصور، وجدول إعدادات الإعلانات.
--  يمكن تنفيذه أكثر من مرة بأمان.
--
--  طريقة التنفيذ: Supabase ← SQL Editor ← New query ← الصق الملف ← Run
-- =====================================================================


-- ---------------------------------------------------------------------
-- 1) جدول الأخبار news — تشغيل أمان مستوى الصفوف
--    القراءة عامة للزوار، والكتابة للمسجّلين فقط.
-- ---------------------------------------------------------------------

alter table public.news enable row level security;

-- قراءة عامة لكل الزوار (تُبقي الأخبار ظاهرة كما هي الآن)
drop policy if exists "news_public_read" on public.news;
create policy "news_public_read"
  on public.news
  for select
  to anon, authenticated
  using (true);

-- إضافة خبر: للمدير المسجّل فقط
drop policy if exists "news_admin_insert" on public.news;
create policy "news_admin_insert"
  on public.news
  for insert
  to authenticated
  with check (true);

-- تعديل خبر: للمدير المسجّل فقط
drop policy if exists "news_admin_update" on public.news;
create policy "news_admin_update"
  on public.news
  for update
  to authenticated
  using (true)
  with check (true);

-- حذف خبر: للمدير المسجّل فقط
drop policy if exists "news_admin_delete" on public.news;
create policy "news_admin_delete"
  on public.news
  for delete
  to authenticated
  using (true);


-- ---------------------------------------------------------------------
-- 2) جدول إعدادات الإعلانات ad_settings (جدول مستقل تماماً عن news)
-- ---------------------------------------------------------------------

create table if not exists public.ad_settings (
  id text primary key,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.ad_settings enable row level security;

drop policy if exists "ad_settings_public_read" on public.ad_settings;
create policy "ad_settings_public_read"
  on public.ad_settings
  for select
  to anon, authenticated
  using (true);

drop policy if exists "ad_settings_admin_write" on public.ad_settings;
create policy "ad_settings_admin_write"
  on public.ad_settings
  for all
  to authenticated
  using (true)
  with check (true);

-- الصف الوحيد لإعدادات الموقع (لا يُنشئ ولا يستبدل إعدادات محفوظة)
insert into public.ad_settings (id, config)
values ('site', '{}'::jsonb)
on conflict (id) do nothing;


-- ---------------------------------------------------------------------
-- 3) حاوية الصور news-images + سياسات التخزين
-- ---------------------------------------------------------------------

insert into storage.buckets (id, name, public)
values ('news-images', 'news-images', true)
on conflict (id) do update set public = true;

-- قراءة الصور للجميع
drop policy if exists "news_images_public_read" on storage.objects;
create policy "news_images_public_read"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id = 'news-images');

-- رفع الصور للمدير المسجّل فقط
drop policy if exists "news_images_admin_insert" on storage.objects;
create policy "news_images_admin_insert"
  on storage.objects
  for insert
  to authenticated
  with check (bucket_id = 'news-images');

-- استبدال/تحديث الصور للمدير المسجّل فقط
drop policy if exists "news_images_admin_update" on storage.objects;
create policy "news_images_admin_update"
  on storage.objects
  for update
  to authenticated
  using (bucket_id = 'news-images')
  with check (bucket_id = 'news-images');

-- حذف الصور للمدير المسجّل فقط
drop policy if exists "news_images_admin_delete" on storage.objects;
create policy "news_images_admin_delete"
  on storage.objects
  for delete
  to authenticated
  using (bucket_id = 'news-images');


-- ---------------------------------------------------------------------
-- 4) التحقق (اختياري): يعرض عدد الأخبار الحالية دون أي تغيير عليها
-- ---------------------------------------------------------------------

select count(*) as "عدد الأخبار الحالية" from public.news;
