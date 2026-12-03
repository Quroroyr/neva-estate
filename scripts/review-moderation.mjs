import fs from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const publicFile = path.join(root, 'data', 'reviews.json');
const privateDir = path.join(root, 'api', '.review-moderation');
const privateFile = path.join(privateDir, 'state.php');
const lockDir = path.join(privateDir, 'lock');
const guard = '<?php http_response_code(404); exit; __halt_compiler();\n';
const retryIntervalMs = 10 * 60 * 1000;
const refreshIntervalMs = 6 * 60 * 60 * 1000;

async function withReviewLock(operation) {
  await fs.mkdir(privateDir, { recursive: true, mode: 0o700 });
  for (let attempt = 0; ; attempt++) {
    try {
      await fs.mkdir(lockDir, { mode: 0o700 });
      break;
    } catch (error) {
      if (error.code !== 'EEXIST' || attempt >= 120) throw error;
      await delay(25);
    }
  }
  try {
    return await operation();
  } finally {
    await fs.rmdir(lockDir);
  }
}

async function writeJson(file, data, prefix = '') {
  const temp = path.join(path.dirname(file), randomUUID() + (prefix ? '.php' : '.tmp'));
  try {
    await fs.writeFile(temp, prefix + JSON.stringify(data, null, 2) + '\n', { flag: 'wx', mode: prefix ? 0o600 : 0o644 });
    await fs.rename(temp, file);
  } finally {
    await fs.unlink(temp).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

export async function readPublishedReviews() {
  const feed = JSON.parse(await fs.readFile(publicFile, 'utf8'));
  if (!Array.isArray(feed.reviews)) throw new Error('Некорректный список опубликованных отзывов.');
  return feed;
}

async function readPrivateState() {
  let raw;
  try {
    raw = await fs.readFile(privateFile, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { entries: [], attemptedAt: null, syncedAt: null };
    throw error;
  }
  if (!raw.startsWith(guard)) throw new Error('Некорректный файл модерации отзывов.');
  const state = JSON.parse(raw.slice(guard.length));
  if (!Array.isArray(state.entries)) throw new Error('Некорректный список отзывов на модерации.');
  return state;
}

function panelResult(reviews, state) {
  const publishedIds = new Set(reviews.reviews.map(review => review.id));
  return {
    reviews,
    moderation: [
      ...state.entries.filter(review => !publishedIds.has(review.id)),
      ...reviews.reviews.map(review => ({ ...review, status: 'published' })),
    ],
  };
}

export async function getReviewPanel() {
  return withReviewLock(async () => panelResult(await readPublishedReviews(), await readPrivateState()));
}

const normalizedText = text => String(text).replace(/\s+/gu, ' ').trim();

export function fallbackReviewId(source, author, date, text) {
  const hash = createHash('sha256').update([author, date, text].map(normalizedText).join('\n')).digest('hex');
  return source + '-' + hash;
}

function findNewReviews(panel, incoming) {
  const knownIds = new Set(panel.moderation.map(review => review.id));
  const legacyKey = review => [review.source, review.author, review.text].map(normalizedText).join('\n');
  const legacyKeys = new Set(panel.moderation
    .filter(review => /^(?:domclick-\d{4}-\d{2}-\d{2}$|avito-realty-)/.test(review.id))
    .map(legacyKey));
  return incoming.filter(review => {
    if (knownIds.has(review.id) || legacyKeys.has(legacyKey(review))) return false;
    knownIds.add(review.id);
    return true;
  });
}

export async function refreshReviewQueue(fetchReviews, force = false) {
  const reservation = await withReviewLock(async () => {
    const reviews = await readPublishedReviews();
    const state = await readPrivateState();
    const now = Date.now();
    const lastAttempt = Date.parse(state.attemptedAt);
    const lastSuccess = Date.parse(state.syncedAt);
    if (!force && (now - lastAttempt < retryIntervalMs || now - lastSuccess < refreshIntervalMs)) {
      return { result: panelResult(reviews, state) };
    }
    state.attemptedAt = new Date(now).toISOString();
    await writeJson(privateFile, state, guard);
    return { reviews };
  });
  if (reservation.result) return reservation.result;

  const { domclick, avito } = await fetchReviews(reservation.reviews);
  return withReviewLock(async () => {
    const reviews = await readPublishedReviews();
    const state = await readPrivateState();
    const queued = findNewReviews(panelResult(reviews, state), [...(domclick ?? []), ...(avito ?? [])]);
    state.entries.push(...queued.map(review => ({ ...review, status: 'pending' })));
    if (domclick !== null && avito !== null) state.syncedAt = new Date().toISOString();
    if (domclick !== null || avito !== null) {
      await writeJson(privateFile, state, guard);
    }
    return {
      ...panelResult(reviews, state),
      domclickLive: domclick !== null,
      avitoLive: avito !== null,
      queued: queued.length,
    };
  });
}

export async function moderateReview(id, decision) {
  return withReviewLock(async () => {
    const reviews = await readPublishedReviews();
    const state = await readPrivateState();
    const panel = panelResult(reviews, state);
    const current = panel.moderation.find(review => review.id === id);
    if (!current) return null;
    if (current.status === decision) return panel;

    const { status, ...review } = current;
    if (decision === 'published') {
      reviews.reviews.unshift(review);
    } else {
      const index = state.entries.findIndex(entry => entry.id === id);
      const rejected = { ...review, status: 'rejected' };
      if (index === -1) state.entries.push(rejected);
      else state.entries[index] = rejected;
      await writeJson(privateFile, state, guard);
      if (status === 'published') {
        reviews.reviews = reviews.reviews.filter(item => item.id !== id);
      }
    }

    if (decision === 'published' || status === 'published') {
      reviews.updatedAt = new Date().toISOString();
      await writeJson(publicFile, reviews);
    }
    return panelResult(reviews, state);
  });
}
