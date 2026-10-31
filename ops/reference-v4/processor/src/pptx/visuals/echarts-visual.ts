import { spawn } from 'child_process';
import type { DesignElement } from '../../schemas/render.schema';
import type { NormalizedTheme } from '../theme';

type Chart = Extract<DesignElement, { type: 'chart' }>;
type Design = 'editorial' | 'bold' | 'minimal';
type Option = Record<string, any>;

// eslint-disable-next-line @typescript-eslint/no-var-requires
const echarts = require('echarts') as typeof import('echarts');

const PX_PER_IN = 96;
const RASTER_ZOOM = 3;

/* ---------- color helpers ---------- */
const rgb = (hex: string) => [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16));
const toHex = (c: number[]) => `#${c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
const mix = (a: string, b: string, t: number) => { const x = rgb(a), y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const luminance = (hex: string) => rgb(hex).map((v) => v / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a: string, b: string) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const textOn = (fill: string) => contrast('#000000', fill) > contrast('#FFFFFF', fill) ? '#000000' : '#FFFFFF';
const visibleMark = (color: string, paper: string, ink: string) => {
  if (contrast(color,paper) >= 3) return color;
  for (let step=1;step<=9;step++) { const candidate=mix(color,ink,step/10); if (contrast(candidate,paper)>=3) return candidate; }
  return ink;
};

interface Look {
  design: Design;
  paper: string; ink: string; soft: string; muted: string; grid: string;
  primary: string; secondary: string; accent: string;
  series: string[];
  display: string; body: string;
}

function look(chart: Chart, theme: NormalizedTheme, raw: Record<string, any>): Look {
  const brand = (raw.brand_palette ?? {}) as Record<string, string>;
  const paper = `#${String(brand.background ?? theme.backgroundColor).replace('#', '')}`;
  let ink = `#${String(brand.ink ?? raw.brand_ink_color ?? theme.textColor).replace('#', '')}`;
  if (contrast(ink, paper) < 4.5) ink = contrast('#000000', paper) > contrast('#FFFFFF', paper) ? '#141414' : '#F5F5F0';
  const primary = visibleMark(`#${String(brand.primary ?? theme.primaryColor).replace('#', '')}`,paper,ink);
  const secondary = visibleMark(`#${String(brand.secondary ?? theme.secondaryColor).replace('#', '')}`,paper,ink);
  const accent = visibleMark(`#${theme.accentColor}`,paper,ink);
  const custom = (chart.colors ?? []).map((c) => visibleMark(`#${c.replace('#', '')}`,paper,ink));
  const base = custom.length ? custom : [primary, secondary, accent];
  // Extra series fall back to tints of the brand colors, never to an unrelated rainbow.
  const series = [...base, mix(primary, paper, 0.45), mix(secondary, paper, 0.45), mix(ink, paper, 0.35), mix(primary, ink, 0.4), mix(secondary, paper, 0.7)];
  const design: Design = chart.design && chart.design !== 'auto' ? chart.design : 'editorial';
  return {
    design, paper, ink, primary, secondary, accent, series,
    soft: mix(ink, paper, 0.35), muted: mix(ink, paper, 0.72), grid: mix(ink, paper, 0.86),
    display: theme.fontHeader, body: theme.fontBody,
  };
}

/* ---------- number formatting (pt-BR) ---------- */
function formatter(chart: Chart) {
  const decimals = chart.decimals ?? undefined;
  const plain = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: decimals ?? 2, minimumFractionDigits: decimals ?? 0 });
  return (value: number) => {
    if (!Number.isFinite(value)) return '';
    let text: string;
    const abs = Math.abs(value);
    if (chart.compact && abs >= 1e9) text = `${plain.format(value / 1e9)} bi`;
    else if (chart.compact && abs >= 1e6) text = `${plain.format(value / 1e6)} mi`;
    else if (chart.compact && abs >= 1e4) text = `${plain.format(value / 1e3)} mil`;
    else text = plain.format(value);
    return `${chart.value_prefix ?? ''}${text}${chart.value_suffix ?? ''}`;
  };
}

function highlightIndex(chart: Chart): number {
  if (chart.highlight === undefined || chart.highlight === null) return -1;
  if (typeof chart.highlight === 'number') return chart.highlight;
  return (chart.categories ?? []).indexOf(chart.highlight);
}

