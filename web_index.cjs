// Keep the complete rotation as fallback, plus small batches of dated previews.
const {collectPassages,profileStats,pickReview,chapterTitle,fingerprint,materialCounts} = require('./passages.js');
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
const firstDay=Math.floor(Date.now()/86400000/15)*15;
function card({b,hash,label,text}) {
  const [,,,i,kind]=hash.split('/');
  const s=b.sections[i];
  const key=b.id+'/'+i+'/'+fingerprint(chapterTitle(s))+(kind?'/'+kind+'/'+fingerprint(text):'');
  const title=b.metadata.displayTitle+' · '+chapterTitle(s)+' · '+
    (kind==='popular'?'熱門劃線':kind?'我的劃線':'章節');
  return {hash,label,key,title,text:Array.from(text).slice(0,165).join('')+(Array.from(text).length>165?'…':'')};
}
const batches=Array.from({length:8},(_,n)=>Array.from({length:15},(_,i)=>
  pickReview({own,hot,chapters},firstDay+n*15+i).map(card)));
process.stdout.write(JSON.stringify({
  firstDay,batches,counts:books.map(materialCounts),
  profile:profileStats(stats),
  rotation:{own:own.map(compact),hot:hot.map(compact),chapters:chapters.map(compact)}
}));
