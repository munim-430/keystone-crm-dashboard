import { useMemo, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { baseOption, EChart, echarts, type ChartTokens } from '../components/EChart';
import { Clock, Flame, Minus, Phone, Plus, Pulse, Refresh, Snow, Users } from '../components/icons';
import { PageState } from '../components/PageState';
import {
  activityByDay,
  byLatestNote,
  countBy,
  hubStats,
  initials,
  percent,
  recentActivity,
  shortDate,
  STATUS_META,
  statusCounts,
  timeAgo,
} from '../lib/data';
import { useData } from '../lib/store';
import type { Center, TableCounts } from '../lib/types';

const RANGES = [7, 30, 90] as const;
const AVATAR_GRADIENTS = [
  'linear-gradient(135deg,var(--primary),var(--primary-dk))',
  'linear-gradient(135deg,var(--blue),#0550a0)',
  'linear-gradient(135deg,var(--green),#1a8a32)',
  'linear-gradient(135deg,var(--yellow),#c97f00)',
  'linear-gradient(135deg,var(--purple),#8a2da0)',
  'linear-gradient(135deg,var(--red),#a82b2b)',
];
const CELL_COLORS = ['var(--primary)', 'var(--azure)', 'var(--purple)', 'var(--yellow)', 'var(--red)'];
const CARRIER_COLORS: Array<keyof ChartTokens | string> = ['primary', 'azure', 'yellow', 'purple', 'red'];
const CARRIER_CSS = ['var(--primary)', 'var(--azure)', 'var(--yellow)', 'var(--purple)', 'var(--red)'];
const HUB_COLORS = ['var(--primary)', 'var(--azure)', 'var(--yellow)'];

const fmt = (value: number) => value.toLocaleString('en-US');

function sparkHeights(values: number[]): number[] {
  const max = Math.max(...values, 1);
  return values.map((value) => Math.max(8, Math.round((value / max) * 100)));
}

interface StatCardProps {
  tone: 'teal' | 'blue' | 'yellow' | 'green' | 'red' | 'purple';
  icon: ReactNode;
  label: string;
  value: string;
  chip?: string;
  subtext: string;
  spark?: number[];
  progress?: number;
  to: string;
}

function StatCard({ tone, icon, label, value, chip, subtext, spark, progress, to }: StatCardProps) {
  const navigate = useNavigate();
  const color = tone === 'teal' ? 'var(--primary)' : `var(--${tone})`;
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      navigate(to);
    }
  };
  return (
    <div className="card card-link" role="link" tabIndex={0} onClick={() => navigate(to)} onKeyDown={onKey} aria-label={`${label}: ${value}. Open filtered centers.`}>
      <div className="stat">
        <div className={`stat-icon ${tone}`}>{icon}</div>
        <div className="stat-content">
          <div className="stat-label">{label}</div>
          <div className="stat-value-row">
            <span className="stat-value">{value}</span>
            {chip ? <span className="stat-change">{chip}</span> : null}
          </div>
          <div className="stat-subtext">{subtext}</div>
        </div>
        {spark ? (
          <div className="stat-spark" aria-hidden="true">
            {sparkHeights(spark).map((height, index) => (
              <div key={index} className="bar" style={{ height: `${height}%`, background: tone === 'teal' ? undefined : color }} />
            ))}
          </div>
        ) : null}
      </div>
      {progress !== undefined ? (
        <div style={{ padding: '0 16px 12px' }}>
          <div className="progress-thin"><div className="bar" style={{ width: `${Math.min(100, progress)}%`, background: color }} /></div>
        </div>
      ) : null}
    </div>
  );
}

function feedLabel(count: number | null): string {
  if (count === null) return 'Unavailable';
  return count === 0 ? 'No data yet' : `${fmt(count)} rows`;
}

