import { describe, expect, it } from 'vitest';
import {
  activityByDay,
  hubStats,
  normalizeCenter,
  normalizeStatus,
  parseNote,
  parseNoteDate,
  recentActivity,
  statusCounts,
} from './data';

describe('parseNoteDate', () => {
  it('reads Bangla-digit dd/mm/yy stamps with a PM time', () => {
    const date = parseNoteDate('১৫/১১/২৬, ১২:৫৩ PM')!;
    expect([date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes()]).toEqual([2026, 11, 15, 12, 53]);
  });

  it('converts afternoon and midnight hours', () => {
    expect(parseNoteDate('১৬/১১/২৬, ৩:০৫ PM')!.getHours()).toBe(15);
    expect(parseNoteDate('16/11/26, 12:10 AM')!.getHours()).toBe(0);
  });

  it('rejects missing or impossible dates', () => {
    expect(parseNoteDate(undefined)).toBeNull();
    expect(parseNoteDate('soon')).toBeNull();
    expect(parseNoteDate('31/02/26, 1:00 PM')).toBeNull();
  });
});

describe('parseNote', () => {
  it('extracts the English status from a status-change note', () => {
    expect(parseNote({ date: '১৫/১১/২৬, ১২:৫৩ PM', text: 'স্ট্যাটাস পরিবর্তন: [📞 ফলোআপ (Follow Up)]' }).statusChange).toBe('Follow Up');
  });

  it('leaves ordinary notes without a status change', () => {
    const note = parseNote({ date: '১৫/১১/২৬, ১২:৫৩ PM', text: 'নম্বর বন্ধ (off)' });
    expect(note.statusChange).toBeNull();
    expect(note.dayKey).toBe('2026-11-15');
  });
});

describe('normalizeStatus', () => {
  it('maps caller-app variants onto the six statuses', () => {
    expect(normalizeStatus('FollowUp')).toBe('follow_up');
    expect(normalizeStatus('follow_up')).toBe('follow_up');
    expect(normalizeStatus('Hot')).toBe('eager');
    expect(normalizeStatus(null)).toBe('new');
    expect(normalizeStatus('something-else')).toBe('new');
  });
});

const centers = [
  normalizeCenter({ id: 'a', name: 'Alpha', district: 'Cumilla', status: 'eager', notes: [
    { date: '১৫/১১/২৬, ১:০০ PM', text: 'first' },
    { date: '১৬/১১/২৬, ২:০০ PM', text: 'second' },
  ] }),
  normalizeCenter({ id: 'b', name: 'Beta', district: 'Rajshahi', status: 'new', notes: [{ date: '১৬/১১/২৬, ৪:০০ PM', text: 'third' }] }),
  normalizeCenter({ id: 'c', name: 'Gamma', district: 'Rajshahi', status: 'new', notes: null }),
];

describe('aggregations', () => {
  it('counts statuses', () => {
    expect(statusCounts(centers)).toMatchObject({ eager: 1, new: 2, follow_up: 0 });
  });

  it('buckets notes and distinct centers per day, including empty days', () => {
    const days = activityByDay(centers, 7, new Date(2026, 10, 20));
    expect(days).toHaveLength(7);
    expect(days.map((d) => d.dayKey)).toContain('2026-11-14');
    expect(days.find((d) => d.dayKey === '2026-11-16')).toMatchObject({ notes: 2, centers: 2 });
    expect(days.find((d) => d.dayKey === '2026-11-15')).toMatchObject({ notes: 1, centers: 1 });
    expect(days.find((d) => d.dayKey === '2026-11-20')).toMatchObject({ notes: 0, centers: 0 });
  });

  it('orders recent activity newest first', () => {
    expect(recentActivity(centers, 2).map((item) => item.note.text)).toEqual(['third', 'second']);
  });

  it('shows a note saved twice only once in recent activity', () => {
    const doubled = normalizeCenter({ id: 'd', name: 'Delta', district: 'Khulna', status: 'eager', notes: [
      { date: '১৮/১১/২৬, ১:০০ PM', text: 'same' },
      { date: '১৮/১১/২৬, ১:০০ PM', text: 'same' },
      { date: '১৮/১১/২৬, ১:০৫ PM', text: 'same' },
    ] });
    expect(recentActivity([doubled], 10)).toHaveLength(2);
  });

  it('reports the share of each caller hub that has a call outcome', () => {
    const stats = hubStats(centers);
    expect(stats.find((s) => s.hub.id === 'eastern')).toMatchObject({ total: 1, called: 1, pct: 100 });
    expect(stats.find((s) => s.hub.id === 'northern')).toMatchObject({ total: 2, called: 0, pct: 0 });
    expect(stats.find((s) => s.hub.id === 'southern')).toMatchObject({ total: 0, called: 0, pct: 0 });
  });
});
