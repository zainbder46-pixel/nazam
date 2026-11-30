"use client";

import { useCallback, useEffect, useState } from "react";
import { supabase } from "./supabase/client";
import type { Task, TaskPerson } from "./types";

// كاش بسيط بين الصفحات: نعرض آخر نسخة فورًا ونحدّثها بالخلفية
const cache = new Map<string, Task[]>();
const peopleCache = new Map<string, TaskPerson[]>();

export function useTasks(wsId: string | undefined, version = 0) {
  const [tasks, setTasksState] = useState<Task[]>(() => (wsId && cache.get(wsId)) || []);
  const [loading, setLoading] = useState(() => !(wsId && cache.has(wsId)));
  const [people, setPeople] = useState<TaskPerson[]>(() => (wsId && peopleCache.get(wsId)) || []);
  const [reads, setReads] = useState<Record<string, string>>({});

  const setTasks = useCallback((next: Task[] | ((cur: Task[]) => Task[])) => {
    setTasksState((cur) => {
      const v = typeof next === "function" ? (next as (c: Task[]) => Task[])(cur) : next;
      if (wsId) cache.set(wsId, v);
      return v;
    });
  }, [wsId]);

  const load = useCallback(async () => {
    if (!wsId) return;
    const sb = supabase();
    const [{ data }, { data: pp }, { data: rd }] = await Promise.all([
      sb.from("tasks").select("*").eq("workspace_id", wsId).order("position", { ascending: true }).limit(3000),
      sb.from("task_people").select("*").eq("workspace_id", wsId).limit(10000),
      sb.from("task_reads").select("task_id,seen_at").limit(5000),
    ]);
    setTasks(data ?? []);
    peopleCache.set(wsId, pp ?? []);
    setPeople(pp ?? []);
    setReads(Object.fromEntries((rd ?? []).map((r: { task_id: string; seen_at: string }) => [r.task_id, r.seen_at])));
    setLoading(false);
  }, [wsId, setTasks]);

  useEffect(() => {
    if (wsId && cache.has(wsId)) { setTasksState(cache.get(wsId)!); setPeople(peopleCache.get(wsId) ?? []); setLoading(false); } else setLoading(true);
    load();
  }, [load, version]); // eslint-disable-line react-hooks/exhaustive-deps

  // بعد «تراجع» نعيد تحميل المهام
  useEffect(() => {
    const on = () => load();
    window.addEventListener("nz:refresh", on);
    return () => window.removeEventListener("nz:refresh", on);
  }, [load]);

  // تحديث لحظي: أي تعديل من عضو آخر يظهر مباشرة
  useEffect(() => {
    if (!wsId) return;
    const sb = supabase();
    const ch = sb.channel(`tasks-${wsId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "tasks", filter: `workspace_id=eq.${wsId}` }, (p: any) => {
        setTasks((cur) => {
          if (p.eventType === "DELETE") return cur.filter((t) => t.id !== p.old.id);
          const row = p.new as Task;
          return cur.some((t) => t.id === row.id) ? cur.map((t) => (t.id === row.id ? row : t)) : [...cur, row];
        });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "task_people", filter: `workspace_id=eq.${wsId}` }, () => {
        sb.from("task_people").select("*").eq("workspace_id", wsId).limit(10000).then(({ data }) => { peopleCache.set(wsId, data ?? []); setPeople(data ?? []); });
      })
      .subscribe();
    return () => { sb.removeChannel(ch); };
  }, [wsId]);

  const update = (id: string, patch: Partial<Task>) => setTasks((c) => c.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const remove = (id: string) => setTasks((c) => c.filter((t) => t.id !== id && t.parent_id !== id));
  const add = (t: Task) => setTasks((c) => (c.some((x) => x.id === t.id) ? c : [...c, t]));

  const markRead = (id: string) => {
    const at = new Date().toISOString();
    setReads((r) => ({ ...r, [id]: at }));
    supabase().from("task_reads").upsert({ task_id: id, seen_at: at }).then(() => {});
  };
  const setTaskPeople = (id: string, list: TaskPerson[]) => setPeople((c) => [...c.filter((p) => p.task_id !== id), ...list]);

  return { tasks, loading, update, remove, add, reload: load, people, reads, markRead, setTaskPeople };
}
