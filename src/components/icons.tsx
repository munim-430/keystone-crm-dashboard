import type { ReactNode, SVGProps } from 'react';

// Icon paths are Gentelella v4's own (MIT), ported from its shell and dashboard markup.
type IconProps = SVGProps<SVGSVGElement>;

function icon(viewBox: string, strokeWidth: number, children: ReactNode) {
  return function Icon(props: IconProps) {
    return (
      <svg viewBox={viewBox} fill="none" stroke="currentColor" strokeWidth={strokeWidth} aria-hidden="true" {...props}>
        {children}
      </svg>
    );
  };
}

export const NavDashboard = icon('0 0 24 24', 1.5, <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="4" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="10" width="7" height="11" rx="1.5" /></>);
export const NavTables = icon('0 0 24 24', 1.5, <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M9 10v9M15 10v9" /></>);
export const Chevron = icon('0 0 16 16', 1.5, <path d="M6 4l4 4-4 4" />);
export const Menu = icon('0 0 24 24', 1.5, <path d="M4 6h16M4 12h16M4 18h16" />);
export const Search = icon('0 0 16 16', 1.5, <><circle cx="7" cy="7" r="5" /><path d="M11 11l3.5 3.5" /></>);
export const Sun = icon('0 0 24 24', 1.5, <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" /></>);
export const Moon = icon('0 0 24 24', 1.5, <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />);
export const Bell = icon('0 0 24 24', 1.5, <><path d="M12 3a6 6 0 00-6 6c0 6-3 7-3 7h18s-3-1-3-7a6 6 0 00-6-6z" /><path d="M10.5 21a1.5 1.5 0 003 0" /></>);
export const Users = icon('0 0 24 24', 1.5, <><path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 00-3-3.87" /><path d="M16 3.13a4 4 0 010 7.75" /></>);
export const Phone = icon('0 0 24 24', 1.5, <path d="M22 16.9v3a2 2 0 01-2.2 2 19.8 19.8 0 01-8.6-3.1 19.5 19.5 0 01-6-6A19.8 19.8 0 012.1 4.2 2 2 0 014.1 2h3a2 2 0 012 1.7c.1 1 .4 1.9.7 2.8a2 2 0 01-.5 2.1L8.1 9.9a16 16 0 006 6l1.3-1.3a2 2 0 012.1-.4c.9.3 1.8.6 2.8.7a2 2 0 011.7 2z" />);
export const Clock = icon('0 0 24 24', 1.5, <><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>);
export const Flame = icon('0 0 24 24', 1.5, <path d="M12 2c1 3.5 4.5 5.5 4.500 9.500a4.5 4.5 0 01-9 0c0-1.500.5-2.500 1.500-3.500C9 10 10.500 9 12 2zM12 22a7 7 0 007-7c0-2-1-4-2-5M5 15a7 7 0 007 7" />);
export const Pulse = icon('0 0 24 24', 1.5, <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />);
export const Snow = icon('0 0 24 24', 1.5, <path d="M12 2v20M4.2 6.500l15.600 11M19.800 6.500l-15.600 11M9.500 3.500L12 6l2.500-2.500M9.500 20.500L12 18l2.500 2.500" />);
export const Refresh = icon('0 0 16 16', 1.5, <path d="M13.500 8a5.500 5.500 0 11-1.600-3.900M13.500 2.500v3h-3" />);
export const Plus = icon('0 0 16 16', 1.5, <path d="M4 8h8M8 4v8" />);
export const Minus = icon('0 0 14 14', 1.5, <path d="M3 7h8" />);
export const Dots = icon('0 0 16 16', 0, <><circle cx="8" cy="3" r="1.2" fill="currentColor" /><circle cx="8" cy="8" r="1.2" fill="currentColor" /><circle cx="8" cy="13" r="1.2" fill="currentColor" /></>);
export const Mail = icon('0 0 16 16', 1.5, <><rect x="2" y="3" width="12" height="10" rx="1.5" /><path d="M2 5l6 4 6-4" /></>);
export const Lock = icon('0 0 16 16', 1.5, <><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5 7V5a3 3 0 016 0v2" /></>);
export const Close = icon('0 0 16 16', 1.5, <path d="M4 4l8 8M12 4l-8 8" />);
export const Check = icon('0 0 16 16', 1.5, <path d="M3 8l3 3 7-7" />);
export const Info = icon('0 0 16 16', 1.5, <><circle cx="8" cy="8" r="6" /><path d="M8 5v3M8 11h.01" /></>);
export const Alert = icon('0 0 16 16', 1.5, <><path d="M8 1l7 13H1L8 1z" /><path d="M8 6v4" /><circle cx="8" cy="12" r="0.5" /></>);

export const NavPages = icon('0 0 24 24', 1.5, <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="4" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="10" width="7" height="11" rx="1.5" /></>);
export const NavMessages = icon('0 0 24 24', 1.5, <><path d="M21 11.5a8.4 8.4 0 01-9 8.5 8.9 8.9 0 01-4-.9L3 21l1.9-4.6A8.4 8.4 0 013 11.5 8.4 8.4 0 0112 3a8.4 8.4 0 019 8.5z" /><path d="M8 10h8M8 14h5" /></>);
export const NavPipelines = icon('0 0 24 24', 1.5, <><rect x="3" y="4" width="5" height="16" rx="1.5" /><rect x="10" y="4" width="5" height="11" rx="1.5" /><rect x="17" y="4" width="4" height="7" rx="1.5" /></>);
export const NavServices = icon('0 0 24 24', 1.5, <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 012-2h4a2 2 0 012 2v2" /><path d="M3 12h18" /></>);
export const NavCandidates = icon('0 0 24 24', 1.5, <><path d="M3 6a2 2 0 012-2h4l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2V6z" /><circle cx="12" cy="12.5" r="2" /><path d="M9 17.5c0-1.7 1.3-3 3-3s3 1.3 3 3" /></>);
export const NavDocuments = icon('0 0 24 24', 1.5, <><path d="M4 4a2 2 0 012-2h6l6 6v12a2 2 0 01-2 2H6a2 2 0 01-2-2V4z" /><path d="M12 2v6h6" /><path d="M8 14h8M8 17h5" /></>);
export const NavAudit = icon('0 0 24 24', 1.5, <><rect x="5" y="4" width="14" height="17" rx="2" /><path d="M9 4V3h6v1" /><path d="M9 9h6M9 13h6M9 17h3" /></>);
