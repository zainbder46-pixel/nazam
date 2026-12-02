"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, BarChart3, CalendarPlus, ChevronDown, Plus, Users } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useTasks } from "@/lib/useTasks";
import { Avatar, TaskItem, completeTask, memberName } from "@/components/TaskItem";
import { TaskDetail } from "@/components/TaskDetail";
import { Empty, Progress } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { addDays, cn, gregorianLong, hijri, lateDays, parseYmd, today } from "@/lib/utils";
import type { Task } from "@/lib/types";
import { type Candidate, nextAction, fmtWhen } from "@/lib/hiring";

type Score = { user_id: string; open_count: number; done_count: number; on_time: number; late: number; overdue: number; exceeded: number; score: number; notes: string };
type Ev = { id: string; task_id: string; user_id: string | null; field: string; old_value: string | null; new_value: string | null; reason: string | null; created_at: string };
type Cm = { id: string; task_id: string; user_id: string; body: string; files: unknown[]; created_at: string };
type Feed = { id: string; at: string; uid: string | null; task_id: string; icon: string; text: string; extra?: string | null };

const DAY = 86400000;
const PRI: Record<string, string> = { "0": "عادي", "1": "عادي", "2": "هام", "3": "عاجل" };

export function ago(iso?: string | null) {
  if (!iso) return "";
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  if (m < 1) return "الحين";
  if (m < 60) return `قبل ${m} د`;
  const h = Math.round(m / 60);
  if (h < 24) return `قبل ${h} س`;
  const d = Math.round(h / 24);
  return d === 1 ? "أمس" : `قبل ${d} أيام`;
}

