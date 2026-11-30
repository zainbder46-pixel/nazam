"use client";

import { useEffect, useState } from "react";
import { Trash2, X, Plus, MapPin, Bell, Users, ChevronRight, Eye, UserCheck } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { AREAS, PRIORITY_OPTIONS, RECURRENCE, areasFor, cn, lateDays } from "@/lib/utils";
import { notify, pushUndo } from "@/lib/undo";
import { permError } from "@/lib/perms";
import type { Attendee, Member, Recurrence, Task, TaskList, TaskPerson } from "@/lib/types";
import { Drawer, AutoTextarea, Modal } from "./ui";
import { Avatar, Checkbox, completeTask, memberName } from "./TaskItem";
import { TaskChat, TaskFiles, TaskLog } from "./TaskThreads";
import { useApp } from "./AppProvider";
import { ClientSelect } from "./Clients";

export const REMIND = [
  { v: null, l: "بوقتها" }, { v: 5, l: "قبل 5 دقائق" }, { v: 10, l: "قبل 10 دقائق" }, { v: 15, l: "قبل ربع ساعة" },
  { v: 30, l: "قبل نص ساعة" }, { v: 60, l: "قبل ساعة" }, { v: 120, l: "قبل ساعتين" }, { v: 1440, l: "قبل يوم" },
] as const;
const RESP = { invited: "⏳", yes: "✅", no: "❌", maybe: "🤔" } as const;
type Tab = "details" | "chat" | "files" | "log";

