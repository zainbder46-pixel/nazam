// منطق التوظيف: المراحل، الإجراء الجاي على كل متقدم، قوالب الرسائل، ورابط التقويم

export type HireStage = "new" | "screen_sent" | "screened" | "scheduling" | "interview" | "interviewed" | "onsite" | "offer" | "closed";
export type HireOutcome = "hired" | "rejected" | "withdrew" | "no_reply";

export type HireJob = {
  id: string; workspace_id: string; client_id: string | null; title: string; needed: number;
  deadline: string | null; status: "open" | "paused" | "closed"; notes: string | null; created_at: string;
};
export type Candidate = {
  id: string; workspace_id: string; job_id: string | null; name: string; phone: string | null; email: string | null;
  stage: HireStage; outcome: HireOutcome | null; outcome_reason: string | null; decision: "accepted" | "rejected" | "onsite" | null;
  cv_url: string | null; screen_url: string | null; eval_url: string | null;
  interview_at: string | null; interview_url: string | null; onsite_at: string | null;
  notes: string | null; stage_at: string; created_at: string;
};
export type HireLink = { id: string; workspace_id: string; title: string; url: string; kind: "screen" | "eval" | "other"; position: number };
export type HireEvent = { id: string; candidate_id: string; user_id: string | null; from_stage: string | null; to_stage: string | null; note: string | null; created_at: string };

export const STAGES: { k: HireStage; l: string; short: string; color: string }[] = [
  { k: "new", l: "وصل السيفي", short: "جديد", color: "#64748b" },
  { k: "screen_sent", l: "أُرسل الاستبيان", short: "الاستبيان", color: "#0ea5e9" },
  { k: "screened", l: "جاوب الاستبيان", short: "جاوب", color: "#2563eb" },
  { k: "scheduling", l: "تنسيق المقابلة", short: "تنسيق", color: "#7c3aed" },
  { k: "interview", l: "مقابلة مجدولة", short: "مقابلة", color: "#a855f7" },
  { k: "interviewed", l: "تمت المقابلة", short: "قُوبل", color: "#db2777" },
  { k: "onsite", l: "مقابلة حضورية", short: "حضورية", color: "#ea580c" },
  { k: "offer", l: "عرض عمل مرسل", short: "العرض", color: "#f59e0b" },
];
export const OUTCOMES: Record<HireOutcome, { l: string; icon: string; color: string }> = {
  hired: { l: "توظّف", icon: "🎉", color: "#16a34a" },
  rejected: { l: "مرفوض", icon: "✖️", color: "#ef4444" },
  withdrew: { l: "انسحب", icon: "↩️", color: "#94a3b8" },
  no_reply: { l: "ما رد", icon: "📵", color: "#94a3b8" },
};
export const stageInfo = (s: HireStage) => STAGES.find((x) => x.k === s);
export const stageLabel = (c: Candidate) => c.stage === "closed" && c.outcome ? OUTCOMES[c.outcome].l : stageInfo(c.stage)?.l ?? c.stage;

const H = 3600000;
export const hoursIn = (c: Candidate) => (Date.now() - new Date(c.stage_at).getTime()) / H;
export const daysIn = (c: Candidate) => Math.floor(hoursIn(c) / 24);

/** وش المطلوب على هالمتقدم الحين؟ late = تأخر عن المعتاد */
export function nextAction(c: Candidate): { text: string; late: boolean; soon?: boolean } | null {
  const h = hoursIn(c);
  const now = Date.now();
  switch (c.stage) {
    case "new": return { text: "أرسل له الاستبيان", late: h > 24 };
    case "screen_sent": return h > 48 ? { text: "ما جاوب من يومين — ذكّره أو اقفله", late: true } : { text: "ينتظر يجاوب الاستبيان", late: false };
    case "screened": return { text: "شوف التقرير ونسّق المقابلة", late: h > 24 };
    case "scheduling": return { text: "ثبّت موعد المقابلة", late: h > 48 };
    case "interview": {
      if (!c.interview_at) return { text: "حط موعد المقابلة ورابطها", late: true };
      const t = new Date(c.interview_at).getTime();
      if (t < now - H) return { text: "سجّل نتيجة المقابلة وتقريرها", late: t < now - 24 * H };
      if (t - now < 24 * H) return { text: "المقابلة خلال ٢٤ ساعة — تأكد إنها في التقويم", late: false, soon: true };
      return { text: "ننتظر موعد المقابلة", late: false };
    }
    case "interviewed":
      if (!c.decision) return { text: "ننتظر قرار الموارد البشرية", late: h > 48 };
      if (c.decision === "accepted") return { text: "أرسل عرض العمل", late: h > 24 };
      if (c.decision === "onsite") return { text: "نسّق المقابلة الحضورية", late: h > 48 };
      return { text: "أرسل له اعتذار واقفل البطاقة", late: h > 24 };
    case "onsite":
      if (!c.onsite_at) return { text: "حط موعد المقابلة الحضورية", late: h > 48 };
      if (new Date(c.onsite_at).getTime() < now - H) return { text: "سجّل نتيجة الحضورية", late: new Date(c.onsite_at).getTime() < now - 24 * H };
      return { text: "ننتظر موعد الحضورية", late: false, soon: new Date(c.onsite_at).getTime() - now < 24 * H };
    case "offer": return h > 72 ? { text: "العرض بدون رد من ٣ أيام — تابعه", late: true } : { text: "ينتظر رده على العرض", late: false };
    default: return null;
  }
}

