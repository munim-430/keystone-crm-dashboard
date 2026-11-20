import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CenterModal } from '../components/CenterModal';
import { Refresh } from '../components/icons';
import { PageState } from '../components/PageState';
import { countBy, isCalled, shortDate, STATUS_META, toAsciiDigits } from '../lib/data';
import { useData } from '../lib/store';
import type { Center, Status } from '../lib/types';

const PAGE_LENGTH = 25;

type Filter = Status | 'called' | 'all';

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'called', label: 'Called' },
  { id: 'eager', label: 'Eager' },
  { id: 'follow_up', label: 'Follow-up' },
  { id: 'cold', label: 'Cold' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'new', label: 'Not called' },
];

const FILTER_TITLES: Record<Filter, string> = {
  all: 'All centers',
  called: 'Called centers',
  eager: 'Eager centers',
  follow_up: 'Follow-up centers',
  cold: 'Cold centers',
  rejected: 'Rejected centers',
  partnered: 'Partnered centers',
  new: 'Centers not called yet',
};

interface Column {
  key: string;
  title: string;
  numeric?: boolean;
  value: (center: Center) => string | number;
}

const COLUMNS: Column[] = [
  { key: 'id', title: 'ID', value: (c) => c.id },
  { key: 'name', title: 'Center', value: (c) => c.name.toLowerCase() },
  { key: 'district', title: 'District', value: (c) => c.district },
  { key: 'phone', title: 'Phone', value: (c) => c.phone },
  { key: 'carrier', title: 'Carrier', value: (c) => c.carrier },
  { key: 'priority', title: 'Priority', value: (c) => (c.priority === 'High' ? 0 : 1) },
  { key: 'status', title: 'Status', value: (c) => STATUS_META[c.status].label },
  { key: 'notes', title: 'Notes', numeric: true, value: (c) => c.notes.length },
  { key: 'last', title: 'Last note', value: (c) => c.lastNoteAt?.getTime() ?? 0 },
];

