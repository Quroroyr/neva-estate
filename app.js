(() => {
  'use strict';

  /**
   * Центральный конфиг контактов и источников отзывов.
   * Если понадобится поменять username Telegram или подключить серверный proxy-endpoint
   * для live-подгрузки отзывов с Домклик/Авито — достаточно обновить поля здесь.
   */
  const SITE_CONFIG = {
    phoneDisplay: '+7 992 124-90-22',
    phoneDigits: '79921249022',
    telegramBase: 'https://t.me/+79921249022',
    whatsappBase: 'https://wa.me/79921249022',
    siteDataUrl: 'data/site.json',
    reviewsFeedUrl: 'data/reviews.json',
    // Опционально: URL вашего serverless-прокси, возвращающего JSON в формате data/reviews.json
    liveReviewsApiUrl: '',
  };

  /**
   * Встроенный актуальный срез реальных отзывов с Домклик и Авито:
   * используется как мгновенный fallback, если страницу открыли напрямую через file://
   * (где браузеры блокируют fetch локального JSON).
   */
  const FALLBACK_REVIEWS_DATA = {
    updatedAt: '2026-12-01T13:12:00Z',
    platforms: {
      domclick: {
        name: 'Домклик',
        rating: 5.0,
        reviewCount: 2,
        dealsLast12Months: 15,
        badge: 'Отзывы клиентов СберБанка',
        url: 'https://agencies.domclick.ru/agent/17272184/reviews',
      },
      avito: {
        name: 'Авито',
        rating: 5.0,
        reviewCount: 12,
        badge: 'Данные подтверждены',
        url: 'https://www.avito.ru/brands/f4e15c75b1a8ec0bf5187af35655e05f',
      },
    },
    reviews: [
      {
        id: 'domclick-2026-06-02',
        source: 'domclick',
        sourceLabel: 'Домклик',
        author: 'Ирина В.',
        rating: 5,
        date: '2 июня 2026',
        dealInfo: 'Подтверждённая сделка от 27 мая 2026',
        text: 'Супер профессионал! Благодарю за помощь! Спасла сделку!',
        reply: {
          author: 'Евгения Васильева',
          date: '5 июня 2026',
          text: 'Спасибо за отзыв, Ирина!',
        },
        sourceUrl: 'https://agencies.domclick.ru/agent/17272184/reviews',
      },
      {
        id: 'domclick-2025-09-26',
        source: 'domclick',
        sourceLabel: 'Домклик',
        author: 'Викторя О.',
        rating: 5,
        date: '26 сентября 2025',
        dealInfo: 'Подтверждённая сделка от 23 сентября 2025',
        text: 'От всей души хочу поблагодарить риелтора Евгению Васильевну за профессионализм, качественную работу, за душевное отношение и отзывчивость, за выдержку, оперативность, полное сопровождение сделки. Большое спасибо Вам за душевность, искреннее участие и понимание.',
        reply: {
          author: 'Евгения Васильева',
          date: '19 октября 2025',
          text: 'Благодарю, Викторя, за такой тёплый отзыв! Рада быть причастной к такому радостному для вашей семьи событию. Обнимаю вас!',
        },
        sourceUrl: 'https://agencies.domclick.ru/agent/17272184/reviews',
      },
      {
        id: 'avito-realty-svetlana',
        source: 'avito',
        sourceLabel: 'Авито',
        author: 'Светлана',
        rating: 5,
        date: '27 января',
        dealInfo: 'Недвижимость приобретена · Сделка на вторичном рынке',
        text: 'Прекрасный риэлтор, высший профессионал. Рекомендую всем. Благодарю за прекрасную сделку.',
        reply: {
          author: 'Евгения Васильева',
          date: '27 января',
          text: 'Светлана, благодарю за отзыв! И мне очень приятно было сотрудничать с супер профессионалом.',
        },
        sourceUrl: 'https://www.avito.ru/brands/f4e15c75b1a8ec0bf5187af35655e05f',
      },
    ],
  };

  const GOAL_SCENARIOS = {
    newbuild: {
      title: 'Подбор квартиры в новостройках Санкт-Петербурга и Ленобласти',
      text: 'Сравним надёжные ЖК, планировки, сроки сдачи и действующие акции застройщиков. Расчёт ипотечных программ и бронирование под вашу задачу.',
      message: 'Здравствуйте, Евгения! Хочу подобрать квартиру в новостройке в Санкт-Петербурге / ЛО.',
    },
    sell: {
      title: 'Продажа вашей квартиры по рыночной цене и в понятные сроки',
      text: 'Точная оценка по реальным сделкам, профессиональная фотосъёмка, фильтрация звонков, переговоры с покупателями и безопасные расчёты.',
      message: 'Здравствуйте, Евгения! Планирую продать квартиру, нужна оценка и консультация.',
    },
    secondary: {
      title: 'Безопасная покупка на вторичном рынке под ключ',
      text: 'Подбор проверенных вариантов, юридическая экспертиза документов и собственников, аргументированный торг и сопровождение ДКП.',
      message: 'Здравствуйте, Евгения! Хочу купить квартиру на вторичном рынке в СПб / ЛО.',
    },
    mortgage: {
      title: 'Одобрение ипотеки и подбор выгодной программы',
      text: 'Как сертифицированный ипотечный брокер помогу выбрать банк, собрать пакет документов, использовать маткапитал или сертификаты и оформить страховку.',
      message: 'Здравствуйте, Евгения! Нужна консультация по одобрению ипотеки и страхованию.',
    },
  };

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function buildWhatsappLink(text) {
    return `${SITE_CONFIG.whatsappBase}?text=${encodeURIComponent(text)}`;
  }

  function buildTelegramLink(text) {
    return `${SITE_CONFIG.telegramBase}?text=${encodeURIComponent(text)}`;
  }

  /* --------------------------------------------------------------------------
     0. Theme Switch (Light / Dark with localStorage persistence)
     -------------------------------------------------------------------------- */
  function initThemeToggle() {
    const toggleBtn = document.getElementById('themeToggle');
    const themeColorMeta = document.getElementById('themeColorMeta');
    const root = document.documentElement;
    if (!toggleBtn) return;

    let transitionTimer = null;

    function applyTheme(isDark, animate) {
      if (animate && !prefersReducedMotion) {
        root.classList.add('theme-transition');
        clearTimeout(transitionTimer);
        transitionTimer = window.setTimeout(() => {
          root.classList.remove('theme-transition');
        }, 260);
      }

      if (isDark) {
        root.setAttribute('data-theme', 'dark');
      } else {
        root.removeAttribute('data-theme');
      }

      toggleBtn.setAttribute('aria-checked', String(isDark));
      toggleBtn.setAttribute('aria-label', isDark ? 'Включить светлую тему' : 'Включить тёмную тему');
      toggleBtn.setAttribute('title', isDark ? 'Светлая тема' : 'Тёмная тема');
      if (themeColorMeta) {
        themeColorMeta.setAttribute('content', isDark ? '#111214' : '#FFFFFF');
      }
    }

    const initialDark = root.getAttribute('data-theme') === 'dark';
    applyTheme(initialDark, false);

    toggleBtn.addEventListener('click', () => {
      const nextDark = root.getAttribute('data-theme') !== 'dark';
      applyTheme(nextDark, true);
      try {
        localStorage.setItem('neva-theme', nextDark ? 'dark' : 'light');
      } catch {
        // Ignore storage errors in private mode
      }
    });
  }

  /* --------------------------------------------------------------------------
     1. Progressive Reveal Animations & Number Counters
     -------------------------------------------------------------------------- */
  function initReveals() {
    if (prefersReducedMotion) return;

    document.documentElement.classList.add('js-ready');
    const nodes = Array.from(document.querySelectorAll('[data-reveal]'));

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -36px 0px' }
    );

    nodes.forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.94) {
        requestAnimationFrame(() => node.classList.add('is-revealed'));
      } else {
        observer.observe(node);
      }
    });

    // Metric counters
    const counters = Array.from(document.querySelectorAll('[data-count-to]'));
    const countObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          const target = parseFloat(el.dataset.countTo || '0');
          const decimals = parseInt(el.dataset.decimals || '0', 10);
          animateNumber(el, target, decimals);
          countObserver.unobserve(el);
        }
      },
      { threshold: 0.5 }
    );
    counters.forEach((el) => countObserver.observe(el));
  }

  function animateNumber(el, target, decimals) {
    const duration = 900;
    const start = performance.now();

    function frame(now) {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      const val = target * eased;
      el.textContent = decimals > 0 ? val.toFixed(decimals).replace('.', ',') : Math.round(val).toString();
      if (t < 1) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* --------------------------------------------------------------------------
     2. Scroll-Driven Progress Bar, Portrait Parallax, Deal Timeline & Quick Dock
     -------------------------------------------------------------------------- */
  function initScrollChoreography() {
    const progressBar = document.getElementById('scrollProgress');
    const header = document.getElementById('siteHeader');
    const portrait = document.getElementById('portraitFrame');
    const quickDock = document.getElementById('quickDock');
    const contactsSec = document.getElementById('contacts');
    const footerEl = document.querySelector('.site-footer');
    const navLinks = Array.from(document.querySelectorAll('.header-nav a'));
    const sections = navLinks
      .map((a) => document.querySelector(a.getAttribute('href')))
      .filter(Boolean);

    let ticking = false;

    function update() {
      ticking = false;
      const scrollY = window.scrollY;
      const vh = window.innerHeight;
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - vh);

      if (progressBar) {
        progressBar.style.transform = `scaleX(${Math.min(1, scrollY / maxScroll)})`;
      }

      if (header) {
        header.classList.toggle('is-scrolled', scrollY > 12);
      }

      if (quickDock) {
        const contactsVisible =
          contactsSec &&
          contactsSec.getBoundingClientRect().top < vh - 80 &&
          contactsSec.getBoundingClientRect().bottom > 80;
        const footerVisible = footerEl && footerEl.getBoundingClientRect().top < vh - 40;
        quickDock.classList.toggle('is-visible', scrollY > 520 && !contactsVisible && !footerVisible);
      }

      if (portrait && !prefersReducedMotion && window.innerWidth > 1080) {
        const offset = Math.min(24, scrollY * 0.045);
        portrait.style.setProperty('--parallax-y', `${offset}px`);
      }

      const processTracks = document.querySelectorAll('.process-track-wrap');
      processTracks.forEach((track) => {
        const fill = track.querySelector('.process-rail__fill');
        const steps = Array.from(track.querySelectorAll('.process-step'));
        if (!fill || steps.length === 0) return;

        const rect = track.getBoundingClientRect();
        const raw = (vh * 0.72 - rect.top) / Math.max(1, rect.height + vh * 0.2);
        const clamped = Math.max(0.08, Math.min(1, raw));
        fill.style.setProperty('--timeline-progress', clamped.toFixed(3));

        const activeCount = Math.max(1, Math.min(steps.length, Math.ceil(clamped * steps.length)));
        steps.forEach((step, index) => {
          step.classList.toggle('is-reached', index < activeCount);
        });
      });

      // Active header nav item
      let currentId = '';
      for (const sec of sections) {
        const top = sec.getBoundingClientRect().top;
        if (top <= 140) currentId = sec.id;
      }
      navLinks.forEach((link) => {
        const isMatch = link.getAttribute('href') === `#${currentId}`;
        link.classList.toggle('is-active', isMatch);
      });
    }

    window.addEventListener(
      'scroll',
      () => {
        if (!ticking) {
          ticking = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );

    update();
  }

  /* --------------------------------------------------------------------------
     3. Hero Interactive Goal Switcher with Sliding Underline Indicator
     -------------------------------------------------------------------------- */
  function initGoalSwitcher() {
    const tabsWrap = document.getElementById('goalTabs');
    const indicator = document.getElementById('goalIndicator');
    const summary = document.getElementById('goalSummary');
    const titleEl = document.getElementById('goalTitle');
    const textEl = document.getElementById('goalText');
    const tgBtn = document.getElementById('goalTelegramBtn');
    const waBtn = document.getElementById('goalWhatsappBtn');

    if (!tabsWrap || !indicator) return;
    const tabs = Array.from(tabsWrap.querySelectorAll('.goal-tab'));

    function moveIndicator(tab) {
      const wrapRect = tabsWrap.getBoundingClientRect();
      const tabRect = tab.getBoundingClientRect();
      indicator.style.width = `${tabRect.width}px`;
      indicator.style.transform = `translateX(${tabRect.left - wrapRect.left}px)`;
    }

    function selectGoal(tab, animate = true) {
      const key = tab.dataset.goal;
      const data = GOAL_SCENARIOS[key];
      if (!data) return;

      tabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle('is-active', active);
        t.setAttribute('aria-selected', String(active));
      });

      moveIndicator(tab);

      const applyCopy = () => {
        if (titleEl) titleEl.textContent = data.title;
        if (textEl) textEl.textContent = data.text;
        if (tgBtn) tgBtn.href = buildTelegramLink(data.message);
        if (waBtn) waBtn.href = buildWhatsappLink(data.message);
      };

      if (animate && summary && !prefersReducedMotion) {
        summary.classList.add('is-switching');
        window.setTimeout(() => {
          applyCopy();
          summary.classList.remove('is-switching');
        }, 140);
      } else {
        applyCopy();
      }
    }

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => selectGoal(tab, true));
    });

    const initial = tabs.find((t) => t.classList.contains('is-active')) || tabs[0];
    if (initial) {
      selectGoal(initial, false);
      window.addEventListener('resize', () => {
        const active = tabs.find((t) => t.classList.contains('is-active')) || tabs[0];
        if (active) moveIndicator(active);
      });
    }
  }

  /* --------------------------------------------------------------------------
     4. Expandable Included Services & Object Region Filter & Mobile Menu
     -------------------------------------------------------------------------- */
  function initInteractiveControls() {
    // Included services accordion
    const trigger = document.getElementById('includedTrigger');
    const content = document.getElementById('includedContent');
    if (trigger && content) {
      trigger.addEventListener('click', () => {
        const next = trigger.getAttribute('aria-expanded') !== 'true';
        trigger.setAttribute('aria-expanded', String(next));
        content.classList.toggle('is-open', next);
      });
    }

    // Offers region filter (delegated so dynamically added cities/categories work immediately)
    const filterWrap = document.getElementById('offerFilters');
    if (filterWrap) {
      filterWrap.addEventListener('click', (e) => {
        const btn = e.target.closest('.filter-tab');
        if (!btn) return;
        const region = btn.dataset.filter || 'all';
        filterWrap.querySelectorAll('.filter-tab').forEach((b) => {
          const active = b === btn;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', String(active));
        });

        const cards = Array.from(document.querySelectorAll('#offersGrid .offer-card'));
        cards.forEach((card) => {
          const cardReg = card.dataset.region || 'all';
          const match = region === 'all' || cardReg === region;
          card.classList.toggle('is-hidden', !match);
        });
      });
    }

    // Fullscreen Lightbox for «Актуальные предложения»
    const lightbox = document.getElementById('offerLightbox');
    const lbImg = document.getElementById('lightboxImg');
    const lbCounter = document.getElementById('lightboxCounter');
    const lbTitle = document.getElementById('lightboxTitle');
    const lbSub = document.getElementById('lightboxSub');
    const lbTg = document.getElementById('lightboxTgBtn');
    const lbWa = document.getElementById('lightboxWaBtn');
    const lbClose = document.getElementById('lightboxClose');
    const lbPrev = document.getElementById('lightboxPrev');
    const lbNext = document.getElementById('lightboxNext');
    const offersGridEl = document.getElementById('offersGrid');

    let lbCards = [];
    let lbIndex = 0;

    function renderLightboxSlide(index) {
      if (!lbCards.length) return;
      lbIndex = (index + lbCards.length) % lbCards.length;
      const card = lbCards[lbIndex];
      const img = card.querySelector('img');
      const title = card.querySelector('.offer-card__title')?.textContent?.trim() || 'Актуальное предложение';
      const sub = card.querySelector('.offer-card__sub')?.textContent?.trim() || '';

      if (lbImg && img) {
        lbImg.src = img.getAttribute('src') || '';
        lbImg.alt = title;
      }
      if (lbCounter) lbCounter.textContent = `${lbIndex + 1} / ${lbCards.length}`;
      if (lbTitle) lbTitle.textContent = title;
      if (lbSub) lbSub.textContent = sub;

      const msg = `Здравствуйте, Евгения! Интересует предложение: «${title}». Расскажите, пожалуйста, подробнее.`;
      if (lbTg) lbTg.href = buildTelegramLink(msg);
      if (lbWa) lbWa.href = buildWhatsappLink(msg);
    }

    function openLightbox(clickedCard) {
      if (!lightbox || !offersGridEl) return;
      lbCards = Array.from(offersGridEl.querySelectorAll('.offer-card:not(.is-hidden)'));
      const idx = lbCards.indexOf(clickedCard);
      if (idx === -1) return;
      renderLightboxSlide(idx);
      lightbox.classList.add('is-open');
      lightbox.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      lbClose?.focus();
    }

    function closeLightbox() {
      if (!lightbox) return;
      lightbox.classList.remove('is-open');
      lightbox.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }

    if (offersGridEl && lightbox) {
      offersGridEl.addEventListener('click', (e) => {
        const card = e.target.closest('.offer-card');
        if (card) openLightbox(card);
      });

      lbClose?.addEventListener('click', closeLightbox);
      lbPrev?.addEventListener('click', () => renderLightboxSlide(lbIndex - 1));
      lbNext?.addEventListener('click', () => renderLightboxSlide(lbIndex + 1));

      lightbox.addEventListener('click', (e) => {
        if (e.target === lightbox || e.target.id === 'lightboxStage') closeLightbox();
      });

      document.addEventListener('keydown', (e) => {
        if (!lightbox.classList.contains('is-open')) return;
        if (e.key === 'Escape') closeLightbox();
        if (e.key === 'ArrowLeft') renderLightboxSlide(lbIndex - 1);
        if (e.key === 'ArrowRight') renderLightboxSlide(lbIndex + 1);
      });

      let touchStartX = 0;
      lightbox.addEventListener(
        'touchstart',
        (e) => {
          touchStartX = e.changedTouches[0]?.clientX || 0;
        },
        { passive: true }
      );
      lightbox.addEventListener(
        'touchend',
        (e) => {
          const dx = (e.changedTouches[0]?.clientX || 0) - touchStartX;
          if (Math.abs(dx) > 45) {
            renderLightboxSlide(dx > 0 ? lbIndex - 1 : lbIndex + 1);
          }
        },
        { passive: true }
      );
    }

    // Mobile drawer
    const menuBtn = document.getElementById('mobileMenuBtn');
    const drawer = document.getElementById('mobileDrawer');
    if (menuBtn && drawer) {
      const closeDrawer = () => {
        drawer.classList.remove('is-open');
        menuBtn.setAttribute('aria-expanded', 'false');
      };
      menuBtn.addEventListener('click', () => {
        const open = !drawer.classList.contains('is-open');
        drawer.classList.toggle('is-open', open);
        menuBtn.setAttribute('aria-expanded', String(open));
      });
      drawer.querySelectorAll('a').forEach((link) => {
        link.addEventListener('click', closeDrawer);
      });
    }

    // Copy phone button
    const copyBtn = document.getElementById('copyPhoneBtn');
    const toast = document.getElementById('copyToast');
    let toastTimer = null;
    if (copyBtn && toast) {
      copyBtn.addEventListener('click', async () => {
        const phone = copyBtn.dataset.phone || SITE_CONFIG.phoneDisplay;
        try {
          await navigator.clipboard.writeText(phone);
          toast.textContent = `Номер ${phone} скопирован`;
        } catch {
          toast.textContent = `Телефон: ${phone}`;
        }
        toast.classList.add('is-shown');
        clearTimeout(toastTimer);
        toastTimer = window.setTimeout(() => toast.classList.remove('is-shown'), 2600);
      });
    }

    // Message composer -> Telegram / WhatsApp
    const tgSend = document.getElementById('sendToTelegram');
    const waSend = document.getElementById('sendToWhatsapp');

    function composeClientMessage() {
      const name = (document.getElementById('clientName')?.value || '').trim();
      const task = (document.getElementById('clientTask')?.value || '').trim();
      const note = (document.getElementById('clientNote')?.value || '').trim();

      const parts = ['Здравствуйте, Евгения!'];
      if (name) parts.push(`Меня зовут ${name}.`);
      if (task) parts.push(`Задача: ${task}.`);
      if (note) parts.push(`Детали: ${note}`);
      return parts.join(' ');
    }

    if (tgSend) {
      tgSend.addEventListener('click', () => {
        window.open(buildTelegramLink(composeClientMessage()), '_blank', 'noopener,noreferrer');
      });
    }

    if (waSend) {
      waSend.addEventListener('click', () => {
        window.open(buildWhatsappLink(composeClientMessage()), '_blank', 'noopener,noreferrer');
      });
    }
  }

  /* --------------------------------------------------------------------------
     5. Dynamic Reviews Loader (Domclick + Avito JSON / Live Endpoint)
     -------------------------------------------------------------------------- */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderStars(count) {
    const n = Math.max(1, Math.min(5, Math.round(Number(count) || 5)));
    const starSvg =
      '<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="m8 1.3 2 4.1 4.5.7-3.3 3.2.8 4.5L8 11.7l-4 2.1.8-4.5L1.5 6.1 6 5.4l2-4.1Z" /></svg>';
    return starSvg.repeat(n);
  }

  function formatSyncDate(iso) {
    try {
      const d = new Date(iso);
      return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch {
      return '';
    }
  }

  async function initReviewsLoader() {
    const grid = document.getElementById('reviewsGrid');
    const statusEl = document.getElementById('reviewsSyncStatus');
    const filterWrap = document.getElementById('reviewFilters');
    const dcScore = document.getElementById('dcScore');
    const avitoScore = document.getElementById('avitoScore');

    if (!grid) return;

    let payload = null;
    let loadedMode = 'feed';

    const sourcesToTry = [SITE_CONFIG.liveReviewsApiUrl, 'api/reviews.php', SITE_CONFIG.reviewsFeedUrl].filter(Boolean);

    for (const url of sourcesToTry) {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) continue;
        const data = await res.json();
        if (data && Array.isArray(data.reviews) && data.reviews.length > 0) {
          payload = data;
          loadedMode = url === SITE_CONFIG.liveReviewsApiUrl || url === 'api/reviews.php' ? 'live' : 'feed';
          break;
        }
      } catch {
        // Fallback below
      }
    }

    if (!payload) {
      payload = FALLBACK_REVIEWS_DATA;
      loadedMode = 'embedded';
    }

    if (dcScore && payload.platforms?.domclick?.rating) {
      dcScore.textContent = Number(payload.platforms.domclick.rating).toFixed(1).replace('.', ',');
    }
    if (avitoScore && payload.platforms?.avito?.rating) {
      avitoScore.textContent = Number(payload.platforms.avito.rating).toFixed(1).replace('.', ',');
    }

    if (statusEl) {
      const dateStr = formatSyncDate(payload.updatedAt);
      const label =
        loadedMode === 'live'
          ? 'Синхронизировано в реальном времени с Домклик и Авито'
          : `Подгружено из ленты Домклик и Авито${dateStr ? ` · обновлено ${dateStr}` : ''}`;
      statusEl.innerHTML = `<span class="sync-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span>`;
    }

    let currentSource = 'all';

    function renderReviews(source) {
      currentSource = source;
      const list = payload.reviews.filter((item) => source === 'all' || item.source === source);

      if (list.length === 0) {
        grid.innerHTML =
          '<p style="color: var(--pn-ink-secondary);">По выбранной площадке пока нет опубликованных отзывов.</p>';
        return;
      }

      grid.innerHTML = list
        .map((review) => {
          const badgeClass = review.source === 'domclick' ? 'source-badge--domclick' : 'source-badge--avito';
          const replyHtml = review.reply
            ? `
              <div class="review-reply">
                <div class="review-reply__head">
                  <span>Ответ · ${escapeHtml(review.reply.author)}</span>
                  <span style="font-weight:400; color: var(--pn-ink-muted);">${escapeHtml(review.reply.date || '')}</span>
                </div>
                <p>${escapeHtml(review.reply.text)}</p>
              </div>
            `
            : '';

          return `
            <article class="review-card">
              <div class="review-card__top">
                <div>
                  <div class="review-card__author">${escapeHtml(review.author)}</div>
                  <div class="review-card__date">${escapeHtml(review.date)}</div>
                </div>
                <span class="source-badge ${badgeClass}">${escapeHtml(review.sourceLabel)}</span>
              </div>

              <div class="review-card__stars" aria-label="Оценка ${review.rating} из 5">
                ${renderStars(review.rating)}
              </div>

              ${review.dealInfo ? `<div class="review-card__deal">${escapeHtml(review.dealInfo)}</div>` : ''}

              <blockquote class="review-card__text">«${escapeHtml(review.text)}»</blockquote>

              ${replyHtml}

              <a
                href="${escapeHtml(review.sourceUrl)}"
                target="_blank"
                rel="noopener noreferrer"
                class="review-card__link"
              >
                Оригинал на ${escapeHtml(review.sourceLabel)}
                <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                  <path d="M5 11 11 5M6 5h5v5" />
                </svg>
              </a>
            </article>
          `;
        })
        .join('');
    }

    renderReviews('all');

    if (filterWrap) {
      const buttons = Array.from(filterWrap.querySelectorAll('.filter-tab'));
      buttons.forEach((btn) => {
        btn.addEventListener('click', () => {
          const src = btn.dataset.source || 'all';
          if (src === currentSource) return;
          buttons.forEach((b) => {
            const active = b === btn;
            b.classList.toggle('is-active', active);
            b.setAttribute('aria-selected', String(active));
          });
          renderReviews(src);
        });
      });
    }
  }

  /* --------------------------------------------------------------------------
     6. Dynamic Site Content Hydration (data/site.json — editable via /admin.html)
     -------------------------------------------------------------------------- */
  async function initSiteDataHydration() {
    try {
      const res = await fetch(SITE_CONFIG.siteDataUrl, { cache: 'no-cache' });
      if (!res.ok) return;
      const data = await res.json();
      if (!data) return;

      const p = data.profile;
      if (p) {
        if (p.phoneDisplay) SITE_CONFIG.phoneDisplay = p.phoneDisplay;
        if (p.phoneDigits) SITE_CONFIG.phoneDigits = p.phoneDigits;
        if (p.telegramUrl) SITE_CONFIG.telegramBase = p.telegramUrl.split('?')[0];
        if (p.whatsappUrl) SITE_CONFIG.whatsappBase = p.whatsappUrl.split('?')[0];

        const portraitImg = document.querySelector('#portraitFrame img');
        if (portraitImg && p.portrait) {
          portraitImg.src = p.portrait;
        }

        const heroTitle = document.querySelector('.hero-title');
        if (heroTitle && p.heroTitlePrefix && p.heroTitleMain && p.heroTitleAccent) {
          heroTitle.innerHTML = `${escapeHtml(p.heroTitlePrefix)}<br />${escapeHtml(p.heroTitleMain)} <span class="hero-title__accent">${escapeHtml(p.heroTitleAccent)}</span>`;
        }

        const heroLead = document.querySelector('.hero-lead');
        if (heroLead && p.heroLead) {
          heroLead.textContent = p.heroLead;
        }

        const capName = document.querySelector('.portrait-caption__name');
        if (capName && p.name) capName.textContent = p.name;
        const capRole = document.querySelector('.portrait-caption__role');
        if (capRole && p.portraitRole) capRole.textContent = p.portraitRole;

        const baseTariffEl = document.querySelector('.included-trigger__meta strong');
        if (baseTariffEl && p.baseTariff) baseTariffEl.textContent = p.baseTariff;

        const contactHeading = document.querySelector('#contacts .section-title');
        if (contactHeading && p.contactHeading) contactHeading.textContent = p.contactHeading;
        const contactLead = document.querySelector('.contact-lead');
        if (contactLead && p.contactLead) contactLead.textContent = p.contactLead;

        if (p.metrics) {
          const metricEls = document.querySelectorAll('.hero-metric');
          if (metricEls[0]) {
            const v = metricEls[0].querySelector('.hero-metric__val');
            const l = metricEls[0].querySelector('.hero-metric__label');
            if (v && p.metrics.deals) v.textContent = p.metrics.deals;
            if (l && p.metrics.dealsLabel) l.textContent = p.metrics.dealsLabel;
          }
          if (metricEls[1]) {
            const v = metricEls[1].querySelector('[data-count-to]');
            const l = metricEls[1].querySelector('.hero-metric__label');
            if (v && p.metrics.rating) v.textContent = p.metrics.rating;
            if (l && p.metrics.ratingLabel) l.textContent = p.metrics.ratingLabel;
          }
          if (metricEls[2]) {
            const v = metricEls[2].querySelector('.hero-metric__val');
            const l = metricEls[2].querySelector('.hero-metric__label');
            if (v && p.metrics.experience) v.textContent = p.metrics.experience;
            if (l && p.metrics.experienceLabel) l.textContent = p.metrics.experienceLabel;
          }
        }

        const copyBtn = document.getElementById('copyPhoneBtn');
        if (copyBtn && p.phoneDisplay) {
          copyBtn.dataset.phone = p.phoneDisplay;
        }

        if (p.phoneDigits && p.phoneDisplay) {
          const telHref = `tel:+${p.phoneDigits}`;
          document.querySelectorAll('a[href^="tel:"]').forEach((a) => {
            a.href = telHref;
            const numSpan = a.querySelector('.header-phone__num');
            if (numSpan) {
              numSpan.textContent = p.phoneDisplay;
            } else if (/^\+?\d/.test(a.textContent.trim())) {
              a.textContent = p.phoneDisplay;
            }
          });
        }

        if (p.telegramUrl) {
          document.querySelectorAll('a[href^="https://t.me/"]').forEach((a) => {
            if (a.id !== 'goalTelegramBtn') a.href = p.telegramUrl;
          });
        }

        if (p.whatsappUrl) {
          document.querySelectorAll('a[href^="https://wa.me/"]').forEach((a) => {
            if (a.id !== 'goalWhatsappBtn' && !a.closest('#objectsGrid')) {
              const qIdx = a.href.indexOf('?');
              const qs = qIdx !== -1 ? a.href.slice(qIdx) : '';
              a.href = `${SITE_CONFIG.whatsappBase}${qs}`;
            }
          });
        }

        if (p.domclickUrl) {
          document.querySelectorAll('a[href^="https://agencies.domclick.ru/"]').forEach((a) => {
            a.href = a.href.endsWith('/reviews') ? `${p.domclickUrl.replace(/\/$/, '')}/reviews` : p.domclickUrl;
          });
        }

        if (p.avitoUrl) {
          document.querySelectorAll('a[href^="https://www.avito.ru/brands/"]').forEach((a) => {
            a.href = p.avitoUrl;
          });
        }

        const activeGoalTab = document.querySelector('#goalTabs .goal-tab.is-active');
        if (activeGoalTab) activeGoalTab.click();
      }

      if (Array.isArray(data.services)) {
        const cells = document.querySelectorAll('#services .service-cell');
        data.services.forEach((srv, idx) => {
          const cell = cells[idx];
          if (!cell) return;
          const t = cell.querySelector('.service-cell__title');
          const d = cell.querySelector('.service-cell__text');
          if (t && srv.title) t.textContent = srv.title;
          if (d && srv.text) d.textContent = srv.text;
        });
      }

      const processGroupsEl = document.getElementById('processGroups');
      if (processGroupsEl && Array.isArray(data.processBlocks) && data.processBlocks.length > 0) {
        processGroupsEl.innerHTML = data.processBlocks
          .map((block) => {
            const badgeHtml = block.badge
              ? `<span class="process-group__badge">${escapeHtml(block.badge)}</span>`
              : '';
            const descHtml = block.desc
              ? `<p class="process-group__desc">${escapeHtml(block.desc)}</p>`
              : '';
            const isLedger = block.layout === 'ledger' || block.id === 'buy';

            if (isLedger) {
              const noteHtml =
                block.noteTitle || block.noteText
                  ? `<div class="process-ledger-note">${block.noteTitle ? `<strong>${escapeHtml(block.noteTitle)}</strong>` : ''}${escapeHtml(block.noteText || '')}</div>`
                  : '';
              const rowsHtml = (Array.isArray(block.steps) ? block.steps : [])
                .map(
                  (st, idx) => `
                  <li class="process-ledger-row" data-step="${idx + 1}">
                    <span class="process-ledger-row__num tabular">${String(idx + 1).padStart(2, '0')}</span>
                    <div>
                      <h4 class="process-ledger-row__title">${escapeHtml(st.title || '')}</h4>
                      <p class="process-ledger-row__text">${escapeHtml(st.text || '')}</p>
                    </div>
                  </li>
                `
                )
                .join('');

              return `
                <article class="process-group process-group--ledger" data-process-group="${escapeHtml(block.id || '')}">
                  <div class="process-ledger-aside">
                    ${badgeHtml}
                    <h3 class="process-group__title">${escapeHtml(block.title || '')}</h3>
                    ${descHtml}
                    ${noteHtml}
                  </div>
                  <ol class="process-ledger-list">${rowsHtml}</ol>
                </article>
              `;
            }

            const stepsHtml = (Array.isArray(block.steps) ? block.steps : [])
              .map(
                (st, idx) => `
                  <li class="process-step${idx === 0 ? ' is-reached' : ''}" data-step="${idx + 1}">
                    <span class="process-step__num tabular">${idx + 1}</span>
                    <h4 class="process-step__title">${escapeHtml(st.title || '')}</h4>
                    <p class="process-step__text">${escapeHtml(st.text || '')}</p>
                  </li>
                `
              )
              .join('');

            return `
              <article class="process-group" data-process-group="${escapeHtml(block.id || '')}">
                <div class="process-group__head">
                  ${badgeHtml}
                  <h3 class="process-group__title">${escapeHtml(block.title || '')}</h3>
                  ${descHtml}
                </div>
                <div class="process-track-wrap">
                  <div class="process-rail" aria-hidden="true">
                    <div class="process-rail__fill"></div>
                  </div>
                  <ol class="process-steps">${stepsHtml}</ol>
                </div>
              </article>
            `;
          })
          .join('');
        window.dispatchEvent(new Event('scroll'));
      } else if (Array.isArray(data.processSteps)) {
        const steps = document.querySelectorAll('#process .process-step');
        data.processSteps.forEach((st, idx) => {
          const el = steps[idx];
          if (!el) return;
          const t = el.querySelector('.process-step__title');
          const d = el.querySelector('.process-step__text');
          if (t && st.title) t.textContent = st.title;
          if (d && st.text) d.textContent = st.text;
        });
      }

      const offersTitleEl = document.getElementById('offersTitle');
      if (offersTitleEl && p?.offersTitle) offersTitleEl.textContent = p.offersTitle;
      const offersDescEl = document.getElementById('offersDesc');
      if (offersDescEl && p?.offersDesc) offersDescEl.textContent = p.offersDesc;

      if (Array.isArray(data.offerCategories)) {
        const filterWrap = document.getElementById('offerFilters');
        if (filterWrap) {
          const prevActive = filterWrap.querySelector('.filter-tab.is-active')?.dataset.filter || 'all';
          const tabsData = [{ id: 'all', label: 'Все предложения' }, ...data.offerCategories];
          const validActive = tabsData.some((c) => c.id === prevActive) ? prevActive : 'all';

          filterWrap.innerHTML = tabsData
            .map((cat) => {
              const isAct = cat.id === validActive;
              return `<button type="button" class="filter-tab${isAct ? ' is-active' : ''}" role="tab" aria-selected="${isAct}" data-filter="${escapeHtml(cat.id)}">${escapeHtml(cat.label)}</button>`;
            })
            .join('');
        }
      }

      if (Array.isArray(data.offers) && data.offers.length > 0) {
        const grid = document.getElementById('offersGrid');
        if (grid) {
          const activeFilterBtn = document.querySelector('#offerFilters .filter-tab.is-active');
          const activeRegion = activeFilterBtn?.dataset.filter || 'all';

          grid.innerHTML = data.offers
            .map((offer, idx) => {
              const region = offer.region || 'all';
              const hiddenClass = activeRegion !== 'all' && region !== activeRegion ? ' is-hidden' : '';
              const titleHtml = offer.title
                ? `<span class="offer-card__title">${escapeHtml(offer.title)}</span>`
                : '';
              const subHtml = offer.subtitle
                ? `<span class="offer-card__sub">${escapeHtml(offer.subtitle)}</span>`
                : '';
              const captionHtml =
                titleHtml || subHtml
                  ? `<span class="offer-card__caption">${titleHtml}${subHtml}</span>`
                  : '';

              return `
                <button type="button" class="offer-card${hiddenClass}" data-region="${escapeHtml(region)}" data-offer-index="${idx}">
                  <span class="offer-card__poster">
                    <img
                      src="${escapeHtml(offer.image)}"
                      alt="${escapeHtml(offer.title || 'Актуальное предложение')}"
                      loading="lazy"
                      width="480"
                      height="720"
                    />
                    <span class="offer-card__zoom" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="7" />
                        <path d="m21 21-4.3-4.3M11 8v6M8 11h6" />
                      </svg>
                    </span>
                  </span>
                  ${captionHtml}
                </button>
              `;
            })
            .join('');
        }
      }
    } catch {
      // При открытии напрямую через file:// остаётся статическая HTML-разметка
    }
  }

  /* --------------------------------------------------------------------------
     Bootstrap
     -------------------------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', () => {
    initThemeToggle();
    initReveals();
    initScrollChoreography();
    initGoalSwitcher();
    initInteractiveControls();
    initSiteDataHydration();
    initReviewsLoader();
  });
})();