/** رقم سعودي للواتساب: 05xxxxxxxx ← 9665xxxxxxxx */
export function waNumber(phone?: string | null) {
  if (!phone) return null;
  let d = phone.replace(/[^\d]/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.startsWith("05")) d = "966" + d.slice(1);
  else if (d.startsWith("5") && d.length === 9) d = "966" + d;
  return d.length >= 10 ? d : null;
}

const fmtDate = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Riyadh" }).format(new Date(iso));
const fmtTime = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-nu-latn", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(iso));
export const fmtWhen = (iso: string) => `${fmtDate(iso)} · ${fmtTime(iso)}`;

export type TemplateKey = "screen" | "interview" | "onsite" | "reminder" | "reject" | "offer";
export const TEMPLATES: { k: TemplateKey; l: string }[] = [
  { k: "screen", l: "دعوة الاستبيان" },
  { k: "reminder", l: "تذكير بالاستبيان" },
  { k: "interview", l: "موعد المقابلة" },
  { k: "onsite", l: "موعد الحضورية" },
  { k: "offer", l: "القبول وعرض العمل" },
  { k: "reject", l: "اعتذار" },
];

/** نص الرسالة (واتساب أو إيميل) */
export function message(k: TemplateKey, c: Candidate, job: HireJob | undefined, opts: { screenUrl?: string; client?: string; sender?: string }) {
  const first = c.name.split(" ")[0];
  const role = job?.title ? `وظيفة «${job.title}»` : "الوظيفة";
  const by = opts.sender ? `معك ${opts.sender} من رفد الأعمال` : "معك فريق رفد الأعمال";
  const hi = `السلام عليكم ${first}،\n${by}.`;
  switch (k) {
    case "screen":
      return { subject: `استبيان مبدئي — ${job?.title ?? "طلب التوظيف"}`, body: `${hi}\nشكرًا لتقديمك على ${role}. نرجو تعبئة الاستبيان المبدئي من الرابط التالي:\n${opts.screenUrl ?? "[رابط الاستبيان]"}\n\nوبعدها نتواصل معك بإذن الله لتحديد موعد المقابلة.` };
    case "reminder":
      return { subject: `تذكير: الاستبيان المبدئي — ${job?.title ?? ""}`, body: `${hi}\nنذكّرك بتعبئة الاستبيان المبدئي الخاص بـ${role}:\n${opts.screenUrl ?? "[رابط الاستبيان]"}\n\nنتمنى تعبئته في أقرب وقت عشان نكمل إجراءات طلبك.` };
    case "interview":
      return { subject: `موعد المقابلة — ${job?.title ?? ""}`, body: `${hi}\nيسعدنا إبلاغك بتحديد موعد مقابلتك على ${role}:\n📅 ${c.interview_at ? fmtWhen(c.interview_at) : "[الموعد]"}\n💻 المقابلة عن بعد عبر الرابط:\n${c.interview_url ?? "[رابط المقابلة]"}\n\nنرجو تأكيد الحضور بالرد على هالرسالة.` };
    case "onsite":
      return { subject: `موعد المقابلة الحضورية — ${job?.title ?? ""}`, body: `${hi}\nبعد المقابلة الأولى، يسعدنا دعوتك لمقابلة حضورية على ${role}:\n📅 ${c.onsite_at ? fmtWhen(c.onsite_at) : "[الموعد]"}\n📍 [الموقع]\n\nنرجو تأكيد الحضور.` };
    case "offer":
      return { subject: `عرض عمل — ${job?.title ?? ""}`, body: `${hi}\nيسعدنا إبلاغك بقبولك في ${role}${opts.client ? ` لدى ${opts.client}` : ""} 🎉\nمرفق لك عرض العمل، نرجو مراجعته وإفادتنا بالموافقة.\n\nمبروك مقدمًا، ونتطلع للعمل معك.` };
    case "reject":
      return { subject: `بخصوص طلبك — ${job?.title ?? ""}`, body: `${hi}\nنشكرك على اهتمامك ووقتك في التقديم على ${role}. بعد المراجعة، نعتذر عن عدم المضي في طلبك في الوقت الحالي.\n\nنتمنى لك التوفيق، وبنحتفظ ببياناتك للفرص القادمة.` };
  }
}

export const waLink = (phone: string | null, text: string) => { const n = waNumber(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text)}` : null; };
export const mailLink = (email: string | null, subject: string, body: string) =>
  email ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` : null;

/** رابط إضافة المقابلة لتقويم قوقل (تضيف الموارد البشرية كضيوف من هناك) */
export function calendarLink(c: Candidate, job: HireJob | undefined, at: string, url: string | null, minutes = 30) {
  const s = new Date(at), e = new Date(s.getTime() + minutes * 60000);
  const f = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const details = [
    `مقابلة ${c.name}${job ? ` — ${job.title}` : ""}`,
    url ? `رابط المقابلة: ${url}` : "",
    c.cv_url ? `السيفي: ${c.cv_url}` : "",
    c.screen_url ? `تقرير الاستبيان: ${c.screen_url}` : "",
    c.phone ? `الجوال: ${c.phone}` : "",
  ].filter(Boolean).join("\n");
  const p = new URLSearchParams({ action: "TEMPLATE", text: `مقابلة: ${c.name}${job ? ` (${job.title})` : ""}`, dates: `${f(s)}/${f(e)}`, details, location: url ?? "" });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

/** تحويل وقت محلي من input[type=datetime-local] إلى ISO والعكس */
export const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
