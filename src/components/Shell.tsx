import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { STATUS_META, statusCounts } from '../lib/data';
import { useData } from '../lib/store';
import { useTenant } from '../lib/tenant';
import { toggleTheme, useTheme } from '../lib/theme';
import type { Status } from '../lib/types';
import { effectiveRole, type Role } from '../../shared/roles.js';
import { displayName, initialOf, navigationForRole, roleSummary } from '../lib/navigation';
import { Glass } from './Glass';
import { Alert, Bell, Check, Chevron, Dots, Info, Lock, Menu, Moon, NavAudit, NavCandidates, NavDashboard, NavDocuments, NavMessages, NavPages, NavPipelines, NavServices, NavTables, Search, Sun, Users } from './icons';
import { Popover } from './Popover';

const RAIL_KEY = 'gentelella:sidebar-rail';
const DESKTOP = '(min-width: 769px)';
export interface ShellUser { name: string; role: string; initial: string }
export interface ShellIdentity { name: string; initial: string }

const CENTER_LINKS: Array<{ status: Status | null; text: string }> = [
  { status: null, text: 'All centers' },
  { status: 'eager', text: 'Eager' },
  { status: 'follow_up', text: 'Follow-up' },
  { status: 'cold', text: 'Cold' },
  { status: 'new', text: 'Not called' },
];

function useBodyClass(name: string, on: boolean) {
  useEffect(() => {
    document.body.classList.toggle(name, on);
    return () => document.body.classList.remove(name);
  }, [name, on]);
}

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

interface ShellProps {
  breadcrumb: string[];
  onSignOut: () => void;
  user?: ShellIdentity;
  children: ReactNode;
}

