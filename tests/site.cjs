const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
const path = require('node:path'), crypto = require('node:crypto');
const filename = process.argv[2] || '.weread-local/index.html';
const html = fs.readFileSync(filename, 'utf8');
const data = html.match(/id="book">([\s\S]*?)<\/script>/)[1];
const nodes = new Map();
function node(id) {
 if (!nodes.has(id)) nodes.set(id, {style:{},textContent:id==='#book'?data:'',innerHTML:''});
 return nodes.get(id);
}
let focused, scrolled;
const document = {querySelector:node,querySelectorAll:()=>[],addEventListener(){},
 getElementById(id) {
   if(!node('#content').innerHTML.includes('id="'+id+'"')) return null;
   return {focus(){focused=id},scrollIntoView(){scrolled=id}};
 }};
const ctx = {document,window:{addEventListener(){},scrollTo(){},innerWidth:1200,innerHeight:900},location:{hash:'#library'}};
const source = html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
assert(source.includes('function chapterReview'));
vm.runInNewContext(source+'\nthis.app={render,showPreview,books,escape}',ctx);
const library=JSON.parse(data);
if(library.rotationAsset) {
  assert(!library.books.some(b=>b.sections));
  assert(Buffer.byteLength(html)<180000);
  assert.equal(node('#content').innerHTML.split('class="book-card"').length-1, library.books.length);
  function part(asset) {
    const raw=fs.readFileSync(path.join(path.dirname(filename),asset),'utf8');
    assert.equal(asset,'volumes/'+crypto.createHash('sha256').update(raw).digest('hex').slice(0,24)+'.js');
    return JSON.parse(raw.match(/^receivePart\(([\s\S]*)\);/)[1]);
  }
  for(const [i,b] of library.books.entries()) {
    const full=part(b.asset);
    assert.equal(full.id,b.id);
    Object.assign(ctx.app.books[i],full);
    Object.assign(b,full);
  }
  ctx.compact=part(library.rotationAsset);
  ctx.summary=part(library.profileAsset);
  const compare = vm.runInNewContext(`(()=>{
    const rotation=()=>JSON.stringify(Array.from({length:365},(_,i)=>dailyItems(20900+i).map(x=>x.hash)));
    const original=rotation(), profile=profileView();
    readingPool=expandRotation(compact);site.profile=summary;
    return original===rotation() && profile===profileView();
  })()`,ctx);
  assert(compare,'on-demand review index must match offline rotation and profile');
}
let links=0, reviews=0, books=0;
function route(hash) {ctx.location.hash=hash;ctx.app.render();return node('#content').innerHTML}
function preview(hash,text) {
 ctx.app.showPreview({hash,getBoundingClientRect(){return {left:10,bottom:10}},setAttribute(){}});
 assert.equal(node('#link-preview').textContent,text);
}
for(const b of ctx.app.books) {
 const base='#book/'+b.id+'/';
 const home=route(base+'home'); books++;
 const chapters=b.sections;
 for(const [i,s] of chapters.entries()){
   if (!s.highlightReview)continue;
   const url=base+'chapter/'+i;
   const page=route(url);
   assert(s.chapterSynthesis,url);
   assert(page.includes('章節摘要')&&page.includes(ctx.app.escape(s.chapterSynthesis)),url);
   preview(url,s.chapterSynthesis);
   if(s.aliasOf==null)assert(home.includes(ctx.app.escape(s.chapterSynthesis)),url);
   reviews++;
   for(const ref of s.synthesisSources || s.highlightReview.points){
     const j=ref.chapter??i;
     const path=base+'chapter/'+j+'/'+ref.kind+'/'+ref.index;
     const target=ref.kind+'-'+ref.index;
     const t=chapters[j];
     const text=ref.kind==='highlight'? t.highlights.concat(t.syncedHighlights||[])[ref.index]: t.popularHighlights[ref.index].text;
     assert(text && page.includes('href="'+path+'"'),path);
     preview(path,text);
     focused=scrolled=null;
     const result=route(path);
     assert.equal(focused,target);
     assert.equal(scrolled,target);
     assert(result.includes(ctx.app.escape(text)),path);
     links++;
   }
 }
}
console.log({books,reviews,links});

