import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';

const mime = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  wasm: 'application/wasm',
  task: 'application/octet-stream',
};
const server = createServer(async (request, response) => {
  const host = request.headers.host ?? '';
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  response.setHeader('Permissions-Policy', 'camera=(self), microphone=()');
  response.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; '));
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    response.writeHead(403).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const path = (request.url ?? '/').split('?')[0];
  if (path === '/favicon.ico') {
    response.writeHead(204).end();
    return;
  }
  const filename = path === '/' ? 'index.html' : path.slice(1);
  const appFile = /^[a-z-]+\.(html|css|mjs)$/.test(filename);
  const vendorFile = /^vendor\/(?:three\/three\.(?:module|core)\.min\.js|mediapipe\/(?:vision_bundle\.mjs|gesture_recognizer\.task|wasm\/vision_wasm_(?:nosimd_)?internal\.(?:js|wasm)))$/.test(filename);
  if (!appFile && !vendorFile) {
    response.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(new URL('./public/' + filename, import.meta.url));
    response.writeHead(200, {
      'Content-Type': mime[filename.split('.').at(-1)],
      'Content-Length': body.length,
      'Cache-Control': 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
});

const args = process.argv.slice(2);
const portFlag = args.find((arg) => arg.startsWith('--port='));
const port = portFlag === undefined ? 4173 : Number(portFlag.slice(7));
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('端口必须在 0 到 65535 之间。');
  process.exit(1);
}
server.on('error', (error) => {
  if (error.code === 'EADDRINUSE' && portFlag === undefined) {
    server.listen(0, '127.0.0.1');
    return;
  }
  console.error('无法启动本地网页：' + error.message);
  process.exitCode = 1;
});
server.on('listening', () => {
  const url = 'http://localhost:' + server.address().port + '/';
  console.log('雪夜星树已启动：' + url);
  console.log('保持此窗口开启，按 Ctrl+C 停止。');
  if (args.includes('--open') && process.platform === 'win32') {
    const browser = spawn('cmd.exe', ['/d', '/c', 'start', '""', url], {
      stdio: 'ignore',
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
    browser.on('error', () => console.log('请手动在浏览器打开上方地址。'));
  }
});
server.listen(port, '127.0.0.1');
