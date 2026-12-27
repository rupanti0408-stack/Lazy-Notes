import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadPdfHelpers() {
  const mockWindow: Record<string, any> = {
    addEventListener: () => {},
  };
  const mockDoc: Record<string, any> = {
    readyState: 'complete',
    addEventListener: () => {},
    createElement: () => ({
      width: 1,
      height: 1,
      getContext: () => ({ scale: () => {}, measureText: () => ({ width: 5, actualBoundingBoxLeft: 0, actualBoundingBoxRight: 5, actualBoundingBoxAscent: 4, actualBoundingBoxDescent: 1 }) }),
    }),
  };

  const adapterCode = fs.readFileSync(path.join(process.cwd(), 'js', 'shared', 'pdf-adapter.js'), 'utf8');
  vm.runInNewContext(adapterCode, { window: mockWindow, document: mockDoc, console, Map, Set, Promise, Error });
  const adapter = mockWindow.LazyNotesPDF;

  const pdfWindow: Record<string, any> = {
    addEventListener: () => {},
    requestAnimationFrame: (fn: Function) => fn(),
  };
  const pdfCode = fs.readFileSync(path.join(process.cwd(), 'lazy-pdf', 'lazy-notes-pdf.js'), 'utf8');
  vm.runInNewContext(pdfCode, {
    window: pdfWindow,
    document: mockDoc,
    console,
    Map,
    Set,
    Promise,
    Error,
    TextEncoder,
    Intl,
    performance,
    setTimeout,
  });
  return { adapter, pdf: pdfWindow.LazyNotesPDF };
}

test('polishEquationTex removes redundant multiplication between variables while keeping scientific notation', () => {
  const { pdf } = loadPdfHelpers();
  assert.equal(
    pdf.polishEquationTex('F = I × ℓ × B × sin θ'),
    'F = I \\ell B \\sin \\theta'
  );
  assert.equal(
    pdf.polishEquationTex('B = (μ_0 × I) / (2 × π × R)'),
    'B = \\frac{\\mu_0 I}{2\\pi R}'
  );
  const sci = pdf.polishEquationTex('\\mu_0 \\approx 4\\pi \\times 10^{-7}');
  assert.ok(sci.includes('\\times 10^{-7}'), `Scientific notation must keep \\times: ${sci}`);
  const speed = pdf.polishEquationTex('c = 3 × 10^8');
  assert.ok(speed.includes('\\times 10^8'), `Scientific notation must keep \\times: ${speed}`);
});

test('polishEquationTex preserves cosec notation and supports integrals, sums, ODEs, matrices', () => {
  const { pdf } = loadPdfHelpers();
  assert.ok(pdf.polishEquationTex('y = csc(θ)').includes('\\operatorname{cosec}'));
  assert.ok(pdf.polishEquationTex('y = cosec(θ)').includes('\\operatorname{cosec}'));
  assert.equal(
    pdf.polishEquationTex('∮ B · dℓ = μ_0 I_{enc}'),
    '\\oint B \\cdot d\\ell = \\mu_0 I_{enc}'
  );
  assert.ok(pdf.polishEquationTex('\\frac{d^2y}{dx^2} + \\omega^2 y = 0').includes('\\frac{d^2y}{dx^2}'));
  assert.ok(pdf.polishEquationTex('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}').includes('\\begin{pmatrix}'));
});

