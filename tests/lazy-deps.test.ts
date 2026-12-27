import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadLazyDepsHarness(options?: { failOnce?: string }) {
  const loadedScripts: string[] = [];
  let failedOnce = false;
  let startupResolved = false;

  const head = {
    appendChild(script: any) {
      const src = String(script.src);
      queueMicrotask(() => {
        if (options?.failOnce && src === options.failOnce && !failedOnce) {
          failedOnce = true;
          script._emit('error');
          return;
        }
        loadedScripts.push(src);
        if (src.includes('jspdf.umd.min.js')) {
          mockWindow.jspdf = { jsPDF: function () {} };
        } else if (src.includes('math-config.js')) {
          mockWindow.MathJax = { startup: { typeset: false } };
        } else if (src.includes('tex-svg.js')) {
          mockWindow.MathJax.tex2svg = (tex: string) => ({ tex });
          mockWindow.MathJax.startup = {
            promise: Promise.resolve().then(() => {
              startupResolved = true;
            })
          };
        } else if (src.includes('lazy-notes-pdf.js')) {
          mockWindow.LazyNotesPDF = {
            downloadStudyNotesPDF: (b: unknown) => b,
            cancelExport: () => {}
          };
        }
        script._emit('load');
      });
    }
  };

  const mockWindow: Record<string, any> = {};
  const mockDoc: Record<string, any> = {
    head,
    documentElement: head,
    querySelector: () => null,
    createElement: () => {
      const listeners = new Map<string, Function[]>();
      return {
        src: '',
        async: false,
        dataset: {} as Record<string, string>,
        addEventListener(type: string, fn: Function) {
          if (!listeners.has(type)) listeners.set(type, []);
          listeners.get(type)!.push(fn);
        },
        _emit(type: string) {
          (listeners.get(type) || []).forEach((fn) => fn());
        },
        remove() {}
      };
    }
  };

  const code = fs.readFileSync(path.join(process.cwd(), 'js', 'shared', 'lazy-deps.js'), 'utf8');
  vm.runInNewContext(code, { window: mockWindow, document: mockDoc, Map, Promise, Error, queueMicrotask });

  return {
    deps: mockWindow.LazyNotesDeps,
    window: mockWindow,
    loadedScripts,
    isStartupResolved: () => startupResolved
  };
}

test('ensureMathJaxReady loads math-config -> tex-svg without loading jsPDF or lazy-notes-pdf', async () => {
  const h = loadLazyDepsHarness();
  const [a, b] = await Promise.all([h.deps.ensureMathJaxReady(), h.deps.ensureMathJaxReady()]);
  assert.equal(a, b);
  assert.equal(h.isStartupResolved(), true);
  assert.deepEqual(h.loadedScripts, ['lazy-pdf/math-config.js', 'lazy-pdf/tex-svg.js']);
  assert.equal(h.window.jspdf, undefined);
});

test('ensurePdfReady loads dependencies in strict order and deduplicates concurrent requests', async () => {
  const h = loadLazyDepsHarness();
  await Promise.all([h.deps.ensurePdfReady(), h.deps.ensurePdfReady()]);
  assert.deepEqual(h.loadedScripts, [
    'lazy-pdf/jspdf.umd.min.js',
    'lazy-pdf/math-config.js',
    'lazy-pdf/tex-svg.js',
    'lazy-pdf/lazy-notes-pdf.js?v=4'
  ]);
  assert.equal(typeof h.window.LazyNotesPDF.__lnRawDownload, 'function');
});

test('ensurePdfReady retries cleanly after a failed script load', async () => {
  const h = loadLazyDepsHarness({ failOnce: 'lazy-pdf/tex-svg.js' });
  await assert.rejects(() => h.deps.ensurePdfReady(), /Failed to load local dependency/);
  await h.deps.ensurePdfReady();
  assert.deepEqual(h.loadedScripts, [
    'lazy-pdf/jspdf.umd.min.js',
    'lazy-pdf/math-config.js',
    'lazy-pdf/tex-svg.js',
    'lazy-pdf/lazy-notes-pdf.js?v=4'
  ]);
});

test('HTML pages defer heavy lazy-pdf scripts and use consistent atomic-theme.css version', () => {
  const deferredPages = ['index.html', 'dashboard.html', 'generate.html', 'my-notes.html', 'favourites.html'];
  for (const pg of deferredPages) {
    const html = fs.readFileSync(path.join(process.cwd(), pg), 'utf8');
    assert.ok(!html.includes('lazy-pdf/tex-svg.js'), `${pg} must not eagerly load tex-svg.js`);
    assert.ok(!html.includes('lazy-pdf/jspdf.umd.min.js'), `${pg} must not eagerly load jspdf.umd.min.js`);
    assert.ok(html.includes('js/shared/lazy-deps.js?v=1'), `${pg} must load lazy-deps.js`);
    assert.ok(html.includes('js/shared/pdf-adapter.js?v=2'), `${pg} must load pdf-adapter.js`);
  }

  const themedPages = [
    'index.html',
    'dashboard.html',
    'generate.html',
    'my-notes.html',
    'favourites.html',
    'settings.html',
    'auth.html',
    'login.html',
    'signup.html',
    'forgot-password.html',
    'reset-password.html'
  ];
  for (const pg of themedPages) {
    const html = fs.readFileSync(path.join(process.cwd(), pg), 'utf8');
    assert.ok(html.includes('css/atomic-theme.css?v=59'), `${pg} must use consistent atomic-theme.css?v=59`);
  }
});
