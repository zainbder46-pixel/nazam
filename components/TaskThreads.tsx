"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Paperclip, Send, Mic, Square, Download, Trash2, FileText, Image as ImageIcon, X } from "lucide-react";
import { supabase } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { notify } from "@/lib/undo";
import { permError } from "@/lib/perms";
import type { FileRef, Member, Task, TaskComment, TaskEvent, TaskFile } from "@/lib/types";
import { Avatar, memberName } from "./TaskItem";
import { Empty } from "./ui";

const BUCKET = "task-files";
const MAX = 50 * 1024 * 1024;
const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} م.ب` : `${Math.max(1, Math.round(n / 1024))} ك.ب`);
const fmtTime = (iso: string) => new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(iso));
const isImg = (m?: string | null) => !!m && m.startsWith("image/");
const isAudio = (m?: string | null) => !!m && m.startsWith("audio/");

/** يرفع ملفات للمهمة ويرجع مراجعها */
export async function uploadFiles(task: Task, files: File[]): Promise<FileRef[]> {
  const sb = supabase();
  const out: FileRef[] = [];
  for (const f of files) {
    if (f.size > MAX) { notify(`«${f.name}» أكبر من 50 ميقا`); continue; }
    const ext = (f.name.split(".").pop() || "bin").replace(/[^\w]/g, "").slice(0, 8);
    const path = `${task.workspace_id}/${task.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, f, { contentType: f.type || undefined });
    if (error) { notify(permError(error.message)); continue; }
    out.push({ path, name: f.name, size: f.size, mime: f.type || null });
  }
  return out;
}

async function saveFileRows(task: Task, refs: FileRef[], commentId: string | null) {
  if (!refs.length) return;
  const { error } = await supabase().from("task_files").insert(refs.map((r) => ({ ...r, task_id: task.id, workspace_id: task.workspace_id, comment_id: commentId })));
  if (error) notify(permError(error.message));
}

async function openFile(path: string, download?: string) {
  const { data } = await supabase().storage.from(BUCKET).createSignedUrl(path, 300, download ? { download } : undefined);
  if (data?.signedUrl) window.open(data.signedUrl, "_blank");
}