/* ---------- shared pieces ---------- */
function baseOption(chart: Chart, l: Look): Option {
  const text = { fontFamily: l.body, color: l.soft, fontSize: 13 };
  return {
    backgroundColor: 'transparent',
    animation: false,
    color: l.series,
    textStyle: text,
    title: chart.title ? {
      text: chart.design === 'bold' ? chart.title.toUpperCase() : chart.title,
      // Room above the cap height so uppercase accents (Á, É, Ó) are not clipped by the image edge.
      left: 0, top: 8,
      textStyle: { fontFamily: l.display, fontWeight: 700, fontSize: 17, color: l.ink },
    } : undefined,
    legend: chart.show_legend ? {
      top: chart.title ? 38 : 4, right: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 12, itemGap: 18,
      textStyle: { fontFamily: l.body, color: l.soft, fontSize: 13 },
    } : undefined,
  };
}

function grid(chart: Chart, horizontal = false): Option {
  const top = (chart.title ? 42 : 8) + (chart.show_legend ? 30 : 0) + 14;
  return { left: horizontal ? 8 : 4, right: horizontal ? 64 : 18, top, bottom: 6, containLabel: true };
}

function categoryAxis(chart: Chart, l: Look, horizontal = false): Option {
  return {
    type: 'category', data: chart.categories, inverse: horizontal,
    axisLine: { show: l.design !== 'minimal' && !horizontal, lineStyle: { color: l.muted } },
    axisTick: { show: false },
    axisLabel: { color: l.soft, fontFamily: l.body, fontSize: 13, fontWeight: l.design === 'bold' ? 700 : 500, margin: 12, interval: (chart.categories?.length ?? 0) <= 12 ? 0 : 'auto', hideOverlap: (chart.categories?.length ?? 0) > 12 },
  };
}

function valueAxis(chart: Chart, l: Look, fmt: (v: number) => string, horizontal = false): Option {
  const showLabels = l.design !== 'editorial' || !chart.show_values;
  return {
    type: 'value', max: chart.max ?? undefined, min: chart.min ?? undefined,
    axisLine: { show: false }, axisTick: { show: false },
    axisLabel: { show: showLabels && !horizontal, color: l.soft, fontFamily: l.body, fontSize: 12, formatter: fmt },
    splitLine: { show: l.design !== 'bold' && !horizontal, lineStyle: { color: l.grid, type: l.design === 'minimal' ? 'solid' : [4, 4], width: 1 } },
  };
}

function targetLine(chart: Chart, l: Look, fmt: (v: number) => string, horizontal = false): Option | undefined {
  if (chart.target_value === undefined || chart.target_value === null) return undefined;
  return {
    silent: true, symbol: 'none',
    lineStyle: { color: l.ink, type: [6, 4], width: 1.5 },
    label: { show: true, position: horizontal ? 'start' : 'insideStartTop', backgroundColor: l.paper, padding: [2, 6], color: l.ink, fontFamily: l.body, fontSize: 12, fontWeight: 700,
      formatter: `${chart.target_label ?? 'Meta'} ${fmt(chart.target_value)}` },
    data: [horizontal ? { xAxis: chart.target_value } : { yAxis: chart.target_value }],
  };
}

const radius = (l: Look) => (l.design === 'bold' ? 8 : l.design === 'editorial' ? 3 : 0);

