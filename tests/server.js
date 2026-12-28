// The series as GitHub Pages serves it, for the tests: /NeuralStudio/ is the built site, and beside it are the other parts as they lie beside this
// folder. Plain files, packed text, a tag for each, and a short answer to whoever has that one already.
const crypto = require('node:crypto'),
  fs = require('node:fs'),
  http = require('node:http'),
  path = require('node:path'),
  zlib = require('node:zlib');

const BESIDE = path.resolve(__dirname, '../..'),
  KINDS = {
    html: 'text/html',
    js: 'text/javascript',
    mjs: 'text/javascript',
    css: 'text/css',
    json: 'application/json',
    svg: 'image/svg+xml',
    webp: 'image/webp',
    wasm: 'application/wasm',
  };

// changed: what is different from the files, for a test: { 'NeuralBody/': null } is a part that is gone, a text is given instead of the file.
// busy: { 'NeuralHome/browser.json': 2 } is a file that the server is too busy for (503) the first two times, with Infinity it never answers
async function serve(site, changed = {}, busy = {}) {
  const sent = { bytes: 0, files: [], same: 0 };
  const server = http.createServer((ask, answer) => {
    const name = decodeURIComponent(ask.url.split('?')[0]).slice(1),
      own = name.startsWith('NeuralStudio/'),
      top = own ? site : BESIDE,
      file = path.join(top, (own ? name.slice(13) : name).replace(/^$|\/$/, '/index.html')),
      other = Object.keys(changed).find((k) => name.startsWith(k));
    if (other ? changed[other] === null : !/^Neural/.test(name) || !file.startsWith(top) || !fs.existsSync(file) || fs.statSync(file).isDirectory())
      return answer.writeHead(404).end();
    if (busy[name] === Infinity) return;
    if (busy[name]-- > 0) return answer.writeHead(503).end();
    const kind = KINDS[path.extname(file).slice(1)],
      text = kind && kind !== 'image/webp',
      whole = other ? Buffer.from(changed[other]) : fs.readFileSync(file),
      tag = `"${crypto.createHash('sha1').update(whole).digest('hex').slice(0, 12)}"`,
      head = { 'Cache-Control': 'max-age=600', ETag: tag };
    if (ask.headers['if-none-match'] === tag) return (sent.same++, answer.writeHead(304, head).end());
    const data = text ? zlib.gzipSync(whole) : whole;
    sent.bytes += data.length;
    sent.files.push(name);
    answer.writeHead(200, { ...head, 'Content-Type': kind || 'application/octet-stream', ...(text ? { 'Content-Encoding': 'gzip' } : {}) });
    answer.end(data);
  });
  await new Promise((f) => server.listen(0, '127.0.0.1', f));
  return { server, sent, address: `http://127.0.0.1:${server.address().port}/NeuralStudio/` };
}

const ARGS = ['--headless=new', '--no-sandbox', '--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=vulkan'];
module.exports = { ARGS, BESIDE, serve };
