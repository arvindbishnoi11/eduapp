/**
 * Dependency-free SVG charts with entrance animation.
 * All charts respect prefers-reduced-motion.
 */
import { h } from "./dom.js";
import { fmtCompact } from "./format.js";

const reduceMotion = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Web Animations API is missing in some embedded/older browsers — never throw. */
const canAnimate = el => typeof el?.animate === "function";

function frame(height) {
  const width = 640;
  return { width, height, vb: `0 0 ${width} ${height}` };
}

function maxOf(points) {
  return Math.max(1, ...points.map(p => Number(p.value) || 0));
}

function niceMax(value) {
  if (value <= 5) return 5;
  const magnitude = Math.pow(10, Math.floor(Math.log10(value)));
  const normalised = value / magnitude;
  const step = normalised <= 1 ? 1 : normalised <= 2 ? 2 : normalised <= 5 ? 5 : 10;
  return step * magnitude;
}

/**
 * Line/area chart.
 * @param {Array<{label:string,value:number}>} data
 */
export function lineChart(data, { height = 190, color = "#8b5cf6", area = true, showDots = true, valueFormat = fmtCompact } = {}) {
  const points = Array.isArray(data) ? data : [];
  const { width, vb } = frame(height);
  const padL = 34, padR = 10, padT = 12, padB = 24;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const max = niceMax(maxOf(points));
  const stepX = points.length > 1 ? innerW / (points.length - 1) : innerW;
  const x = i => padL + (points.length > 1 ? i * stepX : innerW / 2);
  const y = v => padT + innerH - (Math.max(0, Number(v) || 0) / max) * innerH;

  const svg = h("svg", { class: "chart", viewBox: vb, preserveAspectRatio: "none", role: "img", "aria-label": "Line chart" });
  svg.style.height = `${height}px`;

  const defs = h("defs");
  const gradient = h("linearGradient", { id: "areaGradient", x1: "0", y1: "0", x2: "0", y2: "1" });
  gradient.append(
    h("stop", { offset: "0%", "stop-color": color, "stop-opacity": ".35" }),
    h("stop", { offset: "100%", "stop-color": color, "stop-opacity": "0" })
  );
  defs.append(gradient);

  for (let i = 0; i <= 3; i++) {
    const gy = padT + (innerH / 3) * i;
    defs.append(h("line", { class: "grid-line", x1: padL, y1: gy, x2: width - padR, y2: gy }));
    const label = h("text", { x: 4, y: gy + 3 }, fmtCompact(max - (max / 3) * i));
    svg.append(label);
  }

  if (points.length) {
    const coords = points.map((p, i) => [x(i), y(p.value)]);
    const path = coords.map(([cx, cy], i) => `${i ? "L" : "M"}${cx.toFixed(1)},${cy.toFixed(1)}`).join(" ");
    if (area) {
      const areaPath = `${path} L${coords[coords.length - 1][0].toFixed(1)},${(padT + innerH).toFixed(1)} L${coords[0][0].toFixed(1)},${(padT + innerH).toFixed(1)} Z`;
      svg.append(h("path", { class: "area", d: areaPath }));
    }
    const line = h("path", { class: "line-path", d: path });
    if (!reduceMotion() && coords.length > 1 && canAnimate(line)) {
      const length = coords.reduce((sum, [cx, cy], i) => {
        if (!i) return 0;
        const [px, py] = coords[i - 1];
        return sum + Math.hypot(cx - px, cy - py);
      }, 0);
      line.style.strokeDasharray = `${length}`;
      line.style.strokeDashoffset = `${length}`;
      line.animate([{ strokeDashoffset: length }, { strokeDashoffset: 0 }], { duration: 900, easing: "cubic-bezier(.22,.61,.36,1)", fill: "forwards" });
    }
    svg.append(line);
    if (showDots) {
      for (const [cx, cy] of coords) svg.append(h("circle", { class: "point", cx, cy, r: 3 }));
    }
    // x labels (thinned)
    const every = Math.max(1, Math.ceil(points.length / 6));
    points.forEach((p, i) => {
      if (i % every) return;
      svg.append(h("text", { x: x(i), y: height - 6, "text-anchor": "middle" }, p.label));
    });
  } else {
    svg.append(h("text", { x: width / 2, y: height / 2, "text-anchor": "middle" }, "No data for this period yet"));
  }

  svg.prepend(defs);
  return wrap(svg, points, valueFormat);
}

/** Horizontal bar list (used for leaderboards, popularity, engagement). */
export function barList(items, { max = null, valueFormat = fmtCompact, emptyText = "No data yet" } = {}) {
  const rows = Array.isArray(items) ? items : [];
  if (!rows.length) return h("p", { class: "muted small", text: emptyText });
  const top = max || Math.max(1, ...rows.map(r => Number(r.value) || 0));
  const wrapEl = h("div", { class: "stack" });
  for (const row of rows) {
    const pct = Math.max(2, Math.round((Number(row.value) || 0) / top * 100));
    wrapEl.append(h("div", { class: "hbar-row" },
      h("span", { class: "truncate", title: row.label, text: row.label || "—" }),
      h("div", { class: "progress" }, h("span", { style: `width:${pct}%` })),
      h("b", { text: valueFormat(row.value) })
    ));
  }
  return wrapEl;
}

