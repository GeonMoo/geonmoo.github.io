/* global NexT, CONFIG */

(function(global) {
  'use strict';

  const state = {
    comments: [],
    submitting: false
  };

  const escapeHtml = value => String(value || '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

  const normalizeUrl = value => {
    const text = String(value || '').trim();
    if (!text) return '';
    if (/^https?:\/\//i.test(text)) return text;
    return `https://${text}`;
  };

  const formatTime = value => {
    if (!value) return '';
    try {
      return new Intl.DateTimeFormat(navigator.language || 'zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      }).format(new Date(value));
    } catch (err) {
      return value;
    }
  };

  const isSafeUrl = value => {
    const text = String(value || '').trim();
    if (!text) return false;
    if (/^(https?:|mailto:|\/|#)/i.test(text)) return true;
    return !/^[a-z][a-z0-9+.-]*:/i.test(text);
  };

  const renderInlineMarkdown = value => {
    const tokens = [];
    const stash = html => {
      const token = `\u0000MLINE${tokens.length}\u0000`;
      tokens.push(html);
      return token;
    };

    let text = String(value || '')
      .replace(/`([^`\n]+)`/g, (match, code) => stash(`<code>${escapeHtml(code)}</code>`))
      .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (match, label, href) => {
        if (!isSafeUrl(href)) return escapeHtml(label);
        const safeHref = normalizeUrl(href);
        return stash(`<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener nofollow">${escapeHtml(label)}</a>`);
      });

    text = escapeHtml(text)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\*])\*([^*\n]+)\*/g, '$1<em>$2</em>');

    tokens.forEach((html, index) => {
      text = text.replace(new RegExp(`\\u0000MLINE${index}\\u0000`, 'g'), html);
    });
    return text;
  };

  const renderMarkdown = value => {
    const text = String(value || '').replace(/\r\n?/g, '\n').trim();
    if (!text) return '';

    return text
      .split(/\n{2,}/)
      .map(block => `<p>${block.split('\n').map(renderInlineMarkdown).join('<br>')}</p>`)
      .join('');
  };

  const markdownFormats = {
    bold: {
      sample: '粗体',
      wrap: value => `**${value}**`
    },
    italic: {
      sample: '斜体',
      wrap: value => `*${value}*`
    },
    code: {
      sample: 'code',
      wrap: value => `\`${value}\``
    },
    link: {
      sample: '链接',
      wrap: value => `[${value}](https://example.com)`
    }
  };

  const emojis = ['😀', '😂', '😊', '😍', '👍', '👏', '🎉', '❤️', '😮', '😢', '😡', '🙏'];

  const storageKey = 'mline.commenter';

  const getProfile = () => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch (err) {
      return {};
    }
  };

  const saveProfile = profile => {
    localStorage.setItem(storageKey, JSON.stringify({
      nick: profile.nick,
      mail: profile.mail,
      link: profile.link
    }));
  };

  const apiUrl = (path, params = {}) => {
    const configuredBase = location.hostname === 'localhost' || location.hostname === '127.0.0.1'
      ? (CONFIG.mline.local_api_base || CONFIG.mline.api_base)
      : CONFIG.mline.api_base;
    const base = (configuredBase || '').replace(/\/+$/, '');
    const url = new URL(`${base}${path}`, location.origin);
    Object.entries(params).forEach(([key, value]) => {
      if (Array.isArray(value)) {
        value.forEach(item => url.searchParams.append(key, item));
      } else if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, value);
      }
    });
    return url.toString();
  };

  const request = async (path, options = {}) => {
    const response = await fetch(apiUrl(path, options.query), {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json'
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data.message || data.error || `HTTP ${response.status}`);
    }
    return data;
  };

  const renderComment = comment => {
    const link = normalizeUrl(comment.link);
    const author = link
      ? `<a href="${escapeHtml(link)}" target="_blank" rel="noopener nofollow">${escapeHtml(comment.nick)}</a>`
      : escapeHtml(comment.nick);
    const avatar = comment.mail_hash
      ? `<img class="mline-avatar" src="https://www.gravatar.com/avatar/${comment.mail_hash}?d=mp&s=80" alt="">`
      : '<div class="mline-avatar mline-avatar-fallback"></div>';

    return `
      <article class="mline-comment" id="mline-comment-${comment.id}">
        ${avatar}
        <div class="mline-comment-body">
          <div class="mline-comment-meta">
            <span class="mline-comment-author">${author}</span>
            <time datetime="${escapeHtml(comment.created_at)}">${escapeHtml(formatTime(comment.created_at))}</time>
          </div>
          <div class="mline-comment-content">${renderMarkdown(comment.comment)}</div>
        </div>
      </article>
    `;
  };

  const render = container => {
    const profile = getProfile();
    const count = state.comments.length;

    container.innerHTML = `
      <div class="mline-box">
        <form class="mline-form">
          <div class="mline-fields">
            <input name="nick" required maxlength="64" placeholder="${escapeHtml(CONFIG.mline.placeholder_nick || '昵称')}" value="${escapeHtml(profile.nick)}">
            <input name="mail" type="email" maxlength="128" placeholder="${escapeHtml(CONFIG.mline.placeholder_mail || '邮箱')}" value="${escapeHtml(profile.mail)}">
            <input name="link" maxlength="255" placeholder="${escapeHtml(CONFIG.mline.placeholder_link || '网站')}" value="${escapeHtml(profile.link)}">
          </div>
          <div class="mline-toolbar" aria-label="评论编辑工具栏">
            <button type="button" data-mline-format="bold" title="粗体">B</button>
            <button type="button" data-mline-format="italic" title="斜体"><em>I</em></button>
            <button type="button" data-mline-format="link" title="链接">🔗</button>
            <button type="button" data-mline-format="code" title="行内代码">&lt;/&gt;</button>
            <button type="button" class="mline-emoji-toggle" aria-expanded="false">表情</button>
            <button type="button" class="mline-preview-toggle" aria-expanded="false">预览</button>
          </div>
          <div class="mline-emoji-panel" hidden>
            ${emojis.map(emoji => `<button type="button" data-mline-emoji="${escapeHtml(emoji)}">${escapeHtml(emoji)}</button>`).join('')}
          </div>
          <textarea name="comment" required maxlength="${Number(CONFIG.mline.max_comment_length || 2000)}" rows="5" placeholder="${escapeHtml(CONFIG.mline.placeholder_comment || '写下你的评论')}"></textarea>
          <div class="mline-preview" hidden></div>
          <div class="mline-actions">
            <span class="mline-status" aria-live="polite"></span>
            <button type="submit">${escapeHtml(CONFIG.mline.submit_text || '提交评论')}</button>
          </div>
        </form>
        <div class="mline-list-title">${count ? `${count} 条评论` : '暂无评论'}</div>
        <div class="mline-list">${state.comments.map(renderComment).join('')}</div>
      </div>
    `;
  };

  const bind = container => {
    const form = container.querySelector('.mline-form');
    const status = container.querySelector('.mline-status');
    const textarea = form.elements.comment;
    const submitButton = form.querySelector('button[type="submit"]');
    const emojiPanel = form.querySelector('.mline-emoji-panel');
    const emojiToggle = form.querySelector('.mline-emoji-toggle');
    const preview = form.querySelector('.mline-preview');
    const previewToggle = form.querySelector('.mline-preview-toggle');

    const updatePreview = () => {
      preview.innerHTML = renderMarkdown(textarea.value) || '<p class="mline-preview-empty">暂无预览</p>';
    };

    const insertAtCursor = value => {
      const start = typeof textarea.selectionStart === 'number' ? textarea.selectionStart : textarea.value.length;
      const end = typeof textarea.selectionEnd === 'number' ? textarea.selectionEnd : textarea.value.length;
      textarea.setRangeText(value, start, end, 'end');
      textarea.focus();
      updatePreview();
    };

    form.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button) return;

      const emoji = button.getAttribute('data-mline-emoji');
      if (emoji) {
        insertAtCursor(emoji);
        return;
      }

      const format = button.getAttribute('data-mline-format');
      if (format && markdownFormats[format]) {
        const selection = textarea.value.slice(textarea.selectionStart, textarea.selectionEnd);
        insertAtCursor(markdownFormats[format].wrap(selection || markdownFormats[format].sample));
        return;
      }

      if (button === emojiToggle) {
        const expanded = emojiPanel.hidden;
        emojiPanel.hidden = !expanded;
        emojiToggle.setAttribute('aria-expanded', String(expanded));
        return;
      }

      if (button === previewToggle) {
        const expanded = preview.hidden;
        preview.hidden = !expanded;
        previewToggle.setAttribute('aria-expanded', String(expanded));
        if (expanded) updatePreview();
      }
    });

    textarea.addEventListener('input', () => {
      if (!preview.hidden) updatePreview();
    });

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (state.submitting) return;

      const formData = new FormData(form);
      const payload = {
        path: CONFIG.mline.path || location.pathname,
        url: CONFIG.mline.url || location.href,
        title: CONFIG.mline.title || document.title,
        nick: String(formData.get('nick') || '').trim(),
        mail: String(formData.get('mail') || '').trim(),
        link: String(formData.get('link') || '').trim(),
        comment: String(formData.get('comment') || '').trim()
      };

      state.submitting = true;
      status.textContent = CONFIG.mline.submitting_text || '提交中...';
      submitButton.disabled = true;

      try {
        const data = await request('/comments', {
          method: 'POST',
          body: payload
        });
        saveProfile(payload);
        state.comments.unshift(data.comment);
        form.comment.value = '';
        render(container);
        bind(container);
      } catch (err) {
        status.textContent = err.message;
      } finally {
        state.submitting = false;
        const button = form.querySelector('button[type="submit"]');
        if (button) button.disabled = false;
      }
    });
  };

  const boot = async () => {
    if (!CONFIG.page.comments || !CONFIG.mline || !CONFIG.mline.api_base) return;

    const container = document.querySelector('.mline-container');
    if (!container) return;

    await NexT.utils.loadComments('.mline-container');
    container.innerHTML = '<div class="mline-loading">加载评论中...</div>';

    try {
      const health = await request('/health');
      if (!health.ok) {
        throw new Error('MLine API is not healthy');
      }
      const data = await request('/comments', {
        query: {
          path: CONFIG.mline.path || location.pathname
        }
      });
      state.comments = data.comments || [];
      render(container);
      bind(container);
    } catch (err) {
      container.innerHTML = `<div class="mline-error">${escapeHtml(CONFIG.mline.unavailable_text || 'MLine 暂时不可用，请切换到其他评论方式。')}</div>`;
    }
  };

  global.MLine = {
    renderMarkdown,
    escapeHtml,
    normalizeUrl
  };

  document.addEventListener('page:loaded', boot);
})(typeof window !== 'undefined' ? window : globalThis);
