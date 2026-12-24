/* global NexT, CONFIG */

(function() {
  'use strict';

  const state = { comments: [], submitting: false, mathPromise: null, mathQueue: Promise.resolve() };
  const scriptUrl = typeof document === 'undefined' ? '' : document.currentScript?.src;
  const characterCount = value => Array.from(value).length;
  const emojis = ['😀', '😊', '🥰', '😎', '🤔', '😂', '🥲', '😮', '👍', '👏', '🙌', '🙏', '❤️', '🎉', '✨', '🔥', '💡', '📚', '☕', '🌱', '🚀', '🧪', '💯', '🐑'];
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));

  const safeUrl = (value, image = false) => {
    try {
      const url = new URL(value, typeof location === 'undefined' ? 'https://mline.invalid' : location.origin);
      return (image ? ['http:', 'https:'] : ['http:', 'https:', 'mailto:']).includes(url.protocol) ? url.href : '';
    } catch { return ''; }
  };

  // Protect TeX from Markdown's underscore/backslash handling; leave code spans and fences alone.
  const formatMarkdown = (source, parser) => {
    if (!parser) return escapeHtml(source).replace(/\n/g, '<br>');
    const formulas = [];
    let prefix;
    do { prefix = `MLINEMATH${Math.random().toString(36).slice(2)}X`; } while (source.includes(prefix));
    const protectedSource = source.replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:\n\1(?=\n|$)|$)|(`+)[\s\S]*?\2|\$\$[\s\S]+?\$\$|\$(?!\s)(?:\\.|[^$\n])*?[^\s$]\$|<!--[^]*?-->|<(?:(?:"[^"]*"|'[^']*'|[^'">])*)>/g, value => {
      if (value.startsWith('`') || value.startsWith('~')) return value;
      if (value.startsWith('<')) return /^<(?:https?:\/\/[^<>]*|[^<>\s@]+@[^<>\s@]+)>$/.test(value) ? value : escapeHtml(value);
      const display = value.startsWith('$$');
      const tex = value.slice(display ? 2 : 1, display ? -2 : -1);
      formulas.push({ tex, display });
      return `${prefix}${formulas.length - 1}X`;
    });
    const renderer = new parser.Renderer();
    renderer.heading = text => `<h4>${text}</h4>`;
    renderer.html = html => escapeHtml(html);
    renderer.link = (href, title, text) => {
      const url = safeUrl(href);
      return url ? `<a href="${escapeHtml(url)}" title="${escapeHtml(title || '')}" target="_blank" rel="noopener noreferrer nofollow">${text}</a>` : text;
    };
    renderer.image = (href, title, text) => {
      const url = safeUrl(href, true);
      return url ? `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer nofollow">🖼 ${escapeHtml(text || '图片')}</a>` : escapeHtml(text);
    };
    return parser(protectedSource, { renderer, sanitize: true, mathjax: false, breaks: true, gfm: true, tables: true, headerAutoId: false })
      .replace(new RegExp(`${prefix}(\\d+)X`, 'g'), (_, index) => {
        const { tex, display } = formulas[Number(index)];
        return `<span data-mline-math="${display ? 'block' : 'inline'}">${escapeHtml(display ? `\\[${tex}\\]` : `\\(${tex}\\)`)}</span>`;
      });
  };

  const sanitizedMarkdown = source => {
    const template = document.createElement('template');
    template.innerHTML = formatMarkdown(source, window.kramed);
    const allowed = new Set('P BR STRONG EM DEL S CODE PRE BLOCKQUOTE UL OL LI H1 H2 H3 H4 H5 H6 HR A TABLE THEAD TBODY TR TH TD SUP SPAN'.split(' '));
    for (const node of template.content.querySelectorAll('*')) {
      if (!allowed.has(node.tagName)) { node.remove(); continue; }
      const math = node.tagName === 'SPAN' && ['inline', 'block'].includes(node.getAttribute('data-mline-math')) ? node.getAttribute('data-mline-math') : '';
      for (const attribute of Array.from(node.attributes)) {
        if (!(node.tagName === 'A' && ['href', 'title'].includes(attribute.name))) node.removeAttribute(attribute.name);
      }
      if (node.tagName === 'A') {
        const href = safeUrl(node.getAttribute('href') || '');
        if (href) node.setAttribute('href', href); else node.removeAttribute('href');
        node.setAttribute('target', '_blank');
        node.setAttribute('rel', 'noopener noreferrer nofollow');
      }
      if (math) {
        node.setAttribute('data-mline-math', math);
        node.className = `mline-math${math === 'block' ? ' mline-math-block' : ''}`;
      }
    }
    return template.content;
  };

  const ensureMath = () => {
    if (state.mathPromise) return state.mathPromise;
    state.mathPromise = (async () => {
      if (!window.MathJax) {
        // shortcut: comments use base/AMS TeX; add reviewed extensions only when needed.
        window.MathJax = {
          loader: { load: ['ui/safe'] },
          tex: { packages: ['base', 'ams', 'noundefined'], maxMacros: 1000, maxBuffer: 10000 },
          options: { enableMenu: false, safeOptions: { allow: { URLs: 'none', classes: 'none', cssIDs: 'none', styles: 'none' } } },
          startup: { typeset: false }
        };
      }
      if (!window.MathJax.typesetPromise) {
        const source = CONFIG.mathjax?.js;
        const url = new URL((typeof source === 'object' ? source?.url : source) || 'https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml.js', location.href).href;
        const loading = Array.from(document.scripts).find(script => script.src === url || /mathjax[^]*\/tex[-\w]*chtml\.js/i.test(script.src));
        await new Promise((resolve, reject) => {
          const script = loading || document.createElement('script');
          const finish = error => {
            clearTimeout(timeout);
            script.removeEventListener('load', loaded);
            script.removeEventListener('error', failed);
            if (error) { script.remove(); reject(error); } else resolve();
          };
          const loaded = () => finish();
          const failed = () => finish(new Error('math_load_failed'));
          const timeout = setTimeout(() => finish(new Error('math_load_timeout')), 20000);
          script.addEventListener('load', loaded, { once: true });
          script.addEventListener('error', failed, { once: true });
          if (!loading) {
            script.src = url; script.async = true;
            if (source?.integrity) { script.integrity = source.integrity; script.crossOrigin = 'anonymous'; }
            document.head.append(script);
          }
        });
      }
      await window.MathJax.startup.promise;
      return window.MathJax;
    })().catch(error => { state.mathPromise = null; throw error; });
    return state.mathPromise;
  };

  const renderContent = (node, source) => {
    const version = String(Number(node.dataset.renderVersion || 0) + 1);
    node.dataset.renderVersion = version;
    window.MathJax?.typesetClear?.([node]);
    node.replaceChildren(sanitizedMarkdown(source));
    const formulas = Array.from(node.querySelectorAll('[data-mline-math]'));
    if (!formulas.length) return;
    state.mathQueue = state.mathQueue.catch(() => {}).then(async () => {
      const note = text => {
        if (!node.isConnected || node.dataset.renderVersion !== version) return;
        const hint = document.createElement('small');
        hint.className = 'mline-render-note'; hint.setAttribute('role', 'status');
        hint.textContent = text; node.append(hint);
      };
      try {
        const math = await ensureMath();
        if (node.dataset.renderVersion !== version) return;
        // Untrusted TeX must not load packages, define macros, or emit HTML/URLs.
        const allowed = formulas.filter(formula => formula.isConnected && !/\\(?:require|href|url|style|class|cssId|html\w*|includegraphics|def|gdef|edef|xdef|let|csname|newcommand|renewcommand|providecommand|newenvironment|renewenvironment|catcode|unicode)\b/i.test(formula.textContent));
        const batch = allowed.slice(0, 40);
        if (batch.length) await math.typesetPromise(batch);
        for (const formula of batch) {
          formula.querySelectorAll('[href], [xlink\\:href]').forEach(link => { link.removeAttribute('href'); link.removeAttribute('xlink:href'); });
        }
        if (allowed.length > batch.length) note('单条评论最多排版 40 个公式，其余保留 LaTeX 原文。');
      } catch {
        console.warn('MLine: formula rendering unavailable');
        note('公式暂时无法加载，已保留 LaTeX 原文。');
      }
    });
  };

  const formatTime = value => {
    try {
      return new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
    } catch { return '时间未知'; }
  };
  const storageKey = 'mline.commenter';
  const getProfile = () => {
    try {
      const profile = JSON.parse(localStorage.getItem(storageKey) || '{}');
      return profile && typeof profile === 'object' ? profile : {};
    } catch { return {}; }
  };
  const saveProfile = profile => {
    try { localStorage.setItem(storageKey, JSON.stringify({ nick: profile.nick, mail: profile.mail, link: profile.link })); } catch {}
  };

  const apiUrl = (path, params = {}) => {
    const configuredBase = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
      ? (CONFIG.mline.local_api_base || CONFIG.mline.api_base) : CONFIG.mline.api_base;
    const url = new URL(configuredBase, location.origin);
    url.searchParams.set('route', path.replace(/^\/+/, ''));
    Object.entries(params).forEach(([key, value]) => {
      if (Array.isArray(value)) value.forEach(item => url.searchParams.append(key.endsWith('[]') ? key : `${key}[]`, item));
      else if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    });
    return url.toString();
  };
  const request = async (path, options = {}) => {
    const response = await fetch(apiUrl(path, options.query), {
      method: options.method || 'GET', headers: { 'Content-Type': 'application/json' },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || data.error || `HTTP ${response.status}`);
    return data;
  };
  const shouldPublish = data => data.status === 'approved' && data.comment;

  const renderComment = (comment, parent) => {
    const rawLink = String(comment.link || '').trim();
    const link = rawLink ? safeUrl(/^https?:\/\//i.test(rawLink) ? rawLink : `https://${rawLink}`, true) : '';
    const author = link ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHtml(comment.nick)}</a>` : escapeHtml(comment.nick);
    const avatar = /^[a-f0-9]{32}$/i.test(comment.mail_hash || '')
      ? `<img class="mline-avatar" src="https://www.gravatar.com/avatar/${comment.mail_hash}?d=mp&s=80" loading="lazy" alt="">`
      : `<div class="mline-avatar mline-avatar-fallback" aria-hidden="true">${escapeHtml(Array.from(comment.nick || '访')[0])}</div>`;
    return `<article class="mline-comment" id="mline-comment-${Number(comment.id)}">
      ${avatar}<div class="mline-comment-body">
        <div class="mline-comment-meta">
          <span class="mline-comment-author">${author}</span><time datetime="${escapeHtml(comment.created_at)}">${escapeHtml(formatTime(comment.created_at))}</time>
          <button class="mline-reply" type="button" data-reply-id="${Number(comment.id)}">回复</button>
        </div>
        ${parent ? `<a class="mline-reply-parent" href="#mline-comment-${Number(parent.id)}">回复 ${escapeHtml(parent.nick)}</a>` : ''}
        <div class="mline-comment-content"></div>
      </div></article>`;
  };

  const render = container => {
    const profile = getProfile();
    const count = state.comments.length;
    const commentsById = new Map(state.comments.map(comment => [comment.id, comment]));
    container.innerHTML = `<div class="mline-box">
      <form class="mline-form">
        <div class="mline-form-header"><h3>参与讨论</h3><p>欢迎补充观点与经验。</p></div>
        <div class="mline-reply-context" hidden><span id="mline-reply-target" role="status"></span><button class="mline-reply mline-cancel-reply" type="button">取消回复</button></div>
        <div class="mline-fields">
          <label><span>昵称 <span aria-hidden="true">*</span></span><input name="nick" autocomplete="nickname" required maxlength="64" placeholder="怎么称呼你" value="${escapeHtml(profile.nick)}"></label>
          <label><span>邮箱 <small>不公开</small></span><input name="mail" autocomplete="email" type="email" maxlength="128" placeholder="用于显示头像 · 选填" value="${escapeHtml(profile.mail)}"></label>
          <label><span>网站</span><input name="link" autocomplete="url" maxlength="255" placeholder="https:// · 选填" value="${escapeHtml(profile.link)}"></label>
        </div>
        <div class="mline-composer">
          <div class="mline-editor-toolbar">
            <div class="mline-editor-controls">
              <label class="mline-editor-label" for="mline-draft">编辑</label>
              <button id="mline-preview-toggle" class="mline-tool" type="button" aria-expanded="false" aria-controls="mline-preview">预览</button>
            </div>
            <div class="mline-tools" aria-label="插入格式">
              <button class="mline-tool" type="button" data-tool="emoji" aria-label="插入表情" aria-expanded="false" aria-controls="mline-emojis" title="表情">☺</button>
              <button class="mline-tool" type="button" data-tool="bold" aria-label="插入粗体" title="粗体"><strong>B</strong></button>
              <button class="mline-tool" type="button" data-tool="link" aria-label="插入链接" title="链接">↗</button>
              <button class="mline-tool" type="button" data-tool="code" aria-label="插入代码" title="代码">&lt;/&gt;</button>
              <button class="mline-tool" type="button" data-tool="math" aria-label="插入公式" title="LaTeX 公式">𝑓ₓ</button>
            </div>
          </div>
          <div class="mline-editor-panel">
            <textarea id="mline-draft" name="comment" aria-label="评论内容" aria-describedby="mline-reply-target mline-counter" required rows="6" placeholder="${escapeHtml(CONFIG.mline.placeholder_comment || '写下你的评论')}\n支持 Markdown，以及 $E = mc^2$ 这样的 LaTeX 公式。"></textarea>
            <div id="mline-preview" class="mline-preview" role="region" aria-labelledby="mline-preview-toggle" hidden></div>
          </div>
          <div id="mline-emojis" class="mline-emoji-picker" aria-label="表情选择" hidden>${emojis.map(emoji => `<button type="button" data-emoji="${emoji}" aria-label="表情 ${emoji}">${emoji}</button>`).join('')}</div>
          <div class="mline-editor-footer"><span class="mline-form-note">Markdown · LaTeX</span><span id="mline-counter" class="mline-counter">0 / ${Number(CONFIG.mline.max_comment_length || 2000)}</span></div>
        </div>
        <div class="mline-actions"><span class="mline-status" role="status" aria-live="polite"></span><button class="mline-submit" type="submit">${escapeHtml(CONFIG.mline.submit_text || '提交评论')}</button></div>
      </form>
      <div class="mline-list-header"><h3 class="mline-list-title">评论</h3><span>${count} 条</span></div>
      <div class="mline-list">${count ? state.comments.map(comment => renderComment(comment, commentsById.get(comment.parent_id))).join('') : '<div class="mline-empty">暂无评论，欢迎留下你的想法。</div>'}</div>
    </div>`;
    container.querySelectorAll('.mline-comment-content').forEach((node, index) => renderContent(node, state.comments[index].comment));
  };

  const bind = container => {
    const form = container.querySelector('.mline-form');
    const textarea = form.elements.comment;
    const status = form.querySelector('.mline-status');
    const preview = form.querySelector('.mline-preview');
    const previewToggle = form.querySelector('#mline-preview-toggle');
    const replyContext = form.querySelector('.mline-reply-context');
    const replyTarget = form.querySelector('#mline-reply-target');
    const cancelReply = form.querySelector('.mline-cancel-reply');
    const picker = form.querySelector('.mline-emoji-picker');
    const emojiToggle = form.querySelector('[data-tool="emoji"]');
    const submit = form.querySelector('.mline-submit');
    const limit = Number(CONFIG.mline.max_comment_length || 2000);
    let parentId = null;
    let previewTimer;
    const hidePicker = () => { picker.hidden = true; emojiToggle.setAttribute('aria-expanded', 'false'); };
    const updatePreview = () => {
      renderContent(preview, textarea.value);
      if (!textarea.value.trim()) preview.innerHTML = '<span class="mline-form-note">写点内容，再来看看效果。</span>';
    };
    const setReply = comment => {
      parentId = comment?.id ?? null;
      replyContext.hidden = !comment;
      replyTarget.textContent = comment ? `正在回复 ${comment.nick}` : '';
    };
    const updateCount = () => {
      const length = characterCount(textarea.value);
      form.querySelector('.mline-counter').textContent = `${length} / ${limit}`;
      textarea.setCustomValidity(length > limit ? `评论不能超过 ${limit} 字。` : '');
    };
    const insert = (before, sample = '', after = '') => {
      const start = textarea.selectionStart;
      const selected = textarea.value.slice(start, textarea.selectionEnd) || sample;
      const value = before + selected + after;
      if (characterCount(textarea.value.slice(0, start) + value + textarea.value.slice(textarea.selectionEnd)) > limit) {
        status.textContent = '已达到字数上限。'; return;
      }
      hidePicker();
      textarea.setRangeText(value, start, textarea.selectionEnd, 'end');
      textarea.focus();
      if (sample || after) textarea.setSelectionRange(start + before.length, start + before.length + selected.length);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    };
    textarea.addEventListener('input', () => {
      updateCount();
      if (!preview.hidden) { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 180); }
    });
    previewToggle.addEventListener('click', () => {
      clearTimeout(previewTimer);
      hidePicker();
      preview.hidden = !preview.hidden;
      previewToggle.setAttribute('aria-expanded', String(!preview.hidden));
      if (!preview.hidden) updatePreview();
    });
    container.querySelector('.mline-list').addEventListener('click', event => {
      const button = event.target.closest('[data-reply-id]');
      if (!button || state.submitting) return;
      setReply(state.comments.find(comment => Number(comment.id) === Number(button.dataset.replyId)));
      textarea.focus();
    });
    cancelReply.addEventListener('click', () => {
      setReply(null);
      textarea.focus();
    });
    form.querySelectorAll('[data-tool]').forEach(button => button.addEventListener('click', () => {
      switch (button.dataset.tool) {
        case 'emoji': picker.hidden = !picker.hidden; emojiToggle.setAttribute('aria-expanded', String(!picker.hidden)); break;
        case 'bold': insert('**', '加粗文字', '**'); break;
        case 'link': insert('[', '链接文字', '](https://example.com)'); break;
        case 'code': insert('`', 'code', '`'); break;
        case 'math': insert('$', 'E = mc^2', '$'); break;
      }
    }));
    picker.querySelectorAll('[data-emoji]').forEach(button => button.addEventListener('click', () => { insert(button.dataset.emoji); hidePicker(); }));
    form.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !picker.hidden) { hidePicker(); emojiToggle.focus(); }
      if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); form.requestSubmit(); }
    });
    form.addEventListener('focusout', () => { setTimeout(() => { if (!form.contains(document.activeElement)) hidePicker(); }, 0); });
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (state.submitting) return;
      const values = new FormData(form);
      const payload = {
        path: CONFIG.mline.path || location.pathname, url: CONFIG.mline.url || location.href,
        title: CONFIG.mline.title || document.title,
        nick: String(values.get('nick') || '').trim(), mail: String(values.get('mail') || '').trim(),
        link: String(values.get('link') || '').trim(), comment: String(values.get('comment') || '').trim(),
        parent_id: parentId
      };
      if (!payload.comment) { textarea.focus(); status.textContent = '请先填写评论。'; return; }
      state.submitting = true;
      submit.disabled = cancelReply.disabled = true;
      status.textContent = CONFIG.mline.submitting_text || '提交中…';
      try {
        const data = await request('/comments', { method: 'POST', body: payload });
        document.dispatchEvent(new Event('mline:accepted'));
        saveProfile(payload);
        clearTimeout(previewTimer);
        textarea.value = '';
        updateCount(); setReply(null); hidePicker();
        if (!preview.hidden) updatePreview();
        if (shouldPublish(data)) { state.comments.unshift(data.comment); render(container); bind(container); }
        else status.textContent = '评论已提交，审核后会显示在这里。';
      } catch (error) { status.textContent = error.message; }
      finally { state.submitting = false; submit.disabled = cancelReply.disabled = false; }
    });
  };

  const boot = async () => {
    if (!CONFIG.page.comments || !CONFIG.mline?.api_base) return;
    const container = document.querySelector('.mline-container');
    if (!container) return;
    await NexT.utils.loadComments('.mline-container');
    container.innerHTML = '<div class="mline-loading">加载评论中…</div>';
    try {
      await NexT.utils.getScript(scriptUrl ? new URL('mline-kramed.js', scriptUrl).href : new URL('js/mline-kramed.js', location.origin + '/').href, { condition: window.kramed });
      const health = await request('/health');
      if (!health.ok) throw new Error('MLine API is not healthy');
      const data = await request('/comments', { query: { path: CONFIG.mline.path || location.pathname } });
      state.comments = data.comments || [];
      render(container); bind(container);
    } catch { container.innerHTML = `<div class="mline-error">${escapeHtml(CONFIG.mline.unavailable_text || '评论暂时无法加载，请稍后重试。')}</div>`; }
  };
  if (typeof module !== 'undefined') module.exports = { apiUrl, shouldPublish, formatMarkdown, safeUrl, formatTime, characterCount };
  else document.addEventListener('page:loaded', boot);
})();