let deep=0, concepts=0, references=0;
for(const b of ctx.app.books) {
  const base='#book/'+b.id+'/';
  const home=route(base+'home');
  if(!b.highlightSynthesis) continue; // Newly imported books may be awaiting review.
  assert(Object.keys(b.concepts).length,b.id);
  const kinds=new Set();
  for(const [i,name] of Object.keys(b.concepts).entries()) {
    concepts++;
    const page=route(base+'concept/'+i);
    assert(page.includes(ctx.app.escape(name)) && page.includes(base+'chapter/'),name);
    for(const r of b.conceptSources?.[name]||[]) {
      const path=base+'chapter/'+r.chapter+'/'+r.kind+'/'+r.index;
      const s=b.sections[r.chapter];
      const text=r.kind==='popular'?s.popularHighlights[r.index].text:s.highlights.concat(s.syncedHighlights||[])[r.index];
      assert(text && page.includes('href="'+path+'"'),path);
      assert(s.concepts.includes(i));
      preview(path,text);
      if(b.deepReview) assert(home.includes('href="'+path+'"'),path);
      kinds.add(r.kind);
      references++;
    }
  }
  if(b.deepReview) {
    deep++;
    assert.equal(kinds.size,2,b.id);
    assert(home.includes(ctx.app.escape(b.deepReview.question)));
    for(const p of b.deepReview.points) assert(home.includes(ctx.app.escape(p.text)));
  }
}
console.log({deep,concepts,references});

const authors=new Set();
for(const t of library.crossBookTopics) {
  const view=route('#topic/'+t.id);
  assert(view.includes(t.comparison.question));
  for(const side of t.comparison.sides) {
    const s=t.sources.find(v=>v.book===side.book);
    assert(view.includes(side.text) && view.includes('#book/'+side.book+'/chapter/'+s.chapter+'/highlight/'+s.highlight));
  }
  const graph=route('#graph/topic/'+t.id);
  for(const r of t.relations) assert(graph.includes('#graph/topic/'+r.topic));
  for(const s of t.sources) {
    assert(graph.includes('#graph/book/'+s.book));
    assert(route('#graph/book/'+s.book).includes('#graph/topic/'+t.id));
  }
}
for(const b of library.books){
  const graph=route('#graph/book/'+b.id);
  for(const [i,name] of Object.keys(b.concepts).entries())assert(graph.includes('#book/'+b.id+'/concept/'+i),name);
  for(const a of b.metadata.authors){
    const hash='#author/'+encodeURIComponent(a);
    authors.add(a);
    assert(graph.includes(hash) && route('#authors').includes(hash));
    assert(route(hash).includes('#book/'+b.id+'/home'),hash);
  }
}
console.log({authors:authors.size,comparisons:library.crossBookTopics.length,graphNodes:library.crossBookTopics.length+library.books.length});

const daily = route('#daily');
assert.equal(daily,route('#daily'));
assert.equal((daily.match(/class="daily"/g)||[]).length,6);
assert(route('#profile').includes('同書同句'));
assert(route('#saved').includes('最近閱讀'));
const history = vm.runInNewContext('Array.from({length:30}, (_,i) => dailyItems(21000+i).map(x=>x.hash))',ctx);
for (const day of history) {
  assert.equal(day.length,6);
  assert.equal(new Set(day.slice(0,5).map(hash=>hash.split('/')[1])).size,5);
  for(const path of day.slice(0,5)) {
    const page=route(path);
    const [, , , , kind, index] = path.split('/');
    if(kind) assert(page.includes('id="'+kind+'-'+index+'"'));
  }
}
assert(new Set(history.flatMap(day=>day.slice(0,5))).size>=135);
console.log('Daily review, progress, profile and 30-day rotation passed');
