import { serverSupabase } from "@/lib/supabase/server";
import { SYSTEM_PROMPT, buildPrompt, callModel, type AIMode } from "@/lib/hireAI";
import { mergeSettings, type Candidate, type HireJob } from "@/lib/hiring";

// وكيل التوظيف: يقرأ بيانات المساحة بصلاحية المستخدم نفسه (RLS) ويرجع تحليل/ملخص/اقتراح — ما يكتب ولا يقرر شي
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const json = (b: unknown, status = 200) => Response.json(b, { status, headers: { "cache-control": "no-store" } });

export async function GET() {
  // هل المساعد مفعّل على السيرفر؟ (بدون كشف أي مفتاح)
  const provider = process.env.GEMINI_API_KEY ? "Gemini" : process.env.ANTHROPIC_API_KEY ? "Claude" : null;
  return json({ ready: !!provider, provider });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as {
    wsId?: string; mode?: AIMode; candidateId?: string; jobId?: string; question?: string;
    history?: { role: "user" | "ai"; text: string }[]; channel?: "whatsapp" | "email"; template?: string;
  } | null;
  if (!body?.wsId || !body.mode) return json({ error: "طلب ناقص" }, 400);

  const sb = await serverSupabase();
  const { data: auth } = await sb.auth.getUser();
  if (!auth?.user) return json({ error: "سجّل دخول أول" }, 401);
  const { data: allowed } = await sb.rpc("has_perm", { ws: body.wsId, k: "hiring.manage" });
  if (!allowed) return json({ error: "ما عندك صلاحية على التوظيف" }, 403);

  const [c, j, s, cl] = await Promise.all([
    sb.from("hire_candidates").select("*").eq("workspace_id", body.wsId).order("created_at", { ascending: false }).limit(400),
    sb.from("hire_jobs").select("*").eq("workspace_id", body.wsId),
    sb.from("hire_settings").select("settings").eq("workspace_id", body.wsId).maybeSingle(),
    sb.from("clients").select("id,name").eq("workspace_id", body.wsId),
  ]);
  const settings = mergeSettings((s.data as { settings?: object } | null)?.settings);
  if (!settings.ai_enabled) return json({ error: "المساعد موقّف من إعدادات التوظيف" }, 403);
  const cands = (c.data as Candidate[]) ?? [];
  const jobs = (j.data as HireJob[]) ?? [];
  const clientNames = Object.fromEntries(((cl.data as { id: string; name: string }[]) ?? []).map((x) => [x.id, x.name]));

  const candidate = body.candidateId ? cands.find((x) => x.id === body.candidateId) : undefined;
  if ((body.mode === "candidate" || body.mode === "message") && !candidate) return json({ error: "المتقدم مو موجود" }, 404);
  if (body.mode === "chat" && !body.question?.trim()) return json({ error: "اكتب سؤالك" }, 400);
  const norm = (x: Candidate) => [x.phone?.replace(/\D/g, "").slice(-9), x.email?.toLowerCase().trim()].filter((v) => v && v.length > 4);
  const siblings = candidate ? cands.filter((x) => x.id !== candidate.id && (norm(x).some((k) => norm(candidate).includes(k)) || x.name.trim() === candidate.name.trim())) : [];

  const prompt = buildPrompt(body.mode, {
    cands, jobs, settings, clientNames, candidate, siblings, jobId: body.jobId ?? candidate?.job_id ?? null,
    question: body.question?.slice(0, 2000), history: body.history, channel: body.channel, template: body.template,
  });

  try {
    const r = await callModel(SYSTEM_PROMPT(settings), prompt);
    // ملخص المتقدم ينحفظ عشان ما ينطلب كل مرة (عمود إضافي فقط)
    if (body.mode === "candidate" && candidate) {
      await sb.from("hire_candidates").update({ ai_summary: r.text, ai_summary_at: new Date().toISOString() }).eq("id", candidate.id);
    }
    return json(r);
  } catch (e) {
    const m = (e as Error).message;
    if (m === "no_key") return json({ error: "المساعد يحتاج تفعيل: مفتاح Gemini المجاني ما انضاف بعد", setup: true }, 503);
    if (m === "rate_limit") return json({ error: "وصلنا حد الاستخدام المجاني المؤقت — جرّب بعد دقيقة" }, 429);
    return json({ error: "المساعد ما رد، جرّب مرة ثانية", detail: m.slice(0, 200) }, 502);
  }
}
