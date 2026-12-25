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
vm.runInNewContext(source+'\nthis.app={render,showPreview,books,escape,materialCounts,resolveItem,dailyItems,orderSections,secondary,ancillary,indexModel,sectionPicks,minutePlan,fivePlan,compareLines,sourceHash,rowText,lineKey}',ctx);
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
  for(const book of ctx.app.books) {
    assert.deepEqual(JSON.parse(JSON.stringify(ctx.app.materialCounts(book))),JSON.parse(JSON.stringify(book.counts)),book.id);
  }
  for(const topic of library.crossBookTopics) {
    assert(!topic.cases && topic.menu.length);
    const {details,rows:excerpts}=part(topic.excerptAsset);
    assert.equal(topic.contrast,details.comparison.contrast);
    Object.assign(topic,details);
    ctx.topic=topic;
    vm.runInNewContext('Object.assign(crossBookTopicsById.get(topic.id),topic)',ctx);
    topic.sources.forEach(({book,chapter,highlight},i)=>{
      const s=library.books.find(b=>b.id===book).sections[chapter];
      assert.deepEqual(excerpts[i],[s.title,s.highlights[highlight]]);
    });
  }
  let day=library.firstDay;
  for(const asset of library.dailyAssets) {
    const batch=part(asset);
    assert.equal(batch.length,15);
    for(const cards of batch) {
      const originals=ctx.app.dailyItems(day++).filter(r=>r.b);
      assert.equal(cards.length,originals.length);
      cards.forEach((card,i)=>{
        assert.equal(card.hash,originals[i].hash);
        const orig=ctx.app.resolveItem(card.hash);
        assert.equal(card.key,orig.key);
        assert.equal(card.title,orig.title);
        assert(orig.text.startsWith(card.text.replace(/…$/,'')));
      });
    }
  }
  ctx.minutes=part(library.minuteAsset);
  ctx.guides=library.guides.map(g=>({...g,data:part(g.asset)}));
  vm.runInNewContext('site.minutes=minutes;site.guides=guides',ctx);
  ctx.practice=part(library.practiceAsset);
  ctx.outlines=part(library.outlineAsset);
  vm.runInNewContext('site.practice=practice;site.outlines=outlines',ctx);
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
let links=0, reviews=0, books=0, peaks=0;
let continueLines=0, directStarts=0, minuteProofs=0, fiveProofs=0;
const starts=require('../body-starts.json');
const proofKeys=require('../point-evidence.json');
const edits=require('../chapter-edits.json');
function route(hash) {ctx.location.hash=hash;ctx.app.render();return node('#content').innerHTML}
function preview(hash,text) {
 ctx.app.showPreview({hash,getBoundingClientRect(){return {left:10,bottom:10}},setAttribute(){}});
 assert.equal(node('#link-preview').textContent,text);
}
const unique={both:0,mine:0,hot:0};
let excerpts=0, topThree=0, minuteQuotes=0, combined=0, expanded=0, personal=0, trails=0;
function checkQuotes(view,book,kind) {
 const matches=[...view.matchAll(/<blockquote lang="zh-Hans">([\s\S]*?)<\/blockquote>\s*(?:<div class="line-meta">)?<a [^>]*?href="([^"]+)"/g)];
 assert.equal(matches.length,(view.match(/<blockquote/g)||[]).length);
 for(const [,html,url] of matches) {
   assert.equal(html,ctx.app.escape(ctx.app.resolveItem(url).text),url);
   if(kind)assert(url.includes('/'+kind+'/'),url);
   if(book)assert(url.startsWith('#book/'+book.id+'/'),url);
 }
 return matches;
}

