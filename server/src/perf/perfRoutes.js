/**
 * perfRoutes.js
 * Owner: Student 2 (measuring tool)
 *
 * The performance page (/tools/perf.html) runs on a phone and measures
 * round-trip times. Downloading a CSV on a phone and moving it to the laptop
 * is slow, so the page uploads its results here instead:
 *
 *   POST /perf/results?label=A-ws-near     body = CSV text
 *     -> saved as docs/performance/raw/A-ws-near-<date>-<time>.csv
 *
 * Then on the laptop:  node tests/perf/summarize.js <csv files...>
 * prints the results table and draws the chart for the PDF.
 */
const fs = require('fs');
const path = require('path');
const { sendJson, readBody } = require('../http/httpRouter');

const RAW_DIR = path.resolve(__dirname, '..', '..', '..', 'docs', 'performance', 'raw');

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function attachPerfRoutes(ctx) {
  const dir = ctx.config.perfDir || RAW_DIR;

  ctx.httpRouter.add('POST', '/perf/results', async (req, res, url) => {
    // Only letters, digits, - and _ in file names (no ../ tricks).
    const label = (url.searchParams.get('label') || 'run').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60) || 'run';
    const csv = await readBody(req, 2 * 1024 * 1024);
    if (!csv.startsWith('label,')) return sendJson(res, 400, { error: 'expected the CSV made by the perf page' });

    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${label}-${stamp()}.csv`);
    fs.writeFileSync(file, csv);
    ctx.log.info(`perf: saved ${csv.trim().split('\n').length - 1} sample(s) to ${file}`);
    const repoRoot = path.resolve(__dirname, '..', '..', '..');
    const shown = file.startsWith(repoRoot + path.sep) ? path.relative(repoRoot, file) : file;
    sendJson(res, 201, { file: shown.split(path.sep).join('/') });
  });
}

module.exports = { attachPerfRoutes };
