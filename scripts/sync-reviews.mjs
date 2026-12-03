#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fallbackReviewId, refreshReviewQueue } from './review-moderation.mjs';

const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'application/json, text/html;q=0.9,*/*;q=0.8',
  'Accept-Language': 'ru-RU,ru;q=0.9',
};

async function fetchJson(url) {
  try {
    const response = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(4500) });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}

async function fetchDomclickReviews(agentId, agentName) {
  for (const host of ['agencies-api.domclick.ru', 'agencies.domclick.ru']) {
    const json = await fetchJson('https://' + host + '/api/v1/agents/' + agentId + '/reviews?limit=20&offset=0');
    const items = json?.result?.items ?? json?.items ?? json?.reviews;
    if (!Array.isArray(items)) continue;

    return items.flatMap(item => {
      const text = String(item?.text || item?.comment || '').trim();
      if (!text) return [];
      const author = String(item.author_name || item.author || 'Клиент СберБанка');
      const date = String(item.created_at_formatted || item.date || '');
      const replyText = String(item.reply?.text || '').trim();
      return [{
        id: item.id ? 'domclick-' + item.id : fallbackReviewId('domclick', author, date, text),
        source: 'domclick',
        sourceLabel: 'Домклик',
        author,
        rating: Number(item.rating || 5),
        date,
        dealInfo: item.deal_date
          ? 'Подтверждённая сделка от ' + item.deal_date
          : 'Подтверждённая сделка СберБанка',
        text,
        reply: replyText ? { author: agentName, date: String(item.reply?.date || ''), text: replyText } : null,
        sourceUrl: 'https://agencies.domclick.ru/agent/' + agentId + '/reviews',
      }];
    });
  }
  return null;
}

async function fetchAvitoReviews(sellerId, agentName) {
  const url = 'https://www.avito.ru/web/1/user/ratings/reviews?userHash=' + sellerId + '&limit=20&offset=0';
  const json = await fetchJson(url);
  if (!Array.isArray(json?.entries)) return null;

  const realtyKeywords = /квартир|комнат|недвижим|риелтор|риэлтор|сделк|ипотек|дом|жк|новостро/i;
  return json.entries.flatMap(entry => {
    const review = entry?.value;
    if (entry?.type !== 'rating' || !review) return [];
    const sections = Array.isArray(review.textSections) ? review.textSections : [];
    const text = sections.map(section => section?.text || '').join(' ').trim();
    const itemTitle = String(review.itemTitle || '');
    if (!text || !realtyKeywords.test(text + ' ' + itemTitle)) return [];
    const author = String(review.title || 'Клиент Авито');
    const date = String(review.rated || '');
    const replyText = String(review.answer?.text || '').trim();
    return [{
      id: review.id ? 'avito-' + review.id : fallbackReviewId('avito', author, date, text),
      source: 'avito',
      sourceLabel: 'Авито',
      author,
      rating: Number(review.score || 5),
      date,
      dealInfo: itemTitle ? (review.stageTitle || 'Сделка') + ' · ' + itemTitle : 'Сделка на Авито',
      text,
      reply: replyText ? { author: agentName, date: String(review.answer?.answered || ''), text: replyText } : null,
      sourceUrl: 'https://www.avito.ru/brands/' + sellerId,
    }];
  });
}

export function syncReviewsFromPlatforms(force = false) {
  return refreshReviewQueue(async ({ agent }) => {
    const name = agent?.name || 'Евгения Васильева';
    const domclickId = agent?.domclickUrl?.match(/\/agent\/(\d+)/)?.[1] || '17272184';
    const avitoId = agent?.avitoUrl?.match(/\/brands\/([a-zA-Z0-9]+)/)?.[1] || 'f4e15c75b1a8ec0bf5187af35655e05f';
    const [domclick, avito] = await Promise.all([
      fetchDomclickReviews(domclickId, name),
      fetchAvitoReviews(avitoId, name),
    ]);
    return { domclick, avito };
  }, force);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = await syncReviewsFromPlatforms(true);
    console.log('Новых отзывов на модерации: ' + result.queued);
    if (!result.domclickLive || !result.avitoLive) {
      console.warn('Одна или обе площадки недоступны. Опубликованные отзывы сохранены.');
    }
    if (!result.domclickLive && !result.avitoLive) process.exitCode = 1;
  } catch (error) {
    console.error('Ошибка синхронизации:', error.message);
    process.exitCode = 1;
  }
}