export function TaskDetail({ task, onClose, onChange, onDelete, lists, members, canEdit, allTasks, onAdd, kind, people = [], setTaskPeople, onOpenTask, unread, markRead }: {
  task: Task | null; onClose: () => void; onChange: (id: string, p: Partial<Task>) => void;
  onDelete: (id: string) => void; lists: TaskList[]; members: Member[]; canEdit: boolean;
  allTasks: Task[]; onAdd: (t: Task) => void; kind?: "life" | "work";
  people?: TaskPerson[]; setTaskPeople?: (id: string, list: TaskPerson[]) => void;
  onOpenTask?: (t: Task) => void; unread?: boolean; markRead?: (id: string) => void;
}) {
  const allowedAreas = areasFor(kind);
  const { userId, ws, can, clients } = useApp();
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [sub, setSub] = useState("");
  const [loc, setLoc] = useState("");
  const [att, setAtt] = useState<Attendee[]>([]);
  const [tab, setTab] = useState<Tab>("details");
  const [backOpen, setBackOpen] = useState(false);
  const [backNote, setBackNote] = useState("");
  const [reasonFor, setReasonFor] = useState<{ label: string; run: (r: string) => Promise<boolean>; cancel: () => void } | null>(null);
  const [reason, setReason] = useState("");
  useEffect(() => { setTitle(task?.title ?? ""); setNotes(task?.notes ?? ""); setLoc(task?.location ?? ""); }, [task?.id]); // eslint-disable-line
  useEffect(() => { setTab("details"); }, [task?.id]);
  useEffect(() => {
    if (!task?.id) return;
    supabase().from("task_attendees").select("*").eq("task_id", task.id).then(({ data }) => setAtt(data ?? []));
  }, [task?.id]);

  if (!task) return <Drawer open={false} onClose={onClose}>{null}</Drawer>;
  const subs = allTasks.filter((t) => t.parent_id === task.id);
  const parent = task.parent_id ? allTasks.find((t) => t.id === task.parent_id) : null;
  const mine = (people ?? []).filter((p) => p.task_id === task.id);
  const assignees = mine.filter((p) => p.kind === "assignee").map((p) => p.user_id);
  const followers = mine.filter((p) => p.kind === "follower").map((p) => p.user_id);
  const shared = !!ws && !ws.is_personal;

  // صلاحيات العرض (القاعدة نفسها تتحقق من كل شي)
  const isFol = task.created_by === userId || followers.includes(userId);
  const isInv = isFol || assignees.includes(userId);
  const allow = (k: string) => !shared || isFol || (can(k) && (isInv || can("tasks.edit_any")));
  const ed = {
    title: canEdit && allow("tasks.edit_title"), deadline: canEdit && allow("tasks.edit_deadline"), priority: canEdit && allow("tasks.edit_priority"),
    people: canEdit && allow("tasks.edit_people"), status: allow("tasks.edit_status") || allow("tasks.close"),
    del: !shared || task.created_by === userId || can("tasks.delete"),
  };
  const needsReason = shared && assignees.some((u) => u !== userId);
  const canClose = shared && (isFol || (can("tasks.close") && (isInv || can("tasks.view_all") || can("tasks.edit_any"))));
  const sendBack = async () => {
    const note = backNote.trim();
    if (!note) return;
    const sb = supabase();
    const c = await sb.from("task_comments").insert({ task_id: task.id, workspace_id: task.workspace_id, body: `↩️ رجّعتها لك: ${note}` });
    if (c.error) return notify(permError(c.error.message));
    const { error } = await sb.from("tasks").update({ status: "doing", completed_at: null }).eq("id", task.id);
    if (error) return notify(permError(error.message));
    onChange(task.id, { status: "doing", completed_at: null });
    setBackOpen(false);
    notify("رجّعناها للمسؤول مع ملاحظتك");
  };

  const askReason = (label: string, run: (r: string) => Promise<boolean>, cancel: () => void) => { setReason(""); setReasonFor({ label, run, cancel }); };

  const patch = async (p: Partial<Task>, label = "التغيير") => {
    const before = Object.fromEntries(Object.keys(p).map((k) => [k, (task as Record<string, unknown>)[k]])) as Partial<Task>;
    onChange(task.id, p);
    const run = async (r?: string) => {
      const { error } = await supabase().from("tasks").update(r ? { ...p, change_reason: r } : p).eq("id", task.id);
      if (!error) return true;
      if (error.message.includes("reason_required") && !r) { askReason(label, async (x) => run(x), () => onChange(task.id, before)); return false; }
      onChange(task.id, before); notify(permError(error.message)); return true;
    };
    await run();
  };

  const savePeople = async (a: string[], f: string[]) => {
    const prev = mine;
    const next: TaskPerson[] = [
      ...a.map((u) => ({ task_id: task.id, user_id: u, kind: "assignee" as const, workspace_id: task.workspace_id, added_at: new Date().toISOString() })),
      ...f.map((u) => ({ task_id: task.id, user_id: u, kind: "follower" as const, workspace_id: task.workspace_id, added_at: new Date().toISOString() })),
    ];
    setTaskPeople?.(task.id, next);
    const run = async (r?: string): Promise<boolean> => {
      const { error } = await supabase().rpc("set_task_people", { p_task: task.id, p_assignees: a, p_followers: f, p_reason: r ?? null });
      if (!error) { onChange(task.id, { assignee_id: a[0] ?? null }); return true; }
      if (error.message.includes("reason_required") && !r) { askReason("تغيير المسؤول", async (x) => run(x), () => setTaskPeople?.(task.id, prev)); return false; }
      setTaskPeople?.(task.id, prev); notify(permError(error.message)); return true;
    };
    await run();
  };
  const toggle = (kindKey: "a" | "f", uid: string) => {
    const a = new Set(assignees), f = new Set(followers);
    const s = kindKey === "a" ? a : f;
    s.has(uid) ? s.delete(uid) : s.add(uid);
    if (kindKey === "a" && !shared) { a.clear(); if (!assignees.includes(uid)) a.add(uid); } // المساحة الشخصية: مسؤول واحد
    savePeople([...a], [...f]);
  };

  // حذف مع إمكانية التراجع: نحتفظ بنسخة من المهمة ومهامها الفرعية ونرجعها لو طلب
  const removeWithUndo = async (t: Task) => {
    const kids = allTasks.filter((x) => x.parent_id === t.id);
    const { error } = await supabase().from("tasks").delete().eq("id", t.id);
    if (error) { notify(permError(error.message)); return false; }
    onDelete(t.id);
    const strip = ({ change_reason: _c, parent_title: _p, comment_count: _cc, file_count: _fc, ...rest }: Task) => rest; // eslint-disable-line @typescript-eslint/no-unused-vars
    pushUndo(`حذفت «${t.title}»`, async () => { await supabase().from("tasks").insert([t, ...kids].map(strip)); });
    return true;
  };

  const meeting = task.kind === "meeting";
  const toggleAttendee = async (uid: string) => {
    const has = att.find((a) => a.user_id === uid);
    if (has) {
      setAtt((c) => c.filter((a) => a.user_id !== uid));
      await supabase().from("task_attendees").delete().eq("task_id", task.id).eq("user_id", uid);
    } else {
      const row: Attendee = { task_id: task.id, user_id: uid, workspace_id: task.workspace_id, response: uid === userId ? "yes" : "invited" };
      setAtt((c) => [...c, row]);
      await supabase().from("task_attendees").insert(row);
    }
  };
  const respond = async (r: Attendee["response"]) => {
    setAtt((c) => c.map((a) => (a.user_id === userId ? { ...a, response: r } : a)));
    await supabase().from("task_attendees").update({ response: r }).eq("task_id", task.id).eq("user_id", userId);
  };
  const myAtt = att.find((a) => a.user_id === userId);
  const name = (uid: string) => memberName(members, uid) + (uid === userId ? " (أنا)" : "");

  const addSub = async () => {
    if (!sub.trim()) return;
    const { data, error } = await supabase().from("tasks").insert({
      workspace_id: task.workspace_id, parent_id: task.id, list_id: task.list_id, title: sub.trim(), area: task.area, position: Date.now(),
      due_date: task.due_date, priority: task.priority,
    }).select().single();
    if (error) return notify(permError(error.message));
    if (data) onAdd(data);
    setSub("");
  };
  const askFollower = async () => {
    const on = !task.needs_follower;
    onChange(task.id, { needs_follower: on });
    const { error } = await supabase().rpc("set_needs_follower", { p_task: task.id, p_on: on });
    if (error) { onChange(task.id, { needs_follower: !on }); notify(permError(error.message)); }
    else if (on) { notify("وصّلنا للمتابع إنك تحتاج رده"); setTab("chat"); }
  };
  const late = lateDays(task.due_date, task.status);

  const PeoplePicker = ({ k, list, icon, label, hint }: { k: "a" | "f"; list: string[]; icon: React.ReactNode; label: string; hint: string }) => (
    <div>
      <label className="label flex items-center gap-1">{icon} {label} {list.length > 0 && `(${list.length})`}</label>
      <div className="flex flex-wrap gap-1.5">
        {members.map((m) => {
          const on = list.includes(m.user_id);
          return (
            <button key={m.user_id} disabled={!ed.people} onClick={() => toggle(k, m.user_id)}
              className={cn("chip h-8 pl-3 pr-1 text-xs border gap-1.5", on ? (k === "a" ? "bg-brand/10 border-brand/40 text-brand font-medium" : "bg-amber-500/10 border-amber-500/40 text-amber-700 font-medium") : "border-line text-muted")}>
              <Avatar name={memberName(members, m.user_id)} size={22} /> {name(m.user_id)}
            </button>
          );
        })}
      </div>
      <p className="text-[11px] text-muted mt-1">{hint}</p>
    </div>
  );

  return (
    <Drawer open onClose={onClose}>
      <div className="sticky top-0 z-10 bg-surface border-b border-line px-5 pt-4">
        <div className="flex items-center justify-between">
          {parent ? (
            <button onClick={() => onOpenTask?.(parent)} className="flex items-center gap-1 text-xs text-brand truncate max-w-[70%]"><ChevronRight size={14} /> جزء من: {parent.title}</button>
          ) : task.parent_title ? <span className="text-xs text-muted truncate">↳ جزء من: {task.parent_title}</span>
            : <span className="text-xs text-muted">{meeting ? "تفاصيل الاجتماع" : "تفاصيل المهمة"}{shared ? " · 🔒 تظهر للمعنيين فيها بس" : ""}</span>}
          <div className="flex gap-1">
            {canEdit && ed.del && (
              <button className="icon-btn hover:text-red-600" onClick={async () => { if (await removeWithUndo(task)) onClose(); }}><Trash2 size={16} /></button>
            )}
            <button className="icon-btn" onClick={onClose}><X size={16} /></button>
          </div>
        </div>
        <div className="flex gap-1 mt-3 -mb-px overflow-x-auto no-scrollbar">
          {([["details", "التفاصيل"], ["chat", `💬 المحادثة${task.comment_count ? ` (${task.comment_count})` : ""}`], ["files", `📎 المرفقات${task.file_count ? ` (${task.file_count})` : ""}`], ["log", "🕓 السجل"]] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setTab(k); if (k === "chat") markRead?.(task.id); }}
              className={cn("relative shrink-0 px-3 h-9 text-sm border-b-2 transition", tab === k ? "border-brand text-brand font-semibold" : "border-transparent text-muted")}>
              {l}{k === "chat" && unread && tab !== "chat" && <span className="absolute top-1.5 left-0.5 h-2 w-2 rounded-full bg-red-500" />}
            </button>
          ))}
        </div>
      </div>

      <div className="p-5">
        {tab === "chat" && <TaskChat task={task} subtasks={subs} members={members} me={userId} canComment={can("tasks.comment")} canAttach={can("tasks.attach")} onSeen={() => markRead?.(task.id)} />}
        {tab === "files" && <TaskFiles task={task} subtasks={subs} members={members} me={userId} canAttach={can("tasks.attach")} canDeleteAny={can("tasks.delete_files")} />}
        {tab === "log" && <TaskLog task={task} members={members} />}

        {tab === "details" && <div className="space-y-5">
          <div className="inline-flex p-1 rounded-xl bg-ink/5 gap-1">
            {(["task", "meeting"] as const).map((k) => (
              <button key={k} disabled={!ed.title} onClick={() => patch(k === "meeting" ? { kind: k, remind_before: task.remind_before ?? 15 } : { kind: k })}
                className={cn("px-3 h-8 rounded-lg text-sm", (task.kind ?? "task") === k ? "bg-surface shadow-soft font-medium" : "text-muted")}>
                {k === "task" ? "📌 مهمة" : "📅 اجتماع"}
              </button>
            ))}
          </div>

          <div className="flex items-start gap-3">
            <div className="pt-1.5">
              <Checkbox checked={task.status === "done"} half={task.status === "review"} disabled={!canEdit || !ed.status} onClick={async (o) => onChange(task.id, await completeTask(task, o))} />
            </div>
            <AutoTextarea value={title} disabled={!ed.title} onChange={(e) => setTitle(e.target.value)}
              onBlur={() => title.trim() && title !== task.title && patch({ title: title.trim() })}
              className="text-xl font-semibold leading-8" />
          </div>

          {late > 0 && (
            <div className={cn("rounded-xl px-3 py-2 text-sm font-medium", late > 10 ? "bg-red-600 text-white" : "bg-red-500/10 text-red-700")}>
              {late > 10 ? `⛔ متجاوزة: تعدّت آخر مهلة بـ ${late} يوم` : `⏰ متأخرة ${late} يوم عن آخر مهلة`}
            </div>
          )}
          {task.status === "review" && (
            <div className="rounded-xl bg-amber-500/10 text-amber-800 dark:text-amber-300 px-3 py-2.5 text-sm space-y-2">
              <p>⏳ المسؤول سلّمها وتنتظر {canClose ? "اعتمادك" : "إقفال المتابع"}</p>
              {canClose && (
                <div className="flex gap-2">
                  <button className="btn-primary h-9 flex-1 text-sm" onClick={async () => onChange(task.id, await completeTask(task))}>✅ اعتمد وأقفل</button>
                  <button className="btn-outline h-9 flex-1 text-sm" onClick={() => { setBackNote(""); setBackOpen(true); }}>↩️ رجّعها بملاحظة</button>
                </div>
              )}
            </div>
          )}

          {shared && (
            <div className="space-y-4 rounded-2xl border border-line p-3">
              <PeoplePicker k="a" list={assignees} icon={<UserCheck size={12} />} label="المسؤولين" hint="يقدر يكون أكثر من شخص، وكل واحد يوصله إشعار وإيميل بالمهمة" />
              <PeoplePicker k="f" list={followers} icon={<Eye size={12} />} label="المتابع" hint="يلاحق التنفيذ، ويقفل المهمة لما يخلّصها المسؤول" />
              {assignees.includes(userId) && task.status !== "done" && (
                <button onClick={askFollower} className={cn("btn-outline w-full h-9 text-sm", task.needs_follower && "border-violet-500/40 text-violet-700 bg-violet-500/10")}>
                  🙋 {task.needs_follower ? "طلبت رد المتابع — إلغاء الطلب" : "أحتاج رد أو شي من المتابع"}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {shared && clients.length > 0 && (
              <div>
                <label className="label">العميل</label>
                <ClientSelect clients={clients} value={task.client_id} disabled={!ed.title} onChange={(v) => patch({ client_id: v })} />
              </div>
            )}
            <div>
              <label className="label">الحالة</label>
              <select className="input" disabled={!canEdit || !ed.status} value={task.status}
                onChange={(e) => patch({ status: e.target.value as Task["status"], completed_at: e.target.value === "done" ? new Date().toISOString() : null }, "الحالة")}>
                <option value="todo">للتنفيذ</option><option value="doing">قيد العمل</option>
                {shared && <option value="review">خلّصت — ينتظر إقفال</option>}
                <option value="done">{shared ? "مقفلة" : "منجزة"}</option>
              </select>
            </div>
            <div>
              <label className="label">{shared ? "القسم" : "القائمة"}</label>
              <select className="input" disabled={!ed.title} value={task.list_id ?? ""} onChange={(e) => patch({ list_id: e.target.value || null })}>
                <option value="">{shared ? "بدون قسم" : "📥 صندوق الوارد"}</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
              </select>
            </div>
            <div>
              <label className="label">{shared ? "آخر مهلة للإقفال" : "التاريخ"}</label>
              <input type="date" className="input" disabled={!ed.deadline} value={task.due_date ?? ""} onChange={(e) => patch({ due_date: e.target.value || null }, "تغيير آخر مهلة")} />
            </div>
            <div>
              <label className="label">الوقت</label>
              <input type="time" className="input" disabled={!ed.deadline} value={task.due_time?.slice(0, 5) ?? ""} onChange={(e) => patch({ due_time: e.target.value || null }, "تغيير آخر مهلة")} />
            </div>
            {meeting && (
              <div>
                <label className="label">ينتهي</label>
                <input type="time" className="input" disabled={!ed.title} value={task.end_time?.slice(0, 5) ?? ""} onChange={(e) => patch({ end_time: e.target.value || null })} />
              </div>
            )}
            <div>
              <label className="label flex items-center gap-1"><Bell size={12} /> التذكير</label>
              <select className="input" disabled={!ed.title} value={task.remind_before ?? ""} onChange={(e) => patch({ remind_before: e.target.value ? Number(e.target.value) : null })}>
                {REMIND.map((r) => <option key={r.l} value={r.v ?? ""}>{r.l}</option>)}
              </select>
            </div>
            <div>
              <label className="label">التكرار</label>
              <select className="input" disabled={!ed.title} value={task.recurrence} onChange={(e) => patch({ recurrence: e.target.value as Recurrence })}>
                {Object.entries(RECURRENCE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </div>
            {!shared && (
              <div>
                <label className="label">المسؤول</label>
                <select className="input" disabled={!canEdit} value={assignees[0] ?? task.assignee_id ?? ""} onChange={(e) => savePeople(e.target.value ? [e.target.value] : [], followers)}>
                  <option value="">—</option>
                  {members.map((m) => <option key={m.user_id} value={m.user_id}>{m.profile?.full_name ?? m.profile?.email}</option>)}
                </select>
              </div>
            )}
          </div>

          {!task.due_time && <p className="text-[11px] text-muted -mt-2">⏰ حدد وقت عشان يوصلك تذكير على الجوال</p>}
          {needsReason && (ed.deadline || ed.priority) && <p className="text-[11px] text-muted -mt-2">✍️ تغيير المهلة أو الأولوية أو المسؤول يحتاج سبب، وينحفظ في السجل</p>}

          {meeting && (
            <div className="space-y-3 rounded-2xl border border-line p-3">
              <div>
                <label className="label flex items-center gap-1"><MapPin size={12} /> المكان أو الرابط</label>
                <input className="input" dir="auto" disabled={!ed.title} placeholder="مكتب رفد، أو رابط Zoom / Meet" value={loc}
                  onChange={(e) => setLoc(e.target.value)} onBlur={() => loc !== (task.location ?? "") && patch({ location: loc || null })} />
                {/^https?:\/\//.test(task.location ?? "") && <a href={task.location!} target="_blank" rel="noreferrer" className="text-xs text-brand mt-1 inline-block">فتح الرابط ↗</a>}
              </div>
              <div>
                <label className="label flex items-center gap-1"><Users size={12} /> المدعوين {att.length > 0 && `(${att.length})`}</label>
                {members.length < 2 && <p className="text-xs text-muted">ادعُ أعضاء للمساحة من «الفريق» عشان تقدر تضيفهم للاجتماع</p>}
                <div className="flex flex-wrap gap-1.5">
                  {members.map((m) => {
                    const a = att.find((x) => x.user_id === m.user_id);
                    return (
                      <button key={m.user_id} disabled={!ed.title} onClick={() => toggleAttendee(m.user_id)}
                        className={cn("chip h-8 px-3 text-xs border", a ? "bg-brand/10 border-brand/40 text-brand font-medium" : "border-line text-muted")}>
                        {a ? RESP[a.response] : "+"} {name(m.user_id)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted mt-1.5">كل مدعو يوصله إشعار بالدعوة، وتذكير قبل الاجتماع</p>
              </div>
              {myAtt && myAtt.user_id !== task.created_by && (
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-muted">حضورك:</span>
                  {(["yes", "maybe", "no"] as const).map((r) => (
                    <button key={r} onClick={() => respond(r)} className={cn("chip h-8 px-3 border text-xs", myAtt.response === r ? "bg-ink text-bg border-transparent" : "border-line")}>
                      {RESP[r]} {r === "yes" ? "حاضر" : r === "no" ? "معتذر" : "يمكن"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div>
            <label className="label">الأولوية</label>
            <div className="flex gap-1.5">
              {PRIORITY_OPTIONS.map((p) => {
                const on = Math.max(1, task.priority) === p.v;
                return (
                  <button key={p.v} disabled={!ed.priority} onClick={() => !on && patch({ priority: p.v }, "تغيير الأولوية")}
                    className={cn("flex-1 h-9 rounded-xl border text-sm font-medium transition", on ? "text-white border-transparent" : "border-line text-muted")}
                    style={on ? { background: p.v === 1 ? "#64748b" : p.color } : {}}>{p.label}</button>
                );
              })}
            </div>
          </div>

          <div className={cn(allowedAreas.length < 2 && "hidden")}>
            <label className="label">المجال</label>
            <div className="flex flex-wrap gap-1.5">
              {allowedAreas.map((a) => (
                <button key={a} disabled={!ed.title} onClick={() => patch({ area: a })}
                  className={cn("chip border h-7 px-2.5 text-xs", task.area === a ? "text-white border-transparent" : "border-line text-muted")}
                  style={task.area === a ? { background: AREAS[a].color } : {}}>{AREAS[a].icon} {AREAS[a].label}</button>
              ))}
            </div>
          </div>

          <div>
            <label className="label">الوصف</label>
            <AutoTextarea value={notes} disabled={!ed.title} placeholder="أضف تفاصيل، روابط، أفكار..."
              onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (task.notes ?? "") && patch({ notes: notes || null })}
              className="input h-auto min-h-[90px] py-2.5 leading-6" />
          </div>

          <div>
            <label className="label">المهام الفرعية {subs.length > 0 && `(${subs.filter((s) => s.status === "done").length}/${subs.length})`}</label>
            <div className="space-y-1">
              {subs.map((s) => {
                const sp = (people ?? []).filter((p) => p.task_id === s.id && p.kind === "assignee");
                return (
                  <div key={s.id} onClick={() => onOpenTask?.(s)} className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-ink/[.03] cursor-pointer">
                    <Checkbox checked={s.status === "done"} half={s.status === "review"} disabled={!canEdit} onClick={async (o) => onChange(s.id, await completeTask(s, o))} />
                    <span className={cn("text-sm flex-1 truncate", s.status === "done" && "line-through text-muted")}>{s.title}</span>
                    {!!s.comment_count && <span className="text-[11px] text-muted">💬{s.comment_count}</span>}
                    {!!s.file_count && <span className="text-[11px] text-muted">📎{s.file_count}</span>}
                    <div className="flex -space-x-1.5 space-x-reverse">{sp.slice(0, 3).map((p) => <Avatar key={p.user_id} size={20} name={memberName(members, p.user_id)} />)}</div>
                  </div>
                );
              })}
              {canEdit && can("tasks.create") && (
                <div className="flex items-center gap-2 px-2">
                  <Plus size={16} className="text-muted" />
                  <input value={sub} onChange={(e) => setSub(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addSub()}
                    placeholder={shared ? "أضف مهمة فرعية — وافتحها عشان تسندها" : "أضف مهمة فرعية"} className="flex-1 bg-transparent text-sm outline-none h-8" />
                </div>
              )}
            </div>
          </div>
        </div>}
      </div>

      <Modal open={!!reasonFor} onClose={() => { reasonFor?.cancel(); setReasonFor(null); }} title={`سبب ${reasonFor?.label ?? "التغيير"}`}>
        <div className="space-y-3">
          <p className="text-sm text-muted">المهمة مسندة لغيرك، فأي تغيير ينحفظ في السجل مع اسمك والسبب.</p>
          <textarea autoFocus className="input min-h-[80px] py-2" placeholder="مثال: العميل طلب تمديد، أو تغيّرت الأولويات" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className="btn-primary w-full" disabled={reason.trim().length < 3} onClick={async () => {
            const r = reasonFor; setReasonFor(null); if (r) await r.run(reason.trim());
          }}>حفظ التغيير</button>
        </div>
      </Modal>

      <Modal open={backOpen} onClose={() => setBackOpen(false)} title="رجّعها للمسؤول">
        <div className="space-y-3">
          <p className="text-sm text-muted">اكتب وش الناقص أو وش يحتاج تعديل. الملاحظة تنحط في محادثة المهمة وتوصله إشعار، والمهمة ترجع «قيد العمل».</p>
          <textarea autoFocus className="input min-h-[90px] py-2" placeholder="مثال: ناقص إرفاق العرض النهائي بعد تعديل الأسعار" value={backNote} onChange={(e) => setBackNote(e.target.value)} />
          <button className="btn-primary w-full" disabled={backNote.trim().length < 3} onClick={sendBack}>رجّعها</button>
        </div>
      </Modal>
    </Drawer>
  );
}