test('splitFormulaAndDescription separates legends without stripping mathematical parentheses', () => {
  const { pdf } = loadPdfHelpers();
  const s1 = pdf.splitFormulaAndDescription('F/l = I × B (F/l: force per unit length in N/m)');
  assert.equal(s1.formula, 'F/l = I × B');
  assert.equal(s1.description, 'F/l: force per unit length in N/m');

  // Must NOT strip math function arguments or fractions
  const s2 = pdf.splitFormulaAndDescription('f(x) = \\frac{a + b}{c + d}');
  assert.equal(s2.formula, 'f(x) = \\frac{a + b}{c + d}');
  assert.equal(s2.description, '');

  const s3 = pdf.splitFormulaAndDescription('F = qvB \\sin(\\theta)');
  assert.equal(s3.formula, 'F = qvB \\sin(\\theta)');
  assert.equal(s3.description, '');

  const s4 = pdf.splitFormulaAndDescription('I_L = \\frac{V_{TH}}{R_{TH} + R_L}, where V_{TH} is Thevenin voltage');
  assert.equal(s4.formula, 'I_L = \\frac{V_{TH}}{R_{TH} + R_L}');
  assert.equal(s4.description, 'where V_{TH} is Thevenin voltage');
});

test('parseFormulaEntry handles both legacy strings and structured formula objects', () => {
  const { pdf, adapter } = loadPdfHelpers();

  const legacy = pdf.parseFormulaEntry(
    'Magnetic Field of a Long, Straight Wire: B = \\frac{\\mu_0 I}{2\\pi R} (B: field magnitude (T), I: current (A), R: distance (m). Assume air or vacuum.)'
  );
  assert.equal(legacy.title, 'Magnetic Field of a Long, Straight Wire');
  assert.equal(legacy.equation, 'B = \\frac{\\mu_0 I}{2\\pi R}');
  assert.ok(legacy.condition.toLowerCase().includes('assume air or vacuum'));
  assert.equal(legacy.variables.length, 3);
  assert.equal(legacy.variables[0].unit, 'T');

  const structuredBundle = adapter.adaptBundleForPdf({
    meta: { title: 'Physics Test' },
    notes: {
      topics: [
        {
          heading: 'Magnetic Torque',
          summary: 'A coil in a magnetic field experiences torque.',
          bullets: [],
          formulas: [
            {
              title: 'Torque on a Current Loop',
              equation: '\\tau = NIAB\\sin\\theta',
              variables: [
                { symbol: 'N', meaning: 'Number of turns', unit: '' },
                { symbol: 'I', meaning: 'Current', unit: 'A' },
                { symbol: 'A', meaning: 'Area of one turn', unit: 'm^2' },
              ],
              condition: 'Measure θ from the coil normal to B.',
            },
          ],
          examples: [],
          callout: '',
        },
      ],
      keyTakeaways: [],
    },
  });
  const adaptedFormula = structuredBundle.notes.topics[0].formulas[0];
  assert.equal(typeof adaptedFormula, 'object');
  assert.equal(adaptedFormula.title, 'Torque on a Current Loop');
  assert.equal(adaptedFormula.variables.length, 3);
  const parsedObj = pdf.parseFormulaEntry(adaptedFormula);
  assert.equal(parsedObj.title, 'Torque on a Current Loop');
  assert.equal(parsedObj.variables[2].unit, 'm²');
});

test('parseMarkdownRuns removes raw **bold** and *italic* while keeping math multiplication intact', () => {
  const { pdf } = loadPdfHelpers();
  const runs = pdf.parseMarkdownRuns('**Magnetic poles**: Like poles *repel* each other.');
  assert.equal(runs.some((r: any) => r.bold && r.text === 'Magnetic poles'), true);
  assert.equal(runs.some((r: any) => r.italic && r.text === 'repel'), true);
  assert.equal(runs.map((r: any) => r.text).join(''), 'Magnetic poles: Like poles repel each other.');

  const mul = pdf.parseMarkdownRuns('Evaluate 2 * 3 + 4 * 5.');
  assert.equal(mul.length, 1);
  assert.equal(mul[0].text, 'Evaluate 2 * 3 + 4 * 5.');
});

test('formatProseScripts renders clean Unicode subscripts and superscripts in prose', () => {
  const { pdf } = loadPdfHelpers();
  assert.equal(pdf.formatProseScripts('Permeability μ_0 in T·m/A'), 'Permeability μ₀ in T·m/A');
  assert.equal(pdf.formatProseScripts('Currents I_1 and I_2 in m^2'), 'Currents I₁ and I₂ in m²');
  assert.equal(pdf.formatProseScripts('Constant 4π × 10^-7'), 'Constant 4π × 10⁻⁷');
  assert.equal(pdf.formatProseScripts('Kinetic energy K_E in J'), 'Kinetic energy Kₑ in J');
});

