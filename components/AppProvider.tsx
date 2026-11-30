"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase/client";
import type { Client, Invite, Member, Profile, TaskList, Workspace, WsRole } from "@/lib/types";
import { computePerm } from "@/lib/perms";

type Ctx = {
  userId: string;
  email: string;
  profile: Profile | null;
  workspaces: Workspace[];
  ws: Workspace | null;
  setWsId: (id: string) => void;
  members: Member[];
  roles: WsRole[];
  /** صلاحية مفصّلة في المساحة الحالية */
  can: (k: string) => boolean;
  reloadMembers: () => Promise<void>;
  lists: TaskList[];
  /** عملاء المساحة (مرتبين: الأم وبعدها التابعين) */
  clients: Client[];
  reloadClients: () => Promise<void>;
  invites: Invite[];
  canEdit: boolean;
  reloadWorkspaces: () => Promise<void>;
  reloadLists: () => Promise<void>;
  reloadInvites: () => Promise<void>;
  updateProfile: (p: Partial<Profile>) => Promise<void>;
  quickAddOpen: boolean;
  setQuickAddOpen: (v: boolean) => void;
  tasksVersion: number;
  /** خلص تحميل المساحات من السيرفر */
  wsLoaded: boolean;
  bumpTasks: () => void;
};

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error("useApp outside provider");
  return c;
};

