/* FoVE project page: comparison slider, result gallery, copy buttons, analytics hooks. */
(() => {
  'use strict';

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sentEvents = new Set();

  /** Count a GoatCounter event once per page view. No-op when GoatCounter is absent or blocked. */
  function track(name) {
    if (sentEvents.has(name)) return;
    sentEvents.add(name);
    const gc = window.goatcounter;
    if (gc && typeof gc.count === 'function') {
      try {
        gc.count({ path: name, title: name, event: true });
      } catch (err) {
        /* analytics must never break the page */
      }
    }
  }

  /** True for a deferred image that still shows its data: URI placeholder. */
  function isPlaceholder(img) {
    return img.hasAttribute('data-src') || (img.getAttribute('src') || '').startsWith('data:');
  }

  function markBroken(cmp, img) {
    if (isPlaceholder(img)) return;
    if (img.getAttribute('src') && img.complete && img.naturalWidth === 0) cmp.classList.add('c-error');
  }

  /** Resolves once `img` shows its real (non-placeholder) image. */
  function realImageLoaded(img) {
    return new Promise((resolve) => {
      const check = () => {
        if (isPlaceholder(img) || !img.complete || img.naturalWidth === 0) return;
        img.removeEventListener('load', check);
        resolve();
      };
      img.addEventListener('load', check);
      check();
    });
  }

  const TOUCH_SLOP_PX = 6;

  function initCompare(cmp, eventName) {
    const range = cmp.querySelector('.c-range');
    let dragging = false;
    let used = false;
    const set = (p) => {
      const v = Math.min(100, Math.max(0, p));
      cmp.style.setProperty('--pos', `${v}%`);
      range.value = String(v);
    };
    const fromPointer = (e) => {
      const r = cmp.getBoundingClientRect();
      set(((e.clientX - r.left) / r.width) * 100);
    };
    const markUsed = () => {
      used = true;
      track(eventName);
    };
    // Touch: wait until the gesture is clearly horizontal, so a vertical page scroll
    // (handed to the browser by touch-action: pan-y) never moves the divider.
    let touchStart = null;
    const startDrag = (e) => {
      dragging = true;
      cmp.setPointerCapture(e.pointerId);
      fromPointer(e);
      markUsed();
    };
    cmp.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.pointerType === 'touch') {
        touchStart = { x: e.clientX, y: e.clientY };
        return;
      }
      startDrag(e);
    });
    cmp.addEventListener('pointermove', (e) => {
      if (dragging) {
        fromPointer(e);
        return;
      }
      if (!touchStart) return;
      const dx = Math.abs(e.clientX - touchStart.x);
      const dy = Math.abs(e.clientY - touchStart.y);
      if (dx > TOUCH_SLOP_PX && dx > dy) {
        touchStart = null;
        startDrag(e);
      }
    });
    cmp.addEventListener('pointerup', (e) => {
      if (touchStart && !dragging) {
        fromPointer(e); // a tap jumps the divider to the finger
        markUsed();
      }
      touchStart = null;
      dragging = false;
    });
    cmp.addEventListener('pointercancel', () => {
      touchStart = null;
      dragging = false;
    });
    range.addEventListener('input', () => {
      set(parseFloat(range.value));
      markUsed();
    });
    for (const img of cmp.querySelectorAll('img')) {
      img.addEventListener('error', () => cmp.classList.add('c-error'));
      markBroken(cmp, img);
    }
    if (!reduceMotion) {
      // One-time hint: sweep the divider so readers notice it can be dragged.
      const sweep = () => {
        const t0 = performance.now();
        const step = (t) => {
          if (used) return;
          const k = Math.min(1, (t - t0) / 1400);
          set(50 + 18 * Math.sin(k * Math.PI * 2));
          if (k < 1) requestAnimationFrame(step);
          else set(50);
        };
        requestAnimationFrame(step);
      };
      const io = new IntersectionObserver((entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        // Sweep only over the real images, not over placeholders still loading.
        Promise.all([...cmp.querySelectorAll('img')].map(realImageLoaded)).then(() => {
          if (!used) sweep();
        });
      }, { threshold: 0.6 });
      io.observe(cmp);
    }
  }

  /** Result gallery: tabs -> scenes -> outputs. Scene data is inlined as JSON in the page. */
  function initGallery(root) {
    const dataEl = root.querySelector('#gallery-data');
    if (!dataEl) return;
    let data;
    try {
      data = JSON.parse(dataEl.textContent);
    } catch (err) {
      return;
    }
    const tabs = [...root.querySelectorAll('[data-tab]')];
    const panels = [...root.querySelectorAll('.g-panel')];
    const methods = root.querySelector('.g-methods');
    const img = root.querySelector('.g-img');
    const box = root.querySelector('.g-box');
    const label = root.querySelector('.g-label');
    const note = root.querySelector('.g-note');
    const source = root.querySelector('.g-source');
    const ref = root.querySelector('.g-ref');
    const trg = root.querySelector('.g-trg');
    const sceneOf = (tabId, sceneId) => {
      const tab = data.tabs.find((t) => t.id === tabId);
      return tab && tab.scenes.find((s) => s.id === sceneId);
    };
    let tabId = data.tabs[0].id;
    let scene = data.tabs[0].scenes[0];
    let itemKey = 'fove_pc';
    let started = false;
    let request = 0;

    const setImg = (el, spec) => {
      el.width = spec.w;
      el.height = spec.h;
      el.src = spec.src;
    };
    const showItem = () => {
      const item = scene.items.find((i) => i.key === itemKey) || scene.items[0];
      itemKey = item.key;
      for (const b of methods.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b.dataset.item === item.key));
      const mine = ++request;
      box.classList.add('g-loading');
      const pre = new Image();
      pre.src = item.src;
      pre.decode().catch(() => undefined).then(() => {
        if (mine !== request) return;
        setImg(img, item);
        img.alt = `${item.label}, ${scene.label}`;
        label.textContent = item.label;
        note.textContent = item.note;
        box.classList.remove('g-loading');
      });
    };
    const showScene = () => {
      // The frame takes the aspect ratio of the FoVE-Former output of this scene.
      const main = scene.items.find((i) => i.key === 'fove_pc') || scene.items[0];
      box.style.aspectRatio = `${main.w} / ${main.h}`;
      setImg(ref, scene.ref);
      setImg(trg, scene.trg);
      source.textContent = scene.source;
      methods.replaceChildren(...scene.items.map((item) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.dataset.item = item.key;
        b.textContent = item.label;
        b.addEventListener('click', () => {
          itemKey = item.key;
          showItem();
          track('viewer-output');
        });
        return b;
      }));
      for (const p of panels) {
        for (const b of p.querySelectorAll('[data-scene]')) {
          b.setAttribute('aria-pressed', String(p.id === `panel-${tabId}` && b.dataset.scene === scene.id));
        }
      }
      showItem();
    };
    for (const t of tabs) {
      t.addEventListener('click', () => {
        tabId = t.dataset.tab;
        for (const x of tabs) x.setAttribute('aria-selected', String(x === t));
        for (const p of panels) p.hidden = p.id !== `panel-${tabId}`;
        const tab = data.tabs.find((x) => x.id === tabId);
        scene = tab.scenes[0];
        itemKey = 'fove_pc';
        for (const im of root.querySelectorAll(`#panel-${tabId} img[data-src]`)) {
          im.src = im.dataset.src;
          im.removeAttribute('data-src');
        }
        showScene();
        track('viewer-tab');
      });
      t.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
        const i = tabs.indexOf(t);
        const next = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
        next.focus();
        next.click();
      });
    }
    for (const b of root.querySelectorAll('[data-scene]')) {
      b.addEventListener('click', () => {
        const s = sceneOf(tabId, b.dataset.scene);
        if (!s) return;
        scene = s;
        showScene();
        track('viewer-scene');
      });
    }
    img.addEventListener('error', () => box.classList.add('g-error'));
    img.addEventListener('load', () => box.classList.remove('g-error'));
    // Load the first scene only when the gallery comes near the viewport.
    const start = () => {
      if (started) return;
      started = true;
      showScene();
    };
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        if (!entries[0].isIntersecting) return;
        io.disconnect();
        start();
      }, { rootMargin: '400px 0px' });
      io.observe(root);
    } else {
      start();
    }
  }

  /** Load below-the-fold images shortly before they scroll into view.
   *  Native loading="lazy" prefetches them on mobile, which delays the first paint. */
  function initDeferredImages() {
    const load = (img) => {
      if (!img.hasAttribute('data-src')) return;
      if (img.dataset.srcset) {
        img.srcset = img.dataset.srcset;
        img.removeAttribute('data-srcset');
      }
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
    };
    // Above-the-fold images that are not the largest paint: fetch once the page has loaded.
    const afterLoad = [...document.querySelectorAll('img[data-src][data-defer="load"]')];
    const loadAll = () => afterLoad.forEach(load);
    if (document.readyState === 'complete') loadAll();
    else window.addEventListener('load', loadAll, { once: true });
    const imgs = [...document.querySelectorAll('img[data-src]:not([data-defer])')];
    if (!('IntersectionObserver' in window)) {
      imgs.forEach(load);
      return;
    }
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        load(entry.target);
        io.unobserve(entry.target);
      }
    }, { rootMargin: '300px 0px' });
    imgs.forEach((img) => io.observe(img));
  }

  function initCopy(btn) {
    const pre = document.getElementById(btn.dataset.target);
    if (!pre) return;
    const label = btn.textContent;
    let resetTimer = null;
    const flash = (text) => {
      btn.textContent = text;
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { btn.textContent = label; }, 2000);
    };
    const selectAll = () => {
      const range = document.createRange();
      range.selectNodeContents(pre);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    };
    btn.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
          throw new Error('Clipboard API unavailable');
        }
        await navigator.clipboard.writeText(pre.textContent.trim());
        flash('Copied');
        track(btn.dataset.event || 'copy-bibtex');
      } catch (err) {
        selectAll();
        flash('Press Ctrl+C');
      }
    });
    pre.addEventListener('copy', () => track(btn.dataset.event || 'copy-bibtex'));
  }

  document.addEventListener('click', (e) => {
    const link = e.target.closest('[data-track]');
    if (link) track(link.dataset.track);
  });

  const results = document.getElementById('results');
  if (results) {
    const io = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return;
      track('reach-results');
      io.disconnect();
    }, { threshold: 0.25 });
    io.observe(results);
  }

  initDeferredImages();
  document.querySelectorAll('[data-compare="teaser"]').forEach((el) => initCompare(el, 'teaser-slide'));
  document.querySelectorAll('[data-gallery]').forEach(initGallery);
  document.querySelectorAll('[data-copy]').forEach(initCopy);
})();
