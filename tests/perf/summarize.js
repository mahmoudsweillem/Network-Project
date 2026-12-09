#!/usr/bin/env node
/**
 * summarize.js - turns perf CSV files into the table and chart for the PDF
 * Owner: Student 2 (measuring tool)
 *
 * Usage:
 *   node tests/perf/summarize.js docs/performance/raw/A-ws-near-*.csv docs/performance/raw/B-http-near-*.csv \
 *        --out=docs/performance/metric1 --title="Protocol A vs B: round-trip time"
 *
 * Writes:
 *   <out>.md   markdown table: one row per label (mean, median, p95, min, max, lost)
 *   <out>.svg  bar chart: mean RTT per label, whisker from min to max, dot = median
 * and prints the table. Uses rtt_last_ms (time until the LAST receipt, which
 * for a group message is the slowest member).
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const a = args.find((x) => x.startsWith(`--${name}=`));
  return a ? a.slice(name.length + 3) : fallback;
};
const files = args.filter((a) => !a.startsWith('--'));
if (files.length === 0) {
  console.error('usage: node tests/perf/summarize.js <csv files...> [--out=docs/performance/metricN] [--title="..."]');
  process.exit(1);
}
const out = flag('out', null);
const title = flag('title', 'Round-trip time (ms)');

// ---- Read every CSV, group samples by label ---------------------------------
const groups = new Map(); // label -> { protocol, size, notes, rtts: [], lost }
for (const file of files) {
  const lines = fs.readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const header = lines.shift().split(',');
  const col = (name) => header.indexOf(name);
  for (const line of lines) {
    const c = line.split(',');
    const label = c[col('label')];
    if (!groups.has(label)) {
      groups.set(label, { protocol: c[col('protocol')], size: c[col('size_chars')], notes: c[col('notes')] || '', rtts: [], lost: 0 });
    }
    const g = groups.get(label);
    const rtt = c[col('rtt_last_ms')];
    if (rtt === '' || rtt === undefined) g.lost += 1;
    else g.rtts.push(Number(rtt));
  }
}

function stats(values) {
  const v = [...values].sort((a, b) => a - b);
  const q = (p) => v[Math.min(v.length - 1, Math.max(0, Math.ceil(p * v.length) - 1))];
  const mean = v.reduce((a, b) => a + b, 0) / v.length;
  const sd = Math.sqrt(v.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, v.length - 1));
  return { n: v.length, mean, sd, median: q(0.5), p95: q(0.95), min: v[0], max: v[v.length - 1] };
}

const rows = [];
for (const [label, g] of groups) {
  if (g.rtts.length === 0) {
    console.warn(`${label}: no successful samples, skipped`);
    continue;
  }
  rows.push({ label, ...g, ...stats(g.rtts) });
}

// ---- Markdown table -----------------------------------------------------------
const f = (x) => x.toFixed(1);
const table = [
  '| Run | Protocol | Size (chars) | Samples | Lost | Mean RTT (ms) | Std dev | Median | 95th pct | Min | Max | ≈ One-way (ms) |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ...rows.map(
    (r) =>
      `| ${r.label} | ${r.protocol === 'ws' ? 'A (WebSocket)' : 'B (HTTP)'} | ${r.size} | ${r.n} | ${r.lost} | ${f(r.mean)} | ${f(r.sd)} | ${f(r.median)} | ${f(r.p95)} | ${f(r.min)} | ${f(r.max)} | ${f(r.mean / 2)} |`
  ),
].join('\n');
console.log(`\n${title}\n\n${table}\n`);
for (const r of rows) if (r.n < 10) console.warn(`warning: ${r.label} has only ${r.n} samples; the TA expects 10+`);

// ---- SVG bar chart ------------------------------------------------------------
function svgChart() {
  const W = 640;
  const H = 360;
  const left = 64;
  const right = 24;
  const top = 48;
  const bottom = 64;
  const plotW = W - left - right;
  const plotH = H - top - bottom;
  const maxV = Math.max(...rows.map((r) => r.max)) * 1.1;
  const step = niceStep(maxV / 5);
  const yMax = Math.ceil(maxV / step) * step;
  const y = (v) => top + plotH - (v / yMax) * plotH;
  const band = plotW / rows.length;
  const barW = Math.min(80, band * 0.5);
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" font-family="Arial, sans-serif" font-size="12">`;
  s += `<rect width="${W}" height="${H}" fill="white"/>`;
  s += `<text x="${left}" y="24" font-size="15" font-weight="bold">${esc(title)}</text>`;
  for (let v = 0; v <= yMax + 1e-9; v += step) {
    s += `<line x1="${left}" x2="${W - right}" y1="${y(v)}" y2="${y(v)}" stroke="#e5e5e5"/>`;
    s += `<text x="${left - 8}" y="${y(v) + 4}" text-anchor="end" fill="#555">${+v.toFixed(1)}</text>`;
  }
  s += `<text transform="translate(16 ${top + plotH / 2}) rotate(-90)" text-anchor="middle" fill="#555">RTT (ms)</text>`;
  rows.forEach((r, i) => {
    const cx = left + band * i + band / 2;
    s += `<rect x="${cx - barW / 2}" y="${y(r.mean)}" width="${barW}" height="${y(0) - y(r.mean)}" fill="#4C78A8"/>`;
    s += `<line x1="${cx}" x2="${cx}" y1="${y(r.min)}" y2="${y(r.max)}" stroke="#222"/>`;
    s += `<line x1="${cx - 8}" x2="${cx + 8}" y1="${y(r.max)}" y2="${y(r.max)}" stroke="#222"/>`;
    s += `<line x1="${cx - 8}" x2="${cx + 8}" y1="${y(r.min)}" y2="${y(r.min)}" stroke="#222"/>`;
    s += `<circle cx="${cx}" cy="${y(r.median)}" r="3.5" fill="#F58518"/>`;
    s += `<text x="${cx}" y="${y(r.mean) - 6}" text-anchor="middle" font-weight="bold">${f(r.mean)}</text>`;
    s += `<text x="${cx}" y="${H - bottom + 18}" text-anchor="middle">${esc(r.label)}</text>`;
    s += `<text x="${cx}" y="${H - bottom + 34}" text-anchor="middle" fill="#555">n=${r.n}</text>`;
  });
  s += `<line x1="${left}" x2="${W - right}" y1="${y(0)}" y2="${y(0)}" stroke="#222"/>`;
  s += `<text x="${W - right}" y="${H - 10}" text-anchor="end" fill="#555">bar = mean, whisker = min to max, dot = median</text>`;
  return s + '</svg>\n';
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  const n = raw / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

if (out && rows.length) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(`${out}.md`, `# ${title}\n\nSource files: ${files.map((x) => path.basename(x)).join(', ')}\n\n${table}\n\n![${title}](${path.basename(out)}.svg)\n`);
  fs.writeFileSync(`${out}.svg`, svgChart());
  console.log(`wrote ${out}.md and ${out}.svg`);
}