export function AppProvider({ userId, email, children }: { userId: string; email: string; children: React.ReactNode }) {
  const sb = supabase();
  const boot = (() => { try { return JSON.parse(localStorage.getItem(`nz:boot:${userId}`) || "null"); } catch { return null; } })();
  const [profile, setProfile] = useState<Profile | null>(boot?.profile ?? null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>(boot?.workspaces ?? []);
  const [wsId, setWsIdState] = useState<string | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<WsRole[]>([]);
  const [lists, setLists] = useState<TaskList[]>(() => {
    try { const id = localStorage.getItem("ws"); return id ? JSON.parse(localStorage.getItem(`nz:lists:${id}`) || "[]") : []; } catch { return []; }
  });
  const [invites, setInvites] = useState<Invite[]>([]);
  const [clients, setClients] = useState<Client[]>(() => {
    try { const id = localStorage.getItem("ws"); return id ? JSON.parse(localStorage.getItem(`nz:clients:${id}`) || "[]") : []; } catch { return []; }
  });
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [tasksVersion, setTasksVersion] = useState(0);
  const [mounted, setMounted] = useState(false);
  const [wsLoaded, setWsLoaded] = useState(false);
  useEffect(() => setMounted(true), []);

  const reloadWorkspaces = useCallback(async () => {
    const { data } = await sb.from("workspace_members").select("role, workspaces(*)").eq("user_id", userId);
    const list: Workspace[] = (data ?? [])
      .filter((r: any) => r.workspaces)
      .map((r: any) => ({ ...r.workspaces, role: r.role }))
      .sort((a: Workspace, b: Workspace) => Number(b.is_personal) - Number(a.is_personal) || a.created_at.localeCompare(b.created_at));
    setWorkspaces(list);
    setWsLoaded(true);
    try { const b = JSON.parse(localStorage.getItem(`nz:boot:${userId}`) || "{}"); localStorage.setItem(`nz:boot:${userId}`, JSON.stringify({ ...b, workspaces: list })); } catch {}
    setWsIdState((cur) => {
      const saved = cur ?? (typeof window !== "undefined" ? localStorage.getItem("ws") : null);
      if (saved && list.some((w) => w.id === saved)) return saved;
      return list[0]?.id ?? null;
    });
  }, [sb, userId]);

  const reloadInvites = useCallback(async () => {
    const { data } = await sb.from("workspace_invites").select("*, workspace:workspaces(name, icon)").eq("status", "pending");
    setInvites(((data as Invite[]) ?? []).filter((i) => i.email.toLowerCase() === email.toLowerCase()));
  }, [sb, email]);

  const ws = useMemo(() => workspaces.find((w) => w.id === wsId) ?? null, [workspaces, wsId]);

  const reloadClients = useCallback(async () => {
    if (!wsId) return;
    const { data } = await sb.from("clients").select("*").eq("workspace_id", wsId).eq("archived", false).order("position");
    const rows = (data as Client[]) ?? [];
    // الأم وتحتها التابعين
    const sorted = rows.filter((c) => !c.parent_id || !rows.some((x) => x.id === c.parent_id))
      .flatMap((c) => [c, ...rows.filter((x) => x.parent_id === c.id)]);
    setClients(sorted);
    try { localStorage.setItem(`nz:clients:${wsId}`, JSON.stringify(sorted)); } catch {}
  }, [sb, wsId]);

  const reloadLists = useCallback(async () => {
    if (!wsId) return;
    const { data } = await sb.from("task_lists").select("*").eq("workspace_id", wsId).order("position");
    setLists(data ?? []);
    try { localStorage.setItem(`nz:lists:${wsId}`, JSON.stringify(data ?? [])); } catch {}
  }, [sb, wsId]);

  const loadMembers = useCallback(async () => {
    if (!wsId) return;
    const [{ data: m }, { data: r }] = await Promise.all([
      sb.from("workspace_members").select("*").eq("workspace_id", wsId),
      sb.from("workspace_roles").select("*").eq("workspace_id", wsId).order("position"),
    ]);
    setRoles((r as WsRole[]) ?? []);
    const ids = (m ?? []).map((x: Member) => x.user_id);
    const { data: p } = ids.length ? await sb.from("profiles").select("*").in("id", ids) : { data: [] as Profile[] };
    setMembers((m ?? []).map((x: Member) => ({ ...x, profile: (p ?? []).find((pp: Profile) => pp.id === x.user_id) })));
  }, [sb, wsId]);

  useEffect(() => {
    sb.from("profiles").select("*").eq("id", userId).single().then(({ data }) => {
      setProfile(data);
      try { const b = JSON.parse(localStorage.getItem(`nz:boot:${userId}`) || "{}"); localStorage.setItem(`nz:boot:${userId}`, JSON.stringify({ ...b, profile: data })); } catch {}
    });
    reloadWorkspaces();
    reloadInvites();
  }, [sb, userId, reloadWorkspaces, reloadInvites]);

  useEffect(() => {
    if (!wsId) return;
    localStorage.setItem("ws", wsId);
    try { const cached = localStorage.getItem(`nz:lists:${wsId}`); if (cached) setLists(JSON.parse(cached)); } catch {}
    try { setClients(JSON.parse(localStorage.getItem(`nz:clients:${wsId}`) || "[]")); } catch { setClients([]); }
    reloadLists();
    reloadClients();
    loadMembers();
  }, [wsId, reloadLists, reloadClients, loadMembers]);

  useEffect(() => {
    const on = () => reloadLists();
    window.addEventListener("nz:refresh", on);
    return () => window.removeEventListener("nz:refresh", on);
  }, [reloadLists]);

  const updateProfile = useCallback(async (p: Partial<Profile>) => {
    setProfile((cur) => (cur ? { ...cur, ...p } : cur));
    await sb.from("profiles").update(p).eq("id", userId);
  }, [sb, userId]);

  // اختصار N للإضافة السريعة
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable) return;
      if ((e.key === "n" || e.key === "ى" || e.key === "N") && !e.metaKey && !e.ctrlKey) { e.preventDefault(); setQuickAddOpen(true); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setQuickAddOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const me = members.find((m) => m.user_id === userId);
  const myRole = roles.find((r) => r.id === me?.role_id);
  const can = useCallback((k: string) => computePerm(k, {
    personal: !!ws?.is_personal, role: me?.role ?? ws?.role, override: me?.perms, rolePerms: myRole?.perms ?? null,
  }), [ws?.is_personal, ws?.role, me?.role, me?.perms, myRole?.perms]);

  const value: Ctx = {
    userId, email, profile, workspaces, ws, setWsId: setWsIdState, members, roles, can, reloadMembers: loadMembers, lists, clients, reloadClients, invites,
    canEdit: ws?.role === "owner" || ws?.role === "editor",
    reloadWorkspaces, reloadLists, reloadInvites, updateProfile,
    quickAddOpen, setQuickAddOpen, tasksVersion, wsLoaded, bumpTasks: () => setTasksVersion((v) => v + 1),
  };

  // نعرض بعد التحميل في المتصفح فقط عشان الوقت والتاريخ يكونون بتوقيت جهازك
  if (!mounted) return null;
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
