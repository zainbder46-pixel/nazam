// وكيل التوظيف: يبني سياق المتقدمين ويكلم النموذج (Gemini المجاني افتراضيًا، أو Claude لو انحط مفتاحه)
// القاعدة: الوكيل يحلل ويلخص ويقترح — ما يقرر. القرار للمدير.
import type { Candidate, HireJob, HireSettings } from "./hiring";
import { DECISIONS, OUTCOMES, STAGES, mergeSettings, nextAction, reserveReview } from "./hiring";

export type AIMode = "brief" | "candidate" | "chat" | "message" | "compare" | "questions";

export const SYSTEM_PROMPT = (s: HireSettings) => `أنت «مساعد التوظيف» داخل نظام رفد الأعمال للاستشارات الإدارية. رفد تدير التوظيف لعملائها (مثل وثقى للاستشارات المهنية).
المستخدم منسّق توظيف ينسق وينفذ ويتابع، والمدير هو اللي يعتمد المعايير والقرارات والرواتب والشروط.

قواعد ثابتة لا تخالفها:
- أنت تحلل وتلخص وتقترح فقط. لا تقرر قبول أو رفض أو احتياط أحد، ولا تكتب كأن القرار انتخذ. استخدم صيغ مثل «نقاط تساعد المدير» و«مقترح للمراجعة».
- لا تخترع معايير تقييم. لو ما فيه معايير معتمدة قل ذلك، واكتفِ بما هو مكتوب في بيانات المتقدم.
- الاحتياط ليس رفضًا، وعدم القرار ليس رفضًا، وعدم الرد ليس رفضًا.
- الشخص ممكن يتقدم لأكثر من وظيفة: فرّق بين ملف الشخص وترشيحه لكل وظيفة.
- المدد المعتمدة: تذكير الاستبيان بعد ${s.screen_reminder_hours} ساعة، الاعتذار بعد ${s.reject_wait_days} أيام من القرار ومع مراجعة، مراجعة الاحتياط بعد ${s.reserve_review_days} يوم.
- لا تختلق معلومات غير موجودة في البيانات. لو معلومة ناقصة قل إنها ناقصة.
- اكتب بالعربية. رسائل واتساب بلهجة سعودية مهذبة، والرسمي والإيميل بالفصحى.
- خلك مختصر ومرتب: عناوين قصيرة ونقاط، بدون مقدمات.`;

const fmt = (iso: string | null | undefined) => iso ? new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Riyadh" }).format(new Date(iso)) : "";

/** سطر مختصر لكل متقدم — بدون جوال ولا إيميل ولا روابط (خصوصية) */
export function candLine(c: Candidate, job: HireJob | undefined, s: HireSettings, full = false) {
  const stage = c.stage === "closed" ? `مقفل: ${c.outcome ? OUTCOMES[c.outcome].l : ""}` : STAGES.find((x) => x.k === c.stage)?.l;
  const a = c.stage === "closed" ? reserveReview(c, s) : nextAction(c, s);
  const days = Math.floor((Date.now() - new Date(c.stage_at).getTime()) / 86400000);
  const parts = [
    `• ${c.name} — ${job?.title ?? "بدون وظيفة"}`,
    `المرحلة: ${stage} (${days} يوم)`,
    c.decision ? `قرار الموارد البشرية: ${DECISIONS.find((d) => d.value === c.decision)?.label.replace(/^\S+\s/, "")}` : "",
    a ? `المطلوب: ${a.text}${a.late ? " [متأخر]" : ""}` : "",
    c.interview_at ? `المقابلة: ${fmt(c.interview_at)}` : "",
    c.city ? `المدينة: ${c.city}` : "", c.source ? `المصدر: ${c.source}` : "",
    c.outcome_reason ? `السبب/الملاحظة: ${c.outcome_reason}` : "",
    c.cv_url ? "عنده سيفي" : "بدون سيفي", c.screen_url ? "عنده تقرير استبيان" : "", c.eval_url ? "عنده تقرير مقابلة" : "",
  ].filter(Boolean);
  let out = parts.join(" | ");
  const notes = (c.notes ?? "").trim();
  if (notes) out += `\n  ملاحظات: ${full ? notes : notes.slice(0, 220)}`;
  const sc = c.scores && Object.keys(c.scores).length ? Object.entries(c.scores).map(([k, v]) => `${k}: ${v.score ?? "-"}/5${v.note ? ` (${v.note})` : ""}`).join("، ") : "";
  if (sc) out += `\n  تقييم المقابلة: ${sc}`;
  return out;
}

