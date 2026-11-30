// Company lookups (employees, projects, roles, master lists from Settings) loaded once per session.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { get } from './api';
import { useAuth } from './auth';

export type Employee = { id: number; name: string; mobile: string; emp_code: string; manager_id: number | null; status: string; photo?: string | null; role: string; base: string };
export type CompanySettings = {
  leadStatuses: { name: string; color: string; proofRequired: boolean; closes: boolean }[];
  leadSubStatuses: string[]; clientStatuses: string[]; projectStatuses: string[]; propertyTypes: string[];
  sources: string[]; unitTypes: string[]; expenseCategories: { name: string; proofRequired: boolean }[]; amenities: string[];
  requestCategories: string[]; attendanceTypes: string[]; attendancePolicy: any; leaveTypes: { name: string; quota: number }[];
  holidays: { date: string; name: string }[]; weekOffs: string[]; links: { label: string; url: string }[];
  financeAccess: { roles: string[]; edit: string[]; share: string[] }; notificationControl: Record<string, Record<string, boolean>>;
  reminderDays: any; backup: any; security: any; hideAssigneeFor: string[]; messageTemplates: Record<string, string>;
};
export type Meta = {
  settings: CompanySettings; employees: Employee[]; projects: { id: number; name: string; status: string; city: string; rera: string }[];
  roles: { id: number; name: string; base: string; status: string }[]; baseRoles: Record<string, string>; assignable: number[];
};
type Ctx = { meta: Meta | null; reloadMeta: () => Promise<void> };
const MetaCtx = createContext<Ctx>({ meta: null, reloadMeta: async () => {} });

export function MetaProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [meta, setMeta] = useState<Meta | null>(null);
  const reloadMeta = useCallback(async () => {
    if (user?.type !== 'company') { setMeta(null); return; }
    try { setMeta(await get<Meta>('/meta/company')); } catch { /* shell shows errors elsewhere */ }
  }, [user?.type, user?.id]);
  useEffect(() => { reloadMeta(); }, [reloadMeta]);
  return <MetaCtx.Provider value={{ meta, reloadMeta }}>{children}</MetaCtx.Provider>;
}
export const useMeta = () => useContext(MetaCtx);

/** Pill colour for any status label used across modules. */
export function statusColor(status?: string | null, settings?: CompanySettings | null): string {
  if (!status) return 'gray';
  const custom = settings?.leadStatuses?.find((s) => s.name === status)?.color;
  if (custom) return custom;
  const map: Record<string, string> = {
    New: 'blue', Contacted: 'violet', Interested: 'purple', 'Site visit scheduled': 'amber', 'Site visit done': 'orange', Negotiation: 'purple',
    'Token received': 'green', Lost: 'red', Hot: 'red', Warm: 'amber', Cold: 'blue',
    Paid: 'green', Due: 'amber', Overdue: 'red', 'Partly paid': 'amber', Upcoming: 'gray', Present: 'green', Absent: 'red', 'On leave': 'purple', 'Half day': 'amber', 'Week off': 'gray', Holiday: 'sky',
    Live: 'green', 'On hold': 'amber', Stopped: 'gray', Draft: 'gray', Active: 'green', Inactive: 'gray', Suspended: 'red', Deleted: 'red',
    Success: 'green', Verified: 'green', Failed: 'red', Pending: 'amber', Refunded: 'gray', Approved: 'green', Rejected: 'red', Submitted: 'blue', Reimbursed: 'violet', Completed: 'green',
    Open: 'violet', 'In progress': 'amber', Noted: 'sky', Fixed: 'green', Closed: 'gray',
    Critical: 'red', High: 'orange', Medium: 'amber', Low: 'gray',
    'Payment due': 'amber', 'Fully paid': 'green', 'Agreement signed': 'violet', 'Registry done': 'indigo', Cancelled: 'red',
    'Open for sale': 'green', 'Pre-launch': 'violet', 'Fully sold': 'indigo', Available: 'green', Booked: 'violet', Sold: 'indigo',
    Scheduled: 'amber', Done: 'green', 'On the way': 'sky', Signed: 'green', grace: 'amber', expired: 'red', active: 'green',
  };
  return map[status] || 'gray';
}
