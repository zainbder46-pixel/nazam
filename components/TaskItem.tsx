"use client";

import { useState } from "react";
import { Check, Repeat, CalendarDays, MessageCircle, Paperclip, Clock } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { AREAS, PRIORITY, cn, friendlyDate, lateDays, nextOccurrence, today } from "@/lib/utils";
import { notify, pushUndo } from "@/lib/undo";
import { permError } from "@/lib/perms";
import type { Member, Task, TaskPerson } from "@/lib/types";
import { useApp } from "./AppProvider";

/** إكمال مهمة — المتكررة تنتقل لموعدها القادم، وكل إنجاز ينسجل ويقبل التراجع.
 *  في مساحات الفريق: المسؤول اللي ما عنده صلاحية الإقفال تتحول مهمته لـ«ينتظر إقفال» */
export async function completeTask(t: Task, origin?: { x: number; y: number }): Promise<Partial<Task>> {
  const sb = supabase();
  const prev = { status: t.status, due_date: t.due_date, completed_at: t.completed_at };

  // مهمة بانتظار الإقفال: المتابع/المدير يقفلها، والمسؤول نفسه يرجعها (يسحب التسليم)
  if (t.status === "review") {
    const now = new Date().toISOString();
    const { data: row, error } = await sb.from("tasks").update({ status: "done", completed_at: now }).eq("id", t.id).select("status,completed_at,due_date").maybeSingle();
    if (!error && row?.status === "done") {
      const ins = await sb.from("task_completions").insert({ task_id: t.id, workspace_id: t.workspace_id, title: t.title }).select("id").single();
      const compId = ins.data?.id as string | undefined;
      pushUndo(`اعتمدت وأقفلت «${t.title}»`, async () => {
        await sb.from("tasks").update(prev).eq("id", t.id);
        if (compId) await sb.from("task_completions").delete().eq("id", compId);
      }, { title: t.title, recurring: false, next: null, x: origin?.x, y: origin?.y });
      return row as Partial<Task>;
    }
  }

  // شيل التشييك عن مهمة منجزة أو سحب التسليم
  if (t.status === "done" || t.status === "review") {
    const patch = { status: "todo" as const, completed_at: null };
    const { error } = await sb.from("tasks").update(patch).eq("id", t.id);
    if (error) { notify(permError(error.message)); return {}; }
    pushUndo(`رجّعت «${t.title}» غير منجزة`, async () => { await sb.from("tasks").update(prev).eq("id", t.id); });
    return patch;
  }

  const recurring = t.recurrence !== "none";
  const patch: Partial<Task> = recurring
    ? { due_date: nextOccurrence(t.due_date, t.recurrence), status: "todo", completed_at: null }
    : { status: "done", completed_at: new Date().toISOString() };
  const { data: row, error } = await sb.from("tasks").update(patch).eq("id", t.id).select("status,completed_at,due_date").maybeSingle();
  if (error) { notify(permError(error.message)); return {}; }
  const actual: Partial<Task> = row ? { ...patch, ...row } : patch;
  if (actual.status === "review") {
    pushUndo(`سلّمت «${t.title}» — بانتظار إقفال المتابع`, async () => { await sb.from("tasks").update(prev).eq("id", t.id); },
      { title: t.title, recurring: false, next: null, x: origin?.x, y: origin?.y });
    return actual;
  }
  const ins = await sb.from("task_completions").insert({ task_id: t.id, workspace_id: t.workspace_id, title: t.title }).select("id").single();
  const compId = ins.data?.id as string | undefined;
  pushUndo(`أنجزت «${t.title}»`, async () => {
    await sb.from("tasks").update(prev).eq("id", t.id);
    if (compId) await sb.from("task_completions").delete().eq("id", compId);
  }, { title: t.title, recurring, next: recurring ? actual.due_date ?? null : null, x: origin?.x, y: origin?.y });
  return actual;
}

