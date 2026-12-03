#!/usr/bin/env node
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getReviewPanel, moderateReview, readPublishedReviews } from './review-moderation.mjs';
import { syncReviewsFromPlatforms } from './sync-reviews.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4188);
const HOST = process.env.HOST || '127.0.0.1';

// На сервере обязательно задайте ADMIN_PASSWORD через переменную окружения!
// На 127.0.0.1 для локального теста по умолчанию используется пароль 'neva2026'.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || (HOST === '127.0.0.1' ? 'neva2026' : '');
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const SITE_FILE = path.join(ROOT, 'data', 'site.json');
const UPLOAD_DIR = path.join(ROOT, 'assets', 'uploads');

const sessions = new Set();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function sendJson(res, status, payload, extraHeaders = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(JSON.stringify(payload));
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function isAuthed(req) {
  const token = parseCookies(req).neva_admin;
  return Boolean(token && sessions.has(token));
}

function readBodyBuffer(req, limitBytes = MAX_UPLOAD_BYTES + 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function detectImageExt(buf) {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function extractMultipartFile(buffer, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || '');
  if (!match) return null;
  const boundary = `--${match[1] || match[2]}`;
  const boundaryBuf = Buffer.from(boundary);

  let pos = buffer.indexOf(boundaryBuf);
  while (pos !== -1) {
    const partStart = pos + boundaryBuf.length + 2; // skip \r\n
    const nextPos = buffer.indexOf(boundaryBuf, partStart);
    if (nextPos === -1) break;

    const part = buffer.subarray(partStart, nextPos - 2); // trim trailing \r\n
    const headerEnd = part.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEnd !== -1) {
      const headersText = part.subarray(0, headerEnd).toString('utf8');
      if (/name="file"/i.test(headersText)) {
        return part.subarray(headerEnd + 4);
      }
    }
    pos = nextPos;
  }
  return null;
}

async function handleAdminApi(req, res, urlObj) {
  const action = urlObj.searchParams.get('action') || 'status';
  const method = req.method || 'GET';

  if (action === 'status') {
    return sendJson(res, 200, {
      ok: true,
      backend: 'node',
      configured: Boolean(ADMIN_PASSWORD),
      localMode: HOST === '127.0.0.1' && !process.env.ADMIN_PASSWORD,
      authenticated: isAuthed(req),
    });
  }

  if (action === 'login' && method === 'POST') {
    if (!ADMIN_PASSWORD) {
      return sendJson(res, 503, { ok: false, error: 'Задайте переменную окружения ADMIN_PASSWORD на сервере.' });
    }
    const raw = await readBodyBuffer(req, 32 * 1024);
    let body = {};
    try {
      body = JSON.parse(raw.toString('utf8'));
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Некорректный JSON.' });
    }
    const supplied = Buffer.from(String(body.password || ''));
    const expected = Buffer.from(ADMIN_PASSWORD);
    const ok = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
    if (!ok) {
      return sendJson(res, 401, { ok: false, error: 'Неверный пароль.' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    sessions.add(token);
    return sendJson(
      res,
      200,
      { ok: true, authenticated: true },
      { 'Set-Cookie': `neva_admin=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800` }
    );
  }

  if (action === 'logout' && method === 'POST') {
    const token = parseCookies(req).neva_admin;
    if (token) sessions.delete(token);
    return sendJson(
      res,
      200,
      { ok: true },
      { 'Set-Cookie': 'neva_admin=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }
    );
  }

  if (!isAuthed(req)) {
    return sendJson(res, 401, { ok: false, error: 'Требуется вход в админку.' });
  }

  if (action === 'load') {
    try {
      const site = JSON.parse(await fs.readFile(SITE_FILE, 'utf8'));
      try {
        const panel = await getReviewPanel();
        sendJson(res, 200, { ok: true, site, ...panel });
        refreshReviewsInBackground();
        return;
      } catch (error) {
        console.error('Ошибка чтения очереди отзывов:', error.message);
        const reviews = await readPublishedReviews().catch(() => ({ reviews: [] }));
        const moderation = reviews.reviews.map(review => ({ ...review, status: 'published' }));
        return sendJson(res, 200, { ok: true, site, reviews, moderation, moderationError: 'Очередь отзывов временно недоступна.' });
      }
    } catch (error) {
      console.error('Ошибка загрузки админки:', error.message);
      return sendJson(res, 500, { ok: false, error: 'Не удалось загрузить данные админки.' });
    }
  }

  if (action === 'save-site' && method === 'POST') {
    const raw = await readBodyBuffer(req, 1024 * 1024);
    const data = JSON.parse(raw.toString('utf8'));
    if (!data || !data.profile || (!Array.isArray(data.offers) && !Array.isArray(data.objects))) {
      return sendJson(res, 400, { ok: false, error: 'Некорректная структура site.json.' });
    }
    data.updatedAt = new Date().toISOString();
    await fs.writeFile(SITE_FILE, JSON.stringify(data, null, 2) + '\n', 'utf8');
    return sendJson(res, 200, { ok: true, updatedAt: data.updatedAt });
  }

  if (action === 'sync-reviews' && method === 'POST') {
    try {
      return sendJson(res, 200, { ok: true, ...(await syncReviewsFromPlatforms(true)) });
    } catch (error) {
      console.error('Ошибка обновления очереди отзывов:', error.message);
      return sendJson(res, 500, { ok: false, error: 'Не удалось обновить очередь отзывов.' });
    }
  }

  if (action === 'moderate-review' && method === 'POST') {
    let body;
    try {
      body = JSON.parse((await readBodyBuffer(req, 32 * 1024)).toString('utf8'));
    } catch {
      return sendJson(res, 400, { ok: false, error: 'Некорректный JSON.' });
    }
    if (typeof body?.id !== 'string' || !['published', 'rejected'].includes(body.decision)) {
      return sendJson(res, 400, { ok: false, error: 'Выберите отзыв и действие.' });
    }
    try {
      const panel = await moderateReview(body.id, body.decision);
      if (!panel) return sendJson(res, 404, { ok: false, error: 'Отзыв не найден.' });
      return sendJson(res, 200, { ok: true, ...panel });
    } catch (error) {
      console.error('Ошибка сохранения решения по отзыву:', error.message);
      return sendJson(res, 500, { ok: false, error: 'Не удалось сохранить решение по отзыву.' });
    }
  }

  if (action === 'upload' && method === 'POST') {
    try {
      const raw = await readBodyBuffer(req, MAX_UPLOAD_BYTES + 256 * 1024);
      const fileBuf = extractMultipartFile(raw, req.headers['content-type']);
      if (!fileBuf || fileBuf.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Файл не найден в запросе.' });
      }
      if (fileBuf.length > MAX_UPLOAD_BYTES) {
        return sendJson(res, 400, { ok: false, error: 'Файл слишком большой (максимум 10 МБ).' });
      }
      const ext = detectImageExt(fileBuf);
      if (!ext) {
        return sendJson(res, 400, { ok: false, error: 'Поддерживаются только изображения JPG, PNG и WebP.' });
      }

      await fs.mkdir(UPLOAD_DIR, { recursive: true });
      const stamp = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14);
      const name = `img-${stamp}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
      await fs.writeFile(path.join(UPLOAD_DIR, name), fileBuf);

      return sendJson(res, 200, { ok: true, path: `assets/uploads/${name}` });
    } catch (err) {
      if (err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { ok: false, error: 'Файл превышает лимит 10 МБ.' });
      }
      return sendJson(res, 500, { ok: false, error: 'Ошибка сохранения файла.' });
    }
  }

  return sendJson(res, 404, { ok: false, error: 'Неизвестное действие API.' });
}

function refreshReviewsInBackground() {
  syncReviewsFromPlatforms().catch(error => {
    console.error('Ошибка фонового обновления отзывов:', error.message);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const urlObj = new URL(req.url || '/', `http://${HOST}:${PORT}`);
    const reqPath = urlObj.pathname;

    if (reqPath === '/api/admin' || reqPath === '/api/admin.php') {
      await handleAdminApi(req, res, urlObj);
      return;
    }

    if (reqPath === '/api/reviews.php' || reqPath === '/data/reviews.json') {
      if (reqPath === '/api/reviews.php' && req.method === 'GET') refreshReviewsInBackground();
      return sendJson(res, 200, await readPublishedReviews());
    }

    const cleanRel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    if (!['index.html', 'admin.html', 'app.js', 'admin.js', 'styles.css', 'data/site.json'].includes(cleanRel)
        && !/^assets\/(?:[^/.][^/]*\/)*[^/.][^/]*\.(?:jpg|jpeg|png|webp|svg|ico)$/i.test(cleanRel)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const fullPath = path.resolve(ROOT, cleanRel);

    const data = await fs.readFile(fullPath);
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Server running at http://${HOST}:${PORT}`);
  console.log(`Admin panel:    http://${HOST}:${PORT}/admin.html`);
});
