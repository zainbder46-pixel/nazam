"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Sun, Moon, LayoutDashboard, ListTodo, FileText, HandHeart, Wallet, Users, Plus, LogOut, ChevronDown, Check, Bell, Star, MessageCircle, BarChart3, Shield, MoreHorizontal, Lock,
} from "lucide-react";
import { useApp } from "./AppProvider";
import { supabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { QuickAdd } from "./QuickAdd";
import { ActionToast } from "./ActionToast";
import { OfflineBanner } from "./OfflineBanner";
import { clearOffline } from "@/lib/offline";
import { useUnread } from "@/lib/useUnread";
import type { Invite, Page } from "@/lib/types";

const ALL_NAV = [
  { href: "/", label: "اليوم", icon: LayoutDashboard },
  { href: "/tasks", label: "المهام", icon: ListTodo },
  { href: "/report", label: "التقرير", icon: BarChart3, sharedOnly: true },
  { href: "/chat", label: "المحادثة", icon: MessageCircle, sharedOnly: true, perm: "chat.use" },
  { href: "/pages", label: "الصفحات", icon: FileText, perm: "pages.view" },
  { href: "/faith", label: "العبادات", icon: HandHeart, personalOnly: true },
  { href: "/finance", label: "المالية", icon: Wallet, perm: "finance.view" },
  { href: "/team", label: "الفريق", icon: Shield, sharedOnly: true },
  { href: "/spaces", label: "المساحات", icon: Users },
] as { href: string; label: string; icon: typeof Users; personalOnly?: boolean; sharedOnly?: boolean; perm?: string }[];

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const router = useRouter();
  const { profile, email, workspaces, ws, setWsId, invites, setQuickAddOpen, canEdit, userId, can, members, roles, wsLoaded, reloadInvites, reloadWorkspaces } = useApp();
  const [more, setMore] = useState(false);
  const unread = useUnread(ws && !ws.is_personal ? ws.id : null, userId, path.startsWith("/chat"));
  const [wsOpen, setWsOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [pages, setPages] = useState<Pick<Page, "id" | "title" | "icon" | "is_favorite">[]>([]);

  useEffect(() => setDark(document.documentElement.classList.contains("dark")), []);
  useEffect(() => {
    if (!ws) return;
    supabase().from("pages").select("id,title,icon,is_favorite").eq("workspace_id", ws.id).is("parent_id", null)
      .order("is_favorite", { ascending: false }).order("position").limit(12)
      .then(({ data }) => setPages(data ?? []));
    // نحدّث قائمة الصفحات لما تتغير المساحة أو تتنقل داخل قسم الصفحات فقط
  }, [ws?.id, path.startsWith("/pages") ? path : ""]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleTheme = () => {
    const next = !dark; setDark(next);
    document.documentElement.classList.toggle("dark", next);
    localStorage.setItem("theme", next ? "dark" : "light");
  };
  const logout = async () => { await clearOffline(); await supabase().auth.signOut(); router.replace("/login"); router.refresh(); };
  // العبادات تظهر في «حياتي» فقط — خاصة فيك وما تنعرض في أي مساحة ثانية
  // المحادثة للمساحات المشتركة بدالها
  const homeLabel = ws && !ws.is_personal ? (can("reports.view") || can("tasks.view_all") ? "لوحة القيادة" : "الرئيسية") : "اليوم";
  const NAV = ALL_NAV.filter((n) => (!n.personalOnly || ws?.is_personal) && (!n.sharedOnly || (ws && !ws.is_personal)) && (!n.perm || can(n.perm)))
    .map((n) => (n.href === "/" ? { ...n, label: homeLabel } : n));
  const MOBILE = NAV.length > 6 ? NAV.slice(0, 4) : NAV;
  const EXTRA = NAV.length > 6 ? NAV.slice(4) : [];
  const cols = ({ 3: "grid-cols-3", 4: "grid-cols-4", 5: "grid-cols-5", 6: "grid-cols-6" } as Record<number, string>)[MOBILE.length + (EXTRA.length ? 1 : 0)] ?? "grid-cols-5";
  const lifeSpaces = workspaces.filter((w) => w.kind === "life");
  const workSpaces = workspaces.filter((w) => w.kind !== "life");
  const myRoleName = ws?.role === "owner" ? "مالك" : roles.find((r) => r.id === members.find((m) => m.user_id === userId)?.role_id)?.name ?? (ws?.role === "editor" ? "محرر" : "مشاهد");
  const kindLabel = !ws ? "" : ws.is_personal ? "🔒 خاصة فيك" : `👥 مشتركة · ${members.length} عضو · ${myRoleName}`;
  const bare = path === "/q";
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));

  if (bare) return <>{children}<ActionToast /><OfflineBanner /></>;
  if (wsLoaded && !workspaces.length) return <NoSpace email={email} invites={invites} onDone={async () => { await Promise.all([reloadInvites(), reloadWorkspaces()]); }} logout={logout} />;

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[260px_1fr]">
      {/* الشريط الجانبي */}
      <aside className="hidden lg:flex flex-col h-screen sticky top-0 border-l border-line bg-surface/60 backdrop-blur p-3">
        {/* مبدّل المساحات */}
        <div className="relative mb-3">
          <button onClick={() => setWsOpen(!wsOpen)} className="w-full flex items-center gap-2.5 rounded-xl px-2.5 py-2 hover:bg-ink/5 transition">
            <span className="h-8 w-8 rounded-lg flex items-center justify-center text-lg" style={{ background: (ws?.color ?? "#0f766e") + "22" }}>{ws?.icon ?? "🏠"}</span>
            <span className="flex-1 text-right min-w-0">
              <span className="block text-sm font-semibold truncate">{ws?.name ?? "..."}</span>
              <span className="block text-[11px] text-muted">{kindLabel}</span>
            </span>
            <ChevronDown size={16} className="text-muted" />
          </button>
          {wsOpen && (
            <div className="absolute z-30 top-full mt-1 inset-x-0 card p-1.5 anim-pop">
              {[{ t: "🌿 الحياة", list: lifeSpaces }, { t: "💼 العمل", list: workSpaces }].filter((g) => g.list.length).map((g) => (
                <div key={g.t}>
                  <p className="px-2 pt-1.5 pb-1 text-[10px] font-semibold text-muted">{g.t}</p>
                  {g.list.map((w) => (
                    <button key={w.id} onClick={() => { setWsId(w.id); setWsOpen(false); }}
                      className="w-full flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-ink/5">
                      <span>{w.icon}</span><span className="flex-1 text-right truncate">{w.name}</span>
                      <span className="text-[10px] text-muted">{w.is_personal ? <Lock size={11} /> : "👥"}</span>
                      {w.id === ws?.id && <Check size={14} className="text-brand" />}
                    </button>
                  ))}
                </div>
              ))}
              {profile?.can_create_spaces && <Link href="/spaces" onClick={() => setWsOpen(false)} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-brand hover:bg-ink/5 border-t border-line mt-1 pt-2">
                <Plus size={14} /> مساحة جديدة
              </Link>}
            </div>
          )}
        </div>

        <button onClick={() => setQuickAddOpen(true)} disabled={!canEdit} className="btn-primary w-full mb-3">
          <Plus size={16} /> إضافة سريعة <kbd className="mr-auto text-[10px] bg-white/20 rounded px-1.5 py-0.5">N</kbd>
        </button>

        <nav className="space-y-0.5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href}
              className={cn("flex items-center gap-3 rounded-xl px-3 h-10 text-sm transition", active(n.href) ? "bg-brand/10 text-brand font-semibold" : "text-ink/80 hover:bg-ink/5")}>
              <n.icon size={18} /> {n.label}
              {n.href === "/spaces" && invites.length > 0 && <span className="mr-auto chip bg-gold text-white">{invites.length}</span>}
              {n.href === "/chat" && unread > 0 && <span className="mr-auto chip bg-brand text-white">{unread}</span>}
            </Link>
          ))}
        </nav>

        <div className="mt-5 flex-1 overflow-y-auto">
          <p className="px-3 text-[11px] font-semibold text-muted mb-1">صفحات {ws?.name}</p>
          {pages.map((p) => (
            <Link key={p.id} href={`/pages/${p.id}`}
              className={cn("flex items-center gap-2 rounded-lg px-3 h-8 text-sm truncate transition", path === `/pages/${p.id}` ? "bg-ink/5 font-medium" : "text-ink/70 hover:bg-ink/5")}>
              <span>{p.icon}</span><span className="truncate flex-1">{p.title}</span>
              {p.is_favorite && <Star size={12} className="text-gold fill-gold" />}
            </Link>
          ))}
        </div>

        <div className="border-t border-line pt-3 flex items-center gap-2">
          <div className="h-8 w-8 rounded-full bg-gold/20 text-gold flex items-center justify-center text-sm font-bold">
            {(profile?.full_name ?? email)[0]?.toUpperCase()}
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium truncate">{profile?.full_name ?? "..."}</p>
            <p className="text-[11px] text-muted truncate" dir="ltr">{email}</p>
          </div>
          <button className="icon-btn" onClick={toggleTheme} title="الوضع">{dark ? <Sun size={16} /> : <Moon size={16} />}</button>
          <button className="icon-btn" onClick={logout} title="خروج"><LogOut size={16} /></button>
        </div>
      </aside>

      {/* الجوال: شريط علوي */}
      <header className="lg:hidden sticky top-0 z-30 flex items-center gap-2 px-4 h-14 bg-bg/80 backdrop-blur border-b border-line">
        <select value={ws?.id ?? ""} onChange={(e) => setWsId(e.target.value)} className="bg-transparent font-semibold text-sm outline-none max-w-[55%]">
          <optgroup label="الحياة">{lifeSpaces.map((w) => <option key={w.id} value={w.id}>{w.icon} {w.name}{w.is_personal ? " 🔒" : " 👥"}</option>)}</optgroup>
          <optgroup label="العمل">{workSpaces.map((w) => <option key={w.id} value={w.id}>{w.icon} {w.name} 👥</option>)}</optgroup>
        </select>
        <div className="mr-auto flex items-center">
          {invites.length > 0 && <Link href="/spaces" className="icon-btn text-gold"><Bell size={18} /></Link>}
          <button className="icon-btn" onClick={toggleTheme}>{dark ? <Sun size={18} /> : <Moon size={18} />}</button>
          <button className="icon-btn" onClick={logout}><LogOut size={18} /></button>
        </div>
      </header>

      <main className="min-w-0 px-4 sm:px-6 lg:px-10 py-5 lg:py-8 pb-36 lg:pb-10 max-w-6xl w-full mx-auto">{children}</main>

      {/* الجوال: شريط سفلي */}
      <nav className={cn("lg:hidden fixed bottom-0 inset-x-0 z-30 bg-surface/95 backdrop-blur border-t border-line grid px-1 pb-[env(safe-area-inset-bottom)]", cols)}>
        {MOBILE.map((n) => (
          <Link key={n.href} href={n.href} className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[10px]", active(n.href) ? "text-brand font-semibold" : "text-muted")}>
            <n.icon size={20} /> {n.label}
            {n.href === "/chat" && unread > 0 && <span className="absolute top-1 left-1/2 ml-1.5 min-w-4 h-4 px-1 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center">{unread > 9 ? "9+" : unread}</span>}
          </Link>
        ))}
        {EXTRA.length > 0 && (
          <button onClick={() => setMore(!more)} className={cn("relative flex flex-col items-center gap-0.5 py-2 text-[10px]", EXTRA.some((n) => active(n.href)) ? "text-brand font-semibold" : "text-muted")}>
            <MoreHorizontal size={20} /> المزيد
            {(invites.length > 0 || (unread > 0 && EXTRA.some((n) => n.href === "/chat"))) && <span className="absolute top-1.5 left-1/2 ml-2 h-2 w-2 rounded-full bg-red-500" />}
          </button>
        )}
      </nav>
      {more && (
        <div className="lg:hidden fixed inset-0 z-40" onClick={() => setMore(false)}>
          <div className="absolute bottom-[calc(4rem+env(safe-area-inset-bottom))] inset-x-3 card p-2 grid grid-cols-3 gap-1 anim-pop" onClick={(e) => e.stopPropagation()}>
            {EXTRA.map((n) => (
              <Link key={n.href} href={n.href} onClick={() => setMore(false)} className={cn("flex flex-col items-center gap-1 rounded-xl py-3 text-xs", active(n.href) ? "bg-brand/10 text-brand font-semibold" : "hover:bg-ink/5")}>
                <n.icon size={20} /> {n.label}
                {n.href === "/chat" && unread > 0 && <span className="chip bg-brand text-white text-[10px]">{unread}</span>}
              </Link>
            ))}
          </div>
        </div>
      )}
      {canEdit && !path.startsWith("/chat") && (
        <button onClick={() => setQuickAddOpen(true)} aria-label="إضافة سريعة"
          className="lg:hidden fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom))] left-4 z-30 h-12 w-12 rounded-full bg-brand text-white shadow-lg shadow-brand/30 flex items-center justify-center active:scale-95 transition">
          <Plus size={24} />
        </button>
      )}

      <QuickAdd />
      <ActionToast />
      <OfflineBanner />
    </div>
  );
}

