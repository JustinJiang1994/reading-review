// A citation can point into a different edition or a discussion subsection.
// Keep source coordinates stable even when a passage is displayed in two views.
const countsFor = book => book.counts || materialCounts(book);
const statLine = book => {
  const c=countsFor(book);
  return '<span>'+c.reviews+' 節</span><span>個人 '+c.mine+'</span><span>熱門 '+c.hot+'</span>';
};
const isNote = s => !s.highlightReview && !s.popularOnly && s.sourceLabel && s.sourceLabel!=='原始劃線';
const jumpTo = (id,label) => '<button type="button" data-jump="'+id+'">'+escape(label)+'</button>';
const sourceHash = (r,b=activeBook) => bookHash('chapter/'+r.chapter+'/'+r.kind+'/'+r.index,b);
const rowText = (b,r) => r.kind==='popular' ? b.sections[r.chapter].popularHighlights[r.index].text :
  ownLines(b.sections[r.chapter])[r.index];

// An editor-supplied chapter context can also name a part or a section in
// another edition. Group only unique matches backed by a passage reference.
const reviewOrders=new WeakMap();
function reviewOrder(book) {
  if(reviewOrders.has(book.sections)) return reviewOrders.get(book.sections);
  const ss=book.sections, parents=new Map(), peers=new Map();
  const rows=ss.map((_,i)=>i);
  for(const [i,s] of ss.entries()) {
    if(!s.chapterContext || s.aliasOf!=null) continue;
    const candidates=rows.filter(j=>j!==i && ss[j].title===s.chapterContext && !isNote(ss[j]));
    if(candidates.length===1 && s.synthesisSources?.some(r=>r.chapter===candidates[0]))
      parents.set(i,candidates[0]);
  }
  // Reviewed one-to-one matches between numbered notes and titled lessons.
  if(book.id==='note-60') {
    const titles=['第一课 富人不为钱工作','第二课 为什么要教授财务知识','第三课 关注自己的事业',
      '第四课 税收的历史和公司的力量','第五课 富人的投资','第六课 学会不为钱工作',
      '克服困难','开始行动','还想要更多吗？这里有一些要做的事情'];
    titles.forEach((title,n)=>{
      const a=ss.findIndex(s=>s.title==='第'+'一二三四五六七八九'[n]+'章');
      const b=ss.findIndex(s=>s.title===title);
      if(a<0 || b<0 || !ss[b].synthesisSources?.some(r=>r.chapter===a && r.kind==='highlight'))return;
      parents.set(b,a);
      peers.set(a,b);
      peers.set(b,a);
    });
  }
  const list=[], seen=new Set();
  function append(i) {
    if(seen.has(i))return;
    seen.add(i);
    list.push(i);
    if(parents.get(peers.get(i))===i) append(peers.get(i));
    for(const [child,parent] of parents) if(parent===i)append(child);
  }
  rows.filter(i=>!parents.has(i) && !isNote(ss[i]) && ss[i].aliasOf==null).forEach(append);
  rows.filter(i=>!isNote(ss[i]) && ss[i].aliasOf==null).forEach(append);
  rows.filter(i=>isNote(ss[i])).forEach(append);
  const groups=new Map(), sorted=new Set();
  for(const [name,indices] of site.outlines?.[book.id]||[]) {
    for(const i of indices) {
      if(!list.includes(i) || isNote(ss[i])) continue;
      sorted.add(i);
      groups.set(i,name);
      if(name && ss[i].title!==name && ss[indices[0]].title===name) parents.set(i,indices[0]);
    }
  }
  for(const i of list)sorted.add(i);
  const order={list:[...sorted],parents,peers,groups};
  reviewOrders.set(ss,order);
  return order;
}
function orderSections(book) {
  return reviewOrder(book).list;
}
function tocEntry(i) {
  const sub=reviewOrder(activeBook).parents.has(i);
  return sub?'<div class="subchapter">'+chapterLink(i)+'</div>':chapterLink(i);
}
function chapterNav(book, i) {
  const list=orderSections(book), at=list.indexOf(book.sections[i].aliasOf??i);
  return '<nav class="jump" aria-label="切換章節">'+
    (at>0?chapterLink(list[at-1]):'')+jumpTo('content','回到頂部')+
    (at+1<list.length?chapterLink(list[at+1]):'')+'</nav>';
}
function sectionRows(book,i,kind) {
  const s=book.sections[i], hot=kind==='popular';
  const raw=hot?s.popularHighlights||[]:ownLines(s);
  const rows=raw.map((_,index)=>({chapter:i,kind,index}));
  const refs=(s.synthesisSources||[]).filter(r=>r.kind===kind && r.chapter!==i);
  const other=new Set(refs.map(r=>r.chapter));
  const peerIndex=reviewOrder(book).peers.get(i);
  if(peerIndex!=null && !raw.length)other.add(peerIndex);
  if(s.aliasOf!=null) other.add(s.aliasOf);
  book.sections.forEach((v,j)=>{if(v.aliasOf===i)other.add(j);});
  for(const j of other) {
    const peer=book.sections[j];
    // Pair a whole complementary section only with direct, reciprocal evidence.
    // For wider or one-way relations show precisely the passages used by the editor.
    const reciprocal=peer.synthesisSources?.some(r=>r.chapter===i && r.kind!==kind);
    const full=j===peerIndex || peer.aliasOf===i || s.aliasOf===j || (!raw.length && other.size===1 && reciprocal &&
      !(hot?ownLines(peer).length:peer.popularHighlights?.length) &&
      new Set(peer.synthesisSources.map(r=>r.chapter).filter(n=>n!==j)).size===1);
    if(full) {
      const lines=hot?peer.popularHighlights||[]:ownLines(peer);
      lines.forEach((_,index)=>rows.push({chapter:j,kind,index}));
    } else {
      rows.push(...refs.filter(r=>r.chapter===j));
    }
  }
  return [...new Map(rows.map(r=>[r.chapter+'/'+r.index,r])).values()];
}
function sourceColumn(book,i,kind,rows,opposite,sort) {
  if (!rows.length) return '';
  const hot=kind==='popular';
  const title=hot?'熱門劃線':'我的劃線';
  const countOf=r=>book.sections[r.chapter].popularHighlights[r.index].count;
  const order=hot && sort==='heat'?rows.slice().sort((a,b)=>(countOf(b)??-1)-(countOf(a)??-1)):rows;
  const options=hot && rows.length>1?'<div class="sort" aria-label="熱門劃線排序">'+
    [['original','收錄順序'],['heat','按熱度']].map(([mode,label])=>
      '<button data-sort="'+mode+'" aria-pressed="'+(sort===mode)+'">'+label+'</button>').join('')+'</div>':'';
  return '<article class="passages" id="col-'+kind+'" tabindex="-1"><div class="headrow"><h3>'+title+' · '+rows.length+
    '</h3>'+options+'</div>'+(hot && book.metadata.popularEdition?'<p class="meta">'+escape(book.metadata.popularEdition)+'</p>':'')+
    order.map((r,n)=>{
      const own=r.chapter===i, text=rowText(book,r), hash=sourceHash(r,book);
      const id=(own?'':'linked-'+r.chapter+'-')+kind+'-'+r.index;
      const shared=opposite.has(lineKey(text));
      const count=hot && Number.isInteger(countOf(r))?countOf(r).toLocaleString('zh-Hant')+' 人劃線':'';
      return '<div class="passage">'+(own || order[n-1]?.chapter===r.chapter?'':'<a class="origin" href="'+hash+'">來自 '+escape(chapterTitle(book.sections[r.chapter]))+' ↗</a>')+
        '<blockquote id="'+id+'" tabindex="-1" lang="zh-Hans">'+escape(text)+'</blockquote><div class="line-meta">'+
        (shared?'<span class="match">同句劃線</span>':'')+'<span>'+count+'</span>'+starButton(hash)+'</div></div>';
    }).join('')+'</article>';
}
function columns(book,i,sort='original') {
  const mine=sectionRows(book,i,'highlight'),hot=sectionRows(book,i,'popular');
  const keys=rows=>new Set(rows.map(r=>lineKey(rowText(book,r))).filter(Boolean));
  return sourceColumn(book,i,'highlight',mine,keys(hot),sort)+sourceColumn(book,i,'popular',hot,keys(mine),sort);
}
function chapterReview(chapter,index) {
  const refs=chapter.synthesisSources||chapter.highlightReview.points.map(p=>({...p,chapter:index}));
  const mine=sectionRows(activeBook,index,'highlight'),hot=sectionRows(activeBook,index,'popular');
  const linked=[...mine,...hot].filter(r=>r.chapter!==index);
  const summary=chapter.chapterSynthesis;
  const related=[...new Set(linked.map(r=>r.chapter))];
  const jumps= '<nav class="within" aria-label="本節定位">'+jumpTo('content','摘要')+
    (hot.length?jumpTo('col-popular','熱門 '+hot.length):'')+(mine.length?jumpTo('col-highlight','我的 '+mine.length):'')+
    '<a href="'+escape(switchTarget?.hash || bookHash('chapters'))+'">目錄</a></nav>';
  return '<h2>'+escape(chapterTitle(chapter))+'</h2>'+jumps+
    '<article class="chapter-summary"><h3>'+(summary?'章節摘要':'章節重點節錄')+'</h3>'+
    (chapter.needsReview?'<p class="scope">本節有新增劃線，以下保留上次整理的摘要，待補充。</p>':'')+
    (summary?'<p>'+escape(summary)+'</p>':reviewPoints(chapter.highlightReview))+
    '<div class="tags sources"><span class="meta">對照原文</span>'+refs.map(r=>{
      const label=r.kind==='popular'?'熱門':'我的';
      const id=(r.chapter===index?'':'linked-'+r.chapter+'-')+r.kind+'-'+r.index;
      return '<a href="'+sourceHash(r)+'" data-inline="'+id+'" title="'+escape(chapterTitle(sections[r.chapter]))+'">'+
        label+' '+(r.index+1)+(r.chapter===index?'':' ↗')+'</a>';
    }).join('')+'</div>'+
    (related.length?'<p class="meta">下方含 '+linked.length+' 則關聯原文，來自 '+related.map(chapterLink).join('、')+'</p>':'')+
    (chapter.concepts.length?'<div class="tags">'+chapter.concepts.map(conceptLink).join('')+'</div>':'')+'</article>'+
    '<div class="highlight-columns">'+columns(activeBook,index)+'</div>'+
    '<div id="next-section" tabindex="-1">'+chapterNav(activeBook,index)+'</div>';
}

