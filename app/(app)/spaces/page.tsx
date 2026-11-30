"use client";

import { useEffect, useState } from "react";
import { Check, LogOut, Plus, Trash2, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/TaskItem";
import { useApp } from "@/components/AppProvider";
import NotificationsCard from "@/components/NotificationsCard";
import { Modal, PageHeader } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import type { Invite, Member, Profile, Role, Workspace } from "@/lib/types";

const ICONS = ["🏢", "💼", "🚀", "👨‍👩‍👧", "🤝", "📣", "🏠", "🎯", "⚽", "🎬", "📚", "🕌", "💡", "🛒", "🏗️", "✈️"];
const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#b45309", "#16a34a", "#475569"];
const ROLES: Record<Role, string> = { owner: "مالك", editor: "محرر", viewer: "مشاهد" };

export default function SpacesPage() {
  const { workspaces, ws, setWsId, invites, reloadInvites, reloadWorkspaces, userId, profile, updateProfile } = useApp();
  const [sel, setSel] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const selected = workspaces.find((w) => w.id === (sel ?? ws?.id)) ?? null;

  const respond = async (inv: Invite, accept: boolean) => {
    await supabase().rpc("respond_invite", { invite: inv.id, accept });
    await Promise.all([reloadInvites(), reloadWorkspaces()]);
    if (accept) setWsId(inv.workspace_id);
  };

  return (
    <div>
      <PageHeader title="المساحات" subtitle="«حياتي» خاصة فيك، ومساحات العمل منفصلة لكل مشروع أو فريق بصلاحياتها"
        actions={profile?.can_create_spaces ? <button className="btn-primary" onClick={() => setCreate(true)}><Plus size={16} /> مساحة جديدة</button> : undefined} />

      {invites.length > 0 && (
        <section className="card p-4 mb-6 border-gold/40 bg-gold/5">
          <h3 className="font-semibold mb-3">📨 دعوات بانتظارك</h3>
          <div className="space-y-2">
            {invites.map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-3 rounded-xl bg-surface border border-line p-3">
                <span className="text-2xl">{i.workspace?.icon ?? "📁"}</span>
                <div className="flex-1"><p className="font-medium">{i.workspace?.name ?? "مساحة"}</p><p className="text-xs text-muted">دعوة للانضمام</p></div>
                <button className="btn-primary h-9" onClick={() => respond(i, true)}><Check size={15} /> قبول</button>
                <button className="btn-outline h-9" onClick={() => respond(i, false)}>رفض</button>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-[300px_1fr] gap-6">
        <div className="space-y-2">
          {workspaces.map((w) => (
            <button key={w.id} onClick={() => setSel(w.id)}
              className={cn("w-full flex items-center gap-3 rounded-2xl border p-3 text-right transition", selected?.id === w.id ? "bg-surface border-brand/40 shadow-soft" : "border-line hover:bg-ink/[.03]")}>
              <span className="h-10 w-10 rounded-xl flex items-center justify-center text-xl" style={{ background: w.color + "22" }}>{w.icon}</span>
              <div className="flex-1 min-w-0"><p className="font-medium truncate">{w.name}</p><p className="text-[11px] text-muted">{w.is_personal ? "🌿 حياتي · خاصة فيك" : `${w.kind === "life" ? "🌿 حياة" : "💼 عمل"} · ${ROLES[w.role ?? "viewer"]}`}</p></div>
              {ws?.id === w.id && <span className="chip bg-brand/10 text-brand">الحالية</span>}
            </button>
          ))}
        </div>

        {selected && <SpaceDetail key={selected.id} w={selected} userId={userId} onSwitch={() => setWsId(selected.id)} isCurrent={ws?.id === selected.id}
          onChanged={reloadWorkspaces} onGone={async () => { setSel(null); await reloadWorkspaces(); }} />}
      </div>

      <section className="card p-5 mt-8 max-w-xl">
        <h3 className="font-semibold mb-4">⚙️ إعداداتي</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="label">الاسم</label><input className="input" defaultValue={profile?.full_name ?? ""} onBlur={(e) => e.target.value && updateProfile({ full_name: e.target.value })} /></div>
          <div><label className="label">العملة</label><input className="input" defaultValue={profile?.currency ?? "ر.س"} onBlur={(e) => e.target.value && updateProfile({ currency: e.target.value })} /></div>
        </div>
      </section>

      <NotificationsCard />

      <CreateSpace open={create} onClose={() => setCreate(false)} userId={userId} onCreated={async (id) => { await reloadWorkspaces(); setWsId(id); setSel(id); setCreate(false); }} />
    </div>
  );
}

function SpaceDetail({ w, userId, onSwitch, isCurrent, onChanged, onGone }: {
  w: Workspace; userId: string; onSwitch: () => void; isCurrent: boolean; onChanged: () => void; onGone: () => void;
}) {
  const [members, setMembers] = useState<Member[]>([]);
  const [sent, setSent] = useState<Invite[]>([]);
  const router = useRouter();
  const isOwner = w.role === "owner";

  const load = async () => {
    const sb = supabase();
    const { data: m } = await sb.from("workspace_members").select("*").eq("workspace_id", w.id);
    const ids = (m ?? []).map((x: Member) => x.user_id);
    const { data: p } = ids.length ? await sb.from("profiles").select("*").in("id", ids) : { data: [] };
    setMembers((m ?? []).map((x: Member) => ({ ...x, profile: (p ?? []).find((pp: Profile) => pp.id === x.user_id) })));
    const { data: inv } = await sb.from("workspace_invites").select("*").eq("workspace_id", w.id).eq("status", "pending");
    setSent(inv ?? []);
  };
  useEffect(() => { load(); }, [w.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const rename = async (patch: Partial<Workspace>) => { await supabase().from("workspaces").update(patch).eq("id", w.id); onChanged(); };

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="h-14 w-14 rounded-2xl flex items-center justify-center text-3xl" style={{ background: w.color + "22" }}>{w.icon}</span>
          <div className="flex-1 min-w-[160px]">
            {isOwner ? <input className="text-xl font-bold bg-transparent outline-none w-full" defaultValue={w.name} onBlur={(e) => e.target.value !== w.name && e.target.value && rename({ name: e.target.value })} />
              : <p className="text-xl font-bold">{w.name}</p>}
            <p className="text-xs text-muted">{w.is_personal ? "مساحتك الخاصة — مهامك وعباداتك ومصاريفك، ما يشوفها أحد غيرك" : `${w.kind === "life" ? "🌿 حياة" : "💼 عمل"} · ${members.length} عضو · مهامها وصفحاتها وماليتها خاصة بأعضائها`}</p>
          </div>
          {!isCurrent && <button className="btn-primary" onClick={onSwitch}>انتقل لها</button>}
        </div>
        {isOwner && !w.is_personal && (
          <div className="flex flex-wrap gap-1 mt-4">
            {ICONS.map((i) => <button key={i} onClick={() => rename({ icon: i })} className={cn("h-8 w-8 rounded-lg", w.icon === i ? "bg-brand/15 ring-2 ring-brand" : "hover:bg-ink/5")}>{i}</button>)}
          </div>
        )}
      </section>

      {!w.is_personal && (
        <>
          <section className="card p-5">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex -space-x-2 space-x-reverse">{members.slice(0, 6).map((m) => <Avatar key={m.user_id} size={32} name={m.profile?.full_name || m.profile?.email || "?"} />)}</div>
              <p className="flex-1 text-sm text-muted">{members.length} عضو{sent.length ? ` · ${sent.length} دعوة معلّقة` : ""}</p>
              <button className="btn-primary" onClick={() => { onSwitch(); router.push("/team"); }}><Users size={15} /> الفريق والصلاحيات</button>
            </div>
            <p className="text-xs text-muted mt-3">الدعوات، الأدوار، وصلاحيات كل موظف بالتفصيل تلقاها في صفحة «الفريق».</p>
          </section>

          <div className="flex gap-2">
            {isOwner ? (
              <button className="btn-outline text-red-600" onClick={async () => { if (!confirm(`حذف مساحة "${w.name}" نهائيًا مع كل مهامها وصفحاتها؟`)) return; await supabase().from("workspaces").delete().eq("id", w.id); onGone(); }}><Trash2 size={15} /> حذف المساحة</button>
            ) : (
              <button className="btn-outline text-red-600" onClick={async () => { if (!confirm("مغادرة المساحة؟")) return; await supabase().from("workspace_members").delete().eq("workspace_id", w.id).eq("user_id", userId); onGone(); }}><LogOut size={15} /> مغادرة المساحة</button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function CreateSpace({ open, onClose, userId, onCreated }: { open: boolean; onClose: () => void; userId: string; onCreated: (id: string) => void }) {
  const [name, setName] = useState("");
  const [icon, setIcon] = useState("🏢");
  const [color, setColor] = useState(COLORS[1]);
  const [kind, setKind] = useState<"work" | "life">("work");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) return;
    setBusy(true); setErr(null);
    const sb = supabase();
    const { data, error } = await sb.from("workspaces").insert({ name: name.trim(), icon, color, kind, owner_id: userId }).select("id").single();
    if (error || !data) { setErr(error?.message ?? "صار خطأ"); setBusy(false); return; }
    setBusy(false); setName(""); onCreated(data.id);
  };

  return (
    <Modal open={open} onClose={onClose} title="مساحة جديدة">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2">
          {([["work", "💼 عمل", "مشروع، شركة، عميل، فريق"], ["life", "🌿 حياة", "العائلة، البيت، رحلة"]] as const).map(([k, l, h]) => (
            <button key={k} onClick={() => { setKind(k); setIcon(k === "work" ? "🏢" : "👨‍👩‍👧"); setColor(k === "work" ? COLORS[1] : COLORS[0]); }}
              className={cn("rounded-2xl border p-3 text-right transition", kind === k ? "border-brand bg-brand/10" : "border-line hover:bg-ink/5")}>
              <p className="font-semibold text-sm">{l}</p><p className="text-[11px] text-muted mt-0.5">{h}</p>
            </button>
          ))}
        </div>
        <input className="input" autoFocus placeholder="مثال: فريق رفد، KOVA، العائلة" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} />
        <div className="flex flex-wrap gap-1">{ICONS.map((i) => <button key={i} onClick={() => setIcon(i)} className={cn("h-9 w-9 rounded-lg text-lg", icon === i ? "bg-brand/15 ring-2 ring-brand" : "hover:bg-ink/5")}>{i}</button>)}</div>
        <div className="flex gap-2">{COLORS.map((c) => <button key={c} onClick={() => setColor(c)} className={cn("h-7 w-7 rounded-full", color === c && "ring-4 ring-offset-2 ring-offset-surface")} style={{ background: c, ["--tw-ring-color" as any]: c + "55" }} />)}</div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button className="btn-primary w-full" disabled={busy} onClick={save}>إنشاء</button>
      </div>
    </Modal>
  );
}
