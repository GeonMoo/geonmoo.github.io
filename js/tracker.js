(() => {
  'use strict';

  const local = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '4400';
  const pages = location.hostname === 'geonmoo.github.io';
  const sites = ['mozheyang.top', 'www.mozheyang.top', 'geonmoo.github.io'];
  if ((!local && !sites.includes(location.hostname)) ||
      navigator.doNotTrack === '1' || navigator.globalPrivacyControl ||
      !window._analytics || !window.crypto?.randomUUID || window.top !== window) return;

  const uuid = () => crypto.randomUUID();
  const key = 'blog-analytics-v1';
  const now = Date.now();
  function readSession() {
    try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
  }
  const previous = readSession();
  const visitor = previous?.visitor || uuid();
  const session = now - previous?.last < 1800000 ? previous.session : uuid();
  const view = uuid();

  function touch() {
    try {
      const current = readSession();
      if (current?.session !== session && current?.last > now) return;
      localStorage.setItem(key, JSON.stringify({ visitor, session, last: Date.now() }));
    } catch {}
  }

  const article = document.querySelector('h1.post-title') && document.querySelector('.post-body');
  const ref = /^https?:\/\//.test(document.referrer) ? new URL(document.referrer) : null;
  const params = new URLSearchParams(location.search);
  const text = (value, limit) => Array.from((value || '').replace(/[\x00-\x1f\x7f]/g, ' ')).slice(0, limit).join('');
  const campaign = name => text(params.get('utm_' + name), 32);
  const path = location.pathname.slice(0, 1024);
  const page = {
    visitor, session, view, path,
    type: path === '/' ? 'home' : /^\/\d{4}\/\d\d\/\d\d\//.test(path) && article ? 'article' :
      (path.match(/^\/(tags|categories|archives|page)\//)?.[1] || 'other'),
    title: text(document.title, 128),
    category: text(document.querySelector('.post-meta [itemprop="about"] [itemprop="name"]')?.textContent, 64),
    ref_host: ref?.hostname || '',
    ref_path: ref && (ref.hostname === location.hostname || sites.includes(ref.hostname))
      ? ref.pathname.slice(0, 1024) : '',
    source: campaign('source'), medium: campaign('medium'), campaign: campaign('campaign'),
    language: navigator.language || '', width: innerWidth, height: innerHeight
  };
  if (page.type !== 'article') page.category = '';

  function deliver(name, data) {
    // Never forward the SDK's URL, query string, user traits or referrer.
    fetch(pages ? 'https://mozheyang.top/analytics/collect.php' : '/analytics/collect.php', {
      method: 'POST', keepalive: true, credentials: 'omit', referrerPolicy: 'no-referrer',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...page, ...data, name, id: uuid() })
    }).catch(() => {});
  }

  const config = document.currentScript?.dataset;
  const titleSource = 'blog-title-source';
  let sourceView;
  const analytics = window._analytics.Analytics({
    app: 'blog', storage: false,
    plugins: [{
      name: 'first-party',
      page: () => deliver('page_view', sourceView ? { target: sourceView } : {}),
      track: ({ payload }) => {
        // The SDK can also emit events from an_event / an_prop_* URL parameters.
        if (payload.properties?.view === view) deliver(payload.event, payload.properties.fields);
      }
    }]
  });
  const track = (name, fields = {}) => analytics.track(name, { view, fields });
  touch();
  if (config?.titleKey && page.type === 'article' && path === config.titlePath) {
    try {
      const source = JSON.parse(localStorage.getItem(titleSource));
      if (source) localStorage.removeItem(titleSource);
      if (source?.key === config.titleKey && source.session === session && source.path === page.ref_path &&
          ref?.origin === location.origin && now >= source.time && now - source.time < 60000 &&
          /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(source.view)) sourceView = source.view;
    } catch {}
  }
  analytics.page();

  let titleExposed = false;
  function experiments() {
    if (!config || !window.growthbook || readSession()?.visitor !== visitor) return;
    // Ignore query-string overrides and keep the existing anonymous visitor as the randomization unit.
    const gb = new window.growthbook.GrowthBook({ attributes: { id: visitor }, url: location.origin + path });
    function assign(key, variations) {
      if (!/^[a-z][a-z0-9-]{0,62}$/.test(key || '')) return;
      const result = gb.run({ key, variations, hashVersion: 2 });
      if (result.inExperiment && result.hashUsed) return result.variationId;
    }
    const expose = (key, variant) => track('experiment_view', { target: key + '.' + variant });
    const cat = document.querySelector('#live2d-cat');
    const sheep = document.querySelector('#live2d-sheep');
    if (cat && sheep && config.live2d) {
      const variant = assign(config.live2d, [0, 1, 2, 3]);
      if (variant === 1 || variant === 3) cat.remove();
      if (variant === 2 || variant === 3) {
        sheep.replaceWith(document.querySelector('#live2d-avatar').content);
      } else {
        sheep.content.querySelector('iframe').addEventListener('load', event => {
          event.target.contentDocument?.addEventListener('click', click => {
            if (click.isTrusted) track('mascot_click', { target: 'sheep' });
          });
        });
      }
      if (variant !== undefined) {
        const visible = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', visible);
          expose(config.live2d, variant);
        };
        document.addEventListener('visibilitychange', visible);
        visible();
      }
    }

    if (!config.titleKey || !config.titleAlternate || !window.IntersectionObserver) return;
    const links = Array.from(document.querySelectorAll('a.post-title-link'))
      .filter(link => link.origin === location.origin && link.pathname === config.titlePath);
    if (!links.length) return;
    const variant = assign(config.titleKey, [0, 1]);
    if (variant === undefined) return;
    const visible = new Set();
    function exposeTitle() {
      if (titleExposed || document.hidden || !visible.size) return;
      titleExposed = true;
      observer.disconnect();
      document.removeEventListener('visibilitychange', exposeTitle);
      expose(config.titleKey, variant);
    }
    const observer = new window.IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.intersectionRatio >= 0.5) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      exposeTitle();
    }, { threshold: 0.5 });
    document.addEventListener('visibilitychange', exposeTitle);
    for (const link of links) {
      if (variant === 1) (link.querySelector('[itemprop="name"]') || link).textContent = config.titleAlternate;
      observer.observe(link);
    }
  }
  try { experiments(); } catch { /* Keep ordinary analytics running if the experiment SDK fails. */ }

  let visibleSince = document.hidden ? null : performance.now();
  let visible = 0;
  let depth = 0;
  let maxScroll = 0;
  let pending = false;
  function measure() {
    pending = false;
    const rect = article?.getBoundingClientRect();
    const fraction = rect?.height ? (innerHeight - rect.top) / rect.height :
      (scrollY + innerHeight) / document.documentElement.scrollHeight;
    depth = Math.max(depth, Math.min(100, Math.floor(fraction * 100)));
    maxScroll = Math.max(maxScroll, Math.round(scrollY));
  }
  window.addEventListener('scroll', () => {
    if (!pending) requestAnimationFrame(measure);
    pending = true;
  }, { passive: true });

  function snapshot(end) {
    if (visibleSince === null) return;
    const time = performance.now();
    visible += time - visibleSince;
    visibleSince = end ? null : time;
    measure();
    touch();
    track('engagement', { visible_ms: Math.round(visible), depth, max_scroll: maxScroll,
      scroll: Math.max(0, Math.round(scrollY)), target: end ? 'hidden' : 'heartbeat' });
  }
  function resume() {
    if (!document.hidden && visibleSince === null) visibleSince = performance.now();
  }
  document.addEventListener('visibilitychange', () => document.hidden ? snapshot(true) : resume());
  window.addEventListener('pagehide', () => snapshot(true));
  window.addEventListener('pageshow', resume);
  setInterval(() => snapshot(false), 30000);

  document.addEventListener('click', event => {
    if (!event.isTrusted) return;
    const link = event.target.closest('a[href]');
    if (!link && event.detail) {
      const rect = document.querySelector('#live2dcanvas')?.getBoundingClientRect();
      if (rect && event.clientX >= rect.left && event.clientX < rect.right &&
          event.clientY >= rect.top && event.clientY < rect.bottom) track('mascot_click', { target: 'cat' });
    }
    if (!link || !/^https?:$/.test(link.protocol)) return;
    const internal = link.hostname === location.hostname || sites.includes(link.hostname);
    const name = link.closest('.search-result-container') ? 'search_result' :
      link.closest('.post-toc') ? 'toc_click' :
      link.hasAttribute('download') || /\.(pdf|zip|rar|7z|pptx?|docx?|xlsx?|csv|ipynb)$/i.test(link.pathname)
        ? 'download_click' : internal ? 'internal_click' : 'outbound_click';
    track(name, { target: internal ? link.pathname.slice(0, 1024) : link.hostname });
    if (titleExposed && name === 'internal_click' && link.origin === location.origin &&
        link.pathname === config.titlePath) {
      try {
        localStorage.setItem(titleSource, JSON.stringify({ key: config.titleKey, session, view, path, time: Date.now() }));
      } catch {}
    }
  }, true);
  document.addEventListener('change', event => {
    if (event.target.matches('.search-input') && event.target.value.trim()) track('site_search');
  });
  document.addEventListener('copy', event => {
    if (article?.contains(event.target)) track('article_copy');
  });
  document.addEventListener('mline:accepted', () => track('comment_accepted'));

  const failures = new Set();
  function resourceError(url) {
    if (!/^https?:\/\//.test(url)) return;
    const asset = new URL(url);
    const target = (asset.origin === location.origin ? asset.pathname : asset.hostname).slice(0, 1024);
    if (failures.size >= 10 || failures.has(target)) return;
    failures.add(target);
    track('resource_error', { target });
  }
  window.addEventListener('error', event => {
    if (event.target !== window) resourceError(event.target.src || event.target.href);
    else if (!failures.has('script')) {
      failures.add('script');
      track('js_error');
    }
  }, true);

  window.addEventListener('load', () => setTimeout(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    if (!nav) return;
    const resources = performance.getEntriesByType('resource').filter(r => !r.name.startsWith(location.origin + '/analytics/'));
    for (const r of resources) if (r.responseStatus >= 400) resourceError(r.name);
    track('performance', {
      load_ms: Math.round(nav.loadEventEnd), ttfb_ms: Math.round(nav.responseStart),
      resource_count: resources.length,
      transfer_bytes: resources.reduce((sum, r) => sum + r.transferSize, nav.transferSize)
    });
  }, 0), { once: true });
})();