function topInChapter(book,i) {
  const s=book.sections[i], rows=s.popularHighlights;
  if(!rows?.length)return null;
  const best=rows.reduce((n,item,k)=>(item.count??-1)>(rows[n].count??-1)?k:n,0);
  return {item:rows[best],hash:sourceHash({chapter:i,kind:'popular',index:best},book),total:rows.length};
}

function quickReview(book) {
  const review=book.deepReview, title=book.metadata.displayTitle;
  const first=orderSections(book).find(i=>!isNote(book.sections[i]) && book.sections[i].aliasOf==null)??0;
  const intro=review?.thesis || book.highlightSynthesis?.[0] || book.sections[first]?.chapterSynthesis || '';
  const ideas=Object.keys(book.concepts);
  const points=review?.points || [];
  const personal=points.filter(p=>p.refs.some(r=>r.kind==='highlight'));
  const highlight=personal.map(point=>{
    const r=point.refs.find(r=>r.kind==='highlight');
    return '<a href="'+sourceHash(r,book)+'">'+escape(point.name)+'</a>';
  }).join('');
  const popular=book.popularBookSamples?.length;
  return '<section class="hero book-hero">'+bookCover(book)+'<div><p class="eyebrow">'+escape(book.metadata.category)+'</p><h1>'+
    escape(title)+'</h1><p>'+authorLinks(book)+'</p><div class="metrics">'+statLine(book)+'</div></div></section>'+
    '<section class="recap"><h3>快速回顧</h3><p>'+escape(intro)+'</p>'+
    '<div class="tags">'+ideas.map((_,i)=>conceptLink(i)).join('')+'</div>'+
    '<div class="actions">'+(review?'<a class="button primary" href="'+bookHash('five')+'">五分鐘複習</a>':'')+
    '<a class="button" href="'+bookHash('chapters')+'">逐章複習</a>'+
    (review?jumpTo('full-review','深度摘要'):'')+(popular?jumpTo('top-lines','熱門精選'):'')+'</div></section>'+
    '<a class="diff-link" href="'+bookHash('compare')+'"><strong>我與其他讀者</strong><span>'+compareLines(book).both.length+' 則共同劃線 · 比較差異 →</span></a>'+
    (highlight?'<section class="personal"><h3>我的劃線涉及的觀點</h3><div class="tags">'+highlight+'</div></section>':'')+
    '<div id="full-review" tabindex="-1">'+(review?'<h3 class="section-heading">全書深度摘要</h3>'+deepReview(book):
      '<h3 class="section-heading">全書重點</h3>'+(book.highlightSynthesis||[]).map(t=>'<p>'+escape(t)+'</p>').join(''))+'</div>'+
    '<div class="actions"><a class="button primary" href="'+bookHash('chapter/'+first)+'">從首節複習</a>'+
    '<a class="button" href="'+bookHash('chapters')+'">全部章節</a><a class="button" href="#graph/book/'+book.id+'">書籍關聯</a></div>'+
    relatedTopics(book)+'<div id="top-lines" tabindex="-1">'+bookPopularSamples(book)+'</div>'+
    '<p class="meta">'+[book.metadata.publisher,book.metadata.year && book.metadata.year+' 年',book.metadata.edition]
      .filter(Boolean).map(escape).join(' · ')+'</p>'+jumpTo('content','回到頂部');
}
function focusPassage(target) {
  target.focus({preventScroll:true});
  target.scrollIntoView({block:'start'});
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-sort],[data-jump],[data-inline]');
  if (!button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if(button.dataset.sort) {
    const i=Number(parseHash(location.hash).parts[1]);
    const wrap=document.querySelector('.highlight-columns');
    const before=document.getElementById('col-popular').getBoundingClientRect().top;
    wrap.innerHTML=columns(activeBook,i,button.dataset.sort);
    const after=document.getElementById('col-popular').getBoundingClientRect().top;
    window.scrollBy(0,after-before);
    wrap.querySelector('[aria-pressed=true][data-sort]').focus({preventScroll:true});
    return;
  }
  const target=document.getElementById(button.dataset.jump || button.dataset.inline);
  if(target) {
    event.preventDefault();
    hidePreview();
    focusPassage(target);
  }
});
