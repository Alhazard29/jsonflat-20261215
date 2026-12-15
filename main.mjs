import { readdirSync, readFileSync, openSync, writeSync, closeSync, fchmodSync } from 'node:fs';
import { join } from 'node:path';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';

const name = readdirSync(inDir)[0];
const data = JSON.parse(readFileSync(join(inDir, name), 'utf8'));

// Null-prototype objects as maps: keys like __proto__ stay ordinary columns.
// Each row is stored as a flat [column, quotedCell, column, quotedCell, ...]
// array, which measured faster than per-row maps on wide/deep/dense inputs.
const columns = Object.create(null);
const rows = new Array(data.length);

const NEEDS_QUOTE = /[",\n\r]/;
function quote(s) {
  return NEEDS_QUOTE.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function walk(pairs, prefix, obj) {
  for (const key in obj) {
    const value = obj[key];
    const col = prefix === '' ? key : prefix + '.' + key;
    if (value !== null && typeof value === 'object') {
      if (Array.isArray(value)) {
        columns[col] = 1;
        pairs.push(col, quote(JSON.stringify(value)));
      } else {
        walk(pairs, col, value);
      }
    } else if (typeof value === 'string') {
      columns[col] = 1;
      pairs.push(col, quote(value));
    } else {
      // Numbers, booleans and null never need CSV quoting.
      columns[col] = 1;
      pairs.push(col, value === null ? '' : '' + value);
    }
  }
}

for (let i = 0; i < data.length; i++) {
  const pairs = [];
  walk(pairs, '', data[i]);
  rows[i] = pairs;
}

const cols = Object.keys(columns).sort();
const index = Object.create(null);
for (let i = 0; i < cols.length; i++) index[cols[i]] = i;

const outName = name.endsWith('.in') ? name.slice(0, -3) + '.out' : name + '.out';
const fd = openSync(join(outDir, outName), 'w', 0o644);
fchmodSync(fd, 0o644); // umask may narrow the creation mode; file only, never the directory

// Write in large pieces; sparse rows use a holed array whose join(',')
// renders the holes as empty cells without a fill pass.
let buf = cols.map(quote).join(',') + '\n';
for (let i = 0; i < rows.length; i++) {
  const pairs = rows[i];
  const cells = new Array(cols.length);
  for (let j = 0; j < pairs.length; j += 2) cells[index[pairs[j]]] = pairs[j + 1];
  buf += cells.join(',') + '\n';
  if (buf.length >= 262144) {
    writeSync(fd, buf);
    buf = '';
  }
}
if (buf !== '') writeSync(fd, buf);
closeSync(fd);