export function buildPrompt(mode: AIMode, d: {
  cands: Candidate[]; jobs: HireJob[]; settings: HireSettings; clientNames: Record<string, string>;
  candidate?: Candidate; siblings?: Candidate[]; jobId?: string | null; question?: string; history?: { role: "user" | "ai"; text: string }[];
  template?: string; channel?: "whatsapp" | "email";
}) {
  const s = d.settings;
  const jobById = new Map(d.jobs.map((j) => [j.id, j]));
  const jobLine = (j: HireJob) => `• ${j.title}${j.client_id ? ` — العميل: ${d.clientNames[j.client_id] ?? ""}` : ""} | المطلوب: ${j.needed} | الحالة: ${j.status === "open" ? "مفتوح" : j.status === "paused" ? "موقوف" : "مقفل"}${j.deadline ? ` | المهلة: ${j.deadline}` : ""}${j.notes ? `\n  ملاحظات الوظيفة: ${j.notes.slice(0, 300)}` : ""}`;
  const today = new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Riyadh" }).format(new Date());
  const active = d.cands.filter((c) => c.stage !== "closed");
  const head = `اليوم: ${today}\n\nالوظائف:\n${d.jobs.filter((j) => j.status !== "closed").map(jobLine).join("\n") || "لا يوجد"}`;

  switch (mode) {
    case "brief": {
      const reserve = d.cands.filter((c) => c.outcome === "reserve");
      return `${head}\n\nالمتقدمين في الدورة (${active.length}):\n${active.map((c) => candLine(c, jobById.get(c.job_id ?? ""), s)).join("\n")}\n\nالاحتياط (${reserve.length}):\n${reserve.map((c) => candLine(c, jobById.get(c.job_id ?? ""), s)).join("\n") || "لا يوجد"}\n\nالمطلوب: سوّ لي «موجز اليوم» للتوظيف:\n1) أهم ٥ إجراءات اليوم بالترتيب (اسم المتقدم + الإجراء + ليش)\n2) المقابلات القريبة\n3) اللي ينتظرون قرار المدير — اعرضهم كقائمة للمدير بدون ما تقترح القرار نفسه\n4) أي خطر أو اختناق في الرحلة (وظيفة متأخرة، مرحلة مزدحمة)\n5) فكرة وحدة تسرّع الشغل هالأسبوع`;
    }
    case "candidate": {
      const c = d.candidate!;
      const sib = (d.siblings ?? []).map((x) => candLine(x, jobById.get(x.job_id ?? ""), s)).join("\n");
      const job = jobById.get(c.job_id ?? "");
      return `${head}\n\nالمتقدم:\n${candLine(c, job, s, true)}${sib ? `\n\nترشيحاته الأخرى:\n${sib}` : ""}\n\nالمطلوب (للمنسق والمدير، بدون قرار):\n1) ملخص الملف في ٣ أسطر\n2) نقاط القوة الظاهرة من البيانات، ونقاط تحتاج توضيح\n3) ٥ أسئلة مقابلة مقترحة مرتبطة بالوظيفة (${job?.title ?? ""}) وبالنقاط اللي تحتاج توضيح\n4) الخطوة الجاية المقترحة في الرحلة\n5) ملاحظات تساعد المدير يقرر (بدون ما تقرر عنه)`;
    }
    case "questions": {
      const job = d.jobs.find((j) => j.id === d.jobId);
      return `${head}\n\nالمطلوب: اقترح دليل مقابلة لوظيفة «${job?.title ?? ""}»${job?.notes ? ` (متطلباتها: ${job.notes})` : ""}: ١٠ أسئلة مرتبة (تعريفية، فنية، سلوكية، ختامية) ولكل سؤال وش نبي نسمع منه. ونبّه إن معايير التقييم يعتمدها المدير.`;
    }
    case "compare": {
      const job = d.jobs.find((j) => j.id === d.jobId);
      const list = d.cands.filter((c) => c.job_id === d.jobId && (c.stage !== "closed" || c.outcome === "reserve"));
      return `${head}\n\nالوظيفة: ${job ? jobLine(job) : ""}\n\nالمرشحين:\n${list.map((c) => candLine(c, job, s, true)).join("\n")}\n\nالمطلوب: جدول مقارنة يساعد المدير (الاسم، المرحلة، أبرز ما في الملف، نقاط تحتاج توضيح، الناقص من البيانات). بعده: وش المعلومات اللي لو اكتملت تسهّل على المدير القرار. لا ترتّب المرشحين كقرار ولا تقل مين يتقبل.`;
    }
    case "message": {
      const c = d.candidate!;
      const job = jobById.get(c.job_id ?? "");
      return `المتقدم: ${c.name} — وظيفة ${job?.title ?? ""}${job?.client_id ? ` لدى ${d.clientNames[job.client_id] ?? ""}` : ""}\nالمرحلة: ${STAGES.find((x) => x.k === c.stage)?.l ?? c.stage}${c.interview_at ? `\nموعد المقابلة: ${fmt(c.interview_at)}` : ""}${c.interview_url ? "\n(عنده رابط مقابلة)" : ""}\n\nالمطلوب: اكتب رسالة ${d.channel === "email" ? "إيميل رسمية بالفصحى مع عنوان" : "واتساب قصيرة بلهجة سعودية مهذبة"} لهالغرض: ${d.question || d.template || "متابعة"}.\nاكتب الرسالة نفسها بس، بدون شرح.`;
    }
    case "chat":
    default: {
      const all = d.cands.map((c) => candLine(c, jobById.get(c.job_id ?? ""), s)).join("\n");
      const hist = (d.history ?? []).slice(-8).map((h) => `${h.role === "user" ? "المنسق" : "المساعد"}: ${h.text}`).join("\n\n");
      return `${head}\n\nكل المتقدمين (${d.cands.length}):\n${all}\n\n${hist ? `المحادثة السابقة:\n${hist}\n\n` : ""}سؤال المنسق الحين: ${d.question}`;
    }
  }
}

