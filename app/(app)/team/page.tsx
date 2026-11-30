"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Crown, Mail, Plus, Shield, SlidersHorizontal, Trash2, X } from "lucide-react";
import { useApp } from "@/components/AppProvider";
import { Avatar, memberName } from "@/components/TaskItem";
import { Empty, Modal, PageHeader, Segmented } from "@/components/ui";
import { supabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/undo";
import { PERM_GROUPS, computePerm, permError } from "@/lib/perms";
import type { Invite, Member, WsRole } from "@/lib/types";

const COLORS = ["#0f766e", "#2563eb", "#7c3aed", "#db2777", "#ea580c", "#b45309", "#16a34a", "#64748b"];

export default function TeamPage() {
  const { ws, members, roles, can, userId, reloadMembers } = useApp();
  const [tab, setTab] = useState<"members" | "roles">("members");
  if (!ws) return null;
  if (ws.is_personal) return <Empty icon="👥" title="الفريق والصلاحيات لمساحات العمل" hint="«حياتي» خاصة فيك. بدّل لمساحة مشتركة أو سو مساحة جديدة من «المساحات»" />;
  const owner = ws.role === "owner";
  const manage = owner;

  // غير المالك: الأسماء والإيميلات فقط (ومن عنده صلاحية الدعوة يقدر يدعو)
  if (!owner) return (
    <div>
      <PageHeader title="الفريق" subtitle={`${ws.icon} ${ws.name} · ${members.length} عضو`} />
      {can("members.invite")
        ? <Members members={members} roles={roles} manage={false} canInvite canRemove={false} userId={userId} wsId={ws.id} wsName={ws.name} reload={reloadMembers} simple />
        : <Directory members={members} userId={userId} />}
    </div>
  );

  return (
    <div>
      <PageHeader title="الفريق والصلاحيات" subtitle={`${ws.icon} ${ws.name} · ${members.length} عضو · 👥 مساحة مشتركة`}
        actions={<Segmented value={tab} onChange={setTab} options={[{ value: "members", label: "الأعضاء" }, { value: "roles", label: "الأدوار والصلاحيات" }]} />} />
      {tab === "members"
        ? <Members members={members} roles={roles} manage={manage} canInvite={can("members.invite")} canRemove={can("members.manage")} userId={userId} wsId={ws.id} wsName={ws.name} reload={reloadMembers} />
        : <Roles roles={roles} members={members} manage={manage} wsId={ws.id} reload={reloadMembers} />}
    </div>
  );
}

/* ---------------- دليل الفريق (للموظفين) ---------------- */
function Directory({ members, userId }: { members: Member[]; userId: string }) {
  return (
    <section className="card p-2">
      {members.map((m) => (
        <div key={m.user_id} className="flex items-center gap-3 px-3 py-2.5">
          <Avatar name={memberName(members, m.user_id)} size={34} />
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold truncate">{memberName(members, m.user_id)}{m.user_id === userId ? " (أنت)" : ""}</p>
            <p className="text-xs text-muted truncate" dir="ltr" style={{ textAlign: "right" }}>{m.profile?.email}</p>
          </div>
        </div>
      ))}
    </section>
  );
}

/* ---------------- الأعضاء ---------------- */
function Members({ members, roles, manage, canInvite, canRemove, userId, wsId, wsName, reload, simple }: {
  members: Member[]; roles: WsRole[]; manage: boolean; canInvite: boolean; canRemove: boolean; userId: string; wsId: string; wsName: string; reload: () => Promise<void>; simple?: boolean;
}) {
  const [sent, setSent] = useState<Invite[]>([]);
  const [email, setEmail] = useState("");
  const [roleId, setRoleId] = useState("");
  const [copied, setCopied] = useState(false);
  const [custom, setCustom] = useState<Member | null>(null);
  const loadInv = () => supabase().from("workspace_invites").select("*").eq("workspace_id", wsId).eq("status", "pending").then(({ data }) => setSent(data ?? []));
  useEffect(() => { loadInv(); setRoleId(roles.find((r) => r.is_default)?.id ?? roles[0]?.id ?? ""); }, [wsId, roles.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const invite = async () => {
    const e = email.trim().toLowerCase();
    if (!e.includes("@")) return;
    if (members.some((m) => m.profile?.email?.toLowerCase() === e)) return notify("هذا الشخص عضو أصلًا");
    const { error } = await supabase().from("workspace_invites").insert({ workspace_id: wsId, email: e, role: "editor", role_id: roleId || null, invited_by: userId });
    if (error) return notify(permError(error.message));
    notify("انرسلت الدعوة ✅ انسخ رسالة الدعوة وأرسلها له");
    setEmail(""); loadInv();
  };
  const copyLink = async () => {
    const text = `انضم لفريق "${wsName}" في نظام 👇\n${location.origin}/login\nسجّل بنفس الإيميل اللي دعوتك فيه، وبتدخل على مساحة الفريق مباشرة.`;
    await navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const upd = async (m: Member, p: Partial<Member>) => {
    const { error } = await supabase().from("workspace_members").update(p).eq("workspace_id", wsId).eq("user_id", m.user_id);
    if (error) notify(permError(error.message)); else await reload();
  };
  const remove = async (m: Member) => {
    if (!confirm(`إزالة ${memberName(members, m.user_id)} من المساحة؟`)) return;
    const { error } = await supabase().from("workspace_members").delete().eq("workspace_id", wsId).eq("user_id", m.user_id);
    if (error) notify(permError(error.message)); else await reload();
  };
  const sorted = [...members].sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));

  return (
    <div className="space-y-6">
      {canInvite && (
        <section className="card p-5">
          <h3 className="font-semibold mb-1">دعوة موظف</h3>
          <p className="text-xs text-muted mb-3">اكتب إيميله واختر دوره، وأرسل له رابط الموقع. أول ما يسجّل بنفس الإيميل يدخل على هالمساحة مباشرة — بدون مساحات خاصة ولا يقدر ينشئ مساحات.</p>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]"><Mail size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted" />
              <input className="input pr-9" dir="ltr" type="email" placeholder="email@example.com" value={email} onChange={(e) => setEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && invite()} /></div>
            {!simple && <select className="input w-auto" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>}
            <button className="btn-primary" onClick={invite}>دعوة</button>
          </div>
          {sent.length > 0 && (
            <div className="mt-4 space-y-1">
              <div className="flex items-center justify-between"><p className="text-xs font-semibold text-muted">دعوات معلّقة</p>
                <button className="text-xs text-brand flex items-center gap-1" onClick={copyLink}>{copied ? <Check size={12} /> : <Copy size={12} />} {copied ? "تم النسخ" : "نسخ رسالة الدعوة"}</button></div>
              {sent.map((i) => (
                <div key={i.id} className="flex items-center gap-2 text-sm px-2 py-1.5 rounded-lg hover:bg-ink/[.03]">
                  <span className="flex-1" dir="ltr">{i.email}</span>
                  <span className="chip bg-ink/5 text-muted">{roles.find((r) => r.id === i.role_id)?.name ?? "موظف"}</span>
                  <button className="icon-btn h-7 w-7" onClick={async () => { await supabase().from("workspace_invites").delete().eq("id", i.id); loadInv(); }}><X size={13} /></button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      <section className="card p-2">
        {sorted.map((m) => {
          const role = roles.find((r) => r.id === m.role_id);
          const overrides = Object.keys(m.perms ?? {}).length;
          const editable = manage && m.role !== "owner" && m.user_id !== userId;
          return (
            <div key={m.user_id} className="flex flex-wrap items-center gap-3 rounded-xl px-3 py-3 border-b border-line last:border-0">
              <Avatar name={memberName(members, m.user_id)} size={40} />
              <div className="flex-1 min-w-[150px]">
                <p className="text-sm font-semibold">{memberName(members, m.user_id)}{m.user_id === userId && " (أنت)"}</p>
                {editable ? (
                  <input className="text-xs text-muted bg-transparent outline-none w-full placeholder:text-muted/60" placeholder="المسمى الوظيفي، مثال: مسؤول تسويق" defaultValue={m.title ?? ""}
                    onBlur={(e) => e.target.value !== (m.title ?? "") && upd(m, { title: e.target.value || null })} />
                ) : <p className="text-xs text-muted">{simple ? <span dir="ltr">{m.profile?.email}</span> : m.title || <span dir="ltr">{m.profile?.email}</span>}</p>}
              </div>
              {simple ? null : m.role === "owner" ? <span className="chip bg-gold/15 text-gold"><Crown size={11} /> المالك · كل الصلاحيات</span> : (
                <div className="flex items-center gap-1.5">
                  {editable ? (
                    <select className="input h-9 w-auto text-sm" value={m.role_id ?? ""} onChange={(e) => upd(m, { role_id: e.target.value || null })}>
                      {!m.role_id && <option value="">{m.role === "viewer" ? "مشاهد" : "محرر"} (قديم)</option>}
                      {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  ) : <span className="chip text-white" style={{ background: role?.color ?? "#64748b" }}>{role?.name ?? (m.role === "viewer" ? "مشاهد" : "محرر")}</span>}
                  <button onClick={() => setCustom(m)} className={cn("btn-outline h-9 text-xs", overrides > 0 && "border-brand/40 text-brand")}>
                    <SlidersHorizontal size={14} /> {overrides ? `${overrides} استثناء` : "صلاحياته"}
                  </button>
                  {canRemove && m.user_id !== userId && <button className="icon-btn hover:text-red-600" onClick={() => remove(m)}><X size={15} /></button>}
                </div>
              )}
            </div>
          );
        })}
      </section>

      <MemberPerms m={custom} roles={roles} members={members} editable={!!custom && manage && custom.user_id !== userId && custom.role !== "owner"}
        onClose={() => setCustom(null)} onSave={async (perms) => { if (custom) await upd(custom, { perms }); setCustom(null); }} />
    </div>
  );
}

function MemberPerms({ m, roles, members, editable, onClose, onSave }: {
  m: Member | null; roles: WsRole[]; members: Member[]; editable: boolean; onClose: () => void; onSave: (p: Record<string, boolean>) => Promise<void>;
}) {
  const [ov, setOv] = useState<Record<string, boolean>>({});
  const [k, setK] = useState<string | null>(null);
  if ((m?.user_id ?? null) !== k) { setK(m?.user_id ?? null); setOv({ ...(m?.perms ?? {}) }); }
  if (!m) return null;
  const role = roles.find((r) => r.id === m.role_id);
  const base = (key: string) => computePerm(key, { personal: false, role: m.role, rolePerms: role?.perms ?? null });
  const set = (key: string, v: boolean | null) => setOv((o) => { const n = { ...o }; if (v === null) delete n[key]; else n[key] = v; return n; });

  return (
    <Modal open onClose={onClose} wide title={`صلاحيات ${memberName(members, m.user_id)}`}>
      <p className="text-xs text-muted mb-4 leading-5">
        يمشي على صلاحيات دور <b>{role?.name ?? "—"}</b>، وتقدر تعطيه أو تسحب منه صلاحية معيّنة هنا بدون ما تغيّر دوره. «حسب الدور» يعني يتبع الدور لو تعدّل.
      </p>
      <div className="space-y-5">
        {PERM_GROUPS.map((g) => (
          <div key={g.title}>
            <p className="text-sm font-semibold mb-2">{g.icon} {g.title}</p>
            <div className="space-y-1">
              {g.items.map((it) => {
                const has = it.k in ov; const eff = has ? ov[it.k] : base(it.k);
                return (
                  <div key={it.k} className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-2 hover:bg-ink/[.03]">
                    <span className={cn("h-2 w-2 rounded-full shrink-0", eff ? "bg-green-500" : "bg-ink/20")} />
                    <div className="flex-1 min-w-[160px]">
                      <p className="text-sm">{it.l}</p>
                      {it.hint && <p className="text-[11px] text-muted">{it.hint}</p>}
                    </div>
                    <div className="inline-flex rounded-lg bg-ink/5 p-0.5 text-xs">
                      {([[null, `حسب الدور (${base(it.k) ? "✓" : "✗"})`], [true, "مسموح"], [false, "ممنوع"]] as const).map(([v, l]) => {
                        const on = v === null ? !has : has && ov[it.k] === v;
                        return (
                          <button key={String(v)} disabled={!editable} onClick={() => set(it.k, v)}
                            className={cn("px-2.5 h-7 rounded-md", on ? (v === true ? "bg-green-600 text-white" : v === false ? "bg-red-600 text-white" : "bg-surface shadow-soft font-medium") : "text-muted")}>{l}</button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      {editable && <button className="btn-primary w-full mt-5" onClick={() => onSave(ov)}>حفظ الصلاحيات</button>}
    </Modal>
  );
}

/* ---------------- الأدوار ---------------- */
function Roles({ roles, members, manage, wsId, reload }: { roles: WsRole[]; members: Member[]; manage: boolean; wsId: string; reload: () => Promise<void> }) {
  const [sel, setSel] = useState<string | null>(null);
  const [draft, setDraft] = useState<WsRole | null>(null);
  const role = roles.find((r) => r.id === (sel ?? roles[0]?.id)) ?? null;
  const [k, setK] = useState<string | null>(null);
  if ((role?.id ?? null) !== k) { setK(role?.id ?? null); setDraft(role ? { ...role, perms: { ...role.perms } } : null); }

  const save = async () => {
    if (!draft) return;
    const sb = supabase();
    if (draft.is_default) await sb.from("workspace_roles").update({ is_default: false }).eq("workspace_id", wsId).neq("id", draft.id);
    const { error } = await sb.from("workspace_roles").update({ name: draft.name, color: draft.color, perms: draft.perms, is_default: draft.is_default }).eq("id", draft.id);
    if (error) return notify(permError(error.message));
    notify("انحفظ الدور ✅ وتطبّق على كل اللي فيه"); await reload();
  };
  const addRole = async () => {
    const base = roles.find((r) => r.is_default) ?? roles[0];
    const { data, error } = await supabase().from("workspace_roles").insert({ workspace_id: wsId, name: "دور جديد", color: COLORS[roles.length % COLORS.length], perms: base?.perms ?? {}, position: roles.length }).select().single();
    if (error) return notify(permError(error.message));
    await reload(); setSel(data.id);
  };
  const del = async () => {
    if (!draft) return;
    const n = members.filter((m) => m.role_id === draft.id).length;
    if (!confirm(`حذف دور «${draft.name}»؟${n ? `\n${n} عضو فيه بيرجعون للصلاحيات الأساسية لين تختار لهم دور.` : ""}`)) return;
    const { error } = await supabase().from("workspace_roles").delete().eq("id", draft.id);
    if (error) return notify(permError(error.message));
    setSel(null); await reload();
  };

  return (
    <div className="grid lg:grid-cols-[240px_1fr] gap-6">
      <div className="space-y-1.5">
        {roles.map((r) => (
          <button key={r.id} onClick={() => setSel(r.id)} className={cn("w-full flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-right transition", role?.id === r.id ? "bg-surface border-brand/40 shadow-soft" : "border-line hover:bg-ink/[.03]")}>
            <span className="h-3 w-3 rounded-full" style={{ background: r.color }} />
            <span className="flex-1 text-sm font-medium">{r.name}</span>
            {r.is_default && <span className="text-[10px] text-muted">افتراضي</span>}
            <span className="text-xs text-muted">{members.filter((m) => m.role_id === r.id).length}</span>
          </button>
        ))}
        {manage && <button className="btn-ghost w-full text-brand" onClick={addRole}><Plus size={15} /> دور جديد</button>}
        <p className="text-[11px] text-muted px-1 leading-5"><Crown size={11} className="inline" /> المالك عنده كل الصلاحيات دائمًا وما تنسحب منه.</p>
      </div>

      {draft && (
        <section className="card p-5">
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <Shield size={20} style={{ color: draft.color }} />
            <input disabled={!manage} className="text-lg font-bold bg-transparent outline-none flex-1 min-w-[140px]" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
            <div className="flex gap-1">{COLORS.map((c) => <button key={c} disabled={!manage} onClick={() => setDraft({ ...draft, color: c })} className={cn("h-6 w-6 rounded-full", draft.color === c && "ring-2 ring-offset-2 ring-offset-surface")} style={{ background: c, ["--tw-ring-color" as string]: c }} />)}</div>
          </div>
          <label className="flex items-center gap-2 text-sm mb-5">
            <input type="checkbox" disabled={!manage} checked={draft.is_default} onChange={(e) => setDraft({ ...draft, is_default: e.target.checked })} className="accent-[rgb(var(--brand))]" />
            الدور الافتراضي لأي شخص ينضم بدعوة
          </label>
          <div className="space-y-5">
            {PERM_GROUPS.map((g) => {
              const allOn = g.items.every((i) => draft.perms[i.k]);
              return (
                <div key={g.title}>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-sm font-semibold">{g.icon} {g.title}</p>
                    {manage && <button className="text-xs text-brand" onClick={() => setDraft({ ...draft, perms: { ...draft.perms, ...Object.fromEntries(g.items.map((i) => [i.k, !allOn])) } })}>{allOn ? "إلغاء الكل" : "تفعيل الكل"}</button>}
                  </div>
                  <div className="space-y-0.5">
                    {g.items.map((it) => (
                      <label key={it.k} className="flex items-start gap-3 rounded-xl px-2 py-2 hover:bg-ink/[.03] cursor-pointer">
                        <input type="checkbox" disabled={!manage} checked={!!draft.perms[it.k]} onChange={(e) => setDraft({ ...draft, perms: { ...draft.perms, [it.k]: e.target.checked } })}
                          className="mt-1 h-4 w-4 accent-[rgb(var(--brand))]" />
                        <span className="flex-1"><span className="text-sm">{it.l}</span>{it.hint && <span className="block text-[11px] text-muted">{it.hint}</span>}</span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
          {manage && (
            <div className="flex gap-2 mt-6">
              <button className="btn-primary flex-1" onClick={save}>حفظ الدور</button>
              <button className="btn-outline text-red-600" onClick={del}><Trash2 size={15} /></button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
