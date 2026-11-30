export type Role = "owner" | "editor" | "viewer";

export type Workspace = {
  id: string; name: string; icon: string; color: string;
  is_personal: boolean; kind: "life" | "work"; owner_id: string; created_at: string;
  role?: Role;
};

export type Profile = {
  id: string; email: string | null; full_name: string | null;
  city: string; quran_daily_goal: number; currency: string;
  save_fixed_pct?: number; save_var_pct?: number;
  notify_email?: boolean;
  can_create_spaces?: boolean;
};

export type Member = { workspace_id: string; user_id: string; role: Role; role_id?: string | null; perms?: Record<string, boolean>; title?: string | null; profile?: Profile };
export type WsRole = { id: string; workspace_id: string; name: string; color: string; perms: Record<string, boolean>; is_default: boolean; position: number };
export type TaskPerson = { task_id: string; user_id: string; kind: "assignee" | "follower"; workspace_id: string; added_at: string };
export type TaskComment = { id: string; task_id: string; workspace_id: string; user_id: string; body: string; files: FileRef[]; created_at: string; edited_at: string | null };
export type FileRef = { path: string; name: string; size: number; mime: string | null };
export type TaskFile = FileRef & { id: string; task_id: string; workspace_id: string; comment_id: string | null; uploaded_by: string | null; created_at: string };
export type TaskEvent = { id: string; task_id: string; user_id: string | null; field: string; old_value: string | null; new_value: string | null; reason: string | null; created_at: string };

export type Invite = {
  id: string; workspace_id: string; email: string; role: Role; role_id?: string | null;
  status: "pending" | "accepted" | "declined"; created_at: string;
  workspace?: Pick<Workspace, "name" | "icon">;
};

export type Client = { id: string; workspace_id: string; name: string; parent_id: string | null; color: string; position: number; archived: boolean };

export type TaskList = { id: string; workspace_id: string; name: string; color: string; position: number };

export type Area = "life" | "work" | "faith" | "finance" | "study" | "health";
export type Recurrence = "none" | "daily" | "weekdays" | "weekly" | "monthly" | "yearly";

export type Task = {
  id: string; workspace_id: string; list_id: string | null; parent_id: string | null;
  title: string; notes: string | null; status: "todo" | "doing" | "review" | "done";
  priority: number; area: Area; due_date: string | null; due_time: string | null;
  recurrence: Recurrence; assignee_id: string | null; position: number;
  completed_at: string | null; created_by: string | null; created_at: string;
  kind?: "task" | "meeting"; location?: string | null; end_time?: string | null; remind_before?: number | null;
  parent_title?: string | null; comment_count?: number; file_count?: number; last_comment_at?: string | null;
  replied_at?: string | null; needs_follower?: boolean; change_reason?: string | null;
  client_id?: string | null; delivered_at?: string | null; approved_by?: string | null;
};

export type Attendee = { task_id: string; user_id: string; workspace_id: string; response: "invited" | "yes" | "no" | "maybe" };
export type Message = {
  id: string; workspace_id: string; user_id: string; body: string; task_id: string | null;
  reply_to: string | null; mentions: string[]; edited_at: string | null; created_at: string;
};

export type BlockType = "p" | "h1" | "h2" | "h3" | "todo" | "bullet" | "number" | "quote" | "callout" | "divider";
export type Block = { id: string; type: BlockType; text: string; checked?: boolean };

export type Page = {
  id: string; workspace_id: string; parent_id: string | null; title: string; icon: string;
  content: Block[]; is_favorite: boolean; position: number; updated_at: string;
};

export type PrayerKey = "fajr" | "dhuhr" | "asr" | "maghrib" | "isha";
export type PrayerStatus = "jamaah" | "ontime" | "late" | "missed";
export type PrayerLog = { date: string; prayer: PrayerKey; status: PrayerStatus; sunnah: boolean };

export type Habit = { id: string; name: string; icon: string; category: string; target: number; active: boolean; position: number };
export type HabitLog = { habit_id: string; date: string; count: number };

export type Category = { id: string; name: string; type: "expense" | "income"; icon: string; color: string; monthly_budget: number | null; kind?: "normal" | "debt" };
export type Transaction = {
  id: string; date: string; amount: number; type: "expense" | "income" | "transfer"; category_id: string | null; note: string | null;
  account_id?: string | null; to_account_id?: string | null; created_at?: string;
  nature?: "custody" | null; income_id?: string | null;
};
export type Wallet = {
  id: string; workspace_id: string; name: string; icon: string; color: string; note: string | null;
  monthly_amount: number | null; monthly_day: number | null; archived: boolean; position: number;
  kind: "mine" | "custody" | "savings"; owner_name: string | null;
};
export type Income = {
  id: string; workspace_id: string; name: string; icon: string; amount: number; min_amount: number | null;
  day: number | null; variable: boolean; account_id: string | null; category_id: string | null; active: boolean; position: number;
};
export type AccountType = "bank" | "cash" | "card" | "savings" | "ewallet";
export type Account = {
  id: string; workspace_id: string; wallet_id: string; name: string; type: AccountType;
  opening_balance: number; is_default: boolean; position: number; balance?: number;
};
export type Obligation = {
  id: string; name: string; kind: "bill" | "installment" | "debt_owed" | "debt_lent";
  amount: number; total_amount: number | null; paid_amount: number; due_day: number | null;
  due_date: string | null; counterparty: string | null; active: boolean;
};
export type Goal = { id: string; name: string; icon: string; target: number; saved: number; deadline: string | null; monthly?: number | null; note?: string | null; priority?: number };
