// Produce references, not a second copy of the highlighted passages.
const {collectPassages,profileStats} = require('./passages.js');
const books = JSON.parse(require('node:fs').readFileSync(0,'utf8'));
const {stats,own,hot,chapters}=collectPassages(books);
const seen=new Set(), repeated=new Map();
for(const row of [...own,...hot]) {
  if(seen.has(row.k)) repeated.set(row.k,repeated.size+1);
  seen.add(row.k);
}
function compact({hash,k,b}) {
  const parts=hash.split('/');
  const record=[books.indexOf(b), Number(parts[3])];
  if(k) record.push(Number(parts[5]));
  if(repeated.has(k)) record.push(repeated.get(k));
  return record;
}
process.stdout.write(JSON.stringify({
  profile:profileStats(stats),
  rotation:{own:own.map(compact),hot:hot.map(compact),chapters:chapters.map(compact)}
}));
