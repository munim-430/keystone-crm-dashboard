import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Glass } from './Glass';

interface PopoverProps {
  anchor: HTMLElement;
  onClose: () => void;
  panel?: boolean;
  children: ReactNode;
}

const MARGIN = 6;
const EDGE = 8;

// Gentelella's .menu-popover, placed like its menus.js (right-aligned under the trigger),
// rendered on liquid glass.
export function Popover({ anchor, onClose, panel = false, children }: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [centre, setCentre] = useState<{ top: number; left: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      const el = ref.current;
      if (!el) return;
      const rect = anchor.getBoundingClientRect();
      const width = el.offsetWidth;
      const height = el.offsetHeight;
      let top = rect.bottom + MARGIN;
      if (top + height > window.innerHeight - EDGE) top = rect.top - height - MARGIN;
      const left = Math.max(EDGE, Math.min(rect.right - width, window.innerWidth - width - EDGE));
      setCentre({ top: Math.round(top + height / 2), left: Math.round(left + width / 2) });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    const onPointer = (event: MouseEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      onClose();
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [anchor, onClose]);

  return createPortal(
    <div className="lg-layer" style={{ visibility: centre ? 'visible' : 'hidden' }}>
      <Glass at={centre ?? { top: 0, left: 0 }} radius={10} blur={0.3} displacement={48} measureKey={centre}>
        <div ref={ref} className={`menu-popover in-glass${panel ? ' menu-panel' : ''}`} role="menu">
          {children}
        </div>
      </Glass>
    </div>,
    document.body,
  );
}
