/** كل الصلاحيات المفصّلة — نفس المفاتيح اللي تتحقق منها قاعدة البيانات (has_perm) */
export const PERM_GROUPS: { title: string; icon: string; items: { k: string; l: string; hint?: string }[] }[] = [
  {
    title: "المهام", icon: "📌", items: [
      { k: "tasks.view_all", l: "يشوف كل مهام المساحة", hint: "بدونها يشوف بس المهام اللي هو معني فيها أو غير المسندة" },
      { k: "tasks.create", l: "يضيف مهام" },
      { k: "tasks.assign", l: "يسند مهام لغيره" },
      { k: "tasks.edit_people", l: "يغيّر المسؤولين والمتابعين" },
      { k: "tasks.edit_title", l: "يعدّل العنوان والوصف والقائمة" },
      { k: "tasks.edit_deadline", l: "يغيّر آخر مهلة" },
      { k: "tasks.edit_priority", l: "يغيّر الأولوية" },
      { k: "tasks.edit_status", l: "يغيّر حالة مهامه", hint: "يقدر يقول «بديت» و«خلّصت»، والإقفال للمتابع" },
      { k: "tasks.close", l: "يقفل المهام نهائيًا" },
      { k: "tasks.delete", l: "يحذف مهام غيره" },
      { k: "tasks.edit_any", l: "يعدّل حتى المهام اللي مو معني فيها", hint: "صلاحيات التعديل فوق تنطبق على كل المهام مو بس مهامه" },
    ],
  },
  {
    title: "المحادثة والمرفقات", icon: "💬", items: [
      { k: "tasks.comment", l: "يكتب في محادثة المهمة" },
      { k: "tasks.attach", l: "يرفع مرفقات" },
      { k: "tasks.delete_files", l: "يحذف مرفقات غيره" },
      { k: "chat.use", l: "يستخدم محادثة الفريق العامة" },
    ],
  },
  {
    title: "التقارير", icon: "📊", items: [
      { k: "reports.view", l: "يشوف التقرير العام وتقييم كل الموظفين", hint: "بدونها يشوف تقييمه هو بس" },
    ],
  },
  {
    title: "الأقسام", icon: "🗂️", items: [
      { k: "lists.manage", l: "يضيف ويعدّل أقسام المهام" },
      { k: "clients.manage", l: "يضيف ويعدّل العملاء" },
      { k: "hiring.manage", l: "يشوف ويدير التوظيف (المتقدمين والمقابلات)" },
      { k: "hiring.decide", l: "يسجّل قرار ما بعد المقابلة (قبول، احتياط، اعتذار…)", hint: "القرار للمدير — بدونها يشوف القرار بس" },
      { k: "hiring.delete", l: "يحذف متقدمين نهائيًا" },
      { k: "hiring.settings", l: "يعدّل إعدادات التوظيف (المدد وقوالب الرسائل)" },
      { k: "pages.view", l: "يشوف الصفحات" },
      { k: "pages.edit", l: "يكتب ويعدّل الصفحات" },
      { k: "finance.view", l: "يشوف مالية المساحة" },
      { k: "finance.edit", l: "يسجّل ويعدّل في المالية" },
    ],
  },
  {
    title: "الإدارة", icon: "🔐", items: [
      { k: "members.invite", l: "يدعو أشخاص للمساحة" },
      { k: "members.manage", l: "يشيل أعضاء من المساحة" },
      { k: "permissions.manage", l: "يعدّل الأدوار والصلاحيات", hint: "ما يقدر يعدّل صلاحياته هو ولا صلاحيات المالك" },
    ],
  },
];
export const ALL_PERMS = PERM_GROUPS.flatMap((g) => g.items.map((i) => i.k));

/** نفس منطق has_perm في قاعدة البيانات */
export function computePerm(k: string, o: { personal: boolean; role?: string; override?: Record<string, boolean>; rolePerms?: Record<string, boolean> | null }) {
  if (o.personal || o.role === "owner") return true;
  if (o.override && k in o.override) return !!o.override[k];
  if (o.rolePerms) return !!o.rolePerms[k];
  if (o.role === "editor") return k !== "members.manage" && k !== "permissions.manage";
  return ["pages.view", "chat.use", "finance.view", "tasks.comment"].includes(k);
}

/** ترجمة أخطاء قاعدة البيانات لرسائل مفهومة */
export function permError(msg: string | undefined | null) {
  if (!msg) return "صار خطأ، جرّب مرة ثانية";
  if (msg.includes("reason_required")) return "لازم تكتب سبب التغيير";
  const m = msg.match(/perm:([\w.]+)/);
  if (m) {
    const item = PERM_GROUPS.flatMap((g) => g.items).find((i) => i.k === m[1]);
    return `ما عندك صلاحية: ${item?.l ?? m[1]}`;
  }
  if (msg.includes("row-level security")) return "ما عندك صلاحية لهذي العملية";
  if (msg.includes("not_member")) return "الشخص مو عضو في المساحة";
  return msg;
}
