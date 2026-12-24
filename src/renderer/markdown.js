'use strict';

/**
 * Rendu Markdown leger et 100% XSS-safe (uniquement des noeuds DOM, jamais de innerHTML).
 */
(function () {
  function appendInline(parent, text) {
    const pattern = /(\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
    let last = 0;
    let m;
    while ((m = pattern.exec(text)) !== null) {
      if (m.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      }
      const token = m[0];
      if (token.startsWith('**') && token.endsWith('**')) {
        const el = document.createElement('strong');
        el.textContent = token.slice(2, -2);
        parent.appendChild(el);
      } else if (token.startsWith('`') && token.endsWith('`')) {
        const el = document.createElement('code');
        el.textContent = token.slice(1, -1);
        parent.appendChild(el);
      } else if (token.startsWith('*') && token.endsWith('*')) {
        const el = document.createElement('em');
        el.textContent = token.slice(1, -1);
        parent.appendChild(el);
      }
      last = m.index + token.length;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  function renderMarkdown(container, rawText) {
    container.textContent = '';
    const text = String(rawText || '');
    const parts = text.split(/```/);

    for (let i = 0; i < parts.length; i++) {
      if (i % 2 === 1) {
        // Code block
        const rawCode = parts[i];
        const firstNl = rawCode.indexOf('\n');
        let lang = '';
        let code = rawCode;
        if (firstNl >= 0 && /^[a-zA-Z0-9_+-]{1,20}$/.test(rawCode.slice(0, firstNl).trim())) {
          lang = rawCode.slice(0, firstNl).trim();
          code = rawCode.slice(firstNl + 1);
        }
        const wrap = document.createElement('div');
        wrap.className = 'md-code-wrap';
        const bar = document.createElement('div');
        bar.className = 'md-code-bar';
        const lbl = document.createElement('span');
        lbl.textContent = lang || 'code';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'md-copy-btn';
        copyBtn.textContent = 'Copier';
        copyBtn.addEventListener('click', () => {
          navigator.clipboard.writeText(code).then(() => {
            copyBtn.textContent = 'Copié !';
            setTimeout(() => { copyBtn.textContent = 'Copier'; }, 1500);
          });
        });
        bar.append(lbl, copyBtn);
        const pre = document.createElement('pre');
        const cEl = document.createElement('code');
        cEl.textContent = code.replace(/\n$/, '');
        pre.appendChild(cEl);
        wrap.append(bar, pre);
        container.appendChild(wrap);
        continue;
      }

      const lines = parts[i].split(/\r?\n/);
      let listEl = null;
      let tableEl = null;
      let tableBody = null;
      for (let liIdx = 0; liIdx < lines.length; liIdx++) {
        const trimmed = lines[liIdx].trim();
        if (!trimmed) {
          listEl = null;
          tableEl = null;
          tableBody = null;
          continue;
        }
        // Markdown table support (| col1 | col2 |)
        if (trimmed.startsWith('|') && trimmed.endsWith('|')) {
          listEl = null;
          const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim());
          if (cells.every((c) => /^:?-+:?$/.test(c))) continue; // separator row
          if (!tableEl) {
            tableEl = document.createElement('table');
            tableEl.className = 'md-table';
            const thead = document.createElement('thead');
            const tr = document.createElement('tr');
            for (const c of cells) {
              const th = document.createElement('th');
              appendInline(th, c);
              tr.appendChild(th);
            }
            thead.appendChild(tr);
            tableBody = document.createElement('tbody');
            tableEl.append(thead, tableBody);
            container.appendChild(tableEl);
          } else {
            const tr = document.createElement('tr');
            for (const c of cells) {
              const td = document.createElement('td');
              appendInline(td, c);
              tr.appendChild(td);
            }
            tableBody.appendChild(tr);
          }
          continue;
        }
        tableEl = null;
        tableBody = null;
        // Blockquote support (> text)
        if (trimmed.startsWith('>')) {
          listEl = null;
          const bq = document.createElement('blockquote');
          bq.className = 'md-quote';
          appendInline(bq, trimmed.slice(1).trim());
          container.appendChild(bq);
          continue;
        }
        const hMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
        if (hMatch) {
          listEl = null;
          const h = document.createElement(`h${Math.min(hMatch[1].length + 1, 5)}`);
          h.className = 'md-heading';
          appendInline(h, hMatch[2]);
          container.appendChild(h);
          continue;
        }
        const liMatch = trimmed.match(/^[-*]\s+(.*)$/);
        if (liMatch) {
          if (!listEl) {
            listEl = document.createElement('ul');
            listEl.className = 'md-list';
            container.appendChild(listEl);
          }
          const li = document.createElement('li');
          appendInline(li, liMatch[1]);
          listEl.appendChild(li);
          continue;
        }
        listEl = null;
        const p = document.createElement('p');
        p.className = 'md-p';
        appendInline(p, trimmed);
        container.appendChild(p);
      }
    }
  }

  window.renderSafeMarkdown = renderMarkdown;
})();
