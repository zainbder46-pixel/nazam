"use client";

import { useEffect, useRef, useState } from "react";
import { Bot, Copy, Loader2, MessageCircle, Mail, RefreshCw, Send, Sparkles } from "lucide-react";
import { notify } from "@/lib/undo";
import { cn } from "@/lib/utils";
import { type Candidate, type HireJob, mailLink, waLink } from "@/lib/hiring";

export type AIStatus = { ready: boolean; provider: string | null } | null;

export async function askAI(body: Record<string, unknown>): Promise<{ text?: string; error?: string; setup?: boolean; provider?: string }> {
  try {
    const r = await fetch("/api/hire-ai", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const ct = r.headers.get("content-type") ?? "";
    if (!ct.includes("json")) return { error: "انتهت الجلسة — حدّث الصفحة" };
    return await r.json();
  } catch { return { error: "ما فيه اتصال" }; }
}

export function useAIStatus() {
  const [s, setS] = useState<AIStatus>(null);
  useEffect(() => { fetch("/api/hire-ai").then((r) => r.json()).then(setS).catch(() => setS({ ready: false, provider: null })); }, []);
  return s;
}

/** عرض بسيط للماركداون (عناوين، نقاط، خط عريض، جداول) */
export function Md({ text }: { text: string }) {
  const inline = (s: string, k: number) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => p.startsWith("**") && p.endsWith("**") ? <b key={`${k}-${i}`}>{p.slice(2, -2)}</b> : <span key={`${k}-${i}`}>{p}</span>);
  const lines = text.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows: string[][] = [];
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split("|").map((x) => x.trim())); i++; }
      i--;
      out.push(<div key={i} className="overflow-x-auto my-2"><table className="text-xs border-collapse w-full">
        <tbody>{rows.map((r, ri) => <tr key={ri} className={ri === 0 ? "font-semibold bg-ink/5" : "border-t border-line"}>{r.map((c, ci) => <td key={ci} className="px-2 py-1 align-top">{inline(c, ci)}</td>)}</tr>)}</tbody>
      </table></div>);
      continue;
    }
    if (/^#{1,4}\s/.test(l)) out.push(<p key={i} className="font-semibold text-sm mt-3 mb-1">{inline(l.replace(/^#+\s/, ""), i)}</p>);
    else if (/^\s*[-•*]\s/.test(l)) out.push(<p key={i} className="text-sm leading-6 pr-4 relative"><span className="absolute right-0 text-brand">•</span>{inline(l.replace(/^\s*[-•*]\s/, ""), i)}</p>);
    else if (/^\s*\d+[).]\s/.test(l)) out.push(<p key={i} className="text-sm leading-6">{inline(l.trim(), i)}</p>);
    else if (!l.trim()) out.push(<div key={i} className="h-2" />);
    else out.push(<p key={i} className="text-sm leading-6">{inline(l, i)}</p>);
  }
  return <div>{out}</div>;
}

export function SetupCard({ canSettings }: { canSettings: boolean }) {
  return (
    <div className="rounded-2xl border border-dashed border-brand/40 bg-brand/5 p-4 space-y-2 text-sm">
      <p className="font-semibold flex items-center gap-2"><Bot size={16} /> المساعد جاهز — يحتاج تفعيل مرة وحدة (مجاني)</p>
      <ol className="list-decimal pr-5 space-y-1 text-xs text-ink/80 leading-5">
        <li>افتح aistudio.google.com بحسابك في قوقل ← «Get API key» ← «Create API key» (مجاني بدون بطاقة).</li>
        <li>افتح Vercel ← مشروع nazam ← Settings ← Environment Variables ← أضف <code className="px-1 rounded bg-ink/5">GEMINI_API_KEY</code> والصق المفتاح.</li>
        <li>من Deployments سوّ Redeploy لآخر نسخة. بعدها يشتغل المساعد هنا مباشرة.</li>
      </ol>
      <p className="text-[11px] text-muted">ملاحظة خصوصية: الطبقة المجانية من قوقل ممكن تستخدم المحتوى لتحسين منتجاتها. المساعد ما يرسل الجوالات ولا الإيميلات ولا الروابط، بس يرسل الأسماء والمراحل والملاحظات.{canSettings ? " تقدر توقفه من الإعدادات." : ""}</p>
    </div>
  );
}

type Msg = { role: "user" | "ai"; text: string };