/** حساب بدون أي مساحة: النظام مغلق، يدخل الموظف بدعوة من مديره فقط */
function NoSpace({ email, invites, onDone, logout }: { email: string; invites: Invite[]; onDone: () => Promise<void>; logout: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const respond = async (id: string) => {
    setBusy(id);
    await supabase().rpc("respond_invite", { invite: id, accept: true });
    await onDone();
    setBusy(null);
  };
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="card max-w-md w-full p-6 text-center space-y-4 anim-rise">
        <img src="/icon.svg" alt="" className="h-12 w-12 mx-auto" />
        {invites.length ? (
          <>
            <h1 className="text-xl font-bold">عندك دعوة 📨</h1>
            <div className="space-y-2 text-right">
              {invites.map((i) => (
                <div key={i.id} className="flex items-center gap-3 rounded-xl border border-line p-3">
                  <span className="text-xl">{i.workspace?.icon}</span>
                  <span className="flex-1 font-medium">{i.workspace?.name}</span>
                  <button className="btn-primary h-9 px-4 text-sm" disabled={busy === i.id} onClick={() => respond(i.id)}>ادخل</button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <>
            <h1 className="text-xl font-bold">حسابك جاهز ✅</h1>
            <p className="text-sm text-muted leading-6">ما فيه مساحة مضاف لها حسابك للحين. اطلب من مديرك يدعوك على هالإيميل، وبعدها حدّث الصفحة:</p>
            <p className="font-semibold" dir="ltr">{email}</p>
            <button className="btn-primary w-full" onClick={() => location.reload()}>تحديث</button>
          </>
        )}
        <button className="text-sm text-muted" onClick={logout}>تسجيل خروج</button>
      </div>
    </main>
  );
}
