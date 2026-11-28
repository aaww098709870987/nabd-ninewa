-- ============================================================
-- نبض نينوى — إعداد جدول إعدادات إعلانات Google AdSense
-- آمن تماماً: ينشئ جدولاً جديداً فقط، ولا يحذف أو يعدّل أي بيانات موجودة.
--
-- طريقة التنفيذ (مجاناً):
--   Supabase Dashboard ← SQL Editor ← New query ← الصق هذا الملف ← Run
-- ============================================================

create table if not exists public.ad_settings (
  id text primary key,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.ad_settings is 'إعدادات مساحات إعلانات AdSense لموقع نبض نينوى';

alter table public.ad_settings enable row level security;

-- 1) القراءة العامة: الموقع يحتاج قراءة الإعدادات لعرض الإعلانات للزوار.
drop policy if exists "ad_settings_public_read" on public.ad_settings;
create policy "ad_settings_public_read"
  on public.ad_settings
  for select
  to anon, authenticated
  using (true);

-- 2) الكتابة: لحسابات المدير المسجّلة في Supabase فقط.
drop policy if exists "ad_settings_admin_insert" on public.ad_settings;
create policy "ad_settings_admin_insert"
  on public.ad_settings
  for insert
  to authenticated
  with check (true);

drop policy if exists "ad_settings_admin_update" on public.ad_settings;
create policy "ad_settings_admin_update"
  on public.ad_settings
  for update
  to authenticated
  using (true)
  with check (true);

-- لا توجد سياسة DELETE: لا يمكن حذف صفوف الإعدادات من الواجهة.

-- ============================================================
-- اختياري وموصى به: قصر الكتابة على بريد المدير فقط.
-- استبدل البريد أدناه ببريد حساب المدير، ثم نفّذ هذه الأوامر
-- بدلاً من السياستين أعلاه (أو بعد تنفيذ الملف):
--
-- drop policy if exists "ad_settings_admin_insert" on public.ad_settings;
-- drop policy if exists "ad_settings_admin_update" on public.ad_settings;
--
-- create policy "ad_settings_admin_insert"
--   on public.ad_settings for insert to authenticated
--   with check ((auth.jwt() ->> 'email') = 'admin@example.com');
--
-- create policy "ad_settings_admin_update"
--   on public.ad_settings for update to authenticated
--   using ((auth.jwt() ->> 'email') = 'admin@example.com')
--   with check ((auth.jwt() ->> 'email') = 'admin@example.com');
-- ============================================================
