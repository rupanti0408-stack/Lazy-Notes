import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {hasSecret} from './scan.mjs';

const root = fs.realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const out = path.join(root, 'dist');
const files = new Set(fs.readFileSync(path.join(root, 'scripts/public-files.txt'), 'utf8').trim().split(/\r?\n/));
const publicPath = /^(?:_headers|[\w-]+\.html|js\/(?:pages\/|shared\/)?[\w-]+\.js|css\/[\w-]+\.css|assets\/(?:icons|images|videos)\/[\w-]+\.(?:svg|webp|png|mp4)|lazy-pdf\/(?:[\w.-]+\.js|[\w-]+-LICENSE\.txt))$/;
for (const name of ['index.html', '404.html', '_headers']) {
  if (!files.has(name)) throw Error('Missing required file: ' + name);
}
for (const name of files) {
  if (!publicPath.test(name)) throw Error('Unexpected public path: ' + name);
  const source = path.join(root, name);
  if (fs.realpathSync(source) !== source || !fs.statSync(source).isFile()) throw Error('Invalid file: ' + name);
  if (hasSecret(source)) throw Error('Possible secret in ' + name);
}
// Reject stale files and symlinks instead of deleting arbitrary local data.
function checkOutput(dir) {
  if (fs.lstatSync(dir).isSymbolicLink()) throw Error('Unexpected output symlink');
  for (const entry of fs.readdirSync(dir, {withFileTypes:true})) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) checkOutput(p);
    else if (!entry.isFile() || !files.has(path.relative(out,p).split(path.sep).join('/')) || fs.statSync(p).nlink > 1)
      throw Error('Review unexpected output before rebuilding: ' + p);
  }
}
fs.mkdirSync(out,{recursive:true});
checkOutput(out);
for (const name of files) {
  const dest = path.join(out,name);
  fs.mkdirSync(path.dirname(dest),{recursive:true});
  fs.copyFileSync(path.join(root,name),dest);
}
console.log('Built ' + files.size + ' public files in dist/');
