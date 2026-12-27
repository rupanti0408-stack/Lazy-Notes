import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

test('Pages clean paths preserve login destination and only valid note IDs', () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const location = {pathname:'/generate',search:'?noteId='+id+'&bad=yes'};
  const window:any = {location};
  vm.runInNewContext(fs.readFileSync('js/shared/router-guard.js','utf8'),{window,URLSearchParams});
  const router = window.LazyNotesRouter;
  assert.equal(router.getCurrentRelativeRoute(),'generate.html?noteId='+id);
  for (const name of ['dashboard','favourites','generate','my-notes','settings']) {
    for (const suffix of ['', '.html']) {
      assert.equal(router.sanitizeNextUrl('/'+name+suffix),name+'.html');
    }
  }
  for (const value of ['//bad','/../settings','https://bad','/login','/settings%2f','/settings.html.html']) {
    assert.equal(router.sanitizeNextUrl(value,'blocked'),'blocked');
  }
});

test('Public build includes only expected files and resolves local HTML and CSS assets', () => {
  execFileSync(process.execPath,['scripts/build.mjs']);
  const files = new Set(fs.readFileSync('scripts/public-files.txt','utf8').trim().split(/\r?\n/));
  for (const name of files) {
    assert.doesNotMatch(name,/^(?:supabase|tests|scratch|scripts|\.|lazy-pdf\/.*\.html)/);
    if (!/\.(html|css)$/.test(name)) continue;
    const content = fs.readFileSync(path.join('dist', name),'utf8');
    const re = name.endsWith('html') ? /\b(?:src|href|poster)=["']([^"']+)["']/gi : /url\(\s*['"]?([^'")]+)['"]?\s*\)/gi;
    for (const [,ref] of content.matchAll(re)) {
      const url = new URL(ref,'https://local.test/'+name);
      if (url.origin !== 'https://local.test') continue;
      const target = url.pathname.slice(1) || 'index.html';
      assert.ok(files.has(target)||files.has(target+'.html'),name+' -> '+ref);
    }
  }
  for (const p of ['js/shared/lazy-deps.js','lazy-pdf/tex-svg.js','lazy-pdf/lazy-notes-pdf.js','lazy-pdf/jspdf.umd.min.js','lazy-pdf/math-config.js']) assert.ok(files.has(p));
});

test('The homepage advertises a real production URL and a published preview image', () => {
  const html = fs.readFileSync('index.html','utf8');
  const origin = 'https://lazy-notes.pages.dev/';
  const asset = 'assets/images/og-preview.png';
  assert.ok(!html.includes('REPLACE_WITH_PRODUCTION_DOMAIN'));
  assert.ok(html.includes('<link rel="canonical" href="'+origin+'"'));
  assert.ok(html.includes('property="og:url" content="'+origin+'"'));
  for (const tag of ['property="og:image"', 'name="twitter:image"']) {
    assert.ok(html.includes(tag+' content="'+origin+asset+'"'), tag);
  }
  assert.ok(fs.readFileSync('scripts/public-files.txt','utf8').split(/\r?\n/).includes(asset));
  const png = fs.readFileSync(asset);
  assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)], [1200,630]);
});
