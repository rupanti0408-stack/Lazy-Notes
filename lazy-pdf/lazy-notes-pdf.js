
(() => {
  "use strict";

  const NB_COLORS = {
    inkDark: [20, 22, 26],
    inkBody: [45, 52, 64],
    inkMuted: [100, 116, 139],
    ruledLine: [241, 244, 247],
    marginRule: [203, 213, 225],
    formulaBg: [255, 248, 214],
    formulaBorder: [202, 138, 4],
    formulaTitle: [146, 64, 14],
    formulaDivider: [232, 216, 160],
    formulaBadgeBg: [24, 24, 27],
    importantBg: [241, 245, 249],
    importantBorder: [51, 65, 85],
    white: [255, 255, 255],
  };

  const segments =
    typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
      : null;
  function* characters(s) {
    if (!segments) {
      yield* s;
      return;
    }
    for (const part of segments.segment(s)) yield part.segment;
  }
  function cleanName(raw) {
    const base = String(raw ?? "")
      .normalize("NFC")
      .replace(/[\x00-\x1f\x7f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/(?:\.pdf|[\s_–—-]+lazy\s*notes)+$/i, "")
      .replace(/^[. ]+|[. ]+$/g, "");
    let out = "";
    const enc = new TextEncoder();
    for (const c of characters(base)) {
      if (out.length + c.length > 72 || enc.encode(out + c).length > 220) break;
      out += c;
    }
    return out.trim() || "Study Notes";
  }
  function buildStampedFilename(raw) {
    return cleanName(raw) + " - Lazy Notes.pdf";
  }

  const trigCommand =
    /\\(?:sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|sinh|cosh|tanh)\b/g;

  const UNICODE_TO_TEX = {
    "α": "\\alpha ", "β": "\\beta ", "γ": "\\gamma ", "δ": "\\delta ",
    "ε": "\\varepsilon ", "ζ": "\\zeta ", "η": "\\eta ", "θ": "\\theta ",
    "κ": "\\kappa ", "λ": "\\lambda ", "μ": "\\mu ", "ν": "\\nu ",
    "ξ": "\\xi ", "π": "\\pi ", "ρ": "\\rho ", "σ": "\\sigma ",
    "τ": "\\tau ", "φ": "\\phi ", "χ": "\\chi ", "ψ": "\\psi ",
    "ω": "\\omega ", "Γ": "\\Gamma ", "Δ": "\\Delta ", "Θ": "\\Theta ",
    "Λ": "\\Lambda ", "Ξ": "\\Xi ", "Π": "\\Pi ", "Σ": "\\Sigma ",
    "Φ": "\\Phi ", "Ψ": "\\Psi ", "Ω": "\\Omega ",
    "ℓ": "\\ell ", "∥": "\\parallel ", "⊥": "\\perp ",
    "×": "\\times ", "÷": "\\div ", "·": "\\cdot ", "−": "-",
    "±": "\\pm ", "∓": "\\mp ", "≤": "\\leq ", "≥": "\\geq ",
    "≠": "\\neq ", "≈": "\\approx ", "≡": "\\equiv ", "∝": "\\propto ",
    "∞": "\\infty ", "∂": "\\partial ", "∇": "\\nabla ",
    "∫": "\\int ", "∬": "\\iint ", "∮": "\\oint ",
    "∑": "\\sum ", "∏": "\\prod ", "→": "\\rightarrow ",
    "⇒": "\\Rightarrow ", "⇔": "\\Leftrightarrow ",
    "⟹": "\\Longrightarrow ", "⟺": "\\Longleftrightarrow ",
    "°": "^{\\circ}", "⁰": "^{0}", "¹": "^{1}", "²": "^{2}",
    "³": "^{3}", "⁴": "^{4}", "⁵": "^{5}", "⁶": "^{6}",
    "⁷": "^{7}", "⁸": "^{8}", "⁹": "^{9}",
    "₀": "_{0}", "₁": "_{1}", "₂": "_{2}", "₃": "_{3}",
    "₄": "_{4}", "₅": "_{5}", "₆": "_{6}", "₇": "_{7}",
    "₈": "_{8}", "₉": "_{9}",
  };

  const SUB_DIGITS = "₀₁₂₃₄₅₆₇₈₉";
  const SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";
  const SUB_LETTERS = { a: "ₐ", e: "ₑ", i: "ᵢ", j: "ⱼ", k: "ₖ", l: "ₗ", m: "ₘ", n: "ₙ", o: "ₒ", p: "ₚ", r: "ᵣ", s: "ₛ", t: "ₜ", u: "ᵤ", v: "ᵥ", x: "ₓ" };
  function toUnicodeSub(s) {
    let out = "";
    for (const ch of String(s)) {
      if (ch >= "0" && ch <= "9") out += SUB_DIGITS[Number(ch)];
      else if (ch === "+") out += "₊";
      else if (ch === "-") out += "₋";
      else if (SUB_LETTERS[ch]) out += SUB_LETTERS[ch];
      else return "_" + s;
    }
    return out;
  }
  function toUnicodeSup(s) {
    let out = "";
    for (const ch of String(s)) {
      if (ch >= "0" && ch <= "9") out += SUP_DIGITS[Number(ch)];
      else if (ch === "+") out += "⁺";
      else if (ch === "-" || ch === "−") out += "⁻";
      else if (ch === "n") out += "ⁿ";
      else return "^" + s;
    }
    return out;
  }

  /**
   * Formats inline Markdown (**bold**, *italic*) into style runs without
   * ever printing raw markdown asterisks or breaking math expressions like 2 * 3.
   */
  function parseMarkdownRuns(raw) {
    const src = String(raw ?? "");
    const runs = [];
    const re = /\*\*([^*\n]+?)\*\*|\*([^\s*\n](?:[^*\n]*?[^\s*\n])?)\*|__([^_\n]+?)__/g;
    let last = 0;
    let match;
    while ((match = re.exec(src)) !== null) {
      if (match.index > last) {
        runs.push({ text: src.slice(last, match.index), bold: false, italic: false });
      }
      if (match[1] !== undefined || match[3] !== undefined) {
        runs.push({ text: match[1] ?? match[3], bold: true, italic: false });
      } else if (match[2] !== undefined) {
        runs.push({ text: match[2], bold: false, italic: true });
      }
      last = re.lastIndex;
    }
    if (last < src.length) {
      runs.push({ text: src.slice(last), bold: false, italic: false });
    }
    return runs.length ? runs : [{ text: src, bold: false, italic: false }];
  }

  /**
   * Upgrades simple subscripts/superscripts in prose (e.g. μ_0 -> μ₀, m^2 -> m²,
   * 10^-7 -> 10⁻⁷) so definitions and notes read like a printed textbook.
   */
  function formatProseScripts(s) {
    return String(s ?? "")
      .replace(/(?<![A-Za-z])([A-Za-zμΔΦΩσρεθ])_\{([0-9]+|[aeijklmnoprstuvx]+)\}/g, (_, b, sub) => b + toUnicodeSub(sub))
      .replace(/(?<![A-Za-z])([A-Za-zμΔΦΩσρεθ])_([0-9]+)(?![A-Za-z0-9])/g, (_, b, sub) => b + toUnicodeSub(sub))
      .replace(/(?<![A-Za-z])([A-Za-zμΔΦΩσρεθ])_([AEIJKLMNOPRSTUVXaeijklmnoprstuvx])(?![A-Za-z0-9_])/g, (_, b, sub) => b + toUnicodeSub(sub.toLowerCase()))
      .replace(/\b(10|m|s|cm|mm|km|kg|J|N|V|A|T|Hz|C)\^\{?([+-]?\d+)\}?/g, (_, b, sup) => b + toUnicodeSup(sup))
      .replace(/\b([A-Za-z])\*([A-Za-z])\b/g, "$1·$2")
      .replace(/N\/m\^2/g, "N/m²");
  }

  /**
   * Polishes equation LaTeX for textbook-quality MathJax output:
   * - Normalizes Unicode symbols and cosec.
   * - Converts simple ASCII fractions like `(a)/(b)` and `F/l = ...` into `\frac`.
   * - Converts redundant `×` between symbolic variables into clean implicit multiplication,
   *   while keeping `×` in scientific notation (`4π × 10⁻⁷`) and numeric products (`2 × 3`).
   */
  function polishEquationTex(raw) {
    let tex = normalizeForRichPdf(raw)
      .replace(/^\*\*([\s\S]+)\*\*$/, "$1")
      .replace(/^\$\$([\s\S]+)\$\$$/, "$1")
      .replace(/^\$([^$]+)\$$/, "$1")
      .replace(/^\\\[([\s\S]+)\\\]$/, "$1")
      .replace(/^\\\(([\s\S]+)\\\)$/, "$1")
      .trim();

    if (!tex) return "";
    tex = normalizeAngles(tex);

    // Replace raw ASCII `*` between math tokens with `\times ` temporarily so implicit-mul rules handle it uniformly
    tex = tex.replace(/([A-Za-z0-9})\\])\s*\*\s*([A-Za-z0-9({\\])/g, "$1 \\times $2");

    // Convert plain Greek names in equation mode when not already escaped
    tex = tex.replace(
      /(?<![\\a-zA-Z])(alpha|beta|gamma|delta|Delta|epsilon|varepsilon|theta|Theta|lambda|Lambda|mu|pi|Pi|rho|sigma|Sigma|tau|phi|Phi|omega|Omega)(?![a-zA-Z])/g,
      "\\$1",
    );

    // Convert plain trig/log names when followed by space, paren, backslash, or variable
    tex = tex.replace(
      /(?<![\\a-zA-Z])(sin|cos|tan|cot|sec|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|lim)(?=\s|\\|\(|[θ^_]|[A-Za-z]\b)/g,
      "\\$1",
    );

    // Convert balanced parenthesized fraction `(num)/(den)` -> `\frac{num}{den}`
    tex = tex.replace(
      /\(([^()]+)\)\s*\/\s*\(([^()]+)\)/g,
      "\\frac{$1}{$2}",
    );

    // Convert simple variable fraction at LHS or standalone term like `F/l =` or `N/l`
    tex = tex.replace(
      /(?<![A-Za-z\\{])([A-Za-zΔ∂](?:_\{?[A-Za-z0-9]+\}?)?)\s*\/\s*([A-Za-zℓΔ∂](?:_\{?[A-Za-z0-9]+\}?)?)(?=\s*(?:=|≈|≤|≥|≠|∝|$|[,;]))/g,
      (m, n, d) => {
        // Keep common SI unit ratios like m/s, N/m, J/s, T/m upright instead of stacked equations
        if (/^(?:m|s|cm|mm|km|kg|N|J|W|V|A|T|C|Pa|Hz|mol|K|L|g)$/.test(n) && /^(?:m|s|cm|mm|km|kg|N|J|W|V|A|T|C|Pa|Hz|mol|K|L|g)$/.test(d)) {
          return m;
        }
        return `\\frac{${n}}{${d}}`;
      },
    );

    // Remove stray space inserted by UNICODE_TO_TEX before subscripts/superscripts (e.g. `\mu _0` -> `\mu_0`)
    tex = tex.replace(/(\\[a-zA-Z]+)\s+([_^])/g, "$1$2");

    // Wrap trailing SI units (e.g. `m/s`, `m/s^2`, `T·m/A`, `N/m`, `J/s`, `kg·m/s^2`) in \text{...} so MathJax renders them upright!
    tex = tex.replace(
      /(\d|\})\s+((?:(?:k|m|c|µ|μ|n|p|M|G)?(?:m|s|g|N|J|W|V|A|T|C|Pa|Hz|mol|K|Ω|F|H|Wb|eV))(?:(?:\s*\\cdot\s*|\s*·\s*|\/)(?:(?:k|m|c|µ|μ|n|p|M|G)?(?:m|s|g|N|J|W|V|A|T|C|Pa|Hz|mol|K|Ω|F|H|Wb|eV)(?:\^\{?[+-]?\d+\}?)?))*(?:\^\{?[+-]?\d+\}?)?)$/,
      (_, lead, unit) => `${lead} \\,\\mathrm{${unit.replace(/\\cdot/g, "\\cdot ")}}`,
    );

    // Remove redundant `\times` between scalar symbolic variables / Greek / trig functions
    // while strictly preserving:
    //   - scientific notation (`\times 10^`)
    //   - numeric multiplication (`2 \times 3`)
    //   - vector cross products (`\vec{v} \times \vec{B}`, `\hat{i} \times \hat{j}`, `\mathbf{v} \times \mathbf{B}`)
    const implicitMulRe =
      /(?<!\d\s?)(?<!\\(?:vec|hat|mathbf|boldsymbol)\s*\{[^{}]+\})([A-Za-zℓ})]|\\(?:mu|pi|alpha|beta|gamma|delta|Delta|epsilon|varepsilon|theta|omega|Omega|rho|sigma|tau|phi|lambda|ell)(?:_\{?[A-Za-z0-9]+\}?)?)\s*\\times\s*(?!10\b|\d(?:\.\d+)?(?:\s*\\times|\s*$|[),])|\\(?:vec|hat|mathbf|boldsymbol)\b)([A-Za-zℓ(\\])/g;
    for (let pass = 0; pass < 3; pass++) {
      const next = tex.replace(implicitMulRe, "$1 $2");
      if (next === tex) break;
      tex = next;
    }
    // Also remove `2 \times \pi` -> `2\pi`
    tex = tex.replace(/(\d)\s*\\times\s*(\\(?:pi|mu|theta|omega|alpha|beta|lambda|sigma|tau|phi|ell|sin|cos|tan|cosec|sec|cot|log|ln)\b)/g, "$1$2");

    // Preserve explicit `cosec` notation
    tex = tex.replace(/\\(?:csc|cosec)\b/g, "\\operatorname{cosec}");

    // Normalize whitespace inside LaTeX
    tex = tex.replace(/\s{2,}/g, " ").trim();
    return tex;
  }

  function normalizeAngles(expr) {
    // Normalize math Unicode symbols only during math rendering; preserve prose elsewhere.
    let out = String(expr ?? "");
    for (const [sym, tex] of Object.entries(UNICODE_TO_TEX)) {
      if (out.includes(sym)) out = out.split(sym).join(tex);
    }
    return out;
  }

  function normalizeForRichPdf(raw) {
    return (
      String(raw ?? "")
        .replace(/\x0crac(?=\s*\{)/g, "\\frac")
        .replace(/\x09an(?=\s*[(^{])/g, "\\tan")
        // Unescape double-escaped LaTeX command names (leave \\ row breaks inside matrices untouched)
        // Use (?![a-zA-Z]) instead of \b so \int_{0}, \sum_{i=1}, \log_{2} all match!
        .replace(
          /\\\\(?=(?:sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|lim|max|min|theta|pi|alpha|beta|gamma|delta|omega|Omega|sigma|lambda|mu|rho|tau|phi|infty|pm|mp|times|div|cdot|leq|geq|neq|approx|partial|nabla|int|iint|oint|sum|prod|sqrt|frac|dfrac|tfrac|left|right|operatorname|mathrm|mathbf|mathit|text|begin|end)(?![a-zA-Z]))/g,
          "\\",
        )
        .replace(/\\\\([,;:! ])/g, "\\$1")
        .replace(/\x09(imes|heta|au|frac|ext)\b/g, "\\t$1")
        .replace(/\x08eta\b/g, "\\beta")
        // Use cosec in notes, including plain function notation and LaTeX aliases.
        .replace(
          /\\(?:operatorname|mathrm)\s*\{\s*(?:csc|cosec)\s*\}|\\(?:csc|cosec)\b|\b(?:csc|cosec)\b(?=\s*[(θ^\\])/g,
          "\\cosec",
        )
        .replace(/\r\n?/g, "\n")
        .replace(/\t/g, "    ")
        .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "")
    );
  }

  // Balanced-brace recursive fallback so nested LaTeX never prints raw \frac{...}{...}
  function formatMathFallbackRecursive(expr, symbols) {
    let out = "";
    let i = 0;
    while (i < expr.length) {
      const rest = expr.slice(i);

      // \frac{num}{den} / \dfrac / \tfrac
      const fracCmd = rest.match(/^\\(?:d|t)?frac\s*(?=\{)/);
      if (fracCmd) {
        const num = readBalancedBraces(expr, i + fracCmd[0].length);
        if (num) {
          let p = num.endIdx;
          while (p < expr.length && /\s/.test(expr[p])) p++;
          const den = readBalancedBraces(expr, p);
          if (den) {
            const nTxt = formatMathFallbackRecursive(num.content.trim(), symbols);
            const dTxt = formatMathFallbackRecursive(den.content.trim(), symbols);
            out += `(${nTxt}) ÷ (${dTxt})`;
            i = den.endIdx;
            continue;
          }
        }
      }

      // \sqrt[n]{body} or \sqrt{body}
      const sqrtOpt = rest.match(/^\\sqrt\s*\[([^\]]+)\]\s*(?=\{)/);
      if (sqrtOpt) {
        const body = readBalancedBraces(expr, i + sqrtOpt[0].length);
        if (body) {
          out += `${sqrtOpt[1]}√(${formatMathFallbackRecursive(body.content.trim(), symbols)})`;
          i = body.endIdx;
          continue;
        }
      }
      const sqrtCmd = rest.match(/^\\sqrt\s*(?=\{)/);
      if (sqrtCmd) {
        const body = readBalancedBraces(expr, i + sqrtCmd[0].length);
        if (body) {
          out += `√(${formatMathFallbackRecursive(body.content.trim(), symbols)})`;
          i = body.endIdx;
          continue;
        }
      }

      // \operatorname{...}, \mathrm{...}, \text{...}, \mathbf{...}
      const wrapCmd = rest.match(/^\\(?:operatorname|mathrm|text|mathbf|mathit)\s*(?=\{)/);
      if (wrapCmd) {
        const body = readBalancedBraces(expr, i + wrapCmd[0].length);
        if (body) {
          out += formatMathFallbackRecursive(body.content, symbols);
          i = body.endIdx;
          continue;
        }
      }

      // Strip \left and \right sizing directives while preserving delimiters
      const lrCmd = rest.match(/^\\(?:left|right)(?=[()[\]{}|.])/);
      if (lrCmd) {
        i += lrCmd[0].length;
        if (expr[i] === ".") i++;
        continue;
      }

      // Strip thin/medium LaTeX spaces
      const spCmd = rest.match(/^\\[,;:! ]/);
      if (spCmd) {
        out += " ";
        i += 2;
        continue;
      }

      // Unwrap grouped subscripts/superscripts while keeping ^ and _ and clear grouping
      if ((expr[i] === "^" || expr[i] === "_") && expr[i + 1] === "{") {
        const body = readBalancedBraces(expr, i + 1);
        if (body) {
          const inner = formatMathFallbackRecursive(body.content.trim(), symbols);
          const needsParens = expr[i] === "^" && /[+\-−*/ ]/.test(inner) && inner.length > 1;
          out += expr[i] + (needsParens ? `(${inner})` : inner);
          i = body.endIdx;
          continue;
        }
      }

      // Named LaTeX command (use (?![a-zA-Z]) so \int_{0} matches even before underscore!)
      const cmdMatch = rest.match(/^\\([a-zA-Z]+)/);
      if (cmdMatch) {
        const key = cmdMatch[1];
        if (key === "cosec" || key === "csc") out += "cosec";
        else if (trigCommand.test("\\" + key)) out += key;
        else if (Object.hasOwn(symbols, key)) out += symbols[key];
        else out += cmdMatch[0];
        trigCommand.lastIndex = 0;
        i += cmdMatch[0].length;
        continue;
      }

      out += expr[i];
      i++;
    }
    return out;
  }

  // Keep grouping and unfamiliar commands intact in the plain text fallback.
  function formatMathForPdf(raw) {
    const symbols = {
      times: "×", div: "÷", partial: "∂", nabla: "∇",
      int: "∫", iint: "∬", oint: "∮", sum: "∑", prod: "∏",
      pi: "π", alpha: "α", theta: "θ", beta: "β", gamma: "γ",
      delta: "δ", Delta: "Δ", epsilon: "ε", varepsilon: "ε",
      zeta: "ζ", eta: "η", kappa: "κ", lambda: "λ", mu: "μ",
      nu: "ν", xi: "ξ", rho: "ρ", sigma: "σ", Sigma: "Σ",
      tau: "τ", phi: "φ", Phi: "Φ", chi: "χ", psi: "ψ", Psi: "Ψ",
      omega: "ω", Omega: "Ω", infty: "∞",
      leq: "≤", geq: "≥", le: "≤", ge: "≥",
      pm: "±", mp: "∓", neq: "≠", ne: "≠", approx: "≈",
      equiv: "≡", propto: "∝", rightarrow: "→", to: "→",
      Rightarrow: "⇒", Leftrightarrow: "⇔", cdot: "·",
      circ: "°", log: "log", ln: "ln", exp: "exp", lim: "lim",
      sin: "sin", cos: "cos", tan: "tan", cot: "cot", sec: "sec",
      cosec: "cosec", arcsin: "arcsin", arccos: "arccos", arctan: "arctan",
      sinh: "sinh", cosh: "cosh", tanh: "tanh",
    };
    return formatMathFallbackRecursive(normalizeForRichPdf(raw), symbols);
  }
  function readBalancedBraces(str, openIdx) {
    if (str[openIdx] !== "{") return null;
    let depth = 0;
    for (let i = openIdx; i < str.length; i++) {
      if (str[i] === "{") depth += 1;
      else if (str[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          return { content: str.slice(openIdx + 1, i), endIdx: i + 1 };
        }
      }
    }
    return null;
  }
  function tokenizeRichMath(rawText) {
    const expr = normalizeForRichPdf(rawText);
    const tokens = [];

    let i = 0;
    let plainBuf = "";
    const flushPlain = () => {
      if (plainBuf) {
        tokens.push({ type: "text", value: plainBuf });
        plainBuf = "";
      }
    };

    while (i < expr.length) {
      const rest = expr.slice(i);

      // 1. \frac{num}{den} / \dfrac / \tfrac (supports nested braces!)
      const fracCmd = rest.match(/^\\(?:d|t)?frac\s*(?=\{)/);
      if (fracCmd) {
        const firstOpen = i + fracCmd[0].length;
        const numGroup = readBalancedBraces(expr, firstOpen);
        if (numGroup) {
          let nextPos = numGroup.endIdx;
          while (nextPos < expr.length && /\s/.test(expr[nextPos]))
            nextPos += 1;
          const denGroup = readBalancedBraces(expr, nextPos);
          if (denGroup) {
            flushPlain();
            tokens.push({
              type: "frac",
              num: numGroup.content.trim(),
              den: denGroup.content.trim(),
            });
            i = denGroup.endIdx;
            continue;
          }
        }
      }

      // 2. \sqrt{body} (supports nested braces!)
      const sqrtCmd = rest.match(/^\\sqrt\s*(?=\{)/);
      if (sqrtCmd) {
        const openPos = i + sqrtCmd[0].length;
        const bodyGroup = readBalancedBraces(expr, openPos);
        if (bodyGroup) {
          flushPlain();
          tokens.push({ type: "sqrt", body: bodyGroup.content.trim() });
          i = bodyGroup.endIdx;
          continue;
        }
      }

      // 3. Superscript ^{...} or ^token
      if (expr[i] === "^") {
        if (expr[i + 1] === "{") {
          const g = readBalancedBraces(expr, i + 1);
          if (g) {
            flushPlain();
            tokens.push({ type: "sup", value: g.content.trim() });
            i = g.endIdx;
            continue;
          }
        }
        const mSup = rest.match(/^\^([+-]?\d+|[A-Za-z])/);
        if (mSup) {
          flushPlain();
          tokens.push({ type: "sup", value: mSup[1] });
          i += mSup[0].length;
          continue;
        }
      }

      // 4. Subscript _{...} or _token
      if (expr[i] === "_") {
        if (expr[i + 1] === "{") {
          const g = readBalancedBraces(expr, i + 1);
          if (g) {
            flushPlain();
            tokens.push({ type: "sub", value: g.content.trim() });
            i = g.endIdx;
            continue;
          }
        }
        const mSub = rest.match(/^_(\d+|[A-Za-z](?![A-Za-z_]))/);
        if (mSub) {
          flushPlain();
          tokens.push({ type: "sub", value: mSub[1] });
          i += mSub[0].length;
          continue;
        }
      }

      plainBuf += expr[i];
      i += 1;
    }
    flushPlain();

    // Split plain text tokens into word/space atoms while gluing base + sup/sub + trailing punctuation
    // so "Mass_i:" never wraps into "Mass_i" on one line and ": ..." on the next!
    const atoms = [];
    tokens.forEach((tok) => {
      if (tok.type === "text") {
        const parts = tok.value.match(/\S+|\s+/g) || [];
        parts.forEach((p) => {
          const isLeadingPunct = /^[:,;.)\]]+$/.test(p);
          if (isLeadingPunct && atoms.length > 0) {
            const prev = atoms[atoms.length - 1];
            const isPrevSpace =
              prev.type === "text" && /^\s+$/.test(prev.value);
            if (!isPrevSpace) {
              if (prev.type === "cluster")
                prev.items.push({ type: "text", value: p });
              else
                atoms[atoms.length - 1] = {
                  type: "cluster",
                  items: [prev, { type: "text", value: p }],
                };
              return;
            }
          }
          atoms.push({ type: "text", value: p });
        });
      } else if (tok.type === "sup" || tok.type === "sub") {
        if (atoms.length > 0) {
          const prev = atoms[atoms.length - 1];
          const isPrevSpace = prev.type === "text" && /^\s+$/.test(prev.value);
          if (!isPrevSpace) {
            if (prev.type === "cluster") prev.items.push(tok);
            else
              atoms[atoms.length - 1] = { type: "cluster", items: [prev, tok] };
            return;
          }
        }
        atoms.push(tok);
      } else {
        atoms.push(tok);
      }
    });

    return atoms;
  }

  function looksLikeFormula(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed || trimmed.length > 220) return false;
    if (/^(?:formula|equation|identity|rule|law)\s*:/i.test(trimmed))
      return true;
    if (/\\(?:frac|dfrac|tfrac|sqrt|sum|int)\b/.test(trimmed)) return true;
    const eqMatch = trimmed.match(
      /^([^=<>≈]{1,42})\s*(=|≈|≤|≥|∝)\s*(.{1,120})$/,
    );
    if (eqMatch) {
      const lhsWords = eqMatch[1].trim().split(/\s+/).length;
      const hasMath = /[0-9+\-−×÷*/^_()√]/i.test(`${eqMatch[1]} ${eqMatch[3]}`);
      if (lhsWords <= 5 && hasMath) return true;
    }
    return false;
  }

  const text = (value) =>
    ["number", "string"].includes(typeof value)
      ? normalizeForRichPdf(value).trim()
      : "";

  // Only convert familiar, standalone chemical formulas in prose.
  function prepareLine(line, formula) {
    if (formula && line.includes("=")) {
      line = line.replace(
        /([A-Za-z0-9})])\s+imes\s+(?=[\dA-Za-z(])/g,
        "$1 \\times ",
      );
    }
    if (!line.includes("$") && !line.includes("\\") && !line.includes("://")) {
      line = line.replace(
        /\b(H2O2?|CO2|O2|N2|H2|CH4|NH3|H2SO4|HNO3|CaCO3|Na2CO3|C6H12O6)\b/g,
        (m) => m.replace(/\d/g, (d) => "₀₁₂₃₄₅₆₇₈₉"[d]),
      );
    }
    return line;
  }

  function blocksFor(notes) {
    const blocks = [];
    const list = (v) => (Array.isArray(v) ? v : [v]);
    function add(kind, value) {
      if (kind === "Formula" && value && typeof value === "object") {
        const parsed = parseFormulaEntry(value);
        if (parsed.equation) blocks.push({ kind, content: parsed.equation, formulaData: parsed });
        return;
      }
      const content = text(value);
      if (content) {
        if (kind === "Formula") {
          const parsed = parseFormulaEntry(content);
          blocks.push({ kind, content: parsed.equation || content, formulaData: parsed });
        } else {
          blocks.push({ kind, content });
        }
      }
    }
    for (const topic of list(notes?.topics)) {
      if (!topic) continue;
      if (typeof topic === "string") {
        add("body", topic);
        continue;
      }
      const pos = blocks.length;
      add("body", topic.summary);
      for (const b of list(topic.bullets))
        add(
          !/^[^:=]{2,42}:\s/.test(b) && looksLikeFormula(b)
            ? "Formula"
            : "bullet",
          b,
        );
      for (const f of list(topic.formulas)) add("Formula", f);
      for (const ex of list(topic.examples)) add("Example", ex);
      add(
        looksLikeFormula(topic.callout) ? "Formula" : "Key Point",
        topic.callout,
      );
      if (blocks.length > pos)
        blocks.splice(pos, 0, {
          kind: "heading",
          content: text(topic.heading),
        });
    }
    const takeaways = list(notes?.keyTakeaways).map(text).filter(Boolean);
    if (takeaways.length) {
      add("section", "Key Takeaways");
      for (const item of takeaways) add("takeaway", item);
    }
    if (!blocks.length)
      throw new Error("No detailed notes or takeaways available to export.");
    return blocks;
  }

  // All layout measurements below are in millimetres.
  const pt = 25.4 / 72,
    density = 12;
  function canvasFor(w, h) {
    const c = document.createElement("canvas");
    c.width = Math.ceil(w * density);
    c.height = Math.ceil(h * density);
    const ctx = c.getContext("2d");
    ctx.scale(density, density);
    return ctx;
  }

  function hasMatrixEnv(tex) {
    return /\\begin\s*\{(?:p?b?B?v?V?matrix|cases|aligned|array)\}/.test(tex);
  }

  function readSvgViewBox(svg) {
    if (svg.viewBox?.baseVal && svg.viewBox.baseVal.width > 0 && svg.viewBox.baseVal.height > 0) {
      return svg.viewBox.baseVal;
    }
    const attr = svg.getAttribute("viewBox");
    if (attr) {
      const parts = attr.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      }
    }
    return null;
  }

  function findMatchingParen(str, openIdx) {
    let depth = 0;
    for (let i = openIdx; i < str.length; i++) {
      if (str[i] === "(") depth++;
      else if (str[i] === ")") {
        depth--;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /**
   * Parses a variable legend like "B: field magnitude in teslas (T), I: current (A)"
   * into structured rows [{ symbol, meaning, unit }]. Returns [] if prose is better kept verbatim.
   */
  function parseVariableLegend(rawLegend) {
    const cleaned = String(rawLegend ?? "")
      .replace(/^(?:where|here)\s*[:,]?\s*/i, "")
      .trim();
    if (!cleaned || cleaned.length > 420) return [];
    // Split on commas/semicolons outside parentheses
    const parts = [];
    let buf = "";
    let depth = 0;
    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (ch === "(") depth++;
      else if (ch === ")" && depth > 0) depth--;
      if ((ch === "," || ch === ";" || ch === "\n") && depth === 0) {
        if (buf.trim()) parts.push(buf.trim());
        buf = "";
      } else {
        buf += ch;
      }
    }
    if (buf.trim()) parts.push(buf.trim());
    if (!parts.length) return [];

    const rows = [];
    for (const part of parts) {
      const m = part.match(/^([A-Za-zμΔΦΩσρεθℓ|\\{}\^_0-9/]{1,22})\s*(?::|=|—|–|-)\s*(.+)$/);
      if (!m) return [];
      const symbol = formatProseScripts(formatMathForPdf(m[1].trim()));
      let meaning = formatProseScripts(m[2].trim().replace(/\.$/, ""));
      let unit = "";
      const unitParen = meaning.match(/\s*\(([^()]{1,18})\)\s*$/);
      if (unitParen && /^[A-Za-zµμΩ°·/\s^0-9−-]+$/.test(unitParen[1].trim())) {
        unit = formatProseScripts(unitParen[1].trim());
        meaning = meaning.slice(0, unitParen.index).trim();
      } else {
        const unitIn = meaning.match(/\s+in\s+([A-Za-zµμΩ°·/\s^0-9−-]{1,22})$/i);
        if (unitIn) {
          const cand = unitIn[1].trim();
          const isStopword = /^(?:the|a|an|this|that|vacuum|air|free|direction|same|order|series|parallel)$/i.test(cand) && cand !== "A";
          if (!isStopword) {
            unit = formatProseScripts(cand);
            meaning = meaning.slice(0, unitIn.index).trim();
          }
        }
      }
      rows.push({ symbol, meaning, unit });
    }
    return rows;
  }

  /**
   * Separates a formula line from its variable description/legend before MathJax rendering.
   * Preserves mathematical grouping parentheses (e.g. (a+b)/(c+d)) and function args (sin(θ)).
   */
  function splitFormulaAndDescription(rawContent) {
    const str = String(rawContent ?? "").trim();
    if (!str) return { formula: "", description: "" };

    // 1. Multi-line: check if line 2+ starts with "where" or descriptive legend
    const lines = str.split("\n");
    if (lines.length > 1) {
      const firstLine = lines[0].trim();
      const restText = lines.slice(1).join("\n").trim();
      if (
        /^(?:where|here|note|condition|assume|valid)\b/i.test(restText) ||
        (/^[A-Za-zμΔℓ\\][A-Za-z0-9_\\{}/\s]{0,20}\s*[:=—–-]\s*[A-Za-z]{3,}/.test(restText) &&
          !restText.includes("\\frac"))
      ) {
        return { formula: firstLine, description: restText };
      }
    }

    // 2. Trailing balanced parenthetical description: "F/l = I × B (F/l: force per unit length in N/m)"
    if (str.endsWith(")")) {
      const lastOpen = (() => {
        let depth = 0;
        for (let i = str.length - 1; i >= 0; i--) {
          if (str[i] === ")") depth++;
          else if (str[i] === "(") {
            depth--;
            if (depth === 0) return i;
          }
        }
        return -1;
      })();
      if (lastOpen > 0) {
        const prefix = str.slice(0, lastOpen).trim();
        const inside = str.slice(lastOpen + 1, -1).trim();
        const looksLikeLegend =
          /\bwhere\b/i.test(inside) ||
          /^[A-Za-zμΔℓ\\][A-Za-z0-9_\\{}/,\s]{0,28}\s*[:=—–-]\s*[A-Za-z]{2,}/.test(inside) ||
          (/^[A-Za-z\s]{4,}$/.test(inside) && inside.includes(" "));
        if (
          (prefix.includes("=") || prefix.includes("\\frac") || prefix.includes("≈") || prefix.includes("∝")) &&
          looksLikeLegend &&
          !/\\(?:left|right|sin|cos|tan|cot|sec|csc|cosec|log|ln|exp|sqrt)\s*$/.test(prefix)
        ) {
          return { formula: prefix, description: inside };
        }
      }
    }

    // 3. Inline "where ..." clause separated by comma, semicolon, dash, or em-dash
    const whereMatch = str.match(/^(.*?(?:=|≈|\\frac|\\int|\\sum|\\lim|\\sqrt).*?)(?:\s*[,;—–-]\s*|\s+)(where\s+.+)$/i);
    if (whereMatch && whereMatch[1].trim() && whereMatch[2].trim()) {
      return {
        formula: whereMatch[1].trim().replace(/[,;—–-]+$/, "").trim(),
        description: whereMatch[2].trim(),
      };
    }

    return { formula: str, description: "" };
  }

  /**
   * Normalizes either a structured formula object OR a legacy formula string
   * into a consistent textbook formula card model:
   *   { title, equation, variables: [{ symbol, meaning, unit }], description, condition }
   */
  function parseFormulaEntry(raw) {
    if (raw && typeof raw === "object") {
      const equation = normalizeForRichPdf(raw.equation || raw.formula || raw.expression || "").trim();
      const title = normalizeForRichPdf(raw.title || "").replace(/\*\*|\*/g, "").trim();
      const condition = normalizeForRichPdf(raw.condition || raw.note || "").replace(/\*\*|\*/g, "").trim();
      const description = normalizeForRichPdf(raw.description || "").trim();
      const variables = Array.isArray(raw.variables)
        ? raw.variables
            .map((v) => ({
              symbol: formatProseScripts(formatMathForPdf(v?.symbol || "")),
              meaning: formatProseScripts(String(v?.meaning || "").trim()),
              unit: formatProseScripts(String(v?.unit || "").trim()),
            }))
            .filter((v) => v.symbol || v.meaning)
        : [];
      return {
        title: title || "KEY FORMULA",
        equation,
        variables,
        description,
        condition,
      };
    }

    let str = normalizeForRichPdf(raw).trim();
    if (!str) return { title: "KEY FORMULA", equation: "", variables: [], description: "", condition: "" };

    // Strip wrapping markdown bold around whole formula
    str = str.replace(/^\*\*([\s\S]+)\*\*$/, "$1").trim();

    let title = "";
    // Handle bolded titles first: `**Magnetic Force**: ...` or `**Force between parallel wires:** ...`
    const boldLabelMatch = str.match(/^\*\*([^*\n:]{1,64}):?\*\*:?\s+(.+)$/s);
    if (boldLabelMatch && !boldLabelMatch[1].includes("=")) {
      const candidate = boldLabelMatch[1].replace(/\*\*|\*/g, "").trim();
      if (!/^(?:formula|equation|identity|rule|law)$/i.test(candidate)) {
        title = candidate;
      }
      str = boldLabelMatch[2].trim();
    } else {
      const labelMatch = str.match(/^([A-Za-z][A-Za-z0-9\s,'’\-()]{1,56}):\s+(.+)$/s);
      if (
        labelMatch &&
        !labelMatch[1].includes("=") &&
        !/\\(?:frac|int|sum|sqrt|lim)\b/.test(labelMatch[1]) &&
        !/(?:^|[\s])(?:http|https)$/i.test(labelMatch[1])
      ) {
        const candidate = labelMatch[1].replace(/\*\*|\*/g, "").trim();
        if (!/^(?:formula|equation|identity|rule|law)$/i.test(candidate)) {
          title = candidate;
        }
        str = labelMatch[2].trim();
      }
    }

    const split = splitFormulaAndDescription(str);
    let description = split.description;
    let condition = "";

    // Extract optional trailing "Condition: ..." / "Note: ..." / "Assume ..." sentence
    const condMatch = description.match(/(?:^|\.\s+|\n)(?:condition|note|valid\s+for|assume)\s*[:.]?\s*(.+)$/i);
    if (condMatch) {
      const fullCond = condMatch[0].replace(/^\.\s+/, "").trim();
      condition = formatProseScripts(fullCond.replace(/^(?:condition|note)\s*:\s*/i, "").trim());
      description = description.slice(0, condMatch.index).trim();
    }

    const variables = parseVariableLegend(description);
    return {
      title: title || "KEY FORMULA",
      equation: split.formula || str,
      variables,
      description: variables.length ? "" : formatProseScripts(description),
      condition,
    };
  }

  /**
   * Extracts balanced-brace LaTeX expressions from a plain line so nested
   * formulas like `I_L = \frac{V_{TH}}{R_{TH} + R_L}` are never shredded at spaces.
   */
  function extractMathSpans(line) {
    const spans = [];
    const len = line.length;
    let i = 0;
    let textBuf = "";

    const flushText = () => {
      if (textBuf) {
        spans.push({ isMath: false, value: textBuf });
        textBuf = "";
      }
    };

    const readBalancedCmdExpr = (startIdx) => {
      let p = startIdx;
      while (p < len) {
        if (line[p] === "{") {
          const g = readBalancedBraces(line, p);
          if (g) {
            p = g.endIdx;
            continue;
          }
          break;
        }
        if (line.slice(p).match(/^\\left\b/)) {
          p += 5;
          let lrDepth = 1;
          while (p < len && lrDepth > 0) {
            if (line.slice(p).match(/^\\left\b/)) {
              lrDepth++;
              p += 5;
              continue;
            }
            if (line.slice(p).match(/^\\right\b/)) {
              lrDepth--;
              p += 6;
              if (p < len && /[()[\]{}|.]/.test(line[p])) p++;
              continue;
            }
            p++;
          }
          continue;
        }
        if (line.slice(p).match(/^\\begin\s*\{/)) {
          const envMatch = line.slice(p).match(/^\\begin\s*\{([A-Za-z*]+)\}/);
          if (envMatch) {
            const endTag = `\\end{${envMatch[1]}}`;
            const endIdx = line.indexOf(endTag, p);
            if (endIdx !== -1) {
              p = endIdx + endTag.length;
              continue;
            }
          }
        }
        if (line.slice(p).match(/^\\[a-zA-Z]+/)) {
          const cm = line.slice(p).match(/^\\[a-zA-Z]+/);
          p += cm[0].length;
          continue;
        }
        if (line[p] === "^" || line[p] === "_") {
          p++;
          if (line[p] === "{") {
            const g = readBalancedBraces(line, p);
            if (g) {
              p = g.endIdx;
              continue;
            }
          }
          continue;
        }
        if (/[A-Za-z0-9+\-−×÷*/=.,:;()[\]|'°]/.test(line[p])) {
          p++;
          continue;
        }
        if (/\s/.test(line[p])) {
          // Only stop on whitespace if followed by plain prose words
          const nextToken = line.slice(p).match(/^\s+([A-Za-z]{3,})\b/);
          const isMathWord =
            nextToken &&
            /^(?:sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp|lim|det|max|min|mod|deg|rad|dx|dy|dt|ds|dz)$/i.test(
              nextToken[1],
            );
          if (nextToken && !isMathWord && !line.slice(p).trimStart().startsWith("\\")) {
            break;
          }
          p++;
          continue;
        }
        break;
      }
      return p;
    };

    while (i < len) {
      const rest = line.slice(i);
      // Skip URLs
      if (/^https?:\/\//i.test(rest)) {
        const endUrl = rest.search(/\s/);
        const take = endUrl === -1 ? rest.length : endUrl;
        textBuf += rest.slice(0, take);
        i += take;
        continue;
      }
      // Explicit LaTeX command starting a math span
      if (/^\\(?:[dt]?frac|sqrt|int|iint|oint|sum|prod|lim|left|begin|partial|nabla|operatorname|mathrm|mathbf|sin|cos|tan|cot|sec|csc|cosec)\b/.test(rest)) {
        const endIdx = readBalancedCmdExpr(i);
        if (endIdx > i) {
          flushText();
          spans.push({ isMath: true, value: line.slice(i, endIdx).trim() });
          i = endIdx;
          continue;
        }
      }
      textBuf += line[i];
      i++;
    }
    flushText();
    return spans;
  }

  async function equation(tex, em, max, display = false, cache = null) {
    const mj = window.MathJax;
    const rawTex = String(tex ?? "").trim();
    if (!rawTex) return null;

    tex = polishEquationTex(rawTex)
      .replace(/</g, "\\lt ")
      .replace(/>/g, "\\gt ");

    const cacheKey = `${tex}|${Math.round(em * 10)}|${Math.round(max * 10)}|${display ? 1 : 0}`;
    if (cache && cache.has(cacheKey)) return cache.get(cacheKey);

    // Allow `&` strictly inside matrix/cases/aligned environments
    const forbiddenChar = hasMatrixEnv(tex) ? /[<>%#]/ : /[<>%#&]/;
    if (
      !mj?.tex2svgPromise ||
      tex.length > 2500 ||
      forbiddenChar.test(tex) ||
      /\\(?:href|url|style|class|cssId|require|includegraphics|html|def|newcommand|unicode)\b/.test(
        tex,
      )
    )
      return null;

    try {
      // Ensure MathJax startup completed before calling tex2svgPromise
      if (mj.startup?.promise) await mj.startup.promise;
      // Group multi-digit and signed exponents/subscripts without absorbing later operators
      const input = tex.replace(/([\^_])([+-]?\d+(?:\.\d+)?)/g, "$1{$2}");
      const node = await mj.tex2svgPromise(input, { display });
      const svg = node?.querySelector?.("svg");
      if (
        !svg ||
        svg.querySelector(
          'merror,[data-mml-node="merror"],[data-mjx-error],a,image,script,foreignObject,use',
        )
      )
        return null;
      const vb = readSvgViewBox(svg);
      if (!vb) return null;
      const { y, width: w, height: h } = vb;

      let width = (w * em) / 1000;
      let height = (h * em) / 1000;
      let scale = 1;

      // Gracefully scale down wide or tall formulas to fit cleanly without clipping or failing
      const maxWidth = Math.max(20, max - 2);
      const maxHeight = 75;
      if (width > maxWidth) scale = Math.min(scale, maxWidth / width);
      if (height > maxHeight) scale = Math.min(scale, maxHeight / height);
      if (scale < 0.42) return null;

      width *= scale;
      height *= scale;
      const effEm = em * scale;

      // Higher effective raster density for crisp zoomed equations in formula cards
      const eqDensity = display ? Math.max(density, 16) : density;
      svg.setAttribute("width", String(Math.ceil(width * eqDensity)));
      svg.setAttribute("height", String(Math.ceil(height * eqDensity)));
      svg.style.cssText = "color:#14161a";
      const image = new Image();
      image.src =
        "data:image/svg+xml;charset=utf-8," +
        encodeURIComponent(new XMLSerializer().serializeToString(svg));
      await image.decode();
      const pad = 0.45;
      const c = document.createElement("canvas");
      c.width = Math.ceil((width + pad * 2) * eqDensity);
      c.height = Math.ceil((height + pad * 2) * eqDensity);
      const ctx = c.getContext("2d");
      ctx.scale(eqDensity, eqDensity);
      ctx.drawImage(image, pad, pad, width, height);
      const atom = {
        w: width + pad * 2,
        up: (-y * effEm) / 1000 + pad,
        down: ((h + y) * effEm) / 1000 + pad,
        canvas: ctx.canvas,
      };
      if (cache) cache.set(cacheKey, atom);
      return atom;
    } catch {
      if (cache) cache.set(cacheKey, null);
      return null;
    }
  }

  async function generateAndSavePdf(bundle, customName, signal) {
    const blocks = blocksFor(bundle.notes);
    const doc = new window.jspdf.jsPDF({
      unit: "mm",
      format: "a4",
      compress: true,
      putOnlyUsedFonts: true,
    });
    const colors = NB_COLORS,
      left = 22,
      right = 195,
      bottom = 278;
    const measure = canvasFor(1, 1);
    const equationCache = new Map();
    const title = text(customName) || "Study Notes";
    const filename = buildStampedFilename(title);
    let cursor = 0,
      chapter = 0,
      lastYield = performance.now();
    await document.fonts?.ready;
    try {
      await window.MathJax?.startup?.promise;
    } catch {
      /* use readable source */
    }
    async function checkpoint() {
      if (performance.now() - lastYield > 28) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        lastYield = performance.now();
      }
      signal.throwIfAborted();
    }
    function font(size, bold, color = colors.inkDark, italic = false) {
      const style = bold && italic ? "bolditalic" : bold ? "bold" : italic ? "italic" : "normal";
      doc.setFont("helvetica", style);
      doc.setFontSize(size);
      doc.setTextColor(...color);
    }
    function page(first = false) {
      if (!first) doc.addPage();
      doc.setLineWidth(0.16);
      doc.setDrawColor(...colors.ruledLine);
      for (let y = 27; y <= bottom; y += 7) doc.line(10, y, 200, y);
      doc.setDrawColor(...colors.marginRule);
      doc.line(18, 19, 18, bottom);
      doc.setFillColor(...colors.inkDark);
      doc.roundedRect(left, 10, 27, 6, 1, 1, "F");
      font(8, true, colors.white);
      doc.text("LAZY NOTES", 25, 14.2);
      font(9, false, colors.inkMuted);
      doc.text(
        new Date().toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
        }),
        right,
        14.2,
        { align: "right" },
      );
      cursor = 21;
    }

    async function layout(
      content,
      size,
      bold,
      max,
      formula,
      emphasize = false,
    ) {
      const em = size * pt;
      const family =
        (bold ? "bold " : "") +
        em +
        'px Arial, "Noto Sans Bengali", "Noto Sans Devanagari", sans-serif';
      measure.font = family;
      font(size, bold);
      const rows = [];
      let items = [],
        used = 0,
        spaces = "";
      function flush() {
        let up = em,
          down = em * 0.38;
        for (const a of items) {
          up = Math.max(up, a.up);
          down = Math.max(down, a.down);
        }
        rows.push({ items, up, height: up + down + 1.35 });
        items = [];
        used = 0;
        spaces = "";
      }
      let strongWord = false;
      let italicWord = false;
      function word(s) {
        const vector = /^[\x20-\x7e]+$/.test(s);
        if (vector)
          return {
            s,
            w: doc.getTextWidth(s),
            up: em,
            down: em * 0.3,
            vector,
            strong: strongWord,
            italic: italicWord,
          };
        const metrics = measure.measureText(s);
        const pad = Math.max(0, metrics.actualBoundingBoxLeft) + 0.35;
        return {
          s,
          w:
            pad +
            Math.max(metrics.width, metrics.actualBoundingBoxRight) +
            0.35,
          up: Math.max(em, metrics.actualBoundingBoxAscent) + 0.35,
          down: Math.max(em * 0.35, metrics.actualBoundingBoxDescent) + 0.35,
          pad,
          family,
        };
      }
      function place(atom) {
        let gap = used ? doc.getTextWidth(spaces) : 0;
        if (used + gap + atom.w > max && items.length) {
          flush();
          gap = 0;
        }
        items.push({ ...atom, x: used + gap });
        used += gap + atom.w;
        spaces = "";
      }
      async function plain(s) {
        const a = word(s);
        if (a.w <= max) {
          place(a);
          return;
        }
        if (items.length) flush();
        let chunk = "";
        for (const c of characters(s)) {
          if (chunk && word(chunk + c).w > max) {
            place(word(chunk));
            flush();
            chunk = "";
            await checkpoint();
          }
          if (!chunk && word(c).w > max)
            throw new Error("An individual character is too wide to print.");
          chunk += c;
        }
        if (chunk) place(word(chunk));
      }
      for (const raw of content.split("\n")) {
        const line = prepareLine(raw, formula);
        const src = formula
          ? line
            .trim()
            .replace(/^\*\*([\s\S]+)\*\*$/, "$1")
            .replace(/^\$\$([\s\S]+)\$\$$/, "$1")
            .replace(/^\$([^$]+)\$$/, "$1")
            .replace(/^\\\[([\s\S]+)\\\]$/, "$1")
            .replace(/^\\\(([\s\S]+)\\\)$/, "$1")
            .replace(/^(\d+|[a-z])\s*\/\s*(\d+|[a-z])$/, "\\frac{$1}{$2}")
            .trim()
          : line.trim();
        const mathSource = polishEquationTex(src);
        const hasProseSentence =
          /\b(?:is|are|was|were|represents|denotes|means|where|for|with|when|from|that|this|the|and|given|find|calculate)\b/i.test(
            src.replace(/\\(?:text|mathrm|operatorname)\s*\{[^{}]*\}/g, ""),
          );
        const whole =
          formula &&
          src &&
          !hasProseSentence &&
          !/\$|\\[([]/.test(src) &&
          (/[\\^_=≈≤≥≠∝]/.test(src) || hasMatrixEnv(src));
        const full = whole ? await equation(mathSource, em, max, true, equationCache) : null;
        if (full) {
          place(full);
          flush();
          continue;
        }
        // Explicit math delimiters take priority; otherwise parse Markdown runs & balanced LaTeX spans.
        const cleanLeadLine = line.replace(/^\*\*([^*\n]+?)\*\*/, "$1");
        let lead = emphasize && /^[^:=]{2,42}:\s/.test(cleanLeadLine);
        const chunks = line.split(
          /(\$\$[^$]+\$\$|\$[^$]+\$|\\\(.*?\\\)|\\\[.*?\\\])/g,
        );
        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i];
          if (i % 2) {
            const edge =
              chunk.startsWith("$$") || chunk.startsWith("\\") ? 2 : 1;
            const math = await equation(
              chunk.slice(edge, -edge),
              em,
              max,
              formula,
              equationCache,
            );
            if (math) {
              place(math);
              continue;
            }
          }
          const mdRuns = formula ? [{ text: chunk, bold: false, italic: false }] : parseMarkdownRuns(chunk);
          for (const run of mdRuns) {
            // Extract complete nested LaTeX spans before splitting into words!
            const spans = extractMathSpans(run.text);
            for (const span of spans) {
              if (span.isMath) {
                await checkpoint();
                const spanAtom = await equation(span.value, em, max, formula, equationCache);
                if (spanAtom) {
                  place(spanAtom);
                  continue;
                }
              }
              for (const match of span.value.matchAll(/\s+|\S+/g)) {
                const s = match[0];
                if (/^\s/.test(s)) {
                  spaces += s;
                  continue;
                }
                await checkpoint();
                const mathLike =
                  /\\(?:[dt]?frac|sqrt|sum|int|iint|oint|lim|partial|nabla|prod|sin|cos|tan|cot|sec|csc|cosec|arcsin|arccos|arctan|sinh|cosh|tanh|log|ln|exp)\b|[\^_]\{|[A-Za-z0-9)]\^|^[A-Za-zμΔℓ]_(?:\d+|[A-Za-z]+)$/.test(
                    s,
                  );
                const atom =
                  mathLike && !s.includes("://")
                    ? await equation(s, em, max, formula, equationCache)
                    : null;
                if (atom) place(atom);
                else {
                  strongWord = Boolean(lead || run.bold);
                  italicWord = Boolean(run.italic);
                  if (strongWord || italicWord) font(size, strongWord, colors.inkDark, italicWord);
                  const displayTxt = formula ? formatMathForPdf(s) : formatProseScripts(formatMathForPdf(s));
                  await plain(displayTxt);
                  font(size, bold);
                  strongWord = false;
                  italicWord = false;
                  if (s.endsWith(":")) lead = false;
                }
              }
            }
          }
        }
        flush();
      }
      return rows;
    }

    function paint(row, x, size, bold, colorOverride = null, rowItalic = false) {
      const baseline = cursor + row.up + 0.6;
      const baseColor = colorOverride || colors.inkBody;
      font(size, bold, baseColor, rowItalic);
      for (const a of row.items) {
        const px = x + a.x,
          py = baseline - a.up;
        if (a.vector) {
          const isBold = Boolean(bold || a.strong);
          const isItalic = Boolean(rowItalic || a.italic);
          font(
            size,
            isBold,
            a.strong ? colors.inkDark : baseColor,
            isItalic,
          );
          doc.text(a.s, px, baseline);
          continue;
        }
        let canvas = a.canvas;
        if (!canvas) {
          const ctx = canvasFor(a.w, a.up + a.down);
          ctx.font = a.family;
          ctx.fillStyle = colorOverride
            ? `rgb(${colorOverride[0]},${colorOverride[1]},${colorOverride[2]})`
            : "#2d3440";
          ctx.fillText(a.s, a.pad, a.up);
          canvas = ctx.canvas;
        }
        doc.addImage(
          canvas,
          "PNG",
          px,
          py,
          a.w,
          a.up + a.down,
          undefined,
          "FAST",
        );
      }
      cursor += row.height;
    }
    page(true);
    blocks.unshift({ kind: "title", content: title });
    const plans = [];
    for (const block of blocks) {
      const { kind, content, formulaData } = block;
      await checkpoint();
      const heading = kind === "heading",
        section = kind === "section",
        banner = kind === "title";
      const bold = heading || section || banner;
      const yellow = kind === "Formula";
      const size = banner ? 19 : bold ? 14 : yellow ? 15.5 : 11;
      const label = yellow || kind === "Key Point" || kind === "Example";
      const boxed = label || kind === "takeaway";
      const bullet = kind === "bullet" || kind === "takeaway";
      const x = left + (boxed ? 5.5 : 0) + (bullet ? 5 : 0);
      const cardInnerW = right - x - (boxed ? 5.5 : 0);
      if (heading) chapter++;

      if (yellow) {
        const card = formulaData || parseFormulaEntry(content);
        const eqRows = await layout(
          card.equation || content || "Formula",
          15.5,
          false,
          cardInnerW,
          true,
          false,
        );
        // Center each equation row horizontally inside the formula card
        const centeredEqRows = eqRows.map((r) => {
          const rowW = r.items.reduce((m, it) => Math.max(m, it.x + it.w), 0);
          const shift = Math.max(0, (cardInnerW - rowW) / 2);
          return {
            ...r,
            size: 15.5,
            isFormulaEq: true,
            items: r.items.map((it) => ({ ...it, x: it.x + shift })),
          };
        });
        // Add comfortable top/bottom padding around the centered equation
        if (centeredEqRows.length) {
          centeredEqRows[0].up += 1.6;
          centeredEqRows[0].height += 1.6;
          centeredEqRows[centeredEqRows.length - 1].height += 1.6;
        }

        const detailRows = [];
        if (card.variables && card.variables.length) {
          for (const v of card.variables) {
            const lineParts = [];
            if (v.symbol) lineParts.push(`**${v.symbol}**`);
            const descBody = [v.meaning, v.unit ? `(${v.unit})` : ""].filter(Boolean).join(" ");
            const varText = lineParts.length && descBody
              ? `${lineParts[0]}  —  ${descBody}`
              : lineParts[0] || descBody;
            const vr = await layout(varText, 9.3, false, cardInnerW, false, false);
            detailRows.push(...vr.map((r) => ({ ...r, size: 9.3, color: colors.inkBody })));
          }
        } else if (card.description) {
          const dr = await layout(card.description, 9.3, false, cardInnerW, false, true);
          detailRows.push(...dr.map((r) => ({ ...r, size: 9.3, color: colors.inkBody })));
        }

        if (card.condition) {
          const cr = await layout(`Condition: ${card.condition}`, 8.8, false, cardInnerW, false, false);
          if (cr.length && detailRows.length) {
            cr[0].up += 1.0;
            cr[0].height += 1.0;
          }
          detailRows.push(...cr.map((r) => ({ ...r, size: 8.8, italic: true, color: colors.inkMuted })));
        }

        const hasDivider = detailRows.length > 0;
        if (hasDivider) {
          centeredEqRows.push({ isDivider: true, items: [], up: 0, height: 3.6 });
        }

        const rows = [...centeredEqRows, ...detailRows];
        const pad = 3.4;
        const labelHeight = 6.2;
        const overhead = pad * 2 + labelHeight;
        const gap = 3.8;
        const height = overhead + rows.reduce((sum, r) => sum + r.height, 0);
        plans.push({
          kind,
          cardTitle: (card.title || "KEY FORMULA").toUpperCase(),
          heading,
          section,
          banner,
          bold,
          size,
          yellow,
          label,
          boxed,
          bullet,
          x,
          cardInnerW,
          rows,
          chapter,
          pad,
          labelHeight,
          overhead,
          gap,
          height,
        });
        continue;
      }

      const rows = await layout(
        content || "Topic " + chapter,
        size,
        bold,
        cardInnerW,
        false,
        kind === "bullet" || kind === "Example",
      );
      const pad = kind === "takeaway" ? 1.6 : boxed ? 2.4 : 0,
        labelHeight = label ? 6 : 0,
        overhead = pad * 2 + labelHeight;
      const gap = kind === "takeaway" ? 2 : boxed ? 3.2 : bold ? 2.8 : 1.5;
      const height = overhead + rows.reduce((sum, r) => sum + r.height, 0);
      plans.push({
        kind,
        heading,
        section,
        banner,
        bold,
        size,
        yellow,
        label,
        boxed,
        bullet,
        x,
        cardInnerW,
        rows,
        chapter,
        pad,
        labelHeight,
        overhead,
        gap,
        height,
      });
    }
    try {
      for (const [index, plan] of plans.entries()) {
        const {
          kind,
          cardTitle,
          heading,
          section,
          banner,
          bold,
          size,
          yellow,
          label,
          boxed,
          bullet,
          x,
          cardInnerW,
          rows,
          chapter,
          pad,
          labelHeight,
          overhead,
          gap,
        } = plan;
        // Measure a whole topic or formula card before deciding whether to move it to a new page.
        const capacity = bottom - 21;
        let reserve = plan.height;
        if (heading || section) {
          let group = reserve;
          for (
            let j = index + 1;
            j < plans.length && !plans[j].bold && group <= capacity;
            j++
          ) {
            group += plans[j - 1].gap + plans[j].height;
          }
          const next = plans[index + 1];
          reserve =
            group <= capacity
              ? group
              : reserve + gap + (next ? next.overhead + (next.rows[0]?.height || 0) : 0);
        }
        // Keep entire formula cards together whenever they fit on a fresh page!
        if (reserve <= capacity && cursor + reserve > bottom) page();
        let start = 0;
        while (start < rows.length) {
          await checkpoint();

          let need = overhead + rows[start].height;
          if (bold)
            need += Math.min(
              20,
              rows
                .slice(start + 1, start + 3)
                .reduce((sum, r) => sum + r.height, 0) + 14,
            );
          if (cursor + need > bottom) page();
          let end = start,
            height = overhead;
          while (
            end < rows.length &&
            cursor + height + rows[end].height <= bottom
          )
            height += rows[end++].height;
          if (end === start) throw new Error("A line is too tall to print.");
          if (boxed) {
            doc.setFillColor(...(yellow ? colors.formulaBg : colors.importantBg));
            doc.roundedRect(left, cursor, right - left, height, yellow ? 1.6 : 1.4, yellow ? 1.6 : 1.4, "F");
            doc.setDrawColor(
              ...(yellow ? colors.formulaBorder : colors.importantBorder),
            );
            doc.setLineWidth(yellow ? 0.95 : 0.7);
            doc.line(left + 0.45, cursor + 0.8, left + 0.45, cursor + height - 0.8);
            cursor += pad;
          }
          if (label) {
            if (yellow) {
              font(7.8, true, colors.formulaTitle);
              const headingLabel = (cardTitle || "KEY FORMULA") + (start ? " (CONTINUED)" : "");
              doc.text(headingLabel, x, cursor + 3.4, { charSpace: 0.45 });
            } else {
              font(8.5, true, colors.inkDark);
              doc.text(
                kind.toUpperCase() + (start ? " (CONTINUED)" : ""),
                x,
                cursor + 3.5,
              );
            }
            cursor += labelHeight;
          }
          if (!start && heading) {
            doc.setFillColor(...colors.inkDark);
            doc.roundedRect(7, cursor, 9, 6, 1, 1, "F");
            font(8, true, colors.white);
            doc.text(String(chapter), 11.5, cursor + 4.1, { align: "center" });
          }
          if (!start && bullet) {
            doc.setFillColor(...colors.inkDark);
            doc.circle(x - 3, cursor + rows[start].up - 1, 0.65, "F");
          }
          for (; start < end; start++) {
            const row = rows[start];
            if (row.isDivider) {
              doc.setDrawColor(...colors.formulaDivider);
              doc.setLineWidth(0.22);
              const divY = cursor + row.height * 0.46;
              doc.line(x, divY, x + cardInnerW, divY);
              cursor += row.height;
              continue;
            }
            paint(row, x, row.size || size, bold, row.color || null, Boolean(row.italic));
          }
          cursor += pad;
          if (start < rows.length) page();
        }
        if (bold) {
          doc.setDrawColor(...colors.inkDark);
          doc.setLineWidth(banner ? 0.55 : 0.25);
          doc.line(left, cursor, right, cursor);
        }
        cursor += gap;
      }
      const total = doc.getNumberOfPages();
      for (let i = 1; i <= total; i++) {
        doc.setPage(i);
        font(8, false, colors.inkMuted);
        doc.setDrawColor(...colors.marginRule);
        doc.setLineWidth(0.2);
        doc.line(12, 284, 198, 284);
        doc.text("Lazy Notes — Stay Lazy, Learn Smart.", 15, 289);
        doc.text("Page " + i + " of " + total, right, 289, { align: "right" });
      }
      signal.throwIfAborted();
      await doc.save(filename, { returnPromise: true });
      return filename;
    } finally {
      // Release cached temporary canvas resources promptly after export
      for (const atom of equationCache.values()) {
        if (atom && atom.canvas) {
          atom.canvas.width = 0;
          atom.canvas.height = 0;
          atom.canvas = null;
        }
      }
      equationCache.clear();
      measure.canvas.width = 0;
      measure.canvas.height = 0;
    }
  }
  let active = null;
  function openRenameAndDownloadModal(bundle) {
    if (active) {
      active.focus();
      return;
    }
    const defaultTitle = cleanName(bundle.meta?.title);

    const overlay = document.createElement("div");
    overlay.id = "pdf-rename-modal-overlay";
    overlay.className = "pdf-rename-overlay no-print";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "pdf-rename-title");

    const dialog = document.createElement("div");
    dialog.className = "pdf-rename-dialog";

    const heading = document.createElement("h3");
    heading.id = "pdf-rename-title";
    heading.className = "pdf-rename-title";
    heading.textContent = "Name Your Study Notes PDF";

    const sub = document.createElement("p");
    sub.className = "pdf-rename-sub";
    sub.textContent =
      "Includes your detailed notebook notes, highlighted formulas, and key takeaways.";

    const form = document.createElement("form");
    form.className = "pdf-rename-form";

    const label = document.createElement("label");
    label.setAttribute("for", "pdf-rename-input");
    label.className = "pdf-rename-label";
    label.textContent = "PDF Name";

    const input = document.createElement("input");
    input.type = "text";
    input.id = "pdf-rename-input";
    input.className = "pdf-rename-input";
    input.value = defaultTitle;
    input.maxLength = 72;
    input.placeholder = "Enter a name for your PDF";
    input.required = true;

    const preview = document.createElement("p");
    preview.className = "pdf-rename-preview";
    const updatePreview = () => {
      preview.textContent = `File: ${buildStampedFilename(input.value)}`;
    };
    updatePreview();

    const actions = document.createElement("div");
    actions.className = "pdf-rename-actions";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "btn btn-secondary btn-sm";
    cancelBtn.textContent = "Cancel";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "submit";
    confirmBtn.className = "btn btn-primary btn-sm";
    confirmBtn.textContent = "Download PDF";

    actions.append(cancelBtn, confirmBtn);
    form.append(label, input, preview, actions);
    dialog.append(heading, sub, form);
    overlay.appendChild(dialog);
    document.body.appendChild(overlay);

    const previousFocus = document.activeElement;

    const controller = new AbortController();
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    form.insertBefore(status, actions);
    const close = () => {
      controller.abort();
      document.removeEventListener("keydown", onKeyDown);
      overlay.remove();
      active = null;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      }
      if (e.key === "Tab") {
        const first = input.disabled ? cancelBtn : input,
          last = confirmBtn.disabled ? cancelBtn : confirmBtn;
        if (
          !overlay.contains(document.activeElement) ||
          (e.shiftKey
            ? document.activeElement === first
            : document.activeElement === last)
        ) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }
    };
    active = {
      focus: () => (input.disabled ? cancelBtn : input).focus(),
      close,
    };
    document.addEventListener("keydown", onKeyDown);
    input.addEventListener("input", updatePreview);
    cancelBtn.addEventListener("click", close);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) close();
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (confirmBtn.disabled) return;
      const chosen = input.value.trim();
      if (!chosen) {
        status.textContent = "Please enter a PDF name.";
        input.focus();
        return;
      }
      confirmBtn.disabled = input.disabled = true;
      cancelBtn.focus();
      status.textContent = "Preparing your PDF…";
      try {
        await generateAndSavePdf(
          bundle,
          chosen === defaultTitle ? text(bundle.meta?.title) || chosen : chosen,
          controller.signal,
        );
      } catch {
        if (controller.signal.aborted) return;
        status.textContent =
          "PDF export failed. Please retry or use Print to PDF.";
        confirmBtn.disabled = input.disabled = false;
        input.focus();
        return;
      }
      if (controller.signal.aborted) return;
      close();
      window.LazyNotesShowToast?.("PDF download requested.", {
        variant: "success",
        mascotSrc: "assets/images/ghost-about.png",
        durationMs: 4000,
      });
    });
    window.requestAnimationFrame(() => {
      if (overlay.isConnected) {
        input.focus();
        input.select();
      }
    });
  }
  function downloadStudyNotesPDF(bundle) {
    if (typeof window.jspdf?.jsPDF !== "function")
      throw new Error("Load jsPDF before exporting your notes.");
    blocksFor(bundle?.notes);
    openRenameAndDownloadModal(bundle);
  }
  window.LazyNotesPDF = {
    downloadStudyNotesPDF,
    buildStampedFilename,
    formatMathForPdf,
    tokenizeRichMath,
    polishEquationTex,
    parseFormulaEntry,
    parseVariableLegend,
    splitFormulaAndDescription,
    parseMarkdownRuns,
    formatProseScripts,
    cancelExport: () => active?.close(),
  };
})();