export function Shell({ breadcrumb, onSignOut, user, children }: ShellProps) {
  const { config } = useTenant();
  // The role comes from the fresh tenant configuration, not from the sign-in
  // response: a role change applies on the next request without a new token.
  const role = effectiveRole(config.role, config.mode);
  const name = displayName(user?.name, role);
  const shellUser: ShellUser = {
    name,
    role: roleSummary(config.role, config.hub, config.mode),
    initial: user?.initial || initialOf(name, ''),
  };
  const desktop = useMediaQuery(DESKTOP);
  const [rail, setRail] = useState(() => {
    try { return localStorage.getItem(RAIL_KEY) === '1'; } catch { return false; }
  });
  const [drawer, setDrawer] = useState(false);
  const location = useLocation();

  useBodyClass('sidebar-rail', rail && desktop);
  useBodyClass('sidebar-open', drawer && !desktop);

  useEffect(() => { setDrawer(false); }, [location, desktop]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setDrawer(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onToggle = useCallback(() => {
    if (desktop) {
      setRail((value) => {
        try { localStorage.setItem(RAIL_KEY, value ? '0' : '1'); } catch { /* ignore */ }
        return !value;
      });
    } else {
      setDrawer((value) => !value);
    }
  }, [desktop]);

  const railOn = rail && desktop;

  return (
    <>
      <Sidebar open={drawer && !desktop} rail={railOn} onSignOut={onSignOut} user={shellUser} role={role} />
      <Topbar breadcrumb={breadcrumb} rail={railOn} drawer={drawer && !desktop} onToggle={onToggle} onSignOut={onSignOut} user={shellUser} />
      <div className="sidebar-backdrop" hidden={!(drawer && !desktop)} onClick={() => setDrawer(false)} />
      <main className="main">
        {children}
        <footer className="footer">
          <span>{config.branding.legalName || config.branding.brandName} — B2B outreach dashboard</span>
          <span>
            Built on <a href="https://github.com/ColorlibHQ/gentelella" target="_blank" rel="noopener noreferrer">Gentelella</a> ·{' '}
            <a href="https://github.com/ColorlibHQ/gentelella/blob/master/LICENSE.txt" target="_blank" rel="noopener noreferrer">MIT</a>
          </span>
        </footer>
      </main>
    </>
  );
}

function Sidebar({ open, rail, onSignOut, user, role }: { open: boolean; rail: boolean; onSignOut: () => void; user: ShellUser; role: Role | null }) {
  const { snapshot } = useData();
  const { config } = useTenant();
  const brand = config.branding;
  const brandInitial = brand.brandName.trim().charAt(0).toUpperCase() || 'C';
  const location = useLocation();
  const [params] = useSearchParams();
  const onCenters = location.pathname === '/centers';
  const activeStatus = onCenters ? params.get('status') : null;
  const [treeOpen, setTreeOpen] = useState(onCenters);
  const [flyout, setFlyout] = useState<HTMLElement | null>(null);
  const [userMenu, setUserMenu] = useState<HTMLElement | null>(null);
  const navigate = useNavigate();
  const counts = useMemo(() => (snapshot ? statusCounts(snapshot.centers) : null), [snapshot]);
  // Owner-only links. The same role map denies the page in the middleware, so
  // hiding the link is convenience and a typed address still gets a 403.
  const adminItems = useMemo(
    () => navigationForRole(role).filter((item) => item.group === 'administration'),
    [role],
  );

  useEffect(() => { if (onCenters) setTreeOpen(true); }, [onCenters]);

  const hrefOf = (status: Status | null) => (status ? `/centers?status=${status}` : '/centers');
  const badgeOf = (status: Status | null) => {
    if (!counts || !status || status === 'new') return null;
    return counts[status] ? <span className={`badge ${status === 'eager' ? 'badge-teal' : 'badge-blue'}`}>{counts[status]}</span> : null;
  };

  return (
    <aside className={`sidebar${open ? ' open' : ''}`} id="sidebar" aria-label="Primary navigation">
      <div className="sidebar-brand">
        {brand.mark ? (
          <img className="brand-mark" src={brand.mark} alt="" aria-hidden="true" />
        ) : (
          <span className="brand-mark brand-mark-fallback" aria-hidden="true">{brandInitial}</span>
        )}
        <div className="brand-name">{brand.brandName}</div>
      </div>
      <nav className="sidebar-nav">
        <div className="nav-group">
          <div className="nav-label">General</div>
          <Link
            className={`nav-link${location.pathname === '/' ? ' active' : ''}`}
            to="/"
            aria-current={location.pathname === '/' ? 'page' : undefined}
            data-rail-label="Dashboard"
          >
            <NavDashboard className="icon" width={18} height={18} />
            <span className="nav-text">Dashboard</span>
          </Link>
          <a className="nav-link" href="/pages/" data-rail-label="All admin pages">
            <NavPages className="icon" width={18} height={18} />
            <span className="nav-text">All admin pages</span>
          </a>
          <div className={`nav-tree${treeOpen ? ' open' : ''}${onCenters ? ' has-active' : ''}`}>
            <button
              type="button"
              className="nav-link nav-toggle"
              aria-expanded={treeOpen}
              data-rail-label="Centers"
              onClick={(event) => (rail ? setFlyout(flyout ? null : event.currentTarget) : setTreeOpen((value) => !value))}
            >
              <NavTables className="icon" width={18} height={18} />
              <span className="nav-text">Centers</span>
              {counts ? <span className="badge badge-teal">{snapshot!.centers.length}</span> : null}
              <Chevron className="nav-chev" width={12} height={12} />
            </button>
            <div className="nav-sub">
              <div className="nav-sub-inner">
                {CENTER_LINKS.map((link) => {
                  const active = onCenters && (activeStatus ?? null) === link.status;
                  return (
                    <Link key={link.text} className={`nav-sublink${active ? ' active' : ''}`} to={hrefOf(link.status)} aria-current={active ? 'page' : undefined}>
                      {link.text}
                      {badgeOf(link.status)}
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
          <Link
            className={`nav-link${location.pathname === '/messages' ? ' active' : ''}`}
            to="/messages"
            aria-current={location.pathname === '/messages' ? 'page' : undefined}
            data-rail-label="Messages"
          >
            <NavMessages className="icon" width={18} height={18} />
            <span className="nav-text">Messages</span>
          </Link>
          <Link
            className={`nav-link${location.pathname === '/pipelines' ? ' active' : ''}`}
            to="/pipelines"
            aria-current={location.pathname === '/pipelines' ? 'page' : undefined}
            data-rail-label="Pipelines"
          >
            <NavPipelines className="icon" width={18} height={18} />
            <span className="nav-text">Pipelines</span>
          </Link>
          <Link
            className={`nav-link${location.pathname === '/services' ? ' active' : ''}`}
            to="/services"
            aria-current={location.pathname === '/services' ? 'page' : undefined}
            data-rail-label="Services"
          >
            <NavServices className="icon" width={18} height={18} />
            <span className="nav-text">Services</span>
          </Link>
          <Link
            className={`nav-link${location.pathname === '/candidates' ? ' active' : ''}`}
            to="/candidates"
            aria-current={location.pathname === '/candidates' ? 'page' : undefined}
            data-rail-label="Candidates"
          >
            <NavCandidates className="icon" width={18} height={18} />
            <span className="nav-text">Candidates</span>
          </Link>
          <Link
            className={`nav-link${location.pathname === '/documents' ? ' active' : ''}`}
            to="/documents"
            aria-current={location.pathname === '/documents' ? 'page' : undefined}
            data-rail-label="Documents"
          >
            <NavDocuments className="icon" width={18} height={18} />
            <span className="nav-text">Documents</span>
          </Link>
        </div>
        {adminItems.length ? (
          <div className="nav-group">
            <div className="nav-label">Administration</div>
            {adminItems.map((item) => {
              const active = location.pathname === item.href;
              const className = `nav-link${active ? ' active' : ''}`;
              const icon = item.id === 'audit'
                ? <NavAudit className="icon" width={18} height={18} />
                : item.id === 'user_management'
                  ? <Users className="icon" width={18} height={18} />
                  : <Lock className="icon" width={18} height={18} />;
              const content = <>{icon}<span className="nav-text">{item.label}</span></>;
              // An app route uses the client router; a 58-page surface is a
              // real navigation to a static file.
              return item.page ? (
                <a key={item.id} className={className} href={item.href} data-rail-label={item.label}>
                  {content}
                </a>
              ) : (
                <Link
                  key={item.id}
                  className={className}
                  to={item.href}
                  aria-current={active ? 'page' : undefined}
                  data-rail-label={item.label}
                >
                  {content}
                </Link>
              );
            })}
          </div>
        ) : null}
      </nav>
      <div className="sidebar-footer">
        <div className="sidebar-user">
          <div className="avatar">{user.initial || brandInitial}<span className="online" /></div>
          <div className="sidebar-user-info">
            <div className="name">{user.name}</div>
            <div className="role">{user.role}</div>
          </div>
          <button className="more-btn" type="button" aria-label="More options" onClick={(event) => setUserMenu(userMenu ? null : event.currentTarget)}>
            <Dots width={14} height={14} />
          </button>
        </div>
      </div>
      {flyout ? (
        <Popover anchor={flyout} onClose={() => setFlyout(null)}>
          {CENTER_LINKS.map((link) => (
            <button key={link.text} type="button" className="menu-item" role="menuitem" onClick={() => { setFlyout(null); navigate(hrefOf(link.status)); }}>
              {link.text}
            </button>
          ))}
        </Popover>
      ) : null}
      {userMenu ? <UserMenu anchor={userMenu} onClose={() => setUserMenu(null)} onSignOut={onSignOut} /> : null}
    </aside>
  );
}

function UserMenu({ anchor, onClose, onSignOut }: { anchor: HTMLElement; onClose: () => void; onSignOut: () => void }) {
  const { refresh } = useData();
  const theme = useTheme();
  const run = (action: () => void) => () => { onClose(); action(); };
  return (
    <Popover anchor={anchor} onClose={onClose}>
      <button type="button" className="menu-item" role="menuitem" onClick={run(() => void refresh())}>Refresh data</button>
      <button type="button" className="menu-item" role="menuitem" onClick={run(toggleTheme)}>
        {theme === 'dark' ? 'Light theme' : 'Dark theme'}
      </button>
      <div className="menu-separator" />
      <button type="button" className="menu-item" role="menuitem" onClick={run(onSignOut)}>Sign out</button>
    </Popover>
  );
}

interface TopbarProps {
  breadcrumb: string[];
  rail: boolean;
  drawer: boolean;
  onToggle: () => void;
  onSignOut: () => void;
  user: ShellUser;
}

function Topbar({ breadcrumb, rail, drawer, onToggle, onSignOut, user }: TopbarProps) {
  const theme = useTheme();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const hostRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [width, setWidth] = useState(0);
  const [query, setQuery] = useState(params.get('q') ?? '');
  const [bell, setBell] = useState<HTMLElement | null>(null);
  const [avatar, setAvatar] = useState<HTMLElement | null>(null);
  const { snapshot } = useData();
  const counts = useMemo(() => (snapshot ? statusCounts(snapshot.centers) : null), [snapshot]);

  useEffect(() => { setQuery(params.get('q') ?? ''); }, [params]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => setWidth(Math.round(host.getBoundingClientRect().width)));
    observer.observe(host);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onSearch = (event: FormEvent) => {
    event.preventDefault();
    const q = query.trim();
    navigate(q ? `/centers?q=${encodeURIComponent(q)}` : '/centers');
  };

  const alerts = counts
    ? ([
        counts.eager ? { kind: 'task' as const, from: `${counts.eager} eager centers`, text: 'Ready for a partnership proposal', to: '/centers?status=eager' } : null,
        counts.follow_up ? { kind: 'info' as const, from: `${counts.follow_up} follow-ups waiting`, text: 'Asked to be called back', to: '/centers?status=follow_up' } : null,
        counts.new ? { kind: 'alert' as const, from: `${counts.new} centers not called`, text: 'No call outcome recorded yet', to: '/centers?status=new' } : null,
      ].filter(Boolean) as Array<{ kind: 'task' | 'info' | 'alert'; from: string; text: string; to: string }>)
    : [];

  return (
    <header className="topbar topbar-glass" ref={hostRef}>
      <Glass radius={0} blur={0.25} displacement={40} measureKey={width}>
        <div className="topbar-inner" style={{ width: width || undefined }}>
          <div className="topbar-left">
            <button
              className="sidebar-toggle"
              type="button"
              aria-label={rail ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-controls="sidebar"
              aria-expanded={drawer}
              aria-pressed={rail}
              onClick={onToggle}
            >
              <Menu width={20} height={20} />
            </button>
            <nav className="breadcrumb" aria-label="Breadcrumb">
              {breadcrumb.map((crumb, index) => {
                const last = index === breadcrumb.length - 1;
                const to = crumb === 'Home' ? '/' : crumb === 'Centers' ? '/centers' : null;
                return (
                  <span key={`${crumb}-${index}`} style={{ display: 'contents' }}>
                    {index > 0 ? <span className="sep" aria-hidden="true">›</span> : null}
                    {!last && to ? <Link to={to}>{crumb}</Link> : <span className={last ? 'current' : undefined} aria-current={last ? 'page' : undefined}>{crumb}</span>}
                  </span>
                );
              })}
            </nav>
          </div>
          <form className="search-box" role="search" onSubmit={onSearch}>
            <Search className="s-icon" width={14} height={14} />
            <input
              ref={searchRef}
              type="text"
              placeholder="Search centers…"
              aria-label="Search centers"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <kbd>⌘K</kbd>
          </form>
          <div className="topbar-right">
            <button className="tb-btn theme-toggle" type="button" title="Toggle theme" aria-label="Toggle theme" aria-pressed={theme === 'dark'} onClick={toggleTheme}>
              <Sun className="theme-icon-light" width={18} height={18} />
              <Moon className="theme-icon-dark" width={18} height={18} />
            </button>
            <button
              className="tb-btn tb-notifications"
              type="button"
              title="Notifications"
              aria-label="Notifications"
              aria-haspopup="dialog"
              aria-expanded={Boolean(bell)}
              onClick={(event) => setBell(bell ? null : event.currentTarget)}
            >
              <Bell width={18} height={18} />
              {alerts.length ? <span className="dot" /> : null}
            </button>
            <button
              className="tb-avatar"
              type="button"
              aria-label="Account menu"
              aria-haspopup="menu"
              aria-expanded={Boolean(avatar)}
              onClick={(event) => setAvatar(avatar ? null : event.currentTarget)}
            >
              {user.initial}
            </button>
          </div>
        </div>
      </Glass>
      {bell ? (
        <Popover anchor={bell} onClose={() => setBell(null)} panel>
          <div className="panel-content">
            <div className="panel-header">
              <span className="panel-title">Notifications</span>
              {alerts.length ? <span className="panel-badge">{alerts.length} live</span> : null}
            </div>
            <div className="panel-list">
              {alerts.map((alert) => (
                <button key={alert.to} type="button" className="panel-row unread" onClick={() => { setBell(null); navigate(alert.to); }}>
                  <span className={`panel-icon panel-icon-${alert.kind}`} aria-hidden="true">
                    {alert.kind === 'task' ? <Check width={14} height={14} /> : alert.kind === 'alert' ? <Alert width={14} height={14} /> : <Info width={14} height={14} />}
                  </span>
                  <span className="panel-body">
                    <span className="panel-from">{alert.from}</span>
                    <span className="panel-text">{alert.text}</span>
                  </span>
                  <span className="panel-time">{STATUS_META[alert.to.split('=')[1] as Status].label}</span>
                </button>
              ))}
              {!alerts.length ? <div className="panel-row"><span className="panel-body"><span className="panel-text">Nothing needs attention.</span></span></div> : null}
            </div>
            <div className="panel-footer">
              <Link to="/centers" className="panel-link" onClick={() => setBell(null)}>View all centers</Link>
            </div>
          </div>
        </Popover>
      ) : null}
      {avatar ? <UserMenu anchor={avatar} onClose={() => setAvatar(null)} onSignOut={onSignOut} /> : null}
    </header>
  );
}