/** الصفحة الرئيسية لمساحات الفريق: المدير يشوف وش يحتاج قراره وحال الفريق، والموظف يشوف وش مطلوب منه */
export function CommandCenter() {
  const { ws, members, lists, canEdit, tasksVersion, userId, can, profile, setQuickAddOpen, invites, clients } = useApp();
  const { tasks, update, remove, add, people, reads, markRead, setTaskPeople } = useTasks(ws?.id, tasksVersion);
  const [open, setOpen] = useState<Task | null>(null);
  const [scores, setScores] = useState<Score[]>([]);
  const [events, setEvents] = useState<Ev[]>([]);
  const [comments, setComments] = useState<Cm[]>([]);
  const [kpi, setKpi] = useState<string | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [cSel, setCSel] = useState<string | null>(null);
  const [hire, setHire] = useState<Candidate[] | null>(null);
  const [more, setMore] = useState<Record<string, boolean>>({});
  const t0 = today();
  const boss = can("reports.view") || can("tasks.view_all");

  // التقييم + آخر الحركة
  useEffect(() => {
    if (!ws) return;
    const sb = supabase();
    const d = new Date();
    const from = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
    const load = () => {
      sb.rpc("employee_scores", { p_ws: ws.id, p_from: from, p_to: t0 }).then(({ data }) => setScores((data as Score[]) ?? []));
      sb.from("task_events").select("id,task_id,user_id,field,old_value,new_value,reason,created_at").eq("workspace_id", ws.id)
        .order("created_at", { ascending: false }).limit(150).then(({ data }) => setEvents((data as Ev[]) ?? []));
      sb.from("task_comments").select("id,task_id,user_id,body,files,created_at").eq("workspace_id", ws.id)
        .order("created_at", { ascending: false }).limit(100).then(({ data }) => setComments((data as Cm[]) ?? []));
    };
    load();
    const ch = sb.channel(`cc-${ws.id}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "task_comments", filter: `workspace_id=eq.${ws.id}` }, (p: { new: Cm }) =>
        setComments((c) => [p.new, ...c].slice(0, 100)))
      .subscribe();
    const iv = setInterval(load, 120000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [ws?.id, tasksVersion, t0]); // eslint-disable-line react-hooks/exhaustive-deps

  // التوظيف (لمن عنده الصلاحية)
  const canHire = can("hiring.manage");
  useEffect(() => {
    if (!ws || !canHire) { setHire(null); return; }
    supabase().from("hire_candidates").select("*").eq("workspace_id", ws.id).neq("stage", "closed").then(({ data }) => setHire((data as Candidate[]) ?? []));
  }, [ws?.id, canHire, tasksVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  const byId = useMemo(() => new Map(tasks.map((t) => [t.id, t])), [tasks]);
  const assigneesOf = (t: Task) => people.filter((p) => p.task_id === t.id && p.kind === "assignee").map((p) => p.user_id);
  const isA = (t: Task, u = userId) => people.some((p) => p.task_id === t.id && p.user_id === u && p.kind === "assignee");
  const isFol = (t: Task) => t.created_by === userId || people.some((p) => p.task_id === t.id && p.user_id === userId && p.kind === "follower");
  const unread = (t: Task) => !!t.last_comment_at && t.last_comment_at > (reads[t.id] ?? "");
  // فتح المهمة يعتبر اطّلاع (لو ما فيها رسائل، عشان ما نخفي رسائل ما انقرت)
  const openTask = (t: Task) => { setOpen(t); if (!reads[t.id] && !t.comment_count) markRead(t.id); };
  const canCloseAll = can("tasks.close") && (can("tasks.view_all") || can("tasks.edit_any"));

  const openAll = tasks.filter((t) => t.status !== "done");
  // نطاق اللوحة: المدير كل الفريق، والموظف مهامه ومتابعاته
  const scope = boss ? openAll : openAll.filter((t) => isA(t) || isFol(t));
  const late = (t: Task) => lateDays(t.due_date, t.status);
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  const doneWeek = tasks.filter((t) => t.status === "done" && t.completed_at && t.completed_at >= weekAgo && (boss || isA(t) || isFol(t)));

  // ---------- يحتاج قرارك / منك ----------
  const groups = useMemo(() => {
    const seen = new Set<string>();
    const take = (k: string, title: string, hint: string, tone: string, list: Task[], action?: "approve") => {
      const items = list.filter((t) => !seen.has(t.id));
      items.forEach((t) => seen.add(t.id));
      return { k, title, hint, tone, items, action };
    };
    const twoDays = new Date(Date.now() - 2 * DAY).toISOString();
    const byLate = (a: Task, b: Task) => late(b) - late(a) || b.priority - a.priority;
    return [
      take("review", "⏳ تنتظر اعتمادك", "سلّمها المسؤول — اعتمدها أو رجّعها بملاحظة", "text-amber-600",
        openAll.filter((t) => t.status === "review" && (isFol(t) || canCloseAll)), "approve"),
      take("ask", "🙋 يطلبون ردّك", "المسؤول محتاج منك شي عشان يكمل", "text-violet-600",
        openAll.filter((t) => t.needs_follower && (isFol(t) || boss))),
      take("new", "🆕 مسندة لك وما فتحتها", "اطّلع عليها وابدأ أو اسأل في المحادثة", "text-brand",
        openAll.filter((t) => isA(t) && !reads[t.id] && t.status === "todo" && t.created_by !== userId)),
      take("late", "⏰ متأخرة عليك", "تعدّت آخر مهلة وأنت المسؤول", "text-red-600",
        openAll.filter((t) => isA(t) && late(t) > 0 && t.status !== "review").sort(byLate)),
      take("msg", "💬 رسائل ما قريتها", "فيه كلام جديد في محادثة مهمة تخصك", "text-sky-600",
        openAll.filter((t) => unread(t) && (isA(t) || isFol(t)))),
      take("exceeded", "⛔ متجاوزة في الفريق", "تعدّت المهلة بأكثر من 10 أيام — تحتاج تدخل", "text-red-700",
        boss ? openAll.filter((t) => late(t) > 10 && t.status !== "review").sort(byLate) : []),
      take("silent", "🤐 ما ردّوا عليها", "مسندة من يومين وأكثر وما فيه أي تفاعل من المسؤول", "text-orange-600",
        openAll.filter((t) => (isFol(t) || boss) && t.status === "todo" && !t.replied_at && t.created_at < twoDays
          && assigneesOf(t).some((u) => u !== userId))),
      take("orphan", "👤 بدون مسؤول", "مهام مفتوحة ما أحد ماسكها", "text-muted",
        boss ? openAll.filter((t) => !t.parent_id && t.kind !== "meeting" && !assigneesOf(t).length && !t.assignee_id) : []),
    ].filter((g) => g.items.length);
  }, [tasks, people, reads, userId, boss]); // eslint-disable-line react-hooks/exhaustive-deps
  const actionCount = groups.reduce((s, g) => s + g.items.length, 0);

  // ---------- مؤشرات ----------
  const KPIS = [
    { k: "open", l: "مفتوحة", c: "text-ink", list: scope.filter((t) => t.status !== "review" && t.kind !== "meeting") },
    { k: "today", l: "مهلتها اليوم", c: "text-amber-600", list: scope.filter((t) => t.due_date === t0 && t.status !== "review") },
    { k: "late", l: "متأخرة", c: "text-red-600", list: scope.filter((t) => late(t) > 0 && late(t) <= 10 && t.status !== "review") },
    { k: "exceeded", l: "متجاوزة", c: "text-red-700", list: scope.filter((t) => late(t) > 10 && t.status !== "review") },
    { k: "urgent", l: "عاجلة", c: "text-red-500", list: scope.filter((t) => t.priority >= 3 && t.status !== "review") },
    { k: "done", l: "أُقفلت هالأسبوع", c: "text-green-600", list: doneWeek },
  ];
  const kpiList = KPIS.find((x) => x.k === kpi)?.list ?? [];

  // ---------- الحركة ----------
  const feed: Feed[] = useMemo(() => {
    const title = (id: string) => byId.get(id)?.title;
    const items: Feed[] = [];
    for (const c of comments) {
      const tt = title(c.task_id); if (!tt) continue;
      items.push({ id: "c" + c.id, at: c.created_at, uid: c.user_id, task_id: c.task_id, icon: "💬", text: `علّق على «${tt}»`,
        extra: c.body ? c.body.slice(0, 90) : (c.files?.length ? "📎 مرفق" : null) });
    }
    for (const e of events) {
      const tt = title(e.task_id); if (!tt) continue;
      let icon = "✏️", text = `عدّل «${tt}»`;
      if (e.field === "status") {
        const v = e.new_value;
        [icon, text] = v === "review" ? ["✋", `سلّم «${tt}» وينتظر اعتماد`] : v === "done" ? ["✅", `أقفل «${tt}»`]
          : v === "doing" ? (e.old_value === "review" ? ["↩️", `رجّع «${tt}» للمسؤول`] : ["▶️", `بدأ في «${tt}»`]) : ["↩️", `رجّع «${tt}» مفتوحة`];
      } else if (e.field === "deadline") { icon = "📅"; text = `غيّر مهلة «${tt}» إلى ${e.new_value ?? "بدون"}`; }
      else if (e.field === "priority") { icon = "⚡"; text = `غيّر أولوية «${tt}» إلى ${PRI[e.new_value ?? ""] ?? e.new_value}`; }
      else if (e.field === "assignees") { icon = "👤"; text = `أسند «${tt}» إلى ${e.new_value || "—"}`; }
      else if (e.field === "followers") { icon = "👁️"; text = `غيّر متابع «${tt}» إلى ${e.new_value || "—"}`; }
      else if (e.field === "needs") { icon = "🙋"; text = `يحتاج رد على «${tt}»`; }
      else if (e.field === "title") { icon = "✏️"; text = `غيّر عنوان مهمة إلى «${tt}»`; }
      items.push({ id: "e" + e.id, at: e.created_at, uid: e.user_id, task_id: e.task_id, icon, text, extra: e.reason ? `السبب: ${e.reason}` : null });
    }
    for (const t of tasks) {
      if (t.created_at > new Date(Date.now() - 14 * DAY).toISOString() && !t.parent_id)
        items.push({ id: "t" + t.id, at: t.created_at, uid: t.created_by, task_id: t.id, icon: t.kind === "meeting" ? "📅" : "➕", text: `أضاف ${t.kind === "meeting" ? "اجتماع" : "مهمة"} «${t.title}»` });
    }
    return items.sort((a, b) => b.at.localeCompare(a.at));
  }, [comments, events, tasks, byId]);

  // آخر نشاط لكل عضو
  const lastSeen = useMemo(() => {
    const m: Record<string, string> = {};
    for (const f of feed) if (f.uid && (!m[f.uid] || f.at > m[f.uid])) m[f.uid] = f.at;
    return m;
  }, [feed]);

  // ---------- الفريق ----------
  const team = useMemo(() => members.map((m) => {
    const mine = openAll.filter((t) => isA(t, m.user_id));
    const s = scores.find((x) => x.user_id === m.user_id);
    return {
      m, open: mine.filter((t) => t.status !== "review").length,
      late: mine.filter((t) => late(t) > 0 && t.status !== "review").length,
      exceeded: mine.filter((t) => late(t) > 10 && t.status !== "review").length,
      urgent: mine.filter((t) => t.priority >= 3 && t.status !== "review").length,
      review: mine.filter((t) => t.status === "review").length,
      silent: mine.filter((t) => t.status === "todo" && !t.replied_at && t.created_by !== m.user_id).length,
      score: s?.score ?? null, last: lastSeen[m.user_id],
    };
  }).sort((a, b) => b.late - a.late || b.open - a.open), [members, tasks, people, scores, lastSeen]); // eslint-disable-line react-hooks/exhaustive-deps
  const maxOpen = Math.max(1, ...team.map((x) => x.open));
  const avgOpen = team.length ? team.reduce((s, x) => s + x.open, 0) / team.length : 0;
  const whoTasks = who ? openAll.filter((t) => isA(t, who)).sort((a, b) => late(b) - late(a) || b.priority - a.priority) : [];

  // ---------- الأسبوع ----------
  const week = Array.from({ length: 7 }, (_, i) => addDays(t0, i));
  const dayTasks = (d: string) => scope.filter((t) => t.due_date === d && t.status !== "review")
    .sort((a, b) => (a.due_time ?? "99").localeCompare(b.due_time ?? "99") || b.priority - a.priority);
  const meetingsToday = dayTasks(t0).filter((t) => t.kind === "meeting");

  const me = scores.find((s) => s.user_id === userId);
  const hour = new Date().getHours();
  const greet = hour < 12 ? "صباح الخير" : hour < 17 ? "مساء النور" : "مساء الخير";
  const lateN = scope.filter((t) => late(t) > 0 && t.status !== "review").length;
  const reviewN = groups.find((g) => g.k === "review")?.items.length ?? 0;
  const summary = [
    actionCount ? `${actionCount} شي يحتاج ${boss ? "قرارك" : "منك"}` : "ما فيه شي معلّق عليك",
    lateN ? `${lateN} متأخرة` : null,
    reviewN ? `${reviewN} تنتظر اعتمادك` : null,
    meetingsToday.length ? `${meetingsToday.length} اجتماع اليوم` : null,
  ].filter(Boolean).join(" · ");

  const row = (t: Task, action?: "approve") => (
    <div key={t.id} className="flex items-center gap-1">
      <div className="flex-1 min-w-0">
        <TaskItem task={t} members={members} canEdit={canEdit} onChange={update} onOpen={openTask} showArea={false}
          people={people} unread={unread(t)} showParent />
      </div>
      {action === "approve" && (
        <button className="btn-primary h-8 px-3 text-xs shrink-0 ml-2" onClick={async () => update(t.id, await completeTask(t))}>اعتمد</button>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {invites.length > 0 && (
        <Link href="/spaces" className="flex items-center gap-3 card p-4 border-gold/40 bg-gold/5">
          <span className="text-2xl">📨</span><span className="flex-1 text-sm">عندك {invites.length} دعوة للانضمام لمساحة مشتركة</span><ArrowLeft size={16} className="text-gold" />
        </Link>
      )}

      {/* الرأس */}
      <section className="relative overflow-hidden rounded-3xl bg-brand text-white p-6 sm:p-7 anim-rise">
        <div className="absolute inset-0 opacity-[.12]" style={{ backgroundImage: "radial-gradient(circle at 1px 1px, #fff 1px, transparent 0)", backgroundSize: "22px 22px" }} />
        <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-gold/30 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div className="min-w-0">
            <p className="text-white/70 text-sm">{gregorianLong()} · {hijri()} · {ws?.icon} {ws?.name}</p>
            <h1 className="text-2xl sm:text-3xl font-bold mt-1">{greet}، {profile?.full_name?.split(" ")[0] ?? ""} 👋</h1>
            <p className="text-white/85 mt-2 text-sm">{summary}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {can("tasks.create") && <button onClick={() => setQuickAddOpen(true)} className="h-10 px-4 rounded-xl bg-white text-brand font-semibold text-sm flex items-center gap-1.5"><Plus size={16} /> مهمة</button>}
            <Link href="/tasks?view=following" className="h-10 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-sm flex items-center gap-1.5"><CalendarPlus size={15} /> متابعاتي</Link>
            {can("reports.view") && <Link href="/report" className="h-10 px-4 rounded-xl bg-white/15 hover:bg-white/25 text-sm flex items-center gap-1.5"><BarChart3 size={15} /> التقرير</Link>}
          </div>
        </div>
      </section>

      {/* تقييمي — للموظف، ثابت فوق */}
      {!boss && (
        <section className="card p-4 sm:p-5">
          <div className="flex items-center gap-4">
            <div className="flex-1 min-w-0">
              <h2 className="font-semibold">⭐ تقييمك هالشهر</h2>
              <p className="text-[11px] text-muted mt-0.5 leading-5">يبدأ من 100 · يرتفع بس لما يعتمد المدير مهمتك وكانت مسلّمة قبل مهلتها · ينقص على التأخير، والعاجل ينقص أكثر · المتأخرة المفتوحة تنقص كل ما طالت</p>
            </div>
            <span className="text-3xl font-bold shrink-0" style={{ color: !me ? "#94a3b8" : me.score >= 85 ? "#16a34a" : me.score >= 65 ? "#f59e0b" : "#ef4444" }}>{me?.score ?? "—"}</span>
          </div>
          <Progress value={me?.score ?? 0} className="h-2 mt-3" color={!me ? undefined : me.score >= 85 ? "#16a34a" : me.score >= 65 ? "#f59e0b" : "#ef4444"} />
          {me && (
            <div className="flex flex-wrap gap-1.5 mt-3 text-[11px] font-medium">
              <span className="chip bg-green-500/10 text-green-700">✅ {me.on_time} اعتُمدت في وقتها</span>
              {me.late > 0 && <span className="chip bg-red-500/10 text-red-600">🐢 {me.late} سلّمتها متأخر</span>}
              {me.overdue > 0 && <span className="chip bg-red-500/10 text-red-600">⏰ {me.overdue} متأخرة مفتوحة</span>}
              <span className="chip bg-ink/5 text-muted">📂 {me.open_count} مفتوحة</span>
            </div>
          )}
        </section>
      )}

      {/* المؤشرات */}
      <section>
        <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3">
          {KPIS.map((x) => (
            <button key={x.k} onClick={() => setKpi(kpi === x.k ? null : x.k)}
              className={cn("card p-3 sm:p-4 text-right transition hover:-translate-y-0.5", kpi === x.k && "ring-2 ring-brand")}>
              <p className="text-[11px] sm:text-xs text-muted">{x.l}</p>
              <p className={cn("text-xl sm:text-2xl font-bold", x.list.length ? x.c : "text-muted")}>{x.list.length}</p>
            </button>
          ))}
        </div>
        {kpi && (
          <div className="card p-2 mt-3 anim-rise">
            <div className="flex items-center justify-between px-3 pt-2 pb-1">
              <h3 className="text-sm font-semibold">{KPIS.find((x) => x.k === kpi)?.l} · {kpiList.length}{boss ? " — كل الفريق" : ""}</h3>
              <button className="text-xs text-muted" onClick={() => setKpi(null)}>إخفاء</button>
            </div>
            {kpiList.length ? kpiList.sort((a, b) => late(b) - late(a) || b.priority - a.priority).slice(0, 40).map((t) => row(t))
              : <p className="text-sm text-muted px-3 pb-3">ولا وحدة 👌</p>}
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-[1.35fr_1fr] gap-6 items-start">
        {/* يحتاج قرارك */}
        <section className="card p-2">
          <div className="flex items-center justify-between px-3 pt-3 pb-1">
            <h2 className="font-semibold">{boss ? "🎯 يحتاج قرارك" : "🎯 مطلوب منك"}</h2>
            {actionCount > 0 && <span className="chip bg-red-500/10 text-red-600 text-xs font-semibold">{actionCount}</span>}
          </div>
          {!groups.length ? <Empty icon="✅" title="ما فيه شي معلّق" hint="كل شي ماشي — الفريق شغّال والمهام مستلمة" /> : groups.map((g) => {
            const shown = more[g.k] ? g.items : g.items.slice(0, 5);
            return (
              <div key={g.k} className="mt-2">
                <div className="px-3 pt-2">
                  <h3 className={cn("text-sm font-semibold", g.tone)}>{g.title} · {g.items.length}</h3>
                  <p className="text-[11px] text-muted">{g.hint}</p>
                </div>
                {shown.map((t) => row(t, g.action))}
                {g.items.length > 5 && (
                  <button className="text-xs text-brand px-3 py-1.5 flex items-center gap-1" onClick={() => setMore((s) => ({ ...s, [g.k]: !s[g.k] }))}>
                    <ChevronDown size={14} className={cn("transition", more[g.k] && "rotate-180")} /> {more[g.k] ? "أقل" : `عرض الكل (${g.items.length})`}
                  </button>
                )}
              </div>
            );
          })}
        </section>

        <div className="space-y-6">
          {/* التوظيف */}
          {hire && (() => {
            const late = hire.filter((c) => nextAction(c)?.late);
            const day = new Date().toDateString();
            const todayI = hire.filter((c) => (c.stage === "interview" && c.interview_at && new Date(c.interview_at).toDateString() === day)
              || (c.stage === "onsite" && c.onsite_at && new Date(c.onsite_at).toDateString() === day)
              || (c.stage === "partner" && c.partner_at && new Date(c.partner_at).toDateString() === day));
            return (
              <Link href="/hiring" className="card p-4 block hover:border-brand/40">
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold">👔 التوظيف</h2>
                  <span className="text-xs text-brand">فتح ←</span>
                </div>
                <div className="flex flex-wrap gap-1.5 mt-2.5 text-[11px] font-medium">
                  <span className="chip bg-ink/5 text-muted">{hire.length} متقدم في الدورة</span>
                  {late.length > 0 && <span className="chip bg-red-500/10 text-red-600">⏰ {late.length} يحتاج إجراء</span>}
                  {todayI.length > 0 && <span className="chip bg-violet-500/10 text-violet-700">🎥 {todayI.length} مقابلة اليوم</span>}
                  {hire.some((c) => c.stage === "offer") && <span className="chip bg-amber-500/10 text-amber-700">📨 {hire.filter((c) => c.stage === "offer").length} عرض ينتظر رد</span>}
                </div>
                {todayI.slice(0, 3).map((c) => (
                  <p key={c.id} className="text-xs text-muted mt-2 truncate">🎥 {c.name} · {fmtWhen((c.stage === "onsite" ? c.onsite_at : c.stage === "partner" ? c.partner_at : c.interview_at)!)}</p>
                ))}
              </Link>
            );
          })()}

          {/* العملاء — للمدير */}
          {boss && clients.length > 0 && (() => {
            const tops = clients.filter((c) => !c.parent_id || !clients.some((x) => x.id === c.parent_id));
            const of = (cid: string) => openAll.filter((t) => t.client_id === cid || clients.find((x) => x.id === t.client_id)?.parent_id === cid);
            const rows = tops.map((c) => {
              const l = of(c.id);
              return { c, open: l.filter((t) => t.status !== "review").length, late: l.filter((t) => late(t) > 0 && t.status !== "review").length, review: l.filter((t) => t.status === "review").length, list: l };
            }).sort((a, b) => b.late - a.late || b.open - a.open);
            const max = Math.max(1, ...rows.map((r) => r.open));
            return (
              <section className="card p-4">
                <div className="flex items-center justify-between mb-3">
                  <h2 className="font-semibold">🏢 العملاء</h2>
                  <Link href="/tasks" className="text-xs text-brand">كل المهام</Link>
                </div>
                <div className="space-y-1.5">
                  {rows.map((r) => (
                    <div key={r.c.id}>
                      <button onClick={() => setCSel(cSel === r.c.id ? null : r.c.id)}
                        className={cn("w-full text-right rounded-xl border px-3 py-2 transition", cSel === r.c.id ? "border-brand bg-brand/5" : "border-line hover:bg-ink/[.02]")}>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-[3px] shrink-0" style={{ background: r.c.color }} />
                          <span className="text-sm font-medium flex-1 truncate">{r.c.name}</span>
                          {r.late > 0 && <span className="chip bg-red-500/10 text-red-600 text-[10.5px]">⏰ {r.late}</span>}
                          {r.review > 0 && <span className="chip bg-amber-500/10 text-amber-700 text-[10.5px]">⏳ {r.review}</span>}
                          <span className="text-xs text-muted w-6 text-left">{r.open}</span>
                        </div>
                        <Progress value={(r.open / max) * 100} className="h-1 mt-1.5" color={r.c.color} />
                      </button>
                      {cSel === r.c.id && (
                        <div className="mt-1 mb-2 rounded-2xl border border-line p-1 anim-rise">
                          {r.list.length ? [...r.list].sort((a, b) => late(b) - late(a) || b.priority - a.priority).slice(0, 15).map((t) => row(t, t.status === "review" && (isFol(t) || canCloseAll) ? "approve" : undefined))
                            : <p className="text-sm text-muted p-3">ما فيه مهام مفتوحة لهالعميل</p>}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })()}

          {/* الفريق — للمدير */}
          {boss && members.length > 0 && (
            <section className="card p-4">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-semibold flex items-center gap-2"><Users size={17} /> الفريق</h2>
                <Link href="/team" className="text-xs text-brand">إدارة الفريق</Link>
              </div>
              {members.length === 1 && (
                <Link href="/team" className="block rounded-xl border border-dashed border-brand/40 bg-brand/5 p-3 text-sm text-brand mb-3">
                  ➕ ادعُ موظفينك من صفحة الفريق عشان تسند لهم وتتابعهم من هنا
                </Link>
              )}
              <div className="space-y-2">
                {team.map((x) => {
                  const name = memberName(members, x.m.user_id);
                  const idle = !x.last || Date.now() - new Date(x.last).getTime() > 2 * DAY;
                  const loaded = x.open >= 5 && x.open > avgOpen * 1.5;
                  const color = x.score === null ? "#94a3b8" : x.score >= 85 ? "#16a34a" : x.score >= 65 ? "#f59e0b" : "#ef4444";
                  return (
                    <div key={x.m.user_id}>
                      <button onClick={() => setWho(who === x.m.user_id ? null : x.m.user_id)}
                        className={cn("w-full text-right rounded-2xl border p-3 transition", who === x.m.user_id ? "border-brand bg-brand/5" : "border-line hover:bg-ink/[.02]")}>
                        <div className="flex items-center gap-3">
                          <Avatar name={name} size={34} />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold truncate">{name}{x.m.user_id === userId ? " (أنت)" : ""}
                              {loaded && <span className="text-[10px] font-medium text-orange-600 mr-1.5">🔥 ضغط</span>}
                              {idle && x.m.user_id !== userId && <span className="text-[10px] font-medium text-muted mr-1.5">💤 هادي</span>}
                            </p>
                            <p className="text-[11px] text-muted truncate">{x.m.title ? `${x.m.title} · ` : ""}{x.last ? `آخر نشاط ${ago(x.last)}` : "ما له نشاط مسجّل"}</p>
                          </div>
                          {x.score !== null && <span className="text-lg font-bold" style={{ color }}>{x.score}</span>}
                        </div>
                        <div className="flex items-center gap-2 mt-2.5">
                          <Progress value={(x.open / maxOpen) * 100} className="h-1.5 flex-1" color={x.late ? "#ef4444" : undefined} />
                          <span className="text-[11px] text-muted shrink-0">{x.open} مفتوحة</span>
                        </div>
                        {(x.late || x.urgent || x.review || x.silent) ? (
                          <div className="flex flex-wrap gap-1.5 mt-2 text-[10.5px] font-medium">
                            {x.exceeded > 0 && <span className="chip bg-red-600 text-white">⛔ {x.exceeded} متجاوزة</span>}
                            {x.late - x.exceeded > 0 && <span className="chip bg-red-500/10 text-red-600">⏰ {x.late - x.exceeded} متأخرة</span>}
                            {x.urgent > 0 && <span className="chip bg-red-500/10 text-red-500">🔴 {x.urgent} عاجلة</span>}
                            {x.review > 0 && <span className="chip bg-amber-500/10 text-amber-700">⏳ {x.review} سلّمها</span>}
                            {x.silent > 0 && <span className="chip bg-orange-500/10 text-orange-600">🤐 {x.silent} ما ردّ</span>}
                          </div>
                        ) : null}
                      </button>
                      {who === x.m.user_id && (
                        <div className="mt-1 mb-2 rounded-2xl border border-line p-1 anim-rise">
                          {whoTasks.length ? whoTasks.slice(0, 15).map((t) => row(t, t.status === "review" && (isFol(t) || canCloseAll) ? "approve" : undefined))
                            : <p className="text-sm text-muted p-3">ما عليه مهام مفتوحة</p>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* الأسبوع */}
          <section className="card p-4">
            <h2 className="font-semibold mb-3">🗓️ مهل الأسبوع</h2>
            {!week.some((d) => dayTasks(d).length) && <p className="text-sm text-muted">ما فيه مهل خلال الأسبوع الجاي</p>}
            <div className="space-y-2.5">
              {week.map((d, i) => {
                const list = dayTasks(d);
                if (!list.length) return null;
                const label = i === 0 ? "اليوم" : i === 1 ? "بكرة" : new Intl.DateTimeFormat("ar-SA-u-nu-latn", { weekday: "long" }).format(parseYmd(d));
                return (
                  <div key={d} className="flex gap-3">
                    <div className={cn("w-14 shrink-0 text-xs pt-0.5", i === 0 ? "text-brand font-semibold" : "text-muted")}>{label}<br /><span className="text-[10px]">{d.slice(8)}/{d.slice(5, 7)}</span></div>
                    <div className="flex-1 min-w-0 border-r border-line pr-3 pb-1">
                      {!list.length ? <p className="text-xs text-muted/60">—</p> : list.slice(0, 4).map((t) => (
                        <button key={t.id} onClick={() => openTask(t)} className="block w-full text-right text-xs truncate py-0.5 hover:text-brand">
                          {t.kind === "meeting" ? "📅 " : t.priority >= 3 ? "🔴 " : t.priority === 2 ? "🟠 " : "• "}
                          {t.due_time ? <span className="text-muted tabular-nums">{t.due_time.slice(0, 5)} </span> : null}{t.title}
                          {boss && assigneesOf(t).length > 0 && <span className="text-muted"> — {assigneesOf(t).map((u) => memberName(members, u).split(" ")[0]).join("، ")}</span>}
                        </button>
                      ))}
                      {list.length > 4 && <p className="text-[11px] text-muted">+{list.length - 4} ثانية</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* آخر الحركة — للمدير */}
          {boss && <section className="card p-4">
            <h2 className="font-semibold mb-3">⚡ آخر الحركة</h2>
            {!feed.length ? <p className="text-sm text-muted">ما فيه حركة للحين</p> : (
              <div className="space-y-3">
                {feed.slice(0, 15).map((f) => {
                  const t = byId.get(f.task_id);
                  return (
                    <button key={f.id} onClick={() => t && openTask(t)} className="flex gap-2.5 w-full text-right group">
                      <Avatar name={f.uid ? memberName(members, f.uid) : "?"} size={26} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs leading-5"><b>{f.uid === userId ? "أنت" : memberName(members, f.uid)}</b> {f.icon} <span className="group-hover:text-brand">{f.text}</span></p>
                        {f.extra && <p className="text-[11px] text-muted truncate">{f.extra}</p>}
                        <p className="text-[10px] text-muted/80">{ago(f.at)}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>}
        </div>
      </div>

      <TaskDetail task={open ? tasks.find((t) => t.id === open.id) ?? null : null} onClose={() => setOpen(null)}
        onChange={update} onDelete={remove} lists={lists} members={members} canEdit={canEdit} allTasks={tasks} onAdd={add} kind={ws?.kind}
        people={people} setTaskPeople={setTaskPeople} onOpenTask={setOpen} markRead={markRead}
        unread={open ? unread(tasks.find((t) => t.id === open.id) ?? open) : false} />
    </div>
  );
}
