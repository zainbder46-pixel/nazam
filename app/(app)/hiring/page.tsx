"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Briefcase, CalendarPlus, Copy, Download, ExternalLink, FileText, Lightbulb, Link2, Mail, MessageCircle, Pencil, Plus, Search,
  BarChart3, Bot, Settings2, Trash2, Upload, UserPlus, X,
} from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { ClientSelect, clientName } from "@/components/Clients";
import { Drawer, Empty, Modal, PageHeader, Segmented, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { notify } from "@/lib/undo";
import { permError } from "@/lib/perms";
import { cn } from "@/lib/utils";
import { AIAgentPanel, CandidateAI, useAIStatus, type AIStatus } from "@/components/hiring/AI";
import { Analytics, BulkBar, CriteriaEditor, ImportModal, Scorecard } from "@/components/hiring/Extras";
import {
  type Candidate, type HireEvent, type HireIdea, type HireJob, type HireLink, type HireOutcome, type HireSettings, type HireStage, type TemplateKey,
  DECISIONS, DEFAULT_SETTINGS, IDEA_STATUS, OUTCOMES, STAGES, TEMPLATES, TEMPLATE_VARS, baseMessage, calendarLink, daysIn, fmtWhen, fromLocalInput,
  mailLink, matchesQuery, mergeSettings, message, nextAction, personKeys, reserveReview, stageInfo, stageLabel, toCSV, toLocalInput, waLink,
} from "@/lib/hiring";

type View = "todo" | "board" | "reserve" | "closed" | "ai" | "analytics" | "ideas" | "settings";
type Action = ReturnType<typeof nextAction>;

const SOURCES = ["تمهير", "جامعة اليمامة", "لينكدإن", "جدارات", "ترشيح", "الموقع", "واتساب"];

export default function HiringPage() {
  const { ws, can, clients, profile, members } = useApp();
  const [jobs, setJobs] = useState<HireJob[]>([]);
  const [cands, setCands] = useState<Candidate[]>([]);
  const [links, setLinks] = useState<HireLink[]>([]);
  const [ideas, setIdeas] = useState<HireIdea[]>([]);
  const [settings, setSettings] = useState<HireSettings>(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [jobF, setJobF] = useState<string | null>(null);
  const [view, setView] = useState<View>("todo");
  const [open, setOpen] = useState<string | null>(null);
  const [jobModal, setJobModal] = useState<HireJob | "new" | null>(null);
  const [linkModal, setLinkModal] = useState<HireLink | "new" | null>(null);
  const [newCand, setNewCand] = useState(false);
  const [showClosedJobs, setShowClosedJobs] = useState(false);
  // البحث والفلاتر
  const [q, setQ] = useState("");
  const [clientF, setClientF] = useState<string>("");
  const [stageF, setStageF] = useState<string>("");
  const [sourceF, setSourceF] = useState<string>("");
  const [lateOnly, setLateOnly] = useState(false);
  const [noDecision, setNoDecision] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [importOpen, setImportOpen] = useState(false);
  const aiStatus = useAIStatus();
  const toggleSel = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const load = useCallback(async () => {
    if (!ws) return;
    const sb = supabase();
    const [j, c, l, i, s] = await Promise.all([
      sb.from("hire_jobs").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }),
      sb.from("hire_candidates").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }),
      sb.from("hire_links").select("*").eq("workspace_id", ws.id).order("position"),
      sb.from("hire_ideas").select("*").eq("workspace_id", ws.id).order("created_at", { ascending: false }),
      sb.from("hire_settings").select("settings").eq("workspace_id", ws.id).maybeSingle(),
    ]);
    setJobs((j.data as HireJob[]) ?? []); setCands((c.data as Candidate[]) ?? []); setLinks((l.data as HireLink[]) ?? []);
    setIdeas((i.data as HireIdea[]) ?? []);
    setSettings(mergeSettings((s.data as { settings?: Partial<HireSettings> } | null)?.settings));
    setLoading(false);
  }, [ws?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLoading(true); setJobF(null); load(); }, [load]);

  // «/» أو Ctrl+F يفتح البحث
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "/") { e.preventDefault(); searchRef.current?.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const update = async (id: string, p: Partial<Candidate>) => {
    setCands((cs) => cs.map((c) => (c.id === id ? { ...c, ...p } : c)));
    const { data, error } = await supabase().from("hire_candidates").update(p).eq("id", id).select().single();
    if (error) { notify(permError(error.message)); load(); return; }
    setCands((cs) => cs.map((c) => (c.id === id ? (data as Candidate) : c)));
  };

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs]);
  // كم ترشيح لكل شخص (نفس الشخص على أكثر من وظيفة)
  const personIndex = useMemo(() => {
    const m = new Map<string, Set<string>>();
    for (const c of cands) for (const k of personKeys(c)) { if (!m.has(k)) m.set(k, new Set()); m.get(k)!.add(c.id); }
    return m;
  }, [cands]);
  const siblingsOf = useCallback((c: Candidate) => {
    const ids = new Set<string>();
    for (const k of personKeys(c)) for (const id of personIndex.get(k) ?? []) if (id !== c.id) ids.add(id);
    return cands.filter((x) => ids.has(x.id));
  }, [personIndex, cands]);

  if (!ws) return null;
  if (ws.is_personal) return <Empty icon="👔" title="التوظيف لمساحات الفريق" hint="بدّل لمساحة رفد من فوق" />;
  if (!can("hiring.manage")) return <Empty icon="🔒" title="ما عندك صلاحية على التوظيف" hint="اطلبها من مالك المساحة" />;

  const sourcesUsed = Array.from(new Set(cands.map((c) => c.source).filter(Boolean) as string[]));
  const clientIds = Array.from(new Set(jobs.map((j) => j.client_id).filter(Boolean) as string[]));
  const filtersOn = !!(q || clientF || stageF || sourceF || lateOnly || noDecision);

  const scoped = cands.filter((c) => {
    if (jobF && c.job_id !== jobF) return false;
    if (clientF && jobById.get(c.job_id ?? "")?.client_id !== clientF) return false;
    if (sourceF && (c.source ?? "") !== sourceF) return false;
    if (q && !matchesQuery(c, q)) return false;
    return true;
  });
  const act = (c: Candidate): Action => (c.stage === "closed" ? reserveReview(c, settings) : nextAction(c, settings));
  const passes = (c: Candidate) => {
    if (stageF && c.stage !== stageF) return false;
    if (noDecision && !(c.stage === "interviewed" && !c.decision)) return false;
    if (lateOnly && !act(c)?.late) return false;
    return true;
  };
  const active = scoped.filter((c) => c.stage !== "closed");
  const reserve = scoped.filter((c) => c.stage === "closed" && c.outcome === "reserve");
  const closed = scoped.filter((c) => c.stage === "closed" && c.outcome !== "reserve");
  const reserveDue = reserve.filter((c) => reserveReview(c, settings)?.late);
  const withAction = [...active, ...reserveDue].filter(passes).map((c) => ({ c, a: act(c) }));
  const todo = withAction.sort((x, y) =>
    Number(!!y.a?.late) - Number(!!x.a?.late) || Number(!!y.a?.soon) - Number(!!x.a?.soon) || new Date(x.c.stage_at).getTime() - new Date(y.c.stage_at).getTime());
  const lateN = [...active, ...reserveDue].filter((c) => act(c)?.late).length;
  const now = Date.now();
  const dayKey = (iso: string) => new Date(iso).toDateString();
  const today = new Date().toDateString();
  const upcoming = active.flatMap((c) => ([
    c.stage === "interview" && c.interview_at ? { c, at: c.interview_at, kind: "عن بعد" } : null,
    c.stage === "onsite" && c.onsite_at ? { c, at: c.onsite_at, kind: "حضورية" } : null,
    c.stage === "partner" && c.partner_at ? { c, at: c.partner_at, kind: "الشريك" } : null,
  ].filter(Boolean) as { c: Candidate; at: string; kind: string }[]))
    .filter((x) => new Date(x.at).getTime() > now - 3 * 3600000 && new Date(x.at).getTime() < now + 7 * 86400000)
    .sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
  const interviewsToday = upcoming.filter((x) => dayKey(x.at) === today);
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const hiredMonth = closed.filter((c) => c.outcome === "hired" && new Date(c.stage_at) >= monthStart).length;
  const pendingDecision = active.filter((c) => c.stage === "interviewed" && !c.decision).length;
  const screenLink = links.find((l) => l.kind === "screen")?.url;
  const sender = profile?.full_name?.split(" ")[0];
  const openJobs = jobs.filter((j) => j.status !== "closed");
  const current = open ? cands.find((c) => c.id === open) ?? null : null;
  const searchResults = q ? scoped.filter(passes) : [];
  const multiCount = (c: Candidate) => siblingsOf(c).length;

  const clearFilters = () => { setQ(""); setClientF(""); setStageF(""); setSourceF(""); setLateOnly(false); setNoDecision(false); };
  const exportCSV = () => {
    const list = q ? searchResults : view === "reserve" ? reserve : view === "closed" ? closed : view === "todo" ? todo.map((x) => x.c) : scoped;
    const rows = [["الاسم", "الوظيفة", "العميل", "المرحلة", "قرار الموارد البشرية", "الجوال", "الإيميل", "المصدر", "المدينة", "موعد المقابلة", "السبب/الملاحظة", "تاريخ الإضافة"],
      ...list.map((c) => {
        const j = jobById.get(c.job_id ?? "");
        return [c.name, j?.title, j?.client_id ? clientName(clients, j.client_id) : "", stageLabel(c), DECISIONS.find((d) => d.value === c.decision)?.label.replace(/^\S+\s/, "") ?? "",
          c.phone, c.email, c.source, c.city, c.interview_at ? fmtWhen(c.interview_at) : "", c.outcome_reason, new Date(c.created_at).toLocaleDateString("en-CA")];
      })];
    const url = URL.createObjectURL(new Blob([toCSV(rows)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = `المتقدمين-${new Date().toLocaleDateString("en-CA")}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div>
      <PageHeader title="التوظيف" subtitle={`${ws.icon} ${ws.name} · ${cands.filter((c) => c.stage !== "closed").length} متقدم في الدورة · ${cands.filter((c) => c.outcome === "reserve").length} احتياط`}
        actions={<>
          <button className="btn-outline" onClick={() => setImportOpen(true)} disabled={!jobs.length} title="لصق صفوف من Google Sheets"><Upload size={15} /> استيراد</button>
          <button className="btn-outline" onClick={() => setJobModal("new")}><Briefcase size={15} /> طلب توظيف</button>
          <button className="btn-primary" onClick={() => setNewCand(true)} disabled={!jobs.length}><UserPlus size={15} /> متقدم</button>
        </>} />

      {/* روابط الملفات */}
      <div className="flex flex-wrap items-center gap-2 mb-4">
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
        {/* البحث الفوري */}
        <div className="card p-2.5 mb-4 space-y-2">
          <div className="relative">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
            <input ref={searchRef} className="input pr-9 pl-9" placeholder="ابحث باسم المتقدم أو جواله أو إيميله…  (اضغط / للبحث)" value={q}
              onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setQ(""); if (e.key === "Enter" && searchResults.length === 1) setOpen(searchResults[0].id); }} />
            {q && <button className="absolute left-2 top-1/2 -translate-y-1/2 icon-btn h-7 w-7" onClick={() => setQ("")}><X size={14} /></button>}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            {clientIds.length > 1 && (
              <select className="input h-8 w-auto text-xs" value={clientF} onChange={(e) => setClientF(e.target.value)}>
                <option value="">كل العملاء</option>
                {clientIds.map((id) => <option key={id} value={id}>{clientName(clients, id)}</option>)}
              </select>
            )}
            <select className="input h-8 w-auto text-xs" value={stageF} onChange={(e) => setStageF(e.target.value)}>
              <option value="">كل المراحل</option>
              {STAGES.map((s) => <option key={s.k} value={s.k}>{s.l}</option>)}
            </select>
            {sourcesUsed.length > 0 && (
              <select className="input h-8 w-auto text-xs" value={sourceF} onChange={(e) => setSourceF(e.target.value)}>
                <option value="">كل المصادر</option>
                {sourcesUsed.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
            <button onClick={() => setLateOnly(!lateOnly)} className={cn("chip h-8 px-3 border", lateOnly ? "bg-red-500/10 text-red-700 border-red-300" : "border-line text-muted")}>⏰ المتأخر بس</button>
            <button onClick={() => setNoDecision(!noDecision)} className={cn("chip h-8 px-3 border", noDecision ? "bg-brand text-white border-transparent" : "border-line text-muted")}>⏳ ينتظر قرار ({pendingDecision})</button>
            {filtersOn && <button onClick={clearFilters} className="chip h-8 px-3 text-brand">مسح الفلاتر</button>}
            <button onClick={exportCSV} className="chip h-8 px-3 border border-line text-muted mr-auto" title="تصدير القائمة الظاهرة"><Download size={13} /> تصدير</button>
          </div>
        </div>

        {/* طلبات التوظيف */}
        <div className="flex gap-2 overflow-x-auto pb-2 mb-4 -mx-1 px-1">
          <button onClick={() => setJobF(null)} className={cn("shrink-0 rounded-2xl border px-4 py-2.5 text-right", !jobF ? "border-brand bg-brand/5" : "border-line bg-surface")}>
            <p className="text-sm font-semibold">كل الطلبات</p>
            <p className="text-[11px] text-muted">{cands.filter((c) => c.stage !== "closed").length} في الدورة</p>
          </button>
          {(showClosedJobs ? jobs : openJobs).filter((j) => !clientF || j.client_id === clientF).map((j) => {
            const js = cands.filter((c) => c.job_id === j.id);
            const hired = js.filter((c) => c.outcome === "hired").length;
            const late = js.filter((c) => c.stage !== "closed" && nextAction(c, settings)?.late).length;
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

        {/* مؤشرات (تضغط عليها تفلتر) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-5">
          {[
            { l: "يحتاج إجراء متأخر", v: lateN, c: lateN ? "text-red-600" : "text-muted", on: () => { setView("todo"); setLateOnly(true); } },
            { l: "ينتظر قرار المدير", v: pendingDecision, c: pendingDecision ? "text-brand" : "text-muted", on: () => { setView("todo"); setNoDecision(true); } },
            { l: "مقابلات اليوم", v: interviewsToday.length, c: interviewsToday.length ? "text-violet-600" : "text-muted", on: () => setView("todo") },
            { l: "الاحتياط (مراجعة مستحقة)", v: `${reserve.length}${reserveDue.length ? ` (${reserveDue.length})` : ""}`, c: reserveDue.length ? "text-amber-600" : "text-muted", on: () => setView("reserve") },
            { l: "توظّفوا هالشهر", v: hiredMonth, c: hiredMonth ? "text-green-600" : "text-muted", on: () => setView("closed") },
          ].map((x) => (
            <button key={x.l} onClick={x.on} className="card p-3 text-right hover:border-brand/40"><p className="text-[11px] text-muted">{x.l}</p><p className={cn("text-2xl font-bold", x.c)}>{x.v}</p></button>
          ))}
        </div>

        {q ? (
          <div className="card p-2">
            <p className="text-xs text-muted px-3 py-1.5">نتائج البحث عن «{q}»: {searchResults.length}{searchResults.length === 1 ? " — اضغط Enter لفتحه" : ""}</p>
            {!searchResults.length ? <Empty icon="🔎" title="ما لقيت أحد بهالاسم" hint="جرّب جزء من الاسم أو آخر ٤ أرقام من الجوال" />
              : searchResults.map((c) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={act(c)} showJob multi={multiCount(c)} onOpen={() => setOpen(c.id)} sel={selected.has(c.id)} onSel={() => toggleSel(c.id)} />)}
          </div>
        ) : (<>
          <div className="flex items-center justify-between mb-3">
            <Segmented value={view} onChange={setView} options={[
              { value: "todo", label: `مطلوب مني (${todo.length})` }, { value: "board", label: "المراحل" },
              { value: "reserve", label: `🗂️ الاحتياط (${reserve.length})` }, { value: "closed", label: `المقفلة (${closed.length})` },
              { value: "ai", label: <span className="inline-flex items-center gap-1"><Bot size={13} /> المساعد</span> },
              { value: "analytics", label: <span className="inline-flex items-center gap-1"><BarChart3 size={13} /> التحليلات</span> },
              { value: "ideas", label: <span className="inline-flex items-center gap-1"><Lightbulb size={13} /> أفكار ({ideas.filter((i) => i.status === "new" || i.status === "planned").length})</span> },
              { value: "settings", label: <span className="inline-flex items-center gap-1"><Settings2 size={13} /> الإعدادات</span> },
            ]} />
          </div>

          {view === "todo" && (<>
            {upcoming.length > 0 && (
              <div className="card p-3 mb-3">
                <p className="text-xs font-semibold text-muted mb-2">📅 المقابلات الجاية (٧ أيام)</p>
                <div className="space-y-1">
                  {upcoming.map(({ c, at, kind }) => (
                    <button key={c.id + at} onClick={() => setOpen(c.id)} className={cn("w-full flex items-center gap-2 text-right rounded-lg px-2 py-1.5 hover:bg-ink/[.04]", dayKey(at) === today && "bg-violet-500/5")}>
                      <span className="text-xs tabular-nums w-40 shrink-0 text-muted">{fmtWhen(at)}</span>
                      <span className="text-sm font-medium truncate">{c.name}</span>
                      <span className="text-[11px] text-muted truncate">· {jobById.get(c.job_id ?? "")?.title} · {kind}</span>
                      {!c.interview_url && kind === "عن بعد" && <span className="text-[11px] text-amber-700 mr-auto shrink-0">بدون رابط</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="card p-2">
              {!todo.length ? <Empty icon="✅" title={filtersOn ? "ما فيه أحد يطابق الفلاتر" : "ما فيه متقدمين في الدورة"} hint={filtersOn ? "امسح الفلاتر فوق" : "أضف متقدم من الزر فوق"} />
                : todo.map(({ c, a }) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={a} showJob={!jobF} multi={multiCount(c)} onOpen={() => setOpen(c.id)} sel={selected.has(c.id)} onSel={() => toggleSel(c.id)} />)}
            </div>
          </>)}

          {view === "board" && (
            <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
              {STAGES.map((s) => {
                const list = active.filter((c) => c.stage === s.k).filter(passes);
                return (
                  <div key={s.k} className="w-64 shrink-0 rounded-2xl bg-ink/[.03] p-2">
                    <div className="flex items-center gap-2 px-2 py-1.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                      <span className="text-sm font-semibold">{s.l}</span>
                      <span className="text-xs text-muted mr-auto">{list.length}</span>
                    </div>
                    <div className="space-y-1.5">
                      {list.map((c) => {
                        const a = nextAction(c, settings);
                        return (
                          <button key={c.id} onClick={() => setOpen(c.id)} className="w-full text-right card p-2.5 hover:border-brand/40">
                            <p className="text-sm font-medium truncate">{c.name}{multiCount(c) ? " 🔁" : ""}</p>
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

          {view === "reserve" && (
            <div className="card p-2">
              <p className="text-xs text-muted px-3 py-1.5">الاحتياط مو مرفوض: نرجع له لما تفتح وظيفة مناسبة، ويُراجع كل {settings.reserve_review_days} يوم.</p>
              {!reserve.length ? <p className="text-sm text-muted p-4">ما فيه أحد في الاحتياط</p>
                : [...reserve].sort((a, b) => (reserveReview(a, settings)?.left ?? 0) - (reserveReview(b, settings)?.left ?? 0))
                  .map((c) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={reserveReview(c, settings)} showJob multi={multiCount(c)} onOpen={() => setOpen(c.id)} sel={selected.has(c.id)} onSel={() => toggleSel(c.id)} />)}
            </div>
          )}

          {view === "closed" && (
            <div className="card p-2">
              {!closed.length ? <p className="text-sm text-muted p-4">ما فيه بطاقات مقفلة</p>
                : closed.map((c) => <Row key={c.id} c={c} job={jobById.get(c.job_id ?? "")} action={null} showJob={!jobF} multi={multiCount(c)} onOpen={() => setOpen(c.id)} />)}
            </div>
          )}

          {view === "ai" && (settings.ai_enabled ? <AIAgentPanel wsId={ws.id} jobs={jobs} status={aiStatus} canSettings={can("hiring.settings")} />
            : <Empty icon="🤖" title="المساعد موقف لهالمساحة" hint="تقدر تفعّله من الإعدادات" />)}
          {view === "analytics" && <Analytics cands={cands} jobs={jobs} wsId={ws.id} jobF={jobF} />}
          {view === "ideas" && <IdeasBox ideas={ideas} wsId={ws.id} members={members} onChange={setIdeas} />}
          {view === "settings" && <SettingsPanel settings={settings} wsId={ws.id} canEdit={can("hiring.settings")} canPerms={can("permissions.manage")}
            onSaved={setSettings} sampleJob={openJobs[0]} />}
        </>)}
        <BulkBar selected={selected} cands={cands} jobById={jobById} settings={settings} sender={sender} screenUrl={screenLink}
          clientOf={(j) => (j?.client_id ? clientName(clients, j.client_id) : undefined)} onClear={() => setSelected(new Set())} onDone={() => { setSelected(new Set()); load(); }} />
      </>)}

      <ImportModal open={importOpen} onClose={() => setImportOpen(false)} jobs={openJobs} defaultJob={jobF} wsId={ws.id} existing={cands}
        onDone={(n) => { setImportOpen(false); notify(`انضاف ${n} متقدم`); load(); }} />
      <CandidateDrawer c={current} job={current ? jobById.get(current.job_id ?? "") : undefined} jobs={jobs} onClose={() => setOpen(null)}
        update={update} screenUrl={screenLink} sender={sender} clients={clients} settings={settings}
        siblings={current ? siblingsOf(current) : []} jobById={jobById} onOpenOther={setOpen}
        onCreated={(c) => { setCands((cs) => [c, ...cs]); setOpen(c.id); }}
        onDeleted={() => { setOpen(null); load(); }} canDelete={can("hiring.delete")} canDecide={can("hiring.decide")}
        wsId={ws.id} aiStatus={settings.ai_enabled ? aiStatus : null}
        onSummary={(id, t) => setCands((cs) => cs.map((x) => (x.id === id ? { ...x, ai_summary: t, ai_summary_at: new Date().toISOString() } : x)))} />

      <NewCandidate open={newCand} onClose={() => setNewCand(false)} jobs={openJobs} defaultJob={jobF} wsId={ws.id} existing={cands} jobById={jobById}
        onOpenExisting={(id) => { setNewCand(false); setOpen(id); }}
        onCreated={(c) => { setCands((cs) => [c, ...cs]); setNewCand(false); setOpen(c.id); }} />
      <JobModal value={jobModal} onClose={() => setJobModal(null)} wsId={ws.id} clients={clients}
        hasCandidates={(id) => cands.some((c) => c.job_id === id)} onSaved={async () => { setJobModal(null); await load(); }} />
      <LinkModal value={linkModal} onClose={() => setLinkModal(null)} wsId={ws.id} count={links.length} onSaved={async () => { setLinkModal(null); await load(); }} />
    </div>
  );
}

/* ---------------- صف متقدم ---------------- */
function Row({ c, job, action, showJob, multi, onOpen, sel, onSel }: { c: Candidate; job?: HireJob; action: Action; showJob: boolean; multi?: number; onOpen: () => void; sel?: boolean; onSel?: () => void }) {
  const s = stageInfo(c.stage);
  const o = c.outcome ? OUTCOMES[c.outcome] : null;
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  const decision = c.decision && c.stage === "interviewed" ? DECISIONS.find((d) => d.value === c.decision) : null;
  return (
    <div onClick={onOpen} className={cn("group/row flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-ink/[.03] cursor-pointer", sel && "bg-brand/5")}>
      {onSel && <input type="checkbox" checked={!!sel} onClick={stop} onChange={onSel} title="تحديد للإجراءات الجماعية"
        className={cn("h-4 w-4 shrink-0 cursor-pointer", !sel && "opacity-30 group-hover/row:opacity-100")} />}
      <div className="h-9 w-9 shrink-0 rounded-full grid place-items-center text-sm font-semibold text-white" style={{ background: o?.color ?? s?.color ?? "#64748b" }}>
        {c.name.trim()[0]}
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate">
          {c.name}{showJob && job ? <span className="font-normal text-muted"> · {job.title}</span> : null}
          {!!multi && <span className="mr-1.5 chip h-5 px-1.5 text-[10px] bg-sky-500/10 text-sky-700 font-medium" title="متقدم على أكثر من وظيفة">🔁 {multi + 1} وظائف</span>}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px]">
          <span className="chip font-medium" style={{ background: (o?.color ?? s?.color ?? "#64748b") + "1a", color: o?.color ?? s?.color }}>{o ? `${o.icon} ${o.l}` : s?.l}</span>
          {decision && <span className="chip bg-ink/5 text-ink/70">{decision.label}</span>}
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
function CandidateDrawer({ c, job, jobs, onClose, update, screenUrl, sender, clients, settings, siblings, jobById, onOpenOther, onCreated, onDeleted, canDelete, canDecide, wsId, aiStatus, onSummary }: {
  wsId: string; aiStatus: AIStatus; onSummary: (id: string, t: string) => void;
  c: Candidate | null; job?: HireJob; jobs: HireJob[]; onClose: () => void; update: (id: string, p: Partial<Candidate>) => Promise<void>;
  screenUrl?: string; sender?: string; clients: ReturnType<typeof useApp>["clients"]; settings: HireSettings;
  siblings: Candidate[]; jobById: Map<string, HireJob>; onOpenOther: (id: string) => void; onCreated: (c: Candidate) => void;
  onDeleted: () => void; canDelete: boolean; canDecide: boolean;
}) {
  const [events, setEvents] = useState<HireEvent[]>([]);
  const [closing, setClosing] = useState<HireOutcome | null>(null);
  const [reason, setReason] = useState("");
  const [tpl, setTpl] = useState<TemplateKey>("screen");
  const [nominate, setNominate] = useState(false);
  const [nomJob, setNomJob] = useState("");

  useEffect(() => {
    if (!c) return;
    setNominate(false);
    supabase().from("hire_events").select("*").eq("candidate_id", c.id).order("created_at", { ascending: false }).then(({ data }) => setEvents((data as HireEvent[]) ?? []));
    // القالب المناسب للمرحلة
    setTpl(c.stage === "new" ? "screen" : c.stage === "screen_sent" ? "reminder" : c.stage === "interview" || c.stage === "scheduling" || c.stage === "screened" ? "interview"
      : c.stage === "onsite" ? "onsite" : c.stage === "offer" || c.decision === "accepted" ? "offer" : c.decision === "rejected" ? "reject" : c.stage === "partner" ? "interview" : "screen");
  }, [c?.id, c?.stage, c?.outcome, c?.decision]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!c) return <Drawer open={false} onClose={onClose}>{null}</Drawer>;
  const a = nextAction(c, settings);
  const rr = reserveReview(c, settings);
  const idx = STAGES.findIndex((s) => s.k === c.stage);
  const msg = message(tpl, c, job, { screenUrl, client: job?.client_id ? clientName(clients, job.client_id) : undefined, sender, settings });
  const wa = waLink(c.phone, msg.body);
  const mail = mailLink(c.email, msg.subject, msg.body);
  const field = (k: keyof Candidate) => ({
    defaultValue: (c[k] as string) ?? "",
    onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => { const v = e.target.value.trim() || null; if (v !== (c[k] ?? null)) update(c.id, { [k]: v } as Partial<Candidate>); },
  });
  const go = (s: HireStage) => update(c.id, { stage: s, outcome: null, outcome_reason: null });
  const rejectWaitLeft = () => Math.ceil(settings.reject_wait_days - (Date.now() - new Date(c.decision_at ?? c.stage_at).getTime()) / 86400000);
  const advance = () => {
    if (c.stage === "interviewed") {
      if (c.decision === "accepted") return go("offer");
      if (c.decision === "onsite") return go("onsite");
      if (c.decision === "partner") return go("partner");
      if (c.decision === "reserve") { setReason("يرشح للاحتياط بعد المقابلة"); return setClosing("reserve"); }
      if (c.decision === "rejected") {
        const left = rejectWaitLeft();
        if (left > 0 && !confirm(`مهلة الاعتذار ما خلصت (باقي ${left} يوم من ${settings.reject_wait_days}). متأكد إن القرار انراجع وتبي تقفل الحين؟`)) return;
        setReason("اعتذار بعد المقابلة"); return setClosing("rejected");
      }
      return notify("ننتظر قرار الموارد البشرية أول");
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
    if (!confirm(`حذف ${c.name} نهائيًا؟ ما يمكن التراجع. (للإقفال استخدم «انسحب» أو «ما رد» بدل الحذف)`)) return;
    const { error } = await supabase().from("hire_candidates").delete().eq("id", c.id);
    if (error) return notify(permError(error.message));
    onDeleted();
  };
  const copy = async () => { await navigator.clipboard.writeText(msg.body); notify("انسخت الرسالة"); };
  const nominateNow = async () => {
    if (!nomJob) return;
    if (siblings.some((s) => s.job_id === nomJob) || c.job_id === nomJob) return notify("مرشّح لهالوظيفة من قبل");
    const { data, error } = await supabase().from("hire_candidates").insert({
      workspace_id: c.workspace_id, job_id: nomJob, name: c.name, phone: c.phone, email: c.email, cv_url: c.cv_url, screen_url: c.screen_url,
      source: c.source ?? null, city: c.city ?? null, stage: c.screen_url ? "screened" : "new",
      notes: `ترشيح من ملفه على «${job?.title ?? "وظيفة سابقة"}»`,
    }).select().single();
    if (error) return notify(permError(error.message));
    notify("انضاف ترشيح جديد له"); setNominate(false); onCreated(data as Candidate);
  };
  const nextLabel = c.stage === "offer" ? "🎉 توظّف" : c.stage === "interviewed" ? "حسب القرار ←" : STAGES[idx + 1] ? `${STAGES[idx + 1].short} ←` : null;
  const otherJobs = jobs.filter((j) => j.status === "open" && j.id !== c.job_id && !siblings.some((s) => s.job_id === j.id));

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
              {(["reserve", "withdrew", "no_reply"] as HireOutcome[]).map((o) => (
                <button key={o} onClick={() => { setReason(""); setClosing(o); }} className="chip border border-line h-7 px-2.5 text-xs text-muted hover:text-ink">{OUTCOMES[o].icon} {OUTCOMES[o].l}</button>
              ))}
              {canDecide && <button onClick={() => { setReason(""); setClosing("rejected"); }} className="chip border border-line h-7 px-2.5 text-xs text-muted hover:text-ink">{OUTCOMES.rejected.icon} {OUTCOMES.rejected.l}</button>}
            </div>
          </div>
        ) : (
          <div className="rounded-xl px-3 py-2.5 text-sm" style={{ background: OUTCOMES[c.outcome!].color + "1a" }}>
            <p className="font-semibold" style={{ color: OUTCOMES[c.outcome!].color }}>{OUTCOMES[c.outcome!].icon} {OUTCOMES[c.outcome!].l}</p>
            {c.outcome_reason && <p className="text-muted text-xs mt-0.5">{c.outcome_reason}</p>}
            {rr && <p className={cn("text-xs mt-1", rr.late ? "text-amber-700 font-medium" : "text-muted")}>{rr.late ? "⏰ " : "🗓️ "}{rr.text}</p>}
            <div className="flex gap-3 mt-1.5">
              <button className="text-xs text-brand" onClick={() => go("new")}>رجّعه للدورة</button>
              {c.outcome === "reserve" && <button className="text-xs text-brand" onClick={() => setNominate(true)}>رشّحه لوظيفة</button>}
              {c.outcome === "reserve" && rr?.late && <button className="text-xs text-muted" onClick={() => update(c.id, { outcome_reason: `${c.outcome_reason ?? "احتياط"} · رُوجع ${new Date().toLocaleDateString("en-CA")}`, stage_at: new Date().toISOString() })}>تمت المراجعة — يبقى احتياط</button>}
            </div>
          </div>
        )}

        {aiStatus?.ready && <CandidateAI c={c} wsId={wsId} status={aiStatus} onSummary={(t) => onSummary(c.id, t)} />}

        {/* ترشيحاته الأخرى — نفس الشخص على أكثر من وظيفة */}
        <section className="space-y-1.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-muted">ترشيحاته {siblings.length ? `(${siblings.length + 1} وظائف)` : ""}</h3>
            {otherJobs.length > 0 && <button className="text-xs text-brand" onClick={() => setNominate(!nominate)}>+ رشّحه لوظيفة ثانية</button>}
          </div>
          {siblings.map((s) => (
            <button key={s.id} onClick={() => onOpenOther(s.id)} className="w-full flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5 text-right hover:border-brand/40">
              <span className="text-xs font-medium">{jobById.get(s.job_id ?? "")?.title ?? "—"}</span>
              <span className="text-[11px] text-muted">· {stageLabel(s)}</span>
            </button>
          ))}
          {!siblings.length && !nominate && <p className="text-[11px] text-muted">متقدم على وظيفة وحدة بس</p>}
          {nominate && (
            <div className="flex gap-1.5">
              <select className="input h-9 text-xs" value={nomJob} onChange={(e) => setNomJob(e.target.value)}>
                <option value="">اختر الوظيفة</option>
                {otherJobs.map((j) => <option key={j.id} value={j.id}>{j.title}{j.client_id ? ` — ${clientName(clients, j.client_id)}` : ""}</option>)}
              </select>
              <button className="btn-primary h-9 px-3 text-xs" disabled={!nomJob} onClick={nominateNow}>رشّح</button>
            </div>
          )}
        </section>

        {/* التواصل */}
        <section className="space-y-2">
          <h3 className="text-xs font-semibold text-muted">التواصل</h3>
          <div className="grid grid-cols-2 gap-2">
            <input className="input" dir="ltr" placeholder="05xxxxxxxx" {...field("phone")} />
            <input className="input" dir="ltr" placeholder="email@…" type="email" {...field("email")} />
            <input className="input" placeholder="المصدر (تمهير، جامعة…)" list="hire-sources" {...field("source")} />
            <input className="input" placeholder="المدينة" {...field("city")} />
            <datalist id="hire-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
          </div>
          <div className="rounded-xl border border-line p-2.5 space-y-2">
            <div className="flex flex-wrap gap-1">
              {TEMPLATES.map((t) => (
                <button key={t.k} onClick={() => setTpl(t.k)} className={cn("chip h-6 px-2 text-[11px]", tpl === t.k ? "bg-brand text-white" : "bg-ink/5 text-muted")}>{t.l}</button>
              ))}
            </div>
            {tpl === "reject" && c.stage === "interviewed" && rejectWaitLeft() > 0 && (
              <p className="text-[11px] text-amber-700">⚠️ مهلة الاعتذار: باقي {rejectWaitLeft()} يوم — راجع القرار مع المدير قبل الإرسال</p>
            )}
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
            <a href={calendarLink(c, job, c.interview_at, c.interview_url, settings.interview_minutes)} target="_blank" rel="noreferrer" className="btn-outline h-8 text-xs w-full">
              <CalendarPlus size={14} /> أضفها لتقويم قوقل (وضيف الموارد البشرية)
            </a>
          )}
          {(c.stage === "interviewed" || c.decision) && (
            <div>
              <p className="text-xs text-muted mb-1.5">قرار الموارد البشرية {!canDecide && <span className="text-[11px]">(يسجله المدير — عندك عرض بس)</span>}</p>
              <div className="flex flex-wrap gap-1.5">
                {DECISIONS.map((d) => (
                  <button key={d.value} disabled={!canDecide} onClick={() => update(c.id, { decision: c.decision === d.value ? null : d.value })}
                    className={cn("chip h-8 px-3 text-xs border", c.decision === d.value ? "bg-brand text-white border-transparent" : "border-line text-muted hover:text-ink", !canDecide && "opacity-60 cursor-not-allowed")}>{d.label}</button>
                ))}
              </div>
              {c.decision && c.decision_at && <p className="text-[11px] text-muted mt-1">انسجل القرار {fmtWhen(c.decision_at)} · اضغط عليه مرة ثانية للتراجع</p>}
            </div>
          )}
          {(c.stage === "partner" || c.decision === "partner" || c.partner_at) && (
            <div className="flex items-center gap-2">
              <span className="text-xs w-28 shrink-0">🤝 مقابلة الشريك</span>
              <input type="datetime-local" className="input h-9 text-xs" defaultValue={toLocalInput(c.partner_at)}
                onBlur={(e) => { const v = fromLocalInput(e.target.value); if (v !== c.partner_at) update(c.id, { partner_at: v }); }} />
              {c.partner_at && <a href={calendarLink(c, job, c.partner_at, c.interview_url, settings.interview_minutes)} target="_blank" rel="noreferrer" className="icon-btn h-9 w-9 shrink-0" title="تقويم قوقل"><CalendarPlus size={14} /></a>}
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

        {(["interviewed", "onsite", "partner", "offer"].includes(c.stage) || (c.scores && Object.keys(c.scores).length > 0)) && <Scorecard c={c} criteria={settings.criteria} update={update} />}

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
              const isNote = e.from_stage && e.from_stage === e.to_stage && e.note;
              return (
                <p key={e.id} className="text-xs text-muted">
                  <span className="tabular-nums">{new Intl.DateTimeFormat("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(e.created_at))}</span>
                  {" · "}{isNote ? <b className="text-ink/80">{e.note}</b> : <>{e.from_stage ? "انتقل إلى " : "انضاف: "}<b className="text-ink/80">{to ?? e.to_stage}</b>{e.note ? ` — ${e.note}` : ""}</>}
                </p>
              );
            })}
          </div>
        </section>

        {canDelete && <button className="btn-ghost w-full text-red-600 text-sm" onClick={del}><Trash2 size={14} /> حذف المتقدم</button>}
      </div>

      <Modal open={!!closing} onClose={() => setClosing(null)} title={closing ? `${OUTCOMES[closing].icon} ${OUTCOMES[closing].l}` : ""}>
        <div className="space-y-3">
          {closing === "reserve" && <p className="text-xs text-muted">الاحتياط مو رفض: يطلع في تبويب «الاحتياط» ويُذكّرك بمراجعته بعد {settings.reserve_review_days} يوم.</p>}
          {closing === "no_reply" && <p className="text-xs text-muted">«ما رد» مو رفض — تقدر ترجعه للدورة أي وقت.</p>}
          {closing === "rejected" && <p className="text-xs text-amber-700">الاعتذار يكون بعد {settings.reject_wait_days} أيام من القرار ومع مراجعة المدير.</p>}
          <textarea autoFocus className="input min-h-[80px] py-2" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder={closing === "hired" ? "ملاحظة (اختياري) — مثال: يباشر ١ يناير" : closing === "reserve" ? "ملاحظة — مثال: جيد بس سكنه خارج الرياض" : "السبب — مثال: الخبرة أقل من المطلوب"} />
          <button className="btn-primary w-full" onClick={close}>اقفل البطاقة</button>
        </div>
      </Modal>
    </Drawer>
  );
}

/* ---------------- متقدم جديد ---------------- */
function NewCandidate({ open, onClose, jobs, defaultJob, wsId, existing, jobById, onOpenExisting, onCreated }: {
  open: boolean; onClose: () => void; jobs: HireJob[]; defaultJob: string | null; wsId: string; existing: Candidate[]; jobById: Map<string, HireJob>;
  onOpenExisting: (id: string) => void; onCreated: (c: Candidate) => void;
}) {
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState(""); const [cv, setCv] = useState("");
  const [source, setSource] = useState("");
  const [job, setJob] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setPhone(""); setEmail(""); setCv(""); setSource(""); setSent(false); setJob(defaultJob ?? jobs[0]?.id ?? ""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  // تنبيه لو الشخص موجود (ممكن يكون متقدم على وظيفة ثانية — هذا مسموح)
  const probe = { name, phone: phone || null, email: email || null } as Candidate;
  const dupes = name.trim().length > 4 || phone.replace(/\D/g, "").length >= 8 || email.includes("@")
    ? existing.filter((x) => personKeys(x).some((k) => new Set(personKeys(probe)).has(k))) : [];
  const sameJob = dupes.find((d) => d.job_id === job);
  const save = async () => {
    if (!name.trim() || !job) return;
    if (sameJob && !confirm(`${sameJob.name} متقدم على نفس الوظيفة من قبل. تضيفه مرة ثانية؟`)) return;
    setBusy(true);
    const { data, error } = await supabase().from("hire_candidates").insert({
      workspace_id: wsId, job_id: job, name: name.trim(), phone: phone.trim() || null, email: email.trim() || null, cv_url: cv.trim() || null,
      source: source.trim() || null, stage: sent ? "screen_sent" : "new",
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
        <div className="grid grid-cols-2 gap-2">
          <input className="input" dir="ltr" placeholder="الجوال (من الواتساب)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <input className="input" dir="ltr" placeholder="الإيميل (اختياري)" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <input className="input" dir="ltr" placeholder="رابط السيفي (اختياري)" value={cv} onChange={(e) => setCv(e.target.value)} />
        <input className="input" placeholder="المصدر (اختياري) — تمهير، جامعة اليمامة…" list="hire-sources-new" value={source} onChange={(e) => setSource(e.target.value)} />
        <datalist id="hire-sources-new">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>
        {dupes.length > 0 && (
          <div className="rounded-xl bg-sky-500/10 px-3 py-2 text-xs text-sky-800 space-y-1">
            <p className="font-medium">🔁 فيه ملف بنفس البيانات:</p>
            {dupes.slice(0, 4).map((d) => (
              <button key={d.id} onClick={() => onOpenExisting(d.id)} className="block text-right underline-offset-2 hover:underline">
                {d.name} — {jobById.get(d.job_id ?? "")?.title ?? "—"} ({stageLabel(d)})
              </button>
            ))}
            <p className="text-[11px]">{sameJob ? "⚠️ متقدم على نفس الوظيفة" : "لو تبي ترشحه لوظيفة ثانية كمل عادي، أو افتح ملفه ورشّحه من هناك"}</p>
          </div>
        )}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} /> أرسلت له الاستبيان المبدئي</label>
        <button className="btn-primary w-full" disabled={!name.trim() || !job || busy} onClick={save}>إضافة</button>
      </div>
    </Modal>
  );
}

/* ---------------- صندوق الأفكار التطويرية ---------------- */
function IdeasBox({ ideas, wsId, members, onChange }: { ideas: HireIdea[]; wsId: string; members: ReturnType<typeof useApp>["members"]; onChange: (i: HireIdea[]) => void }) {
  const [title, setTitle] = useState(""); const [body, setBody] = useState(""); const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<"open" | "all">("open");
  const add = async () => {
    if (!title.trim()) return;
    setBusy(true);
    const { data, error } = await supabase().from("hire_ideas").insert({ workspace_id: wsId, title: title.trim(), body: body.trim() || null }).select().single();
    setBusy(false);
    if (error) return notify(permError(error.message));
    onChange([data as HireIdea, ...ideas]); setTitle(""); setBody("");
  };
  const setStatus = async (i: HireIdea, status: HireIdea["status"]) => {
    onChange(ideas.map((x) => (x.id === i.id ? { ...x, status } : x)));
    const { error } = await supabase().from("hire_ideas").update({ status }).eq("id", i.id);
    if (error) notify(permError(error.message));
  };
  const del = async (i: HireIdea) => {
    if (!confirm(`حذف الفكرة «${i.title}»؟`)) return;
    const { error } = await supabase().from("hire_ideas").delete().eq("id", i.id);
    if (error) return notify(permError(error.message));
    onChange(ideas.filter((x) => x.id !== i.id));
  };
  const who = (id: string | null) => {
    const p = members.find((x) => x.user_id === id)?.profile;
    return p?.full_name ?? p?.email?.split("@")[0] ?? "";
  };
  const list = ideas.filter((i) => filter === "all" || i.status === "new" || i.status === "planned");
  return (
    <div className="space-y-3">
      <div className="card p-3 space-y-2">
        <p className="text-sm font-semibold">💡 فكرة تطويرية لرحلة التوظيف</p>
        <p className="text-[11px] text-muted">أي شي لاحظته يسهّل الشغل أو يقلل الأخطاء — تنحفظ هنا لين نراجعها ونقرر.</p>
        <input className="input" placeholder="الفكرة باختصار — مثال: رسالة تذكير تلقائية قبل المقابلة بساعة" value={title} onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && !e.shiftKey && add()} />
        <textarea className="input min-h-[60px] py-2 text-sm" placeholder="التفاصيل (اختياري): وش المشكلة؟ ووش الحل المقترح؟" value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="btn-primary w-full" disabled={!title.trim() || busy} onClick={add}><Plus size={15} /> أضف الفكرة</button>
      </div>
      <div className="flex items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={[{ value: "open", label: "المفتوحة" }, { value: "all", label: `الكل (${ideas.length})` }]} />
      </div>
      <div className="card p-2">
        {!list.length ? <Empty icon="💡" title="ما فيه أفكار بعد" hint="أول فكرة تكتبها تطلع هنا" />
          : list.map((i) => (
            <div key={i.id} className="group rounded-xl px-3 py-2.5 hover:bg-ink/[.03]">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className={cn("text-sm font-medium", i.status === "done" && "line-through text-muted")}>{i.title}</p>
                  {i.body && <p className="text-xs text-muted whitespace-pre-line mt-0.5">{i.body}</p>}
                  <p className="text-[11px] text-muted/70 mt-1">{who(i.created_by)}{who(i.created_by) ? " · " : ""}{new Date(i.created_at).toLocaleDateString("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short" })}</p>
                </div>
                <button className="hidden group-hover:flex icon-btn h-7 w-7 text-red-600" onClick={() => del(i)}><Trash2 size={13} /></button>
              </div>
              <div className="flex flex-wrap gap-1 mt-1.5">
                {(Object.keys(IDEA_STATUS) as HireIdea["status"][]).map((s) => (
                  <button key={s} onClick={() => setStatus(i, s)} className="chip h-6 px-2 text-[11px] border"
                    style={i.status === s ? { background: IDEA_STATUS[s].color, color: "#fff", borderColor: "transparent" } : { color: IDEA_STATUS[s].color, borderColor: IDEA_STATUS[s].color + "55" }}>
                    {IDEA_STATUS[s].l}
                  </button>
                ))}
              </div>
            </div>
          ))}
      </div>
    </div>
  );
}

/* ---------------- الإعدادات ---------------- */
function SettingsPanel({ settings, wsId, canEdit, canPerms, onSaved, sampleJob }: {
  settings: HireSettings; wsId: string; canEdit: boolean; canPerms: boolean; onSaved: (s: HireSettings) => void; sampleJob?: HireJob;
}) {
  const [f, setF] = useState<HireSettings>(settings);
  const [tpl, setTpl] = useState<TemplateKey>("screen");
  const [busy, setBusy] = useState(false);
  useEffect(() => setF(settings), [settings]);
  const sample = { name: "{الاسم}", interview_at: null, onsite_at: null } as unknown as Candidate;
  const base = baseMessage(tpl, sample, sampleJob ? { ...sampleJob, title: "{الوظيفة}" } : undefined, { client: "{الشركة}", screenUrl: "{رابط_الاستبيان}" });
  const cur = f.templates[tpl] ?? { subject: base.subject, body: base.body.replace(/شركة \{الشركة\}/g, "{الشركة}") };
  const setTplVal = (p: Partial<{ subject: string; body: string }>) => setF({ ...f, templates: { ...f.templates, [tpl]: { ...cur, ...p } } });
  const save = async () => {
    setBusy(true);
    const clean = { ...f, templates: Object.fromEntries(Object.entries(f.templates).filter(([, v]) => v && v.body.trim())) };
    const { error } = await supabase().from("hire_settings").upsert({ workspace_id: wsId, settings: clean, updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) return notify(permError(error.message));
    onSaved(clean); notify("انحفظت الإعدادات");
  };
  const num = (k: "screen_reminder_hours" | "reject_wait_days" | "reserve_review_days" | "interview_minutes", l: string, unit: string, hint: string) => (
    <div className="flex items-center gap-2">
      <div className="flex-1"><p className="text-sm">{l}</p><p className="text-[11px] text-muted">{hint}</p></div>
      <input type="number" min={1} disabled={!canEdit} className="input h-9 w-20 text-center" value={f[k]} onChange={(e) => setF({ ...f, [k]: Math.max(1, +e.target.value || 1) })} />
      <span className="text-xs text-muted w-10">{unit}</span>
    </div>
  );
  return (
    <div className="space-y-3">
      {!canEdit && <p className="rounded-xl bg-amber-500/10 text-amber-800 text-xs px-3 py-2">تقدر تشوف الإعدادات بس — التعديل يحتاج صلاحية «يعدّل إعدادات التوظيف».</p>}
      <div className="card p-4 space-y-3">
        <p className="text-sm font-semibold">⏱️ المدد</p>
        {num("screen_reminder_hours", "تذكير الاستبيان", "ساعة", "بعدها يطلع المتقدم متأخر ويقترح رسالة التذكير")}
        {num("reject_wait_days", "مهلة الاعتذار", "يوم", "من وقت قرار الاعتذار — يُراجع القرار قبل الإرسال")}
        {num("reserve_review_days", "مراجعة الاحتياط", "يوم", "بعدها يرجع المتقدم في «مطلوب مني» للمراجعة")}
        {num("interview_minutes", "مدة المقابلة في التقويم", "دقيقة", "تنحسب في رابط تقويم قوقل")}
      </div>

      <div className="card p-4 space-y-2">
        <p className="text-sm font-semibold">✉️ قوالب الرسائل</p>
        <div className="flex flex-wrap gap-1">
          {TEMPLATES.map((t) => (
            <button key={t.k} onClick={() => setTpl(t.k)} className={cn("chip h-7 px-2.5 text-xs", tpl === t.k ? "bg-brand text-white" : "bg-ink/5 text-muted")}>
              {t.l}{f.templates[t.k] ? " ✎" : ""}
            </button>
          ))}
        </div>
        <input className="input" disabled={!canEdit} placeholder="عنوان الإيميل" value={cur.subject} onChange={(e) => setTplVal({ subject: e.target.value })} />
        <textarea className="input min-h-[200px] py-2 text-sm leading-6" disabled={!canEdit} value={cur.body} onChange={(e) => setTplVal({ body: e.target.value })} />
        <p className="text-[11px] text-muted">متغيرات تنعبى تلقائي: {TEMPLATE_VARS.map((v) => <code key={v} className="mx-0.5 px-1 rounded bg-ink/5">{v}</code>)}</p>
        {f.templates[tpl] && canEdit && (
          <button className="text-xs text-brand" onClick={() => { const t = { ...f.templates }; delete t[tpl]; setF({ ...f, templates: t }); }}>↺ رجّع الصيغة المعتمدة الأصلية</button>
        )}
      </div>

      <div className="card p-4 space-y-2">
        <p className="text-sm font-semibold">⭐ معايير تقييم المقابلة</p>
        <p className="text-[11px] text-muted">يعتمدها المدير. تطلع كبطاقة تقييم (1–5) في ملف المتقدم بعد المقابلة، ويستخدمها المساعد في المقارنة.</p>
        <CriteriaEditor value={f.criteria} onChange={(v) => setF({ ...f, criteria: v })} disabled={!canEdit} />
      </div>

      <div className="card p-4 space-y-2">
        <p className="text-sm font-semibold">🤖 المساعد الذكي</p>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" disabled={!canEdit} checked={f.ai_enabled} onChange={(e) => setF({ ...f, ai_enabled: e.target.checked })} /> مفعّل لهالمساحة</label>
        <p className="text-[11px] text-muted leading-5">يقرأ ويحلل ويقترح بس — ما يغيّر مراحل ولا يسجّل قرارات. ما يرسل الجوالات ولا الإيميلات ولا الروابط للمزود.</p>
      </div>

      <div className="card p-4 space-y-2">
        <p className="text-sm font-semibold">🔐 الصلاحيات</p>
        <p className="text-xs text-muted leading-5">
          صلاحيات التوظيف صارت مفصّلة: <b>يدير التوظيف</b> (يشوف ويحرك المتقدمين)، <b>يسجّل القرار</b> (للمدير)، <b>يحذف متقدمين</b>، و<b>يعدّل الإعدادات</b>.
          تتحكم فيها لكل دور أو لكل شخص من صفحة الفريق.
        </p>
        {canPerms && <Link href="/team" className="btn-outline h-8 px-3 text-xs inline-flex">فتح الأدوار والصلاحيات ←</Link>}
      </div>

      {canEdit && <button className="btn-primary w-full" disabled={busy} onClick={save}>حفظ الإعدادات</button>}
    </div>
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
