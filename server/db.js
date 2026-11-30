// SQLite database (Node's built-in node:sqlite). Every tenant record carries company_id.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const DB_FILE = path.join(DATA_DIR, 'reg.sqlite');
export const db = new DatabaseSync(DB_FILE);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS platform_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS platform_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, permissions TEXT NOT NULL DEFAULT '{}',
  is_system INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'Active'
);

CREATE TABLE IF NOT EXISTS platform_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, emp_code TEXT, email TEXT, mobile TEXT,
  designation TEXT, role_id INTEGER REFERENCES platform_roles(id), photo TEXT, address TEXT,
  status TEXT NOT NULL DEFAULT 'Active', created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, type TEXT NOT NULL,
  lead_limit INTEGER NOT NULL, employee_limit INTEGER NOT NULL, director_limit INTEGER NOT NULL,
  features TEXT NOT NULL DEFAULT '{}',          -- {"finance":true,"whatsapp":false,"exports":true}
  prices TEXT NOT NULL DEFAULT '{}',            -- {"3":5000,"6":8000,"12":12000}
  discount_pct INTEGER NOT NULL DEFAULT 0, discount_from TEXT, discount_to TEXT,
  gst_applicable INTEGER NOT NULL DEFAULT 1, status TEXT NOT NULL DEFAULT 'Draft',
  tagline TEXT, is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS companies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, owner_name TEXT, email TEXT, mobile TEXT,
  website TEXT, logo TEXT, address TEXT, city TEXT, map_url TEXT, gstin TEXT, pan TEXT, id_proof TEXT, rera TEXT,
  poc_name TEXT, poc_mobile TEXT, poc_email TEXT,
  status TEXT NOT NULL DEFAULT 'Active',        -- Active | Inactive | Suspended
  theme TEXT NOT NULL DEFAULT 'indigo',
  plan_id INTEGER REFERENCES plans(id), plan_months INTEGER, plan_start TEXT, plan_expiry TEXT,
  autopay INTEGER NOT NULL DEFAULT 0,
  settings TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS plan_changes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  from_plan_id INTEGER, to_plan_id INTEGER, old_expiry TEXT, new_expiry TEXT, reason TEXT NOT NULL,
  by_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  plan_id INTEGER REFERENCES plans(id), months INTEGER, list_price INTEGER NOT NULL DEFAULT 0,
  discount INTEGER NOT NULL DEFAULT 0, credit INTEGER NOT NULL DEFAULT 0, tax INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0, method TEXT, txn_id TEXT, status TEXT NOT NULL DEFAULT 'Pending',
  invoice_no TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, base TEXT NOT NULL,        -- admin | director | manager | tl | executive | hr
  permissions TEXT NOT NULL DEFAULT '{}', is_default INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  emp_code TEXT, name TEXT NOT NULL, mobile TEXT NOT NULL, whatsapp TEXT, email TEXT, address TEXT, dob TEXT,
  role_id INTEGER NOT NULL REFERENCES roles(id), manager_id INTEGER REFERENCES users(id),
  joining_date TEXT, status TEXT NOT NULL DEFAULT 'Active', photo TEXT,
  id_proof_type TEXT, id_proof_no TEXT, id_proof_file TEXT,
  emergency_name TEXT, emergency_relation TEXT, emergency_mobile TEXT,
  bank_name TEXT, bank_account TEXT, bank_ifsc TEXT,
  monthly_target INTEGER NOT NULL DEFAULT 0, language TEXT NOT NULL DEFAULT 'en',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_users_company ON users(company_id);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL, developer TEXT, property_types TEXT NOT NULL DEFAULT '[]', rera TEXT, possession_date TEXT,
  address TEXT, city TEXT, location TEXT, map_url TEXT, land_area TEXT, towers INTEGER, floors INTEGER, total_units INTEGER,
  plot_sizes TEXT, unit_types TEXT NOT NULL DEFAULT '[]',   -- [{"type":"2 BHK","carpet":"750","builtup":"980","price":"85 L – 1 Cr"}]
  amenities TEXT NOT NULL DEFAULT '[]', links TEXT NOT NULL DEFAULT '[]', -- [{"label":"Website","url":"..."}]
  media TEXT NOT NULL DEFAULT '[]',                         -- [{"kind":"brochure","name":"...","url":"...","shareable":true}]
  shareable TEXT NOT NULL DEFAULT '{}',                     -- field -> bool
  price_from INTEGER, price_to INTEGER, description TEXT,
  status TEXT NOT NULL DEFAULT 'Open for sale',
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  project_id INTEGER NOT NULL REFERENCES projects(id), code TEXT NOT NULL, type TEXT, area TEXT,
  price INTEGER, status TEXT NOT NULL DEFAULT 'Available'   -- Available | On hold | Booked | Sold
);

CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  name TEXT, mobile TEXT NOT NULL, whatsapp TEXT, alt_mobile TEXT, email TEXT, address TEXT, city TEXT,
  project_ids TEXT NOT NULL DEFAULT '[]', unit_type TEXT, budget_min INTEGER, budget_max INTEGER,
  location_pref TEXT, purpose TEXT, timeline TEXT, source TEXT, campaign TEXT,
  assignee_id INTEGER REFERENCES users(id), created_by INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'New', sub_status TEXT, priority TEXT NOT NULL DEFAULT 'Warm',
  next_followup TEXT, site_visit_status TEXT, site_visit_at TEXT, token_status TEXT,
  consent INTEGER NOT NULL DEFAULT 1, last_activity TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS ix_leads_company ON leads(company_id, deleted_at);
CREATE INDEX IF NOT EXISTS ix_leads_mobile ON leads(company_id, mobile);
CREATE INDEX IF NOT EXISTS ix_leads_assignee ON leads(assignee_id);

CREATE TABLE IF NOT EXISTS lead_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, lead_id INTEGER NOT NULL REFERENCES leads(id),
  from_status TEXT, to_status TEXT NOT NULL, sub_status TEXT, reason TEXT NOT NULL, proof TEXT,
  by_user_id INTEGER, by_name TEXT, impersonator_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS lead_activities (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, lead_id INTEGER NOT NULL REFERENCES leads(id),
  type TEXT NOT NULL,      -- create | call | note | visit | share | assign | followup | status | whatsapp | email | token
  text TEXT, by_user_id INTEGER, by_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL REFERENCES companies(id),
  lead_id INTEGER REFERENCES leads(id), name TEXT, mobile TEXT, email TEXT,
  project_id INTEGER REFERENCES projects(id), unit_id INTEGER REFERENCES units(id), unit_label TEXT,
  deal_value INTEGER NOT NULL DEFAULT 0, discount INTEGER NOT NULL DEFAULT 0,
  other_charges TEXT NOT NULL DEFAULT '[]',     -- [{"label":"Parking","amount":300000}]
  token_amount INTEGER NOT NULL DEFAULT 0, token_date TEXT, token_proof TEXT,
  hold_until TEXT, agreement_status TEXT NOT NULL DEFAULT 'Pending', agreement_file TEXT, registry_date TEXT,
  assignee_id INTEGER REFERENCES users(id), second_assignee_id INTEGER REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'Payment due',   -- Payment due | Fully paid | Agreement signed | Registry done | Cancelled
  financier_name TEXT, loan_sanctioned INTEGER, loan_disbursed INTEGER, loan_officer TEXT,
  cancel_reason TEXT, refund_amount INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), deleted_at TEXT
);

CREATE TABLE IF NOT EXISTS instalments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  label TEXT NOT NULL, due_date TEXT NOT NULL, amount INTEGER NOT NULL, sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, client_id INTEGER NOT NULL REFERENCES clients(id),
  instalment_id INTEGER REFERENCES instalments(id), date TEXT NOT NULL, amount INTEGER NOT NULL,
  mode TEXT, reference TEXT, proof TEXT, created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL, check_in TEXT, check_out TEXT, type TEXT NOT NULL DEFAULT 'Present',
  location TEXT, lat REAL, lng REAL, selfie TEXT, late INTEGER NOT NULL DEFAULT 0,
  marked_by INTEGER, marked_by_name TEXT, UNIQUE(user_id, date)
);

CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL, from_date TEXT NOT NULL, to_date TEXT NOT NULL, half_day INTEGER NOT NULL DEFAULT 0,
  days REAL NOT NULL DEFAULT 1, reason TEXT, attachment TEXT, status TEXT NOT NULL DEFAULT 'Pending',
  approver_id INTEGER, decided_by_name TEXT, remark TEXT, decided_at TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  date TEXT NOT NULL, category TEXT NOT NULL, amount INTEGER NOT NULL, description TEXT,
  mapped_type TEXT NOT NULL DEFAULT 'office', lead_id INTEGER, client_id INTEGER, project_id INTEGER,
  proof TEXT, status TEXT NOT NULL DEFAULT 'Submitted',   -- Draft | Submitted | Approved | Rejected | Reimbursed
  approver_id INTEGER, decided_by_name TEXT, reject_reason TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  category TEXT NOT NULL, description TEXT, amount INTEGER, attachment TEXT,
  status TEXT NOT NULL DEFAULT 'Pending', approver_id INTEGER, decided_by_name TEXT, remark TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, visitor_name TEXT NOT NULL, mobile TEXT,
  purpose TEXT, project_id INTEGER, met_with INTEGER, in_time TEXT, out_time TEXT, lead_id INTEGER,
  created_by INTEGER, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, company_id INTEGER REFERENCES companies(id),
  raised_by INTEGER, raised_by_name TEXT, category TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'Medium',
  subject TEXT NOT NULL, description TEXT, attachment TEXT, status TEXT NOT NULL DEFAULT 'New',
  assignee_id INTEGER REFERENCES platform_users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')), updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ticket_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER NOT NULL REFERENCES tickets(id),
  kind TEXT NOT NULL,     -- status | reply
  status TEXT, remark TEXT, by_name TEXT, by_side TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_type TEXT NOT NULL, user_id INTEGER NOT NULL, company_id INTEGER,
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, link TEXT, read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ix_notif_user ON notifications(user_type, user_id, read);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER, actor_type TEXT, actor_id INTEGER, actor_name TEXT,
  impersonator_id INTEGER, impersonator_name TEXT, action TEXT NOT NULL, entity TEXT, entity_id INTEGER,
  details TEXT, ip TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT, portal TEXT NOT NULL, identifier TEXT NOT NULL, code TEXT NOT NULL,
  expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, resends INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_locks (
  portal TEXT NOT NULL, identifier TEXT NOT NULL, failed INTEGER NOT NULL DEFAULT 0, locked_until INTEGER,
  PRIMARY KEY (portal, identifier)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, user_type TEXT NOT NULL, user_id INTEGER NOT NULL, company_id INTEGER,
  impersonator_id INTEGER, user_agent TEXT, ip TEXT, created_at INTEGER NOT NULL, last_seen INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS data_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, company_id INTEGER NOT NULL, kind TEXT NOT NULL, -- import | export
  module TEXT, records INTEGER, file_name TEXT, by_name TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`;
db.exec(SCHEMA);

// ---------- helpers ----------
export const all = (sql, ...p) => db.prepare(sql).all(...p);
export const get = (sql, ...p) => db.prepare(sql).get(...p);
export const run = (sql, ...p) => db.prepare(sql).run(...p);

/** Insert an object into a table; returns new id. */
export function insert(table, obj) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  const sql = `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
  const r = db.prepare(sql).run(...keys.map((k) => norm(obj[k])));
  return Number(r.lastInsertRowid);
}
/** Update columns on a row by id. */
export function update(table, id, obj) {
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`).run(...keys.map((k) => norm(obj[k])), id);
}
function norm(v) {
  if (v === null) return null;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'object') return JSON.stringify(v);
  return v;
}
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export const json = (s, fallback = null) => { try { return s == null ? fallback : JSON.parse(s); } catch { return fallback; } };

export function getSetting(key, fallback = null) {
  const r = get('SELECT value FROM platform_settings WHERE key = ?', key);
  return r ? json(r.value, fallback) : fallback;
}
export function setSetting(key, value) {
  run('INSERT INTO platform_settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