/* ---------- builders ---------- */
function barLike(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const type = chart.chart_type;
  const horizontal = type === 'bar_horizontal' || type === 'progress';
  const stacked = type === 'bar_stacked';
  const series = chart.series ?? [];
  const hi = highlightIndex(chart);
  const single = series.length === 1;
  const r = radius(l);
  const corner = horizontal ? [0, r, r, 0] : [r, r, 0, 0];
  const option: Option = { ...baseOption(chart, l), grid: grid(chart, horizontal) };
  const cat = categoryAxis(chart, l, horizontal);
  const val = valueAxis(chart, l, fmt, horizontal);
  if (type === 'progress') { val.max = chart.max ?? Math.max(100, ...series.flatMap((s) => s.values)) * 1.08; val.show = false; }
  option.xAxis = horizontal ? val : cat;
  option.yAxis = horizontal ? cat : val;

  if (type === 'waterfall') {
    // First value is the starting total, the next ones are changes; an optional closing total is appended.
    const deltas = series[0]?.values ?? [];
    const categories = [...(chart.categories ?? [])];
    const base: number[] = [], up: any[] = [], down: any[] = [];
    let running = 0;
    deltas.forEach((delta, i) => {
      if (i === 0) { base.push(0); up.push({ value: delta, itemStyle: { color: l.ink } }); down.push('-'); running = delta; return; }
      const start = running;
      running += delta;
      base.push(Math.min(start, running));
      up.push(delta >= 0 ? delta : '-');
      down.push(delta < 0 ? -delta : '-');
    });
    if (chart.waterfall_total) {
      categories.push(chart.waterfall_total_label ?? 'Total');
      base.push(0); up.push({ value: running, itemStyle: { color: l.ink } }); down.push('-');
    }
    cat.data = categories;
    const label = (sign: string, position: string) => ({ show: true, position, color: l.ink, fontFamily: l.body, fontWeight: 700, fontSize: 13,
      formatter: (p: any) => (typeof p.value === 'number' ? `${sign}${fmt(p.value)}` : '') });
    option.series = [
      { type: 'bar', stack: 'w', itemStyle: { color: 'transparent' }, emphasis: { disabled: true }, silent: true, data: base },
      { type: 'bar', stack: 'w', name: 'Alta', barMaxWidth: 56, itemStyle: { color: l.primary, borderRadius: r }, data: up, label: label('', 'top') },
      { type: 'bar', stack: 'w', name: 'Queda', barMaxWidth: 56, itemStyle: { color: l.secondary, borderRadius: r }, data: down, label: label('−', 'bottom') },
    ];
    return option;
  }

  option.series = series.map((s, si) => {
    const isLine = type === 'combo' && (s.kind === 'line' || (s.kind === undefined && si > 0));
    if (isLine) {
      return {
        type: 'line', name: s.name, data: s.values, yAxisIndex: s.axis === 'right' ? 1 : 0, smooth: 0.35, symbol: 'circle', symbolSize: 8,
        lineStyle: { width: l.design === 'bold' ? 4 : 2.5, color: l.series[si % l.series.length] }, itemStyle: { color: l.series[si % l.series.length] },
        label: { show: chart.show_values, position: 'top', color: l.ink, fontFamily: l.body, fontSize: 12, fontWeight: 600, formatter: (p: any) => fmt(p.value) },
      };
    }
    const color = l.series[si % l.series.length];
    const data = s.values.map((value, ci) => {
      if (!single || hi < 0) return value;
      return { value, itemStyle: { color: ci === hi ? l.primary : mix(l.primary, l.paper, l.design === 'bold' ? 0.55 : 0.68) } };
    });
    return {
      type: 'bar', name: s.name, data, stack: stacked ? 'total' : undefined, barMaxWidth: horizontal ? 34 : 64, barGap: '18%', barCategoryGap: '38%',
      itemStyle: { color, borderRadius: stacked ? 0 : corner },
      showBackground: type === 'progress', backgroundStyle: { color: mix(l.ink, l.paper, 0.92), borderRadius: corner },
      label: {
        show: chart.show_values && !stacked, position: type === 'combo' ? 'insideBottom' : horizontal ? 'right' : 'top', distance: 8,
        color: type === 'combo' ? textOn(color) : l.ink, fontFamily: l.design === 'bold' ? l.display : l.body, fontSize: l.design === 'bold' ? 16 : 13, fontWeight: 700,
        formatter: (p: any) => (type === 'progress' && chart.value_suffix === undefined ? `${fmt(p.value)}%` : fmt(p.value)),
      },
      markLine: si === 0 ? (type === 'progress' && chart.target_value === undefined ? targetLine({ ...chart, target_value: 100, target_label: chart.target_label ?? 'Meta', value_suffix: chart.value_suffix ?? '%' }, l, (v) => `${new Intl.NumberFormat('pt-BR').format(v)}%`, horizontal) : targetLine(chart, l, fmt, horizontal)) : undefined,
    };
  });
  if (type === 'combo' && series.some((s) => s.axis === 'right')) {
    option.yAxis = [val, { ...valueAxis(chart, l, fmt), splitLine: { show: false }, axisLabel: { show: true, color: l.soft, fontFamily: l.body, fontSize: 12, formatter: fmt } }];
  }
  return option;
}

