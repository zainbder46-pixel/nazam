"use client";

import { useEffect, useMemo, useState } from "react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ClipboardPaste, MessageCircle, X } from "lucide-react";
import { Modal, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { notify } from "@/lib/undo";
import { permError } from "@/lib/perms";
import { cn } from "@/lib/utils";
import {
  type Candidate, type HireEvent, type HireJob, type HireOutcome, type HireSettings, type HireStage, type TemplateKey,
  OUTCOMES, STAGES, TEMPLATES, message, personKeys, waLink,
} from "@/lib/hiring";

const DAY = 86400000;
const fmtN = (n: number) => (Math.round(n * 10) / 10).toString();

/* ================= التحليلات ================= */
export function Analytics({ cands, jobs, wsId, jobF }: { cands: Candidate[]; jobs: HireJob[]; wsId: string; jobF: string | null }) {
  const [events, setEvents] = useState<HireEvent[] | null>(null);
  useEffect(() => {
    supabase().from("hire_events").select("id,candidate_id,from_stage,to_stage,created_at").eq("workspace_id", wsId).order("created_at").limit(5000)
      .then(({ data }) => setEvents((data as HireEvent[]) ?? []));
  }, [wsId]);
  const list = jobF ? cands.filter((c) => c.job_id === jobF) : cands;
  const ids = new Set(list.map((c) => c.id));
  const order = STAGES.map((s) => s.k as string);
  const ix = (s: string | null) => (s === "hired" ? order.length : s ? order.indexOf(s) : -1);

  const data = useMemo(() => {
    if (!events) return null;
    const ev = events.filter((e) => ids.has(e.candidate_id));
    const byC = new Map<string, HireEvent[]>();
    for (const e of ev) { if (!byC.has(e.candidate_id)) byC.set(e.candidate_id, []); byC.get(e.candidate_id)!.push(e); }
    // أعلى مرحلة وصلها كل متقدم
    const reach = new Map<string, number>();
    for (const c of list) {
      let m = c.stage === "closed" ? (c.outcome === "hired" ? order.length : -1) : ix(c.stage);
      for (const e of byC.get(c.id) ?? []) { m = Math.max(m, ix(e.to_stage), ix(e.from_stage)); }
      reach.set(c.id, Math.max(m, 0));
    }
    const funnel = [...STAGES.filter((s) => s.k !== "onsite" && s.k !== "partner").map((s) => ({ l: s.short, k: s.k, color: s.color })), { l: "توظّف", k: "hired", color: OUTCOMES.hired.color }]
      .map((s) => ({ ...s, v: list.filter((c) => (reach.get(c.id) ?? 0) >= ix(s.k)).length }));
    // متوسط الأيام في كل مرحلة (من السجل)
    const dur = new Map<string, number[]>();
    for (const [cid, es] of byC) {
      const c = list.find((x) => x.id === cid);
      for (let i = 0; i < es.length; i++) {
        const st = es[i].to_stage; if (!st || !order.includes(st)) continue;
        if (es[i].from_stage === st) continue; // ملاحظة قرار، مو انتقال
        const nextT = es.slice(i + 1).find((x) => x.from_stage !== x.to_stage)?.created_at ?? (c && c.stage === st ? new Date().toISOString() : null);
        if (!nextT) continue;
        const d = (new Date(nextT).getTime() - new Date(es[i].created_at).getTime()) / DAY;
        if (!dur.has(st)) dur.set(st, []); dur.get(st)!.push(d);
      }
    }
    const stageDays = STAGES.map((s) => { const a = dur.get(s.k) ?? []; return { l: s.short, color: s.color, v: a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0, n: a.length }; }).filter((x) => x.n);
    // المصادر
    const src = new Map<string, { n: number; inter: number; hired: number }>();
    for (const c of list) {
      const k = c.source || "غير محدد"; const r = reach.get(c.id) ?? 0;
      if (!src.has(k)) src.set(k, { n: 0, inter: 0, hired: 0 });
      const o = src.get(k)!; o.n++; if (r >= ix("interviewed")) o.inter++; if (c.outcome === "hired") o.hired++;
    }
    const sources = [...src.entries()].map(([k, v]) => ({ k, ...v })).sort((a, b) => b.n - a.n);
    // نتائج الإقفال
    const outcomes = (Object.keys(OUTCOMES) as HireOutcome[]).map((o) => ({ l: OUTCOMES[o].l, color: OUTCOMES[o].color, v: list.filter((c) => c.stage === "closed" && c.outcome === o).length })).filter((x) => x.v);
    // متقدمين جدد آخر ٨ أسابيع
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const end = Date.now() - (7 - i) * 7 * DAY, start = end - 7 * DAY;
      return { l: new Date(start).toLocaleDateString("ar-SA-u-nu-latn-ca-gregory", { day: "numeric", month: "short" }), v: list.filter((c) => { const t = new Date(c.created_at).getTime(); return t >= start && t < end; }).length };
    });
    const hiredDays = list.filter((c) => c.outcome === "hired").map((c) => (new Date(c.stage_at).getTime() - new Date(c.created_at).getTime()) / DAY);
    return { funnel, stageDays, sources, outcomes, weeks, avgHire: hiredDays.length ? hiredDays.reduce((a, b) => a + b, 0) / hiredDays.length : null };
  }, [events, list.length, jobF]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!data) return <Spinner />;
  const max = Math.max(1, data.funnel[0]?.v ?? 1);
  const slowest = [...data.stageDays].sort((a, b) => b.v - a.v)[0];
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">{jobF ? `تحليل «${jobs.find((j) => j.id === jobF)?.title}»` : "تحليل كل الطلبات"} · {list.length} متقدم{data.avgHire != null ? ` · متوسط مدة التوظيف ${fmtN(data.avgHire)} يوم` : ""}</p>
      <div className="grid md:grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-sm font-semibold mb-3">🔻 قمع التوظيف (كم وصل لكل مرحلة)</p>
          <div className="space-y-1.5">
            {data.funnel.map((s, i) => (
              <div key={s.k} className="flex items-center gap-2 text-xs">
                <span className="w-16 shrink-0 text-muted">{s.l}</span>
                <div className="flex-1 h-6 rounded-lg bg-ink/[.04] overflow-hidden">
                  <div className="h-full rounded-lg flex items-center px-2 text-white text-[11px] font-medium" style={{ width: `${Math.max(6, (s.v / max) * 100)}%`, background: s.color }}>{s.v}</div>
                </div>
                <span className="w-10 text-[10px] text-muted tabular-nums">{i && data.funnel[i - 1].v ? `${Math.round((s.v / data.funnel[i - 1].v) * 100)}%` : ""}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="card p-4">
          <p className="text-sm font-semibold mb-1">⏱️ متوسط الأيام في كل مرحلة</p>
          {slowest && <p className="text-[11px] text-muted mb-2">أبطأ مرحلة: <b className="text-ink/80">{slowest.l}</b> ({fmtN(slowest.v)} يوم) — هنا أكبر فرصة لتسريع الرحلة</p>}
          <div className="h-48" dir="ltr">
            <ResponsiveContainer><BarChart data={data.stageDays}><XAxis dataKey="l" tick={{ fontSize: 10 }} interval={0} /><YAxis tick={{ fontSize: 10 }} width={24} />
              <Tooltip formatter={(v) => [`${fmtN(Number(v))} يوم`, "المتوسط"]} />
              <Bar dataKey="v" radius={[6, 6, 0, 0]}>{data.stageDays.map((d) => <Cell key={d.l} fill={d.color} />)}</Bar></BarChart></ResponsiveContainer>
          </div>
        </div>
        <div className="card p-4">
          <p className="text-sm font-semibold mb-2">📥 المصادر — وين يجي أفضل المتقدمين؟</p>
          <table className="w-full text-xs">
            <thead><tr className="text-muted"><td className="py-1">المصدر</td><td>متقدمين</td><td>وصلوا مقابلة</td><td>توظفوا</td></tr></thead>
            <tbody>{data.sources.map((s) => (
              <tr key={s.k} className="border-t border-line"><td className="py-1.5 font-medium">{s.k}</td><td className="tabular-nums">{s.n}</td>
                <td className="tabular-nums">{s.inter} <span className="text-muted">({Math.round((s.inter / s.n) * 100)}%)</span></td><td className="tabular-nums">{s.hired}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div className="card p-4">
          <p className="text-sm font-semibold mb-2">📈 متقدمين جدد (آخر ٨ أسابيع)</p>
          <div className="h-36" dir="ltr">
            <ResponsiveContainer><BarChart data={data.weeks}><XAxis dataKey="l" tick={{ fontSize: 9 }} interval={0} /><Tooltip formatter={(v) => [v, "متقدم"]} />
              <Bar dataKey="v" fill="#7c3aed" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
          </div>
          {!!data.outcomes.length && <div className="flex flex-wrap gap-1.5 mt-2">{data.outcomes.map((o) => <span key={o.l} className="chip h-6 px-2 text-[11px]" style={{ background: o.color + "1a", color: o.color }}>{o.l}: {o.v}</span>)}</div>}
        </div>
      </div>
    </div>
  );
}

/* ================= الإجراءات الجماعية ================= */
export function BulkBar({ selected, cands, jobById, settings, clientOf, sender, screenUrl, onClear, onDone }: {
  selected: Set<string>; cands: Candidate[]; jobById: Map<string, HireJob>; settings: HireSettings; clientOf: (j?: HireJob) => string | undefined;
  sender?: string; screenUrl?: string; onClear: () => void; onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [closing, setClosing] = useState<HireOutcome | null>(null); const [reason, setReason] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [waTpl, setWaTpl] = useState<TemplateKey | null>(null);
  const [sent, setSent] = useState<Set<string>>(new Set());
  const sel = cands.filter((c) => selected.has(c.id));
  if (!sel.length) return null;
  const run = async (patch: Partial<Candidate>, label: string) => {
    setBusy(true);
    const { error } = await supabase().from("hire_candidates").update(patch).in("id", [...selected]);
    setBusy(false);
    if (error) return notify(permError(error.message));
    notify(`${label} (${sel.length})`); onDone();
  };
  const addNote = async () => {
    if (!note?.trim()) return;
    setBusy(true);
    const stamp = new Date().toLocaleDateString("en-CA");
    const res = await Promise.all(sel.map((c) => supabase().from("hire_candidates").update({ notes: `${c.notes ? c.notes + "\n" : ""}[${stamp}] ${note.trim()}` }).eq("id", c.id)));
    setBusy(false);
    const err = res.find((r) => r.error)?.error; if (err) return notify(permError(err.message));
    setNote(null); notify(`انضافت الملاحظة لـ ${sel.length}`); onDone();
  };
  return (
    <>
      <div className="sticky bottom-3 z-20 mt-3 card shadow-lg p-2 flex flex-wrap items-center gap-1.5 border-brand/40">
        <span className="text-xs font-semibold px-2">✔ {sel.length} محدد</span>
        <select className="input h-8 w-auto text-xs" disabled={busy} value="" onChange={(e) => e.target.value && run({ stage: e.target.value as HireStage, outcome: null, outcome_reason: null }, "انتقلوا")}>
          <option value="">نقل لمرحلة…</option>
          {STAGES.filter((s) => !["offer"].includes(s.k)).map((s) => <option key={s.k} value={s.k}>{s.l}</option>)}
        </select>
        {(["no_reply", "withdrew", "reserve"] as HireOutcome[]).map((o) => (
          <button key={o} disabled={busy} onClick={() => { setReason(o === "no_reply" ? "ما رد على التواصل" : ""); setClosing(o); }} className="chip h-8 px-2.5 border border-line text-xs">{OUTCOMES[o].icon} {OUTCOMES[o].l}</button>
        ))}
        <button disabled={busy} onClick={() => setNote("")} className="chip h-8 px-2.5 border border-line text-xs">📝 ملاحظة</button>
        <button disabled={busy} onClick={() => { setSent(new Set()); setWaTpl("reminder"); }} className="chip h-8 px-2.5 border border-line text-xs"><MessageCircle size={13} /> رسائل واتساب</button>
        <button onClick={onClear} className="icon-btn h-8 w-8 mr-auto"><X size={14} /></button>
      </div>

      <Modal open={!!closing} onClose={() => setClosing(null)} title={closing ? `${OUTCOMES[closing].icon} ${OUTCOMES[closing].l} — ${sel.length} متقدم` : ""}>
        <div className="space-y-3">
          <p className="text-xs text-muted">{closing === "reserve" ? `الاحتياط مو رفض — يُراجعون بعد ${settings.reserve_review_days} يوم.` : "مو رفض — تقدر ترجعهم للدورة أي وقت."}</p>
          <div className="max-h-32 overflow-y-auto text-xs text-muted">{sel.map((c) => c.name).join("، ")}</div>
          <textarea className="input min-h-[70px] py-2" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="السبب" />
          <button className="btn-primary w-full" disabled={busy || reason.trim().length < 2} onClick={async () => { await run({ stage: "closed", outcome: closing!, outcome_reason: reason.trim() }, "انقفلت البطاقات"); setClosing(null); }}>اقفل {sel.length} بطاقة</button>
        </div>
      </Modal>

      <Modal open={note !== null} onClose={() => setNote(null)} title={`📝 ملاحظة لـ ${sel.length} متقدم`}>
        <div className="space-y-3">
          <textarea autoFocus className="input min-h-[80px] py-2" value={note ?? ""} onChange={(e) => setNote(e.target.value)} placeholder="مثال: أُرسل لهم تذكير بالاستبيان" />
          <p className="text-[11px] text-muted">تنضاف تحت ملاحظاتهم الحالية مع التاريخ — ما تمسح شي.</p>
          <button className="btn-primary w-full" disabled={busy || !note?.trim()} onClick={addNote}>أضف</button>
        </div>
      </Modal>

      <Modal open={!!waTpl} onClose={() => setWaTpl(null)} title="💬 رسائل واتساب جماعية">
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1">{TEMPLATES.map((t) => <button key={t.k} onClick={() => setWaTpl(t.k)} className={cn("chip h-6 px-2 text-[11px]", waTpl === t.k ? "bg-brand text-white" : "bg-ink/5 text-muted")}>{t.l}</button>)}</div>
          <p className="text-[11px] text-muted">كل رسالة تنفتح برسالتها الخاصة (بالاسم والوظيفة). اضغط على كل شخص — تنعلّم اللي فتحتها.</p>
          <div className="max-h-80 overflow-y-auto space-y-1">
            {waTpl && sel.map((c) => {
              const j = jobById.get(c.job_id ?? "");
              const link = waLink(c.phone, message(waTpl, c, j, { screenUrl, client: clientOf(j), sender, settings }).body);
              return (
                <div key={c.id} className="flex items-center gap-2 rounded-lg border border-line px-2.5 py-1.5">
                  <span className="text-sm flex-1 truncate">{sent.has(c.id) ? "✅ " : ""}{c.name}</span>
                  {link ? <a href={link} target="_blank" rel="noreferrer" onClick={() => setSent((s) => new Set(s).add(c.id))} className="btn-primary h-7 px-2.5 text-xs"><MessageCircle size={12} /> افتح</a>
                    : <span className="text-[11px] text-muted">بدون جوال</span>}
                </div>
              );
            })}
          </div>
          <p className="text-[11px] text-muted">{sent.size}/{sel.length} انفتحت</p>
        </div>
      </Modal>
    </>
  );
}

/* ================= الاستيراد من شيت ================= */
type Field = "name" | "phone" | "email" | "city" | "cv_url" | "source" | "notes" | "";
const FIELD_L: Record<Exclude<Field, "">, string> = { name: "الاسم", phone: "الجوال", email: "الإيميل", city: "المدينة", cv_url: "رابط السيفي", source: "المصدر", notes: "ملاحظات" };
const guess = (h: string): Field => {
  const s = h.toLowerCase();
  if (/اسم|name/.test(s)) return "name";
  if (/جوال|هاتف|رقم|phone|mobile|واتس/.test(s)) return "phone";
  if (/ايميل|إيميل|بريد|mail/.test(s)) return "email";
  if (/مدين|سكن|city/.test(s)) return "city";
  if (/سير|سيفي|cv|resume|رابط/.test(s)) return "cv_url";
  if (/مصدر|source/.test(s)) return "source";
  if (/ملاحظ|note/.test(s)) return "notes";
  return "";
};
const parseRows = (t: string) => t.replace(/\r/g, "").split("\n").filter((l) => l.trim()).map((l) => (l.includes("\t") ? l.split("\t") : l.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)).map((x) => x.replace(/^"|"$/g, "").trim()));

export function ImportModal({ open, onClose, jobs, defaultJob, wsId, existing, onDone }: {
  open: boolean; onClose: () => void; jobs: HireJob[]; defaultJob: string | null; wsId: string; existing: Candidate[]; onDone: (n: number) => void;
}) {
  const [text, setText] = useState(""); const [job, setJob] = useState(""); const [source, setSource] = useState(""); const [stage, setStage] = useState<HireStage>("new");
  const [map, setMap] = useState<Field[]>([]); const [busy, setBusy] = useState(false); const [skipDupes, setSkipDupes] = useState(true);
  useEffect(() => { if (open) { setText(""); setJob(defaultJob ?? jobs[0]?.id ?? ""); setSource(""); setStage("new"); setMap([]); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = useMemo(() => parseRows(text), [text]);
  const hasHeader = rows.length > 0 && rows[0].some((h) => guess(h));
  useEffect(() => { if (rows.length) setMap(hasHeader ? rows[0].map(guess) : rows[0].map((_, i) => (i === 0 ? "name" : i === 1 ? "phone" : ""))); }, [rows[0]?.join("|")]); // eslint-disable-line react-hooks/exhaustive-deps
  const body = hasHeader ? rows.slice(1) : rows;
  const items = body.map((r) => {
    const o: Partial<Record<Exclude<Field, "">, string>> = {};
    map.forEach((f, i) => { if (f && r[i]) o[f] = o[f] ? `${o[f]} ${r[i]}` : r[i]; });
    const probe = { name: o.name ?? "", phone: o.phone ?? null, email: o.email ?? null } as Candidate;
    const keys = new Set(personKeys(probe));
    const dupe = existing.find((x) => x.job_id === job && personKeys(x).some((k) => keys.has(k)));
    const other = !dupe && existing.find((x) => personKeys(x).some((k) => keys.has(k)));
    return { o, dupe, other };
  }).filter((x) => x.o.name);
  const toAdd = items.filter((x) => !(skipDupes && x.dupe));
  const save = async () => {
    if (!job || !toAdd.length) return;
    setBusy(true);
    const { error } = await supabase().from("hire_candidates").insert(toAdd.map(({ o }) => ({
      workspace_id: wsId, job_id: job, name: o.name!.trim(), phone: o.phone ?? null, email: o.email ?? null, city: o.city ?? null,
      cv_url: o.cv_url && /^https?:/.test(o.cv_url) ? o.cv_url : null, source: o.source ?? (source.trim() || null),
      notes: o.notes ?? null, stage,
    })));
    setBusy(false);
    if (error) return notify(permError(error.message));
    onDone(toAdd.length);
  };
  return (
    <Modal open={open} onClose={onClose} title="📥 استيراد متقدمين من شيت">
      <div className="space-y-3">
        <p className="text-[11px] text-muted leading-5">حدد الصفوف في Google Sheets (مع صف العناوين) وانسخها والصقها هنا. يتعرف على الأعمدة تلقائي، ويتخطى المكرر على نفس الوظيفة. الشيت الأصلي ما يتغيّر.</p>
        <textarea autoFocus className="input min-h-[110px] py-2 text-xs" dir="auto" placeholder={"الاسم\tالجوال\tالإيميل\tالمدينة\n…"} value={text} onChange={(e) => setText(e.target.value)} />
        <div className="grid grid-cols-3 gap-2">
          <select className="input h-9 text-xs" value={job} onChange={(e) => setJob(e.target.value)}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</select>
          <input className="input h-9 text-xs" placeholder="المصدر للكل (اختياري)" value={source} onChange={(e) => setSource(e.target.value)} />
          <select className="input h-9 text-xs" value={stage} onChange={(e) => setStage(e.target.value as HireStage)}>
            {STAGES.slice(0, 4).map((s) => <option key={s.k} value={s.k}>يبدأ من: {s.l}</option>)}
          </select>
        </div>
        {rows.length > 0 && (<>
          <div className="overflow-x-auto">
            <div className="flex gap-1.5 min-w-max">
              {map.map((f, i) => (
                <div key={i} className="w-32 shrink-0">
                  <select className={cn("input h-8 text-[11px]", f ? "border-brand/50" : "opacity-60")} value={f} onChange={(e) => setMap(map.map((x, k) => (k === i ? e.target.value as Field : x)))}>
                    <option value="">— تجاهل —</option>
                    {(Object.keys(FIELD_L) as Exclude<Field, "">[]).map((k) => <option key={k} value={k}>{FIELD_L[k]}</option>)}
                  </select>
                  <p className="text-[10px] text-muted truncate mt-0.5 px-1">{hasHeader ? rows[0][i] : body[0]?.[i]}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="max-h-48 overflow-y-auto rounded-xl border border-line divide-y divide-line">
            {items.slice(0, 100).map((x, i) => (
              <div key={i} className={cn("flex items-center gap-2 px-2.5 py-1.5 text-xs", x.dupe && skipDupes && "opacity-40 line-through")}>
                <span className="font-medium flex-1 truncate">{x.o.name}</span>
                <span className="text-muted" dir="ltr">{x.o.phone ?? ""}</span>
                {x.dupe ? <span className="chip h-5 px-1.5 text-[10px] bg-amber-500/10 text-amber-700">مكرر بنفس الوظيفة</span>
                  : x.other ? <span className="chip h-5 px-1.5 text-[10px] bg-sky-500/10 text-sky-700">🔁 متقدم على وظيفة ثانية</span> : null}
              </div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={skipDupes} onChange={(e) => setSkipDupes(e.target.checked)} /> تخطّى المكرر على نفس الوظيفة ({items.filter((x) => x.dupe).length})</label>
        </>)}
        {!map.includes("name") && rows.length > 0 && <p className="text-[11px] text-red-600">حدد عمود «الاسم»</p>}
        <button className="btn-primary w-full" disabled={busy || !job || !toAdd.length || !map.includes("name")} onClick={save}><ClipboardPaste size={15} /> أضف {toAdd.length} متقدم</button>
      </div>
    </Modal>
  );
}

/* ================= بطاقة تقييم المقابلة ================= */
export function Scorecard({ c, criteria, update }: { c: Candidate; criteria: string[]; update: (id: string, p: Partial<Candidate>) => Promise<void> }) {
  if (!criteria.length) return null;
  const sc = c.scores ?? {};
  const set = (k: string, p: { score?: number | null; note?: string | null }) => update(c.id, { scores: { ...sc, [k]: { ...sc[k], ...p } } });
  const vals = criteria.map((k) => sc[k]?.score).filter((x): x is number => typeof x === "number");
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-semibold text-muted">⭐ تقييم المقابلة (المعايير المعتمدة)</h3>
        {avg != null && <span className="text-xs font-semibold text-brand">{fmtN(avg)} / 5 · {vals.length}/{criteria.length}</span>}
      </div>
      {criteria.map((k) => (
        <div key={k} className="rounded-xl border border-line p-2 space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-xs flex-1">{k}</span>
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} onClick={() => set(k, { score: sc[k]?.score === n ? null : n })}
                className={cn("h-7 w-7 rounded-lg text-xs border", sc[k]?.score === n ? "bg-brand text-white border-transparent" : "border-line text-muted hover:text-ink")}>{n}</button>
            ))}
          </div>
          <input className="input h-8 text-xs" placeholder="ملاحظة (اختياري)" defaultValue={sc[k]?.note ?? ""}
            onBlur={(e) => { const v = e.target.value.trim() || null; if (v !== (sc[k]?.note ?? null)) set(k, { note: v }); }} />
        </div>
      ))}
      <p className="text-[10px] text-muted">التقييم للاستئناس ويساعد المدير — القرار يسجّله المدير.</p>
    </section>
  );
}

/* ================= تحرير المعايير (في الإعدادات) ================= */
export function CriteriaEditor({ value, onChange, disabled }: { value: string[]; onChange: (v: string[]) => void; disabled: boolean }) {
  const [t, setT] = useState("");
  const add = () => { const v = t.trim(); if (!v || value.includes(v)) return; onChange([...value, v]); setT(""); };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.map((k) => (
          <span key={k} className="chip h-7 px-2.5 text-xs bg-ink/5">{k}{!disabled && <button className="mr-1 text-muted hover:text-red-600" onClick={() => onChange(value.filter((x) => x !== k))}>✕</button>}</span>
        ))}
        {!value.length && <span className="text-[11px] text-muted">ما فيه معايير بعد — يحددها المدير</span>}
      </div>
      {!disabled && (
        <div className="flex gap-1.5">
          <input className="input h-9 text-xs" placeholder="معيار معتمد من المدير — مثال: مهارات التواصل" value={t} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
          <button className="btn-outline h-9 px-3 text-xs" onClick={add}>أضف</button>
        </div>
      )}
    </div>
  );
}
