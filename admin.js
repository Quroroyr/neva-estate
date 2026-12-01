(() => {
  'use strict';

  let apiEndpoint = '/api/admin';
  let siteData = null;
  let reviewsData = null;
  let isDirty = false;

  const loginGate = document.getElementById('loginGate');
  const editorApp = document.getElementById('editorApp');
  const loginForm = document.getElementById('loginForm');
  const loginNotice = document.getElementById('loginNotice');
  const editorStatus = document.getElementById('editorStatus');
  const saveAllBtn = document.getElementById('saveAllBtn');
  const logoutBtn = document.getElementById('logoutBtn');
  const servicesLedger = document.getElementById('servicesLedger');
  const objectsGrid = document.getElementById('objectsGrid');
  const processStepsList = document.getElementById('processStepsList');
  const reviewsGrid = document.getElementById('reviewsGrid');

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

  function renderObjects() {
    const list = siteData.objects || [];
    objectsGrid.innerHTML = list
      .map(
        (obj, idx) => `
      <article class="object-card" data-obj-idx="${idx}">
        <div class="object-card__media${obj.isFloorplan ? ' object-card__media--plan' : ''}" data-obj-drop="${idx}">
          <img src="${escapeHtml(obj.image || 'assets/obj-belgradskaya.jpg')}" alt="${escapeHtml(obj.specs || 'Квартира')}" />
          <span class="object-card__badge is-editable" contenteditable="true" data-obj-field="badge">${escapeHtml(obj.badge || 'Домклик')}</span>

          <div class="img-edit-controls">
            <label class="img-edit-btn">
              Заменить фото
              <input type="file" accept="image/jpeg,image/png,image/webp" data-obj-upload="${idx}" />
            </label>
            <button type="button" class="img-edit-btn ${obj.isFloorplan ? 'img-edit-btn--active' : 'img-edit-btn--light'}" data-obj-plan="${idx}" title="Не обрезать планировку">
              Планировка
            </button>
            <button type="button" class="img-edit-btn img-edit-btn--light" data-obj-move="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''} title="Выше">↑</button>
            <button type="button" class="img-edit-btn img-edit-btn--light" data-obj-move="down" data-idx="${idx}" ${idx === list.length - 1 ? 'disabled' : ''} title="Ниже">↓</button>
            <button type="button" class="img-edit-btn" data-obj-del="${idx}" title="Удалить квартиру">✕</button>
          </div>
        </div>

        <div class="object-card__body">
          <div class="object-card__price-row">
            <span class="object-card__price tabular is-editable" contenteditable="true" data-obj-field="price">${escapeHtml(obj.price || '0 ₽')}</span>
            <span class="object-card__ppm tabular is-editable" contenteditable="true" data-obj-field="ppm">${escapeHtml(obj.ppm || '₽/м²')}</span>
          </div>
          <h3 class="object-card__specs tabular is-editable" contenteditable="true" data-obj-field="specs">${escapeHtml(obj.specs || '')}</h3>
          <p class="object-card__address">
            <svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <path d="M8 1.5a4.5 4.5 0 0 0-4.5 4.5c0 3.3 4.5 8.5 4.5 8.5s4.5-5.2 4.5-8.5A4.5 4.5 0 0 0 8 1.5Zm0 6.2a1.7 1.7 0 1 1 0-3.4 1.7 1.7 0 0 1 0 3.4Z" />
            </svg>
            <span class="is-editable" contenteditable="true" data-obj-field="address" style="flex:1;">${escapeHtml(obj.address || '')}</span>
          </p>

          <div class="card-meta-bar">
            <select class="mini-select" data-obj-input="region" aria-label="Регион">
              <option value="spb" ${obj.region === 'spb' ? 'selected' : ''}>Санкт-Петербург</option>
              <option value="lo" ${obj.region === 'lo' ? 'selected' : ''}>Ленобласть и Пушкин</option>
            </select>
            <input
              class="mini-input"
              type="url"
              data-obj-input="listingUrl"
              value="${escapeHtml(obj.listingUrl || '')}"
              placeholder="Ссылка на Домклик или Авито"
            />
          </div>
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

    // Objects
    siteData.objects = Array.from(objectsGrid.querySelectorAll('[data-obj-idx]')).map((card, i) => {
      const prev = siteData.objects[i] || { id: `obj-${Date.now()}-${i}` };
      const getTxt = (f) => card.querySelector(`[data-obj-field="${f}"]`)?.textContent.trim() || '';
      const region = card.querySelector('[data-obj-input="region"]')?.value || 'spb';
      const listingUrl = card.querySelector('[data-obj-input="listingUrl"]')?.value.trim() || '';
      const specs = getTxt('specs');
      const address = getTxt('address');
      const isAvito = listingUrl.includes('avito.ru');

      return {
        ...prev,
        badge: getTxt('badge'),
        price: getTxt('price'),
        ppm: getTxt('ppm'),
        specs,
        address,
        region,
        listingUrl,
        listingLabel: isAvito ? 'Смотреть на Авито' : 'Смотреть на Домклик',
        inquiryText: `Здравствуйте! Интересует объект: ${specs} (${address}).`,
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

    // Track edits live
    editorApp.addEventListener('input', (e) => {
      if (e.target.id === 'editablePhone') {
        const hp = document.getElementById('headerPhonePreview');
        if (hp) hp.textContent = e.target.textContent.trim();
      }
      if (e.target.closest('[contenteditable="true"], input, select')) {
        markDirty();
      }
    });

    // Ctrl+S / Cmd+S shortcut
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && !editorApp.classList.contains('hidden')) {
        e.preventDefault();
        saveEverything();
      }
    });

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

    // Add new object
    document.getElementById('addObjectBtn').addEventListener('click', () => {
      syncAllFromPage();
      siteData.objects.unshift({
        id: `obj-${Date.now()}`,
        price: '12 500 000 ₽',
        ppm: '220 000 ₽/м²',
        specs: '2-комн. квартира · 56,8 м² · 7/14 эт.',
        address: 'Санкт-Петербург, укажите адрес',
        region: 'spb',
        badge: 'Домклик',
        image: 'assets/obj-belgradskaya.jpg',
        isFloorplan: false,
        listingUrl: '',
        listingLabel: 'Смотреть на Домклик',
      });
      renderObjects();
      markDirty();
    });

    // Objects upload / drag-and-drop / plan toggle / reorder / delete
    async function handleObjectImage(idx, file) {
      if (!file) return;
      syncAllFromPage();
      setStatus('Загружаем фото объекта…');
      try {
        const uploadedPath = await uploadImageFile(file);
        siteData.objects[idx].image = uploadedPath;
        renderObjects();
        markDirty();
        setStatus('Фото загружено — нажмите «Сохранить на сайт»', 'dirty');
      } catch (err) {
        setStatus(`Ошибка фото: ${err.message}`, 'dirty');
      }
    }

    objectsGrid.addEventListener('change', (e) => {
      const up = e.target.closest('input[data-obj-upload]');
      if (up) {
        handleObjectImage(Number(up.dataset.objUpload), up.files?.[0]);
        up.value = '';
      }
    });

    objectsGrid.addEventListener('dragover', (e) => {
      const zone = e.target.closest('[data-obj-drop]');
      if (!zone) return;
      e.preventDefault();
      zone.classList.add('drop-active');
    });

    objectsGrid.addEventListener('dragleave', (e) => {
      const zone = e.target.closest('[data-obj-drop]');
      if (zone) zone.classList.remove('drop-active');
    });

    objectsGrid.addEventListener('drop', (e) => {
      const zone = e.target.closest('[data-obj-drop]');
      if (!zone) return;
      e.preventDefault();
      zone.classList.remove('drop-active');
      handleObjectImage(Number(zone.dataset.objDrop), e.dataTransfer?.files?.[0]);
    });

    objectsGrid.addEventListener('click', (e) => {
      const planBtn = e.target.closest('[data-obj-plan]');
      if (planBtn) {
        syncAllFromPage();
        const idx = Number(planBtn.dataset.objPlan);
        siteData.objects[idx].isFloorplan = !siteData.objects[idx].isFloorplan;
        renderObjects();
        markDirty();
        return;
      }

      const moveBtn = e.target.closest('[data-obj-move]');
      if (moveBtn) {
        syncAllFromPage();
        const idx = Number(moveBtn.dataset.idx);
        const target = idx + (moveBtn.dataset.objMove === 'up' ? -1 : 1);
        if (target >= 0 && target < siteData.objects.length) {
          const [item] = siteData.objects.splice(idx, 1);
          siteData.objects.splice(target, 0, item);
          renderObjects();
          markDirty();
        }
        return;
      }

      const delBtn = e.target.closest('[data-obj-del]');
      if (delBtn) {
        syncAllFromPage();
        siteData.objects.splice(Number(delBtn.dataset.objDel), 1);
        renderObjects();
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
      markDirty();
    });

    reviewsGrid.addEventListener('change', (e) => {
      const sel = e.target.closest('[data-rev-source]');
      if (sel) {
        syncAllFromPage();
        renderReviews();
        markDirty();
      }
    });

    reviewsGrid.addEventListener('click', (e) => {
      const del = e.target.closest('[data-rev-del]');
      if (del) {
        syncAllFromPage();
        reviewsData.reviews.splice(Number(del.dataset.revDel), 1);
        renderReviews();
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
    renderObjects();
    renderProcessSteps();
    renderReviews();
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