/** Vertical bar chart for daily series. */
export function barChart(data, { height = 190, valueFormat = fmtCompact } = {}) {
  const points = Array.isArray(data) ? data : [];
  const { width, vb } = frame(height);
  const padL = 34, padR = 8, padT = 12, padB = 24;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;
  const max = niceMax(maxOf(points));
  const slot = points.length ? innerW / points.length : innerW;
  const barW = Math.max(3, Math.min(28, slot * 0.6));

  const svg = h("svg", { class: "chart", viewBox: vb, preserveAspectRatio: "none", role: "img", "aria-label": "Bar chart" });
  svg.style.height = `${height}px`;
  const defs = h("defs");
  const lg = h("linearGradient", { id: "barGradient", x1: "0", y1: "0", x2: "0", y2: "1" });
  lg.append(h("stop", { offset: "0%", "stop-color": "#a78bfa" }), h("stop", { offset: "100%", "stop-color": "#6366f1" }));
  defs.append(lg);

  for (let i = 0; i <= 3; i++) {
    const gy = padT + (innerH / 3) * i;
    defs.append(h("line", { class: "grid-line", x1: padL, y1: gy, x2: width - padR, y2: gy }));
    svg.append(h("text", { x: 4, y: gy + 3 }, fmtCompact(max - (max / 3) * i)));
  }

  if (!points.length) {
    svg.append(h("text", { x: width / 2, y: height / 2, "text-anchor": "middle" }, "No data for this period yet"));
  }

  points.forEach((p, i) => {
    const value = Math.max(0, Number(p.value) || 0);
    const barH = (value / max) * innerH;
    const bx = padL + slot * i + (slot - barW) / 2;
    const by = padT + innerH - barH;
    const rect = h("rect", { class: "bar", x: bx, y: padT + innerH, width: barW, height: 0, rx: Math.min(4, barW / 2) });
    if (!reduceMotion()) {
      requestAnimationFrame(() => {
        rect.setAttribute("y", by);
        rect.setAttribute("height", Math.max(0, barH));
      });
    } else {
      rect.setAttribute("y", by);
      rect.setAttribute("height", Math.max(0, barH));
    }
    svg.append(rect);
    const every = Math.max(1, Math.ceil(points.length / 7));
    if (i % every === 0) svg.append(h("text", { x: bx + barW / 2, y: height - 6, "text-anchor": "middle" }, p.label));
  });

  svg.prepend(defs);
  return wrap(svg, points, valueFormat);
}

function wrap(svg, points, valueFormat) {
  const holder = h("div", { class: "chart-holder", style: "position:relative" });
  holder.appendChild(svg);
  holder.addEventListener("mousemove", event => {
    const rect = svg.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    const index = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    const point = points[index];
    if (!point) return;
    let tip = holder.querySelector(".chart-tip");
    if (!tip) {
      tip = h("div", { class: "chart-tip" });
      holder.appendChild(tip);
    }
    tip.textContent = `${point.label}: ${valueFormat(point.value)}`;
    tip.style.left = `${Math.min(rect.width - 60, Math.max(60, event.clientX - rect.left))}px`;
    tip.style.top = `${event.clientY - rect.top}px`;
  });
  holder.addEventListener("mouseleave", () => holder.querySelector(".chart-tip")?.remove());
  return holder;
}

/** Donut chart for distributions. */
export function donutChart(segments, { size = 132, thickness = 16, centerLabel = "", centerValue = "" } = {}) {
  const items = (Array.isArray(segments) ? segments : []).filter(s => Number(s.value) > 0);
  const total = items.reduce((sum, s) => sum + Number(s.value || 0), 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const svg = h("svg", { viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: "img", "aria-label": "Distribution chart" });
  let offset = 0;
  const palette = ["#8b5cf6", "#22d3ee", "#34d399", "#fbbf24", "#fb7185", "#60a5fa", "#a78bfa"];
  items.forEach((segment, i) => {
    const fraction = total ? Number(segment.value) / total : 0;
    const circle = h("circle", {
      cx: size / 2, cy: size / 2, r: radius, fill: "none",
      stroke: segment.color || palette[i % palette.length],
      "stroke-width": thickness,
      "stroke-dasharray": `${fraction * circumference} ${circumference}`,
      "stroke-dashoffset": -offset * circumference,
      "stroke-linecap": "butt",
      transform: `rotate(-90 ${size / 2} ${size / 2})`
    });
    if (!reduceMotion()) {
      circle.style.opacity = "0";
      requestAnimationFrame(() => { circle.style.transition = "opacity .5s ease"; circle.style.opacity = "1"; });
    }
    offset += fraction;
    svg.appendChild(circle);
  });
  if (!items.length) {
    svg.appendChild(h("circle", { cx: size / 2, cy: size / 2, r: radius, fill: "none", stroke: "var(--surface-3)", "stroke-width": thickness }));
  }
  if (centerValue) {
    svg.appendChild(h("text", { x: size / 2, y: size / 2 - 2, "text-anchor": "middle", style: "fill:var(--text);font-size:20px;font-weight:700;font-family:var(--font-display)" }, String(centerValue)));
  }
  if (centerLabel) {
    svg.appendChild(h("text", { x: size / 2, y: size / 2 + 16, "text-anchor": "middle", style: "fill:var(--muted);font-size:9px;letter-spacing:.1em;text-transform:uppercase" }, String(centerLabel).toUpperCase()));
  }
  return svg;
}

export function chartLegend(segments) {
  const el = h("div", { class: "chart-legend" });
  const palette = ["#8b5cf6", "#22d3ee", "#34d399", "#fbbf24", "#fb7185", "#60a5fa", "#a78bfa"];
  (segments || []).forEach((s, i) => {
    el.appendChild(h("span", null,
      h("i", { style: `background:${s.color || palette[i % palette.length]}` }),
      `${s.label} · ${fmtCompact(s.value)}`
    ));
  });
  return el;
}