export function Checkbox({ checked, color, onClick, disabled, half }: { checked: boolean; color?: string; onClick: (origin: { x: number; y: number }) => void; disabled?: boolean; half?: boolean }) {
  return (
    <button disabled={disabled} title={half ? "بانتظار الإقفال" : undefined}
      onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onClick({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}
      className={cn("shrink-0 h-5 w-5 rounded-full border-2 flex items-center justify-center transition", checked && "anim-check")}
      style={{ borderColor: half ? "#f59e0b" : color ?? "rgb(var(--muted))", background: checked ? color ?? "rgb(var(--brand))" : half ? "#f59e0b22" : "transparent" }}>
      {checked && <Check size={12} strokeWidth={3} className="text-white" />}
      {half && !checked && <Clock size={11} strokeWidth={3} className="text-amber-600" />}
    </button>
  );
}

export const memberName = (members: Member[] | undefined, uid: string | null | undefined) => {
  const m = members?.find((x) => x.user_id === uid);
  return m?.profile?.full_name || m?.profile?.email?.split("@")[0] || "عضو";
};

export function Avatar({ name, size = 24, ring, title }: { name: string; size?: number; ring?: string; title?: string }) {
  const hue = [...name].reduce((h, c) => h + c.charCodeAt(0), 0) % 360;
  return (
    <span title={title ?? name} className="shrink-0 rounded-full font-bold flex items-center justify-center border-2 border-surface"
      style={{ width: size, height: size, fontSize: size * 0.45, background: `hsl(${hue} 60% 88%)`, color: `hsl(${hue} 55% 30%)`, boxShadow: ring ? `0 0 0 1.5px ${ring}` : undefined }}>
      {name.trim()[0] ?? "?"}
    </span>
  );
}

export function TaskItem({ task, members, onChange, onOpen, canEdit, showArea = true, subCount, people, unread, showParent }: {
  task: Task; members?: Member[]; onChange: (id: string, patch: Partial<Task>) => void;
  onOpen?: (t: Task) => void; canEdit: boolean; showArea?: boolean; subCount?: { done: number; total: number };
  people?: TaskPerson[]; unread?: boolean; showParent?: boolean;
}) {
  const { clients } = useApp();
  const client = task.client_id ? clients.find((c) => c.id === task.client_id) : null;
  const [busy, setBusy] = useState(false);
  const [celebrating, setCelebrating] = useState(false);
  const done = task.status === "done" || celebrating;
  const review = task.status === "review" && !celebrating;
  const pr = PRIORITY[task.priority] ?? PRIORITY[0];
  const late = lateDays(task.due_date, task.status);
  const assignees = (people ?? []).filter((p) => p.task_id === task.id && p.kind === "assignee");
  const followers = (people ?? []).filter((p) => p.task_id === task.id && p.kind === "follower");
  const legacy = !assignees.length && task.assignee_id ? [{ user_id: task.assignee_id }] : [];
  const shown = assignees.length ? assignees : legacy;

  return (
    <div onClick={() => onOpen?.(task)}
      className={cn("group flex items-start gap-3 px-3 py-2.5 rounded-xl cursor-pointer transition-all duration-500", celebrating ? "bg-brand/10 scale-[.99]" : "hover:bg-ink/[.03]")}>
      <div className="pt-0.5">
        <Checkbox checked={done} half={review} color={task.priority >= 2 ? pr.color : undefined} disabled={!canEdit || busy}
          onClick={async (origin) => {
            setBusy(true);
            if (task.status !== "done" && task.status !== "review") {
              // نخلي المهمة تتلوّن وتنشطب لحظة قبل ما تختفي أو تنتقل لموعدها الجاي
              setCelebrating(true);
              await new Promise((r) => setTimeout(r, 750));
              const p = await completeTask(task, origin);
              setCelebrating(false);
              onChange(task.id, p);
            } else {
              onChange(task.id, await completeTask(task, origin));
            }
            setBusy(false);
          }} />
      </div>
      <div className="flex-1 min-w-0">
        {showParent && task.parent_title && <p className="text-[11px] text-muted truncate">↳ جزء من: {task.parent_title}</p>}
        <p className={cn("text-sm leading-6 transition-colors", done && "line-through text-muted", celebrating && "text-brand", unread && "font-semibold")}>{task.title}</p>
        <div className="flex flex-wrap items-center gap-1.5 mt-0.5 empty:hidden">
          {client && <span className="chip font-medium" style={{ background: client.color + "1a", color: client.color }}>🏢 {client.name}</span>}
          {task.priority >= 2 && <span className="chip text-white font-semibold" style={{ background: pr.color }}>{pr.label}</span>}
          {task.due_date && (
            <span className={cn("chip", late > 10 ? "bg-red-600 text-white font-semibold" : late > 0 ? "bg-red-500/10 text-red-600" : task.due_date === today() ? "bg-brand/10 text-brand" : "bg-ink/5 text-muted")}>
              <CalendarDays size={11} /> {friendlyDate(task.due_date)}{task.due_time ? ` ${task.due_time.slice(0, 5)}` : ""}
              {late > 10 ? ` · متجاوزة ${late} يوم` : late > 0 ? ` · متأخرة ${late} يوم` : ""}
            </span>
          )}
          {review && <span className="chip bg-amber-500/15 text-amber-700">⏳ ينتظر إقفال</span>}
          {task.status === "doing" && <span className="chip bg-sky-500/10 text-sky-700">🔧 قيد العمل</span>}
          {task.needs_follower && task.status !== "done" && <span className="chip bg-violet-500/10 text-violet-700">🙋 يحتاج رد</span>}
          {task.kind === "meeting" && <span className="chip bg-violet-500/10 text-violet-600">📅 اجتماع{task.location ? ` · ${task.location.startsWith("http") ? "أونلاين" : task.location}` : ""}</span>}
          {task.recurrence !== "none" && <span className="chip bg-ink/5 text-muted"><Repeat size={11} /></span>}
          {showArea && <span className="chip" style={{ background: AREAS[task.area].color + "18", color: AREAS[task.area].color }}>{AREAS[task.area].icon} {AREAS[task.area].label}</span>}
          {subCount && subCount.total > 0 && <span className="chip bg-ink/5 text-muted">{subCount.done}/{subCount.total}</span>}
          {!!task.comment_count && (
            <span className={cn("chip", unread ? "bg-brand text-white" : "bg-ink/5 text-muted")}><MessageCircle size={11} /> {task.comment_count}</span>
          )}
          {!!task.file_count && <span className="chip bg-ink/5 text-muted"><Paperclip size={11} /> {task.file_count}</span>}
        </div>
      </div>
      {(shown.length > 0 || followers.length > 0) && (
        <div className="flex items-center gap-1.5 mt-0.5 shrink-0">
          <div className="flex -space-x-2 space-x-reverse">
            {shown.slice(0, 3).map((p) => <Avatar key={p.user_id} name={memberName(members, p.user_id)} title={`المسؤول: ${memberName(members, p.user_id)}`} />)}
            {shown.length > 3 && <span className="h-6 w-6 rounded-full bg-ink/10 text-[10px] flex items-center justify-center">+{shown.length - 3}</span>}
          </div>
          {followers.length > 0 && <Avatar size={20} ring="#f59e0b" name={memberName(members, followers[0].user_id)} title={`المتابع: ${followers.map((f) => memberName(members, f.user_id)).join("، ")}`} />}
        </div>
      )}
    </div>
  );
}
