(() => {
  'use strict';

  let apiEndpoint = '/api/admin';
  let siteData = null;
  let reviewsData = null;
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
  const offersGrid = document.getElementById('offersGrid');
  const processStepsList = document.getElementById('processStepsList');
  const reviewsGrid = document.getElementById('reviewsGrid');

  function cloneState(site, reviews) {
    return JSON.stringify({ site, reviews });
  }

  function updateHistoryButtons() {
    if (undoBtn) undoBtn.disabled = historyIndex <= 0;
    if (redoBtn) redoBtn.disabled = historyIndex < 0 || historyIndex >= historyStack.length - 1;
  }

  function pushHistorySnapshot() {
    clearTimeout(historyDebounceTimer);
    historyDebounceTimer = null;
    if (!siteData || !reviewsData) return;
    const snap = cloneState(siteData, reviewsData);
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
    const parsed = JSON.parse(historyStack[historyIndex]);
    siteData = parsed.site;
    reviewsData = parsed.reviews;
    hydrateStaticBindings();
    renderServices();
    renderOffers();
    renderProcessSteps();
    renderReviews();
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
    const steps = siteData.processSteps || [];
    processStepsList.innerHTML = steps
      .map(
        (st, idx) => `
      <li class="process-step is-reached" data-step-idx="${idx}">
        <span class="process-step__num tabular">${idx + 1}</span>
        <h3 class="process-step__title is-editable" contenteditable="true" data-step-field="title">${escapeHtml(st.title)}</h3>
        <p class="process-step__text is-editable" contenteditable="true" data-step-field="text">${escapeHtml(st.text)}</p>
      </li>
    `
      )
      .join('');
  }

  function renderOffers() {
    const list = siteData.offers || [];
    if (!list.length) {
      offersGrid.innerHTML =
        '<p style="grid-column: 1 / -1; color: var(--pn-ink-secondary);">Пока нет картинок — нажмите «+ Загрузить картинки» или перетащите файлы прямо в эту область.</p>';
      return;
    }

    offersGrid.innerHTML = list
      .map(
        (offer, idx) => `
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
          <select class="mini-select" style="margin-top: 4px;" data-offer-region="${idx}" aria-label="Категория фильтра">
            <option value="all" ${offer.region === 'all' ? 'selected' : ''}>Общее (во всех)</option>
            <option value="spb" ${offer.region === 'spb' ? 'selected' : ''}>Санкт-Петербург</option>
            <option value="lo" ${offer.region === 'lo' ? 'selected' : ''}>Ленобласть</option>
          </select>
        </div>
      </article>
    `
      )
      .join('');
  }

  function renderReviews() {
    const list = reviewsData.reviews || [];
    const starSvg =
      '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="m8 1.3 2 4.1 4.5.7-3.3 3.2.8 4.5L8 11.7l-4 2.1.8-4.5L1.5 6.1 6 5.4l2-4.1Z" /></svg>';

    reviewsGrid.innerHTML = list
      .map((rev, idx) => {
        const badgeClass = rev.source === 'avito' ? 'source-badge--avito' : 'source-badge--domclick';
        return `
        <article class="review-card" data-rev-idx="${idx}">
          <div class="review-card__top">
            <div style="flex:1;">
              <div class="review-card__author is-editable" contenteditable="true" data-rev-field="author">${escapeHtml(rev.author || 'Имя клиента')}</div>
              <div class="review-card__date is-editable" contenteditable="true" data-rev-field="date">${escapeHtml(rev.date || 'Дата')}</div>
            </div>
            <span class="source-badge ${badgeClass}">${escapeHtml(rev.source === 'avito' ? 'Авито' : 'Домклик')}</span>
          </div>

          <div class="review-card__stars">${starSvg.repeat(5)}</div>

          <div class="review-card__deal is-editable" contenteditable="true" data-rev-field="dealInfo">${escapeHtml(rev.dealInfo || 'Подтверждённая сделка')}</div>

          <blockquote class="review-card__text is-editable" contenteditable="true" data-rev-field="text">${escapeHtml(rev.text || '')}</blockquote>

          <div class="review-reply">
            <div class="review-reply__head">
              <span>Ответ риелтора</span>
            </div>
            <p class="is-editable" contenteditable="true" data-rev-field="replyText">${escapeHtml(rev.reply?.text || '')}</p>
          </div>

          <div class="review-card__admin-bar">
            <select class="mini-select" style="max-width: 140px;" data-rev-source="${idx}" aria-label="Площадка">
              <option value="domclick" ${rev.source === 'domclick' ? 'selected' : ''}>Домклик</option>
              <option value="avito" ${rev.source === 'avito' ? 'selected' : ''}>Авито</option>
            </select>
            <button type="button" class="btn btn--surface btn--sm" data-rev-del="${idx}" style="min-height: 34px; color: var(--pn-red);">
              Удалить
            </button>
          </div>
        </article>
      `;
      })
      .join('');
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

    // Process steps
    siteData.processSteps = Array.from(processStepsList.querySelectorAll('[data-step-idx]')).map((el, i) => ({
      ...(siteData.processSteps[i] || {}),
      title: el.querySelector('[data-step-field="title"]')?.textContent.trim() || '',
      text: el.querySelector('[data-step-field="text"]')?.textContent.trim() || '',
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

    // Reviews
    reviewsData.reviews = Array.from(reviewsGrid.querySelectorAll('[data-rev-idx]')).map((card, i) => {
      const prev = reviewsData.reviews[i] || { id: `rev-${Date.now()}-${i}` };
      const getTxt = (f) => card.querySelector(`[data-rev-field="${f}"]`)?.textContent.trim() || '';
      const source = card.querySelector('[data-rev-source]')?.value === 'avito' ? 'avito' : 'domclick';
      const replyText = getTxt('replyText');

      return {
        ...prev,
        source,
        sourceLabel: source === 'avito' ? 'Авито' : 'Домклик',
        author: getTxt('author'),
        date: getTxt('date'),
        dealInfo: getTxt('dealInfo'),
        text: getTxt('text'),
        rating: 5,
        reply: replyText
          ? {
              author: siteData.profile?.name || 'Евгения Васильева',
              date: prev.reply?.date || '',
              text: replyText,
            }
          : null,
        sourceUrl:
          source === 'avito'
            ? siteData.profile?.avitoUrl || 'https://www.avito.ru/brands/f4e15c75b1a8ec0bf5187af35655e05f'
            : `${(siteData.profile?.domclickUrl || 'https://agencies.domclick.ru/agent/17272184').replace(/\/$/, '')}/reviews`,
      };
    });
  }

  async function saveEverything() {
    syncAllFromPage();
    saveAllBtn.disabled = true;
    setStatus('Сохраняем изменения…');
    try {
      await apiCall('save-site', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(siteData),
      });
      await apiCall('save-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reviewsData),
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
      if (e.target.closest('[contenteditable="true"], input, select')) {
        markDirty();
        scheduleTextHistorySnapshot();
      }
    });

    editorApp.addEventListener('focusout', (e) => {
      if (e.target.closest('[contenteditable="true"], input, select') && historyDebounceTimer) {
        syncAllFromPage();
        pushHistorySnapshot();
      }
    });

    // Layout-independent shortcuts: Ctrl+S, Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y (works in RU & EN layouts!)
    window.addEventListener('keydown', (e) => {
      if (editorApp.classList.contains('hidden')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (!mod || e.altKey) return;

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

    // Add / edit / delete reviews
    document.getElementById('addReviewBtn').addEventListener('click', () => {
      syncAllFromPage();
      reviewsData.reviews.unshift({
        id: `rev-${Date.now()}`,
        source: 'domclick',
        sourceLabel: 'Домклик',
        author: 'Имя клиента',
        rating: 5,
        date: 'Сегодня',
        dealInfo: 'Подтверждённая сделка',
        text: 'Напишите здесь текст отзыва клиента…',
        reply: {
          author: siteData.profile?.name || 'Евгения Васильева',
          date: '',
          text: 'Спасибо за отзыв!',
        },
        sourceUrl: 'https://agencies.domclick.ru/agent/17272184/reviews',
      });
      renderReviews();
      pushHistorySnapshot();
      markDirty();
    });

    reviewsGrid.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-rev-source]');
      if (sel) {
        syncAllFromPage();
        renderReviews();
        pushHistorySnapshot();
        markDirty();
      }
    });

    reviewsGrid.addEventListener('click', (e) => {
      const del = e.target.closest('[data-rev-del]');
      if (del) {
        syncAllFromPage();
        reviewsData.reviews.splice(Number(del.dataset.revDel), 1);
        renderReviews();
        pushHistorySnapshot();
        markDirty();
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
    reviewsData = loaded.reviews;

    loginGate.classList.add('hidden');
    editorApp.classList.remove('hidden');

    hydrateStaticBindings();
    renderServices();
    renderOffers();
    renderProcessSteps();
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
