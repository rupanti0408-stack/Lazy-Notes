import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const patterns = [
  /(?:sb_secret_|AIza|gh[pousr]_|github_pat_|sk-proj-|sk_live_|xox[baprs]-)[\w-]{16,}/,
  /(?:AKIA|ASIA)[A-Z0-9]{16}/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /(?:GEMINI_API_KEY|SUPADATA_API_KEY|LAZY_NOTES_KEK_V\d+|SUPABASE_SERVICE_ROLE_KEY|CLIENT_SECRET)\s*['"]?\s*[:=]\s*['"]?[A-Za-z0-9_+/.=-]{20,}/i
];
export function hasSecret(file) {
  if (/\.(?:png|mp4|webp)$/i.test(file)) return false;
  let text = fs.readFileSync(file,'utf8');
  // Ignore only the exact example values and the deliberately unsigned test fixture.
  if (path.basename(file) === '.env.example') {
    text = text.replace(/=(?:your_google_ai_studio_gemini_api_key|your_supadata_free_tier_api_key|replace_with_32_byte_base64_master_key)$/gm,'');
  }
  if (path.basename(file) === 'encryption.test.ts') {
    text = text.replaceAll('sb_secret_' + 'example_opaque_key_123', '').replace(/const legacyJwt = 'eyJ[\w-]+\.[\w-]+\.sig123';/g,'');
  }
  if (patterns.some(re=>re.test(text))) return true;
  for (const m of text.matchAll(/eyJ[\w-]+\.([\w-]+)\.[\w-]+/g)) {
    try {
      if (JSON.parse(Buffer.from(m[1],'base64url').toString()).role !== 'anon') return true;
    } catch { return true; }
  }
  return false;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let count = 0;
  function scan(dir) {
    for (const item of fs.readdirSync(dir,{withFileTypes:true})) {
      if (['.git','.temp','.wrangler','node_modules','scratch'].includes(item.name)) continue;
      const file = path.join(dir,item.name);
      if (item.isDirectory()) scan(file);
      else if (item.isFile()) {
        count++;
        if (hasSecret(file)) {
          console.error('Review possible credential in ' + file);
          process.exitCode = 1;
        }
      }
    }
  }
  scan('.');
  console.log('Checked ' + count + ' files (text patterns only)');
}
