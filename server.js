/**
 * Zero-dependency local desktop server fallback (works on macOS & Windows without npm install).
 * Serves src/ on localhost and opens PulseDeck Pro in desktop app mode.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');

const SRC_DIR = path.join(__dirname, 'src');
const PORT = parseInt(process.env.PORT || '48720', 10);

// Live macOS / Windows laptop CPU & RAM telemetry sampler (zero external deps)
function readCpuTotals() {
  const cpus = os.cpus() || [];
  let idle = 0;
  let total = 0;
  for (const c of cpus) {
    const t = c.times;
    idle += t.idle;
    total += t.user + t.nice + t.sys + t.idle + t.irq;
  }
  return { idle, total, cores: cpus.length };
}

let prevCpu = readCpuTotals();
let latestCpuPercent = 0;

setInterval(() => {
  const cur = readCpuTotals();
  const totalDiff = cur.total - prevCpu.total;
  const idleDiff = cur.idle - prevCpu.idle;
  if (totalDiff > 0) {
    latestCpuPercent = Math.max(0, Math.min(100, Math.round(((totalDiff - idleDiff) / totalDiff) * 100)));
  }
  prevCpu = cur;
}, 1000).unref();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  const cleanUrl = (req.url || '/').split('?')[0];

  if (cleanUrl === '/api/system-stats') {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = Math.max(0, totalMem - freeMem);
    const payload = {
      cpuPercent: latestCpuPercent,
      cores: prevCpu.cores || (os.cpus() || []).length,
      ramPercent: totalMem > 0 ? Math.round((usedMem / totalMem) * 100) : 0,
      ramUsedGb: +(usedMem / (1024 ** 3)).toFixed(1),
      ramTotalGb: +(totalMem / (1024 ** 3)).toFixed(1),
      load1m: +(os.loadavg()[0] || 0).toFixed(2)
    };
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store'
    });
    res.end(JSON.stringify(payload));
    return;
  }

  let rel = cleanUrl === '/' ? 'index.html' : cleanUrl.replace(/^\/+/, '');
  const filePath = path.resolve(SRC_DIR, rel);
  if (!filePath.startsWith(SRC_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`PulseDeck Pro listo en http://127.0.0.1:${PORT}`);
});
