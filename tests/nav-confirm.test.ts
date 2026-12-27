import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

function loadNavConfirmHarness() {
  const listeners = {
    window: new Map<string, Set<Function>>(),
    document: new Map<string, Set<Function>>()
  };

  class MockElement {
    tagName: string;
    className = '';
    id = '';
    type = '';
    textContent = '';
    src = '';
    alt = '';
    width = 0;
    height = 0;
    decoding = '';
    hidden = false;
    attrs = new Map<string, string>();
    children: MockElement[] = [];
    ev = new Map<string, Function[]>();
    classList = {
      set: new Set<string>(),
      add: (...names: string[]) => names.forEach((n) => this.classList.set.add(n)),
      remove: (...names: string[]) => names.forEach((n) => this.classList.set.delete(n)),
      contains: (n: string) => this.classList.set.has(n)
    };
    offsetWidth = 100;
    focused = false;
    constructor(tagName: string) {
      this.tagName = tagName.toUpperCase();
    }
    setAttribute(k: string, v: string) {
      this.attrs.set(k, v);
    }
    getAttribute(k: string) {
      return this.attrs.has(k) ? this.attrs.get(k)! : null;
    }
    hasAttribute(k: string) {
      return this.attrs.has(k);
    }
    appendChild(child: MockElement) {
      this.children.push(child);
      return child;
    }
    addEventListener(type: string, fn: Function) {
      if (!this.ev.has(type)) this.ev.set(type, []);
      this.ev.get(type)!.push(fn);
    }
    click() {
      (this.ev.get('click') || []).forEach((fn) => fn({ target: this }));
    }
    focus() {
      this.focused = true;
      mockDoc.activeElement = this;
    }
    contains(node: unknown): boolean {
      if (node === this) return true;
      return this.children.some((c) => c.contains(node));
    }
  }

  const body = new MockElement('body');
  const mockLocation = {
    href: 'http://localhost:8000/generate.html',
    origin: 'http://localhost:8000',
    pathname: '/generate.html',
    search: '',
    hash: ''
  };

  const mockWindow: Record<string, any> = {
    location: mockLocation,
    requestAnimationFrame: (cb: Function) => cb(),
    setTimeout: (cb: Function) => {
      cb();
      return 1;
    },
    clearTimeout: () => {},
    addEventListener: (type: string, fn: Function) => {
      if (!listeners.window.has(type)) listeners.window.set(type, new Set());
      listeners.window.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Function) => {
      listeners.window.get(type)?.delete(fn);
    }
  };

  const mockDoc: Record<string, any> = {
    body,
    activeElement: null,
    createElement: (tag: string) => new MockElement(tag),
    addEventListener: (type: string, fn: Function) => {
      if (!listeners.document.has(type)) listeners.document.set(type, new Set());
      listeners.document.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: Function) => {
      listeners.document.get(type)?.delete(fn);
    }
  };

  const code = fs.readFileSync(path.join(process.cwd(), 'js', 'shared', 'nav-confirm.js'), 'utf8');
  vm.runInNewContext(code, {
    window: mockWindow,
    document: mockDoc,
    URL,
    Promise,
    setTimeout: mockWindow.setTimeout,
    clearTimeout: mockWindow.clearTimeout
  });

  function dispatchWindow(type: string, event: Record<string, any> = {}) {
    (listeners.window.get(type) || new Set()).forEach((fn) => fn(event));
  }

  function dispatchClick(anchorHref: string) {
    let prevented = false;
    const anchor = new MockElement('a');
    anchor.setAttribute('href', anchorHref);
    (anchor as any).href = new URL(anchorHref, mockLocation.href).href;
    const event = {
      defaultPrevented: false,
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      target: {
        closest: (sel: string) => (sel === 'a[href]' ? anchor : null)
      },
      preventDefault() {
        prevented = true;
        this.defaultPrevented = true;
      },
      stopPropagation() {}
    };
    (listeners.document.get('click') || new Set()).forEach((fn) => fn(event));
    return { prevented, event };
  }

  function dispatchKey(key: string) {
    let prevented = false;
    const event = {
      key,
      shiftKey: false,
      preventDefault() {
        prevented = true;
      },
      stopPropagation() {}
    };
    (listeners.document.get('keydown') || new Set()).forEach((fn) => fn(event));
    return { prevented };
  }

  function getModalElements() {
    const backdrop = body.children[0];
    const dialog = backdrop?.children[0];
    const title = dialog?.children[1];
    const desc = dialog?.children[2];
    const actions = dialog?.children[3];
    const stayBtn = actions?.children[0];
    const leaveBtn = actions?.children[1];
    return { backdrop, dialog, title, desc, stayBtn, leaveBtn };
  }

  return {
    guard: mockWindow.LazyNotesNavGuard,
    location: mockLocation,
    listeners,
    dispatchWindow,
    dispatchClick,
    dispatchKey,
    getModalElements
  };
}

