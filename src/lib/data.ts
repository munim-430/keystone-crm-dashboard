import type { Center, CenterNote, RawNote, Status } from './types';

export const STATUS_META: Record<Status, { label: string; tone: 'green' | 'yellow' | 'blue' | 'red'; color: string }> = {
  new: { label: 'Not called', tone: 'blue', color: 'var(--border-color)' },
  eager: { label: 'Eager', tone: 'green', color: 'var(--green)' },
  follow_up: { label: 'Follow-up', tone: 'yellow', color: 'var(--yellow)' },
  cold: { label: 'Cold', tone: 'blue', color: 'var(--azure)' },
  rejected: { label: 'Rejected', tone: 'red', color: 'var(--red)' },
  partnered: { label: 'Partnered', tone: 'green', color: 'var(--primary)' },
};

export const STATUS_ORDER: Status[] = ['eager', 'follow_up', 'cold', 'rejected', 'partnered', 'new'];

export interface Hub {
  id: string;
  name: string;
  callerPin: string;
  districts: string[];
}

export const HUBS: Hub[] = [
  {
    id: 'eastern',
    name: 'Eastern',
    callerPin: '3001',
    districts: ['Cumilla', 'Feni', 'Noakhali', 'Brahmanbaria', 'Chandpur', 'Laxmipur', 'CoxsBazar', 'Moulvibazar', 'Habiganj', 'Sunamganj', 'Kishoreganj', 'Mymensingh', 'Jamalpur', 'Sherpur', 'Netrokona'],
  },
  {
    id: 'northern',
    name: 'Northern',
    callerPin: '3002',
    districts: ['Rajshahi', 'Bogura', 'Pabna', 'Sirajganj', 'Natore', 'Naogaon', 'Joypurhat', 'Rangpur', 'Dinajpur', 'Thakurgaon', 'Nilphamari', 'Gaibandha', 'Panchagarh', 'Kurigram', 'Lalmonirhat'],
  },
  {
    id: 'southern',
    name: 'Southern',
    callerPin: '3003',
    districts: ['Khulna', 'Kushtia', 'Jashore', 'Jhenaidah', 'Bagerhat', 'Narail', 'Chuadanga', 'Satkhira', 'Magura', 'Barishal', 'Madaripur', 'Gopalganj', 'Pirojpur', 'Shariatpur', 'Bhola', 'Faridpur', 'Barguna', 'Patuakhali', 'Tangail'],
  },
];

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export function toAsciiDigits(value: string): string {
  return value.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));
}

const pad = (n: number) => String(n).padStart(2, '0');

export function dayKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// Caller notes are stamped by the caller app as "১৫/১১/২৬, ১২:৫৩ PM" (dd/mm/yy, Bangla digits).
export function parseNoteDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:,?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?)?/i.exec(toAsciiDigits(raw));
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  let hour = m[4] ? Number(m[4]) : 0;
  const minute = m[5] ? Number(m[5]) : 0;
  const meridiem = m[6]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getMonth() === month - 1 ? date : null;
}

export function parseNote(raw: RawNote): CenterNote {
  const text = (raw.text || '').trim();
  const at = parseNoteDate(raw.date);
  const change = text.includes('স্ট্যাটাস') ? /\(([A-Za-z][A-Za-z -]*)\)/.exec(text) : null;
  return {
    at,
    dayKey: at ? dayKeyOf(at) : null,
    text,
    author: raw.author?.trim() || null,
    statusChange: change ? change[1].trim() : null,
  };
}

const KNOWN_STATUS: Status[] = ['new', 'eager', 'follow_up', 'cold', 'rejected', 'partnered'];

export function normalizeStatus(raw: unknown): Status {
  const value = String(raw ?? '').toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'followup') return 'follow_up';
  if (value === 'hot') return 'eager';
  return (KNOWN_STATUS as string[]).includes(value) ? (value as Status) : 'new';
}

