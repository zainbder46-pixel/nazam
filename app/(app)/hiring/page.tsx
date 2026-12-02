"use client";

import { useCallback, useEffect, useState } from "react";
import { Briefcase, CalendarPlus, Copy, ExternalLink, FileText, Link2, Mail, MessageCircle, Pencil, Plus, Trash2, UserPlus } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ClientSelect, clientName } from "@/components/Clients";
import { Drawer, Empty, Modal, PageHeader, Segmented, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { notify } from "@/lib/undo";
import { permError } from "@/lib/perms";
import { cn } from "@/lib/utils";
import {
  type Candidate, type HireEvent, type HireJob, type HireLink, type HireOutcome, type HireStage, type TemplateKey,
  DECISIONS, OUTCOMES, STAGES, TEMPLATES, calendarLink, daysIn, fmtWhen, fromLocalInput, mailLink, message, nextAction, stageInfo, stageLabel, toLocalInput, waLink,
} from "@/lib/hiring";

type View = "todo" | "board" | "closed";

export default function HiringPage() {
  const { ws, can, clients, profile, members } = useApp();
  const [jobs, setJobs] = useState<HireJob[]>([]);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [links, setLinks] = useState<HireLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [jobF, setJobF] = useState<string | null>(null);
  const [view, setView] = useState<View>("todo");
  const [open, setOpen] = useState<string | null>(null);
  const [jobModal, setJobModal] = useState<HireJob | "new" | null>(null);
  const [linkModal, setLinkModal] = useState<HireLink | "new" | null>(null);
  const [newCand, setNewCand] = useState(false);
  const [showClosedJobs, setShowClosedJobs] = useState(false);

  const load = useCallback(async () => {
    if (!ws) return;
    const sb = supabase();
    const [j, c, l] = await Promise.all([
      sb.from("hire_jobs").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }),
      sb.from("hire_candidates").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }),
      sb.from("hire_links").select("*").eq("workspace_id", ws.id).order("position"),
    ]);
    setJobs((j.data as HireJob[]) ?? []); setCands((c.data as Candidate[]) ?? []); setLinks((l.data as HireLink[]) ?? []);
    setLoading(false);
  }, [ws?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); setJobF(null); load(); }, [load]);

  const update = async (id: string, p: Partial<Candidate>) => {
    setCands((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const { data, error } = await supabase().from("hire_candidates").update(p).eq("id", id).select().single();
    if (error) { notify(permError(error.message)); load(); return; }
    setCands((cs) => cs.map((c) => (c.id === id ? (data as Candidate) : c)));
  };

  if (!ws) return null;
  if (ws.is_personal) return <Empty icon="👔" title="التوظيف لمساحات الفريق" hint="بدّل لمساحة رفد من فوق" />;
  if (!can("hiring.manage")) return <Empty icon="🔒" title="ما عندك صلاحية على التوظيف" hint="اطلبها من مالك المساحة" />;

  const jobById = new Map(jobs.map((j) => [j.id, j]));
  const scoped = cands.filter((c) => !jobF || c.job_id === jobF);
  const active = scoped.filter((c) => c.stage !== "closed");
  const closed = scoped.filter((c) => c.stage === "closed");
  const withAction = active.map((c) => ({ c, a: nextAction(c) }));
  const todo = withAction.sort((x, y) =>
    Number(!!y.a?.late) - Number(!!x.a?.late) || Number(!!y.a?.soon) - Number(!!x.a?.soon) || new Date(x.c.stage_at).getTime() - new Date(y.c.stage_at).getTime());
  const lateN = withAction.filter((x) => x.a?.late).length;
  const today = new Date().toDateString();
  const interviewsToday = active.filter((c) => (c.stage === "interview" && c.interview_at && new Date(c.interview_at).toDateString() === today)
    || (c.stage === "onsite" && c.onsite_at && new Date(c.onsite_at).toDateString() === today)
    || (c.stage === "partner" && c.partner_at && new Date(c.partner_at).toDateString() === today));
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const hiredMonth = closed.filter((c) => c.outcome === "hired" && new Date(c.stage_at) >= monthStart).length;
  const screenLink = links.find((l) => l.kind === "screen")?.url;
  const sender = profile?.full_name?.split(" ")[0];
  const openJobs = jobs.filter((j) => j.status !== "closed");
  const current = open ? cands.find((c) => c.id === open) ?? null : null;

  return (
    <div>
      <PageHeader title="التوظيف" subtitle={`${ws.icon} ${ws.name} · ${active.length} متقدم في الدورة`}
        actions={<>
          <button className="btn-outline" onClick={() => setJobModal("new")}><Briefcase size={15} /> طلب توظيف</button>
          <button className="btn-primary" onClick={() => setNewCand(true)} disabled={!jobs.length}><UserPlus size={15} /> متقدم</button>
        </>} />

      {/* روابط الملفات */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <span className="text-xs text-muted flex items-center gap-1"><Link2 size={13} /> ملفاتي:</span>
        {links.map((l) => (
          <span key={l.id} className="group inline-flex items-center rounded-xl border border-line bg-surface hover:border-brand/40">
            <a href={l.url} target="_blank" rel="noreferrer" className="h-8 px-3 text-xs flex items-center gap-1.5">
              {l.kind === "screen" ? "📋" : l.kind === "eval" ? "✅" : "🔗"} {l.title}
            </a>
            <button onClick={() => setLinkModal(l)} className="hidden group-hover:flex h-8 w-7 items-center justify-center text-muted hover:text-ink"><Pencil size={12} /></button>
          </span>
        ))}
        <button className="h-8 px-3 rounded-xl border border-dashed border-line text-xs text-muted hover:text-brand hover:border-brand/40" onClick={() => setLinkModal("new")}>+ رابط</button>
      </div>

      {loading ? <Spinner /> : !jobs.length ? (
        <Empty icon="👔" title="ابدأ بطلب توظيف" hint="مثال: «محاسب» لعميل وثقى — بعدها تضيف المتقدمين تحته"
          action={<button className="btn-primary" onClick={() => setJobModal("new")}><Plus size={15} /> طلب توظيف</button>} />
      ) : (<>
        {/* طلبات التوظيف */}
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-1 px-1">
          <button onClick={() => setJobF(null)} className={cn("shrink-0 rounded-2xl border px-4 py-2.5 text-right", !jobF ? "border-brand bg-brand/5" : "border-line bg-surface")}>
            <p className="text-sm font-semibold">كل الطلبات</p>
            <p className="text-[11px] text-muted">{cands.filter((c) => c.stage !== "closed").length} في الدورة</p>
          </button>
          {(showClosedJobs ? jobs : openJobs).map((j) => {
            const js = cands.filter((c) => c.job_id === j.id);
            const hired = js.filter((c) => c.outcome === "hired").length;
            const late = js.filter((c) => c.stage !== "closed" && nextAction(c)?.late).length;
            return (
              <div key={j.id} className={cn("group shrink-0 rounded-2xl border px-4 py-2.5 text-right relative", jobF === j.id ? "border-brand bg-brand/5" : "border-line bg-surface", j.status !== "open" && "opacity-60")}>
                <button onClick={() => setJobF(jobF === j.id ? null : j.id)} className="text-right">
                  <p className="text-sm font-semibold">{j.title}{j.status === "paused" ? " ⏸" : j.status === "closed" ? " 🔒" : ""}</p>
                  <p className="text-[11px] text-muted">
                    {j.client_id ? `${clientName(clients, j.client_id)} · ` : ""}{js.filter((c) => c.stage !== "closed").length} في الدورة · توظّف {hired}/{j.needed}
                    {late > 0 && <span className="text-red-600"> · ⏰ {late}</span>}
                  </p>
                </button>
                <button onClick={() => setJobModal(j)} className="absolute top-1.5 left-1.5 hidden group-hover:flex icon-btn h-6 w-6"><Pencil size={12} /></button>
              </div>
            );
          })}
          {jobs.length > openJobs.length && (
            <button onClick={() => setShowClosedJobs(!showClosedJobs)} className="shrink-0 text-xs text-muted px-2">{showClosedJobs ? "إخفاء المقفلة" : `+ ${jobs.length - openJobs.length} مقفلة`}</button>
          )}
        </div>

        {/* مؤشرات */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-5">
          {[
            { l: "يحتاج إجراء متأخر", v: lateN, c: lateN ? "text-red-600" : "text-muted" },
            { l: "مقابلات اليوم", v: interviewsToday.length, c: interviewsToday.length ? "text-violet-600" : "text-muted" },
            { l: "عروض تنتظر رد", v: active.filter((c) => c.stage === "offer").length, c: "text-amber-600" },
            { l: "توظّفوا هالشهر", v: hiredMonth, c: hiredMonth ? "text-green-600" : "text-muted" },
          ].map((x) => (
            <div key={x.l} className="card p-3"><p className="text-[11px] text-muted">{x.l}</p><p className={cn("text-2xl font-bold", x.c)}>{x.v}</p></div>
          ))}
        </div>

        <div className="flex items-center justify-between mb-3">
          <Segmented value={view} onChange={setView} options={[
            { value: "todo", label: `مطلوب مني (${active.length})` }, { value: "board", label: "المراحل" }, { value: "closed", label: `المقفلة (${closed.length})` },
          ]} />
        </div>

        {view === "todo" && (
          <div className="card p-2">
            {!todo.length ? <Empty icon="✅" title="ما فيه متقدمين في الدورة" hint="أضف متقدم من الزر فوق" />
              : todo.map(({ c, a }) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={a} showJob={!jobF} onOpen={() => setOpen(c.id)} />)}
          </div>
        )}

        {view === "board" && (
          <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
            {STAGES.map((s) => {
              const list = active.filter((c) => c.stage === s.k);
              return (
                <div key={s.k} className="w-64 shrink-0 rounded-2xl bg-ink/[.03] p-2">
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                    <span className="text-sm font-semibold">{s.l}</span>
                    <span className="text-xs text-muted mr-auto">{list.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {list.map((c) => {
                      const a = nextAction(c);
                      return (
                        <button key={c.id} onClick={() => setOpen(c.id)} className="w-full text-right card p-2.5 hover:border-brand/40">
                          <p className="text-sm font-medium truncate">{c.name}</p>
                          {!jobF && <p className="text-[11px] text-muted truncate">{jobById.get(c.job_id ?? "")?.title}</p>}
                          <p className={cn("text-[11px] mt-1", a?.late ? "text-red-600 font-medium" : a?.soon ? "text-amber-600" : "text-muted")}>
                            {a?.late ? "⏰ " : ""}{a?.text} · {daysIn(c) ? `${daysIn(c)} يوم` : "اليوم"}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {view === "closed" && (
          <div className="card p-2">
            {!closed.length ? <p className="text-sm text-muted p-4">ما فيه بطاقات مقفلة</p>
              : closed.map((c) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={null} showJob={!jobF} onOpen={() => setOpen(c.id)} />)}
          </div>
        )}
      </>)}

      <CandidateDrawer c={current} job={current ? jobById.get(current.job_id ?? "") : undefined} jobs={jobs} onClose={() => setOpen(null)}
        update={update} screenUrl={screenLink} sender={sender} clients={clients} members={members}
        onDeleted={() => { setOpen(null); load(); }} canDelete={can("hiring.manage")} />

      <NewCandidate open={newCand} onClose={() => setNewCand(false)} jobs={openJobs} defaultJob={jobF} wsId={ws.id}
        onCreated={(c) => { setCands((cs) => [c, ...cs]); setNewCand(false); setOpen(c.id); }} />
      <JobModal value={jobModal} onClose={() => setJobModal(null)} wsId={ws.id} clients={clients}
        hasCandidates={(id) => cands.some((c) => c.job_id === id)} onSaved={async () => { setJobModal(null); await load(); }} />
      <LinkModal value={linkModal} onClose={() => setLinkModal(null)} wsId={ws.id} count={links.length} onSaved={async () => { setLinkModal(null); await load(); }} />
    </div>
  );
}

/* ---------------- صف متقدم ---------------- */
function Row({ c, job, action, showJob, onOpen }: { c: Candidate; job?: HireJob; action: ReturnType<typeof nextAction>; showJob: boolean; onOpen: () => void }) {
  const s = stageInfo(c.stage);
  const o = c.outcome ? OUTCOMES[c.outcome] : null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <div onClick={onOpen} className="flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-ink/[.03] cursor-pointer">
      <div className="h-9 w-9 shrink-0 rounded-full grid place-items-center text-sm font-semibold text-white" style={{ background: o?.color ?? s?.color ?? "#64748b" }}>
        {c.name.trim()[0]}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate">{c.name}{showJob && job ? <span className="font-normal text-muted"> · {job.title}</span> : null}</p>
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]">
          <span className="chip font-medium" style={{ background: (o?.color ?? s?.color ?? "#64748b") + "1a", color: o?.color ?? s?.color }}>{o ? `${o.icon} ${o.l}` : s?.l}</span>
          {action && <span className={cn(action.late ? "text-red-600 font-medium" : action.soon ? "text-amber-600 font-medium" : "text-muted")}>{action.late ? "⏰ " : action.soon ? "🔔 " : ""}{action.text}</span>}
          {c.stage === "interview" && c.interview_at && <span className="text-muted">· {fmtWhen(c.interview_at)}</span>}
          {!o && <span className="text-muted/70">· {daysIn(c) ? `${daysIn(c)} يوم بالمرحلة` : "اليوم"}</span>}
          {o && c.outcome_reason && <span className="text-muted truncate">· {c.outcome_reason}</span>}
        </div>
      </div>
      <div className="flex items-center gap-0.5 shrink-0" onClick={stop}>
        {c.cv_url && <a href={c.cv_url} target="_blank" rel="noreferrer" title="السيفي" className="icon-btn h-8 w-8"><FileText size={15} /></a>}
        {c.screen_url && <a href={c.screen_url} target="_blank" rel="noreferrer" title="تقرير الاستبيان" className="icon-btn h-8 w-8 text-sky-600">📋</a>}
        {c.eval_url && <a href={c.eval_url} target="_blank" rel="noreferrer" title="تقرير المقابلة" className="icon-btn h-8 w-8 text-green-600">✅</a>}
      </div>
    </div>
  );
}

/* ---------------- تفاصيل المتقدم ---------------- */
function CandidateDrawer({ c, job, jobs, onClose, update, screenUrl, sender, clients, onDeleted, canDelete }: {
  c: Candidate | null; job?: HireJob; jobs: HireJob[]; onClose: () => void; update: (id: string, p: Partial<Candidate>) => Promise<void>;
  screenUrl?: string; sender?: string; clients: ReturnType<typeof useApp>["clients"]; members: ReturnType<typeof useApp>["members"];
  onDeleted: () => void; canDelete: boolean;
}) {
  const [events, setEvents] = useState<HireEvent[]>([]);
  const [closing, setClosing] = useState<HireOutcome | null>(null);
  const [reason, setReason] = useState("");
  const [tpl, setTpl] = useState<TemplateKey>("screen");

  useEffect(() => {
    if (!c) return;
    supabase().from("hire_events").select("*").eq("candidate_id", c.id).order("created_at", { ascending: false }).then(({ data }) => setEvents((data as HireEvent[]) ?? []));
    // القالب المناسب للمرحلة
    setTpl(c.stage === "new" ? "screen" : c.stage === "screen_sent" ? "reminder" : c.stage === "interview" || c.stage === "scheduling" || c.stage === "screened" ? "interview"
      : c.stage === "onsite" ? "onsite" : c.stage === "offer" || c.decision === "accepted" ? "offer" : c.decision === "rejected" || c.decision === "reserve" ? "reject" : c.stage === "partner" ? "interview" : "screen");
  }, [c?.id, c?.stage, c?.outcome]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return <Drawer open={false} onClose={onClose}>{null}</Drawer>;
  const a = nextAction(c);
  const idx = STAGES.findIndex((s) => s.k === c.stage);
  const msg = message(tpl, c, job, { screenUrl, client: job?.client_id ? clientName(clients, job.client_id) : undefined, sender });
  const wa = waLink(c.phone, msg.body);
  const mail = mailLink(c.email, msg.subject, msg.body);
  const field = (k: keyof Candidate) => ({
    defaultValue: (c[k] as string) ?? "",
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { const v = e.target.value.trim() || null; if (v !== (c[k] ?? null)) update(c.id, { [k]: v } as Partial<Candidate>); },
  });
  const go = (s: HireStage) => update(c.id, { stage: s, outcome: null, outcome_reason: null });
  const advance = () => {
    if (c.stage === "interviewed") {
      if (c.decision === "accepted") return go("offer");
      if (c.decision === "onsite") return go("onsite");
      if (c.decision === "partner") return go("partner");
      if (c.decision === "reserve") { setReason("يرشح للاحتياط بعد المقابلة"); return setClosing("reserve"); }
      if (c.decision === "rejected") { setReason("رفض بعد المقابلة"); return setClosing("rejected"); }
      return notify("حدد قرار الموارد البشرية أول");
    }
    if (c.stage === "onsite" || c.stage === "partner") return go("offer");
    if (c.stage === "offer") { setReason(""); return setClosing("hired"); }
    const next = STAGES[idx + 1]; if (next) go(next.k);
  };
  const close = async () => {
    if (!closing) return;
    if (closing !== "hired" && reason.trim().length < 2) return notify("اكتب السبب");
    await update(c.id, { stage: "closed", outcome: closing, outcome_reason: reason.trim() || null });
    setClosing(null); setReason("");
  };
  const del = async () => {
    if (!confirm(`حذف ${c.name} نهائيًا؟`)) return;
    const { error } = await supabase().from("hire_candidates").delete().eq("id", c.id);
    if (error) return notify(permError(error.message));
    onDeleted();
  };
  const copy = async () => { await navigator.clipboard.writeText(msg.body); notify("انسخت الرسالة"); };
  const nextLabel = c.stage === "offer" ? "🎉 توظّف" : c.stage === "interviewed" ? "حسب القرار ←" : STAGES[idx + 1] ? `${STAGES[idx + 1].short} ←` : null;

  return (
    <Drawer open={!!c} onClose={onClose}>
      <div key={c.id} className="p-5 space-y-5">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <input className="text-xl font-bold bg-transparent outline-none w-full" {...field("name")} />
            <select className="text-xs text-muted bg-transparent outline-none mt-0.5" value={c.job_id ?? ""} onChange={(e) => update(c.id, { job_id: e.target.value || null })}>
              {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}{j.client_id ? ` — ${clientName(clients, j.client_id)}` : ""}</option>)}
            </select>
          </div>
          <button className="icon-btn" onClick={onClose}>✕</button>
        </div>

        {/* المراحل */}
        {c.stage !== "closed" ? (
          <div>
            <div className="flex gap-1">
              {STAGES.map((s, i) => (
                <button key={s.k} title={s.l} onClick={() => go(s.k)} className="flex-1 h-1.5 rounded-full transition" style={{ background: i <= idx ? s.color : "rgb(var(--line))" }} />
              ))}
            </div>
            <div className="flex items-center justify-between mt-2">
              <p className="text-sm font-semibold" style={{ color: stageInfo(c.stage)?.color }}>{stageLabel(c)} <span className="text-xs font-normal text-muted">· {daysIn(c) ? `${daysIn(c)} يوم` : "اليوم"}</span></p>
              {nextLabel && <button className="btn-primary h-8 px-3 text-xs" onClick={advance}>{nextLabel}</button>}
            </div>
            {a && <p className={cn("mt-2 rounded-xl px-3 py-2 text-sm", a.late ? "bg-red-500/10 text-red-700" : a.soon ? "bg-amber-500/10 text-amber-800" : "bg-ink/[.04] text-muted")}>
              {a.late ? "⏰ " : a.soon ? "🔔 " : "👉 "}{a.text}</p>}
            <div className="flex flex-wrap gap-1.5 mt-3">
              {(["reserve", "rejected", "withdrew", "no_reply"] as HireOutcome[]).map((o) => (
                <button key={o} onClick={() => { setReason(""); setClosing(o); }} className="chip border border-line h-7 px-2.5 text-xs text-muted hover:text-ink">{OUTCOMES[o].icon} {OUTCOMES[o].l}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: OUTCOMES[c.outcome!].color + "1a" }}>
            <p className="font-semibold" style={{ color: OUTCOMES[c.outcome!].color }}>{OUTCOMES[c.outcome!].icon} {OUTCOMES[c.outcome!].l}</p>
            {c.outcome_reason && <p className="text-muted text-xs mt-0.5">{c.outcome_reason}</p>}
            <button className="text-xs text-brand mt-1" onClick={() => go("new")}>رجّعه للدورة</button>
          </div>
        )}

        {/* التواصل */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">التواصل</h3>
          <div className="grid grid-cols-2 gap-2">
            <input className="input" dir="ltr" placeholder="05xxxxxxxx" {...field("phone")} />
            <input className="input" dir="ltr" placeholder="email@…" type="email" {...field("email")} />
          </div>
          <div className="rounded-xl border border-line p-2.5 space-y-2">
            <div className="flex flex-wrap gap-1">
              {TEMPLATES.map((t) => (
                <button key={t.k} onClick={() => setTpl(t.k)} className={cn("chip h-6 px-2 text-[11px]", tpl === t.k ? "bg-brand text-white" : "bg-ink/5 text-muted")}>{t.l}</button>
              ))}
            </div>
            <p className="text-xs text-muted whitespace-pre-line leading-5 max-h-32 overflow-y-auto">{msg.body}</p>
            <div className="flex gap-1.5">
              {wa ? <a href={wa} target="_blank" rel="noreferrer" className="btn-primary h-8 px-3 text-xs flex-1"><MessageCircle size={14} /> واتساب</a>
                : <span className="btn-outline h-8 px-3 text-xs flex-1 opacity-50">حط الجوال</span>}
              {mail ? <a href={mail} className="btn-outline h-8 px-3 text-xs flex-1"><Mail size={14} /> إيميل</a>
                : <span className="btn-outline h-8 px-3 text-xs flex-1 opacity-50">حط الإيميل</span>}
              <button onClick={copy} className="btn-outline h-8 px-2.5 text-xs" title="نسخ"><Copy size={14} /></button>
            </div>
            {tpl === "screen" && !screenUrl && <p className="text-[11px] text-amber-700">أضف رابط الاستبيان المبدئي من «ملفاتي» فوق واختر نوعه «الاستبيان المبدئي» عشان ينحط في الرسالة</p>}
          </div>
        </section>

        {/* الملفات */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">الملفات</h3>
          {([["cv_url", "📄 السيفي"], ["screen_url", "📋 تقرير الاستبيان"], ["eval_url", "✅ تقرير المقابلة"]] as [keyof Candidate, string][]).map(([k, l]) => (
            <div key={k} className="flex items-center gap-2">
              <span className="text-xs w-28 shrink-0">{l}</span>
              <input className="input h-9 text-xs" dir="ltr" placeholder="الصق الرابط" {...field(k)} />
              {c[k] ? <a href={c[k] as string} target="_blank" rel="noreferrer" className="icon-btn h-9 w-9 shrink-0"><ExternalLink size={14} /></a> : <span className="w-9 shrink-0" />}
            </div>
          ))}
        </section>

        {/* المقابلة */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">المقابلة (عن بعد)</h3>
          <div className="grid grid-cols-2 gap-2">
            <input type="datetime-local" className="input h-9 text-xs" defaultValue={toLocalInput(c.interview_at)}
              onBlur={(e) => { const v = fromLocalInput(e.target.value); if (v !== c.interview_at) update(c.id, { interview_at: v, ...(v && ["new", "screen_sent", "screened", "scheduling"].includes(c.stage) ? { stage: "interview" as HireStage } : {}) }); }} />
            <input className="input h-9 text-xs" dir="ltr" placeholder="رابط المقابلة" {...field("interview_url")} />
          </div>
          {c.interview_at && (
            <a href={calendarLink(c, job, c.interview_at, c.interview_url)} target="_blank" rel="noreferrer" className="btn-outline h-8 text-xs w-full">
              <CalendarPlus size={14} /> أضفها لتقويم قوقل (وضيف الموارد البشرية)
            </a>
          )}
          {(c.stage === "interviewed" || c.decision) && (
            <div>
              <p className="text-xs text-muted mb-1.5">قرار الموارد البشرية</p>
              <div className="flex flex-wrap gap-1.5">
                {DECISIONS.map((d) => (
                  <button key={d.value} onClick={() => update(c.id, { decision: d.value })}
                    className={cn("chip h-8 px-3 text-xs border", c.decision === d.value ? "bg-brand text-white border-transparent" : "border-line text-muted hover:text-ink")}>{d.label}</button>
                ))}
              </div>
            </div>
          )}
          {(c.stage === "partner" || c.decision === "partner" || c.partner_at) && (
            <div className="flex items-center gap-2">
              <span className="text-xs w-28 shrink-0">🤝 مقابلة الشريك</span>
              <input type="datetime-local" className="input h-9 text-xs" defaultValue={toLocalInput(c.partner_at)}
                onBlur={(e) => { const v = fromLocalInput(e.target.value); if (v !== c.partner_at) update(c.id, { partner_at: v }); }} />
              {c.partner_at && <a href={calendarLink(c, job, c.partner_at, c.interview_url, 30)} target="_blank" rel="noreferrer" className="icon-btn h-9 w-9 shrink-0" title="تقويم قوقل"><CalendarPlus size={14} /></a>}
            </div>
          )}
          {(c.stage === "onsite" || c.decision === "onsite" || c.onsite_at) && (
            <div className="flex items-center gap-2">
              <span className="text-xs w-28 shrink-0">🏢 الحضورية</span>
              <input type="datetime-local" className="input h-9 text-xs" defaultValue={toLocalInput(c.onsite_at)}
                onBlur={(e) => { const v = fromLocalInput(e.target.value); if (v !== c.onsite_at) update(c.id, { onsite_at: v }); }} />
              {c.onsite_at && <a href={calendarLink(c, job, c.onsite_at, null, 60)} target="_blank" rel="noreferrer" className="icon-btn h-9 w-9 shrink-0" title="تقويم قوقل"><CalendarPlus size={14} /></a>}
            </div>
          )}
        </section>

        <section>
          <h3 className="text-xs font-semibold text-muted mb-2">ملاحظات</h3>
          <textarea className="input min-h-[80px] py-2 text-sm" placeholder="أي شي يهمك تتذكره عن المتقدم" {...field("notes")} />
        </section>

        {/* السجل */}
        <section>
          <h3 className="text-xs font-semibold text-muted mb-2">السجل</h3>
          <div className="space-y-1.5">
            {events.map((e) => {
              const to = e.to_stage && (e.to_stage in OUTCOMES ? OUTCOMES[e.to_stage as HireOutcome].l : STAGES.find((s) => s.k === e.to_stage)?.l);
              return (
                <p key={e.id} className="text-xs text-muted">
                  <span className="tabular-nums">{new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(e.created_at))}</span>
                  {" · "}{e.from_stage ? "انتقل إلى " : "انضاف: "}<b className="text-ink/80">{to ?? e.to_stage}</b>{e.note ? ` — ${e.note}` : ""}
                </p>
              );
            })}
          </div>
        </section>

        {canDelete && <button className="btn-ghost w-full text-red-600 text-sm" onClick={del}><Trash2 size={14} /> حذف المتقدم</button>}
      </div>

      <Modal open={!!closing} onClose={() => setClosing(null)} title={closing ? `${OUTCOMES[closing].icon} ${OUTCOMES[closing].l}` : ""}>
        <div className="space-y-3">
          <textarea autoFocus className="input min-h-[80px] py-2" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={closing === "hired" ? "ملاحظة (اختياري) — مثال: يباشر ١ يناير" : closing === "reserve" ? "ملاحظة — مثال: جيد بس سكنه خارج الرياض" : "السبب — مثال: الخبرة أقل من المطلوب"} />
          <button className="btn-primary w-full" onClick={close}>اقفل البطاقة</button>
        </div>
      </Modal>
    </Drawer>
  );
}

/* ---------------- متقدم جديد ---------------- */
function NewCandidate({ open, onClose, jobs, defaultJob, wsId, onCreated }: {
  open: boolean; onClose: () => void; jobs: HireJob[]; defaultJob: string | null; wsId: string; onCreated: (c: Candidate) => void;
}) {
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [cv, setCv] = useState("");
  const [job, setJob] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setPhone(""); setCv(""); setSent(false); setJob(defaultJob ?? jobs[0]?.id ?? ""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!name.trim() || !job) return;
    setBusy(true);
    const { data, error } = await supabase().from("hire_candidates").insert({
      workspace_id: wsId, job_id: job, name: name.trim(), phone: phone.trim() || null, cv_url: cv.trim() || null, stage: sent ? "screen_sent" : "new",
    }).select().single();
    setBusy(false);
    if (error) return notify(permError(error.message));
    onCreated(data as Candidate);
  };
  return (
    <Modal open={open} onClose={onClose} title="متقدم جديد">
      <div className="space-y-3">
        <select className="input" value={job} onChange={(e) => setJob(e.target.value)}>
          {jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}
        </select>
        <input autoFocus className="input" placeholder="اسم المتقدم" value={name} onChange={(e) => setName(e.target.value)} />
        <input className="input" dir="ltr" placeholder="الجوال (من الواتساب)" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <input className="input" dir="ltr" placeholder="رابط السيفي (اختياري)" value={cv} onChange={(e) => setCv(e.target.value)} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} /> أرسلت له الاستبيان المبدئي</label>
        <button className="btn-primary w-full" disabled={!name.trim() || !job || busy} onClick={save}>إضافة</button>
      </div>
    </Modal>
  );
}

/* ---------------- طلب توظيف ---------------- */
function JobModal({ value, onClose, wsId, clients, hasCandidates, onSaved }: {
  value: HireJob | "new" | null; onClose: () => void; wsId: string; clients: ReturnType<typeof useApp>["clients"];
  hasCandidates: (id: string) => boolean; onSaved: () => Promise<void>;
}) {
  const edit = value && value !== "new" ? value : null;
  const [f, setF] = useState({ title: "", client_id: null as string | null, needed: 1, deadline: "", status: "open" as HireJob["status"], notes: "" });
  useEffect(() => {
    if (value) setF(edit ? { title: edit.title, client_id: edit.client_id, needed: edit.needed, deadline: edit.deadline ?? "", status: edit.status, notes: edit.notes ?? "" }
      : { title: "", client_id: clients.find((c) => c.name.includes("وثق"))?.id ?? null, needed: 1, deadline: "", status: "open", notes: "" });
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!f.title.trim()) return;
    const row = { title: f.title.trim(), client_id: f.client_id, needed: Math.max(1, f.needed), deadline: f.deadline || null, status: f.status, notes: f.notes.trim() || null };
    const sb = supabase();
    const { error } = edit ? await sb.from("hire_jobs").update(row).eq("id", edit.id) : await sb.from("hire_jobs").insert({ ...row, workspace_id: wsId });
    if (error) return notify(permError(error.message));
    await onSaved();
  };
  const del = async () => {
    if (!edit) return;
    if (hasCandidates(edit.id)) return notify("فيه متقدمين تحته — اقفله بدل الحذف");
    if (!confirm(`حذف «${edit.title}»؟`)) return;
    const { error } = await supabase().from("hire_jobs").delete().eq("id", edit.id);
    if (error) return notify(permError(error.message));
    await onSaved();
  };
  return (
    <Modal open={!!value} onClose={onClose} title={edit ? "تعديل طلب التوظيف" : "طلب توظيف جديد"}>
      <div className="space-y-3">
        <div><label className="label">المسمى الوظيفي</label><input autoFocus className="input" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="مثال: محاسب، سائق، أخصائي موارد بشرية" /></div>
        <div><label className="label">العميل</label><ClientSelect clients={clients} value={f.client_id} onChange={(v) => setF({ ...f, client_id: v })} /></div>
        <div className="grid grid-cols-2 gap-2">
          <div><label className="label">العدد المطلوب</label><input type="number" min={1} className="input" value={f.needed} onChange={(e) => setF({ ...f, needed: +e.target.value || 1 })} /></div>
          <div><label className="label">المهلة</label><input type="date" className="input" value={f.deadline} onChange={(e) => setF({ ...f, deadline: e.target.value })} /></div>
        </div>
        {edit && <Segmented value={f.status} onChange={(v) => setF({ ...f, status: v })} options={[{ value: "open", label: "مفتوح" }, { value: "paused", label: "موقوف" }, { value: "closed", label: "مقفل" }]} />}
        <div><label className="label">ملاحظات (المتطلبات، الراتب…)</label><textarea className="input min-h-[70px] py-2" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></div>
        <button className="btn-primary w-full" disabled={!f.title.trim()} onClick={save}>{edit ? "حفظ" : "إضافة"}</button>
        {edit && <button className="btn-ghost w-full text-red-600" onClick={del}>حذف</button>}
      </div>
    </Modal>
  );
}

/* ---------------- رابط ملف ---------------- */
function LinkModal({ value, onClose, wsId, count, onSaved }: { value: HireLink | "new" | null; onClose: () => void; wsId: string; count: number; onSaved: () => Promise<void> }) {
  const edit = value && value !== "new" ? value : null;
  const [title, setTitle] = useState(""); const [url, setUrl] = useState(""); const [kind, setKind] = useState<HireLink["kind"]>("other");
  useEffect(() => { if (value) { setTitle(edit?.title ?? ""); setUrl(edit?.url ?? ""); setKind(edit?.kind ?? "other"); } }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const valid = title.trim() && /^https?:\/\//.test(url.trim());
  const save = async () => {
    if (!valid) return;
    const sb = supabase();
    const row = { title: title.trim(), url: url.trim(), kind };
    const { error } = edit ? await sb.from("hire_links").update(row).eq("id", edit.id) : await sb.from("hire_links").insert({ ...row, workspace_id: wsId, position: count });
    if (error) return notify(permError(error.message));
    await onSaved();
  };
  const del = async () => {
    if (!edit || !confirm(`حذف رابط «${edit.title}»؟`)) return;
    await supabase().from("hire_links").delete().eq("id", edit.id);
    await onSaved();
  };
  return (
    <Modal open={!!value} onClose={onClose} title={edit ? "تعديل الرابط" : "رابط جديد"}>
      <div className="space-y-3">
        <input autoFocus className="input" placeholder="الاسم — مثال: شيت إجابات الاستبيان" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="input" dir="ltr" placeholder="https://…" value={url} onChange={(e) => setUrl(e.target.value)} />
        <div>
          <label className="label">نوعه</label>
          <Segmented value={kind} onChange={setKind} options={[{ value: "screen", label: "📋 الاستبيان المبدئي" }, { value: "eval", label: "✅ استبيان المقابلة" }, { value: "other", label: "🔗 غيره" }]} />
          <p className="text-[11px] text-muted mt-1">«الاستبيان المبدئي» ينحط رابطه تلقائي في رسالة دعوة المتقدم</p>
        </div>
        <button className="btn-primary w-full" disabled={!valid} onClick={save}>حفظ</button>
        {edit && <button className="btn-ghost w-full text-red-600" onClick={del}>حذف</button>}
      </div>
    </Modal>
  );
}