const {sectionPicks,minutePlan,fivePlan,compareLines,sourceHash,rowText,lineKey}=ctx.app;
for(const b of ctx.app.books) {
 const base='#book/'+b.id+'/';
 const home=route(base+'home'); books++;
 assert(!home.includes('已讀') && !home.includes('接續閱讀'));
 const brief=route(base+'minute');
 assert.equal((brief.match(/<li>/g)||[]).length,3,b.id);
 const lines=checkQuotes(brief,b);
 assert.equal(lines.length,5,b.id);
 assert.equal(new Set(lines.map(([,t])=>lineKey(t))).size,5,b.id);
 for(const k of ['highlight','popular'])assert(lines.some(([,t,url])=>url.includes('/'+k+'/')),b.id);
 minuteQuotes+=lines.length;
 const minute=minutePlan(b),full=fivePlan(b);
 assert.equal(minute.evidence.size,3,b.id);
 assert.equal(full.evidence.size,b.deepReview.points.length,b.id);
 minuteProofs+=minute.evidence.size;
 fiveProofs+=full.evidence.size;
 const following=route(base+'five/more');
 const later=checkQuotes(following,b);
 assert.equal(later.length,10,b.id);
 assert.equal(new Set([...lines,...later].map(([,t,url])=>lineKey(ctx.app.resolveItem(url).text))).size,15,b.id);
 continueLines+=later.length;
 assert(brief.includes('href="'+base+'five/more"'));
 for(const [i,edit] of Object.entries(edits[b.id]||{})) {
   assert.equal(b.sections[i].title,edit.title,b.id);
   assert.equal(b.sections[i].chapterSynthesis,edit.text,b.id);
 }
 const inline=checkQuotes(brief.split('</ol>')[0],b);
 assert.equal(inline.length,3);
 for(const [i,[p,r]] of [...minute.evidence].entries())assert.equal(inline[i][2],sourceHash(r,b));
 const mine=checkQuotes(route(base+'personal'),b,'highlight');
 assert(mine.length,b.id);
 assert.equal(new Set(mine.map(([,t])=>lineKey(t))).size,mine.length);
 personal+=mine.length;
 const five=route(base+'five');
 const chosen=full.picked;
 const core=checkQuotes(five.split('id="brief-lines"')[0],b);
 assert.equal(core.length,b.deepReview.points.length);
 for(const [i,p] of b.deepReview.points.entries()){
   const r=full.evidence.get(p);
   assert.equal(core[i][2],sourceHash(r,b));
   const expected=proofKeys[b.id]?.[p.name];
   if(expected){
     const [j,kind,n,digest]=expected;
     assert.equal(sourceHash(r,b),base+'chapter/'+j+'/'+kind+'/'+n);
     assert.equal(crypto.createHash('sha256').update(b.sections[j].title+'\n'+rowText(b,r)).digest('hex').slice(0,24),digest);
   }else assert.equal(r,p.refs[0]);
 }
 assert.equal(chosen.length,10,b.id);
 assert.equal(new Set(chosen.map(r=>r.kind)).size,2,b.id);
 assert.equal(new Set(chosen.map(r=>lineKey(rowText(b,r)))).size,10,b.id);
 assert.equal((five.match(/可能的誤讀/g)||[]).length,3,b.id);
 for(const r of chosen) {
   const hash=sourceHash(r,b);
   assert(five.includes('href="'+hash+'"') && five.includes(ctx.app.escape(rowText(b,r))),hash);
   assert.equal(ctx.app.resolveItem(hash).text,rowText(b,r));
   excerpts++;
 }
 const groups=compareLines(b);
 const matched=new Set();
 for(const tab of ["both","mine","hot"]){
   const rows=groups[tab];
   unique[tab]+=rows.length;
   for(let i=0;i<rows.length;i+=20) {
     const diff=route(base+'compare/'+tab+'/'+(i/20+1));
     for(const r of rows.slice(i,i+20)){
       const key=lineKey(rowText(b,r));
       assert(!matched.has(key));
       matched.add(key);
       assert(diff.includes('href="'+sourceHash(r,b)+'"'));
       if(tab==='both') {
         assert.equal(lineKey(rowText(b,r.original)),key);
         assert(diff.includes('href="'+sourceHash(r.original,b)+'"'));
       }
     }
   }
 }
 const picks=route(base+'chapters/all/picks');
 assert((picks.match(/data-index=/g)||[]).length<=10);
 assert(!route(base+'chapters/summary').includes('class="quote-item"'));
 for(const mode of ['all','summary','popular']) {
   const model=ctx.app.indexModel(b,mode,true);
   if(model.entries.some(i=>!ctx.app.ancillary(b.sections[i])))
     assert(!model.visible.some(i=>ctx.app.ancillary(b.sections[i])));
 }
 const chapterIndex=route(base+'chapters');
 const digest=ctx.app.indexModel(b,'all',false);
 if(starts[b.id]) {
   directStarts++;
   assert.equal(b.sections[digest.direct].title,starts[b.id],b.id);
   assert(digest.visible.indexOf(digest.direct)>0);
   assert(home.includes('href="'+base+'chapter/'+digest.direct+'">直達正文'));
   assert(chapterIndex.includes('data-anchor="'+digest.direct+'">直達正文'));
   assert(ctx.app.indexModel(b,'all',true).visible.every(i=>digest.visible.indexOf(i)>=digest.visible.indexOf(digest.direct)));
 }else assert.equal(digest.direct,null);
 const rendered=checkQuotes(chapterIndex,b);
 for(const page of [brief,five,following,chapterIndex]){
   for(const [,first,second] of page.matchAll(/<div class="line-meta"><a href="([^"]+)">[^<]*<\/a>(?:<span>[^<]*<\/span>)?<a class="match" href="([^"]+)"/g)){
     assert.notEqual(first.split('/')[4],second.split('/')[4]);
     assert.equal(lineKey(ctx.app.resolveItem(first).text),lineKey(ctx.app.resolveItem(second).text));
   }
 }
 const keys=rendered.map(([,t,url])=>lineKey(ctx.app.resolveItem(url).text));
 assert.equal(new Set(keys).size,keys.length,b.id);
 expanded+=keys.length;
 for(const [i,pick] of digest.digests) {
   for(const r of [...pick.hot,...pick.repeated,...(pick.personal?[pick.personal]:[])])
     assert(chapterIndex.includes('href="'+sourceHash(r,b)+'"'),sourceHash(r,b));
   for(const r of pick.repeated) assert(keys.includes(lineKey(rowText(b,r))));
 }
 if(b.id==='note-60') {
   assert.equal(digest.visible.length,27);
   assert(chapterIndex.includes('第一章 · 富人不为钱工作') && chapterIndex.includes(base+'chapter/18"'));
   assert(!chapterIndex.includes('data-index="18"'));
 }
 const chapters=b.sections;
 const list=ctx.app.orderSections(b);
 assert.equal(list.length,chapters.filter(s=>s.aliasOf==null).length);
 assert.equal(new Set(list).size,list.length);
 assert.notEqual(chapters[list[0]].title,'点评');
 const popular=route(base+'chapters/popular');
 const votes=chapters.filter(s=>s.popularHighlights?.length);
 assert.equal((popular.match(/class="entry peak"/g)||[]).length,votes.length);
 chapters.forEach((s,j)=>{
   if(!s.popularHighlights?.length)return;
   const expected=Array.from(s.popularHighlights,(p,k)=>k)
     .sort((a,b)=>(s.popularHighlights[b].count??-1)-(s.popularHighlights[a].count??-1)).slice(0,3);
   const {hot,personal}=sectionPicks(b,j);
   assert.deepEqual(Array.from(hot,r=>r.index),expected);
   if(s.aliasOf==null) {
     for(const r of hot)assert(chapterIndex.includes('href="'+sourceHash(r,b)+'"'),sourceHash(r,b));
   }
   if(hot.length===3)topThree++;
   const max=Math.max(...s.popularHighlights.map(p=>p.count??-1));
   const k=s.popularHighlights.findIndex(p=>(p.count??-1)===max);
   assert(popular.includes('href="'+base+'chapter/'+j+'/popular/'+k+'"'));
   assert(popular.includes(ctx.app.escape(s.popularHighlights[k].text)));
   peaks++;
 });
 const joined=list.filter(i=>ctx.app.secondary(b,i)).length;
 combined+=joined;
 assert.equal((chapterIndex.match(/class="entry/g)||[]).length,ctx.app.materialCounts(b).reviews);
 for(const [i,s] of chapters.entries()){
   if (!s.highlightReview)continue;
   const url=base+'chapter/'+i;
   const page=route(url);
   assert(s.chapterSynthesis,url);
   assert(page.includes('章節摘要')&&page.includes(ctx.app.escape(s.chapterSynthesis)),url);
   preview(url,s.chapterSynthesis);
   if(s.aliasOf==null && !ctx.app.secondary(b,i)) assert(chapterIndex.includes(ctx.app.escape(s.chapterSynthesis)),url);
   else if(ctx.app.secondary(b,i))assert(chapterIndex.includes('href="'+url+'"'));
   assert(!page.includes('data-done='));
   const kinds=new Set(s.synthesisSources.map(r=>r.kind));
   if(kinds.size===2) assert(page.includes('id="col-popular"')&&page.includes('id="col-highlight"'),url);
   for(const ref of s.synthesisSources) {
     const j=ref.chapter??i;
     assert(page.includes('id="'+(j===i?'':'linked-'+j+'-')+ref.kind+'-'+ref.index+'"'),url);
   }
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
console.log({books,reviews,links,peaks,directStarts,minuteProofs,fiveProofs,continueLines});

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
    checkQuotes(page,b);
    if((page.match(/id="idea-/g)||[]).length>1)trails++;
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
assert.equal(deep,library.books.filter(b=>b.highlightSynthesis).length);
console.log({deep,concepts,references});

console.log({unique,topThree,excerpts});
assert.equal(library.guides.length,4);
for(const g of library.guides){
 const page=route('#guide/'+g.id);
 const rows=checkQuotes(page);
 assert.equal(rows.length,8);
 assert.equal(new Set(rows.map(([,t,url])=>url.split('/')[1])).size,4);
 assert.equal(rows.filter(([,t,url])=>url.includes('/highlight/')).length,4);
 assert(page.includes(g.title));
}
console.log({combined,expanded,minuteQuotes,personal,trails});
const forecast=route('#forecast');
assert.equal((forecast.match(/class="quote-item"/g)||[]).length,4);
const byBook=new Map(library.books.map(b=>[b.id,b]));
const compared=new Set(), cited=new Set(), indexPage=route('#topics');
let questions=0, pairCount=0;
for(const t of library.crossBookTopics) {
  const overview=route('#topic/'+t.id);
  assert.equal(t.cases.length,t.menu.length);
  for(const [i,c] of t.cases.entries()) {
    questions++;
    const path='#contrast/'+t.id+'/'+c.id;
    assert(indexPage.includes('value="'+path+'"') && overview.includes('href="'+path+'"'));
    assert.deepEqual(t.menu[i],[c.id,c.question,c.sides.map(s=>s.book)]);
    const page=route(path);
    assert(page.includes(ctx.app.escape(c.common)) && page.includes(ctx.app.escape(c.scene)));
    const lines=checkQuotes(page);
    assert.equal(lines.length,6);
    for(const [j,side] of c.sides.entries()) {
      compared.add(side.book);
      const b=byBook.get(side.book);
      assert.equal(Object.keys(b.concepts)[side.concept],side.name);
      assert.equal(b.deepReview.points.find(p=>p.name===side.name).text,side.text);
      assert(page.includes(ctx.app.escape(side.text)) && page.includes(ctx.app.escape(side.angle)));
      assert(route('#book/'+side.book+'/home').includes('href="'+path+'"'));
      for(const [k,kind] of ['highlight','popular'].entries()) {
        const url=lines[2*j+k][2];
        assert(url.startsWith('#book/'+side.book+'/chapter/') && url.includes('/'+kind+'/'));
        const [ref,text,heading]=side.lines[k];
        assert.equal(sourceHash(ref,b),url);
        assert.equal(heading.title,b.sections[ref.chapter].title);
        assert.equal(text,ctx.app.resolveItem(url).text);
        assert(page.includes('data-key="'+ctx.app.resolveItem(url).key+'"'));
        cited.add(url);
      }
    }
    for(const [j,code] of ['ab','ac','bc'].entries()) {
      pairCount++;
      const pair=route(path+'/'+code);
      assert(pair.includes(ctx.app.escape(c.pairs[j])));
      assert(pair.includes('href="'+path+'"'));
      const expected=lines.filter((_,pos)=>code.includes('abc'[Math.floor(pos/2)]));
      assert.deepEqual(checkQuotes(pair).map(row=>row[2]),expected.map(row=>row[2]));
      assert.equal((pair.match(/class="case-book"/g)||[]).length,2);
    }
  }
}
assert.equal(questions,26);
assert.equal(compared.size,62);
assert.equal(cited.size,156);
assert(route('#contrast/invalid/nope').includes('找不到這組對照'));
console.log({questions,pairCount,compared:compared.size,sourceLinks:cited.size});
const authors=new Set();
for(const t of library.crossBookTopics) {
  const view=route('#topic/'+t.id);
  assert(view.includes(t.comparison.question) && view.includes(t.comparison.context));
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
assert(!route('#saved').includes('最近閱讀'));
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
console.log('Daily review, saved, profile and 30-day rotation passed');