export function normalizeCenter(row: Record<string, unknown>): Center {
  const str = (key: string) => (row[key] == null ? '' : String(row[key]).trim());
  const notes = (Array.isArray(row.notes) ? (row.notes as RawNote[]) : []).map(parseNote);
  const stamps = notes.map((n) => n.at?.getTime() ?? 0).filter(Boolean);
  return {
    id: str('id'),
    name: str('name') || 'Unnamed center',
    district: str('district') || 'Unknown',
    phone: str('phone') || str('phone_e164'),
    carrier: str('carrier') || 'Unknown',
    url: str('url') || str('facebook_url'),
    whatsappType: str('whatsapp_type'),
    whatsappBusinessName: str('whatsapp_business_name') || str('director_name'),
    status: normalizeStatus(row.status),
    priority: str('priority') || 'Medium',
    assignedCallerPin: str('assigned_caller_pin') || null,
    notes,
    lastNoteAt: stamps.length ? new Date(Math.max(...stamps)) : null,
    updatedAt: str('updated_at'),
  };
}

export function countBy<T>(items: T[], keyOf: (item: T) => string): Array<[string, number]> {
  const map = new Map<string, number>();
  for (const item of items) {
    const key = keyOf(item);
    map.set(key, (map.get(key) ?? 0) + 1);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export function statusCounts(centers: Center[]): Record<Status, number> {
  const out: Record<Status, number> = { new: 0, eager: 0, follow_up: 0, cold: 0, rejected: 0, partnered: 0 };
  for (const c of centers) out[c.status] += 1;
  return out;
}

export interface DayActivity {
  dayKey: string;
  label: string;
  notes: number;
  centers: number;
}

export function activityByDay(centers: Center[], days: number, today: Date): DayActivity[] {
  const notesPerDay = new Map<string, number>();
  const centersPerDay = new Map<string, Set<string>>();
  for (const center of centers) {
    for (const note of center.notes) {
      if (!note.dayKey) continue;
      notesPerDay.set(note.dayKey, (notesPerDay.get(note.dayKey) ?? 0) + 1);
      if (!centersPerDay.has(note.dayKey)) centersPerDay.set(note.dayKey, new Set());
      centersPerDay.get(note.dayKey)!.add(center.id);
    }
  }
  const out: DayActivity[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const key = dayKeyOf(date);
    out.push({
      dayKey: key,
      label: days <= 7
        ? date.toLocaleDateString('en-GB', { weekday: 'short' })
        : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }),
      notes: notesPerDay.get(key) ?? 0,
      centers: centersPerDay.get(key)?.size ?? 0,
    });
  }
  return out;
}

export interface ActivityItem {
  center: Center;
  note: CenterNote;
}

// Latest dated notes, newest first. The caller app sometimes saves the same note twice;
// an exact repeat (same center, minute and text) is shown once.
export function recentActivity(centers: Center[], limit: number): ActivityItem[] {
  const items: ActivityItem[] = [];
  for (const center of centers) {
    const seen = new Set<string>();
    for (const note of center.notes) {
      if (!note.at) continue;
      const key = `${note.at.getTime()}|${note.text}`;
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ center, note });
    }
  }
  items.sort((a, b) => b.note.at!.getTime() - a.note.at!.getTime() || a.center.id.localeCompare(b.center.id));
  return items.slice(0, limit);
}

export interface HubStat {
  hub: Hub;
  total: number;
  called: number;
  pct: number;
}

// "Called" means the center has a call outcome, i.e. its status is no longer "new".
export const isCalled = (center: Center) => center.status !== 'new';

export function hubStats(centers: Center[]): HubStat[] {
  return HUBS.map((hub) => {
    const inHub = centers.filter((c) => hub.districts.includes(c.district));
    const called = inHub.filter(isCalled).length;
    return { hub, total: inHub.length, called, pct: inHub.length ? Math.round((called / inHub.length) * 100) : 0 };
  });
}

export function byLatestNote(a: Center, b: Center): number {
  return (b.lastNoteAt?.getTime() ?? 0) - (a.lastNoteAt?.getTime() ?? 0) || a.id.localeCompare(b.id);
}

export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] ?? '?') + (words[1]?.[0] ?? '')).toUpperCase();
}

export function percent(part: number, whole: number): number {
  return whole ? Math.round((part / whole) * 1000) / 10 : 0;
}

export function timeAgo(date: Date, now: Date): string {
  const minutes = Math.max(0, Math.round((now.getTime() - date.getTime()) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function shortDate(date: Date | null): string {
  return date ? date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }) : '—';
}
