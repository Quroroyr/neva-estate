#!/usr/bin/env node
/**
 * Скрипт обновления отзывов с Домклик и Авито -> data/reviews.json
 * Запуск: node scripts/sync-reviews.mjs
 *
 * Можно запускать вручную или поставить на расписание (cron / GitHub Actions),
 * чтобы на сайте всегда отображались свежие отзывы без CORS-ограничений браузера.
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REVIEWS_FILE = path.resolve(__dirname, '../data/reviews.json');

const CONFIG = {
  domclickAgentId: '17272184',
  domclickUrl: 'https://agencies.domclick.ru/agent/17272184/reviews',
  avitoSellerId: 'f4e15c75b1a8ec0bf5187af35655e05f',
  avitoUrl: 'https://www.avito.ru/brands/f4e15c75b1a8ec0bf5187af35655e05f',
};

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/html;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9',
};

async function fetchDomclickReviews() {
  const endpoints = [
    `https://agencies-api.domclick.ru/api/v1/agents/${CONFIG.domclickAgentId}/reviews?limit=20&offset=0`,
    `https://agencies.domclick.ru/api/v1/agents/${CONFIG.domclickAgentId}/reviews?limit=20&offset=0`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (!res.ok) continue;
      const json = await res.json();
      const items = json?.result?.items || json?.items || json?.reviews || [];
      if (!Array.isArray(items) || items.length === 0) continue;

      return items.map((item, idx) => ({
        id: `domclick-${item.id || idx}`,
        source: 'domclick',
        sourceLabel: 'Домклик',
        author: item.author_name || item.author || 'Клиент СберБанка',
        rating: Number(item.rating || 5),
        date: item.created_at_formatted || item.date || '',
        dealInfo: item.deal_date
          ? `Подтверждённая сделка от ${item.deal_date}`
          : 'Подтверждённая сделка СберБанка',
        text: (item.text || item.comment || '').trim(),
        reply: item.reply?.text
          ? {
              author: 'Евгения Васильева',
              date: item.reply.date || '',
              text: item.reply.text.trim(),
            }
          : null,
        sourceUrl: CONFIG.domclickUrl,
      })).filter((r) => r.text.length > 0);
    } catch {
      // Try next endpoint
    }
  }

  return null;
}

async function fetchAvitoReviews() {
  try {
    const url = `https://www.avito.ru/web/1/user/ratings/reviews?userHash=${CONFIG.avitoSellerId}&limit=20&offset=0`;
    const res = await fetch(url, { headers: HEADERS });
    if (!res.ok) return null;
    const json = await res.json();
    const entries = json?.entries || [];
    if (!Array.isArray(entries) || entries.length === 0) return null;

    const realtyKeywords = /квартир|комнат|недвижим|риелтор|риэлтор|сделк|ипотек|дом|жк|новостро/i;

    return entries
      .filter((e) => e.type === 'rating' && e.value)
      .map((e, idx) => {
        const v = e.value;
        const text = (v.textSections || []).map((s) => s.text).join(' ').trim();
        const itemTitle = v.itemTitle || '';
        return {
          id: `avito-${v.id || idx}`,
          source: 'avito',
          sourceLabel: 'Авито',
          author: v.title || 'Клиент Авито',
          rating: Number(v.score || 5),
          date: v.rated || '',
          dealInfo: itemTitle ? `${v.stageTitle || 'Сделка'} · ${itemTitle}` : 'Сделка на Авито',
          text,
          reply: v.answer?.text
            ? {
                author: 'Евгения Васильева',
                date: v.answer.answered || '',
                text: v.answer.text.trim(),
              }
            : null,
          sourceUrl: CONFIG.avitoUrl,
          _searchable: `${text} ${itemTitle}`,
        };
      })
      .filter((r) => r.text.length > 0 && realtyKeywords.test(r._searchable))
      .map(({ _searchable, ...clean }) => clean);
  } catch {
    return null;
  }
}

async function main() {
  const existing = JSON.parse(await fs.readFile(REVIEWS_FILE, 'utf8'));

  const [domclick, avito] = await Promise.all([
    fetchDomclickReviews(),
    fetchAvitoReviews(),
  ]);

  const existingDomclick = existing.reviews.filter((r) => r.source === 'domclick');
  const existingAvito = existing.reviews.filter((r) => r.source === 'avito');

  const merged = [
    ...(domclick && domclick.length ? domclick : existingDomclick),
    ...(avito && avito.length ? avito : existingAvito),
  ];

  const next = {
    ...existing,
    updatedAt: new Date().toISOString(),
    reviews: merged,
  };

  await fs.writeFile(REVIEWS_FILE, JSON.stringify(next, null, 2) + '\n', 'utf8');
  console.log(
    `Готово: сохранено ${merged.length} отзывов (Домклик: ${
      domclick ? domclick.length + ' обновлено' : existingDomclick.length + ' из кэша'
    }, Авито: ${
      avito ? avito.length + ' обновлено' : existingAvito.length + ' из кэша'
    }).`
  );
}

main().catch((err) => {
  console.error('Ошибка синхронизации:', err);
  process.exit(1);
});
