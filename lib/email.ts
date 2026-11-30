// إرسال الإيميلات عبر Resend (بدون مكتبات). المفتاح في RESEND_API_KEY والمرسل في EMAIL_FROM
const PRI = ["عادي", "عادي", "هام", "عاجل"];
const PRI_COLOR = ["#64748b", "#64748b", "#f59e0b", "#ef4444"];

export const emailReady = () => !!process.env.RESEND_API_KEY;

export async function sendEmail(to: string, subject: string, html: string) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.EMAIL_FROM || "نظام <onboarding@resend.dev>", to: [to], subject, html }),
  });
  return res.ok;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const fmtDate = (d: string | null) => d ? new Intl.DateTimeFormat("ar-SA-u-ca-gregory-nu-latn", { weekday: "long", day: "numeric", month: "long" }).format(new Date(d + "T12:00:00")) : "بدون مهلة";

function shell(title: string, body: string, site: string) {
  return `<!doctype html><html dir="rtl" lang="ar"><body style="margin:0;background:#f4f4f5;font-family:Tahoma,Arial,sans-serif">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px">
    <div style="background:#0f766e;color:#fff;border-radius:16px 16px 0 0;padding:18px 22px;font-size:18px;font-weight:bold">${title}</div>
    <div style="background:#fff;border-radius:0 0 16px 16px;padding:20px 22px;color:#18181b;font-size:14px;line-height:1.8">${body}
      <p style="margin-top:22px"><a href="${site}/tasks" style="background:#0f766e;color:#fff;text-decoration:none;padding:10px 18px;border-radius:10px;display:inline-block">افتح نظام</a></p>
    </div>
    <p style="color:#a1a1aa;font-size:11px;text-align:center;margin-top:14px">توقف هالإيميلات من «المساحات ← الإشعارات والتذكير» في نظام</p>
  </div></body></html>`;
}

export type AssignedMail = { to: string; name: string; actor: string; task_id: string; title: string; ws: string; due: string | null; time: string | null; priority: number; notes: string; followers: string | null };
export function assignedEmail(m: AssignedMail, site: string) {
  const subject = `📌 مهمة جديدة لك: ${m.title}`;
  const body = `<p>هلا ${esc(m.name)} 👋</p>
    <p><b>${esc(m.actor)}</b> أسند لك مهمة في ${esc(m.ws)}:</p>
    <div style="border:1px solid #e4e4e7;border-radius:12px;padding:14px 16px;margin:12px 0">
      <p style="margin:0 0 6px;font-size:16px;font-weight:bold">${esc(m.title)}</p>
      <p style="margin:0;color:#52525b">⏰ آخر مهلة: <b>${fmtDate(m.due)}${m.time ? ` ${esc(m.time)}` : ""}</b></p>
      <p style="margin:0;color:#52525b">الأولوية: <b style="color:${PRI_COLOR[m.priority] ?? "#64748b"}">${PRI[m.priority] ?? "عادي"}</b>${m.followers ? ` · المتابع: ${esc(m.followers)}` : ""}</p>
      ${m.notes ? `<p style="margin:8px 0 0;color:#3f3f46;white-space:pre-wrap">${esc(m.notes)}</p>` : ""}
    </div>
    <p><a href="${site}/tasks?open=${m.task_id}" style="color:#0f766e">افتح المهمة مباشرة ←</a></p>`;
  return { subject, html: shell("مهمة جديدة", body, site) };
}

export type DigestTask = { id: string; title: string; ws: string; due: string | null; priority: number; late: number; new: boolean; status: string };
export function digestEmail(name: string, tasks: DigestTask[], site: string) {
  const exceeded = tasks.filter((t) => t.late > 10), late = tasks.filter((t) => t.late > 0 && t.late <= 10);
  const fresh = tasks.filter((t) => t.new && t.late === 0), soon = tasks.filter((t) => !t.new && t.late === 0);
  const row = (t: DigestTask) => `<tr><td style="padding:8px 0;border-bottom:1px solid #f4f4f5">
      <a href="${site}/tasks?open=${t.id}" style="color:#18181b;text-decoration:none;font-weight:bold">${esc(t.title)}</a>
      ${t.priority >= 2 ? ` <span style="color:${PRI_COLOR[t.priority]};font-size:12px">● ${PRI[t.priority]}</span>` : ""}
      <div style="color:#71717a;font-size:12px">${esc(t.ws)} · ${t.late > 0 ? `<span style="color:#dc2626">متأخرة ${t.late} يوم</span>` : `المهلة: ${fmtDate(t.due)}`}</div></td></tr>`;
  const sec = (title: string, list: DigestTask[], color: string) => list.length
    ? `<h3 style="margin:18px 0 4px;font-size:15px;color:${color}">${title} (${list.length})</h3><table style="width:100%;border-collapse:collapse">${list.map(row).join("")}</table>` : "";
  const parts = [exceeded.length && `${exceeded.length} متجاوزة`, late.length && `${late.length} متأخرة`, fresh.length && `${fresh.length} جديدة`].filter(Boolean);
  const subject = `☀️ مهامك اليوم${parts.length ? ` — ${parts.join("، ")}` : ""}`;
  const body = `<p>صباح الخير ${esc(name)} ☀️</p><p>هذا ملخص مهامك:</p>
    ${sec("⛔ متجاوزة (أكثر من 10 أيام)", exceeded, "#b91c1c")}${sec("⏰ متأخرة", late, "#dc2626")}${sec("🆕 جديدة لك", fresh, "#0f766e")}${sec("📅 مهلتها اليوم أو بكرة", soon, "#b45309")}`;
  return { subject, html: shell("ملخص الصباح", body, site) };
}
