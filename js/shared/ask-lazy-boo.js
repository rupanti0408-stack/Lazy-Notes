/**
 * Lazy Notes — Ask Lazy Boo (Redesigned Collapsible Side-Panel AI Companion)
 *
 * Security invariants:
 * - Zero `innerHTML` usage (all markdown & icons built with DOM APIs + textContent).
 * - Zero web storage (`localStorage` / `sessionStorage` / `indexedDB`).
 * - Conversation stays strictly in page memory and clears on logout, account switch,
 *   or leaving/changing the active notebook.
 * - Preserves existing `ask-lazy-boo` Supabase Edge Function contract untouched.
 */
(() => {
  'use strict';

  const SUGGESTIONS = [
    {
      label: 'Explain a concept',
      prompt: 'Explain the main concept in this lecture simply.',
      icon: () =>
        createSvg([
          { tag: 'circle', cx: 12, cy: 12, r: 9 },
          { tag: 'path', d: 'M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3' },
          { tag: 'line', x1: 12, y1: 17, x2: 12.01, y2: 17 }
        ], 15)
    },
    {
      label: 'Quiz me',
      prompt: 'Quiz me with one practice question from this lecture.',
      icon: () =>
        createSvg([
          { tag: 'path', d: 'M9 11l3 3L22 4' },
          { tag: 'path', d: 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11' }
        ], 15)
    },
    {
      label: 'Prepare for viva',
      prompt: 'Ask me one viva question from this lecture.',
      icon: () =>
        createSvg([
          { tag: 'path', d: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z' }
        ], 15)
    },
    {
      label: 'Summarise this lecture',
      prompt: 'Summarise the key points of this lecture.',
      icon: () =>
        createSvg([
          { tag: 'path', d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' },
          { tag: 'line', x1: 8, y1: 13, x2: 16, y2: 13 },
          { tag: 'line', x1: 8, y1: 17, x2: 13, y2: 17 }
        ], 15)
    }
  ];

  const SELECTION_ACTIONS = [
    { label: 'Ask Lazy Boo', prompt: '' },
    { label: 'Explain simply', prompt: 'Explain the selected passage simply.' },
    { label: 'Give an example', prompt: 'Give a clear example for the selected passage.' },
    { label: 'Quiz me on this', prompt: 'Quiz me with one practice question based on this selected passage.' }
  ];

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createSvg(pathDefs, size = 16) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const def of pathDefs) {
      const node = document.createElementNS(SVG_NS, def.tag || 'path');
      for (const [k, v] of Object.entries(def)) {
        if (k !== 'tag') node.setAttribute(k, String(v));
      }
      svg.appendChild(node);
    }
    return svg;
  }

  const ICONS = {
    expand: () =>
      createSvg([
        { tag: 'polyline', points: '15 3 21 3 21 9' },
        { tag: 'polyline', points: '9 21 3 21 3 15' },
        { tag: 'line', x1: 21, y1: 3, x2: 14, y2: 10 },
        { tag: 'line', x1: 3, y1: 21, x2: 10, y2: 14 }
      ], 15),
    collapse: () =>
      createSvg([
        { tag: 'polyline', points: '4 14 10 14 10 20' },
        { tag: 'polyline', points: '20 10 14 10 14 4' },
        { tag: 'line', x1: 14, y1: 10, x2: 21, y2: 3 },
        { tag: 'line', x1: 3, y1: 21, x2: 10, y2: 14 }
      ], 15),
    clear: () =>
      createSvg([
        { tag: 'polyline', points: '3 6 5 6 21 6' },
        { tag: 'path', d: 'M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6' },
        { tag: 'path', d: 'M10 11v6' },
        { tag: 'path', d: 'M14 11v6' },
        { tag: 'path', d: 'M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' }
      ], 15),
    close: () =>
      createSvg([
        { tag: 'line', x1: 18, y1: 6, x2: 6, y2: 18 },
        { tag: 'line', x1: 6, y1: 6, x2: 18, y2: 18 }
      ], 16),
    send: () =>
      createSvg([
        { tag: 'line', x1: 12, y1: 19, x2: 12, y2: 5 },
        { tag: 'polyline', points: '5 12 12 5 19 12' }
      ], 16),
    info: () =>
      createSvg([
        { tag: 'circle', cx: 12, cy: 12, r: 10 },
        { tag: 'line', x1: 12, y1: 16, x2: 12, y2: 12 },
        { tag: 'line', x1: 12, y1: 8, x2: 12.01, y2: 8 }
      ], 15),
    copy: () =>
      createSvg([
        { tag: 'rect', x: 9, y: 9, width: 13, height: 13, rx: 2, ry: 2 },
        { tag: 'path', d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }
      ], 13),
    check: () =>
      createSvg([{ tag: 'polyline', points: '20 6 9 17 4 12' }], 13),
    regen: () =>
      createSvg([
        { tag: 'polyline', points: '23 4 23 10 17 10' },
        { tag: 'path', d: 'M20.49 15a9 9 0 1 1-2.12-9.36L23 10' }
      ], 13),
    play: () =>
      createSvg([{ tag: 'polygon', points: '6 4 20 12 6 20 6 4' }], 11)
  };

  function el(tag, className = '', text = '', parent = null) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }

  function formatTimestamp(seconds) {
    const t = Math.max(0, Math.floor(seconds));
    return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60]
      .slice(t >= 3600 ? 0 : 1)
      .map((n) => String(n).padStart(2, '0'))
      .join(':');
  }

  /**
   * Safety net for responses where Gemini emits bare LaTeX commands (e.g. \frac{a}{b},
   * \lim_{x\to 0}, \sqrt{x}, \to) outside $...$ delimiters. Skips already-delimited math.
   */
  function readBalancedGroup(src, idx) {
    if (src[idx] !== '{') return idx;
    let depth = 0;
    for (let i = idx; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') {
        depth--;
        if (depth === 0) return i + 1;
      }
    }
    return src.length;
  }

  const LATEX_CMD_RE = /^(?:frac|dfrac|tfrac|sqrt|lim|int|iint|iiint|oint|sum|prod|det|adj|rank|tr|dim|ker|sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|sinh|cosh|tanh|ln|log|exp|max|min|sup|inf|to|rightarrow|leftarrow|Rightarrow|Leftrightarrow|infty|alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|vartheta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|varphi|chi|psi|omega|Gamma|Delta|Theta|Lambda|Xi|Pi|Sigma|Upsilon|Phi|Psi|Omega|pm|mp|times|cdot|div|leq|le|geq|ge|neq|ne|approx|equiv|propto|in|notin|subset|subseteq|supset|supseteq|cup|cap|forall|exists|partial|nabla|vec|hat|bar|tilde|overline|underline|mathbf|boldsymbol|mathbb|mathcal|text|mathrm|operatorname|left|right|begin|end|matrix|pmatrix|bmatrix|vmatrix|quad|qquad)$/;

  function readBalancedParens(src, idx) {
    if (src[idx] !== '(') return idx;
    let depth = 0;
    for (let i = idx; i < src.length; i++) {
      if (src[i] === '(') depth++;
      else if (src[i] === ')') {
        depth--;
        if (depth === 0) return i + 1;
      }
    }
    return idx;
  }

  function wrapBareLatex(text) {
    const src = String(text || '');
    if (!src.includes('\\')) return src;

    // Skip already-delimited math AND inline code spans so ordinary code is untouched.
    const skipRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$|`[^`]+`)/g;
    let out = '';
    let last = 0;
    let m;

    const processPlain = (chunk) => {
      if (!chunk.includes('\\')) return chunk;
      let res = '';
      let i = 0;
      while (i < chunk.length) {
        if (chunk[i] === '\\' && /[a-zA-Z]/.test(chunk[i + 1] || '')) {
          let end = i + 1;
          while (end < chunk.length && /[a-zA-Z]/.test(chunk[end])) end++;
          const cmd = chunk.slice(i + 1, end);

          if (LATEX_CMD_RE.test(cmd)) {
            let exprEnd = end;
            let safety = 0;

            while (exprEnd < chunk.length && safety < 24) {
              safety++;
              const wsMatch = chunk.slice(exprEnd).match(/^\s*/);
              const wsLen = wsMatch ? wsMatch[0].length : 0;
              const pos = exprEnd + wsLen;
              const nextChar = chunk[pos];
              if (!nextChar) break;

              // Balanced {...} argument
              if (nextChar === '{') {
                exprEnd = readBalancedGroup(chunk, pos);
                continue;
              }
              // Optional [...] argument (e.g. \sqrt[3]{x})
              if (nextChar === '[') {
                const closeBr = chunk.indexOf(']', pos);
                if (closeBr >= 0) {
                  exprEnd = closeBr + 1;
                  continue;
                }
                break;
              }
              // Parenthesized math argument e.g. \det(A), \operatorname{adj}(A)
              if (nextChar === '(') {
                const closeParen = readBalancedParens(chunk, pos);
                if (closeParen > pos) {
                  exprEnd = closeParen;
                  continue;
                }
                break;
              }
              // Subscript / superscript e.g. _0, _{x \to 0}, ^2, ^{n+1}
              if ((nextChar === '_' || nextChar === '^') && pos + 1 < chunk.length) {
                const argIdx = pos + 1;
                if (chunk[argIdx] === '{') {
                  exprEnd = readBalancedGroup(chunk, argIdx);
                } else {
                  exprEnd = argIdx + 1;
                }
                continue;
              }
              // LaTeX spacing escapes like \, \; \!
              if (nextChar === '\\' && /^\\[,;:! ]/.test(chunk.slice(pos))) {
                exprEnd = pos + 2;
                continue;
              }
              // Chained LaTeX command e.g. \lim_{x \to 0}\frac{\sin x}{x}, \det(A) \neq 0
              if (nextChar === '\\' && /[a-zA-Z]/.test(chunk[pos + 1] || '')) {
                let cEnd = pos + 1;
                while (cEnd < chunk.length && /[a-zA-Z]/.test(chunk[cEnd])) cEnd++;
                const nextCmd = chunk.slice(pos + 1, cEnd);
                if (LATEX_CMD_RE.test(nextCmd)) {
                  exprEnd = cEnd;
                  continue;
                }
                break;
              }
              // Relations & binary operators followed by a short math operand (e.g. = 1, = 0, + x^2)
              if (/[=<>+\-*/]/.test(nextChar)) {
                const rhsMatch = chunk.slice(pos + 1).match(/^\s*(?:\\?[a-zA-Z0-9]+(?:\s*[\^_]\s*(?:\{[^}]*\}|[a-zA-Z0-9]))*|\\[a-zA-Z]+)/);
                if (rhsMatch && rhsMatch[0].trim()) {
                  // Make sure we don't swallow a regular English word after a hyphen
                  const tok = rhsMatch[0].trim();
                  if (!/^[a-zA-Z]{2,}$/.test(tok) || /^d[xyztuvr]$/.test(tok)) {
                    exprEnd = pos + 1 + rhsMatch[0].length;
                    continue;
                  }
                }
                break;
              }
              // Single math variable/number token or differential (e.g. x^2, 0, dx, dy, dt)
              const varMatch = chunk.slice(pos).match(/^(?:[0-9]+(?:\.[0-9]+)?|d[xyztuvr]\b|[a-zA-Z](?=[\s_^\\=<>+\-*/(),;:.]|$))/);
              if (varMatch && wsLen > 0) {
                exprEnd = pos + varMatch[0].length;
                continue;
              }
              // Differential directly attached after \, e.g. \,dx
              const diffMatch = chunk.slice(pos).match(/^d[xyztuvr]\b/);
              if (diffMatch) {
                exprEnd = pos + diffMatch[0].length;
                continue;
              }
              break;
            }

            const wrapped = chunk.slice(i, exprEnd).replace(/[,:;.\s]+$/, '');
            const trailing = chunk.slice(i + wrapped.length, exprEnd);
            res += '$' + wrapped.trim() + '$' + trailing;
            i = exprEnd;
            continue;
          }
        }
        res += chunk[i];
        i++;
      }
      return res;
    };

    while ((m = skipRe.exec(src)) !== null) {
      out += processPlain(src.slice(last, m.index));
      out += m[0];
      last = skipRe.lastIndex;
    }
    out += processPlain(src.slice(last));
    return out;
  }

  function renderMathInto(parent, rawTex, isDisplay) {
    const tex = String(rawTex || '').trim();
    if (!tex) return;
    const holder = document.createElement(isDisplay ? 'div' : 'span');
    holder.className = isDisplay ? 'boo-math-display' : 'boo-math-inline';
    holder.textContent = isDisplay ? `$$${tex}$$` : `$${tex}$`;
    parent.appendChild(holder);

    const applySvg = (svgNode) => {
      if (svgNode && holder.parentNode) {
        holder.replaceWith(svgNode);
      }
    };

    const renderWith = (mj) => {
      if (!mj) return;
      try {
        if (typeof mj.tex2svg === 'function') {
          const node = mj.tex2svg(tex, { display: Boolean(isDisplay) });
          if (node) {
            applySvg(node);
            return;
          }
        }
        if (typeof mj.tex2svgPromise === 'function') {
          mj.tex2svgPromise(tex, { display: Boolean(isDisplay) })
            .then(applySvg)
            .catch(() => {});
        }
      } catch {
        holder.className = 'boo-math-fallback';
      }
    };

    if (window.MathJax && typeof window.MathJax.tex2svg === 'function') {
      renderWith(window.MathJax);
      return;
    }

    if (window.LazyNotesDeps && typeof window.LazyNotesDeps.ensureMathJaxReady === 'function') {
      window.LazyNotesDeps.ensureMathJaxReady()
        .then(renderWith)
        .catch(() => {
          holder.className = 'boo-math-fallback';
        });
    }
  }

  function appendEquationBox(parent, rawFormula) {
    const box = el('div', 'boo-equation-box', '', parent);
    const cleaned = String(rawFormula || '').trim();
    if (!cleaned) return;
    const unwrapped = cleaned
      .replace(/^\$\$([\s\S]*)\$\$$/, '$1')
      .replace(/^\\\[([\s\S]*)\\\]$/, '$1')
      .replace(/^\$([\s\S]*)\$$/, '$1')
      .replace(/^\\\(([\s\S]*)\\\)$/, '$1')
      .trim();
    renderMathInto(box, unwrapped, true);
  }

  /**
   * Append inline formatted text safely (supports **bold**, `code`,
   * and MathJax equations $...$, $$...$$, \(...\), \[...\] via tex2svg).
   */
  function appendInlineFormatted(parent, rawText) {
    const text = wrapBareLatex(rawText);
    const tokenRe = /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)[^$\n]+?(?<!\s)\$|\*\*[^*]+\*\*|`[^`]+`)/g;
    let last = 0;
    let match;
    while ((match = tokenRe.exec(text)) !== null) {
      if (match.index > last) {
        parent.appendChild(document.createTextNode(text.slice(last, match.index)));
      }
      const token = match[0];
      if (token.startsWith('$$') && token.endsWith('$$') && token.length > 4) {
        appendEquationBox(parent, token.slice(2, -2));
      } else if (token.startsWith('\\[') && token.endsWith('\\]') && token.length > 4) {
        appendEquationBox(parent, token.slice(2, -2));
      } else if (token.startsWith('\\(') && token.endsWith('\\)') && token.length > 4) {
        renderMathInto(parent, token.slice(2, -2), false);
      } else if (token.startsWith('$') && token.endsWith('$') && token.length > 2) {
        renderMathInto(parent, token.slice(1, -1), false);
      } else if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
        el('strong', '', token.slice(2, -2), parent);
      } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
        el('code', '', token.slice(1, -1), parent);
      } else {
        parent.appendChild(document.createTextNode(token));
      }
      last = tokenRe.lastIndex;
    }
    if (last < text.length) {
      parent.appendChild(document.createTextNode(text.slice(last)));
    }
  }

  /**
   * Secure DOM-only Markdown renderer (zero innerHTML).
   * Handles headings, bold, inline code, bullet lists, numbered lists, and paragraphs.
   */
  function renderFormattedText(container, rawText) {
    const lines = String(rawText || '').replace(/\r\n/g, '\n').split('\n');
    let activeList = null;
    let activeListType = '';
    let paraLines = [];
    let inCodeBlock = false;
    let codeLang = '';
    let codeLines = [];

    function flushParagraph() {
      if (!paraLines.length) return;
      const p = el('p', '', '', container);
      appendInlineFormatted(p, paraLines.join(' '));
      paraLines = [];
    }

    function flushList() {
      activeList = null;
      activeListType = '';
    }

    function flushCodeBlock() {
      if (!codeLines.length) {
        inCodeBlock = false;
        codeLang = '';
        return;
      }
      const wrap = el('div', 'boo-code-block', '', container);
      const head = el('div', 'boo-code-head', '', wrap);
      el('span', 'boo-code-lang', codeLang || 'code', head);
      const codeText = codeLines.join('\n');
      const copyCodeBtn = el('button', 'boo-code-copy', 'Copy', head);
      copyCodeBtn.type = 'button';
      copyCodeBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(codeText);
          copyCodeBtn.textContent = 'Copied';
          setTimeout(() => { copyCodeBtn.textContent = 'Copy'; }, 1400);
        } catch {
          copyCodeBtn.textContent = 'Error';
        }
      });
      const pre = el('pre', 'boo-code-pre', '', wrap);
      el('code', '', codeText, pre);
      inCodeBlock = false;
      codeLang = '';
      codeLines = [];
    }

    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      const fenceMatch = trimmed.match(/^```([a-zA-Z0-9_+-]*)$/);
      if (fenceMatch) {
        if (inCodeBlock) {
          flushCodeBlock();
        } else {
          flushParagraph();
          flushList();
          inCodeBlock = true;
          codeLang = fenceMatch[1] || '';
          codeLines = [];
        }
        continue;
      }

      if (inCodeBlock) {
        codeLines.push(rawLine);
        continue;
      }

      const line = trimmed;
      if (!line) {
        flushParagraph();
        flushList();
        continue;
      }

      const headingMatch = line.match(/^(#{1,3})\s+(.+)$/);
      if (headingMatch) {
        flushParagraph();
        flushList();
        const tag = headingMatch[1].length <= 2 ? 'h3' : 'h4';
        const h = el(tag, '', '', container);
        appendInlineFormatted(h, headingMatch[2]);
        continue;
      }

      const bulletMatch = line.match(/^[-*•]\s+(.+)$/);
      if (bulletMatch) {
        flushParagraph();
        if (activeListType !== 'ul') {
          activeList = el('ul', '', '', container);
          activeListType = 'ul';
        }
        const li = el('li', '', '', activeList);
        appendInlineFormatted(li, bulletMatch[1]);
        continue;
      }

      const numMatch = line.match(/^\d+[.)]\s+(.+)$/);
      if (numMatch) {
        flushParagraph();
        if (activeListType !== 'ol') {
          activeList = el('ol', '', '', container);
          activeListType = 'ol';
        }
        const li = el('li', '', '', activeList);
        appendInlineFormatted(li, numMatch[1]);
        continue;
      }

      flushList();
      paraLines.push(line);
    }

    flushParagraph();
    flushList();
    if (inCodeBlock) flushCodeBlock();
  }

  window.mountLazyBoo = function mountLazyBoo({ root, notebook, noteId, seek }) {
    const auth = window.LazyNotesAuth;
    const owner = auth?.getSnapshot().user?.id;
    if (!owner) return () => {};

    const splitLayout = root.closest('.notes-split-layout') || document.querySelector('.notes-split-layout');
    const isMobileViewport = () => window.matchMedia('(max-width: 1024px)').matches;

    async function send(body, signal) {
      const client = window.LazyNotesBackend.getClient();
      const {
        data: { session }
      } = await client.auth.getSession();
      if (signal.aborted || session?.user?.id !== owner) throw { status: 401 };
      const { data, error } = await client.functions.invoke('ask-lazy-boo', {
        body,
        signal,
        headers: { Authorization: 'Bearer ' + session.access_token }
      });
      if (error) {
        const ctx = error.context;
        let payload = null;
        if (ctx && typeof ctx.json === 'function') {
          try {
            payload = await ctx.json();
          } catch {
            payload = null;
          }
        }
        const headerRetry =
          ctx && ctx.headers && typeof ctx.headers.get === 'function'
            ? Number.parseInt(ctx.headers.get('retry-after') || '', 10)
            : NaN;
        throw {
          status: ctx?.status,
          code: payload?.code || '',
          limitType: payload?.limitType || '',
          retryAfterSeconds:
            typeof payload?.retryAfterSeconds === 'number' && Number.isFinite(payload.retryAfterSeconds)
              ? payload.retryAfterSeconds
              : Number.isFinite(headerRetry) && headerRetry > 0
                ? headerRetry
                : null,
          windowResetAt: typeof payload?.windowResetAt === 'string' ? payload.windowResetAt : '',
          quota: payload?.quota || null
        };
      }
      return data;
    }

    // ---------- Launcher Button ----------
    const openBtn = el('button', 'btn btn-primary btn-xs', '✦ Ask Lazy Boo', root);
    openBtn.type = 'button';
    openBtn.title = 'Open Ask Lazy Boo — or highlight any text in your notes';
    openBtn.setAttribute('aria-expanded', 'false');
    openBtn.setAttribute('aria-controls', 'ask-lazy-boo-panel');

    // ---------- Subtle Notebook Discoverability Tip ----------
    const nbTip = el('div', 'boo-nb-tip no-print');
    nbTip.setAttribute('role', 'note');
    const nbTipIcon = el('span', 'boo-nb-tip-icon', '', nbTip);
    nbTipIcon.appendChild(
      createSvg([
        { tag: 'path', d: 'M12 20h9' },
        { tag: 'path', d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }
      ], 13)
    );
    el('span', 'boo-nb-tip-text', 'Highlight any text in your notes to ask Lazy Boo', nbTip);
    const nbTipClose = el('button', 'boo-nb-tip-close', '', nbTip);
    nbTipClose.type = 'button';
    nbTipClose.title = 'Dismiss tip';
    nbTipClose.setAttribute('aria-label', 'Dismiss tip');
    nbTipClose.appendChild(ICONS.close());
    nbTipClose.addEventListener('click', () => {
      nbTip.hidden = true;
    });
    if (notebook) {
      const progressTrack = notebook.querySelector('.nb-progress-track');
      if (progressTrack && progressTrack.nextSibling) {
        notebook.insertBefore(nbTip, progressTrack.nextSibling);
      } else {
        notebook.insertBefore(nbTip, notebook.firstChild);
      }
    }

    // ---------- Mobile Slide-In Backdrop (desktop stays completely unblurred) ----------
    const mobileBackdrop = el('div', 'boo-mobile-backdrop no-print', '', document.body);
    mobileBackdrop.hidden = true;

    // ---------- Right-Side Panel ----------
    const panel = el('aside', 'boo-panel no-print');
    panel.id = 'ask-lazy-boo-panel';
    panel.setAttribute('aria-label', 'Ask Lazy Boo study assistant');
    panel.hidden = true;

    // Header
    const header = el('header', 'boo-header', '', panel);
    const brand = el('div', 'boo-header-brand', '', header);
    const mascotWrap = el('div', 'boo-mascot-wrap', '', brand);
    const mascotImg = el('img', 'boo-mascot', '', mascotWrap);
    mascotImg.src = 'assets/images/boo-detective.png';
    mascotImg.alt = 'Lazy Boo mascot';
    mascotImg.width = 32;
    mascotImg.height = 32;
    mascotImg.decoding = 'async';

    const headerCopy = el('div', 'boo-header-copy', '', brand);
    el('span', 'boo-header-title', 'Ask Lazy Boo', headerCopy);
    const headerSub = el('span', 'boo-header-subtitle', 'Your AI study companion', headerCopy);

    const headerActions = el('div', 'boo-header-actions', '', header);

    const expandBtn = el('button', 'boo-icon-btn boo-icon-btn--expand', '', headerActions);
    expandBtn.type = 'button';
    expandBtn.title = 'Expand chat width';
    expandBtn.setAttribute('aria-label', 'Expand chat width');
    expandBtn.setAttribute('aria-pressed', 'false');
    expandBtn.appendChild(ICONS.expand());

    const clearBtn = el('button', 'boo-icon-btn', '', headerActions);
    clearBtn.type = 'button';
    clearBtn.title = 'Clear conversation';
    clearBtn.setAttribute('aria-label', 'Clear conversation');
    clearBtn.appendChild(ICONS.clear());

    const closeBtn = el('button', 'boo-icon-btn', '', headerActions);
    closeBtn.type = 'button';
    closeBtn.title = 'Close panel (keeps chat)';
    closeBtn.setAttribute('aria-label', 'Close Ask Lazy Boo panel');
    closeBtn.appendChild(ICONS.close());

    // Log area
    const log = el('div', 'boo-log', '', panel);
    log.setAttribute('role', 'log');
    log.setAttribute('aria-live', 'polite');

    // Empty state + suggested questions
    const emptyState = el('div', 'boo-empty', '', log);
    const emptyMascot = el('img', 'boo-empty-mascot', '', emptyState);
    emptyMascot.src = 'assets/images/boo-detective.png';
    emptyMascot.alt = '';
    emptyMascot.width = 68;
    emptyMascot.height = 68;
    emptyMascot.decoding = 'async';
    el('h3', 'boo-empty-title', 'What shall we study today?', emptyState);
    el(
      'p',
      'boo-empty-desc',
      'Ask me anything about this lecture.',
      emptyState
    );
    const suggestionsEl = el('div', 'boo-suggestions', '', emptyState);
    const emptyTip = el('p', 'boo-empty-tip', '', emptyState);
    emptyTip.appendChild(
      createSvg([
        { tag: 'path', d: 'M12 20h9' },
        { tag: 'path', d: 'M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z' }
      ], 12)
    );
    emptyTip.appendChild(document.createTextNode('Tip: Highlight any text in your notes to ask about it'));

    // Composer
    const composerWrap = el('div', 'boo-composer-wrap', '', panel);

    // Privacy popover
    const privacyPopover = el('div', 'boo-privacy-popover', '', composerWrap);
    privacyPopover.id = 'boo-privacy-popover';
    privacyPopover.setAttribute('role', 'region');
    privacyPopover.setAttribute('aria-label', 'Privacy information');
    privacyPopover.hidden = true;
    el('strong', '', 'Privacy & Sources', privacyPopover);
    el(
      'span',
      '',
      'Gemini receives your question, selected text, prior turn, and relevant note excerpts or captions. Transcript mode requests captions through Supadata. Conversation stays in page memory and clears when you leave this notebook.',
      privacyPopover
    );

    // Mode row (Segmented Notes | Transcript + optional quota + privacy info)
    const modeRow = el('div', 'boo-mode-row', '', composerWrap);
    const segmented = el('div', 'boo-segmented', '', modeRow);
    segmented.setAttribute('role', 'radiogroup');
    segmented.setAttribute('aria-label', 'Answer source');

    const notesSegBtn = el('button', 'boo-seg-btn is-active', 'Notes', segmented);
    notesSegBtn.type = 'button';
    notesSegBtn.setAttribute('role', 'radio');
    notesSegBtn.setAttribute('aria-checked', 'true');

    const transcriptSegBtn = el('button', 'boo-seg-btn', 'Transcript', segmented);
    transcriptSegBtn.type = 'button';
    transcriptSegBtn.setAttribute('role', 'radio');
    transcriptSegBtn.setAttribute('aria-checked', 'false');

    const modeRight = el('div', 'boo-mode-right', '', modeRow);
    const quotaBadge = el('span', 'boo-quota-badge', '', modeRight);
    quotaBadge.hidden = true;

    const infoBtn = el('button', 'boo-icon-btn', '', modeRight);
    infoBtn.type = 'button';
    infoBtn.title = 'Privacy & source info';
    infoBtn.setAttribute('aria-label', 'Privacy and source information');
    infoBtn.setAttribute('aria-expanded', 'false');
    infoBtn.setAttribute('aria-controls', 'boo-privacy-popover');
    infoBtn.appendChild(ICONS.info());

    const modeHint = el(
      'p',
      'boo-mode-hint',
      'Transcript mode requires an extra caption lookup per question.',
      composerWrap
    );
    modeHint.hidden = true;

    // Selected passage quote chip
    const quote = el('div', 'boo-quote', '', composerWrap);
    quote.hidden = true;
    const quoteText = el('span', 'boo-quote-text', '', quote);
    const quoteRemoveBtn = el('button', 'boo-quote-remove', '', quote);
    quoteRemoveBtn.type = 'button';
    quoteRemoveBtn.title = 'Remove selected passage';
    quoteRemoveBtn.setAttribute('aria-label', 'Remove selected passage');
    quoteRemoveBtn.appendChild(ICONS.close());

    // Error/status line
    const statusEl = el('p', 'boo-status', '', composerWrap);
    statusEl.setAttribute('role', 'status');

    // Input form
    const form = el('form', 'boo-form', '', composerWrap);
    const input = el('textarea', 'boo-input', '', form);
    input.id = 'ask-boo-input';
    input.name = 'question';
    input.rows = 1;
    input.maxLength = 800;
    input.placeholder = 'Ask about this lecture…';
    input.setAttribute('aria-label', 'Ask Lazy Boo a question');

    const sendBtn = el('button', 'boo-send-btn', '', form);
    sendBtn.type = 'submit';
    sendBtn.title = 'Send question';
    sendBtn.setAttribute('aria-label', 'Send question');
    sendBtn.disabled = true;
    sendBtn.appendChild(ICONS.send());

    // Subtle quota indicator + individual usage info icon below the chatbot input
    const quotaRow = el('div', 'boo-quota-row', '', composerWrap);
    const quotaFooter = el('span', 'boo-quota-footer', '', quotaRow);
    quotaFooter.hidden = true;
    const quotaInfoBtn = el('button', 'boo-quota-info-btn', '', quotaRow);
    quotaInfoBtn.type = 'button';
    quotaInfoBtn.title = 'Chat limits: 5/min and 20/day (separate from note generation). Resets daily at midnight UTC.';
    quotaInfoBtn.setAttribute('aria-label', 'Chat usage limits: 5 questions per minute and 20 questions per day');
    quotaInfoBtn.appendChild(ICONS.info());
    quotaInfoBtn.addEventListener('click', () => {
      setPrivacyOpen(privacyPopover.hidden);
    });

    // Floating scroll-to-bottom button (shown only when scrolled up)
    const scrollBottomBtn = el('button', 'boo-scroll-bottom-btn', '', panel);
    scrollBottomBtn.type = 'button';
    scrollBottomBtn.title = 'Scroll to latest message';
    scrollBottomBtn.setAttribute('aria-label', 'Scroll to latest message');
    scrollBottomBtn.hidden = true;
    scrollBottomBtn.appendChild(
      createSvg([
        { tag: 'line', x1: 12, y1: 5, x2: 12, y2: 19 },
        { tag: 'polyline', points: '19 12 12 19 5 12' }
      ], 14)
    );
    scrollBottomBtn.addEventListener('click', () => {
      scrollToBottomIfAppropriate(true);
    });

    // Draggable vertical divider for desktop split-screen resizing
    const resizer = el('div', 'boo-resizer no-print', '', null);
    resizer.setAttribute('role', 'separator');
    resizer.setAttribute('aria-orientation', 'vertical');
    resizer.setAttribute('aria-label', 'Resize notes and Ask Lazy Boo panels');
    resizer.setAttribute('aria-valuemin', '28');
    resizer.setAttribute('aria-valuemax', '58');
    resizer.setAttribute('aria-valuenow', '35');
    resizer.tabIndex = 0;
    resizer.hidden = true;

    // Floating Smart Text-Selection Toolbar
    const selToolbar = el('div', 'boo-sel-toolbar no-print', '', document.body);
    selToolbar.setAttribute('role', 'toolbar');
    selToolbar.setAttribute('aria-label', 'Ask Lazy Boo about selected text');
    selToolbar.hidden = true;
    let pendingSelectionText = '';

    for (const act of SELECTION_ACTIONS) {
      const btn = el('button', 'boo-sel-btn', act.label, selToolbar);
      btn.type = 'button';
      btn.addEventListener('mousedown', (e) => {
        // Keep text selection alive until click fires
        e.preventDefault();
      });
      btn.addEventListener('click', () => {
        if (!pendingSelectionText) return;
        selected = pendingSelectionText.slice(0, 600);
        quoteText.textContent = selected;
        quote.hidden = false;
        selToolbar.hidden = true;
        if (!isOpen) {
          setOpen(true);
        }
        if (act.prompt) {
          input.value = act.prompt;
          autoGrowInput();
        }
        updateSendDisabled();
        window.requestAnimationFrame(() => {
          input.focus({ preventScroll: true });
        });
      });
    }

    // Mount resizer + panel right into the split layout on desktop (or body fallback)
    if (splitLayout) {
      splitLayout.appendChild(resizer);
      splitLayout.appendChild(panel);
    } else {
      document.body.appendChild(panel);
    }

    // ---------- Session State (in memory only) ----------
    let isOpen = false;
    let isExpanded = false;
    let chatWidthPct = 35;
    let prevSidebarCollapsed = null;
    let useTranscript = false;
    let selected = '';
    let previousQuestion = '';
    let previousAnswer = '';
    let historyTurns = [];
    let pending = null;
    let thinkingNode = null;
    let messageCount = 0;
    let cooldownUntil = 0;
    let cooldownTimer = null;
    let cooldownLabel = '';

    function formatLocalResetTime(iso) {
      if (!iso) return '';
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return '';
      try {
        return new Intl.DateTimeFormat(undefined, {
          hour: 'numeric',
          minute: '2-digit',
          month: 'short',
          day: 'numeric'
        }).format(d);
      } catch {
        return d.toLocaleString();
      }
    }

    function stopCooldown() {
      if (cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
      }
      cooldownUntil = 0;
      cooldownLabel = '';
    }

    function isInCooldown() {
      return cooldownUntil > Date.now();
    }

    function startCooldown(seconds, messagePrefix) {
      stopCooldown();
      const secs = Math.max(1, Math.ceil(Number(seconds) || 1));
      cooldownUntil = Date.now() + secs * 1000;
      cooldownLabel = messagePrefix;

      const tick = () => {
        const left = Math.ceil((cooldownUntil - Date.now()) / 1000);
        if (left <= 0) {
          stopCooldown();
          statusEl.textContent = '';
          updateSendDisabled();
          return;
        }
        statusEl.textContent = `${cooldownLabel} You can ask again in ${left} ${left === 1 ? 'second' : 'seconds'}.`;
        updateSendDisabled();
      };

      tick();
      cooldownTimer = setInterval(tick, 1000);
    }

    function autoGrowInput() {
      input.style.height = 'auto';
      const next = Math.min(132, Math.max(26, input.scrollHeight));
      input.style.height = `${next}px`;
    }

    function updateSendDisabled() {
      sendBtn.disabled = Boolean(pending) || isInCooldown() || (!input.value.trim() && !selected);
    }

    function isNearBottom() {
      return log.scrollHeight - log.scrollTop - log.clientHeight < 96;
    }

    function updateScrollBottomVisibility() {
      scrollBottomBtn.hidden = isNearBottom() || messageCount === 0;
    }

    log.addEventListener('scroll', updateScrollBottomVisibility, { passive: true });

    function scrollToBottomIfAppropriate(force = false) {
      if (force || isNearBottom()) {
        window.requestAnimationFrame(() => {
          log.scrollTop = log.scrollHeight;
          updateScrollBottomVisibility();
        });
      }
    }

    function setSourceMode(transcriptMode) {
      useTranscript = Boolean(transcriptMode);
      notesSegBtn.classList.toggle('is-active', !useTranscript);
      notesSegBtn.setAttribute('aria-checked', String(!useTranscript));
      transcriptSegBtn.classList.toggle('is-active', useTranscript);
      transcriptSegBtn.setAttribute('aria-checked', String(useTranscript));
      modeHint.hidden = !useTranscript;
      headerSub.textContent = useTranscript ? 'Using video captions' : 'Your AI study companion';
    }

    function clearSelection() {
      selected = '';
      quoteText.textContent = '';
      quote.hidden = true;
      openBtn.textContent = '✦ Ask Lazy Boo';
      updateSendDisabled();
    }

    function setPrivacyOpen(next) {
      privacyPopover.hidden = !next;
      infoBtn.setAttribute('aria-expanded', String(next));
    }

    function applyChatWidth(pct) {
      const clamped = Math.min(58, Math.max(28, Math.round(pct)));
      chatWidthPct = clamped;
      if (splitLayout) {
        splitLayout.style.setProperty('--boo-chat-width', `${clamped}%`);
      }
      resizer.setAttribute('aria-valuenow', String(clamped));
    }

    function setOpen(next) {
      const prevScroll = notebook ? notebook.scrollTop : 0;
      const workspaceBody = document.querySelector('.workspace-body');
      isOpen = Boolean(next);
      panel.hidden = !isOpen;
      resizer.hidden = !isOpen;
      openBtn.setAttribute('aria-expanded', String(isOpen));

      if (splitLayout) {
        splitLayout.classList.toggle('is-boo-open', isOpen);
        splitLayout.classList.toggle('is-boo-expanded', isOpen && isExpanded);
        if (isOpen) applyChatWidth(isExpanded ? 56 : chatWidthPct);
      }

      // Auto-collapse main navigation sidebar on compact desktop screens to give notes & chat breathing room
      if (!isMobileViewport() && workspaceBody) {
        if (isOpen && window.innerWidth <= 1480) {
          if (prevSidebarCollapsed === null) {
            prevSidebarCollapsed = workspaceBody.classList.contains('is-sidebar-collapsed');
          }
          workspaceBody.classList.add('is-sidebar-collapsed');
        } else if (!isOpen && prevSidebarCollapsed !== null) {
          workspaceBody.classList.toggle('is-sidebar-collapsed', prevSidebarCollapsed);
          prevSidebarCollapsed = null;
        }
      }

      if (isOpen) {
        window.requestAnimationFrame(() => {
          panel.classList.add('is-open');
          if (notebook) notebook.scrollTop = prevScroll;
          if (isMobileViewport()) {
            mobileBackdrop.hidden = false;
            window.requestAnimationFrame(() => mobileBackdrop.classList.add('is-open'));
          }
          input.focus({ preventScroll: true });
          scrollToBottomIfAppropriate(true);
        });
      } else {
        panel.classList.remove('is-open');
        setPrivacyOpen(false);
        selToolbar.hidden = true;
        mobileBackdrop.classList.remove('is-open');
        mobileBackdrop.hidden = true;
        window.requestAnimationFrame(() => {
          if (notebook) notebook.scrollTop = prevScroll;
        });
      }
    }

    function setExpanded(next) {
      const prevScroll = notebook ? notebook.scrollTop : 0;
      isExpanded = Boolean(next);
      if (splitLayout) {
        splitLayout.classList.toggle('is-boo-expanded', isOpen && isExpanded);
      }
      applyChatWidth(isExpanded ? 56 : 35);
      expandBtn.setAttribute('aria-pressed', String(isExpanded));
      expandBtn.title = isExpanded ? 'Return to split view' : 'Expand chat';
      expandBtn.setAttribute('aria-label', isExpanded ? 'Return to split view' : 'Expand chat');
      expandBtn.replaceChildren(isExpanded ? ICONS.collapse() : ICONS.expand());
      window.requestAnimationFrame(() => {
        if (notebook) notebook.scrollTop = prevScroll;
      });
    }

    // ---------- Draggable Divider Resize ----------
    let isDragging = false;
    function onResizerPointerDown(e) {
      if (isMobileViewport() || !splitLayout) return;
      isDragging = true;
      resizer.classList.add('is-dragging');
      splitLayout.classList.add('is-boo-resizing');
      try { resizer.setPointerCapture(e.pointerId); } catch {}
    }
    function onResizerPointerMove(e) {
      if (!isDragging || !splitLayout) return;
      const rect = splitLayout.getBoundingClientRect();
      if (!rect.width) return;
      const rightPct = ((rect.right - e.clientX) / rect.width) * 100;
      applyChatWidth(rightPct);
      isExpanded = rightPct >= 48;
      expandBtn.setAttribute('aria-pressed', String(isExpanded));
      expandBtn.replaceChildren(isExpanded ? ICONS.collapse() : ICONS.expand());
    }
    function onResizerPointerUp(e) {
      if (!isDragging) return;
      isDragging = false;
      resizer.classList.remove('is-dragging');
      if (splitLayout) splitLayout.classList.remove('is-boo-resizing');
      try { resizer.releasePointerCapture(e.pointerId); } catch {}
    }
    resizer.addEventListener('pointerdown', onResizerPointerDown);
    resizer.addEventListener('pointermove', onResizerPointerMove);
    resizer.addEventListener('pointerup', onResizerPointerUp);
    resizer.addEventListener('pointercancel', onResizerPointerUp);
    resizer.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        applyChatWidth(chatWidthPct + 2);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        applyChatWidth(chatWidthPct - 2);
      }
    });

    function showThinking() {
      if (thinkingNode) return;
      thinkingNode = el('div', 'boo-thinking', '', log);
      const dots = el('div', 'boo-dots', '', thinkingNode);
      el('span', '', '', dots);
      el('span', '', '', dots);
      el('span', '', '', dots);
      el(
        'span',
        '',
        useTranscript ? 'Searching video captions…' : 'Lazy Boo is thinking…',
        thinkingNode
      );
      panel.classList.add('is-thinking');
      scrollToBottomIfAppropriate(false);
    }

    function hideThinking() {
      panel.classList.remove('is-thinking');
      if (thinkingNode) {
        thinkingNode.remove();
        thinkingNode = null;
      }
    }

    function clearConversation() {
      if (pending) {
        pending.abort();
        pending = null;
      }
      hideThinking();
      Array.from(log.children).forEach((child) => {
        if (child !== emptyState) child.remove();
      });
      emptyState.hidden = false;
      messageCount = 0;
      previousQuestion = '';
      previousAnswer = '';
      historyTurns = [];
      statusEl.textContent = '';
      updateScrollBottomVisibility();
      setPrivacyOpen(false);
      clearSelection();
      updateSendDisabled();
    }

    function renderQuotaIfProvided(response) {
      const remainingToday =
        typeof response?.quota?.remainingToday === 'number'
          ? response.quota.remainingToday
          : typeof response?.remaining === 'number'
            ? response.remaining
            : typeof response?.quota?.remaining === 'number'
              ? response.quota.remaining
              : null;
      const dailyLimit =
        typeof response?.quota?.dailyLimit === 'number' && response.quota.dailyLimit > 0
          ? Math.floor(response.quota.dailyLimit)
          : 20;
      if (remainingToday !== null && Number.isFinite(remainingToday) && remainingToday >= 0) {
        const cleanRem = Math.floor(remainingToday);
        quotaFooter.textContent = `Questions left today: ${cleanRem}/${dailyLimit}`;
        quotaFooter.hidden = false;
        quotaBadge.hidden = true;
      }
    }

    async function askQuestion({ question, selectionSnapshot, transcriptSnapshot, prevQ, prevA, appendUser = true }) {
      if (!question || pending || isInCooldown()) return;

      const shouldAutoScroll = isNearBottom() || messageCount === 0;
      pending = new AbortController();
      const { signal } = pending;

      statusEl.textContent = '';
      emptyState.hidden = true;
      notesSegBtn.disabled = true;
      transcriptSegBtn.disabled = true;
      input.disabled = true;
      updateSendDisabled();

      if (appendUser) {
        const userBubble = el('div', 'boo-msg-user', '', log);
        appendInlineFormatted(userBubble, question);
        messageCount += 1;
        if (shouldAutoScroll) scrollToBottomIfAppropriate(true);
      }

      showThinking();

      try {
        const response = await send(
          {
            noteId,
            question,
            selection: selectionSnapshot,
            previousQuestion: prevQ,
            previousAnswer: prevA,
            history: historyTurns.slice(-3),
            transcript: transcriptSnapshot
          },
          signal
        );
        if (signal.aborted) return;
        if (!response?.answer && !(Array.isArray(response?.questions) && response.questions.length > 0)) {
          throw new Error('EMPTY');
        }

        hideThinking();
        renderQuotaIfProvided(response);

        const reply = el('article', 'boo-msg-ai', '', log);
        const metaRow = el('div', 'boo-msg-meta', '', reply);
        const aiHead = el('div', 'boo-ai-avatar-row', '', metaRow);
        const aiAvatar = el('img', 'boo-ai-avatar', '', aiHead);
        aiAvatar.src = 'assets/images/boo-detective.png';
        aiAvatar.alt = '';
        aiAvatar.width = 22;
        aiAvatar.height = 22;
        aiAvatar.decoding = 'async';
        el('span', 'boo-ai-name', 'Lazy Boo', aiHead);
        el(
          'span',
          'boo-source-badge',
          transcriptSnapshot ? 'Video captions' : 'Saved notes',
          metaRow
        );

        const bodyWrap = el('div', 'boo-msg-body', '', reply);
        const structuredQuestions = Array.isArray(response.questions) ? response.questions : [];
        if (response.answer) {
          renderFormattedText(bodyWrap, response.answer);
        }

        const copyParts = [];
        if (response.answer) copyParts.push(response.answer);

        if (structuredQuestions.length > 0) {
          const qList = el('div', 'boo-q-list', '', bodyWrap);
          const cardNodes = [];

          structuredQuestions.forEach((q, idx) => {
            if (!q || typeof q.question !== 'string' || !q.question.trim()) return;
            const qNum = Number.isSafeInteger(q.number) && q.number > 0 ? q.number : idx + 1;
            const card = el('section', 'boo-q-card', '', qList);
            card.setAttribute('aria-label', `Question ${qNum}`);
            cardNodes.push(card);

            copyParts.push(`Q${qNum}. ${q.question}`);
            if (Array.isArray(q.options)) {
              q.options.forEach((opt, oi) => copyParts.push(`${String.fromCharCode(65 + oi)}. ${opt}`));
            }
            if (q.answer) copyParts.push(`Answer: ${q.answer}`);

            // Header: Question number, type, difficulty, topic
            const qHeader = el('div', 'boo-q-header', '', card);
            el('span', 'boo-q-num', `Q${qNum}`, qHeader);
            if (q.type) el('span', 'boo-q-badge', q.type, qHeader);
            if (q.difficulty) {
              const diff = el('span', 'boo-q-badge boo-q-diff', q.difficulty, qHeader);
              diff.setAttribute('data-level', String(q.difficulty).toLowerCase());
            }
            if (q.topic) el('span', 'boo-q-badge', q.topic, qHeader);

            // Main question (bold)
            const qText = el('div', 'boo-q-text', '', card);
            appendInlineFormatted(qText, q.question);

            // Given information
            if (Array.isArray(q.given) && q.given.length > 0) {
              const givenSec = el('div', 'boo-q-section', '', card);
              el('span', 'boo-q-label', 'Given', givenSec);
              const ul = el('ul', 'boo-q-list-items', '', givenSec);
              for (const g of q.given) {
                const li = el('li', '', '', ul);
                appendInlineFormatted(li, g);
              }
            }

            // Formulas (highlighted equation boxes)
            if (Array.isArray(q.formulas) && q.formulas.length > 0) {
              const fWrap = el('div', 'boo-q-section', '', card);
              el('span', 'boo-q-label', 'Formulas', fWrap);
              for (const f of q.formulas) {
                appendEquationBox(fWrap, f);
              }
            }

            // MCQ options (clickable to pre-fill student's attempt + rendered math preview!)
            let pickedOptionText = '';
            const optButtons = [];
            let pickedPreviewWrap = null;
            let pickedPreviewContent = null;
            const updatePickedPreview = (rawVal) => {
              if (!pickedPreviewWrap || !pickedPreviewContent) return;
              const val = String(rawVal || '').trim();
              if (!val) {
                pickedPreviewWrap.hidden = true;
                pickedPreviewContent.replaceChildren();
                return;
              }
              pickedPreviewWrap.hidden = false;
              pickedPreviewContent.replaceChildren();
              appendInlineFormatted(pickedPreviewContent, val);
            };

            if (Array.isArray(q.options) && q.options.length > 0) {
              const optList = el('ul', 'boo-q-options', '', card);
              q.options.forEach((opt, oi) => {
                const li = el('li', '', '', optList);
                const optBtn = el('button', 'boo-q-option boo-q-option-btn', '', li);
                optBtn.type = 'button';
                const keyLabel = String.fromCharCode(65 + oi) + '.';
                el('span', 'boo-q-opt-key', keyLabel, optBtn);
                const optSpan = el('span', '', '', optBtn);
                appendInlineFormatted(optSpan, opt);
                optButtons.push(optBtn);

                optBtn.addEventListener('click', () => {
                  optButtons.forEach((b) => b.classList.remove('is-picked'));
                  optBtn.classList.add('is-picked');
                  pickedOptionText = `${keyLabel} ${opt}`;
                  if (attemptInput) {
                    attemptInput.value = pickedOptionText;
                    updatePickedPreview(pickedOptionText);
                  }
                });
              });
            }

            // Sub-questions
            if (Array.isArray(q.subQuestions) && q.subQuestions.length > 0) {
              const subSec = el('div', 'boo-q-section', '', card);
              el('span', 'boo-q-label', 'Sub-questions', subSec);
              const ol = el('ol', 'boo-q-list-items', '', subSec);
              for (const sq of q.subQuestions) {
                const li = el('li', '', '', ol);
                appendInlineFormatted(li, sq);
              }
            }

            // Rendered Selected Answer Preview (native <input> cannot render MathJax SVG)
            pickedPreviewWrap = el('div', 'boo-picked-preview', '', card);
            pickedPreviewWrap.hidden = true;
            el('span', 'boo-q-label', 'Selected Answer Preview', pickedPreviewWrap);
            pickedPreviewContent = el('div', 'boo-picked-preview-body', '', pickedPreviewWrap);

            // Inline student attempt form right inside the chat question card
            const attemptForm = el('form', 'boo-q-attempt', '', card);
            const attemptInput = el('input', 'boo-q-attempt-input', '', attemptForm);
            attemptInput.type = 'text';
            attemptInput.name = `attempt-q-${qNum}`;
            attemptInput.maxLength = 600;
            attemptInput.placeholder = 'Type your answer attempt…';
            attemptInput.setAttribute('aria-label', `Your answer attempt for question ${qNum}`);
            attemptInput.addEventListener('input', () => {
              const raw = attemptInput.value.trim();
              if (raw && (raw.includes('\\') || raw.includes('$'))) {
                updatePickedPreview(raw);
              } else if (!raw) {
                optButtons.forEach((b) => b.classList.remove('is-picked'));
                pickedOptionText = '';
                updatePickedPreview('');
              }
            });
            const checkBtn = el('button', 'boo-q-btn boo-q-btn--primary', 'Check', attemptForm);
            checkBtn.type = 'submit';

            attemptForm.addEventListener('submit', (ev) => {
              ev.preventDefault();
              const rawAttempt = (attemptInput.value || pickedOptionText || '').trim();
              if (!rawAttempt || pending) return;
              attemptInput.value = '';
              updatePickedPreview('');
              void askQuestion({
                question: `My answer to Q${qNum}: ${rawAttempt}`.slice(0, 800),
                selectionSnapshot: '',
                transcriptSnapshot,
                prevQ: q.question.slice(0, 800),
                prevA: `Asked ${q.type || 'practice'} question Q${qNum}: ${q.question}`.slice(0, 1200),
                appendUser: true
              });
            });

            // Interactive controls
            const controls = el('div', 'boo-q-controls', '', card);
            const hasAnswer = Boolean(q.answer || q.solutionSteps || q.explanation);

            let answerPanel = null;
            if (hasAnswer) {
              const ansBtn = el('button', 'boo-q-btn boo-q-btn--primary', 'Reveal Answer', controls);
              ansBtn.type = 'button';
              ansBtn.setAttribute('aria-expanded', 'false');

              answerPanel = el('div', 'boo-collapsible', '', card);
              const inner = el('div', 'boo-collapsible-inner', '', answerPanel);
              const box = el('div', 'boo-answer-box', '', inner);
              el('span', 'boo-q-label', 'Answer', box);

              const steps = q.solutionSteps && typeof q.solutionSteps === 'object' ? q.solutionSteps : null;
              if (steps) {
                const stepDefs = [
                  ['Given', steps.given, false],
                  ['Formula', steps.formula, true],
                  ['Substitution', steps.substitution, false],
                  ['Calculation', steps.calculation, false]
                ];
                for (const [label, val, isFormula] of stepDefs) {
                  if (!val) continue;
                  const block = el('div', 'boo-step-block', '', box);
                  el('span', 'boo-q-label', label, block);
                  if (isFormula) {
                    appendEquationBox(block, val);
                  } else {
                    const p = el('div', '', '', block);
                    appendInlineFormatted(p, val);
                  }
                }
                if (steps.finalAnswer) {
                  const finalBox = el('div', 'boo-final-answer', '', box);
                  el('span', 'boo-q-label', 'Final Answer', finalBox);
                  const fv = el('div', '', '', finalBox);
                  appendInlineFormatted(fv, steps.finalAnswer);
                }
              }

              if (q.answer) {
                const ansText = el('div', '', '', box);
                renderFormattedText(ansText, q.answer);
              }

              if (q.explanation) {
                const expBlock = el('div', 'boo-step-block', '', box);
                el('span', 'boo-q-label', 'Explanation', expBlock);
                const expText = el('div', '', '', expBlock);
                renderFormattedText(expText, q.explanation);
              }

              ansBtn.addEventListener('click', () => {
                const open = !answerPanel.classList.contains('is-open');
                answerPanel.classList.toggle('is-open', open);
                ansBtn.setAttribute('aria-expanded', String(open));
                ansBtn.textContent = open ? 'Hide Answer' : 'Reveal Answer';
              });
            }

            if (q.hint) {
              const hintBtn = el('button', 'boo-q-btn', 'Show Hint', controls);
              hintBtn.type = 'button';
              hintBtn.setAttribute('aria-expanded', 'false');

              const hintPanel = el('div', 'boo-collapsible', '', card);
              const hInner = el('div', 'boo-collapsible-inner', '', hintPanel);
              const hBox = el('div', 'boo-hint-box', '', hInner);
              el('span', 'boo-q-label', 'Hint', hBox);
              const hText = el('div', '', '', hBox);
              appendInlineFormatted(hText, q.hint);

              hintBtn.addEventListener('click', () => {
                const open = !hintPanel.classList.contains('is-open');
                hintPanel.classList.toggle('is-open', open);
                hintBtn.setAttribute('aria-expanded', String(open));
                hintBtn.textContent = open ? 'Hide Hint' : 'Show Hint';
              });
            } else {
              const reqHintBtn = el('button', 'boo-q-btn', 'Show Hint', controls);
              reqHintBtn.type = 'button';
              reqHintBtn.addEventListener('click', () => {
                if (pending) return;
                void askQuestion({
                  question: `Give a short hint (without revealing the final answer) for: ${q.question}`.slice(0, 800),
                  selectionSnapshot: '',
                  transcriptSnapshot,
                  prevQ: question,
                  prevA: '',
                  appendUser: true
                });
              });
            }

            const nextBtn = el('button', 'boo-q-btn', 'Next Question', controls);
            nextBtn.type = 'button';
            nextBtn.addEventListener('click', () => {
              const nextCard = cardNodes[idx + 1];
              if (nextCard) {
                nextCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                nextCard.classList.add('is-highlight');
                setTimeout(() => nextCard.classList.remove('is-highlight'), 900);
                return;
              }
              if (pending) return;
              const topicHint = q.topic ? ` on ${q.topic}` : '';
              const typeHint = q.type ? ` (${q.type})` : '';
              void askQuestion({
                question: `Give me another practice question${typeHint}${topicHint}`.slice(0, 800),
                selectionSnapshot: '',
                transcriptSnapshot,
                prevQ: question,
                prevA: '',
                appendUser: true
              });
            });
          });
        }

        const copyPayload = copyParts.join('\n\n') || response.answer;

        if (Array.isArray(response.times) && response.times.length > 0) {
          const tsRow = el('div', 'boo-timestamps', '', reply);
          for (const t of response.times) {
            if (Number.isSafeInteger(t) && t >= 0) {
              const tsBtn = el('button', 'boo-ts-btn', '', tsRow);
              tsBtn.type = 'button';
              tsBtn.appendChild(ICONS.play());
              tsBtn.appendChild(document.createTextNode(formatTimestamp(t)));
              tsBtn.addEventListener('click', () => {
                if (isMobileViewport()) setOpen(false);
                if (typeof seek === 'function') seek(t);
              });
            }
          }
        }

        if (Array.isArray(response.evidence) && response.evidence.length > 0) {
          const details = el('details', 'boo-evidence', '', reply);
          el('summary', '', 'View source excerpts', details);
          for (const excerpt of response.evidence) {
            el('p', 'boo-evidence-item', excerpt, details);
          }
        }

        const actions = el('div', 'boo-msg-actions', '', reply);
        const copyBtn = el('button', 'boo-action-btn', '', actions);
        copyBtn.type = 'button';
        copyBtn.title = 'Copy response';
        copyBtn.setAttribute('aria-label', 'Copy response');
        copyBtn.appendChild(ICONS.copy());
        copyBtn.appendChild(document.createTextNode('Copy'));
        copyBtn.addEventListener('click', async () => {
          try {
            await navigator.clipboard.writeText(copyPayload);
            copyBtn.replaceChildren(ICONS.check(), document.createTextNode('Copied'));
            setTimeout(() => {
              copyBtn.replaceChildren(ICONS.copy(), document.createTextNode('Copy'));
            }, 1600);
          } catch {
            statusEl.textContent = 'Clipboard blocked — select text to copy manually.';
          }
        });

        const regenBtn = el('button', 'boo-action-btn', '', actions);
        regenBtn.type = 'button';
        regenBtn.title = 'Regenerate response';
        regenBtn.setAttribute('aria-label', 'Regenerate response');
        regenBtn.appendChild(ICONS.regen());
        regenBtn.appendChild(document.createTextNode('Regenerate'));
        regenBtn.addEventListener('click', () => {
          if (pending) return;
          void askQuestion({
            question,
            selectionSnapshot,
            transcriptSnapshot,
            prevQ,
            prevA,
            appendUser: false
          });
        });

        if (response.followUp) {
          const followBtn = el('button', 'boo-followup-btn', '', reply);
          followBtn.type = 'button';
          appendInlineFormatted(followBtn, response.followUp);
          followBtn.addEventListener('click', () => {
            input.value = response.followUp;
            autoGrowInput();
            updateSendDisabled();
            input.focus();
          });
        }

        if (structuredQuestions.length > 0 && structuredQuestions[0]?.question) {
          previousQuestion = structuredQuestions[0].question.slice(0, 800);
          previousAnswer = `Asked ${structuredQuestions[0].type || 'practice'} question: ${structuredQuestions[0].question}`.slice(0, 1200);
        } else {
          previousQuestion = question;
          previousAnswer = (response.answer || '').slice(0, 1200);
        }
        historyTurns.push({
          question: question.slice(0, 400),
          answer: (structuredQuestions[0]?.question
            ? `Asked Q${structuredQuestions[0].number || 1}: ${structuredQuestions[0].question}`
            : (response.answer || '')).slice(0, 600)
        });
        if (historyTurns.length > 3) historyTurns = historyTurns.slice(-3);
        if (appendUser) {
          input.value = '';
          autoGrowInput();
          clearSelection();
        }
        statusEl.textContent = '';
        if (shouldAutoScroll) scrollToBottomIfAppropriate(true);
      } catch (err) {
        hideThinking();
        if (err?.quota) renderQuotaIfProvided(err);
        if (err?.status === 422) {
          statusEl.textContent = 'No usable captions or notes found. Try switching between Notes and Transcript.';
        } else if (err?.status === 429) {
          const limitType = err.limitType || '';
          const retrySecs =
            typeof err.retryAfterSeconds === 'number' && err.retryAfterSeconds > 0
              ? err.retryAfterSeconds
              : null;
          if (limitType === 'user_minute' || err.code === 'CHAT_LIMIT_MINUTE') {
            startCooldown(retrySecs || 60, 'Give Lazy Boo a little break!');
          } else if (limitType === 'notes_crypto' || err.code === 'NOTES_CRYPTO_RATE_LIMIT') {
            startCooldown(retrySecs || 30, 'Your notes are temporarily busy.');
          } else if (limitType === 'user_day' || err.code === 'CHAT_LIMIT_DAY') {
            const resetLabel = formatLocalResetTime(err.windowResetAt);
            statusEl.textContent = resetLabel
              ? `You’ve used all 20 questions today. Your questions reset at ${resetLabel}.`
              : 'You’ve used all 20 questions today. Your questions reset at midnight UTC.';
          } else if (limitType === 'global_day' || err.code === 'GLOBAL_CHAT_LIMIT') {
            statusEl.textContent = 'Lazy Boo is currently handling too many questions. Please try again later.';
          } else if (retrySecs && retrySecs <= 120) {
            startCooldown(retrySecs, 'Give Lazy Boo a little break!');
          } else {
            statusEl.textContent = 'Lazy Boo is currently handling too many questions. Please try again later.';
          }
        } else if (err?.status === 401) {
          statusEl.textContent = 'Please sign in again to continue chatting.';
        } else {
          statusEl.textContent = 'Couldn’t answer right now. Your question is still here — try again.';
        }
      } finally {
        pending = null;
        notesSegBtn.disabled = false;
        transcriptSegBtn.disabled = false;
        input.disabled = false;
        updateSendDisabled();
        if (isOpen) input.focus({ preventScroll: true });
      }
    }

    // ---------- 2x2 Welcome Suggestion Cards ----------
    for (const item of SUGGESTIONS) {
      const chip = el('button', 'boo-chip', '', suggestionsEl);
      chip.type = 'button';
      const iconSpan = el('span', 'boo-chip-icon', '', chip);
      iconSpan.appendChild(item.icon());
      el('span', 'boo-chip-label', item.label, chip);
      chip.addEventListener('click', () => {
        input.value = item.prompt;
        autoGrowInput();
        updateSendDisabled();
        input.focus();
      });
    }

    // ---------- Floating Smart Text-Selection Toolbar ----------
    function positionSelectionToolbar(range) {
      const rect = range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return;
      selToolbar.hidden = false;
      const tbRect = selToolbar.getBoundingClientRect();
      const left = Math.min(
        window.innerWidth - tbRect.width - 12,
        Math.max(12, rect.left + rect.width / 2 - tbRect.width / 2)
      );
      const topAbove = rect.top - tbRect.height - 10;
      const top = topAbove >= 10 ? topAbove : Math.min(window.innerHeight - tbRect.height - 12, rect.bottom + 10);
      selToolbar.style.left = `${Math.round(left)}px`;
      selToolbar.style.top = `${Math.round(top)}px`;
    }

    function captureSelection() {
      const sel = document.getSelection();
      const text = sel?.toString().trim();
      if (!text || !sel.rangeCount) {
        selToolbar.hidden = true;
        return;
      }
      if (!notebook.contains(sel.anchorNode) || !notebook.contains(sel.focusNode)) {
        selToolbar.hidden = true;
        return;
      }
      pendingSelectionText = text.slice(0, 600);
      nbTip.hidden = true;
      positionSelectionToolbar(sel.getRangeAt(0));
      if (!isOpen) {
        openBtn.textContent = '✦ Ask about selection';
      }
    }

    notebook.addEventListener('mouseup', captureSelection);
    notebook.addEventListener('keyup', captureSelection);
    notebook.addEventListener('touchend', captureSelection);

    // ---------- Event Listeners ----------
    openBtn.addEventListener('click', () => setOpen(!isOpen));
    closeBtn.addEventListener('click', () => setOpen(false));
    mobileBackdrop.addEventListener('click', () => setOpen(false));
    expandBtn.addEventListener('click', () => setExpanded(!isExpanded));
    clearBtn.addEventListener('click', clearConversation);
    quoteRemoveBtn.addEventListener('click', clearSelection);

    notesSegBtn.addEventListener('click', () => setSourceMode(false));
    transcriptSegBtn.addEventListener('click', () => setSourceMode(true));

    infoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setPrivacyOpen(privacyPopover.hidden);
    });

    document.addEventListener('click', onDocumentClick);
    function onDocumentClick(e) {
      if (!privacyPopover.hidden && !privacyPopover.contains(e.target) && !infoBtn.contains(e.target)) {
        setPrivacyOpen(false);
      }
      if (!selToolbar.hidden && !selToolbar.contains(e.target) && !notebook.contains(e.target)) {
        selToolbar.hidden = true;
      }
    }

    document.addEventListener('keydown', onKeyDown);
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (!privacyPopover.hidden) {
          setPrivacyOpen(false);
          infoBtn.focus();
        } else if (isOpen && isMobileViewport()) {
          setOpen(false);
          openBtn.focus();
        }
      }
    }

    input.addEventListener('input', () => {
      if (!isInCooldown() && statusEl.textContent) {
        statusEl.textContent = '';
      }
      autoGrowInput();
      updateSendDisabled();
    });

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        if (!sendBtn.disabled) form.requestSubmit();
      }
    });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const rawQuestion = input.value.trim();
      const question = rawQuestion || (selected ? 'Explain this selected passage.' : '');
      if (!question || pending) return;
      void askQuestion({
        question,
        selectionSnapshot: selected,
        transcriptSnapshot: useTranscript,
        prevQ: previousQuestion,
        prevA: previousAnswer,
        appendUser: true
      });
    });

    // Clear conversation immediately on logout or account switch
    const unsubscribe = auth.subscribe((snapshot) => {
      if (snapshot.user?.id !== owner || !snapshot.isAuthenticated) {
        dispose();
      }
    });

    function dispose() {
      stopCooldown();
      pending?.abort();
      pending = null;
      unsubscribe();
      notebook.removeEventListener('mouseup', captureSelection);
      notebook.removeEventListener('keyup', captureSelection);
      notebook.removeEventListener('touchend', captureSelection);
      document.removeEventListener('click', onDocumentClick);
      document.removeEventListener('keydown', onKeyDown);
      if (splitLayout) {
        splitLayout.classList.remove('is-boo-open', 'is-boo-expanded', 'is-boo-resizing');
        splitLayout.style.removeProperty('--boo-chat-width');
      }
      if (prevSidebarCollapsed !== null) {
        const workspaceBody = document.querySelector('.workspace-body');
        if (workspaceBody) workspaceBody.classList.toggle('is-sidebar-collapsed', prevSidebarCollapsed);
        prevSidebarCollapsed = null;
      }
      resizer.remove();
      selToolbar.remove();
      nbTip.remove();
      panel.remove();
      mobileBackdrop.remove();
      openBtn.remove();
      previousQuestion = '';
      previousAnswer = '';
      historyTurns = [];
      selected = '';
    }

    return dispose;
  };
})();