function lineLike(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const area = chart.chart_type === 'area' || chart.chart_type === 'area_stacked';
  const stacked = chart.chart_type === 'area_stacked';
  const multi = (chart.series?.length ?? 0) > 1;
  const option: Option = { ...baseOption(chart, l), grid: { ...grid(chart), left: 22, right: 28 }, xAxis: { ...categoryAxis(chart, l), boundaryGap: ['3%', '3%'] }, yAxis: valueAxis(chart, l, fmt) };
  option.series = (chart.series ?? []).map((s, si) => {
    const color = l.series[si % l.series.length];
    const last = s.values.length - 1;
    return {
      type: 'line', name: s.name, data: s.values, smooth: l.design === 'minimal' ? false : 0.3, stack: stacked ? 'total' : undefined,
      symbol: 'circle', symbolSize: (_v: number, p: any) => (p.dataIndex === last ? 11 : l.design === 'bold' ? 7 : 0), showSymbol: true,
      lineStyle: { width: l.design === 'bold' ? 4.5 : l.design === 'minimal' ? 1.8 : 3, color }, itemStyle: { color, borderColor: l.paper, borderWidth: 2 },
      areaStyle: area ? { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${color}${stacked ? 'CC' : '66'}` }, { offset: 1, color: `${color}05` }] } } : undefined,
      label: {
        show: chart.show_values || l.design === 'editorial', color: l.ink, fontFamily: l.body, fontWeight: 700, fontSize: 13, position: 'top', distance: 10,
        formatter: (p: any) => ((chart.show_values && !multi) || p.dataIndex === last ? fmt(p.value) : ''),
      },
      endLabel: (chart.series?.length ?? 0) > 1 && !chart.show_legend ? { show: true, formatter: s.name, color, fontFamily: l.body, fontWeight: 700, fontSize: 12, distance: 10 } : undefined,
      markLine: si === 0 ? targetLine(chart, l, fmt) : undefined,
    };
  });
  if ((chart.series?.length ?? 0) > 1 && !chart.show_legend) option.grid.right = 90;
  return option;
}

function pieLike(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const s = chart.series?.[0];
  const values = s?.values ?? [];
  const total = values.reduce((a, b) => a + b, 0);
  const hi = highlightIndex(chart);
  const kind = chart.chart_type;
  const data = (chart.categories ?? []).map((name, i) => ({
    name, value: values[i],
    itemStyle: hi >= 0 ? { color: i === hi ? l.primary : mix(l.ink, l.paper, 0.55 + (i % 3) * 0.12) } : undefined,
  }));
  const option: Option = { ...baseOption(chart, l) };
  const top = chart.title ? 34 : 0;
  option.series = [{
    type: 'pie', data, startAngle: 90,
    radius: kind === 'pie' ? ['0%', top ? '64%' : '72%'] : kind === 'rose' ? ['18%', top ? '70%' : '78%'] : [`${chart.hole_size ?? 58}%`, top ? '72%' : '82%'],
    center: [chart.show_legend ? '38%' : '50%', top ? '58%' : '50%'],
    roseType: kind === 'rose' ? 'area' : undefined,
    padAngle: l.design === 'bold' ? 2 : 1, itemStyle: { borderRadius: l.design === 'bold' ? 8 : 2, borderColor: l.paper, borderWidth: kind === 'pie' ? 2 : 0 },
    label: chart.show_legend ? { show: false } : {
      show: true, color: l.ink, fontFamily: l.body, fontSize: 13, lineHeight: 18,
      formatter: (p: any) => `{n|${p.name}}\n{v|${chart.show_percent === false ? fmt(p.value) : `${Math.round(p.percent)}%`}}`,
      rich: { n: { color: l.soft, fontFamily: l.body, fontSize: 12 }, v: { color: l.ink, fontFamily: l.display, fontSize: 17, fontWeight: 700 } },
    },
    labelLine: { length: 12, length2: 14, lineStyle: { color: l.muted } },
  }];
  if (chart.show_legend) option.legend = { ...option.legend, orient: 'vertical', right: 0, top: 'middle', formatter: (n: string) => `${n}  ${fmt(values[(chart.categories ?? []).indexOf(n)])}` };
  if (kind === 'doughnut') {
    option.graphic = [{
      type: 'group', left: chart.show_legend ? '38%' : 'center', top: 'middle', bounding: 'raw',
      children: [
        { type: 'text', style: { text: chart.center_label ?? fmt(total), fontFamily: l.display, fontWeight: 700, fontSize: l.design === 'bold' ? 30 : 26, fill: l.ink, textAlign: 'center', textVerticalAlign: 'bottom' } },
        { type: 'text', top: 6, style: { text: chart.center_caption ?? 'total', fontFamily: l.body, fontWeight: 500, fontSize: 13, fill: l.soft, textAlign: 'center', textVerticalAlign: 'top' } },
      ],
    }];
  }
  return option;
}

function radar(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const all = (chart.series ?? []).flatMap((s) => s.values);
  const max = chart.max ?? Math.max(...all) * 1.15;
  return {
    ...baseOption(chart, l),
    radar: {
      indicator: (chart.categories ?? []).map((name) => ({ name, max })), radius: '68%', center: ['50%', '56%'], splitNumber: 4, shape: l.design === 'bold' ? 'polygon' : 'circle',
      axisName: { color: l.soft, fontFamily: l.body, fontSize: 13, fontWeight: 600 },
      splitLine: { lineStyle: { color: l.grid } }, splitArea: { show: false }, axisLine: { lineStyle: { color: l.grid } },
    },
    series: [{
      type: 'radar', symbol: 'circle', symbolSize: 6,
      data: (chart.series ?? []).map((s, i) => ({ name: s.name, value: s.values, lineStyle: { width: 2.5, color: l.series[i] }, itemStyle: { color: l.series[i] }, areaStyle: { color: `${l.series[i]}33` },
        label: { show: chart.show_values, color: l.ink, fontFamily: l.body, fontSize: 12, formatter: (p: any) => fmt(p.value) } })),
    }],
  };
}

function funnel(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const values = chart.series?.[0]?.values ?? [];
  const n = values.length;
  return {
    ...baseOption(chart, l),
    series: [{
      type: 'funnel', top: chart.title ? 40 : 6, bottom: 6, left: '6%', width: '88%', sort: 'descending', gap: 4, minSize: '18%',
      data: (chart.categories ?? []).map((name, i) => {
        const fill=mix(l.primary,l.paper,(i/Math.max(1,n-1))*0.6);
        return { name,value:values[i],itemStyle:{color:fill,borderRadius:radius(l)},label:{color:textOn(fill)} };
      }),
      label: { show: true, position: 'inside', fontFamily: l.body, fontSize: 14, fontWeight: 700, color: l.paper, formatter: (p: any) => `${p.name}  ${fmt(p.value)}` },
    }],
  };
}

function gauge(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const value = chart.value ?? chart.series?.[0]?.values?.[0] ?? 0;
  const max = chart.max ?? 100;
  return {
    ...baseOption(chart, l),
    series: [{
      type: 'gauge', startAngle: 220, endAngle: -40, min: chart.min ?? 0, max, radius: '92%', center: ['50%', '58%'],
      progress: { show: true, width: l.design === 'bold' ? 26 : 16, roundCap: l.design !== 'minimal', itemStyle: { color: l.primary } },
      axisLine: { roundCap: l.design !== 'minimal', lineStyle: { width: l.design === 'bold' ? 26 : 16, color: [[1, mix(l.ink, l.paper, 0.9)]] } },
      pointer: { show: false }, axisTick: { show: false }, splitLine: { show: false }, axisLabel: { show: false },
      anchor: { show: false }, title: { show: true, offsetCenter: [0, '34%'], color: l.soft, fontFamily: l.body, fontSize: 14 },
      detail: { valueAnimation: false, offsetCenter: [0, '0%'], color: l.ink, fontFamily: l.display, fontSize: l.design === 'bold' ? 46 : 38, fontWeight: 700, formatter: (v: number) => fmt(v) },
      data: [{ value, name: chart.center_caption ?? chart.series?.[0]?.name ?? '' }],
    }],
  };
}

function scatter(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const points = chart.points ?? [];
  const groups = [...new Set(points.map((p) => p.group ?? ''))];
  const sizes = points.map((p) => p.size ?? 1);
  const maxSize = Math.max(...sizes, 1);
  return {
    ...baseOption(chart, l), grid: { ...grid(chart), top: grid(chart).top + 18, right: chart.x_label ? 96 : 24 },
    xAxis: { ...valueAxis(chart, l, fmt), name: chart.x_label, nameLocation: 'end', nameGap: 4, nameTextStyle: { color: l.soft, fontFamily: l.body }, axisLabel: { show: true, color: l.soft, fontFamily: l.body, fontSize: 12 }, max: undefined, min: undefined },
    yAxis: { ...valueAxis(chart, l, fmt), name: chart.y_label, nameLocation: 'end', nameGap: 10, nameTextStyle: { color: l.soft, fontFamily: l.body, align: 'left' }, axisLabel: { show: true, color: l.soft, fontFamily: l.body, fontSize: 12 } },
    legend: groups.length > 1 ? { ...(baseOption(chart, l).legend ?? {}), show: true, top: chart.title ? 30 : 0, right: 0, textStyle: { fontFamily: l.body, color: l.soft } } : undefined,
    series: groups.map((group, gi) => ({
      type: 'scatter', name: group || 'Dados',
      symbolSize: (v: number[]) => (chart.chart_type === 'bubble' ? 12 + (v[2] / maxSize) * 46 : 12),
      itemStyle: { color: `${l.series[gi]}${chart.chart_type === 'bubble' ? 'B3' : 'E6'}`, borderColor: l.paper, borderWidth: 1.5 },
      data: points.filter((p) => (p.group ?? '') === group).map((p) => ({ value: [p.x, p.y, p.size ?? 1], name: p.label })),
      label: { show: true, position: 'top', color: l.ink, fontFamily: l.body, fontSize: 12, fontWeight: 600, formatter: (p: any) => p.name ?? '' },
    })),
  };
}

function heatmap(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const rows = chart.series ?? [];
  const cells = rows.flatMap((s, y) => s.values.map((v, x) => [x, y, v]));
  const values = cells.map((d) => d[2]);
  const low=Math.min(...values),high=Math.max(...values);
  const data=cells.map((value)=>{
    const t=high===low?0.5:(value[2]-low)/(high-low);
    const fill=mix(mix(l.primary,l.paper,0.9),l.primary,t);
    return { value,itemStyle:{color:fill},label:{color:textOn(fill)} };
  });
  return {
    ...baseOption(chart, l), grid: { ...grid(chart), bottom: 8 },
    xAxis: { ...categoryAxis(chart, l), splitArea: { show: false } },
    yAxis: { type: 'category', data: rows.map((s) => s.name), axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: l.soft, fontFamily: l.body, fontSize: 13 } },
    visualMap: { show: false, min: low, max: high, inRange: { color: [mix(l.primary,l.paper,0.9),l.primary] } },
    series: [{
      type: 'heatmap', data, itemStyle: { borderColor: l.paper, borderWidth: 3, borderRadius: radius(l) },
      label: { show: chart.show_values !== false, fontFamily: l.body, fontSize: 13, fontWeight: 700, color: l.ink, formatter: (p: any) => fmt(p.value[2]) },
    }],
  };
}

function hierarchy(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  const decorate=(nodes: any[],parentColor?: string): any[]=>nodes.map((node,index)=>{
    const fill=parentColor ? mix(parentColor,l.paper,Math.min(0.45,index*0.18)) : l.series[index%l.series.length];
    return { ...node,itemStyle:{color:fill},label:{color:textOn(fill)},...(node.children?{children:decorate(node.children,fill)}:{}) };
  });
  const tree = decorate(chart.tree ?? []);
  if (chart.chart_type === 'sunburst') {
    return {
      ...baseOption(chart, l),
      series: [{
        type: 'sunburst', data: tree, radius: ['14%', '92%'], center: ['50%', '54%'], sort: undefined,
        itemStyle: { borderColor: l.paper, borderWidth: 2, borderRadius: radius(l) },
        label: { color: l.paper, fontFamily: l.body, fontSize: 12, fontWeight: 700, minAngle: 8 },
        levels: [{}, { itemStyle: { color: undefined } }],
      }],
    };
  }
  return {
    ...baseOption(chart, l),
    series: [{
      type: 'treemap', data: tree, top: chart.title ? 36 : 0, left: 0, right: 0, bottom: 0, roam: false, nodeClick: false, breadcrumb: { show: false },
      itemStyle: { borderColor: l.paper, borderWidth: 4, gapWidth: 4, borderRadius: radius(l) },
      label: { show: true, fontFamily: l.body, fontSize: 14, fontWeight: 700, color: l.paper, formatter: (p: any) => `${p.name}\n${fmt(p.value)}`, lineHeight: 20 },
      upperLabel: { show: false },
      levels: [{ colorSaturation: [0.35, 0.6] }],
    }],
  };
}

function sankey(chart: Chart, l: Look, fmt: (v: number) => string): Option {
  return {
    ...baseOption(chart, l),
    series: [{
      type: 'sankey', top: chart.title ? 40 : 8, bottom: 8, left: 4, right: 120, nodeWidth: 14, nodeGap: 14, draggable: false,
      data: (chart.nodes ?? []).map((n, i) => ({ name: n.name, itemStyle: { color: l.series[i % l.series.length], borderWidth: 0 } })),
      links: chart.links ?? [],
      lineStyle: { color: 'gradient', opacity: 0.32, curveness: 0.5 },
      label: { color: l.ink, fontFamily: l.body, fontSize: 13, fontWeight: 600, formatter: (p: any) => `${p.name}${p.value ? `  ${fmt(p.value)}` : ''}` },
    }],
  };
}

export function buildChartOption(chart: Chart, theme: NormalizedTheme, raw: Record<string, any> = {}): Option {
  const l = look(chart, theme, raw);
  const fmt = formatter(chart);
  switch (chart.chart_type) {
    case 'line': case 'area': case 'area_stacked': return lineLike(chart, l, fmt);
    case 'pie': case 'doughnut': case 'rose': return pieLike(chart, l, fmt);
    case 'radar': return radar(chart, l, fmt);
    case 'funnel': return funnel(chart, l, fmt);
    case 'gauge': return gauge(chart, l, fmt);
    case 'scatter': case 'bubble': return scatter(chart, l, fmt);
    case 'heatmap': return heatmap(chart, l, fmt);
    case 'treemap': case 'sunburst': return hierarchy(chart, l, fmt);
    case 'sankey': return sankey(chart, l, fmt);
    default: return barLike(chart, l, fmt);
  }
}

export function renderChartSvg(chart: Chart, theme: NormalizedTheme, raw: Record<string, any>, widthIn: number, heightIn: number): string {
  const width = Math.max(120, Math.round(widthIn * PX_PER_IN));
  const height = Math.max(80, Math.round(heightIn * PX_PER_IN));
  const instance = echarts.init(null, null, { renderer: 'svg', ssr: true, width, height });
  try {
    instance.setOption(buildChartOption(chart, theme, raw));
    return instance.renderToSVGString();
  } finally {
    instance.dispose();
  }
}

const pngLimit = Math.max(1, Math.min(2, Number(process.env.PROCESSOR_MAX_CHARTS) || 1));
let pngActive = 0;
const pngWaiters: Array<() => void> = [];

/** Rasterizes through rsvg-convert with bounded concurrency on the shared VPS. */
export async function svgToPng(svg: string, zoom = RASTER_ZOOM): Promise<Buffer> {
  if (pngActive >= pngLimit) await new Promise<void>((resolve) => pngWaiters.push(resolve));
  else pngActive += 1;
  try { return await new Promise<Buffer>((resolve, reject) => {
    const child = spawn('rsvg-convert', ['--format=png', `--zoom=${zoom}`, '--background-color=none'], { stdio: ['pipe', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];
    let error = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('rsvg-convert timed out')); }, 30000);
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => { error += chunk.toString(); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.stdin.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(Buffer.concat(chunks));
      else reject(new Error(`rsvg-convert failed (${code}): ${error.slice(0, 300)}`));
    });
    child.stdin.end(svg);
  }); } finally {
    const next = pngWaiters.shift();
    if (next) next(); else pngActive -= 1;
  }
}

export async function renderChartPng(chart: Chart, theme: NormalizedTheme, raw: Record<string, any>, widthIn: number, heightIn: number): Promise<Buffer> {
  return svgToPng(renderChartSvg(chart, theme, raw, widthIn, heightIn));
}