test('Option B: nav-confirm detaches beforeunload when clean/saved and never double-prompts on internal leave', async () => {
  const h = loadNavConfirmHarness();
  let mode: 'clean' | 'generating' | 'unsaved' = 'clean';

  h.guard.register(() => {
    if (mode === 'generating') {
      return {
        mode: 'generating',
        title: 'Leaving already?',
        description: 'Your notes are still being generated. Leaving this page may interrupt the process.',
        stayLabel: 'Stay here',
        leaveLabel: 'Leave anyway'
      };
    }
    if (mode === 'unsaved') {
      return {
        mode: 'unsaved',
        title: 'Unsaved study notes',
        description: 'Unsaved notes description',
        stayLabel: 'Stay here',
        leaveLabel: 'Leave anyway'
      };
    }
    return null;
  });

  // 1. Clean state: zero beforeunload listeners, normal navigation unblocked
  assert.equal(h.listeners.window.get('beforeunload')?.size || 0, 0);
  const cleanClick = h.dispatchClick('dashboard.html');
  assert.equal(cleanClick.prevented, false);

  // 2. Generating state: beforeunload attached, internal click opens custom modal
  mode = 'generating';
  h.guard.syncBeforeUnload();
  assert.equal(h.listeners.window.get('beforeunload')?.size, 1);

  const genClick = h.dispatchClick('dashboard.html');
  assert.equal(genClick.prevented, true);
  const m1 = h.getModalElements();
  assert.equal(m1.title.textContent, 'Leaving already?');
  assert.equal(m1.stayBtn.focused, true);

  // 3. Duplicate click while modal open does not create a second modal
  const dupClick = h.dispatchClick('my-notes.html');
  assert.equal(dupClick.prevented, true);
  assert.equal(h.getModalElements().backdrop.children.length, 1);

  // 4. Escape closes modal and keeps beforeunload active
  h.dispatchKey('Escape');
  assert.equal(h.listeners.window.get('beforeunload')?.size, 1);

  // 5. Confirm "Leave anyway" detaches beforeunload & bypasses native popup before navigating
  h.dispatchClick('my-notes.html');
  h.getModalElements().leaveBtn.click();
  await Promise.resolve();
  assert.equal(h.listeners.window.get('beforeunload')?.size || 0, 0);
  assert.equal(h.location.href, 'http://localhost:8000/my-notes.html');

  // 6. pageshow (bfcache Back/Forward) re-arms guard when still unsaved
  mode = 'unsaved';
  h.dispatchWindow('pageshow');
  assert.equal(h.listeners.window.get('beforeunload')?.size, 1);

  // 7. After saving notes (mode -> clean), beforeunload immediately detaches
  mode = 'clean';
  h.guard.syncBeforeUnload();
  assert.equal(h.listeners.window.get('beforeunload')?.size || 0, 0);
  assert.equal(h.dispatchClick('favourites.html').prevented, false);

  h.guard.unregister();
  assert.equal(h.listeners.window.get('beforeunload')?.size || 0, 0);
  assert.equal(h.listeners.document.get('click')?.size || 0, 0);
  assert.equal(h.listeners.window.get('pageshow')?.size || 0, 0);
});

test('Option B: navigate() routes command-palette jumps through guard and leaves cleanly when unguarded', async () => {
  const h = loadNavConfirmHarness();
  let guarded = true;

  h.guard.register(() =>
    guarded
      ? {
          mode: 'unsaved',
          title: 'Unsaved study notes',
          description: 'Unsaved notes description',
          stayLabel: 'Stay here',
          leaveLabel: 'Leave anyway'
        }
      : null
  );

  h.guard.navigate('settings.html');
  assert.equal(h.location.href, 'http://localhost:8000/generate.html');
  assert.equal(h.getModalElements().title.textContent, 'Unsaved study notes');

  h.getModalElements().leaveBtn.click();
  await Promise.resolve();
  assert.equal(h.location.href, 'http://localhost:8000/settings.html');

  // When saved/clean, navigate() jumps immediately
  h.location.href = 'http://localhost:8000/generate.html';
  guarded = false;
  h.guard.syncBeforeUnload();
  h.guard.navigate('dashboard.html');
  assert.equal(h.location.href, 'http://localhost:8000/dashboard.html');

  h.guard.unregister();
});

test('Option B: generate-page.js syncs nav guard immediately after save, cancel, and generate-new', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'js', 'pages', 'generate-page.js'), 'utf8');
  assert.ok(src.includes('window.LazyNotesNavGuard.register(getNavigationGuardState)'));
  assert.ok(!src.includes('window.confirm('), 'No native window.confirm should remain in generate-page.js');
  assert.ok(!src.includes("addEventListener('beforeunload'"), 'No raw beforeunload should remain in generate-page.js');
  assert.equal((src.match(/syncNavGuard\(\);/g) || []).length >= 6, true);
  assert.ok(src.includes('state.activeSavedNoteId = res && res.note && res.note.id'));
  assert.ok(!src.includes('handleSaveNote({ auto: true })'), 'Notes must not auto-save without user action');
});

test('Navigation guard recognizes the same Pages URL with and without .html', () => {
  const h = loadNavConfirmHarness();
  h.location.pathname = '/generate';
  h.location.href = 'http://localhost:8000/generate';
  h.guard.navigate('generate.html');
  assert.equal(h.location.href,'http://localhost:8000/generate');
});
