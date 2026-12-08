-- =====================================================================
-- ١٣) التوظيف: بطاقة تقييم المقابلة + ملخص المساعد الذكي — إضافات فقط
-- آمن للتشغيل أكثر من مرة
-- =====================================================================
alter table public.hire_candidates add column if not exists scores jsonb not null default '{}'::jsonb;  -- {"المعيار": {"score": 4, "note": "..."}}
alter table public.hire_candidates add column if not exists ai_summary text;                           -- آخر ملخص من المساعد (اقتراح، مو قرار)
alter table public.hire_candidates add column if not exists ai_summary_at timestamptz;

notify pgrst, 'reload schema';