test('preserves vector cross products, renders upright SI units, parses bolded titles and Amperes (A)', () => {
  const { pdf } = loadPdfHelpers();

  // Vector cross product must keep \times
  assert.equal(
    pdf.polishEquationTex('\\vec{F} = q(\\vec{v} \\times \\vec{B})'),
    '\\vec{F} = q(\\vec{v} \\times \\vec{B})'
  );

  // Trailing SI units wrapped in \mathrm{...}
  assert.equal(
    pdf.polishEquationTex('c = 3 × 10^8 m/s'),
    'c = 3 \\times 10^8 \\,\\mathrm{m/s}'
  );
  assert.equal(
    pdf.polishEquationTex('μ_0 ≈ 4π × 10^{-7} T·m/A'),
    '\\mu_0 \\approx 4\\pi \\times 10^{-7} \\,\\mathrm{T\\cdot m/A}'
  );

  // Bolded title formats (`**Title**:` and `**Title:**`) and unit `in A` (Amperes)
  const f1 = pdf.parseFormulaEntry(
    '**Magnetic Force**: F = I × l × B × sin θ (F: force in N, I: current in A, l: length in m, B: magnetic field in T)'
  );
  assert.equal(f1.title, 'Magnetic Force');
  assert.equal(f1.equation, 'F = I × l × B × sin θ');
  assert.equal(f1.variables[1].symbol, 'I');
  assert.equal(f1.variables[1].unit, 'A');

  const f2 = pdf.parseFormulaEntry(
    '**Force between parallel wires:** F = \\frac{μ_0 I_1 I_2 ℓ}{2πR} (I_1, I_2: currents in A, R: separation in m)'
  );
  assert.equal(f2.title, 'Force between parallel wires');
  assert.equal(f2.equation, 'F = \\frac{μ_0 I_1 I_2 ℓ}{2πR}');
  assert.ok(f2.description.includes('I₁, I₂: currents in A'));
});

test('notebook-formatter renders nested LaTeX fractions, roots, and Greek subscripts cleanly', () => {
  const makeEl = (tag: string): any => ({
    tag,
    className: '',
    attrs: {} as Record<string, string>,
    children: [] as any[],
    textContent: '',
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    append(...items: any[]) { this.children.push(...items); },
    appendChild(item: any) { this.children.push(item); },
  });
  const mockWin: Record<string, any> = {};
  const mockDoc: Record<string, any> = {
    createElement: makeEl,
    createTextNode: (text: string) => ({ text }),
  };
  const code = fs.readFileSync(path.join(process.cwd(), 'js', 'shared', 'notebook-formatter.js'), 'utf8');
  vm.runInNewContext(code, { window: mockWin, document: mockDoc });
  const fmt = mockWin.LazyNotesFormatter;

  for (const expr of [
    'B = \\frac{u_0 × I}{2 × π × R}',
    'B = \\\\frac{u_0 × I}{2 × π × R}',
    'B = \\frac{\\mu_{0} I}{2\\pi R}',
    'B = \\frac{u_{0} × I}{2 × π × R}',
    'B = \\frac {u_0 × I}{2 × π × R}',
    'v = \\sqrt{\\frac{2 K_{E}}{m}}',
  ]) {
    const root = makeEl('div');
    fmt.appendMathTokens(root, expr);
    const json = JSON.stringify(root.children);
    assert.ok(json.includes('nb-frac'), `Expected stacked fraction for: ${expr}`);
    assert.ok(!json.includes('frac{') && !json.includes('frac '), `Raw \\frac leaked for: ${expr}`);
    assert.ok(!json.includes('\\mu'), `Raw \\mu leaked for: ${expr}`);
  }
});
