// The small question index is available before any topic or book has loaded.
const casePath = (t,id) => '#contrast/'+t.id+'/'+id;
const shortTitle = id => booksById.get(id).metadata.displayTitle.split(/[：:]/)[0].replace(/（(?!實踐|实践).*$/,'');
function caseLinks(book,topic) {
  const rows=(topic?[topic]:crossBookTopics).flatMap(t=>t.menu.flatMap(([id,q,ids])=>
    book && !ids.includes(book.id)?[]:['<a href="'+casePath(t,id)+'"><div>'+escape(q)+
      '<div class="meta">'+ids.filter(k=>k!==book?.id).map(k=>escape(shortTitle(k))).join(' · ')+'</div></div><span>→</span></a>']));
  return rows.length?'<section class="guides"><h3>跨書觀點對照</h3>'+rows.join('')+'</section>':'';
}
function casePicker(compact=false) {
  return '<select class="case-picker" aria-label="切換對照問題"><option disabled selected value="">'+(compact?'換一題':'選擇對照問題')+'</option>'+
    crossBookTopics.filter(t=>t.menu.length).map(t=>'<optgroup label="'+escape(t.title)+'">'+
      t.menu.map(([id,q])=>'<option value="'+casePath(t,id)+'">'+
        escape(q)+'</option>').join('')+'</optgroup>').join('')+'</select>';
}
document.addEventListener('change',e=>{
  if(e.target.matches('.case-picker') && e.target.value) {
    location.hash=e.target.value;
    e.target.selectedIndex=0;
  }
});
function contrastIndex() {
  const groups=crossBookTopics.filter(t=>t.menu.length);
  if(!groups.length)return '';
  const first=groups[0], [id,q,ids]=first.menu[0];
  return '<section class="case-index"><div class="headrow"><h3>跨書觀點對照 · '+
    groups.reduce((n,t)=>n+t.menu.length,0)+' 題</h3>'+casePicker()+'</div>'+
    '<a class="case-start" href="'+casePath(first,id)+'"><strong>'+escape(q)+'</strong><br>'+
    ids.map(k=>escape(shortTitle(k))).join(' · ')+'</a>'+
    '<nav class="tags" aria-label="按主題對照">'+groups.map(t=>'<a href="'+casePath(t,t.menu[0][0])+'">'+
      escape(t.title)+'</a>').join('')+'</nav></section>';
}
function caseEvidence(side) {
  const b=booksById.get(side.book);
  return '<section><h3>'+escape(b.metadata.displayTitle)+'</h3>'+side.lines.map(([r,text,heading])=>{
    const hash=sourceHash(r,b), title=chapterTitle(heading);
    const kind=r.kind==='highlight'?'我的劃線':'熱門劃線';
    if(!b.sections)reviewCards.set(hash,{hash,text,title:b.metadata.displayTitle+' · '+title+' · '+kind,
      key:chapterKey(b,r.chapter,heading)+'/'+r.kind+'/'+fingerprint(text)});
    return '<div class="quote-item"><div class="eyeline">'+kind+'</div><blockquote lang="zh-Hans">'+
      escape(text)+'</blockquote><div class="line-meta"><a href="'+hash+'">'+escape(title)+' ↗</a>'+
      starButton(hash)+'</div></div>';
  }).join('')+'</section>';
}
function caseSide(side) {
  const b=booksById.get(side.book);
  return '<article><a class="case-book" href="'+bookHash('minute',b)+'">'+bookCover(b,true,true)+
    '<div><strong>'+escape(b.metadata.displayTitle)+'</strong><div class="meta">'+escape(b.metadata.displayAuthor)+
    '</div></div></a><h3>'+escape(side.angle)+'</h3><p class="synopsis">'+escape(side.text)+
    '</p><a class="origin" href="'+bookHash('concept/'+side.concept,b)+'">'+escape(side.name)+' · 串讀章節 ↗</a></article>';
}
function contrastView(topic,id,pair) {
  const c=topic?.cases?.find(row=>row.id===id);
  const back='<a href="#topics">‹ 跨書主題</a>';
  if(!c)return back+'<h2>找不到這組對照</h2>'+casePicker();
  document.title=c.question+'｜跨書觀點對照';
  const base=casePath(topic,id), codes=['ab','ac','bc'], n=codes.indexOf(pair);
  const pairs=[[0,1],[0,2],[1,2]], sides=n<0?c.sides:pairs[n].map(i=>c.sides[i]);
  const link=(url,label,on)=>'<a href="'+url+'"'+(on?' aria-current="page"':'')+'>'+escape(label)+'</a>';
  const names=c.sides.map(s=>shortTitle(s.book));
  const tabs=link(base,'三書合讀',n<0)+pairs.map(([i,j],k)=>
    link(base+'/'+codes[k],names[i]+' × '+names[j],n===k)).join('');
  return '<div class="cases"><div class="headrow"><div>'+back+'　/　<a href="#topic/'+topic.id+'">'+
    escape(topic.title)+'</a></div>'+casePicker(true)+'</div><nav class="tags" aria-label="同主題對照">'+
    topic.cases.map(row=>link(casePath(topic,row.id),row.label,c===row)).join('')+'</nav>'+
    '<h2>'+c.question.match(/[^，]+，?/g).map(phrase=>'<span>'+escape(phrase)+'</span>').join('')+'</h2><p class="lead">'+escape(c.scene)+'</p>'+
    '<nav class="tags pairs" aria-label="選書對照">'+tabs+'</nav>'+
    '<div class="case-note"><strong>'+(n<0?'合讀要點':'兩書異同')+'</strong><p class="synopsis">'+
    escape(n<0?c.common:c.pairs[n])+'</p>'+jumpTo('evidence','看劃線 ↓')+'</div>'+
    '<div class="perspectives">'+sides.map(caseSide).join('')+'</div>'+
    '<div id="evidence" class="headrow" tabindex="-1"><h3>回到原文</h3>'+jumpTo('content','回到觀點 ↑')+'</div>'+
    '<div class="perspectives">'+sides.map(caseEvidence).join('')+'</div>'+
    '<div class="jump">'+back+'<a href="#topic/'+topic.id+'">'+escape(topic.title)+' · 主題總覽 →</a></div></div>';
}
