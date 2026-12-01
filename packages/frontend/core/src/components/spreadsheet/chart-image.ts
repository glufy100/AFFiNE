import type { ChartSnapshot } from './chart-model';

export const chartWidth = 640;
export const chartHeight = 340;
const palette = [
  '#2168d4',
  '#11856c',
  '#cb5623',
  '#7547af',
  '#ad3260',
  '#007a8c',
];
const svgNamespace = 'http://www.w3.org/2000/svg';

export function renderChart(chart: ChartSnapshot) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  svg.setAttribute('viewBox', `0 0 ${chartWidth} ${chartHeight}`);
  svg.setAttribute('width', String(chartWidth));
  svg.setAttribute('height', String(chartHeight));
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', chart.title || 'Graphique');
  svg.setAttribute('font-family', 'system-ui, sans-serif');

  function draw<K extends keyof SVGElementTagNameMap>(
    tag: K,
    attrs: Record<string, string | number>,
    text?: string
  ) {
    const node = document.createElementNS(svgNamespace, tag);
    for (const [key, value] of Object.entries(attrs)) {
      node.setAttribute(key, String(value));
    }
    if (text !== undefined) node.textContent = text;
    svg.append(node);
    return node;
  }

  draw('rect', {
    width: chartWidth,
    height: chartHeight,
    rx: 12,
    fill: '#fff',
  });
  draw(
    'text',
    { x: 22, y: 35, fill: '#253247', 'font-size': 20, 'font-weight': 600 },
    chart.title.slice(0, 58) || 'Graphique'
  );
  const points =
    chart.type === 'pie'
      ? chart.points.filter(({ value }) => value > 0)
      : chart.points;
  if (!points.length) {
    draw(
      'text',
      { x: 320, y: 172, 'text-anchor': 'middle', fill: '#546176' },
      chart.type === 'pie'
        ? 'Aucune valeur positive'
        : 'Aucune valeur numérique'
    );
    return svg;
  }

  const scale = Math.max(...points.map(({ value }) => Math.abs(value))) || 1;
  const values = points.map(({ value }) => value / scale);
  const color = (index: number) => palette[index % palette.length];
  const addTooltip = (node: SVGElement, index: number) => {
    const tooltip = document.createElementNS(svgNamespace, 'title');
    tooltip.textContent = `${points[index].label} · ${points[index].value}`;
    node.append(tooltip);
  };
  if (chart.type === 'pie') {
    const total = values.reduce((sum, value) => sum + value, 0);
    const point = (angle: number) =>
      `${222 + 124 * Math.cos(angle)} ${188 + 124 * Math.sin(angle)}`;
    let start = -Math.PI / 2;
    values.forEach((value, index) => {
      const radians = (value / total) * Math.PI * 2;
      if (radians <= 0) return;
      const end = start + radians;
      const fill = color(index);
      const slice =
        radians >= Math.PI * 2 - 1e-10
          ? draw('circle', { cx: 222, cy: 188, r: 124, fill })
          : draw('path', {
              d: `M 222 188 L ${point(start)} A 124 124 0 ${radians > Math.PI ? 1 : 0} 1 ${point(end)} Z`,
              fill,
            });
      addTooltip(slice, index);
      start = end;
      if (index >= 9) return;
      draw('rect', { x: 409, y: 78 + index * 24, width: 10, height: 10, fill });
      draw(
        'text',
        { x: 428, y: 88 + index * 24, fill: '#253247', 'font-size': 13 },
        points[index].label.slice(0, 23)
      );
    });
    if (points.length > 9)
      draw(
        'text',
        { x: 428, y: 305, fill: '#546176', 'font-size': 12 },
        `+${points.length - 9} catégories`
      );
    return svg;
  }

  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values) || (low === 0 ? 1 : 0);
  const slot = 534 / points.length;
  const x = (index: number) => 78 + slot * (index + 0.5);
  const y = (value: number) => 278 - (216 * (value - low)) / (high - low);
  const zero = y(0);
  for (let index = 0; index <= 4; index++) {
    const level = high - ((high - low) * index) / 4;
    const top = 62 + 54 * index;
    draw('path', { d: `M 78 ${top} H 612`, stroke: '#e1e7ef' });
    draw(
      'text',
      {
        x: 72,
        y: top + 4,
        'text-anchor': 'end',
        fill: '#546176',
        'font-size': 12,
      },
      Number((level * scale).toPrecision(3))
        .toString()
        .slice(0, 10)
    );
  }
  draw('path', { d: `M 78 ${zero} H 612`, stroke: '#9aa5b7' });
  if (chart.type === 'line') {
    draw('polyline', {
      points: values.map((value, index) => `${x(index)},${y(value)}`).join(' '),
      fill: 'none',
      stroke: color(0),
      'stroke-width': 3,
    });
  }
  values.forEach((value, index) => {
    const at = y(value);
    const mark =
      chart.type === 'bar'
        ? draw('rect', {
            x: x(index) - slot * 0.32,
            y: Math.min(zero, at),
            width: slot * 0.64,
            height: Math.max(1, Math.abs(zero - at)),
            fill: color(index),
          })
        : draw('circle', {
            cx: x(index),
            cy: at,
            r: points.length > 30 ? 2 : 4,
            fill: color(0),
          });
    addTooltip(mark, index);
    if (index % Math.ceil(points.length / 6) === 0)
      draw(
        'text',
        {
          x: x(index),
          y: 303,
          'text-anchor': 'middle',
          fill: '#546176',
          'font-size': 11,
        },
        points[index].label.slice(0, 10)
      );
  });
  return svg;
}

export function svgFile(svg: SVGSVGElement) {
  return new Blob([new XMLSerializer().serializeToString(svg)], {
    type: 'image/svg+xml;charset=utf-8',
  });
}

export async function chartPng(svg: SVGSVGElement) {
  const url = URL.createObjectURL(svgFile(svg));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = chartWidth * 2;
    canvas.height = chartHeight * 2;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas 2D indisponible');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        blob =>
          blob ? resolve(blob) : reject(new Error('Export PNG impossible')),
        'image/png'
      )
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}
