"use client";

import { useEffect, useMemo, useState } from "react";
import { Inbox, Sun, CalendarRange, ListChecks, CheckCircle2, Plus, LayoutList, Columns3, Trash2, Pencil, Users, UserCheck, Eye } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { useTasks } from "@/lib/useTasks";
import { Avatar, TaskItem, memberName } from "@/components/TaskItem";
import { TaskDetail } from "@/components/TaskDetail";
import { Empty, Modal, PageHeader, Segmented, Spinner } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { AREAS, addDays, areasFor, cn, friendlyDate, lateDays, today } from "@/lib/utils";
import { notify, pushUndo } from "@/lib/undo";
import { permError } from "@/lib/perms";
import type { Area, Client, Task, TaskList } from "@/lib/types";
import { ClientModal, inClient } from "@/components/Clients";

type View = "mine" | "following" | "inbox" | "today" | "upcoming" | "meetings" | "all" | "done" | `list:${string}` | `client:${string}`;
const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#b45309", "#475569"];

export default function TasksPage() {
  const { ws, lists, members, canEdit, tasksVersion, reloadLists, setQuickAddOpen, setWsId, workspaces, userId, can, clients, reloadClients } = useApp();
  // فلاتر العميل والقسم + التجميع (تنطبق فوق أي عرض)
  const [clientF, setClientF] = useState<string | null>(null);
  const [deptF, setDeptF] = useState<string | null>(null);
  const [groupBy, setGroupBy] = useState<"rank" | "client">("rank");
  const [clientModal, setClientModal] = useState<Client | "new" | null>(null);
  const { tasks, loading, update, remove, add, people, reads, markRead, setTaskPeople } = useTasks(ws?.id, tasksVersion);
  const shared = !!ws && !ws.is_personal;
  const [view, setView] = useState<View>("today");
  const [who, setWho] = useState<string | null>(null);
  useEffect(() => { setView(shared ? "mine" : "today"); setWho(null); setClientF(null); setDeptF(null); }, [ws?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // روابط من لوحة القيادة: /tasks?view=following
  useEffect(() => {
    const v = new URLSearchParams(location.search).get("view");
    if (v && shared) { setView(v as typeof view); history.replaceState(null, "", "/tasks"); }
  }, [ws?.id, shared]); // eslint-disable-line react-hooks/exhaustive-deps
  const [mode, setMode] = useState<"list" | "board">("list");
  const [area, setArea] = useState<Area | "all">("all");
  const [open, setOpen] = useState<Task | null>(null);
  const [inline, setInline] = useState("");
  const [listModal, setListModal] = useState<TaskList | "new" | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  // فتح مهمة من إشعار: /tasks?open=ID (ولو كانت في مساحة ثانية ننتقل لها)
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { setOpenId(new URLSearchParams(location.search).get("open")); }, []);
  useEffect(() => {
    if (!openId || loading) return;
    const t = tasks.find((x) => x.id === openId);
    if (t) { setOpen(t); setOpenId(null); history.replaceState(null, "", "/tasks"); return; }
    supabase().from("tasks").select("workspace_id").eq("id", openId).maybeSingle().then(({ data }) => {
      if (data && data.workspace_id !== ws?.id && workspaces.some((w) => w.id === data.workspace_id)) setWsId(data.workspace_id);
      else setOpenId(null);
    });
  }, [openId, loading, tasks]); // eslint-disable-line react-hooks/exhaustive-deps

  const t0 = today();
  const allowed = areasFor(ws?.kind);
  const roots = tasks.filter((t) => !t.parent_id);
  const isA = (t: Task, u: string) => people.some((p) => p.task_id === t.id && p.user_id === u && p.kind === "assignee");
  const assigneesOf = (t: Task) => people.filter((p) => p.task_id === t.id && p.kind === "assignee").map((p) => p.user_id);
  const myTasks = tasks.filter((t) => t.status !== "done" && isA(t, userId));
  const following = tasks.filter((t) => t.status !== "done" && (
    people.some((p) => p.task_id === t.id && p.user_id === userId && p.kind === "follower")
    || (t.created_by === userId && assigneesOf(t).some((u) => u !== userId))));
  const unread = (t: Task) => !!t.last_comment_at && t.last_comment_at > (reads[t.id] ?? "");
  const rank = (t: Task) => { const l = lateDays(t.due_date, t.status); return l > 10 ? 0 : l > 0 ? 1 : t.priority >= 3 ? 2 : t.due_date && t.due_date <= addDays(t0, 2) ? 3 : 4; };
  const byRank = (a: Task, b: Task) => rank(a) - rank(b) || (a.due_date ?? "9").localeCompare(b.due_date ?? "9") || b.priority - a.priority;
  const extra = (list: Task[]) => list.filter((t) => (!clientF || inClient(clients, t.client_id, clientF)) && (!deptF || t.list_id === deptF));
  const filtered = useMemo(() => extra(baseFiltered()), [roots, view, area, mode, t0, people, who, tasks, clientF, deptF, clients]); // eslint-disable-line react-hooks/exhaustive-deps
  function baseFiltered(): Task[] {
    let r = roots;
    if (area !== "all") r = r.filter((t) => t.area === area);
    if (mode === "board") return view.startsWith("list:") ? r.filter((t) => t.list_id === view.slice(5)) : r.filter((t) => t.status !== "done" || (t.completed_at ?? "") > addDays(t0, -7));
    switch (view) {
      case "mine": return myTasks.filter((t) => area === "all" || t.area === area).sort(byRank);
      case "following": return following.filter((t) => (area === "all" || t.area === area) && (!who || isA(t, who))).sort(byRank);
      case "inbox": return r.filter((t) => !t.list_id && t.status !== "done");
      case "today": return r.filter((t) => t.status !== "done" && t.due_date && t.due_date <= t0);
      case "upcoming": return r.filter((t) => t.status !== "done" && t.due_date && t.due_date > t0).sort((a, b) => a.due_date!.localeCompare(b.due_date!));
      case "meetings": return r.filter((t) => t.kind === "meeting" && t.status !== "done").sort((a, b) => `${a.due_date ?? "9"} ${a.due_time ?? ""}`.localeCompare(`${b.due_date ?? "9"} ${b.due_time ?? ""}`));
      case "all": return r.filter((t) => t.status !== "done");
      case "done": return r.filter((t) => t.status === "done").sort((a, b) => (b.completed_at ?? "").localeCompare(a.completed_at ?? ""));
      default:
        if (view.startsWith("client:")) return r.filter((t) => t.status !== "done" && inClient(clients, t.client_id, view.slice(7))).sort(byRank);
        return r.filter((t) => t.list_id === view.slice(5));
    }
  }

  const counts = {
    mine: myTasks.length, following: following.length,
    inbox: roots.filter((t) => !t.list_id && t.status !== "done").length,
    today: roots.filter((t) => t.status !== "done" && t.due_date && t.due_date <= t0).length,
    upcoming: roots.filter((t) => t.status !== "done" && t.due_date && t.due_date > t0).length,
    all: roots.filter((t) => t.status !== "done").length,
    meetings: roots.filter((t) => t.kind === "meeting" && t.status !== "done").length,
  };

  const newMeeting = async () => {
    if (!ws) return;
    const d = new Date(); d.setHours(d.getHours() + 1, 0, 0, 0);
    const { data } = await supabase().from("tasks").insert({
      workspace_id: ws.id, title: "اجتماع جديد", kind: "meeting", due_date: today(), due_time: `${String(d.getHours()).padStart(2, "0")}:00`,
      remind_before: 15, area: allowed.includes("work") ? "work" : allowed.includes("life") ? "life" : allowed[0], position: Date.now(),
    }).select().single();
    if (data) { add(data); setOpen(data); setView("meetings"); }
  };
  const subCount = (id: string) => { const s = tasks.filter((t) => t.parent_id === id); return { done: s.filter((x) => x.status === "done").length, total: s.length }; };

  const addInline = async () => {
    if (!ws || !inline.trim()) return;
    const listId = view.startsWith("list:") ? view.slice(5) : deptF;
    const clientId = view.startsWith("client:") ? view.slice(7) : clientF;
    const due = view === "today" ? t0 : view === "upcoming" ? addDays(t0, 1) : null;
    const { data } = await supabase().from("tasks").insert({
      workspace_id: ws.id, title: inline.trim(), list_id: listId, client_id: shared ? clientId : null, due_date: due, area: area === "all" ? allowed[0] : area, position: Date.now(),
    }).select().single();
    if (data) {
      add(data);
      if (view === "mine") {
        await supabase().rpc("set_task_people", { p_task: data.id, p_assignees: [userId], p_followers: [], p_reason: null });
        setTaskPeople(data.id, [{ task_id: data.id, user_id: userId, kind: "assignee", workspace_id: data.workspace_id, added_at: new Date().toISOString() }]);
      }
    }
    setInline("");
  };

  const deleteList = async (l: TaskList) => {
    const n = roots.filter((t) => t.list_id === l.id).length;
    if (!confirm(`حذف قائمة «${l.name}»؟${n ? `\n${n} مهمة فيها بتنتقل لصندوق الوارد.` : ""}`)) return;
    const ids = tasks.filter((t) => t.list_id === l.id).map((t) => t.id);
    await supabase().from("task_lists").delete().eq("id", l.id);
    if (view === `list:${l.id}`) setView("inbox");
    await reloadLists();
    ids.forEach((id) => update(id, { list_id: null }));
    pushUndo(`حذفت قائمة «${l.name}»`, async () => {
      const sb = supabase();
      await sb.from("task_lists").insert({ id: l.id, workspace_id: l.workspace_id, name: l.name, color: l.color, position: l.position });
      if (ids.length) await sb.from("tasks").update({ list_id: l.id }).in("id", ids);
    });
  };

  const moveStatus = async (id: string, status: Task["status"]) => {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status === status) return;
    const prev = { status: t.status, completed_at: t.completed_at };
    const p = { status, completed_at: status === "done" ? new Date().toISOString() : null };
    update(id, p);
    const { data: row, error } = await supabase().from("tasks").update(p).eq("id", id).select("status").maybeSingle();
    if (error) { update(id, prev); notify(permError(error.message)); return; }
    if (row && row.status !== status) update(id, { status: row.status, completed_at: null });
    const label = status === "done" ? "منجزة" : status === "doing" ? "قيد العمل" : status === "review" ? "ينتظر إقفال" : "للتنفيذ";
    pushUndo(`نقلت «${t.title}» إلى ${label}`, async () => { await supabase().from("tasks").update(prev).eq("id", id); },
      status === "done" ? { title: t.title, recurring: false, next: null } : undefined);
  };

  const currentTitle = view === "mine" ? "مهامي" : view === "following" ? "متابعاتي" : view === "inbox" ? "صندوق الوارد" : view === "today" ? "اليوم" : view === "upcoming" ? "القادمة" : view === "meetings" ? "الاجتماعات" : view === "all" ? "كل المهام" : view === "done" ? "المنجزة" : view.startsWith("client:") ? `🏢 ${clients.find((c) => c.id === view.slice(7))?.name ?? ""}` : lists.find((l) => `list:${l.id}` === view)?.name ?? "";

  // تجميع القائمة
  const groups: { key: string; label: string; items: Task[] }[] = useMemo(() => {
    if (groupBy === "client" && shared && view !== "upcoming" && view !== "meetings" && !view.startsWith("client:")) {
      const top = (t: Task) => { const c = clients.find((x) => x.id === t.client_id); return c ? (c.parent_id && clients.some((x) => x.id === c.parent_id) ? c.parent_id : c.id) : ""; };
      const out = clients.filter((c) => !c.parent_id || !clients.some((x) => x.id === c.parent_id))
        .map((c) => ({ key: c.id, label: `🏢 ${c.name}`, items: filtered.filter((t) => top(t) === c.id).sort(byRank) }));
      out.push({ key: "none", label: "بدون عميل", items: filtered.filter((t) => !top(t)).sort(byRank) });
      return out.filter((g) => g.items.length);
    }
    if (view === "mine") {
      const g = (k: number) => filtered.filter((t) => rank(t) === k);
      return [
        { key: "0", label: "⛔ متجاوزة (أكثر من 10 أيام)", items: g(0) }, { key: "1", label: "متأخرة", items: g(1) },
        { key: "2", label: "🔴 عاجل", items: g(2) }, { key: "3", label: "مهلتها قريبة", items: g(3) }, { key: "4", label: "الباقي", items: g(4) },
      ].filter((x) => x.items.length);
    }
    if (view === "following") {
      return [
        { key: "n", label: "🙋 يحتاجون منك رد", items: filtered.filter((t) => t.needs_follower) },
        { key: "r", label: "⏳ خلّصوها وتنتظر إقفالك", items: filtered.filter((t) => !t.needs_follower && t.status === "review") },
        { key: "s", label: "🔕 ما ردّوا للحين", items: filtered.filter((t) => !t.needs_follower && t.status === "todo" && !t.replied_at && !(t.comment_count ?? 0)) },
        { key: "w", label: "🔧 شغّالين عليها", items: filtered.filter((t) => !t.needs_follower && t.status !== "review" && !(t.status === "todo" && !t.replied_at && !(t.comment_count ?? 0))) },
      ].filter((x) => x.items.length);
    }
    if (view === "upcoming" || view === "meetings") {
      const m = new Map<string, Task[]>();
      filtered.forEach((t) => { const k = t.due_date ?? ""; m.set(k, [...(m.get(k) ?? []), t]); });
      return [...m.entries()].map(([k, v]) => ({ key: k || "none", label: k ? friendlyDate(k) : "بدون موعد", items: v }));
    }
    if (view === "today") {
      const over = filtered.filter((t) => t.due_date! < t0);
      const tod = filtered.filter((t) => t.due_date === t0).sort((a, b) => b.priority - a.priority || (a.due_time ?? "99").localeCompare(b.due_time ?? "99"));
      return [{ key: "o", label: "متأخرة", items: over }, { key: "t", label: "اليوم", items: tod }].filter((g) => g.items.length);
    }
    if (view.startsWith("list:")) {
      return [
        { key: "a", label: "", items: filtered.filter((t) => t.status !== "done").sort((a, b) => b.priority - a.priority) },
        { key: "d", label: "منجزة", items: filtered.filter((t) => t.status === "done") },
      ].filter((g) => g.items.length);
    }
    return [{ key: "x", label: "", items: filtered }];
  }, [filtered, view, t0, groupBy, clients]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHeader title="المهام" subtitle={!ws ? "" : ws.is_personal ? "مهامك الشخصية — خاصة فيك" : `${ws.kind === "work" ? "💼" : "🌿"} ${ws.name}`}
        actions={<>
          <Segmented value={mode} onChange={setMode} options={[{ value: "list", label: <LayoutList size={16} /> }, { value: "board", label: <Columns3 size={16} /> }]} />
          {canEdit && <button className="btn-outline" onClick={newMeeting}>📅 اجتماع</button>}
          {canEdit && <button className="btn-primary" onClick={() => setQuickAddOpen(true)}><Plus size={16} /> مهمة</button>}
        </>} />

      <div className="grid lg:grid-cols-[220px_1fr] gap-6">
        {/* القوائم */}
        <div className="flex lg:flex-col gap-1 overflow-x-auto no-scrollbar lg:overflow-visible -mx-4 px-4 lg:mx-0 lg:px-0 pb-2 lg:pb-0">
          {(shared ? ([
            ["mine", "مهامي", UserCheck, counts.mine],
            ["following", "متابعاتي", Eye, counts.following],
          ] as const) : []).map(([v, l, Icon, c]) => (
            <button key={v} onClick={() => setView(v)} className={cn("shrink-0 flex items-center gap-2.5 rounded-xl px-3 h-9 text-sm transition", view === v ? "bg-surface shadow-soft border border-line font-semibold" : "text-ink/70 hover:bg-ink/5")}>
              <Icon size={16} className={view === v ? "text-brand" : ""} /> {l}
              {c > 0 && <span className="mr-auto text-xs font-semibold text-brand">{c}</span>}
            </button>
          ))}
          {shared && <div className="hidden lg:block h-px bg-line my-2" />}
          {([
            ["inbox", "صندوق الوارد", Inbox, counts.inbox],
            ["today", "اليوم", Sun, counts.today],
            ["upcoming", "القادمة", CalendarRange, counts.upcoming],
            ["meetings", "الاجتماعات", Users, counts.meetings],
            ["all", "الكل", ListChecks, counts.all],
            ["done", "المنجزة", CheckCircle2, 0],
          ] as const).map(([v, l, Icon, c]) => (
            <button key={v} onClick={() => setView(v)} className={cn("shrink-0 flex items-center gap-2.5 rounded-xl px-3 h-9 text-sm transition", view === v ? "bg-surface shadow-soft border border-line font-semibold" : "text-ink/70 hover:bg-ink/5")}>
              <Icon size={16} className={view === v ? "text-brand" : ""} /> {l}
              {c > 0 && <span className="mr-auto text-xs text-muted">{c}</span>}
            </button>
          ))}
          <div className="hidden lg:flex items-center justify-between px-3 mt-4 mb-1">
            <span className="text-[11px] font-semibold text-muted">{shared ? "الأقسام" : "القوائم"}</span>
            {canEdit && can("lists.manage") && <button className="icon-btn h-6 w-6" onClick={() => setListModal("new")}><Plus size={14} /></button>}
          </div>
          {lists.map((l) => (
            <div key={l.id} className={cn("group shrink-0 flex items-center rounded-xl transition", view === `list:${l.id}` ? "bg-surface shadow-soft border border-line" : "hover:bg-ink/5")}>
              <button onClick={() => setView(`list:${l.id}`)} className={cn("flex-1 min-w-0 flex items-center gap-2.5 px-3 h-9 text-sm", view === `list:${l.id}` ? "font-semibold" : "text-ink/70")}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: l.color }} /> <span className="truncate">{l.name}</span>
                <span className="mr-auto text-xs text-muted lg:group-hover:hidden">{roots.filter((t) => t.list_id === l.id && t.status !== "done").length || ""}</span>
              </button>
              {canEdit && can("lists.manage") && (
                <span className={cn("flex items-center pl-1", view === `list:${l.id}` ? "flex" : "hidden lg:group-hover:flex")}>
                  <button title="تعديل" onClick={() => setListModal(l)} className="icon-btn h-7 w-7"><Pencil size={13} /></button>
                  <button title="حذف" onClick={() => deleteList(l)} className="icon-btn h-7 w-7 hover:text-red-600"><Trash2 size={13} /></button>
                </span>
              )}
            </div>
          ))}
          {canEdit && can("lists.manage") && <button className="lg:hidden shrink-0 btn-ghost h-9" onClick={() => setListModal("new")}><Plus size={14} /> {shared ? "قسم" : "قائمة"}</button>}

          {shared && (clients.length > 0 || can("clients.manage")) && (
            <>
              <div className="hidden lg:flex items-center justify-between px-3 mt-4 mb-1">
                <span className="text-[11px] font-semibold text-muted">العملاء</span>
                {can("clients.manage") && <button className="icon-btn h-6 w-6" onClick={() => setClientModal("new")}><Plus size={14} /></button>}
              </div>
              {clients.map((c) => {
                const n = roots.filter((t) => t.status !== "done" && inClient(clients, t.client_id, c.id)).length;
                const v = `client:${c.id}` as View;
                return (
                  <div key={c.id} className={cn("group shrink-0 flex items-center rounded-xl transition", view === v ? "bg-surface shadow-soft border border-line" : "hover:bg-ink/5")}>
                    <button onClick={() => setView(v)} className={cn("flex-1 min-w-0 flex items-center gap-2.5 px-3 h-9 text-sm", c.parent_id && "lg:pr-7", view === v ? "font-semibold" : "text-ink/70")}>
                      <span className="h-2.5 w-2.5 shrink-0 rounded-[3px]" style={{ background: c.color }} /> <span className="truncate">{c.name}</span>
                      <span className="mr-auto text-xs text-muted lg:group-hover:hidden">{n || ""}</span>
                    </button>
                    {can("clients.manage") && (
                      <span className={cn("items-center pl-1", view === v ? "flex" : "hidden lg:group-hover:flex")}>
                        <button title="تعديل" onClick={() => setClientModal(c)} className="icon-btn h-7 w-7"><Pencil size={13} /></button>
                      </span>
                    )}
                  </div>
                );
              })}
              {can("clients.manage") && <button className="lg:hidden shrink-0 btn-ghost h-9" onClick={() => setClientModal("new")}><Plus size={14} /> عميل</button>}
            </>
          )}
        </div>

        <div className="min-w-0">
          {/* فلتر العميل والقسم والتجميع — لمساحات الفريق */}
          {shared && mode === "list" && (clients.length > 0 || lists.length > 0) && (
            <div className="flex flex-wrap items-center gap-2 mb-4">
              {clients.length > 0 && !view.startsWith("client:") && (
                <select className={cn("input h-9 w-auto text-xs", clientF && "border-brand text-brand font-medium")} value={clientF ?? ""} onChange={(e) => setClientF(e.target.value || null)}>
                  <option value="">🏢 كل العملاء</option>
                  {clients.map((c) => <option key={c.id} value={c.id}>{c.parent_id ? `　↳ ${c.name}` : c.name}</option>)}
                </select>
              )}
              {lists.length > 0 && !view.startsWith("list:") && (
                <select className={cn("input h-9 w-auto text-xs", deptF && "border-brand text-brand font-medium")} value={deptF ?? ""} onChange={(e) => setDeptF(e.target.value || null)}>
                  <option value="">🗂️ كل الأقسام</option>
                  {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                </select>
              )}
              {clients.length > 0 && !view.startsWith("client:") && view !== "upcoming" && view !== "meetings" && (
                <Segmented value={groupBy} onChange={setGroupBy} options={[{ value: "rank", label: "حسب الأهمية" }, { value: "client", label: "حسب العميل" }]} />
              )}
              {(clientF || deptF) && <button className="text-xs text-muted hover:text-ink" onClick={() => { setClientF(null); setDeptF(null); }}>مسح الفلاتر ✕</button>}
            </div>
          )}

          {/* فلتر المجال */}
          <div className={cn("flex flex-wrap gap-1.5 mb-4", allowed.length < 2 && "hidden")}>
            <button onClick={() => setArea("all")} className={cn("chip h-7 px-3 text-xs border", area === "all" ? "bg-ink text-bg border-transparent" : "border-line text-muted")}>الكل</button>
            {allowed.map((a) => (
              <button key={a} onClick={() => setArea(a)} className={cn("chip h-7 px-3 text-xs border", area === a ? "text-white border-transparent" : "border-line text-muted")}
                style={area === a ? { background: AREAS[a].color } : {}}>{AREAS[a].icon} {AREAS[a].label}</button>
            ))}
          </div>

          {view === "following" && (
            <div className="flex flex-wrap gap-1.5 mb-4">
              <button onClick={() => setWho(null)} className={cn("chip h-8 px-3 text-xs border", !who ? "bg-ink text-bg border-transparent" : "border-line text-muted")}>كل الموظفين</button>
              {members.filter((m) => following.some((t) => isA(t, m.user_id))).map((m) => (
                <button key={m.user_id} onClick={() => setWho(who === m.user_id ? null : m.user_id)}
                  className={cn("chip h-8 pr-1 pl-3 text-xs border gap-1.5", who === m.user_id ? "bg-ink text-bg border-transparent" : "border-line text-muted")}>
                  <Avatar size={22} name={memberName(members, m.user_id)} /> {memberName(members, m.user_id)}
                  <span className="opacity-70">{following.filter((t) => isA(t, m.user_id)).length}</span>
                </button>
              ))}
            </div>
          )}

          {loading ? <Spinner /> : mode === "list" ? (
            <div className="card p-2">
              <h2 className="px-3 pt-2 pb-1 font-semibold">{currentTitle}</h2>
              {canEdit && can("tasks.create") && view !== "done" && view !== "following" && (
                <div className="flex items-center gap-3 px-3 py-2 border-b border-line mb-1">
                  <Plus size={18} className="text-brand" />
                  <input value={inline} onChange={(e) => setInline(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addInline()}
                    placeholder="أضف مهمة واضغط Enter" className="flex-1 bg-transparent outline-none text-sm h-8" />
                </div>
              )}
              {groups.length === 0 || filtered.length === 0 ? (
                <Empty icon={view === "today" ? "🌤️" : "✨"} title={view === "today" ? "يومك فاضي" : "ما فيه مهام هنا"} hint={view === "today" ? "استمتع، أو أضف شي تنجزه" : undefined} />
              ) : groups.map((g) => (
                <div key={g.key} className="mb-2">
                  {g.label && <p className={cn("px-3 pt-3 pb-1 text-xs font-semibold", g.label === "متأخرة" ? "text-red-600" : "text-muted")}>{g.label} · {g.items.length}</p>}
                  {g.items.map((t) => (
                    <TaskItem key={t.id} task={t} members={members} canEdit={canEdit} onChange={update} onOpen={setOpen} subCount={subCount(t.id)} showArea={area === "all" && allowed.length > 1}
                      people={people} unread={unread(t)} showParent={view === "mine" || view === "following"} />
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <div className={cn("grid gap-4", shared ? "md:grid-cols-2 xl:grid-cols-4" : "md:grid-cols-3")}>
              {(shared
                ? ([["todo", "للتنفيذ", "#64748b"], ["doing", "قيد العمل", "#0ea5e9"], ["review", "ينتظر إقفال", "#f59e0b"], ["done", "مقفلة", "#16a34a"]] as const)
                : ([["todo", "للتنفيذ", "#64748b"], ["doing", "قيد العمل", "#f59e0b"], ["done", "منجزة", "#16a34a"]] as const)).map(([s, l, c]) => {
                const col = filtered.filter((t) => t.status === s);
                return (
                  <div key={s} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragId && canEdit) moveStatus(dragId, s); setDragId(null); }}
                    className="rounded-2xl bg-ink/[.03] border border-line p-2 min-h-[300px]">
                    <div className="flex items-center gap-2 px-2 py-2">
                      <span className="h-2 w-2 rounded-full" style={{ background: c }} />
                      <span className="text-sm font-semibold">{l}</span>
                      <span className="text-xs text-muted">{col.length}</span>
                    </div>
                    <div className="space-y-2">
                      {col.map((t) => (
                        <div key={t.id} draggable={canEdit} onDragStart={() => setDragId(t.id)}
                          className={cn("card p-0 cursor-grab active:cursor-grabbing", dragId === t.id && "opacity-50")}>
                          <TaskItem task={t} members={members} canEdit={canEdit} onChange={update} onOpen={setOpen} subCount={subCount(t.id)} showArea={allowed.length > 1} people={people} unread={unread(t)} />
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <TaskDetail task={open ? tasks.find((t) => t.id === open.id) ?? null : null} onClose={() => setOpen(null)}
        onChange={update} onDelete={remove} lists={lists} members={members} canEdit={canEdit} allTasks={tasks} onAdd={add} kind={ws?.kind}
        people={people} setTaskPeople={setTaskPeople} onOpenTask={setOpen} markRead={markRead}
        unread={open ? unread(tasks.find((t) => t.id === open.id) ?? open) : false} />

      <ClientModal value={clientModal} onClose={() => setClientModal(null)} wsId={ws?.id} clients={clients}
        onSaved={async () => { await reloadClients(); setClientModal(null); }} />

      <ListModal value={listModal} onClose={() => setListModal(null)} wsId={ws?.id} onSaved={async () => { await reloadLists(); setListModal(null); }}
        onDeleted={async () => { await reloadLists(); setListModal(null); setView("all"); }} count={lists.length} />
    </div>
  );
}

function ListModal({ value, onClose, wsId, onSaved, onDeleted, count }: {
  value: TaskList | "new" | null; onClose: () => void; wsId?: string; onSaved: () => void; onDeleted: () => void; count: number;
}) {
  const edit = value && value !== "new" ? value : null;
  const [name, setName] = useState("");
  const [color, setColor] = useState(COLORS[0]);
  const [lastKey, setLastKey] = useState<string | null>(null);
  const key = value === "new" ? "new" : edit?.id ?? null;
  if (key !== lastKey) { setLastKey(key); setName(edit?.name ?? ""); setColor(edit?.color ?? COLORS[0]); }

  const save = async () => {
    if (!name.trim() || !wsId) return;
    const sb = supabase();
    if (edit) await sb.from("task_lists").update({ name: name.trim(), color }).eq("id", edit.id);
    else await sb.from("task_lists").insert({ workspace_id: wsId, name: name.trim(), color, position: count });
    onSaved();
  };
  return (
    <Modal open={!!value} onClose={onClose} title={edit ? "تعديل القائمة" : "قائمة جديدة"}>
      <div className="space-y-4">
        <input className="input" autoFocus placeholder="اسم القائمة، مثال: مشروع KOVA" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <div className="flex gap-2">
          {COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={cn("h-8 w-8 rounded-full transition", color === c && "ring-4 ring-offset-2 ring-offset-surface")} style={{ background: c, ["--tw-ring-color" as any]: c + "55" }} />)}
        </div>
        <div className="flex gap-2">
          <button className="btn-primary flex-1" onClick={save}>حفظ</button>
          {edit && <button className="btn-outline text-red-600" onClick={async () => { await supabase().from("task_lists").delete().eq("id", edit.id); onDeleted(); }}><Trash2 size={16} /> حذف</button>}
        </div>
      </div>
    </Modal>
  );
}
