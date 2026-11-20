import { LineChart, PieChart } from 'echarts/charts';
import { GridComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';
import { useTheme } from '../lib/theme';

echarts.use([LineChart, PieChart, GridComponent, TooltipComponent, CanvasRenderer]);

export { echarts };

export interface ChartTokens {
  primary: string;
  azure: string;
  yellow: string;
  green: string;
  red: string;
  purple: string;
  text: string;
  textMuted: string;
  borderLight: string;
  bgSurface: string;
}

// Same token read and base option as Gentelella's src/v4/charts.js.
function readTokens(): ChartTokens {
  const cs = getComputedStyle(document.documentElement);
  const get = (name: string) => cs.getPropertyValue(name).trim();
  return {
    primary: get('--primary'),
    azure: get('--azure'),
    yellow: get('--yellow'),
    green: get('--green'),
    red: get('--red'),
    purple: get('--purple'),
    text: get('--text'),
    textMuted: get('--text-muted'),
    borderLight: get('--border-color-light'),
    bgSurface: get('--bg-surface'),
  };
}

export const CHART_FONT = "'Inter Variable', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif";

export function baseOption(t: ChartTokens) {
  return {
    textStyle: { fontFamily: CHART_FONT, fontSize: 11, color: t.textMuted },
    grid: { left: 36, right: 12, top: 16, bottom: 28, containLabel: false },
    tooltip: {
      backgroundColor: t.bgSurface,
      borderColor: t.borderLight,
      borderWidth: 1,
      padding: [8, 10],
      textStyle: { color: t.text, fontSize: 12, fontFamily: CHART_FONT },
      extraCssText: 'box-shadow: 0 2px 8px rgba(30,38,51,0.08); border-radius: 6px;',
    },
  };
}

interface EChartProps {
  build: (tokens: ChartTokens) => echarts.EChartsCoreOption;
  // Rebuild the chart when this value changes.
  dataKey: string;
  label: string;
}

export function EChart({ build, dataKey, label }: EChartProps) {
  const ref = useRef<HTMLDivElement>(null);
  const theme = useTheme();
  const buildRef = useRef(build);
  buildRef.current = build;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const chart = echarts.init(el);
    chart.setOption(buildRef.current(readTokens()));
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(el);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [theme, dataKey]);

  return <div ref={ref} role="img" aria-label={label} style={{ width: '100%', height: '100%' }} />;
}
