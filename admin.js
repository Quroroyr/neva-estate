(() => {
  'use strict';

  let apiEndpoint = '/api/admin';
  let siteData = null;
  let reviewModeration = [];
  let reviewFilter = 'pending';
  let moderationBusy = false;
  let moderationError = '';
  let isDirty = false;

  const MAX_HISTORY = 50;
  let historyStack = [];
  let historyIndex = -1;
  let historyDebounceTimer = null;

  const loginGate = document.getElementById('loginGate');
  const editorApp = document.getElementById('editorApp');
  const loginForm = document.getElementById('loginForm');
  const loginNotice = document.getElementById('loginNotice');
  const editorStatus = document.getElementById('editorStatus');
  const undoBtn = document.getElementById('undoBtn');
  const redoBtn = document.getElementById('redoBtn');
  const saveAllBtn = document.getElementById('saveAllBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const servicesLedger = document.getElementById('servicesLedger');
  const categoriesChips = document.getElementById('categoriesChips');
  const newCategoryInput = document.getElementById('newCategoryInput');
  const addCategoryBtn = document.getElementById('addCategoryBtn');
  const offersGrid = document.getElementById('offersGrid');
  const processGroupsEditor = document.getElementById('processGroupsEditor');
  const reviewsGrid = document.getElementById('reviewsGrid');
  const moderationFilters = document.getElementById('moderationFilters');
  const moderationStatus = document.getElementById('moderationStatus');
  const syncReviewsBtn = document.getElementById('syncReviewsBtn');
  const articlesEditor = document.getElementById('articlesEditor');

  const REVIEW_STATES = {
    pending: { label: 'На модерации', empty: 'Нет отзывов, ожидающих решения.' },
    published: { label: 'Опубликованы', empty: 'На сайте пока нет опубликованных отзывов.' },
    rejected: { label: 'Скрыты', empty: 'Нет скрытых отзывов.' },
  };

  const DEFAULT_PROCESS_BLOCKS = [
    {
      id: 'sell',
      layout: 'timeline',
      badge: 'Продажа квартиры',
      title: 'Как проходит продажа квартиры',
      desc: 'От точной оценки и подготовки объекта до безопасного получения денег и передачи ключей.',
      steps: [
        {
          title: 'Оценка и стратегия продажи',
          text: 'Анализирую рынок и реальные сделки в вашем районе, определяю оптимальную цену и сроки продажи, проверяю комплект документов заранее.',
        },
        {
          title: 'Подготовка и упаковка объекта',
          text: 'Даю рекомендации по предпродажной подготовке, организую профессиональную фотосъёмку и оформляю сильное объявление.',
        },
        {
          title: 'Реклама, показы и отбор покупателей',
          text: 'Размещаю объект на ключевых площадках, принимаю все звонки, провожу показы и проверяю платёжеспособность и ипотечное одобрение покупателей.',
        },
        {
          title: 'Торг, аванс и подготовка сделки',
          text: 'Отстаиваю вашу цену в переговорах, фиксирую договорённости авансом или задатком, готовлю договор купли-продажи и согласовываю схему расчётов.',
        },
        {
          title: 'Сделка, расчёты и передача ключей',
          text: 'Лично сопровождаю подписание, безопасные расчёты (аккредитив или СБР), регистрацию перехода права и подписание акта приёма-передачи.',
        },
      ],
    },
    {
      id: 'buy',
      layout: 'ledger',
      badge: 'Покупка квартиры',
      title: 'Как проходит покупка квартиры',
      desc: 'Новостройки и вторичный рынок СПб и ЛО — от подбора и проверки объекта до получения ключей.',
      noteTitle: 'Без суеты и скрытых рисков',
      noteText: 'Новостройки по цене застройщика (0% комиссии). На вторичке проверяю объект и продавца до аванса.',
      steps: [
        {
          title: 'Разбор задачи, бюджета и ипотеки',
          text: 'Обсуждаем цель покупки, районы, сроки и бюджет. При необходимости сразу рассчитываю платёж и помогаю одобрить ипотеку, включая маткапитал и сертификаты.',
        },
        {
          title: 'Подбор вариантов без «пустых» показов',
          text: 'Формирую подборку проверенных новостроек или вторичных квартир под ваши параметры — сравниваю застройщиков, планировки, цены и условия оплаты.',
        },
        {
          title: 'Просмотры и юридическая проверка',
          text: 'Организую показы, проверяю историю собственности, документы продавца, обременения и риски ещё до внесения аванса.',
        },
        {
          title: 'Торг, страховка и договор (ДКП / ДДУ)',
          text: 'Согласовываю лучшие условия и скидки, оформляю ипотечное страхование без переплат и проверяю каждый пункт договора.',
        },
        {
          title: 'Сделка, регистрация и приёмка ключей',
          text: 'Лично сопровождаю подписание, безопасные расчёты, регистрацию права собственности и передачу ключей с актом приёма-передачи.',
        },
      ],
    },
  ];

  function ensureProcessBlocks() {
    if (!Array.isArray(siteData.processBlocks) || siteData.processBlocks.length === 0) {
      siteData.processBlocks = JSON.parse(JSON.stringify(DEFAULT_PROCESS_BLOCKS));
    }
    return siteData.processBlocks;
  }

  function ensureOfferCategories() {
    if (!Array.isArray(siteData.offerCategories) || siteData.offerCategories.length === 0) {
      siteData.offerCategories = [
        { id: 'spb', label: 'Санкт-Петербург' },
        { id: 'lo', label: 'Ленобласть' },
      ];
    }
    return siteData.offerCategories;
  }

  function renderCategories() {
    if (!categoriesChips) return;
    const cats = ensureOfferCategories();
    categoriesChips.innerHTML = cats
      .map(
        (cat, idx) => `
      <span class="cat-chip" data-cat-idx="${idx}">
        <span class="is-editable" contenteditable="true" data-cat-label="${idx}">${escapeHtml(cat.label)}</span>
        <button type="button" class="cat-chip__del" data-cat-del="${idx}" title="Удалить город" aria-label="Удалить ${escapeHtml(cat.label)}">✕</button>
      </span>
    `
      )
      .join('');
  }

  function updateHistoryButtons() {
    if (undoBtn) undoBtn.disabled = historyIndex <= 0;
    if (redoBtn) redoBtn.disabled = historyIndex < 0 || historyIndex >= historyStack.length - 1;
  }

  function pushHistorySnapshot() {
    clearTimeout(historyDebounceTimer);
    historyDebounceTimer = null;
    if (!siteData) return;
    const snap = JSON.stringify(siteData);
    if (historyIndex >= 0 && historyStack[historyIndex] === snap) {
      updateHistoryButtons();
      return;
    }
    historyStack = historyStack.slice(0, historyIndex + 1);
    historyStack.push(snap);
    if (historyStack.length > MAX_HISTORY) {
      historyStack.shift();
    }
    historyIndex = historyStack.length - 1;
    updateHistoryButtons();
  }

  function scheduleTextHistorySnapshot() {
    clearTimeout(historyDebounceTimer);
    historyDebounceTimer = window.setTimeout(() => {
      syncAllFromPage();
      pushHistorySnapshot();
    }, 400);
  }

  function applyHistoryAt(nextIndex) {
    if (nextIndex < 0 || nextIndex >= historyStack.length) return;
    clearTimeout(historyDebounceTimer);
    historyDebounceTimer = null;
    historyIndex = nextIndex;
    siteData = JSON.parse(historyStack[historyIndex]);
    hydrateStaticBindings();
    renderServices();
    renderCategories();
    renderOffers();
    renderProcessSteps();
    renderArticles();
    updateHistoryButtons();
    markDirty();
  }

  function performUndo() {
    // Если пользователь только что печатал и таймер ещё не сработал — сохраняем текущее состояние перед откатом
    if (historyDebounceTimer) {
      clearTimeout(historyDebounceTimer);
      historyDebounceTimer = null;
      syncAllFromPage();
      pushHistorySnapshot();
    }
    if (historyIndex > 0) {
      applyHistoryAt(historyIndex - 1);
      setStatus('Действие отменено (Ctrl+Z)', 'dirty');
    }
  }

  function performRedo() {
    if (historyIndex < historyStack.length - 1) {
      applyHistoryAt(historyIndex + 1);
      setStatus('Действие возвращено', 'dirty');
    }
  }

  function setStatus(text, state = '') {
    if (!editorStatus) return;
    editorStatus.textContent = text;
    editorStatus.className = `editor-status${state ? ` is-${state}` : ''}`;
  }

  function markDirty() {
    isDirty = true;
    setStatus('Есть несохранённые изменения', 'dirty');
  }

  function setNotice(text, type = '') {
    if (!loginNotice) return;
    if (!text) {
      loginNotice.classList.add('hidden');
      return;
    }
    loginNotice.textContent = text;
    loginNotice.className = `notice${type ? ` notice--${type}` : ''}`;
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getByPath(obj, pathStr) {
    return pathStr.split('.').reduce((acc, k) => (acc ? acc[k] : undefined), obj);
  }

  function setByPath(obj, pathStr, value) {
    const keys = pathStr.split('.');
    let cur = obj;
    for (let i = 0; i < keys.length - 1; i++) {
      if (!cur[keys[i]] || typeof cur[keys[i]] !== 'object') cur[keys[i]] = {};
      cur = cur[keys[i]];
    }
    cur[keys[keys.length - 1]] = value;
  }

  async function detectApi() {
    for (const base of ['api/admin.php', '/api/admin']) {
      try {
        const res = await fetch(`${base}?action=status`, { credentials: 'same-origin', cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const json = await res.json();
          if (json && json.ok) {
            apiEndpoint = base;
            return json;
          }
        }
      } catch {
        // try next
      }
    }
    return null;
  }

  async function apiCall(action, options = {}) {
    const res = await fetch(`${apiEndpoint}?action=${encodeURIComponent(action)}`, {
      credentials: 'same-origin',
      ...options,
    });
    const json = await res.json().catch(() => ({ ok: false, error: 'Некорректный ответ сервера.' }));
    if (!res.ok || !json.ok) {
      throw new Error(json.error || `Ошибка сервера (${res.status})`);
    }
    return json;
  }

  async function uploadImageFile(file) {
    const fd = new FormData();
    fd.append('file', file);
    const json = await apiCall('upload', { method: 'POST', body: fd });
    return json.path;
  }

  /* --------------------------------------------------------------------------
     Hydrate Visual Page from Data
     -------------------------------------------------------------------------- */
  function hydrateStaticBindings() {
    document.querySelectorAll('[data-bind]').forEach((el) => {
      const val = getByPath(siteData, el.dataset.bind);
      if (val !== undefined) el.textContent = String(val);
    });

    document.querySelectorAll('[data-input-bind]').forEach((input) => {
      const val = getByPath(siteData, input.dataset.inputBind);
      if (val !== undefined) input.value = String(val);
    });

    const portraitImg = document.getElementById('portraitImg');
    if (portraitImg && siteData.profile?.portrait) {
      portraitImg.src = siteData.profile.portrait;
    }

    const headerPhone = document.getElementById('headerPhonePreview');
    if (headerPhone && siteData.profile?.phoneDisplay) {
      headerPhone.textContent = siteData.profile.phoneDisplay;
    }
  }

  function renderServices() {
    const list = siteData.services || [];
    const icons = [
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 21h18"/><path d="M5 21V7l7-4 7 4v14"/><path d="M9 21v-4h6v4"/></svg>',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/><path d="M9.5 20v-6h5v6"/></svg>',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18"/><path d="M7 15h4"/></svg>',
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 4 6.5v5.2c0 4.6 3.4 8.7 8 9.8 4.6-1.1 8-5.2 8-9.8V6.5L12 3Z"/><path d="m9 12 2 2 4-4"/></svg>',
    ];

    servicesLedger.innerHTML = list
      .map(
        (srv, idx) => `
      <article class="service-cell" data-srv-idx="${idx}">
        <div class="service-cell__icon" aria-hidden="true">${icons[idx % icons.length]}</div>
        <h3 class="service-cell__title is-editable" contenteditable="true" data-srv-field="title">${escapeHtml(srv.title)}</h3>
        <p class="service-cell__text is-editable" contenteditable="true" data-srv-field="text">${escapeHtml(srv.text)}</p>
        <div class="service-cell__tags">
          ${(srv.tags || []).map((t) => `<span class="service-tag">${escapeHtml(t)}</span>`).join('')}
        </div>
      </article>
    `
      )
      .join('');
  }

  function renderProcessSteps() {
    if (!processGroupsEditor) return;
    const blocks = ensureProcessBlocks();
    processGroupsEditor.innerHTML = blocks
      .map((block, gIdx) => {
        const isLedger = block.layout === 'ledger' || block.id === 'buy';
        if (isLedger) {
          const rowsHtml = (Array.isArray(block.steps) ? block.steps : [])
            .map(
              (st, sIdx) => `
            <li class="process-ledger-row" data-step-idx="${sIdx}">
              <span class="process-ledger-row__num tabular">${String(sIdx + 1).padStart(2, '0')}</span>
              <div>
                <h4 class="process-ledger-row__title is-editable" contenteditable="true" data-step-field="title">${escapeHtml(st.title || '')}</h4>
                <p class="process-ledger-row__text is-editable" contenteditable="true" data-step-field="text">${escapeHtml(st.text || '')}</p>
              </div>
            </li>
          `
            )
            .join('');

          return `
        <article class="process-group process-group--ledger" data-group-idx="${gIdx}">
          <div class="process-ledger-aside">
            <span class="process-group__badge">${escapeHtml(block.badge || '')}</span>
            <h3 class="process-group__title is-editable" contenteditable="true" data-group-field="title">${escapeHtml(block.title || '')}</h3>
            <p class="process-group__desc is-editable" contenteditable="true" data-group-field="desc">${escapeHtml(block.desc || '')}</p>
            <div class="process-ledger-note">
              <strong class="is-editable" contenteditable="true" data-group-field="noteTitle">${escapeHtml(block.noteTitle || 'Без суеты и скрытых рисков')}</strong>
              <span class="is-editable" contenteditable="true" data-group-field="noteText">${escapeHtml(block.noteText || 'Новостройки по цене застройщика (0% комиссии). На вторичке проверяю объект и продавца до аванса.')}</span>
            </div>
          </div>
          <ol class="process-ledger-list">${rowsHtml}</ol>
        </article>
      `;
        }

        const stepsHtml = (Array.isArray(block.steps) ? block.steps : [])
          .map(
            (st, sIdx) => `
          <li class="process-step is-reached" data-step-idx="${sIdx}">
            <span class="process-step__num tabular">${sIdx + 1}</span>
            <h4 class="process-step__title is-editable" contenteditable="true" data-step-field="title">${escapeHtml(st.title || '')}</h4>
            <p class="process-step__text is-editable" contenteditable="true" data-step-field="text">${escapeHtml(st.text || '')}</p>
          </li>
        `
          )
          .join('');

        return `
      <article class="process-group" data-group-idx="${gIdx}">
        <div class="process-group__head">
          <span class="process-group__badge">${escapeHtml(block.badge || '')}</span>
          <h3 class="process-group__title is-editable" contenteditable="true" data-group-field="title">${escapeHtml(block.title || '')}</h3>
          <p class="process-group__desc is-editable" contenteditable="true" data-group-field="desc">${escapeHtml(block.desc || '')}</p>
        </div>
        <div class="process-track-wrap">
          <div class="process-rail" aria-hidden="true">
            <div class="process-rail__fill" style="--timeline-progress: 1;"></div>
          </div>
          <ol class="process-steps">${stepsHtml}</ol>
        </div>
      </article>
    `;
      })
      .join('');
  }

  function renderOffers() {
    const list = siteData.offers || [];
    const cats = ensureOfferCategories();
    if (!list.length) {
      offersGrid.innerHTML =
        '<p style="grid-column: 1 / -1; color: var(--pn-ink-secondary);">Пока нет картинок — нажмите «+ Загрузить картинки» или перетащите файлы прямо в эту область.</p>';
      return;
    }

    offersGrid.innerHTML = list
      .map(
        (offer, idx) => {
          const validRegion = offer.region === 'all' || cats.some((c) => c.id === offer.region) ? offer.region : 'all';
          const optionsHtml =
            `<option value="all" ${validRegion === 'all' ? 'selected' : ''}>Общее (во всех)</option>` +
            cats
              .map(
                (c) =>
                  `<option value="${escapeHtml(c.id)}" ${validRegion === c.id ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
              )
              .join('');

          return `
      <article class="offer-card" data-offer-idx="${idx}" style="cursor: default;">
        <div class="offer-card__poster" data-offer-drop="${idx}" style="cursor: default;">
          <img src="${escapeHtml(offer.image)}" alt="${escapeHtml(offer.title || 'Предложение')}" />

          <div class="img-edit-controls">
            <label class="img-edit-btn">
              Заменить
              <input type="file" accept="image/jpeg,image/png,image/webp" data-offer-upload="${idx}" />
            </label>
            <button type="button" class="img-edit-btn img-edit-btn--light" data-offer-move="prev" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Левее">←</button>
            <button type="button" class="img-edit-btn img-edit-btn--light" data-offer-move="next" data-idx="${idx}" ${idx === list.length - 1 ? 'disabled' : ''} title="Правее">→</button>
            <button type="button" class="img-edit-btn" data-offer-del="${idx}" title="Удалить">✕</button>
          </div>
        </div>

        <div class="offer-card__caption" style="gap: 6px;">
          <div class="offer-card__title is-editable" contenteditable="true" data-offer-field="title">${escapeHtml(offer.title || '')}</div>
          <div class="offer-card__sub is-editable" contenteditable="true" data-offer-field="subtitle">${escapeHtml(offer.subtitle || '')}</div>
          <select class="mini-select" style="margin-top: 4px;" data-offer-region="${idx}" aria-label="Город / категория фильтра">
            ${optionsHtml}
          </select>
        </div>
      </article>
    `;
        }
      )
      .join('');
  }

  function renderArticles() {
    const articles = Array.isArray(siteData.articles) ? siteData.articles.filter(Boolean) : [];
    siteData.articles = articles;
    articlesEditor.innerHTML = articles.length ? articles.map((article, index) => `
      <article class="editor-article" data-article-index="${index}">
        <label class="field">
          <span>Заголовок</span>
          <input type="text" data-article-field="title" value="${escapeHtml(article.title || '')}" />
        </label>
        <label class="field">
          <span>Короткое описание</span>
          <input type="text" data-article-field="summary" value="${escapeHtml(article.summary || '')}" />
        </label>
        <label class="field">
          <span>Текст статьи</span>
          <textarea rows="7" data-article-field="body">${escapeHtml(article.body || '')}</textarea>
        </label>
        <button type="button" class="btn btn--surface btn--sm" data-delete-article="${index}">Удалить статью</button>
      </article>
    `).join('') : '<p class="section-desc">Статей пока нет.</p>';
  }

  function renderReviews() {
    for (const button of moderationFilters.querySelectorAll('[data-review-status]')) {
      const status = button.dataset.reviewStatus;
      const active = status === reviewFilter;
      const count = reviewModeration.filter((review) => review.status === status).length;
      button.textContent = `${REVIEW_STATES[status].label} (${count})`;
      button.setAttribute('aria-pressed', String(active));
      button.classList.toggle('is-active', active);
    }

    const list = reviewModeration.filter((review) => review.status === reviewFilter);
    if (!list.length) {
      reviewsGrid.innerHTML = moderationError
        ? ''
        : `<p class="section-desc">${REVIEW_STATES[reviewFilter].empty}</p>`;
      return;
    }

    const starSvg =
      '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="m8 1.3 2 4.1 4.5.7-3.3 3.2.8 4.5L8 11.7l-4 2.1.8-4.5L1.5 6.1 6 5.4l2-4.1Z" /></svg>';
    reviewsGrid.innerHTML = list.map((review) => {
      const source = review.source === 'avito' ? 'Авито' : 'Домклик';
      const badgeClass = review.source === 'avito' ? 'source-badge--avito' : 'source-badge--domclick';
      const rating = Math.min(5, Math.max(0, Math.round(Number(review.rating) || 0)));
      const sourceUrl = /^https:\/\//i.test(review.sourceUrl || '') ? review.sourceUrl : '';
      const id = escapeHtml(review.id);
      const publish = review.status !== 'published'
        ? `<button type="button" class="btn btn--primary btn--sm" data-review-id="${id}" data-decision="published">Опубликовать</button>` : '';
      const hide = review.status !== 'rejected'
        ? `<button type="button" class="btn btn--surface btn--sm" data-review-id="${id}" data-decision="rejected">${review.status === 'published' ? 'Скрыть с сайта' : 'Отклонить'}</button>` : '';

      return `
        <article class="review-card">
          <div class="review-card__top">
            <div>
              <div class="review-card__author">${escapeHtml(review.author || 'Клиент')}</div>
              <div class="review-card__date">${escapeHtml(review.date || '')}</div>
            </div>
            <span class="source-badge ${badgeClass}">${source}</span>
          </div>
          <div class="review-card__stars" aria-label="Оценка ${rating} из 5">${starSvg.repeat(rating)}</div>
          ${review.dealInfo ? `<div class="review-card__deal">${escapeHtml(review.dealInfo)}</div>` : ''}
          <blockquote class="review-card__text">«${escapeHtml(review.text || '')}»</blockquote>
          ${review.reply?.text ? `<div class="review-reply"><p>${escapeHtml(review.reply.text)}</p></div>` : ''}
          ${sourceUrl ? `<a href="${escapeHtml(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="review-card__link">Оригинал на ${source} ↗</a>` : ''}
          ${moderationError ? '' : `<div class="moderation-actions">${publish}${hide}</div>`}
        </article>`;
    }).join('');
  }

  function setModerationBusy(busy) {
    moderationBusy = busy;
    syncReviewsBtn.disabled = busy;
    reviewsGrid.querySelectorAll('[data-decision]').forEach((button) => { button.disabled = busy; });
  }

  /* --------------------------------------------------------------------------
     Collect Live Edits Back Into JSON State
     -------------------------------------------------------------------------- */
  function syncAllFromPage() {
    document.querySelectorAll('[data-bind]').forEach((el) => {
      setByPath(siteData, el.dataset.bind, el.textContent.trim());
    });

    document.querySelectorAll('[data-input-bind]').forEach((input) => {
      setByPath(siteData, input.dataset.inputBind, input.value.trim());
    });

    if (siteData.profile?.phoneDisplay) {
      const digits = siteData.profile.phoneDisplay.replace(/\D/g, '');
      if (digits.length >= 10) {
        siteData.profile.phoneDigits = digits.startsWith('8') ? `7${digits.slice(1)}` : digits;
      }
    }

    // Services
    siteData.services = Array.from(servicesLedger.querySelectorAll('[data-srv-idx]')).map((el, i) => ({
      ...(siteData.services[i] || {}),
      title: el.querySelector('[data-srv-field="title"]')?.textContent.trim() || '',
      text: el.querySelector('[data-srv-field="text"]')?.textContent.trim() || '',
    }));

    // Process blocks (sell & buy)
    if (processGroupsEditor) {
      const existingBlocks = ensureProcessBlocks();
      siteData.processBlocks = Array.from(processGroupsEditor.querySelectorAll('[data-group-idx]')).map((groupEl, gIdx) => {
        const prevBlock = existingBlocks[gIdx] || {};
        const prevSteps = Array.isArray(prevBlock.steps) ? prevBlock.steps : [];
        const noteTitleEl = groupEl.querySelector('[data-group-field="noteTitle"]');
        const noteTextEl = groupEl.querySelector('[data-group-field="noteText"]');
        const updated = {
          ...prevBlock,
          title: groupEl.querySelector('[data-group-field="title"]')?.textContent.trim() || prevBlock.title || '',
          desc: groupEl.querySelector('[data-group-field="desc"]')?.textContent.trim() || prevBlock.desc || '',
          steps: Array.from(groupEl.querySelectorAll('[data-step-idx]')).map((stepEl, sIdx) => ({
            ...(prevSteps[sIdx] || {}),
            title: stepEl.querySelector('[data-step-field="title"]')?.textContent.trim() || '',
            text: stepEl.querySelector('[data-step-field="text"]')?.textContent.trim() || '',
          })),
        };
        if (noteTitleEl) updated.noteTitle = noteTitleEl.textContent.trim();
        if (noteTextEl) updated.noteText = noteTextEl.textContent.trim();
        return updated;
      });
      delete siteData.processSteps;
    }

    // Categories
    if (categoriesChips) {
      const existingCats = ensureOfferCategories();
      siteData.offerCategories = Array.from(categoriesChips.querySelectorAll('[data-cat-idx]'))
        .map((chip, i) => ({
          id: existingCats[i]?.id || `cat-${Date.now()}-${i}`,
          label: chip.querySelector('[data-cat-label]')?.textContent.trim() || existingCats[i]?.label || 'Город',
        }))
        .filter((c) => c.label.length > 0);
    }

    siteData.articles = Array.from(articlesEditor.querySelectorAll('[data-article-index]')).map((article) => ({
      id: siteData.articles?.[Number(article.dataset.articleIndex)]?.id || `article-${Date.now()}-${article.dataset.articleIndex}`,
      title: article.querySelector('[data-article-field="title"]').value.trim(),
      summary: article.querySelector('[data-article-field="summary"]').value.trim(),
      body: article.querySelector('[data-article-field="body"]').value.trim(),
    }));

    // Offers
    siteData.offers = Array.from(offersGrid.querySelectorAll('[data-offer-idx]')).map((card, i) => {
      const prev = siteData.offers[i] || { id: `offer-${Date.now()}-${i}` };
      return {
        ...prev,
        title: card.querySelector('[data-offer-field="title"]')?.textContent.trim() || '',
        subtitle: card.querySelector('[data-offer-field="subtitle"]')?.textContent.trim() || '',
        region: card.querySelector('[data-offer-region]')?.value || 'all',
      };
    });
  }

  async function saveEverything() {
    syncAllFromPage();
    const incompleteArticle = siteData.articles.findIndex((article) => !article.title || !article.body);
    if (incompleteArticle !== -1) {
      const field = siteData.articles[incompleteArticle].title ? 'body' : 'title';
      articlesEditor.querySelector(`[data-article-index="${incompleteArticle}"] [data-article-field="${field}"]`).focus();
      setStatus('Заполните заголовок и текст статьи или удалите её.', 'dirty');
      return;
    }
    saveAllBtn.disabled = true;
    setStatus('Сохраняем изменения…');
    try {
      await apiCall('save-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(siteData),
      });
      isDirty = false;
      setStatus('Опубликовано на сайте!', 'ok');
    } catch (err) {
      setStatus(`Ошибка: ${err.message}`, 'dirty');
    } finally {
      saveAllBtn.disabled = false;
    }
  }

  /* --------------------------------------------------------------------------
     Wire Interactive Editor Listeners
     -------------------------------------------------------------------------- */
  function wireEditorEvents() {
    // Strip rich formatting on paste in contenteditable
    editorApp.addEventListener('paste', (e) => {
      if (!e.target.closest('[contenteditable="true"]')) return;
      e.preventDefault();
      const plain = (e.clipboardData || window.clipboardData).getData('text/plain');
      document.execCommand('insertText', false, plain);
    });

    // Track edits live + debounced history snapshots
    editorApp.addEventListener('input', (e) => {
      if (e.target.id === 'editablePhone') {
        const hp = document.getElementById('headerPhonePreview');
        if (hp) hp.textContent = e.target.textContent.trim();
      }
      if (e.target.closest('[contenteditable="true"], input, select, textarea')) {
        markDirty();
        scheduleTextHistorySnapshot();
      }
    });

    editorApp.addEventListener('focusout', (e) => {
      if (e.target.closest('[contenteditable="true"], input, select, textarea') && historyDebounceTimer) {
        syncAllFromPage();
        pushHistorySnapshot();
      }
    });

    // Layout-independent shortcuts: Ctrl+S, Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y (works in RU & EN layouts!)
    window.addEventListener('keydown', (e) => {
      if (editorApp.classList.contains('hidden')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;
      if (e.target.closest?.('[data-article-field]') && e.code !== 'KeyS') return;

      if (e.code === 'KeyS') {
        e.preventDefault();
        saveEverything();
        return;
      }

      if (e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) {
          performRedo();
        } else {
          performUndo();
        }
        return;
      }

      if (e.code === 'KeyY') {
        e.preventDefault();
        performRedo();
      }
    });

    undoBtn?.addEventListener('click', performUndo);
    redoBtn?.addEventListener('click', performRedo);

    // Portrait file upload + drag-and-drop
    const portraitInput = document.getElementById('portraitFileInput');
    const portraitZone = document.getElementById('portraitDropZone');

    async function handlePortraitFile(file) {
      if (!file) return;
      setStatus('Загружаем портрет…');
      try {
        const uploadedPath = await uploadImageFile(file);
        siteData.profile.portrait = uploadedPath;
        document.getElementById('portraitImg').src = uploadedPath;
        pushHistorySnapshot();
        markDirty();
        setStatus('Портрет загружен — нажмите «Сохранить на сайт»', 'dirty');
      } catch (err) {
        setStatus(`Ошибка фото: ${err.message}`, 'dirty');
      }
    }

    portraitInput.addEventListener('change', (e) => {
      handlePortraitFile(e.target.files?.[0]);
      e.target.value = '';
    });

    portraitZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      portraitZone.classList.add('drop-active');
    });
    portraitZone.addEventListener('dragleave', () => portraitZone.classList.remove('drop-active'));
    portraitZone.addEventListener('drop', (e) => {
      e.preventDefault();
      portraitZone.classList.remove('drop-active');
      handlePortraitFile(e.dataTransfer?.files?.[0]);
    });

    // Manage Cities / Categories (add, rename, delete)
    function addNewCategory() {
      const label = (newCategoryInput?.value || '').trim();
      if (!label) return;
      syncAllFromPage();
      const cats = ensureOfferCategories();
      const id = `city-${Date.now().toString(36)}`;
      cats.push({ id, label });
      newCategoryInput.value = '';
      renderCategories();
      renderOffers();
      pushHistorySnapshot();
      markDirty();
      setStatus(`Добавлен город «${label}» — нажмите «Сохранить на сайт»`, 'dirty');
    }

    addCategoryBtn?.addEventListener('click', addNewCategory);
    newCategoryInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addNewCategory();
      }
    });

    categoriesChips?.addEventListener('click', (e) => {
      const del = e.target.closest('[data-cat-del]');
      if (!del) return;
      syncAllFromPage();
      const idx = Number(del.dataset.catDel);
      const [removed] = siteData.offerCategories.splice(idx, 1);
      if (removed) {
        siteData.offers.forEach((o) => {
          if (o.region === removed.id) o.region = 'all';
        });
      }
      renderCategories();
      renderOffers();
      pushHistorySnapshot();
      markDirty();
    });

    categoriesChips?.addEventListener('focusout', (e) => {
      if (e.target.matches('[data-cat-label]')) {
        syncAllFromPage();
        renderOffers();
        pushHistorySnapshot();
      }
    });

    // Bulk multi-file upload into «Актуальные предложения»
    const bulkInput = document.getElementById('bulkOffersUpload');
    const offersSection = document.getElementById('offers');

    async function handleBulkFiles(fileList) {
      const files = Array.from(fileList || []).filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type));
      if (!files.length) return;
      syncAllFromPage();
      setStatus(`Загружаем картинки (${files.length})…`);
      let added = 0;
      for (const file of files) {
        try {
          const uploadedPath = await uploadImageFile(file);
          siteData.offers.unshift({
            id: `offer-${Date.now()}-${added}`,
            title: 'Новое предложение',
            subtitle: 'Нажмите, чтобы подписать район и условия',
            region: 'spb',
            image: uploadedPath,
          });
          added++;
        } catch (err) {
          setStatus(`Ошибка загрузки ${file.name}: ${err.message}`, 'dirty');
        }
      }
      if (added > 0) {
        renderOffers();
        pushHistorySnapshot();
        markDirty();
        setStatus(`Загружено картинок: ${added}. Нажмите «Сохранить на сайт»!`, 'dirty');
      }
    }

    if (bulkInput) {
      bulkInput.addEventListener('change', (e) => {
        handleBulkFiles(e.target.files);
        e.target.value = '';
      });
    }

    if (offersSection) {
      offersSection.addEventListener('dragover', (e) => {
        if (e.target.closest('[data-offer-drop]')) return;
        e.preventDefault();
        offersGrid.classList.add('drop-active');
      });
      offersSection.addEventListener('dragleave', () => offersGrid.classList.remove('drop-active'));
      offersSection.addEventListener('drop', (e) => {
        if (e.target.closest('[data-offer-drop]')) return;
        e.preventDefault();
        offersGrid.classList.remove('drop-active');
        handleBulkFiles(e.dataTransfer?.files);
      });
    }

    // Individual offer card upload / drag-drop / reorder / delete
    async function handleReplaceOfferImage(idx, file) {
      if (!file) return;
      syncAllFromPage();
      setStatus('Заменяем картинку…');
      try {
        const uploadedPath = await uploadImageFile(file);
        siteData.offers[idx].image = uploadedPath;
        renderOffers();
        pushHistorySnapshot();
        markDirty();
        setStatus('Картинка заменена — нажмите «Сохранить на сайт»', 'dirty');
      } catch (err) {
        setStatus(`Ошибка фото: ${err.message}`, 'dirty');
      }
    }

    offersGrid.addEventListener('change', (e) => {
      const up = e.target.closest('input[data-offer-upload]');
      if (up) {
        handleReplaceOfferImage(Number(up.dataset.offerUpload), up.files?.[0]);
        up.value = '';
      }
    });

    offersGrid.addEventListener('dragover', (e) => {
      const zone = e.target.closest('[data-offer-drop]');
      if (!zone) return;
      e.preventDefault();
      zone.classList.add('drop-active');
    });

    offersGrid.addEventListener('dragleave', (e) => {
      const zone = e.target.closest('[data-offer-drop]');
      if (zone) zone.classList.remove('drop-active');
    });

    offersGrid.addEventListener('drop', (e) => {
      const zone = e.target.closest('[data-offer-drop]');
      if (!zone) return;
      e.preventDefault();
      zone.classList.remove('drop-active');
      handleReplaceOfferImage(Number(zone.dataset.offerDrop), e.dataTransfer?.files?.[0]);
    });

    offersGrid.addEventListener('click', (e) => {
      const moveBtn = e.target.closest('[data-offer-move]');
      if (moveBtn) {
        syncAllFromPage();
        const idx = Number(moveBtn.dataset.idx);
        const target = idx + (moveBtn.dataset.offerMove === 'prev' ? -1 : 1);
        if (target >= 0 && target < siteData.offers.length) {
          const [item] = siteData.offers.splice(idx, 1);
          siteData.offers.splice(target, 0, item);
          renderOffers();
          pushHistorySnapshot();
          markDirty();
        }
        return;
      }

      const delBtn = e.target.closest('[data-offer-del]');
      if (delBtn) {
        syncAllFromPage();
        siteData.offers.splice(Number(delBtn.dataset.offerDel), 1);
        renderOffers();
        pushHistorySnapshot();
        markDirty();
      }
    });

    document.getElementById('addArticleBtn').addEventListener('click', () => {
      syncAllFromPage();
      pushHistorySnapshot();
      siteData.articles.unshift({ id: `article-${Date.now()}`, title: '', summary: '', body: '' });
      renderArticles();
      pushHistorySnapshot();
      markDirty();
      articlesEditor.querySelector('[data-article-field="title"]').focus();
    });

    articlesEditor.addEventListener('click', (event) => {
      const button = event.target.closest('[data-delete-article]');
      if (!button) return;
      syncAllFromPage();
      pushHistorySnapshot();
      siteData.articles.splice(Number(button.dataset.deleteArticle), 1);
      renderArticles();
      pushHistorySnapshot();
      markDirty();
      document.getElementById('addArticleBtn').focus();
    });

    moderationFilters.addEventListener('click', (event) => {
      const button = event.target.closest('[data-review-status]');
      if (!button || moderationBusy) return;
      reviewFilter = button.dataset.reviewStatus;
      moderationStatus.textContent = moderationError;
      renderReviews();
    });

    syncReviewsBtn.addEventListener('click', async () => {
      setModerationBusy(true);
      moderationStatus.textContent = 'Проверяем Домклик и Авито…';
      try {
        const result = await apiCall('sync-reviews', { method: 'POST' });
        if (!Array.isArray(result.moderation)) throw new Error('Сервер не вернул очередь модерации.');
        reviewModeration = result.moderation;
        moderationError = '';
        renderReviews();
        const unavailable = [
          result.domclickLive ? '' : 'Домклик',
          result.avitoLive ? '' : 'Авито',
        ].filter(Boolean);
        moderationStatus.textContent = unavailable.length
          ? `Не удалось получить отзывы: ${unavailable.join(', ')}.`
          : 'Проверка завершена. Новые отзывы ждут решения.';
      } catch (error) {
        moderationStatus.textContent = error.message;
      } finally {
        setModerationBusy(false);
      }
    });

    reviewsGrid.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-decision]');
      if (!button || moderationBusy) return;
      setModerationBusy(true);
      moderationStatus.textContent = 'Сохраняем решение…';
      try {
        const { reviewId: id, decision } = button.dataset;
        const result = await apiCall('moderate-review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id, decision }),
        });
        reviewModeration = result.moderation;
        renderReviews();
        moderationFilters.querySelector('[aria-pressed="true"]').focus();
        moderationStatus.textContent = decision === 'published' ? 'Отзыв опубликован.' : 'Отзыв скрыт.';
      } catch (error) {
        moderationStatus.textContent = error.message;
      } finally {
        setModerationBusy(false);
      }
    });

    // Save & Logout
    saveAllBtn.addEventListener('click', saveEverything);
    logoutBtn.addEventListener('click', async () => {
      await apiCall('logout', { method: 'POST' }).catch(() => {});
      window.location.reload();
    });

    window.addEventListener('beforeunload', (e) => {
      if (isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });
  }

  async function openEditor() {
    const loaded = await apiCall('load');
    siteData = loaded.site;
    reviewModeration = Array.isArray(loaded.moderation) ? loaded.moderation : [];
    moderationError = loaded.moderationError || (Array.isArray(loaded.moderation) ? '' : 'Сервер не вернул очередь модерации.');
    moderationStatus.textContent = moderationError;

    loginGate.classList.add('hidden');
    editorApp.classList.remove('hidden');

    hydrateStaticBindings();
    renderServices();
    renderCategories();
    renderOffers();
    renderProcessSteps();
    renderArticles();
    renderReviews();
    historyStack = [];
    historyIndex = -1;
    pushHistorySnapshot();
    setStatus('Готово к редактированию');
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', async () => {
    wireEditorEvents();

    const status = await detectApi();
    if (!status) {
      setNotice(
        'Сервер редактора недоступен (на статическом GitHub Pages сохранение файлов отключено). Запустите локально через node scripts/serve.mjs или загрузите сайт на PHP-хостинг.',
        'error'
      );
      document.getElementById('loginSubmit').disabled = true;
      return;
    }

    if (!status.configured) {
      setNotice(
        'Чтобы включить редактор на хостинге, скопируйте api/config.example.php в api/config.php и задайте там пароль.',
        'error'
      );
    } else if (status.localMode) {
      setNotice('Локальный предпросмотр: пароль по умолчанию — neva2026');
    }

    if (status.authenticated) {
      await openEditor();
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('adminPassword').value;
      setNotice('');
      try {
        await apiCall('login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        await openEditor();
      } catch (err) {
        setNotice(err.message, 'error');
      }
    });
  });
})();