function matches(center: Center, query: string): boolean {
  if (!query) return true;
  const haystack = [center.id, center.name, center.district, center.phone, center.carrier, center.whatsappBusinessName, STATUS_META[center.status].label]
    .join(' ')
    .toLowerCase();
  return toAsciiDigits(query.toLowerCase()).split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

function csvCell(value: string | number): string {
  const text = String(value);
  const guarded = /^[=@]/.test(text) ? `'${text}` : text;
  return /[",\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

function exportCsv(rows: Center[], name: string) {
  const header = ['ID', 'Center', 'District', 'Phone', 'Carrier', 'WhatsApp type', 'WhatsApp name', 'Priority', 'Status', 'Notes', 'Last note', 'Facebook'];
  const lines = rows.map((c) => [
    c.id, c.name, c.district, c.phone, c.carrier, c.whatsappType, c.whatsappBusinessName, c.priority,
    STATUS_META[c.status].label, c.notes.length, c.lastNoteAt ? c.lastNoteAt.toISOString().slice(0, 10) : '', c.url,
  ].map(csvCell).join(','));
  const blob = new Blob([`\uFEFF${[header.join(','), ...lines].join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `keystone-centers-${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

function pageWindow(page: number, pages: number): Array<number | 'gap'> {
  if (pages <= 7) return Array.from({ length: pages }, (_, index) => index);
  const out: Array<number | 'gap'> = [0];
  const start = Math.max(1, Math.min(page - 1, pages - 5));
  const end = Math.min(pages - 2, Math.max(page + 1, 4));
  if (start > 1) out.push('gap');
  for (let index = start; index <= end; index += 1) out.push(index);
  if (end < pages - 2) out.push('gap');
  out.push(pages - 1);
  return out;
}

export function centersBreadcrumb(params: URLSearchParams): string[] {
  const filter = (params.get('status') as Filter | null) ?? 'all';
  const label = FILTERS.find((f) => f.id === filter)?.label;
  return filter === 'all' || !label ? ['Home', 'Centers'] : ['Home', 'Centers', label];
}

export function Centers() {
  const { snapshot, loading, error, refresh } = useData();
  const [params, setParams] = useSearchParams();
  const rawFilter = params.get('status') as Filter | null;
  const filter: Filter = rawFilter && rawFilter in FILTER_TITLES ? rawFilter : 'all';
  const district = params.get('district') ?? '';
  const urlQuery = params.get('q') ?? '';
  const openId = params.get('open');
  const [search, setSearch] = useState(urlQuery);
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [page, setPage] = useState(0);

  useEffect(() => { setSearch(urlQuery); }, [urlQuery]);
  useEffect(() => { setPage(0); }, [filter, district, search, sort]);

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    setParams(next, { replace: true });
  };

  const centers = snapshot?.centers ?? [];
  const districts = useMemo(() => countBy(centers, (c) => c.district).map(([name]) => name).sort(), [centers]);

  const rows = useMemo(() => {
    const filtered = centers.filter((c) => {
      if (filter === 'called' ? !isCalled(c) : filter !== 'all' && c.status !== filter) return false;
      if (district && c.district !== district) return false;
      return matches(c, search.trim());
    });
    const column = sort ? COLUMNS.find((col) => col.key === sort.key) : null;
    if (!column || !sort) return filtered;
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const av = column.value(a);
      const bv = column.value(b);
      const order = typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv), 'en', { numeric: true });
      return order * factor || a.id.localeCompare(b.id);
    });
  }, [centers, filter, district, search, sort]);

  if (!snapshot) {
    return <PageState pretitle="Centers" title={FILTER_TITLES[filter]} loading={loading} error={error} onRetry={refresh} />;
  }

  const pages = Math.max(1, Math.ceil(rows.length / PAGE_LENGTH));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE_LENGTH, current * PAGE_LENGTH + PAGE_LENGTH);
  const first = rows.length ? current * PAGE_LENGTH + 1 : 0;
  const last = current * PAGE_LENGTH + visible.length;
  const opened = openId ? centers.find((c) => c.id === openId) : undefined;

  const onSort = (key: string) => setSort((prev) => (prev?.key !== key ? { key, dir: 'asc' } : prev.dir === 'asc' ? { key, dir: 'desc' } : null));
  const pagingButton = (label: string, target: number, disabled: boolean, name: string, aria: string) => (
    <button
      className={`dt-paging-button ${name}${disabled ? ' disabled' : ''}`}
      type="button"
      aria-label={aria}
      aria-disabled={disabled}
      tabIndex={disabled ? -1 : 0}
      onClick={() => { if (!disabled) setPage(target); }}
    >
      {label}
    </button>
  );

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Centers</div>
            <h1 className="page-title">{FILTER_TITLES[filter]}{district ? ` — ${district}` : ''}</h1>
          </div>
          <div className="page-actions">
            <button className="btn btn-outline" type="button" onClick={() => void refresh()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn btn-primary" type="button" onClick={() => exportCsv(rows, district || filter)} disabled={!rows.length}>Export CSV</button>
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded data.</div> : null}

      <div className="card">
        <div className="card-header">
          <div>
            <div className="card-title">Centers</div>
            <div className="card-subtitle">Live from Supabase, read-only. Click a row for its call notes.</div>
          </div>
          <div className="chart-tabs" role="tablist" aria-label="Filter by status">
            {FILTERS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={item.id === filter}
                className={`chart-tab${item.id === filter ? ' active' : ''}`}
                onClick={() => update({ status: item.id === 'all' ? null : item.id, open: null })}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="dt-container">
          <div className="dt-layout-row">
            <div className="dt-layout-cell dt-layout-start">
              <select className="form-control dt-district" aria-label="Filter by district" value={district} onChange={(event) => update({ district: event.target.value || null })}>
                <option value="">All districts</option>
                {districts.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div className="dt-layout-cell dt-layout-end">
              <div className="dt-search">
                <input
                  type="search"
                  className="dt-input"
                  autoComplete="off"
                  placeholder="Search…"
                  aria-label="Search table"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>
            </div>
          </div>
          <div className="dt-layout-row dt-layout-table">
            <div className="dt-layout-cell dt-layout-full table-responsive">
              <table className="table dataTable" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    {COLUMNS.map((column) => {
                      const active = sort?.key === column.key ? sort.dir : null;
                      return (
                        <th
                          key={column.key}
                          className={`dt-orderable-asc dt-orderable-desc${column.numeric ? ' dt-type-numeric' : ''}${active ? ` dt-ordering-${active}` : ''}`}
                          aria-sort={active === 'asc' ? 'ascending' : active === 'desc' ? 'descending' : undefined}
                          onClick={() => onSort(column.key)}
                        >
                          <div className="dt-column-header">
                            <div className="dt-column-title">{column.title}</div>
                            <div
                              className="dt-column-order"
                              role="button"
                              tabIndex={0}
                              aria-label={`${column.title}: Activate to sort`}
                              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSort(column.key); } }}
                            />
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {visible.map((center) => {
                    const status = STATUS_META[center.status];
                    return (
                      <tr key={center.id} className="row-link" onClick={() => update({ open: center.id })}>
                        <td className="cell-mono">#{center.id.replace(/^center-/, '')}</td>
                        <td className="cell-strong cell-clip" title={center.name}>{center.name}</td>
                        <td>{center.district}</td>
                        <td className="cell-mono">{center.phone}</td>
                        <td>{center.carrier}</td>
                        <td>{center.priority}</td>
                        <td><span className={`status status-${status.tone}`}>{status.label}</span></td>
                        <td className="dt-type-numeric">{center.notes.length}</td>
                        <td>{shortDate(center.lastNoteAt)}</td>
                      </tr>
                    );
                  })}
                  {!visible.length ? <tr><td className="dt-empty" colSpan={COLUMNS.length}>No matching centers found</td></tr> : null}
                </tbody>
              </table>
            </div>
          </div>
          <div className="dt-layout-row">
            <div className="dt-layout-cell dt-layout-start">
              <div className="dt-info" aria-live="polite" role="status">
                Showing {first}–{last} of {rows.length}{rows.length !== centers.length ? ` (filtered from ${centers.length})` : ''}
              </div>
            </div>
            <div className="dt-layout-cell dt-layout-end">
              <div className="dt-paging">
                <nav aria-label="pagination">
                  {pagingButton('«', 0, current === 0, 'first', 'First')}
                  {pagingButton('←', current - 1, current === 0, 'previous', 'Previous')}
                  {pageWindow(current, pages).map((item, index) =>
                    item === 'gap' ? (
                      <span className="ellipsis" key={`gap-${index}`}>…</span>
                    ) : (
                      <button
                        key={item}
                        className={`dt-paging-button${item === current ? ' current' : ''}`}
                        type="button"
                        aria-current={item === current ? 'page' : undefined}
                        onClick={() => setPage(item)}
                      >
                        {item + 1}
                      </button>
                    ),
                  )}
                  {pagingButton('→', current + 1, current >= pages - 1, 'next', 'Next')}
                  {pagingButton('»', pages - 1, current >= pages - 1, 'last', 'Last')}
                </nav>
              </div>
            </div>
          </div>
        </div>
      </div>

      {opened ? <CenterModal center={opened} onClose={() => update({ open: null })} /> : null}
    </div>
  );
}