function DataFeeds({ counts }: { counts: TableCounts }) {
  const rows: Array<[string, string, number | null]> = [
    ['Call logs', 'Filled when callers log calls', counts.callLogs],
    ['Proposal review queue', 'Eager centers awaiting approval', counts.reviewQueue],
    ['Students', 'Referred student files', counts.students],
  ];
  return (
    <div className="card">
      <div className="card-header"><div className="card-title">Data Feeds</div></div>
      <div className="card-body" style={{ padding: '6px 16px' }}>
        {rows.map(([label, desc, count]) => (
          <div className="toggle-row" key={label}>
            <div><div className="label">{label}</div><div className="desc">{desc}</div></div>
            <span className={`status ${count ? 'status-green' : 'status-yellow'}`}>{feedLabel(count)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Dashboard() {
  const { snapshot, loading, error, refresh } = useData();
  const navigate = useNavigate();
  const [range, setRange] = useState<(typeof RANGES)[number]>(7);
  const [activityOpen, setActivityOpen] = useState(true);

  const view = useMemo(() => {
    if (!snapshot) return null;
    const { centers } = snapshot;
    const now = snapshot.fetchedAt;
    const counts = statusCounts(centers);
    const total = centers.length;
    const called = total - counts.new;
    const districts = countBy(centers, (c) => c.district);
    const topDistricts = districts.slice(0, 10).map(([name]) => name);
    const notCalledByDistrict = topDistricts.map((name) => centers.filter((c) => c.district === name && c.status === 'new').length);
    const totalNotes = centers.reduce((sum, c) => sum + c.notes.length, 0);
    const carriers = countBy(centers, (c) => c.carrier).slice(0, 5);
    return {
      now,
      counts,
      total,
      called,
      districts,
      districtSpark: districts.slice(0, 10).map(([, count]) => count),
      notCalledByDistrict,
      totalNotes,
      notesSpark: activityByDay(centers, 10, now).map((day) => day.notes),
      activity: recentActivity(centers, 6),
      eager: centers.filter((c) => c.status === 'eager').sort(byLatestNote),
      followUps: centers.filter((c) => c.status === 'follow_up').sort(byLatestNote),
      carriers,
      hubs: hubStats(centers).map((stat, index) => ({ name: stat.hub.name, called: stat.called, total: stat.total, pct: stat.pct, color: HUB_COLORS[index] })),
    };
  }, [snapshot]);

  const series = useMemo(() => (snapshot ? activityByDay(snapshot.centers, range, snapshot.fetchedAt) : []), [snapshot, range]);

  if (!snapshot || !view) {
    return <PageState pretitle="Overview" title="Dashboard" loading={loading} error={error} onRetry={refresh} />;
  }

  const { counts, total, called } = view;
  const notesInRange = series.reduce((sum, day) => sum + day.notes, 0);
  const activeDays = series.filter((day) => day.notes > 0).length;
  const outcomes: Array<[string, number, string]> = [
    ['Eager', counts.eager, 'var(--primary)'],
    ['Follow-up', counts.follow_up, 'var(--azure)'],
    ['Cold', counts.cold, 'var(--yellow)'],
    ['Rejected', counts.rejected, 'var(--red)'],
    ...(counts.partnered ? ([['Partnered', counts.partnered, 'var(--green)']] as Array<[string, number, string]>) : []),
  ];

  const networkOption = (t: ChartTokens): echarts.EChartsCoreOption => ({
    ...baseOption(t),
    tooltip: { ...baseOption(t).tooltip, trigger: 'axis', axisPointer: { type: 'line', lineStyle: { color: t.borderLight } } },
    xAxis: {
      type: 'category',
      data: series.map((day) => day.label),
      boundaryGap: false,
      axisLine: { lineStyle: { color: t.borderLight } },
      axisTick: { show: false },
      axisLabel: { color: t.textMuted, fontSize: 10 },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      splitLine: { lineStyle: { color: t.borderLight, type: [4, 3] } },
      axisLabel: { color: t.textMuted, fontSize: 10 },
      axisLine: { show: false },
      axisTick: { show: false },
    },
    series: [
      {
        name: 'Call notes',
        type: 'line',
        smooth: true,
        symbol: 'circle',
        symbolSize: 5,
        showSymbol: false,
        data: series.map((day) => day.notes),
        lineStyle: { color: t.primary, width: 2 },
        itemStyle: { color: t.primary, borderColor: t.bgSurface, borderWidth: 2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: `${t.primary}33` },
            { offset: 1, color: `${t.primary}00` },
          ]),
        },
      },
      {
        name: 'Centers reached',
        type: 'line',
        smooth: true,
        showSymbol: false,
        data: series.map((day) => day.centers),
        lineStyle: { color: t.azure, width: 1.5, type: 'dashed' },
        itemStyle: { color: t.azure },
      },
    ],
  });

  const carrierOption = (t: ChartTokens): echarts.EChartsCoreOption => ({
    textStyle: { fontFamily: baseOption(t).textStyle.fontFamily, color: t.textMuted },
    tooltip: { ...baseOption(t).tooltip, trigger: 'item', formatter: '{b}: {c} ({d}%)' },
    series: [{
      type: 'pie',
      radius: ['62%', '88%'],
      center: ['50%', '50%'],
      avoidLabelOverlap: false,
      label: { show: false },
      labelLine: { show: false },
      data: view.carriers.map(([name, value], index) => ({
        name,
        value,
        itemStyle: { color: t[CARRIER_COLORS[index] as keyof ChartTokens], borderColor: t.bgSurface, borderWidth: 2 },
      })),
    }],
  });

  return (
    <div className="page-wrapper">
      <div className="page-header">
        <div className="page-header-row">
          <div>
            <div className="page-pretitle">Overview</div>
            <h1 className="page-title">Dashboard</h1>
          </div>
          <div className="page-actions">
            <span className="page-live" title={snapshot.fetchedAt.toLocaleString('en-GB')}>
              <span className="live-dot" /> Live from Supabase · {snapshot.fetchedAt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
            </span>
            <button className="btn btn-outline" type="button" onClick={() => void refresh()} disabled={loading}>
              <Refresh />
              {loading ? 'Refreshing…' : 'Refresh'}
            </button>
            <button className="btn btn-primary" type="button" onClick={() => navigate('/centers')}>
              <Plus />
              View centers
            </button>
          </div>
        </div>
      </div>

      {error ? <div className="alert-inline" role="alert">Could not refresh: {error}. Showing the last loaded data.</div> : null}

      <div className="row col-3">
        <StatCard tone="teal" icon={<Users />} label="Total Centers" value={fmt(total)} subtext={`${view.districts.length} districts · 3 caller hubs`} spark={view.districtSpark} to="/centers" />
        <StatCard tone="blue" icon={<Phone />} label="Called" value={fmt(called)} chip={`${percent(called, total)}%`} subtext={`${fmt(view.totalNotes)} call notes logged`} spark={view.notesSpark} to="/centers?status=called" />
        <StatCard tone="yellow" icon={<Clock />} label="Not Called Yet" value={fmt(counts.new)} chip={`${percent(counts.new, total)}%`} subtext="No call outcome recorded" spark={view.notCalledByDistrict} to="/centers?status=new" />
      </div>

      <div className="row col-3">
        <StatCard tone="green" icon={<Flame />} label="Eager" value={fmt(counts.eager)} chip={`${percent(counts.eager, called)}%`} subtext="Of called · ready for a proposal" progress={percent(counts.eager, called)} to="/centers?status=eager" />
        <StatCard tone="red" icon={<Snow />} label="Cold & Rejected" value={fmt(counts.cold + counts.rejected)} chip={`${percent(counts.cold + counts.rejected, called)}%`} subtext={`Of called · ${counts.rejected} rejected outright`} progress={percent(counts.cold + counts.rejected, called)} to="/centers?status=cold" />
        <StatCard tone="purple" icon={<Pulse />} label="Follow-up" value={fmt(counts.follow_up)} chip={`${percent(counts.follow_up, called)}%`} subtext="Of called · asked for a callback" progress={percent(counts.follow_up, called)} to="/centers?status=follow_up" />
      </div>

      <div className="row col-8-4">
        <div className="card">
          <div className="chart-header">
            <div className="chart-header-left">
              <div className="card-title">Outreach Activity</div>
              <div className="chart-stat" style={{ marginTop: 8 }}>
                {fmt(notesInRange)}{' '}
                <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-muted)' }}>on {activeDays} active day{activeDays === 1 ? '' : 's'}</span>
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>Call notes logged in the last {range} days</div>
            </div>
            <div className="chart-tabs">
              {RANGES.map((days) => (
                <button key={days} type="button" className={`chart-tab${days === range ? ' active' : ''}`} onClick={() => setRange(days)}>{days} days</button>
              ))}
            </div>
          </div>
          <div className="chart-area">
            <EChart build={networkOption} dataKey={`${range}-${snapshot.fetchedAt.getTime()}`} label={`Call notes per day over the last ${range} days`} />
          </div>
          <div className="card-footer" style={{ display: 'flex', gap: 20, fontSize: 11.5, color: 'var(--text-muted)' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 3, background: 'var(--primary)', borderRadius: 2, display: 'inline-block' }} /> Call notes</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}><span style={{ width: 10, height: 3, background: 'var(--azure)', borderRadius: 2, display: 'inline-block', opacity: 0.6 }} /> Centers reached</span>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div className="card-title">Recent Activity</div>
            <div className="card-options">
              <button className="card-opt-btn" type="button" aria-label={activityOpen ? 'Collapse card' : 'Expand card'} aria-expanded={activityOpen} onClick={() => setActivityOpen((value) => !value)}>
                {activityOpen ? <Minus /> : <Plus />}
              </button>
            </div>
          </div>
          {activityOpen ? (
            <div className="card-body" style={{ padding: '8px 16px' }}>
              {view.activity.length ? (
                <ul className="activity-list">
                  {view.activity.map(({ center, note }, index) => (
                    <li className="activity-item" key={`${center.id}-${index}`}>
                      <div className="activity-avatar" style={{ background: AVATAR_GRADIENTS[index % AVATAR_GRADIENTS.length] }}>{initials(center.name)}</div>
                      <div>
                        <div className="activity-body">
                          <strong>{center.name}</strong>{' '}
                          {note.statusChange ? <>marked <strong>{note.statusChange}</strong></> : <span lang="bn">— {note.text}</span>}
                        </div>
                        <div className="activity-time">{timeAgo(note.at!, view.now)} · {center.district}</div>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="empty-inline">No call notes yet.</div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <div className="row col-8-4">
        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Eager Centers</div>
              <div className="card-subtitle">Latest {Math.min(5, view.eager.length)} of {view.eager.length} by call note</div>
            </div>
            <button className="btn btn-outline btn-sm" type="button" onClick={() => navigate('/centers?status=eager')}>View All →</button>
          </div>
          <div className="card-body p-0">
            <div className="table-responsive">
              <table className="table">
                <thead>
                  <tr><th>ID</th><th>Center</th><th>District</th><th>Carrier</th><th>Status</th><th>Last note</th></tr>
                </thead>
                <tbody>
                  {view.eager.slice(0, 5).map((center: Center, index) => (
                    <tr key={center.id} className="row-link" onClick={() => navigate(`/centers?status=eager&open=${encodeURIComponent(center.id)}`)}>
                      <td className="cell-mono">#{center.id.replace(/^center-/, '')}</td>
                      <td><div className="cell-customer"><div className="cell-avatar" style={{ background: CELL_COLORS[index % CELL_COLORS.length] }}>{initials(center.name)}</div><span className="cell-strong cell-clip" title={center.name}>{center.name}</span></div></td>
                      <td>{center.district}</td>
                      <td>{center.carrier}</td>
                      <td><span className={`status status-${STATUS_META[center.status].tone}`}>{STATUS_META[center.status].label}</span></td>
                      <td>{shortDate(center.lastNoteAt)}</td>
                    </tr>
                  ))}
                  {!view.eager.length ? <tr><td colSpan={6} className="empty-inline">No eager centers yet.</td></tr> : null}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header">
              <div className="card-title">Call Outcomes</div>
              <div className="card-subtitle">{fmt(called)} of {fmt(total)} called</div>
            </div>
            <div className="card-body">
              <div className="storage-bar">
                {outcomes.map(([label, count, color]) => (
                  <div key={label} style={{ width: `${percent(count, called)}%`, background: color }} />
                ))}
              </div>
              <div className="storage-legend">
                {outcomes.map(([label, count, color]) => (
                  <div className="storage-legend-item" key={label}><span className="dot" style={{ background: color }} /> {label} <span className="val">{fmt(count)}</span></div>
                ))}
              </div>
            </div>
          </div>
          <div className="card">
            <div className="card-header"><div className="card-title">Mobile Carriers</div></div>
            <div className="card-body">
              <div className="donut-block">
                <div className="donut-svg">
                  <EChart build={carrierOption} dataKey={String(snapshot.fetchedAt.getTime())} label="Centers by mobile carrier" />
                  <div className="donut-center-label">
                    <div className="num">{fmt(total)}</div>
                    <div className="sub">numbers</div>
                  </div>
                </div>
                <div className="donut-legend">
                  {view.carriers.map(([name, count], index) => (
                    <div className="donut-legend-item" key={name}><span className="dot" style={{ background: CARRIER_CSS[index] }} /> {name} <span className="pct">{Math.round(percent(count, total))}%</span></div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="row col-3">
        <div className="card">
          <div className="card-header"><div className="card-title">Centers by District</div></div>
          <div className="card-body" style={{ padding: '8px 16px' }}>
            {view.districts.slice(0, 6).map(([name, count], index) => (
              <div className="visitor-row row-link" key={name} onClick={() => navigate(`/centers?district=${encodeURIComponent(name)}`)}>
                <span className="visitor-flag visitor-rank">{index + 1}</span>
                <span className="visitor-name">{name}</span>
                <span className="visitor-pct">{fmt(count)}</span>
                <div className="visitor-bar"><div className="fill" style={{ width: `${percent(count, view.districts[0][1])}%` }} /></div>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <div className="card-title">Follow-up Queue</div>
              <div className="card-subtitle">{view.followUps.length} waiting for a callback</div>
            </div>
          </div>
          <div className="card-body" style={{ padding: '8px 16px' }}>
            {view.followUps.slice(0, 6).map((center) => (
              <div className="todo-row row-link" key={center.id} onClick={() => navigate(`/centers?status=follow_up&open=${encodeURIComponent(center.id)}`)}>
                <div className="todo-cb" />
                <span className="todo-text">{center.name}</span>
                <span className="todo-prio" style={{ background: center.priority === 'High' ? 'var(--red)' : 'var(--yellow)' }} title={`${center.priority} priority`} />
                <span className="todo-date">{shortDate(center.lastNoteAt)}</span>
              </div>
            ))}
            {!view.followUps.length ? <div className="empty-inline">No follow-ups waiting.</div> : null}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="card">
            <div className="card-header"><div className="card-title">Caller Hubs</div><div className="card-subtitle">Share of each hub called</div></div>
            <div className="card-body" style={{ padding: '10px 16px' }}>
              {view.hubs.map((hub) => (
                <div className="version-row" key={hub.name} title={`${hub.called} of ${hub.total} centers called`}>
                  <span className="version-label">{hub.name}</span>
                  <div className="version-bar"><div className="fill" style={{ width: `${hub.pct}%`, background: hub.color }} /></div>
                  <span className="version-pct">{hub.pct}%</span>
                </div>
              ))}
            </div>
          </div>
          <DataFeeds counts={snapshot.counts} />
        </div>
      </div>
    </div>
  );
}
