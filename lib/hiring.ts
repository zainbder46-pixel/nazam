// منطق التوظيف: المراحل، الإجراء الجاي على كل متقدم، قوالب الرسائل، ورابط التقويم

export type HireStage = "new" | "screen_sent" | "screened" | "scheduling" | "interview" | "interviewed" | "onsite" | "partner" | "offer" | "closed";
export type HireOutcome = "hired" | "reserve" | "rejected" | "withdrew" | "no_reply";

export type HireJob = {
  id: string; workspace_id: string; client_id: string | null; title: string; needed: number;
  deadline: string | null; status: "open" | "paused" | "closed"; notes: string | null; created_at: string;
};
export type Candidate = {
  id: string; workspace_id: string; job_id: string | null; name: string; phone: string | null; email: string | null;
  stage: HireStage; outcome: HireOutcome | null; outcome_reason: string | null; decision: HireDecision | null;
  cv_url: string | null; screen_url: string | null; eval_url: string | null;
  interview_at: string | null; interview_url: string | null; onsite_at: string | null; partner_at: string | null;
  notes: string | null; stage_at: string; created_at: string;
};
export type HireDecision = "accepted" | "partner" | "onsite" | "reserve" | "rejected";
export const DECISIONS: { value: HireDecision; label: string }[] = [
  { value: "accepted", label: "✅ مقبول" },
  { value: "partner", label: "🤝 يوصى بمقابلة الشريك" },
  { value: "onsite", label: "🏢 يحتاج حضورية" },
  { value: "reserve", label: "🗂️ يرشح للاحتياط" },
  { value: "rejected", label: "✖️ مرفوض" },
];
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
  { k: "partner", l: "مقابلة الشريك", short: "الشريك", color: "#0d9488" },
  { k: "offer", l: "عرض عمل مرسل", short: "العرض", color: "#f59e0b" },
];
export const OUTCOMES: Record<HireOutcome, { l: string; icon: string; color: string }> = {
  hired: { l: "توظّف", icon: "🎉", color: "#16a34a" },
  reserve: { l: "مرشح احتياط", icon: "🗂️", color: "#d97706" },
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
      if (c.decision === "partner") return { text: "نسّق مقابلة الشريك", late: h > 48 };
      if (c.decision === "reserve") return { text: "انقله للاحتياط", late: h > 24 };
      return { text: "أرسل له اعتذار واقفل البطاقة", late: h > 24 };
    case "onsite":
      if (!c.onsite_at) return { text: "حط موعد المقابلة الحضورية", late: h > 48 };
      if (new Date(c.onsite_at).getTime() < now - H) return { text: "سجّل نتيجة الحضورية", late: new Date(c.onsite_at).getTime() < now - 24 * H };
      return { text: "ننتظر موعد الحضورية", late: false, soon: new Date(c.onsite_at).getTime() - now < 24 * H };
    case "partner":
      if (!c.partner_at) return { text: "حط موعد مقابلة الشريك", late: h > 48 };
      if (new Date(c.partner_at).getTime() < now - H) return { text: "سجّل نتيجة مقابلة الشريك", late: new Date(c.partner_at).getTime() < now - 24 * H };
      return { text: "ننتظر مقابلة الشريك", late: false, soon: new Date(c.partner_at).getTime() - now < 24 * H };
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

/** نص الرسالة (واتساب أو إيميل) — صيغ زين المعتمدة */
export function message(k: TemplateKey, c: Candidate, job: HireJob | undefined, opts: { screenUrl?: string; client?: string; sender?: string }) {
  const company = opts.client ? `شركة ${opts.client.replace(/^شركة\s+/, "")}` : "الشركة";
  const role = job?.title ?? "";
  const salam = "السلام عليكم ورحمة الله وبركاته";
  switch (k) {
    case "screen":
      return { subject: "طلب تسجيل بيانات", body: `${salam}\n\nنشكر لك اهتمامك بالتقديم على إحدى الفرص الوظيفية لدى ${company}.\n\nنأمل منك التكرم بتعبئة نموذج التقديم عبر الرابط التالي، واستكمال جميع البيانات المطلوبة بدقة، حيث سيتم الاعتماد على المعلومات المدخلة ضمن مرحلة الفرز والتقييم الأولي للمتقدمين\n\nتعبئة نموذج التقديم\n\n${opts.screenUrl ?? "https://forms.gle/zE9RuHhSvMTWqPqF6"}\n\nبعد استكمال النموذج وإرساله، سيقوم فريق التوظيف بمراجعة الطلب والتواصل معكم لاستكمال المراحل التالية.\n\nمع تمنياتنا لك بالتوفيق` };
    case "reminder":
      return { subject: "تذكير: طلب تسجيل بيانات", body: `${salam}\n\nنذكّركم بتعبئة نموذج التقديم لدى ${company} عبر الرابط التالي:\n\n${opts.screenUrl ?? "https://forms.gle/zE9RuHhSvMTWqPqF6"}\n\nمع تمنياتنا لك بالتوفيق` };
    case "interview":
      return { subject: `مقابلة أولية — وظيفة ${role}`, body: `${salam}\n\nنفيدكم بانه تم جدولة مقابلة اولية لكم لوظيفة (${role}) لدى ${company}\n\nوستكون المقابلة عن بعد من خلال رابط الاجتماع المرفق في هذا البريد ووفق الجدول المحدد\n\nنأمل التكرم بالرد على هذا البريد الإلكتروني لتأكيد حضوركم في الموعد المحدد.\n\nوفي حال عدم مناسبة الموعد المحدد لكم، نامل إفادتنا ليتم جدولة موعد جديد لكم .\n\nنتمنى لكم التوفيق.\n\nمع خالص التحية والتقدير،` };
    case "onsite":
      return { subject: `مقابلة حضورية — وظيفة ${role}`, body: `${salam}\n\nنفيدكم بانه تم جدولة مقابلة حضورية لكم لوظيفة (${role}) لدى ${company}${c.onsite_at ? ` يوم ${fmtWhen(c.onsite_at)}` : ""}.\n\nنأمل التكرم بالرد لتأكيد حضوركم في الموعد المحدد، وفي حال عدم مناسبته نامل إفادتنا ليتم جدولة موعد جديد لكم.\n\nنتمنى لكم التوفيق.\n\nمع خالص التحية والتقدير،` };
    case "offer":
      return { subject: `عرض عمل — وظيفة ${role}`, body: `${salam}\n\nيسعدنا إفادتكم باجتيازكم مراحل التوظيف لوظيفة (${role}) لدى ${company}، ومرفق لكم عرض العمل.\n\nنأمل التكرم بمراجعته وإفادتنا بالموافقة.\n\nمع خالص التحية والتقدير،` };
    case "reject":
      return { subject: "نتيجة المقابلة الوظيفية", body: `${salam}\n\nنشكر لكم اهتمامكم بالتقدم للوظيفة، كما نتقدم بخالص الشكر والتقدير على وقتكم وجهدكم خلال حضور المقابلة الشخصية.\n\nبعد الانتهاء من عملية التقييم والمفاضلة بين المرشحين، نعتذر لإفادتكم بعدم اجتياز المرحلة النهائية من عملية التوظيف في الوقت الحالي.\n\nكما نود إشعاركم بأنه سيتم الاحتفاظ ببياناتكم ضمن قاعدة بيانات الشركة، وسيتم التواصل معكم مستقبلًا في حال توفر فرص وظيفية مناسبة تتوافق مع مؤهلاتكم وخبراتكم.\n\nنتمنى لكم دوام التوفيق والنجاح في مسيرتكم المهنية، ونشكركم مرة أخرى على اهتمامكم ووقتكم الكريم.\n\nوتفضلوا بقبول فائق الاحترام والتقدير.` };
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
