"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase/client";
import { notify } from "@/lib/undo";
import { permError } from "@/lib/perms";
import type { Client } from "@/lib/types";
import { Modal } from "./ui";

export const CLIENT_COLORS = ["#0f766e", "#14b8a6", "#2563eb", "#7c3aed", "#a855f7", "#db2777", "#ea580c", "#b45309", "#16a34a", "#475569"];

/** هل المهمة تخص هالعميل (أو عميل تابع له)؟ */
export const inClient = (clients: Client[], taskClient: string | null | undefined, filter: string) =>
  !!taskClient && (taskClient === filter || clients.find((c) => c.id === taskClient)?.parent_id === filter);

export const clientName = (clients: Client[], id: string | null | undefined) => clients.find((c) => c.id === id)?.name ?? "";

/** اختيار العميل: الأم وتحتها التابعين */
export function ClientSelect({ clients, value, onChange, disabled, className }: {
  clients: Client[]; value: string | null | undefined; onChange: (id: string | null) => void; disabled?: boolean; className?: string;
}) {
  return (
    <select className={className ?? "input"} disabled={disabled} value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}>
      <option value="">بدون عميل</option>
      {clients.map((c) => <option key={c.id} value={c.id}>{c.parent_id ? `　↳ ${c.name}` : c.name}</option>)}
    </select>
  );
}

/** إضافة وتعديل عميل */
export function ClientModal({ value, onClose, wsId, clients, onSaved }: {
  value: Client | "new" | null; onClose: () => void; wsId?: string; clients: Client[]; onSaved: () => Promise<void>;
}) {
  const edit = value && value !== "new" ? value : null;
  const [name, setName] = useState("");
  const [parent, setParent] = useState<string>("");
  const [color, setColor] = useState(CLIENT_COLORS[0]);
  const [last, setLast] = useState<string | null>(null);
  const key = value === "new" ? "new" : edit?.id ?? null;
  if (key !== last) { setLast(key); setName(edit?.name ?? ""); setParent(edit?.parent_id ?? ""); setColor(edit?.color ?? CLIENT_COLORS[clients.length % CLIENT_COLORS.length]); }

  const save = async () => {
    if (!wsId || !name.trim()) return;
    const sb = supabase();
    const row = { name: name.trim(), parent_id: parent || null, color };
    const { error } = edit
      ? await sb.from("clients").update(row).eq("id", edit.id)
      : await sb.from("clients").insert({ ...row, workspace_id: wsId, position: clients.length });
    if (error) return notify(permError(error.message));
    await onSaved();
  };
  const archive = async () => {
    if (!edit || !confirm(`إخفاء العميل «${edit.name}»؟ مهامه تبقى، بس ما يطلع في القوائم.`)) return;
    const { error } = await supabase().from("clients").update({ archived: true }).eq("id", edit.id);
    if (error) return notify(permError(error.message));
    await onSaved();
  };

  return (
    <Modal open={!!value} onClose={onClose} title={edit ? "تعديل العميل" : "عميل جديد"}>
      <div className="space-y-3">
        <div>
          <label className="label">اسم العميل</label>
          <input autoFocus className="input" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="مثال: مصنع الأخشاب" />
        </div>
        <div>
          <label className="label">تابع لعميل؟ (اختياري)</label>
          <select className="input" value={parent} onChange={(e) => setParent(e.target.value)}>
            <option value="">لا — عميل مستقل</option>
            {clients.filter((c) => !c.parent_id && c.id !== edit?.id).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <p className="text-[11px] text-muted mt-1">مثل «الظاهري» تابع لـ«وثقى»: مهامه تطلع لما تفلتر على الاثنين</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {CLIENT_COLORS.map((c) => (
            <button key={c} onClick={() => setColor(c)} className="h-7 w-7 rounded-full" style={{ background: c, boxShadow: color === c ? `0 0 0 2px rgb(var(--bg)), 0 0 0 4px ${c}` : undefined }} />
          ))}
        </div>
        <button className="btn-primary w-full" disabled={!name.trim()} onClick={save}>{edit ? "حفظ" : "إضافة العميل"}</button>
        {edit && <button className="btn-ghost w-full text-red-600" onClick={archive}>إخفاء العميل</button>}
      </div>
    </Modal>
  );
}
