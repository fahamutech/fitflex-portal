// A stand-in for the document storage the backend talks to (POST /storage, GET /storage/<id>/<name>), for e2e runs only.
// Files stay in memory and go when the run ends; nothing leaves this machine.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const files = new Map();
createServer(async (req, res) => {
  if (req.method === 'GET') {
    const file = files.get(req.url.split('?')[0]);
    res.writeHead(file ? 200 : req.url === '/' ? 200 : 404); return res.end(file);
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const body = Buffer.concat(chunks);
  const boundary = /boundary=(.+)$/.exec(req.headers['content-type'] ?? '')?.[1];
  const from = body.indexOf('\r\n\r\n') + 4;
  const name = /filename="([^"]+)"/.exec(body.subarray(0, from).toString())?.[1] ?? 'file';
  const url = `/storage/${randomUUID()}/${encodeURIComponent(name)}`;
  files.set(url, body.subarray(from, body.indexOf(`\r\n--${boundary}`, from)));
  res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ urls: [url] }));
}).listen(Number(process.env.STORAGE_STUB_PORT), '127.0.0.1');
