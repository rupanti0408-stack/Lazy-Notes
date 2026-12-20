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

    // Greek letters (\alpha, \pi, etc.)
    s = s.replace(/\\([A-Za-z]+)\b/g, (match, name) => {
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
   * Parses a math string into safe DOM nodes with stacked fractions, roots,
   * superscripts, and subscripts.
   */
  function appendMathTokens(container, rawExpr) {
    const expr = normalizeMathOperators(rawExpr);

    // Tokenize \frac{a}{b}, \sqrt{x}, sqrt(...), simple fractions like (a+b)/(c+d) or a/b,
    // superscripts ^{...} / ^x, and subscripts _{...} / _x.
    const tokenRe =
      /\\(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}|\\sqrt\{([^{}]+)\}|\bsqrt\(([^()]+)\)|\(([^()]{1,32})\)\s*\/\s*\(([^()]{1,32})\)|\(([^()]{1,32})\)\s*\/\s*([A-Za-z0-9πθΔ]+)|([A-Za-z0-9πθΔ]+)\s*\/\s*\(([^()]{1,32})\)|([A-Za-z0-9]{1,8})\s*\/\s*([A-Za-z0-9]{1,8})(?=$|[\s),.;:+\-−×=])|\^\{([^{}]+)\}|\^([A-Za-z0-9+-]+)|_\{([^{}]+)\}|_([A-Za-z0-9]+)/g;

    let lastIdx = 0;
    let match;

    while ((match = tokenRe.exec(expr)) !== null) {
      if (match.index > lastIdx) {
        container.appendChild(document.createTextNode(expr.slice(lastIdx, match.index)));
      }

      if (match[1] !== undefined && match[2] !== undefined) {
        // \frac{num}{den}
        container.appendChild(createFractionNode(match[1].trim(), match[2].trim()));
      } else if (match[3] !== undefined) {
        // \sqrt{inner}
        container.appendChild(createSqrtNode(match[3].trim()));
      } else if (match[4] !== undefined) {
        // sqrt(inner)
        container.appendChild(createSqrtNode(match[4].trim()));
      } else if (match[5] !== undefined && match[6] !== undefined) {
        // (num)/(den)
        container.appendChild(createFractionNode(match[5].trim(), match[6].trim()));
      } else if (match[7] !== undefined && match[8] !== undefined) {
        // (num)/den
        container.appendChild(createFractionNode(match[7].trim(), match[8].trim()));
      } else if (match[9] !== undefined && match[10] !== undefined) {
        // num/(den)
        container.appendChild(createFractionNode(match[9].trim(), match[10].trim()));
      } else if (match[11] !== undefined && match[12] !== undefined) {
        // Simple a/b fraction — avoid converting prose word pairs like "and/or", "input/output", "min/max"
        const n = match[11];
        const d = match[12];
        const isMathPair =
          /^\d+$/.test(n) ||
          /^\d+$/.test(d) ||
          (n.length <= 2 && d.length <= 2 && !/^(or|if|in|to|at|by|on|of|is|no|go|up)$/i.test(n) && !/^(or|if|in|to|at|by|on|of|is|no|go|up)$/i.test(d));
        if (isMathPair) {
          container.appendChild(createFractionNode(n, d));
        } else {
          container.appendChild(document.createTextNode(match[0]));
        }
      } else if (match[13] !== undefined || match[14] !== undefined) {
        // Superscript
        const sup = document.createElement('sup');
        sup.className = 'nb-sup';
        sup.textContent = match[13] !== undefined ? match[13] : match[14];
        container.appendChild(sup);
      } else if (match[15] !== undefined || match[16] !== undefined) {
        // Subscript
        const sub = document.createElement('sub');
        sub.className = 'nb-sub';
        sub.textContent = match[15] !== undefined ? match[15] : match[16];
        container.appendChild(sub);
      }

      lastIdx = tokenRe.lastIndex;
    }

    if (lastIdx < expr.length) {
      container.appendChild(document.createTextNode(expr.slice(lastIdx)));
    }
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