/** تبويب المساعد: موجز اليوم، دليل مقابلة، مقارنة للمدير، ومحادثة حرة */
export function AIAgentPanel({ wsId, jobs, status, canSettings }: { wsId: string; jobs: HireJob[]; status: AIStatus; canSettings: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { return JSON.parse(sessionStorage.getItem(`hireai:${wsId}`) || "[]"); } catch { return []; } });
  const [q, setQ] = useState(""); const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState(jobs.find((j) => j.status === "open")?.id ?? "");
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { try { sessionStorage.setItem(`hireai:${wsId}`, JSON.stringify(msgs.slice(-20))); } catch {} end.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, wsId]);

  const run = async (label: string, body: Record<string, unknown>) => {
    if (busy) return;
    setMsgs((m) => [...m, { role: "user", text: label }]); setBusy(true);
    const r = await askAI({ wsId, ...body });
    setBusy(false);
    setMsgs((m) => [...m, { role: "ai", text: r.text ?? `⚠️ ${r.error ?? "صار خطأ"}` }]);
  };
  const send = () => { const t = q.trim(); if (!t) return; setQ(""); run(t, { mode: "chat", question: t, history: msgs }); };
  const jobTitle = jobs.find((j) => j.id === jobId)?.title ?? "";

  if (status && !status.ready) return <SetupCard canSettings={canSettings} />;
  return (
    <div className="space-y-3">
      <div className="card p-3 space-y-2">
        <p className="text-sm font-semibold flex items-center gap-2"><Sparkles size={15} className="text-brand" /> مساعد التوظيف {status?.provider && <span className="chip h-5 px-1.5 text-[10px] bg-ink/5 text-muted">{status.provider}</span>}</p>
        <p className="text-[11px] text-muted">يقرأ المتقدمين ويحلل ويقترح — القرار دايم للمدير. ما يغيّر أي بيانات.</p>
        <div className="flex flex-wrap gap-1.5">
          <button disabled={busy} onClick={() => run("☀️ موجز اليوم", { mode: "brief" })} className="chip h-8 px-3 border border-line text-xs hover:border-brand/40">☀️ موجز اليوم</button>
          <button disabled={busy} onClick={() => run("مين متأخر وأبدأ بمين؟", { mode: "chat", question: "مين المتأخرين؟ رتبهم حسب الأولوية وقل لي أبدأ بمين وليش، باختصار.", history: [] })} className="chip h-8 px-3 border border-line text-xs hover:border-brand/40">⏰ أبدأ بمين؟</button>
          <span className="inline-flex items-center gap-1">
            <select className="input h-8 w-auto text-xs" value={jobId} onChange={(e) => setJobId(e.target.value)}>
              {jobs.filter((j) => j.status !== "closed").map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
            </select>
            <button disabled={busy || !jobId} onClick={() => run(`📋 دليل مقابلة: ${jobTitle}`, { mode: "questions", jobId })} className="chip h-8 px-3 border border-line text-xs hover:border-brand/40">📋 دليل مقابلة</button>
            <button disabled={busy || !jobId} onClick={() => run(`⚖️ مقارنة مرشحي: ${jobTitle}`, { mode: "compare", jobId })} className="chip h-8 px-3 border border-line text-xs hover:border-brand/40">⚖️ مقارنة للمدير</button>
          </span>
          {msgs.length > 0 && <button onClick={() => setMsgs([])} className="chip h-8 px-3 text-xs text-muted mr-auto">مسح المحادثة</button>}
        </div>
      </div>

      <div className="card p-3 min-h-[200px] space-y-3">
        {!msgs.length && <p className="text-sm text-muted text-center py-10">اسأل أي شي عن المتقدمين — مثال: «مين من سكان الرياض في متدرب تمهير وما تحدد له مقابلة؟»</p>}
        {msgs.map((m, i) => (
          <div key={i} className={cn("rounded-2xl px-3 py-2", m.role === "user" ? "bg-brand/10 mr-10" : "bg-ink/[.03] ml-6")}>
            {m.role === "ai" ? <>
              <Md text={m.text} />
              <button className="text-[11px] text-muted mt-1 inline-flex items-center gap-1" onClick={() => { navigator.clipboard.writeText(m.text); notify("انسخ"); }}><Copy size={11} /> نسخ</button>
            </> : <p className="text-sm font-medium">{m.text}</p>}
          </div>
        ))}
        {busy && <p className="text-sm text-muted flex items-center gap-2"><Loader2 size={14} className="animate-spin" /> يحلل…</p>}
        <div ref={end} />
      </div>

      <div className="flex gap-2 sticky bottom-2">
        <input className="input" placeholder="اسأل المساعد…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
        <button className="btn-primary px-4" disabled={busy || !q.trim()} onClick={send}><Send size={15} /></button>
      </div>
    </div>
  );
}