export type AIResult = { text: string; provider: string; model: string };

/** يطلع النص من رد واجهة Interactions (أو generateContent القديمة) مهما كان شكلها */
function extractText(j: unknown): string {
  const o = j as Record<string, unknown>;
  if (typeof o?.output_text === "string") return o.output_text;
  const texts: string[] = [];
  const walk = (v: unknown, inModel: boolean) => {
    if (!v || typeof v !== "object") return;
    if (Array.isArray(v)) { v.forEach((x) => walk(x, inModel)); return; }
    const r = v as Record<string, unknown>;
    const isThought = r.type === "thought" || r.thought === true;
    if (isThought) return;
    if (typeof r.text === "string" && (r.type === "text" || r.type === undefined)) texts.push(r.text);
    for (const [k, x] of Object.entries(r)) if (!["input", "usage", "text", "system_instruction", "generation_config", "previous_interaction_id"].includes(k)) walk(x, inModel);
  };
  walk(o.steps ?? o.outputs ?? o.output ?? o.candidates ?? o, true);
  return texts.join("").trim();
}

export async function callModel(system: string, prompt: string): Promise<AIResult> {
  const gKey = process.env.GEMINI_API_KEY;
  const aKey = process.env.ANTHROPIC_API_KEY;
  if (gKey) {
    const model = process.env.GEMINI_MODEL || "gemini-4-hydrogen";
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": gKey, "Api-Revision": "2026-05-20" },
      body: JSON.stringify({ model, system_instruction: system, input: prompt, generation_config: { max_output_tokens: 3000 } }),
    });
    if (r.ok) {
      const text = extractText(await r.json());
      if (text) return { text, provider: "Gemini", model };
    }
    // احتياط: الواجهة القديمة لو الجديدة ما ردت
    const r2 = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": gKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: 3000 } }),
    });
    if (!r2.ok) {
      const msg = await r.text().catch(() => "");
      if (r.status === 429 || r2.status === 429) throw new Error("rate_limit");
      throw new Error(`gemini_${r.status}_${r2.status}: ${msg.slice(0, 200)}`);
    }
    const text = extractText(await r2.json());
    if (!text) throw new Error("empty");
    return { text, provider: "Gemini", model };
  }
  if (aKey) {
    const model = process.env.ANTHROPIC_MODEL || "claude-haiku-5-5";
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": aKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model, max_tokens: 3000, system, messages: [{ role: "user", content: prompt }] }),
    });
    if (r.status === 429) throw new Error("rate_limit");
    if (!r.ok) throw new Error(`claude_${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json() as { content?: { type: string; text?: string }[] };
    return { text: (j.content ?? []).filter((b) => b.type === "text").map((b) => b.text).join("").trim(), provider: "Claude", model };
  }
  throw new Error("no_key");
}

export { mergeSettings };