function useSigned(paths: string[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  const key = paths.join("|");
  useEffect(() => {
    const need = paths.filter((p) => !urls[p]);
    if (!need.length) return;
    supabase().storage.from(BUCKET).createSignedUrls(need, 3600).then(({ data }) => {
      if (data) setUrls((u) => ({ ...u, ...Object.fromEntries(data.filter((d) => d.signedUrl).map((d) => [d.path!, d.signedUrl as string])) }));
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return urls;
}

/* ---------------- المحادثة ---------------- */
export function TaskChat({ task, subtasks, members, me, canComment, canAttach, onSeen }: {
  task: Task; subtasks: Task[]; members: Member[]; me: string; canComment: boolean; canAttach: boolean; onSeen: () => void;
}) {
  const [list, setList] = useState<TaskComment[]>([]);
  const [body, setBody] = useState("");
  const [pending, setPending] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [rec, setRec] = useState<MediaRecorder | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const ids = useMemo(() => [task.id, ...subtasks.map((s) => s.id)], [task.id, subtasks]);
  const idKey = ids.join(",");

  useEffect(() => {
    const sb = supabase();
    sb.from("task_comments").select("*").in("task_id", ids).order("created_at").limit(500).then(({ data }) => { setList(data ?? []); onSeen(); });
    const ch = sb.channel(`tc-${task.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "task_comments", filter: `workspace_id=eq.${task.workspace_id}` }, (p: any) => {
        const row = (p.new ?? p.old) as TaskComment;
        if (!ids.includes(row.task_id)) return;
        setList((cur) => p.eventType === "DELETE" ? cur.filter((c) => c.id !== p.old.id)
          : cur.some((c) => c.id === row.id) ? cur.map((c) => (c.id === row.id ? (p.new as TaskComment) : c)) : [...cur, p.new as TaskComment]);
        onSeen();
      }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { endRef.current?.scrollIntoView({ block: "end" }); }, [list.length]);

  const imgPaths = list.flatMap((c) => (c.files ?? []).filter((f) => isImg(f.mime) || isAudio(f.mime)).map((f) => f.path));
  const urls = useSigned(imgPaths);

  const send = async (extra: File[] = []) => {
    const files = [...pending, ...extra];
    if (!body.trim() && !files.length) return;
    setSending(true);
    const refs = files.length ? await uploadFiles(task, files) : [];
    if (!body.trim() && !refs.length) { setSending(false); return; }
    const { data, error } = await supabase().from("task_comments")
      .insert({ task_id: task.id, workspace_id: task.workspace_id, body: body.trim(), files: refs }).select().single();
    if (error) { notify(permError(error.message)); setSending(false); return; }
    await saveFileRows(task, refs, data.id);
    setList((cur) => (cur.some((c) => c.id === data.id) ? cur : [...cur, data]));
    setBody(""); setPending([]); setSending(false);
  };

  const toggleRec = async () => {
    if (rec) { rec.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const type = r.mimeType || "audio/webm";
        const f = new File(chunks, `تسجيل-صوتي.${type.includes("mp4") ? "m4a" : "webm"}`, { type });
        send([f]);
      };
      r.start(); setRec(r);
    } catch { notify("ما قدرنا نوصل للمايك"); }
  };

  const subTitle = (id: string) => subtasks.find((s) => s.id === id)?.title;

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 space-y-3 pb-3">
        {!list.length && <Empty icon="💬" title="ما فيه رسائل" hint="أي نقاش عن المهمة يكون هنا، ويوصل للمعنيين فيها" />}
        {list.map((c) => {
          const mine = c.user_id === me;
          const name = memberName(members, c.user_id);
          return (
            <div key={c.id} className={cn("flex gap-2", mine && "flex-row-reverse")}>
              <Avatar name={name} size={28} />
              <div className={cn("max-w-[80%] rounded-2xl px-3 py-2", mine ? "bg-brand/10" : "bg-ink/5")}>
                <p className="text-[11px] text-muted mb-0.5">{mine ? "أنت" : name} · {fmtTime(c.created_at)}</p>
                {c.task_id !== task.id && <p className="text-[11px] text-brand mb-1">↳ في المهمة الفرعية: {subTitle(c.task_id)}</p>}
                {c.body && <p className="text-sm whitespace-pre-wrap break-words leading-6">{c.body}</p>}
                {(c.files ?? []).map((f) => (
                  <div key={f.path} className="mt-1.5">
                    {isImg(f.mime) && urls[f.path] ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={urls[f.path]} alt={f.name} onClick={() => openFile(f.path)} className="rounded-xl max-h-56 cursor-zoom-in" />
                    ) : isAudio(f.mime) && urls[f.path] ? (
                      <audio controls src={urls[f.path]} className="max-w-full h-10" />
                    ) : (
                      <button onClick={() => openFile(f.path, f.name)} className="flex items-center gap-2 rounded-xl bg-surface border border-line px-2.5 py-1.5 text-xs max-w-full">
                        <FileText size={14} className="shrink-0 text-brand" /> <span className="truncate">{f.name}</span> <span className="text-muted shrink-0">{fmtSize(f.size)}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
        <div ref={endRef} />
      </div>

      {canComment ? (
        <div className="sticky bottom-0 bg-surface pt-2 border-t border-line">
          {pending.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2">
              {pending.map((f, i) => (
                <span key={i} className="chip bg-ink/5 text-xs max-w-[200px]"><span className="truncate">{f.name}</span>
                  <button onClick={() => setPending((p) => p.filter((_, j) => j !== i))}><X size={12} /></button></span>
              ))}
            </div>
          )}
          <div className="flex items-end gap-1.5">
            {canAttach && <>
              <input ref={fileRef} type="file" multiple hidden onChange={(e) => { setPending((p) => [...p, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
              <button className="icon-btn" title="إرفاق ملف" onClick={() => fileRef.current?.click()}><Paperclip size={18} /></button>
              <button className={cn("icon-btn", rec && "text-red-600 animate-pulse")} title={rec ? "إيقاف وإرسال" : "تسجيل صوتي"} onClick={toggleRec}>{rec ? <Square size={16} /> : <Mic size={18} />}</button>
            </>}
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={1} placeholder="اكتب رسالة…"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
              className="input flex-1 min-h-[40px] max-h-32 py-2 resize-none" />
            <button className="btn-primary h-10 w-10 p-0" disabled={sending || (!body.trim() && !pending.length)} onClick={() => send()}><Send size={16} /></button>
          </div>
        </div>
      ) : <p className="text-xs text-muted text-center py-2">ما عندك صلاحية الكتابة هنا</p>}
    </div>
  );
}

/* ---------------- المرفقات ---------------- */
export function TaskFiles({ task, subtasks, members, me, canAttach, canDeleteAny }: {
  task: Task; subtasks: Task[]; members: Member[]; me: string; canAttach: boolean; canDeleteAny: boolean;
}) {
  const [files, setFiles] = useState<TaskFile[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const ids = [task.id, ...subtasks.map((s) => s.id)];
  const load = () => supabase().from("task_files").select("*").in("task_id", ids).order("created_at", { ascending: false }).then(({ data }) => setFiles(data ?? []));
  useEffect(() => { load(); }, [task.id, task.file_count]); // eslint-disable-line react-hooks/exhaustive-deps
  const thumbs = useSigned(files.filter((f) => isImg(f.mime)).map((f) => f.path));

  const add = async (list: File[]) => {
    setBusy(true);
    const refs = await uploadFiles(task, list);
    await saveFileRows(task, refs, null);
    setBusy(false); load();
  };
  const del = async (f: TaskFile) => {
    if (!confirm(`حذف «${f.name}»؟`)) return;
    const { error } = await supabase().from("task_files").delete().eq("id", f.id);
    if (error) return notify(permError(error.message));
    await supabase().storage.from(BUCKET).remove([f.path]);
    setFiles((c) => c.filter((x) => x.id !== f.id));
  };

  return (
    <div className="space-y-3">
      {canAttach && (
        <div onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); add(Array.from(e.dataTransfer.files)); }}
          onClick={() => ref.current?.click()}
          className="rounded-2xl border-2 border-dashed border-line p-5 text-center text-sm text-muted cursor-pointer hover:border-brand/40 hover:text-brand transition">
          <input ref={ref} type="file" multiple hidden onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          {busy ? "يرفع…" : <><Paperclip size={18} className="inline ml-1" /> اسحب الملفات هنا أو اضغط للرفع (حتى 50 ميقا للملف)</>}
        </div>
      )}
      {!files.length && <Empty icon="📎" title="ما فيه مرفقات" hint="الملفات اللي تنرفع هنا أو في المحادثة تتجمع في هذا المكان" />}
      {files.map((f) => (
        <div key={f.id} className="group flex items-center gap-3 rounded-xl border border-line p-2.5">
          <span className="h-11 w-11 shrink-0 rounded-lg bg-ink/5 flex items-center justify-center overflow-hidden">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {isImg(f.mime) && thumbs[f.path] ? <img src={thumbs[f.path]} alt="" className="h-full w-full object-cover" /> : isImg(f.mime) ? <ImageIcon size={18} /> : <FileText size={18} className="text-brand" />}
          </span>
          <div className="flex-1 min-w-0">
            <p className="text-sm truncate">{f.name}</p>
            <p className="text-[11px] text-muted truncate">
              {memberName(members, f.uploaded_by)} · {fmtTime(f.created_at)} · {fmtSize(f.size)}
              {f.task_id !== task.id ? ` · من: ${subtasks.find((s) => s.id === f.task_id)?.title ?? "فرعية"}` : ""}{f.comment_id ? " · من المحادثة" : ""}
            </p>
          </div>
          <button className="icon-btn" title="تحميل" onClick={() => openFile(f.path, f.name)}><Download size={16} /></button>
          {(f.uploaded_by === me || canDeleteAny) && <button className="icon-btn hover:text-red-600" title="حذف" onClick={() => del(f)}><Trash2 size={15} /></button>}
        </div>
      ))}
    </div>
  );
}

/* ---------------- السجل ---------------- */
const FIELD: Record<string, string> = { deadline: "آخر مهلة", priority: "الأولوية", status: "الحالة", assignees: "المسؤولين", followers: "المتابعين", title: "العنوان", needs: "طلب" };
const STATUS: Record<string, string> = { todo: "للتنفيذ", doing: "قيد العمل", review: "ينتظر إقفال", done: "مقفلة" };
const PRI: Record<string, string> = { "0": "عادي", "1": "عادي", "2": "هام", "3": "عاجل" };
const val = (field: string, v: string | null) => !v ? "—" : field === "status" ? STATUS[v] ?? v : field === "priority" ? PRI[v] ?? v : v;

export function TaskLog({ task, members }: { task: Task; members: Member[] }) {
  const [ev, setEv] = useState<TaskEvent[]>([]);
  useEffect(() => {
    supabase().from("task_events").select("*").eq("task_id", task.id).order("created_at", { ascending: false }).limit(200).then(({ data }) => setEv(data ?? []));
  }, [task.id, task.status, task.due_date, task.priority, task.assignee_id]);
  return (
    <div className="space-y-2">
      {!ev.length && <Empty icon="🕓" title="ما فيه تغييرات" hint="أي تغيير في المسؤول أو المهلة أو الأولوية أو الحالة ينسجل هنا مع السبب" />}
      {ev.map((e) => (
        <div key={e.id} className="rounded-xl border border-line p-3 text-sm">
          <div className="flex items-center gap-2">
            <Avatar name={memberName(members, e.user_id)} size={22} />
            <span className="font-medium">{memberName(members, e.user_id)}</span>
            <span className="text-[11px] text-muted mr-auto">{fmtTime(e.created_at)}</span>
          </div>
          <p className="mt-1.5 leading-6">
            {e.field === "needs" ? "🙋 طلب رد من المتابع" : (
              <>غيّر <b>{FIELD[e.field] ?? e.field}</b>: <span className="text-muted line-through">{val(e.field, e.old_value)}</span> ← <b>{val(e.field, e.new_value)}</b></>
            )}
          </p>
          {e.reason && <p className="mt-1 text-xs bg-amber-500/10 text-amber-800 dark:text-amber-300 rounded-lg px-2 py-1">ليش: {e.reason}</p>}
        </div>
      ))}
    </div>
  );
}
