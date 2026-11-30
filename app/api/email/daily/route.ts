import { createClient } from "@supabase/supabase-js";
import { digestEmail, emailReady, sendEmail, type DigestTask } from "@/lib/email";

// ملخص الصباح: يشتغل 7 الصبح بتوقيت الرياض من Supabase (pg_cron)
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const s = new URL(req.url).searchParams.get("s") ?? "";
  if (!emailReady()) return Response.json({ skipped: "RESEND_API_KEY مو موجود" });
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("email_digest", { p_secret: s });
  if (error) return new Response("forbidden", { status: 403 });
  const site = new URL(req.url).origin;
  let sent = 0;
  for (const u of (data ?? []) as { to: string; name: string; tasks: DigestTask[] }[]) {
    if (!u.tasks?.length) continue;
    const { subject, html } = digestEmail(u.name, u.tasks, site);
    try { if (await sendEmail(u.to, subject, html)) sent++; } catch {}
  }
  return Response.json({ sent });
}
