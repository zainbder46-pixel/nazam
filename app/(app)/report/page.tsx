"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useTasks } from "@/lib/useTasks";
import { Avatar, TaskItem, memberName } from "@/components/TaskItem";
import { TaskDetail } from "@/components/TaskDetail";
import { Empty, PageHeader, Progress, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { addDays, cn, lateDays, today, ymd } from "@/lib/utils";
import type { Task } from "@/lib/types";

type Score = { user_id: string; open_count: number; done_count: number; on_time: number; late: number; overdue: number; exceeded: number; score: number; notes: string };
const SECTIONS = [
  { k: 0, l: "⛔ متجاوزة — تعدّت المهلة بأكثر من 10 أيام", c: "text-red-700" },
  { k: 1, l: "⏰ متأخرة", c: "text-red-600" },
  { k: 2, l: "🔴 عاجلة", c: "text-red-500" },
  { k: 3, l: "📅 مهلتها خلال يومين", c: "text-amber-600" },
  { k: 5, l: "⏳ تنتظر إقفال", c: "text-amber-700" },
  { k: 4, l: "باقي المفتوحة", c: "text-muted" },
];

export default function ReportPage() {
  const { ws, members, lists, canEdit, tasksVersion, userId, can } = useApp();
  const { tasks, loading, update, remove, add, people, reads, markRead, setTaskPeople } = useTasks(ws?.id, tasksVersion);
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [scores, setScores] = useState<Score[]>([]);
  const [open, setOpen] = useState<Task | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const t0 = today();
  const from = ymd(month), to = ymd(new Date(month.getFullYear(), month.getMonth() + 1, 0));

  useEffect(() => {
    if (!ws || ws.is_personal) return;
    supabase().rpc("employee_scores", { p_ws: ws.id, p_from: from, p_to: to }).then(({ data }) => setScores((data as Score[]) ?? []));
  }, [ws?.id, from, tasksVersion, tasks.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const isA = (t: Task, u: string) => people.some((p) => p.task_id === t.id && p.user_id === u && p.kind === "assignee");
  const rank = (t: Task) => {
    if (t.status === "review") return 5;
    const l = lateDays(t.due_date, t.status);
    return l > 10 ? 0 : l > 0 ? 1 : t.priority >= 3 ? 2 : t.due_date && t.due_date <= addDays(t0, 2) ? 3 : 4;
  };
  const openTasks = useMemo(() => tasks.filter((t) => t.status !== "done" && (!who || isA(t, who))), [tasks, people, who]); // eslint-disable-line react-hooks/exhaustive-deps
  const closedThisMonth = tasks.filter((t) => t.status === "done" && t.completed_at && t.completed_at.slice(0, 10) >= from && t.completed_at.slice(0, 10) <= to && (!who || isA(t, who))).length;
  const stats = [
    { l: "مفتوحة", v: openTasks.filter((t) => t.status !== "review").length, c: "text-ink" },
    { l: "متأخرة", v: openTasks.filter((t) => rank(t) === 1).length, c: "text-red-600" },
    { l: "متجاوزة", v: openTasks.filter((t) => rank(t) === 0).length, c: "text-red-700" },
    { l: "عاجلة مفتوحة", v: openTasks.filter((t) => t.priority >= 3 && t.status !== "review").length, c: "text-red-500" },
    { l: "تنتظر إقفال", v: openTasks.filter((t) => t.status === "review").length, c: "text-amber-600" },
    { l: "أُقفلت هالشهر", v: closedThisMonth, c: "text-green-600" },
  ];
  const unread = (t: Task) => !!t.last_comment_at && t.last_comment_at > (reads[t.id] ?? "");
  const monthLabel = new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { month: "long", year: "numeric" }).format(month);
  const byRank = (a: Task, b: Task) => (a.due_date ?? "9").localeCompare(b.due_date ?? "9") || b.priority - a.priority;

  if (ws?.is_personal) return <Empty icon="📊" title="التقرير لمساحات الفريق" hint="بدّل لمساحة مشتركة عشان تشوف تقرير الفريق" />;

  return (
    <div>
      <PageHeader title="التقرير" subtitle={ws ? `${ws.icon} ${ws.name} — ${can("reports.view") ? "كل الفريق" : "المهام اللي تشوفها وتقييمك"}` : ""} />

      <div className="grid grid-cols-3 lg:grid-cols-6 gap-2 sm:gap-3 mb-6">
        {stats.map((s) => (
          <div key={s.l} className="card p-3 sm:p-4">
            <p className="text-[11px] sm:text-xs text-muted">{s.l}</p>
            <p className={cn("text-xl sm:text-2xl font-bold", s.c)}>{s.v}</p>
          </div>
        ))}
      </div>

      <section className="card p-4 sm:p-5 mb-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <h2 className="font-semibold">⭐ تقييم الموظفين</h2>
          <div className="flex items-center gap-1">
            <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))}><ChevronRight size={16} /></button>
            <span className="text-sm font-medium min-w-[110px] text-center">{monthLabel}</span>
            <button className="icon-btn" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))}><ChevronLeft size={16} /></button>
          </div>
        </div>
        <p className="text-xs text-muted mb-4 leading-5">يبدأ كل موظف من 100. يرتفع (حتى +10) بس على مهمة اعتمدها المدير أو المتابع وكانت مسلّمة قبل مهلتها — والتأخير يحتسب بتاريخ التسليم مو الاعتماد. التأخير ينقص، والعاجل ينقص أكثر من الهام والعادي، والمتأخرة المفتوحة تنقص كل ما طالت.</p>
        {!scores.length && <p className="text-sm text-muted">ما فيه بيانات</p>}
        <div className="space-y-3">
          {[...scores].sort((a, b) => b.score - a.score).map((s) => {
            const m = members.find((x) => x.user_id === s.user_id);
            const color = s.score >= 85 ? "#16a34a" : s.score >= 65 ? "#f59e0b" : "#ef4444";
            const rate = s.done_count ? Math.round((s.on_time / s.done_count) * 100) : null;
            return (
              <button key={s.user_id} onClick={() => setWho(who === s.user_id ? null : s.user_id)}
                className={cn("w-full text-right rounded-2xl border p-3 transition", who === s.user_id ? "border-brand bg-brand/5" : "border-line hover:bg-ink/[.02]")}>
                <div className="flex items-center gap-3">
                  <Avatar name={memberName(members, s.user_id)} size={36} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold truncate">{memberName(members, s.user_id)}{s.user_id === userId ? " (أنت)" : ""}</p>
                    <p className="text-[11px] text-muted truncate">{m?.title || ""}{m?.title ? " · " : ""}مفتوحة {s.open_count} · أنجز {s.done_count}{rate !== null ? ` · ${rate}% في وقتها` : ""}{s.overdue ? ` · متأخرة ${s.overdue}` : ""}{s.exceeded ? ` · متجاوزة ${s.exceeded}` : ""}</p>
                  </div>
                  <span className="text-2xl font-bold" style={{ color }}>{s.score}</span>
                </div>
                <Progress value={s.score} color={color} className="mt-2.5 h-2" />
                {s.notes && <p className="text-[11px] text-muted mt-1.5">{s.notes}</p>}
              </button>
            );
          })}
        </div>
        {who && <p className="text-xs text-brand mt-3">القائمة تحت مفلترة على {memberName(members, who)} — اضغط عليه مرة ثانية للكل</p>}
      </section>

      {loading ? <Spinner /> : !openTasks.length ? <Empty icon="🎉" title="ما فيه مهام مفتوحة" /> : (
        <div className="space-y-5">
          {SECTIONS.map((sec) => {
            const items = openTasks.filter((t) => rank(t) === sec.k).sort(byRank);
            if (!items.length) return null;
            return (
              <section key={sec.k} className="card p-2">
                <h3 className={cn("px-3 pt-2 pb-1 text-sm font-semibold", sec.c)}>{sec.l} · {items.length}</h3>
                {items.map((t) => (
                  <TaskItem key={t.id} task={t} members={members} canEdit={canEdit} onChange={update} onOpen={setOpen} showArea={false}
                    people={people} unread={unread(t)} showParent />
                ))}
              </section>
            );
          })}
        </div>
      )}

      <TaskDetail task={open ? tasks.find((t) => t.id === open.id) ?? null : null} onClose={() => setOpen(null)}
        onChange={update} onDelete={remove} lists={lists} members={members} canEdit={canEdit} allTasks={tasks} onAdd={add} kind={ws?.kind}
        people={people} setTaskPeople={setTaskPeople} onOpenTask={setOpen} markRead={markRead}
        unread={open ? unread(tasks.find((t) => t.id === open.id) ?? open) : false} />
    </div>
  );
}
