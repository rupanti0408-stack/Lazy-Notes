/**
 * Lazy Notes — Student Notebook & Human Math Formula Formatter
 *
 * Converts raw text / ASCII math / LaTeX snippets into clean, human-written
 * mathematical notation (stacked fractions, ×, ÷, −, ≤, ≥, ≠, ±, √, superscripts,
 * subscripts, Greek symbols) and highlights formulas & key lead-in terms.
 *
 * Security: Strictly uses `document.createElement` and `textContent` (zero `innerHTML`).
 */

(() => {
  'use strict';

  const GREEK_MAP = {
    alpha: 'α',
    beta: 'β',
    gamma: 'γ',
    delta: 'δ',
    Delta: 'Δ',
    epsilon: 'ε',
    theta: 'θ',
    Theta: 'Θ',
    lambda: 'λ',
    Lambda: 'Λ',
    mu: 'μ',
    pi: 'π',
    Pi: 'Π',
    rho: 'ρ',
    sigma: 'σ',
    Sigma: 'Σ',
    tau: 'τ',
    phi: 'φ',
    Phi: 'Φ',
    omega: 'ω',
    Omega: 'Ω',
    infty: '∞',
    infinity: '∞'
  };

  /**
   * Normalizes LaTeX commands and ASCII math operators into clean human symbols,
   * while preserving structural markers like \frac{a}{b}, \sqrt{x}, ^{...}, _{...}
   * for DOM rendering.
   */
  function normalizeMathOperators(raw) {
    let s = String(raw || '');

    // Recover LaTeX commands corrupted when JSON.parse consumed \f, \t, \b, \r
    s = s.replace(/\x0Crac(?=\s*\{)/g, '\\frac');
    s = s.replace(/(?<![A-Za-z\\])rac(?=\s*\{)/g, '\\frac');
    s = s.replace(/\x09frac(?=\s*\{)/g, '\\tfrac');
    s = s.replace(/\x09imes\b/g, '\\times');
    s = s.replace(/\x09heta\b/g, '\\theta');
    s = s.replace(/\x08eta\b/g, '\\beta');
    s = s.replace(/\x0Dho\b/g, '\\rho');

    // Strip wrapping LaTeX delimiters
    s = s.replace(/\$\$([\s\S]*?)\$\$/g, '$1');
    s = s.replace(/\\\[([\s\S]*?)\\\]/g, '$1');
    s = s.replace(/\\\(([\s\S]*?)\\\)/g, '$1');
    s = s.replace(/\$([^$\n]+?)\$/g, '$1');

    // Clean LaTeX wrappers like \text{...}, \mathrm{...}, \left, \right
    s = s.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, '$1');
    s = s.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '');

    // Operators
    s = s.replace(/\\times\b/g, ' × ');
    s = s.replace(/\\cdot\b/g, ' · ');
    s = s.replace(/\\div\b/g, ' ÷ ');
    s = s.replace(/\\pm\b/g, ' ± ');
    s = s.replace(/\\mp\b/g, ' ∓ ');
    s = s.replace(/\\leq?\b/g, ' ≤ ');
    s = s.replace(/\\geq?\b/g, ' ≥ ');
    s = s.replace(/\\neq?\b/g, ' ≠ ');
    s = s.replace(/\\approx\b/g, ' ≈ ');
    s = s.replace(/\\equiv\b/g, ' ≡ ');
    s = s.replace(/\\propto\b/g, ' ∝ ');
    s = s.replace(/\\to\b|\\rightarrow\b/g, ' → ');
    s = s.replace(/\\Rightarrow\b/g, ' ⇒ ');
    s = s.replace(/\\Leftrightarrow\b/g, ' ⇔ ');
    s = s.replace(/\\sum\b/g, '∑');
    s = s.replace(/\\prod\b/g, '∏');
    s = s.replace(/\\int\b/g, '∫');
    s = s.replace(/\\partial\b/g, '∂');
    s = s.replace(/\\nabla\b/g, '∇');

    // Unescape double-escaped LaTeX command names (e.g. \\frac -> \frac, \\mu -> \mu)
    s = s.replace(
      /\\\\(?=(?:(?:d|t)?frac|sqrt|times|cdot|div|pm|mp|leq?|geq?|neq?|approx|equiv|propto|to|rightarrow|Rightarrow|Leftrightarrow|sum|prod|int|partial|nabla|left|right|text|mathrm|mathbf|mathit|operatorname|alpha|beta|gamma|delta|Delta|epsilon|theta|Theta|lambda|Lambda|mu|pi|Pi|rho|sigma|Sigma|tau|phi|Phi|omega|Omega|infty|sin|cos|tan|cot|sec|csc|cosec|log|ln)(?![A-Za-z]))/g,
      '\\'
    );

    // Greek letters (\alpha, \pi, \mu_0, \theta_1, etc.) — use (?![A-Za-z]) so `_` doesn't block matching!
    s = s.replace(/\\([A-Za-z]+)(?![A-Za-z])/g, (match, name) => {
      if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'sqrt') {
        return match;
      }
      return GREEK_MAP[name] || match;
    });

    // ASCII operators in math contexts
    s = s.replace(/<=>/g, ' ⇔ ');
    s = s.replace(/<=/g, ' ≤ ');
    s = s.replace(/>=/g, ' ≥ ');
    s = s.replace(/!=/g, ' ≠ ');
    s = s.replace(/\+\/-/g, ' ± ');
    s = s.replace(/\+-/g, ' ± ');
    s = s.replace(/->/g, ' → ');

    // Replace multiplication '*' between numbers, variables, or parentheses with '×'
    s = s.replace(/([0-9A-Za-z)\]}])\s*\*\s*([0-9A-Za-z(\[{√πθ])/g, '$1 × $2');

    // Replace binary minus '-' between operands with proper minus sign '−'
    s = s.replace(/([0-9A-Za-z)\]}])\s+-\s+([0-9A-Za-z(\[{√])/g, '$1 − $2');

    // Normalize spacing around '=' and operators
    s = s.replace(/\s{2,}/g, ' ').trim();
    return s;
  }

  /**
   * Checks whether a string looks like a standalone mathematical formula or equation.
   */
  function isFormulaLine(text) {
    const trimmed = String(text || '').trim();
    if (!trimmed || trimmed.length > 220) return false;

    if (/^(?:formula|equation|identity|rule|law)\s*:/i.test(trimmed)) return true;
    if (/^\$\$[\s\S]+\$\$$/.test(trimmed) || /^\\\[[\s\S]+\\\]$/.test(trimmed)) return true;
    if (/\\(?:frac|dfrac|tfrac|sqrt|sum|int)\b/.test(trimmed)) return true;

    // Contains an equals/inequality/approx sign with short math-like LHS & RHS
    const eqMatch = trimmed.match(/^([^=<>≈]{1,42})\s*(=|≈|≤|≥|∝|⇔)\s*(.{1,120})$/);
    if (eqMatch) {
      const lhs = eqMatch[1].trim();
      const rhs = eqMatch[3].trim();
      const lhsWords = lhs.split(/\s+/).length;
      const hasMathToken = /[0-9+\-−×÷*/^_()√πθΔΣ]|(?:\b(?:sin|cos|tan|log|ln|lim|max|min|mod)\b)/i.test(
        `${lhs} ${rhs}`
      );
      if (lhsWords <= 5 && hasMathToken) return true;
    }

    return false;
  }

  /**
   * Builds a stacked human-written fraction element: numerator over horizontal bar over denominator.
   */
  function createFractionNode(numText, denText) {
    const wrap = document.createElement('span');
    wrap.className = 'nb-frac';
    wrap.setAttribute('aria-label', `${numText} divided by ${denText}`);

    const num = document.createElement('span');
    num.className = 'nb-frac-num';
    appendMathTokens(num, numText);

    const den = document.createElement('span');
    den.className = 'nb-frac-den';
    appendMathTokens(den, denText);

    wrap.append(num, den);
    return wrap;
  }

  /**
   * Builds a square-root element with crisp radical sign + overline vinculum.
   */
  function createSqrtNode(innerText) {
    const wrap = document.createElement('span');
    wrap.className = 'nb-sqrt';

    const sign = document.createElement('span');
    sign.className = 'nb-sqrt-sign';
    sign.textContent = '√';

    const body = document.createElement('span');
    body.className = 'nb-sqrt-body';
    appendMathTokens(body, innerText);

    wrap.append(sign, body);
    return wrap;
  }

  /**
   * Reads a balanced `{...}` group starting at `openIdx` (must be `{`).
   */
  function readBalancedGroup(str, openIdx) {
    if (str[openIdx] !== '{') return null;
    let depth = 0;
    for (let i = openIdx; i < str.length; i += 1) {
      if (str[i] === '{') depth += 1;
      else if (str[i] === '}') {
        depth -= 1;
        if (depth === 0) {
          return { content: str.slice(openIdx + 1, i), endIdx: i + 1 };
        }
      }
    }
    return null;
  }

  /**
   * Parses a math string into safe DOM nodes with stacked fractions, roots,
   * superscripts, and subscripts — using balanced-brace parsing so nested
   * expressions like `\frac{\mu_{0} I}{2\pi R}` and `\sqrt{\frac{2 K_E}{m}}`
   * never expose raw LaTeX.
   */
  function appendMathTokens(container, rawExpr) {
    const expr = normalizeMathOperators(rawExpr);

    const tokenRe =
      /\\sqrt\s*\(([^()]+)\)|\bsqrt\(([^()]+)\)|\(([^()]{1,32})\)\s*\/\s*\(([^()]{1,32})\)|\(([^()]{1,32})\)\s*\/\s*([A-Za-z0-9πθΔμℓ]+)|([A-Za-z0-9πθΔμℓ]+)\s*\/\s*\(([^()]{1,32})\)|([A-Za-z0-9]{1,8})\s*\/\s*([A-Za-z0-9]{1,8})(?=$|[\s),.;:+\-−×=])|\^([A-Za-z0-9+-]+)|_([A-Za-z0-9]+)/g;

    function appendInlineNonBraced(target, segment) {
      if (!segment) return;
      tokenRe.lastIndex = 0;
      let lastIdx = 0;
      let match;
      while ((match = tokenRe.exec(segment)) !== null) {
        if (match.index > lastIdx) {
          target.appendChild(document.createTextNode(segment.slice(lastIdx, match.index)));
        }
        if (match[1] !== undefined || match[2] !== undefined) {
          target.appendChild(createSqrtNode((match[1] ?? match[2]).trim()));
        } else if (match[3] !== undefined && match[4] !== undefined) {
          target.appendChild(createFractionNode(match[3].trim(), match[4].trim()));
        } else if (match[5] !== undefined && match[6] !== undefined) {
          target.appendChild(createFractionNode(match[5].trim(), match[6].trim()));
        } else if (match[7] !== undefined && match[8] !== undefined) {
          target.appendChild(createFractionNode(match[7].trim(), match[8].trim()));
        } else if (match[9] !== undefined && match[10] !== undefined) {
          const n = match[9];
          const d = match[10];
          const isMathPair =
            /^\d+$/.test(n) ||
            /^\d+$/.test(d) ||
            (n.length <= 2 && d.length <= 2 && !/^(or|if|in|to|at|by|on|of|is|no|go|up)$/i.test(n) && !/^(or|if|in|to|at|by|on|of|is|no|go|up)$/i.test(d));
          if (isMathPair) {
            target.appendChild(createFractionNode(n, d));
          } else {
            target.appendChild(document.createTextNode(match[0]));
          }
        } else if (match[11] !== undefined) {
          const sup = document.createElement('sup');
          sup.className = 'nb-sup';
          sup.textContent = match[11];
          target.appendChild(sup);
        } else if (match[12] !== undefined) {
          const sub = document.createElement('sub');
          sub.className = 'nb-sub';
          sub.textContent = match[12];
          target.appendChild(sub);
        }
        lastIdx = tokenRe.lastIndex;
      }
      if (lastIdx < segment.length) {
        target.appendChild(document.createTextNode(segment.slice(lastIdx)));
      }
    }

    let i = 0;
    let buf = '';
    const flushBuf = () => {
      if (buf) {
        appendInlineNonBraced(container, buf);
        buf = '';
      }
    };

    while (i < expr.length) {
      const rest = expr.slice(i);

      // 1. \frac{num}{den}, \dfrac{num}{den}, \tfrac{num}{den} (supports nested braces + whitespace!)
      const fracCmd = rest.match(/^\\(?:d|t)?frac\s*(?=\{)/);
      if (fracCmd) {
        const num = readBalancedGroup(expr, i + fracCmd[0].length);
        if (num) {
          let p = num.endIdx;
          while (p < expr.length && /\s/.test(expr[p])) p += 1;
          const den = readBalancedGroup(expr, p);
          if (den) {
            flushBuf();
            container.appendChild(createFractionNode(num.content.trim(), den.content.trim()));
            i = den.endIdx;
            continue;
          }
        }
      }

      // 2. \sqrt[n]{body} or \sqrt{body} (supports nested braces + whitespace!)
      const sqrtCmd = rest.match(/^\\sqrt\s*(?:\[([^\]]+)\]\s*)?(?=\{)/);
      if (sqrtCmd) {
        const body = readBalancedGroup(expr, i + sqrtCmd[0].length);
        if (body) {
          flushBuf();
          if (sqrtCmd[1]) {
            const idxSup = document.createElement('sup');
            idxSup.className = 'nb-sup';
            idxSup.textContent = sqrtCmd[1].trim();
            container.appendChild(idxSup);
          }
          container.appendChild(createSqrtNode(body.content.trim()));
          i = body.endIdx;
          continue;
        }
      }

      // 3. Braced superscript ^{...}
      if (expr[i] === '^' && expr[i + 1] === '{') {
        const g = readBalancedGroup(expr, i + 1);
        if (g) {
          flushBuf();
          const sup = document.createElement('sup');
          sup.className = 'nb-sup';
          sup.textContent = g.content.trim();
          container.appendChild(sup);
          i = g.endIdx;
          continue;
        }
      }

      // 4. Braced subscript _{...}
      if (expr[i] === '_' && expr[i + 1] === '{') {
        const g = readBalancedGroup(expr, i + 1);
        if (g) {
          flushBuf();
          const sub = document.createElement('sub');
          sub.className = 'nb-sub';
          sub.textContent = g.content.trim();
          container.appendChild(sub);
          i = g.endIdx;
          continue;
        }
      }

      buf += expr[i];
      i += 1;
    }
    flushBuf();
  }

  /**
   * Renders a highlighted Formula Callout block for standalone formulas/equations.
   */
  function createFormulaBox(rawText) {
    const trimmed = String(rawText || '').trim();
    const labelMatch = trimmed.match(/^(formula|equation|identity|rule|law)\s*:\s*(.+)$/i);
    const badgeLabel = labelMatch ? labelMatch[1].toUpperCase() : 'FORMULA';
    const exprText = labelMatch ? labelMatch[2].trim() : trimmed;

    const box = document.createElement('div');
    box.className = 'nb-formula-box';

    const badge = document.createElement('span');
    badge.className = 'nb-formula-badge';
    badge.textContent = badgeLabel;

    const content = document.createElement('div');
    content.className = 'nb-formula-expr';
    appendMathTokens(content, exprText);

    box.append(badge, content);
    return box;
  }

  /**
   * Renders prose text with inline math highlights ($...$, \(...\), \frac{...}{...},
   * compact inline equations like "F = m * a", and bold lead-in terms like "Time Complexity: ...").
   */
  function appendRichStudyText(container, rawText, options = {}) {
    let text = String(rawText || '');
    if (!text) return;

    // Optional bold lead-in term for student-notebook bullet points (e.g., "Balance Factor: ...")
    if (options.highlightLeadTerm) {
      const leadMatch = text.match(/^([A-Za-z0-9][A-Za-z0-9\s\-()/]{1,44}):\s+(.+)$/);
      if (leadMatch && !/^https?$/i.test(leadMatch[1].trim())) {
        const strong = document.createElement('strong');
        strong.className = 'nb-lead-term';
        strong.textContent = `${leadMatch[1].trim()}: `;
        container.appendChild(strong);
        text = leadMatch[2];
      }
    }

    // Inline math segments: $...$, \(...\), or explicit \frac{...}{...} / \sqrt{...}
    const inlineMathRe =
      /\$([^$\n]+?)\$|\\\((.+?)\\\)|(\\+(?:d|t)?frac\{[^{}]+\}\{[^{}]+\}|\\sqrt\{[^{}]+\})|\b([A-Za-z](?:_[A-Za-z0-9]+)?\s*=\s*[A-Za-z0-9\s+\-−×÷*/^_().,√πθ]{1,42})(?=[.,;)\s]|$)/g;

    let lastIdx = 0;
    let match;

    while ((match = inlineMathRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        const plainSegment = text.slice(lastIdx, match.index);
        appendNormalizedPlainText(container, plainSegment);
      }

      const mathContent = match[1] || match[2] || match[3] || match[4] || '';
      const chip = document.createElement('span');
      chip.className = 'nb-inline-math';
      appendMathTokens(chip, mathContent);
      container.appendChild(chip);

      lastIdx = inlineMathRe.lastIndex;
    }

    if (lastIdx < text.length) {
      appendNormalizedPlainText(container, text.slice(lastIdx));
    }
  }

  /**
   * Renders regular prose while gently upgrading stray ASCII operators like "a * b",
   * "\div", "x^2", "a_1", or "sqrt(x)" into crisp human notation.
   */
  function appendNormalizedPlainText(container, segment) {
    if (!segment) return;
    const hasInlineNotation =
      /\\(?:frac|dfrac|tfrac|sqrt|times|div|pm|leq|geq|neq|approx|pi|theta|alpha|beta|Delta|Sigma)|[0-9A-Za-z)]\s*\*\s*[0-9A-Za-z(]|\^\{?[A-Za-z0-9+-]+\}?|\bsqrt\([^()]+\)|<=|>=|!=|\+-|\+\/-/i.test(
        segment
      );
    if (hasInlineNotation) {
      appendMathTokens(container, segment);
    } else {
      container.appendChild(document.createTextNode(segment));
    }
  }

  window.LazyNotesFormatter = {
    normalizeMathOperators,
    isFormulaLine,
    createFormulaBox,
    appendRichStudyText,
    appendMathTokens
  };
})();
