import LiquidGlass from 'liquid-glass-react';
import { useEffect, type CSSProperties, type ReactNode, type RefObject } from 'react';

interface GlassProps {
  children: ReactNode;
  // Centre point of the glass inside its positioned host (the library centres itself on it).
  at?: { top: number | string; left: number | string };
  fixed?: boolean;
  radius?: number;
  padding?: string;
  elasticity?: number;
  displacement?: number;
  blur?: number;
  mouseContainer?: RefObject<HTMLElement | null>;
  // Bumping this re-measures the glass after its content changes size.
  measureKey?: unknown;
  // "surface" lays the theme's surface colour into the glass so Gentelella text stays readable.
  tone?: 'surface' | 'clear';
  className?: string;
}

// liquid-glass-react only measures itself on mount and on window resize.
export function remeasureGlass() {
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
}

export function Glass({
  children,
  at = { top: '50%', left: '50%' },
  fixed = false,
  radius = 16,
  padding = '0',
  elasticity = 0,
  displacement = 64,
  blur = 0.12,
  mouseContainer,
  measureKey,
  tone = 'surface',
  className = '',
}: GlassProps) {
  useEffect(() => {
    remeasureGlass();
    void document.fonts?.ready.then(remeasureGlass);
  }, [measureKey]);

  const style: CSSProperties = { position: fixed ? 'fixed' : 'absolute', top: at.top, left: at.left };

  return (
    <LiquidGlass
      className={`lg lg-${tone} ${className}`}
      style={style}
      cornerRadius={radius}
      padding={padding}
      elasticity={elasticity}
      displacementScale={displacement}
      blurAmount={blur}
      saturation={150}
      aberrationIntensity={2}
      mouseContainer={mouseContainer ?? null}
    >
      <div className="lg-content">{children}</div>
    </LiquidGlass>
  );
}
