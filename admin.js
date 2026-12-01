(() => {
  'use strict';

  let apiEndpoint = '/api/admin';
  let siteData = null;
  let reviewsData = null;

  const loginView = document.getElementById('loginView');
  const dashboardView = document.getElementById('dashboardView');
  const loginForm = document.getElementById('loginForm');
  const loginNotice = document.getElementById('loginNotice');
  const modeBanner = document.getElementById('modeBanner');
  const logoutBtn = document.getElementById('logoutBtn');
  const objectsPanel = document.getElementById('objectsPanel');
  const reviewsPanel = document.getElementById('reviewsPanel');
  const addObjectBtn = document.getElementById('addObjectBtn');
  const saveAllBtn = document.getElementById('saveAllBtn');
  const saveStatus = document.getElementById('saveStatus');

  function setNotice(el, text, type = '') {
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = text;
    el.className = `notice${type ? ` notice--${type}` : ''}`;
  }

  function escapeAttr(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  async function detectApi() {
    const candidates = ['api/admin.php', '/api/admin'];
    for (const base of candidates) {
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
        // Try next backend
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
     Render Profile Tab
     -------------------------------------------------------------------------- */
  function fillProfileForm() {
    const p = siteData?.profile || {};
    document.getElementById('portraitPreview').src = p.portrait || 'assets/portrait.png';
    document.getElementById('profilePortraitPath').value = p.portrait || '';
    document.getElementById('profilePhoneDisplay').value = p.phoneDisplay || '';
    document.getElementById('profilePhoneDigits').value = p.phoneDigits || '';
    document.getElementById('profileTelegram').value = p.telegramUrl || '';
    document.getElementById('profileWhatsapp').value = p.whatsappUrl || '';
    document.getElementById('profileDomclick').value = p.domclickUrl || '';
    document.getElementById('profileAvito').value = p.avitoUrl || '';
    document.getElementById('profileHeroLead').value = p.heroLead || '';
  }

  function collectProfileForm() {
    const p = siteData.profile || {};
    p.portrait = document.getElementById('profilePortraitPath').value.trim();
    p.phoneDisplay = document.getElementById('profilePhoneDisplay').value.trim();
    p.phoneDigits = document.getElementById('profilePhoneDigits').value.replace(/\D/g, '');
    p.telegramUrl = document.getElementById('profileTelegram').value.trim();
    p.whatsappUrl = document.getElementById('profileWhatsapp').value.trim();
    p.domclickUrl = document.getElementById('profileDomclick').value.trim();
    p.avitoUrl = document.getElementById('profileAvito').value.trim();
    p.heroLead = document.getElementById('profileHeroLead').value.trim();
    siteData.profile = p;
  }

  /* --------------------------------------------------------------------------
     Render Objects Tab
     -------------------------------------------------------------------------- */
  function renderObjects() {
    const list = siteData?.objects || [];
    if (!list.length) {
      objectsPanel.innerHTML =
        '<div class="admin-card"><p style="color:var(--pn-ink-secondary)">Пока нет объектов. Нажмите «+ Добавить квартиру».</p></div>';
      return;
    }

    objectsPanel.innerHTML = list
      .map(
        (obj, idx) => `
      <article class="admin-card" data-obj-index="${idx}">
        <div class="admin-card__head">
          <h3 class="admin-card__title">Объект #${idx + 1} · ${escapeAttr(obj.specs || 'Новая квартира')}</h3>
          <div class="card-actions">
            <button type="button" class="btn btn--surface btn--sm" data-move="up" data-idx="${idx}" ${idx === 0 ? 'disabled' : ''}>↑</button>
            <button type="button" class="btn btn--surface btn--sm" data-move="down" data-idx="${idx}" ${idx === list.length - 1 ? 'disabled' : ''}>↓</button>
            <button type="button" class="btn btn--danger btn--sm" data-delete-obj="${idx}">Удалить</button>
          </div>
        </div>

        <div class="media-row">
          <div class="media-preview${obj.isFloorplan ? ' media-preview--plan' : ''}">
            <img src="${escapeAttr(obj.image || 'assets/obj-belgradskaya.jpg')}" alt="Фото объекта" />
          </div>
          <div class="upload-controls">
            <label class="upload-label">
              Загрузить фото с устройства
              <input type="file" accept="image/jpeg,image/png,image/webp" data-upload-obj="${idx}" />
            </label>
            <label class="checkbox-row">
              <input type="checkbox" data-field="isFloorplan" ${obj.isFloorplan ? 'checked' : ''} />
              Это планировка (показывать целиком на белом фоне, не обрезать)
            </label>
            <div class="field">
              <label>Путь к фото</label>
              <input type="text" data-field="image" value="${escapeAttr(obj.image)}" />
            </div>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label>Цена</label>
            <input type="text" data-field="price" value="${escapeAttr(obj.price)}" placeholder="12 500 000 ₽" />
          </div>
          <div class="field">
            <label>Цена за м²</label>
            <input type="text" data-field="ppm" value="${escapeAttr(obj.ppm)}" placeholder="250 000 ₽/м²" />
          </div>
          <div class="field">
            <label>Параметры (комнаты, площадь, этаж)</label>
            <input type="text" data-field="specs" value="${escapeAttr(obj.specs)}" placeholder="2-комн. квартира · 54,2 м² · 7/14 эт." />
          </div>
          <div class="field">
            <label>Регион для фильтра</label>
            <select data-field="region">
              <option value="spb" ${obj.region === 'spb' ? 'selected' : ''}>Санкт-Петербург</option>
              <option value="lo" ${obj.region === 'lo' ? 'selected' : ''}>Ленобласть и Пушкин</option>
            </select>
          </div>
          <div class="field">
            <label>Адрес</label>
            <input type="text" data-field="address" value="${escapeAttr(obj.address)}" placeholder="Санкт-Петербург, ул. ..." />
          </div>
          <div class="field">
            <label>Бейдж на фото</label>
            <input type="text" data-field="badge" value="${escapeAttr(obj.badge)}" placeholder="Домклик · Авито" />
          </div>
          <div class="field">
            <label>Ссылка на объявление (Домклик / Авито)</label>
            <input type="url" data-field="listingUrl" value="${escapeAttr(obj.listingUrl)}" placeholder="https://domclick.ru/card/..." />
          </div>
          <div class="field">
            <label>Подпись ссылки</label>
            <input type="text" data-field="listingLabel" value="${escapeAttr(obj.listingLabel || 'Смотреть на Домклик')}" />
          </div>
        </div>
      </article>
    `
      )
      .join('');
  }

  function syncObjectsFromDom() {
    const cards = Array.from(objectsPanel.querySelectorAll('[data-obj-index]'));
    siteData.objects = cards.map((card, i) => {
      const existing = siteData.objects[i] || { id: `obj-${Date.now()}-${i}` };
      const getVal = (name) => card.querySelector(`[data-field="${name}"]`)?.value?.trim() || '';
      const isFloorplan = Boolean(card.querySelector('[data-field="isFloorplan"]')?.checked);
      const specs = getVal('specs');
      const address = getVal('address');
      return {
        ...existing,
        image: getVal('image'),
        isFloorplan,
        price: getVal('price'),
        ppm: getVal('ppm'),
        specs,
        region: getVal('region') || 'spb',
        address,
        badge: getVal('badge'),
        listingUrl: getVal('listingUrl'),
        listingLabel: getVal('listingLabel') || 'Смотреть на Домклик',
        inquiryText: `Здравствуйте! Интересует объект: ${specs} (${address}).`,
      };
    });
  }

  /* --------------------------------------------------------------------------
     Render Reviews Tab
     -------------------------------------------------------------------------- */
  function renderReviews() {
    const list = reviewsData?.reviews || [];
    reviewsPanel.innerHTML =
      `
      <div style="display:flex; justify-content:flex-end;">
        <button type="button" class="btn btn--primary btn--sm" id="addReviewBtn">+ Добавить отзыв</button>
      </div>
    ` +
      list
        .map(
          (rev, idx) => `
      <article class="admin-card" data-rev-index="${idx}">
        <div class="admin-card__head">
          <h3 class="admin-card__title">${escapeAttr(rev.author || 'Новый отзыв')} · ${escapeAttr(rev.sourceLabel || 'Домклик')}</h3>
          <button type="button" class="btn btn--danger btn--sm" data-delete-rev="${idx}">Удалить</button>
        </div>

        <div class="form-grid-2">
          <div class="field">
            <label>Автор</label>
            <input type="text" data-rfield="author" value="${escapeAttr(rev.author)}" />
          </div>
          <div class="field">
            <label>Площадка</label>
            <select data-rfield="source">
              <option value="domclick" ${rev.source === 'domclick' ? 'selected' : ''}>Домклик</option>
              <option value="avito" ${rev.source === 'avito' ? 'selected' : ''}>Авито</option>
            </select>
          </div>
          <div class="field">
            <label>Дата отзыва</label>
            <input type="text" data-rfield="date" value="${escapeAttr(rev.date)}" placeholder="15 мая 2026" />
          </div>
          <div class="field">
            <label>Детали сделки</label>
            <input type="text" data-rfield="dealInfo" value="${escapeAttr(rev.dealInfo)}" placeholder="Подтверждённая сделка" />
          </div>
        </div>

        <div class="field">
          <label>Текст отзыва</label>
          <textarea data-rfield="text">${escapeAttr(rev.text)}</textarea>
        </div>

        <div class="field">
          <label>Ответ риелтора (необязательно)</label>
          <textarea data-rfield="replyText">${escapeAttr(rev.reply?.text || '')}</textarea>
        </div>
      </article>
    `
        )
        .join('');
  }

  function syncReviewsFromDom() {
    const cards = Array.from(reviewsPanel.querySelectorAll('[data-rev-index]'));
    reviewsData.reviews = cards.map((card, i) => {
      const prev = reviewsData.reviews[i] || { id: `rev-${Date.now()}-${i}` };
      const getVal = (name) => card.querySelector(`[data-rfield="${name}"]`)?.value?.trim() || '';
      const source = getVal('source') === 'avito' ? 'avito' : 'domclick';
      const replyText = getVal('replyText');
      return {
        ...prev,
        source,
        sourceLabel: source === 'avito' ? 'Авито' : 'Домклик',
        author: getVal('author'),
        rating: 5,
        date: getVal('date'),
        dealInfo: getVal('dealInfo'),
        text: getVal('text'),
        reply: replyText
          ? {
              author: siteData?.profile?.name || 'Евгения Васильева',
              date: prev.reply?.date || '',
              text: replyText,
            }
          : null,
        sourceUrl:
          source === 'avito'
            ? siteData?.profile?.avitoUrl || 'https://www.avito.ru/brands/f4e15c75b1a8ec0bf5187af35655e05f'
            : `${siteData?.profile?.domclickUrl || 'https://agencies.domclick.ru/agent/17272184'}/reviews`,
      };
    });
  }

  /* --------------------------------------------------------------------------
     Load Dashboard & Wire Events
     -------------------------------------------------------------------------- */
  async function enterDashboard(statusInfo) {
    const loaded = await apiCall('load');
    siteData = loaded.site;
    reviewsData = loaded.reviews;

    loginView.classList.add('hidden');
    dashboardView.classList.remove('hidden');
    logoutBtn.classList.remove('hidden');

    if (statusInfo?.localMode) {
      setNotice(
        modeBanner,
        'Локальный режим (Node.js). После переноса на PHP-хостинг задайте свой пароль в файле api/config.php.'
      );
    }

    fillProfileForm();
    renderObjects();
    renderReviews();
  }

  function initEvents() {
    // Tabs
    const tabBtns = Array.from(document.querySelectorAll('#adminTabs .filter-tab'));
    const panels = Array.from(document.querySelectorAll('.admin-panel'));
    tabBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.tab;
        tabBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        panels.forEach((p) => p.classList.toggle('is-active', p.dataset.panel === target));
        addObjectBtn.classList.toggle('hidden', target !== 'objects');
      });
    });

    // Portrait upload
    const portraitUpload = document.getElementById('portraitUpload');
    portraitUpload.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      saveStatus.textContent = 'Загружаем портрет…';
      try {
        const uploadedPath = await uploadImageFile(file);
        document.getElementById('portraitPreview').src = uploadedPath;
        document.getElementById('profilePortraitPath').value = uploadedPath;
        saveStatus.textContent = 'Портрет загружен. Нажмите «Сохранить на сайт», чтобы применить.';
      } catch (err) {
        saveStatus.textContent = `Ошибка загрузки: ${err.message}`;
      }
      e.target.value = '';
    });

    // Add object
    addObjectBtn.addEventListener('click', () => {
      syncObjectsFromDom();
      siteData.objects.unshift({
        id: `obj-${Date.now()}`,
        price: '',
        ppm: '',
        specs: '2-комн. квартира · 55 м² · 5/12 эт.',
        address: 'Санкт-Петербург, ',
        region: 'spb',
        badge: 'Домклик',
        image: 'assets/obj-belgradskaya.jpg',
        isFloorplan: false,
        listingUrl: '',
        listingLabel: 'Смотреть на Домклик',
        inquiryText: '',
      });
      renderObjects();
      saveStatus.textContent = 'Добавлена карточка объекта — загрузите фото, заполните поля и сохраните.';
    });

    // Objects panel delegation (upload, move, delete, plan toggle)
    objectsPanel.addEventListener('change', async (e) => {
      const uploadInput = e.target.closest('input[data-upload-obj]');
      if (uploadInput) {
        const idx = Number(uploadInput.dataset.uploadObj);
        const file = uploadInput.files?.[0];
        if (!file) return;
        syncObjectsFromDom();
        saveStatus.textContent = 'Загружаем фотографию…';
        try {
          const uploadedPath = await uploadImageFile(file);
          siteData.objects[idx].image = uploadedPath;
          renderObjects();
          saveStatus.textContent = 'Фото загружено! Нажмите «Сохранить на сайт».';
        } catch (err) {
          saveStatus.textContent = `Ошибка загрузки: ${err.message}`;
        }
        return;
      }

      if (e.target.matches('input[data-field="isFloorplan"]')) {
        const card = e.target.closest('[data-obj-index]');
        const preview = card?.querySelector('.media-preview');
        if (preview) preview.classList.toggle('media-preview--plan', e.target.checked);
      }
    });

    objectsPanel.addEventListener('click', (e) => {
      const delBtn = e.target.closest('[data-delete-obj]');
      if (delBtn) {
        syncObjectsFromDom();
        siteData.objects.splice(Number(delBtn.dataset.deleteObj), 1);
        renderObjects();
        return;
      }
      const moveBtn = e.target.closest('[data-move]');
      if (moveBtn) {
        syncObjectsFromDom();
        const idx = Number(moveBtn.dataset.idx);
        const dir = moveBtn.dataset.move === 'up' ? -1 : 1;
        const target = idx + dir;
        if (target >= 0 && target < siteData.objects.length) {
          const [item] = siteData.objects.splice(idx, 1);
          siteData.objects.splice(target, 0, item);
          renderObjects();
        }
      }
    });

    // Reviews panel delegation
    reviewsPanel.addEventListener('click', (e) => {
      if (e.target.id === 'addReviewBtn') {
        syncReviewsFromDom();
        reviewsData.reviews.unshift({
          id: `rev-${Date.now()}`,
          source: 'domclick',
          sourceLabel: 'Домклик',
          author: '',
          rating: 5,
          date: '',
          dealInfo: 'Подтверждённая сделка',
          text: '',
          reply: null,
          sourceUrl: 'https://agencies.domclick.ru/agent/17272184/reviews',
        });
        renderReviews();
        return;
      }
      const delRev = e.target.closest('[data-delete-rev]');
      if (delRev) {
        syncReviewsFromDom();
        reviewsData.reviews.splice(Number(delRev.dataset.deleteRev), 1);
        renderReviews();
      }
    });

    // Save all
    saveAllBtn.addEventListener('click', async () => {
      collectProfileForm();
      syncObjectsFromDom();
      syncReviewsFromDom();

      saveAllBtn.disabled = true;
      saveStatus.textContent = 'Сохраняем изменения…';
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
        saveStatus.textContent = 'Сохранено! Откройте главную страницу и обновите её.';
      } catch (err) {
        saveStatus.textContent = `Ошибка сохранения: ${err.message}`;
      } finally {
        saveAllBtn.disabled = false;
      }
    });

    // Logout
    logoutBtn.addEventListener('click', async () => {
      await apiCall('logout', { method: 'POST' }).catch(() => {});
      window.location.reload();
    });
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', async () => {
    initEvents();

    const status = await detectApi();
    if (!status) {
      setNotice(
        loginNotice,
        'Сервер админки недоступен (на статическом GitHub Pages загрузка файлов не работает). Запустите локально через node scripts/serve.mjs или перенесите сайт на обычный PHP-хостинг.',
        'error'
      );
      document.getElementById('loginSubmit').disabled = true;
      return;
    }

    if (!status.configured) {
      setNotice(
        loginNotice,
        'Чтобы включить админку на хостинге, скопируйте api/config.example.php в api/config.php и укажите там пароль.',
        'error'
      );
    } else if (status.localMode) {
      setNotice(loginNotice, 'Локальный режим предпросмотра: пароль по умолчанию — neva2026');
    }

    if (status.authenticated) {
      await enterDashboard(status);
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const password = document.getElementById('adminPassword').value;
      setNotice(loginNotice, '');
      try {
        await apiCall('login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        });
        await enterDashboard(status);
      } catch (err) {
        setNotice(loginNotice, err.message, 'error');
      }
    });
  });
})();