/** داخل ملف المتقدم: ملخص ذكي + صياغة رسالة */
export function CandidateAI({ c, wsId, status, onSummary }: { c: Candidate; wsId: string; status: AIStatus; onSummary: (t: string) => void }) {
  const [busy, setBusy] = useState<"sum" | "msg" | null>(null);
  const [open, setOpen] = useState(false);
  const [purpose, setPurpose] = useState(""); const [channel, setChannel] = useState<"whatsapp" | "email">("whatsapp");
  const [draft, setDraft] = useState("");
  if (status && !status.ready) return null;
  const summarize = async () => {
    setBusy("sum"); const r = await askAI({ wsId, mode: "candidate", candidateId: c.id }); setBusy(null);
    if (r.text) { onSummary(r.text); setOpen(true); } else notify(r.error ?? "صار خطأ");
  };
  const write = async () => {
    if (!purpose.trim()) return notify("اكتب الغرض من الرسالة");
    setBusy("msg"); const r = await askAI({ wsId, mode: "message", candidateId: c.id, question: purpose, channel }); setBusy(null);
    if (r.text) setDraft(r.text); else notify(r.error ?? "صار خطأ");
  };
  const subj = channel === "email" ? (draft.match(/^(?:العنوان|الموضوع)\s*[:：]\s*(.+)$/m)?.[1] ?? "متابعة طلب التوظيف") : "";
  const bodyText = channel === "email" ? draft.replace(/^(?:العنوان|الموضوع)\s*[:：].*$/m, "").trim() : draft;
  return (
    <section className="rounded-xl border border-brand/30 bg-brand/[.03] p-3 space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-brand flex items-center gap-1.5"><Sparkles size={13} /> المساعد الذكي</h3>
        <button className="btn-outline h-7 px-2.5 text-xs" disabled={!!busy} onClick={summarize}>
          {busy === "sum" ? <Loader2 size={12} className="animate-spin" /> : c.ai_summary ? <RefreshCw size={12} /> : <Sparkles size={12} />} {c.ai_summary ? "حدّث الملخص" : "لخّص الملف واقترح أسئلة"}
        </button>
      </div>
      {c.ai_summary && (
        <div>
          <button className="text-[11px] text-muted" onClick={() => setOpen(!open)}>{open ? "إخفاء الملخص" : "عرض آخر ملخص"}{c.ai_summary_at ? ` · ${new Date(c.ai_summary_at).toLocaleDateString("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short" })}` : ""}</button>
          {open && <div className="mt-1 max-h-80 overflow-y-auto"><Md text={c.ai_summary} /><p className="text-[10px] text-muted mt-1">اقتراح من المساعد — مو قرار. القرار للمدير.</p></div>}
        </div>
      )}
      <div className="flex gap-1.5">
        <input className="input h-8 text-xs" placeholder="اكتب رسالة لـ… (مثال: تأكيد موعد بكرة 10 الصبح)" value={purpose} onChange={(e) => setPurpose(e.target.value)} onKeyDown={(e) => e.key === "Enter" && write()} />
        <select className="input h-8 w-24 text-xs" value={channel} onChange={(e) => setChannel(e.target.value as "whatsapp" | "email")}><option value="whatsapp">واتساب</option><option value="email">إيميل</option></select>
        <button className="btn-primary h-8 px-2.5 text-xs" disabled={!!busy} onClick={write}>{busy === "msg" ? <Loader2 size={12} className="animate-spin" /> : "اكتب"}</button>
      </div>
      {draft && (
        <div className="space-y-1.5">
          <textarea className="input min-h-[100px] py-2 text-xs leading-5" value={draft} onChange={(e) => setDraft(e.target.value)} />
          <div className="flex gap-1.5">
            {channel === "whatsapp" ? (waLink(c.phone, bodyText) ? <a href={waLink(c.phone, bodyText)!} target="_blank" rel="noreferrer" className="btn-primary h-8 px-3 text-xs flex-1"><MessageCircle size={13} /> افتح في واتساب</a> : <span className="btn-outline h-8 px-3 text-xs flex-1 opacity-50">حط الجوال</span>)
              : (mailLink(c.email, subj, bodyText) ? <a href={mailLink(c.email, subj, bodyText)!} className="btn-primary h-8 px-3 text-xs flex-1"><Mail size={13} /> افتح في الإيميل</a> : <span className="btn-outline h-8 px-3 text-xs flex-1 opacity-50">حط الإيميل</span>)}
            <button className="btn-outline h-8 px-2.5 text-xs" onClick={() => { navigator.clipboard.writeText(bodyText); notify("انسخت"); }}><Copy size={13} /></button>
          </div>
          <p className="text-[10px] text-muted">راجع الرسالة قبل الإرسال — الإرسال يكون منك.</p>
        </div>
      )}
    </section>
  );
}
