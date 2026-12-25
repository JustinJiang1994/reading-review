// All selections use original book/chapter offsets. Never sort source arrays in place.
const atRow = (book,r) => book.sections[r.chapter].popularHighlights[r.index];
const heat = (book,r) => atRow(book,r).count ?? -1;
const rankHot = (book,rows) => rows.slice().sort((a,b)=>heat(book,b)-heat(book,a));
const asRows = (book,i,kind) => (kind==='popular'?book.sections[i].popularHighlights||[]:ownLines(book.sections[i]))
  .map((_,index)=>({chapter:i,kind,index}));
const sourceTitle = (book,r) => chapterTitle(book.sections[r.chapter]);
function matchLink(book,r) {
  const shared=compareLines(book).common.get(lineKey(rowText(book,r)));
  if(!shared)return '';
  const hot=r.kind==='popular';
  const label=hot?'我也劃過':'也在熱門榜'+(heat(book,shared)>=0?' · '+heat(book,shared).toLocaleString('zh-Hant')+' 人':'');
  return '<a class="match" href="'+sourceHash(hot?shared.original:shared,book)+'">'+label+' ↗</a>';
}
function listedQuote(book,r,caption,canStar=true) {
  const hash=sourceHash(r,book);
  const other=matchLink(book,r);
  return '<div class="quote-item"><blockquote lang="zh-Hans">'+escape(rowText(book,r))+'</blockquote>'+
    '<div class="line-meta"><a href="'+hash+'">'+escape(caption)+' ↗</a>'+
    (r.kind==='popular' && heat(book,r)>=0?'<span>'+heat(book,r).toLocaleString('zh-Hant')+' 人劃線</span>':'')+
    other+(canStar?starButton(hash):'')+'</div></div>';
}
function sectionPicks(book,i) {
  const s=book.sections[i];
  const native=asRows(book,i,'popular');
  const peer=reviewOrder(book).peers.get(i);
  const alternate=peer==null?[]:asRows(book,peer,'popular');
  const hot=rankHot(book,native.length?native:alternate.length?alternate:sectionRows(book,i,'popular')).slice(0,3);
  const keys=new Set(hot.map(r=>lineKey(rowText(book,r))));
  const mine=sectionRows(book,i,'highlight');
  const cited=(s.synthesisSources||[]).filter(r=>r.kind==='highlight');
  const options=[...cited,...mine].filter(r=>lineKey(rowText(book,r)));
  const personal=options.find(r=>!keys.has(lineKey(rowText(book,r))) && rowText(book,r).length>=12) ||
    options.find(r=>!keys.has(lineKey(rowText(book,r)))) || options[0];
  return {hot,personal,shared:personal && keys.has(lineKey(rowText(book,personal))),native:native.length};
}
// The review index may combine verified pairs. Full chapter offsets never change.
const secondary=(b,i)=>reviewOrder(b).peers.get(i)===reviewOrder(b).parents.get(i) && reviewOrder(b).peers.has(i);
function entryTitle(b,i) {
  const peer=reviewOrder(b).peers.get(i);
  if(peer==null)return chapterTitle(b.sections[i]);
  const [a,c]=secondary(b,i)?[peer,i]:[i,peer];
  return b.sections[a].title+' · '+b.sections[c].title.replace(/^第.+?课\s*/,'');
}
function ancillary(section) {
  const title=section.title.trim().replace(/^第[一二三四五六七八九十0-9]+章\s+/,'');
  return /^(?:[\s【《「·]*)(?:.{0,8}序(?:$|[一二三四言文幕\s：:（(])|前言|导读|導讀|导言|導言|专家推荐|专家导读|读者评价|写给读者|译者|譯者|致謝|致谢|感谢|感謝|版权|版權|出版|目[录錄]|作者[簡简]介|致中国读者|引[语語]|附[錄录]|[后後][記记]|參考文獻|参考文献|索引|鸣谢)|配套课程/.test(title);
}
function prepareDigests(m) {
  const {book,visible}=m,rows=new Map(),owner=new Map();
  for(const i of visible) {
    const pick=sectionPicks(book,i);
    pick.ranks=new Map(pick.hot.map((r,n)=>[r,n]));
    rows.set(i,pick);
    // Keep a quote with its native section, even when cited by an earlier section.
    for(const [n,r] of pick.hot.entries()) {
      const key=lineKey(rowText(book,r)),prev=owner.get(key);
      const score=(r.chapter===i || reviewOrder(book).peers.get(i)===r.chapter?10:0)-n;
      if(!prev || prev.score<score)owner.set(key,{r,score});
    }
  }
  const taken=new Set(owner.keys());
  const nativeFirst=visible.slice().sort((a,b)=>Number(!!ownLines(book.sections[b]).length)-Number(!!ownLines(book.sections[a]).length));
  for(const i of nativeFirst) {
    const pick=rows.get(i);
    pick.repeated=pick.hot.filter(r=>owner.get(lineKey(rowText(book,r))).r!==r);
    pick.hot=pick.hot.filter(r=>!pick.repeated.includes(r));
    if(!pick.personal)continue;
    const options=[pick.personal,...sectionRows(book,i,'highlight')];
    const fresh=options.find(r=>{
      const k=lineKey(rowText(book,r));
      return k && !taken.has(k);
    });
    pick.shared=!fresh;
    if(fresh){
      pick.personal=fresh;
      taken.add(lineKey(rowText(book,fresh)));
    }
  }
  return rows;
}
function chapterDigest(book,i,pick) {
  const {hot,personal,shared,native,repeated}=pick;
  const origin=r=>r.chapter===i?'':' · '+sourceTitle(book,r);
  const title=native || reviewOrder(book).peers.has(i)?'本節熱門':'關聯熱門';
  const personalView=!personal?'':shared?
    '<p class="echo"><a href="'+sourceHash(personal,book)+'">我的劃線 · 本頁同句，核對原文 ↗</a></p>':
    '<div class="mine-pick">'+listedQuote(book,personal,'我的劃線'+origin(personal))+'</div>';
  return (hot.length?'<div class="best"><h4>'+title+' · '+hot.length+' 則</h4>'+
    hot.map(r=>listedQuote(book,r,'熱門 '+(pick.ranks.get(r)+1)+origin(r))).join('')+'</div>':'')+
    (repeated.length?'<div class="tags"><span class="meta">本頁同句</span>'+repeated.map(r=>
      '<a href="'+sourceHash(r,book)+'">熱門 '+(pick.ranks.get(r)+1)+' ↗</a>').join('')+'</div>':'')+personalView;
}

function bookRows(book,kind) {
  return book.sections.flatMap((s,i)=>isNote(s)?[]:asRows(book,i,kind));
}
function fivePlan(book,more=false) {
  const prior=more && site.minutes?.[book.id]?minutePlan(book).picked:[];
  return reviewPlan(book,10,book.deepReview.points,prior);
}
function fiveMinutes(book,more) {
  const d=book.deepReview;
  if(!d)return quickReview(book);
  const pairs=site.practice?.[book.id]||[];
  const plan=fivePlan(book,more);
  return studyNav(book)+'<div class="five"><p class="eyeline">五分鐘複習 · '+escape(book.metadata.displayTitle)+'</p><h2>'+
    escape(d.question)+'</h2><p class="lead">'+escape(d.thesis)+'</p>'+
    (more && site.minutes?.[book.id]?'<p class="meta">接續速覽 · 下方 '+plan.picked.length+' 則劃線已排除速覽原句。<a href="'+bookHash('five')+'">看獨立版</a></p>':'')+
    '<nav class="within">'+jumpTo('brief-core','觀點')+jumpTo('brief-lines','補充劃線')+
    jumpTo('brief-apply','實踐')+jumpTo('brief-next','延伸')+'</nav>'+
    '<section id="brief-core" tabindex="-1"><h3>核心觀點</h3>'+d.points.map((p,i)=>
      '<div class="idea"><span>'+String(i+1).padStart(2,'0')+'</span><div><h4>'+
      conceptLink(topics.findIndex(([name])=>name===p.name))+'</h4><p>'+escape(p.text)+'</p>'+
      pointLine(book,plan,p)+'</div></div>').join('')+
    '</section><section id="brief-lines" tabindex="-1"><h3>再讀 '+plan.extra.length+' 則劃線</h3>'+
    plan.extra.map(r=>evidenceLine(book,r)).join('')+
    '</section><section id="brief-apply" tabindex="-1"><h3>容易誤讀的地方與實踐</h3>'+
    '<p class="meta">以下為延伸複習提示，依書中觀點整理。</p><p>'+escape(d.limit)+'</p>'+
    pairs.map(([pitfall,action])=>'<article><span class="eyeline">可能的誤讀</span><h4>'+escape(pitfall)+
    '</h4><p><strong>試一試　</strong>'+escape(action)+'</p></article>').join('')+
    (!pairs.length?'<p>'+escape(d.application)+'</p>':'')+'</section>'+
    '<section id="brief-next" tabindex="-1">'+relatedTopics(book)+'</section>'+
    '<div class="actions"><a class="button primary" href="'+bookHash('chapters')+'">逐章複習</a>'+
    '<a class="button" href="'+bookHash('home')+'">全書深度摘要</a>'+jumpTo('content','回到頂部')+'</div></div>';
}

// Keep one list of real, visible sections for the rail, jump menu and paging.
const modePath = (mode,picks) => 'chapters/'+mode+(picks?'/picks':'');
function indexModel(book,mode,picks) {
  const sections=book.sections;
  const {list,groups,peers}=reviewOrder(book);
  const popular=mode==='popular';
  const entries=list.flatMap(i=>popular?[i,...sections.flatMap((s,j)=>s.aliasOf===i?[j]:[])]:[i])
    .filter(i=>!isNote(sections[i]) && (popular || !secondary(book,i)) && (!popular || sections[i].popularHighlights?.length));
  const featured=new Set(book.deepReview?.points.flatMap(p=>p.refs.map(r=>r.chapter))||[]);
  const positions=new Map(list.map((i,k)=>[i,k]));
  const start=positions.get(site.outlines?.starts?.[book.id])??0;
  const body=entries.filter(i=>positions.get(primarySection(book,i))>=start && !ancillary(sections[i]));
  const direct=!picks && start>0 && !body.includes(entries[0])?body[0]:null;
  const ranked=(body.length?body:entries).map(i=>{
    const s=sections[i], peak=topInChapter(book,peers.get(i)??i)||topInChapter(book,i);
    const votes=peak?.item.count||0;
    const both=new Set((s.synthesisSources||[]).map(r=>r.kind)).size===2;
    return {i,score:(peers.has(i)?30:0)+(featured.has(i)||featured.has(peers.get(i))?20:0)+(ownLines(s).length?2:0)+(both?5:0)+Math.log10(1+votes)};
  }).sort((a,b)=>b.score-a.score);
  const selected=new Set(ranked.slice(0,Math.min(10,Math.ceil(entries.length/2))).map(r=>r.i));
  const visible=picks?entries.filter(i=>selected.has(i)):entries;
  const headings=new Map();
  let last;
  for(const i of visible) {
    const group=groups.get(i)||'';
    if(group!==last && group)headings.set(i,group);
    last=group;
  }
  const m={book,mode,picks,visible,entries,headings,direct};
  if(mode==='all')m.digests=prepareDigests(m);
  return m;
}
function indexMenu(m) {
  const {mode,picks,book,entries,visible}=m;
  const options=visible.map((i,k)=>'<option value="'+i+'">'+(k+1)+' / '+visible.length+'　'+
    escape(entryTitle(book,i))+'</option>').join('');
  const modes=[['all','摘要與熱門'],['summary','只看摘要'],['popular','熱門速覽']];
  return '<div class="headrow"><h2>逐章複習</h2>'+
    (m.direct!=null?'<button class="body-jump" data-anchor="'+m.direct+'">直達正文 ↓</button>':'')+
    '</div><div class="index-tools"><nav class="modes" aria-label="複習方式">'+modes.map(([key,title])=>
    '<a data-switch href="'+bookHash(modePath(key,picks))+'"'+(mode===key?' aria-current="page"':'')+'>'+title+'</a>').join('')+
    '<span class="index-filter">'+
    (entries.length>1?'<a data-switch href="'+bookHash(modePath(mode,!picks))+'">'+
      (picks?'看全部':'精選')+'</a>':'')+'</span></nav>'+
    (visible.length?'<nav class="pager" aria-label="章節定位"><button data-step="-1" aria-label="上一節">‹</button>'+
    '<select aria-label="跳至本頁章節" id="jump-index">'+options+'</select><button data-step="1" aria-label="下一節">›</button>'+
    jumpTo('content','頂部')+'</nav>':'')+'</div>'+
    (picks?'<p class="meta">從 '+entries.length+' 節中優先選正文，再按全書觀點引用、個人劃線與熱度精選，按原目錄排列。</p>':'');
}
function indexEntry(m,i) {
  const {book,headings,mode}=m, s=book.sections[i];
  const peak=mode==='popular',summary=mode==='summary';
  const peer=reviewOrder(book).peers.get(i);
  const intro=escape(s.chapterSynthesis||s.summary||'');
  const title=headings.get(i);
  const heading=title && title!==s.title?'<p class="group-title">'+escape(title)+'</p>':'';
  let lines='',links='';
  if(peak) {
    const {item,hash,total}=topInChapter(book,i);
    lines='<blockquote lang="zh-Hans">'+escape(item.text)+'</blockquote><div class="line-meta">'+
      (Number.isInteger(item.count)?'<span>'+item.count.toLocaleString('zh-Hant')+' 人劃線</span>':'')+
      '<a href="'+hash+'">定位原文</a>'+matchLink(book,{kind:'popular',chapter:i,index:s.popularHighlights.indexOf(item)})+'<a href="'+bookHash('chapter/'+i+'/hot')+'">本節熱門 '+total+'</a>'+
      starButton(hash)+'</div>';
  } else {
    const hot=sectionRows(book,i,'popular').length,own=sectionRows(book,i,'highlight').length;
    lines=summary?'':chapterDigest(book,i,m.digests.get(i));
    links='<div class="tags">'+(peer!=null?'<a href="'+bookHash('chapter/'+peer)+'">'+escape(book.sections[peer].title)+' ↗</a>':'')+(hot?'<a href="'+bookHash('chapter/'+i+'/hot')+'">熱門 '+hot+'</a>':'')+
      (own?'<a href="'+bookHash('chapter/'+i+'/mine')+'">我的 '+own+'</a>':'')+
      '<a href="'+bookHash('chapter/'+i)+'">全部原文 ↗</a></div>';
  }
  return heading+'<article id="entry-'+i+'" data-index="'+i+'" tabindex="-1" class="entry'+
    (peak?' peak':reviewOrder(book).parents.has(i)?' subentry':'')+'"><h3><a href="'+bookHash('chapter/'+i)+'">'+escape(entryTitle(book,i))+'</a></h3>'+
    (!peak||lineKey(topInChapter(book,i).item.text).length<=12?'<p class="synopsis">'+intro+'</p>':'')+
    lines+links+'</article>';
}
let currentList=null, switchTarget=null;
function renderIndex(book,mode,picks) {
  const m=currentList=indexModel(book,['popular','summary'].includes(mode)?mode:'all',picks);
  const notes=orderSections(book).filter(i=>isNote(book.sections[i]));
  chapterList.innerHTML=m.visible.map(i=>{
    const group=m.headings.get(i);
    const label=group && group!==book.sections[i].title?'<span class="group-label">'+escape(group)+'</span>':'';
    return label+'<a data-anchor="'+i+'" href="'+bookHash('chapter/'+i)+'">'+escape(entryTitle(book,i))+'</a>';
  }).join('');
  const desc={all:'每節至多三則熱門及一則個人精選。同句只展開一次，保留各處原文。',
    popular:'每節取收錄中劃線人數最高的一則，同票取首則。短句附章節摘要。',
    summary:'點章名閱讀全部原文。下方數量含關聯劃線。'};
  return indexMenu(m)+'<p class="meta">'+desc[m.mode]+'</p>'+
    (m.visible.length?m.visible.map(i=>indexEntry(m,i)).join(''):'<p>本書暫無此類資料。</p>')+
    (notes.length?'<h3>心得與備忘</h3><div class="tags">'+notes.map(chapterLink).join('')+'</div>':'')+jumpTo('content','回到頂部');
}
function setCursor(k) {
  const m=currentList;
  if(!m?.select || m.k===k || k<0 || k>=m.visible.length)return;
  m.k=m.select.selectedIndex=k;
  m.previous.disabled=k===0;
  m.next.disabled=k===m.visible.length-1;
  chapterList.querySelector('[aria-current]')?.removeAttribute('aria-current');
  const link=chapterList.querySelector('[data-anchor="'+m.visible[k]+'"]');
  link?.setAttribute('aria-current','location');
  if(link)revealToc(link);
}
function jumpEntry(k) {
  const m=currentList;
  if(!m?.nodes?.[k])return;
  setCursor(k);
  focusPassage(m.nodes[k]);
}
function mountIndex() {
  const m=currentList;
  if(!m?.visible.length || !document.documentElement)return;
  m.nodes=[...content.querySelectorAll('[data-index]')];
  content.style.setProperty('--index-height',content.querySelector('.index-tools').offsetHeight+'px');
  m.select=content.querySelector('#jump-index');
  m.previous=content.querySelector('[data-step="-1"]');
  m.next=content.querySelector('[data-step="1"]');
  m.select.onchange=()=>jumpEntry(m.select.selectedIndex);
  m.previous.onclick=()=>jumpEntry(m.k-1);
  m.next.onclick=()=>jumpEntry(m.k+1);
  setCursor(0);
  if(switchTarget && switchTarget.hash===location.hash && switchTarget.book===m.book.id) {
    const position=orderSections(m.book);
    const distance=i=>Math.abs(position.indexOf(i)-position.indexOf(switchTarget.i));
    const peer=reviewOrder(m.book).peers.get(switchTarget.i);
    const i=m.visible.includes(switchTarget.i)?switchTarget.i:m.visible.includes(peer)?peer:m.visible.reduce((a,b)=>distance(a)<=distance(b)?a:b);
    jumpEntry(m.visible.indexOf(i));
  }
  switchTarget=null;
}
document.addEventListener('click',e=>{
  if(!currentList || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)return;
  const a=e.target.closest('[data-anchor],[data-switch]');
  if(!a)return;
  if(a.hasAttribute('data-anchor')){
    e.preventDefault();
    hidePreview();
    jumpEntry(currentList.visible.indexOf(Number(a.dataset.anchor)));
  } else if(a.hash!==location.hash && (currentList.k>0 || window.scrollY>90)) {
    switchTarget={book:currentList.book.id,i:currentList.visible[currentList.k],hash:a.hash};
  }
});
let tracking=false;
window.addEventListener('scroll',()=>{
  if(!currentList?.nodes || tracking)return;
  tracking=true;
  requestAnimationFrame(()=>{
    tracking=false;
    const m=currentList;
    if(!m?.nodes)return;
    const edge=m.select.closest('.pager').getBoundingClientRect().bottom+30;
    let lo=0,hi=m.nodes.length;
    while(lo+1<hi) {
      const mid=(lo+hi)>>1;
      if(m.nodes[mid].getBoundingClientRect().top<=edge)lo=mid;
      else hi=mid;
    }
    const end=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;
    setCursor(end?m.nodes.length-1:lo);
  });
},{passive:true});

const matchedBooks=new WeakMap();
function compareLines(book) {
  if(matchedBooks.has(book.sections))return matchedBooks.get(book.sections);
  const index=rows=>{
    const map=new Map();
    for(const r of rows) {
      const key=lineKey(rowText(book,r));
      if(key && !map.has(key))map.set(key,r);
    }
    return map;
  };
  const mine=index(bookRows(book,'highlight')), hot=index(rankHot(book,bookRows(book,'popular')));
  const groups={both:[],mine:[],hot:[],common:new Map()};
  for(const [key,r] of hot) {
    if(mine.has(key)){
      const match={...r,original:mine.get(key)};
      groups.common.set(key,match);
      groups.both.push(match);
    }
    else groups.hot.push(r);
  }
  for(const [key,r] of mine)if(!hot.has(key))groups.mine.push(r);
  matchedBooks.set(book.sections,groups);
  return groups;
}
function differenceView(book,tab,num) {
  const g=compareLines(book), labels={both:'共同劃線',mine:'只見於我的',hot:'只見於熱門'};
  const selected=Object.hasOwn(labels,tab)?tab:g.both.length?'both':'hot';
  const rows=g[selected],pages=Math.max(1,Math.ceil(rows.length/20));
  const n=Math.min(pages,Math.max(1,parseInt(num,10)||1));
  const page=k=>bookHash('compare/'+selected+'/'+k);
  const bar='<nav class="jump" aria-label="對照分頁">'+(n>1?'<a href="'+page(n-1)+'">‹ 上一頁</a>':'')+
    '<span class="meta">第 '+n+' / '+pages+' 頁</span>'+(n<pages?'<a href="'+page(n+1)+'">下一頁 ›</a>':'')+'</nav>';
  const own=g.both.length+g.mine.length;
  return '<p class="eyeline">'+escape(book.metadata.displayTitle)+'</p><h2>我與其他讀者</h2>'+
    '<p class="lead">'+(own?'我的 '+own+' 則去重劃線中，有 '+g.both.length+' 則也出現在本書熱門榜，佔 '+
      (100*g.both.length/own).toFixed(1)+'%。':'這本書暫無可對照的個人劃線。')+'</p>'+
    '<p class="meta">按同書全文去除標點、空白後比對，重複句取最高人數。節錄長短或版本不同可能未匹配。僅代表目前收錄，無法據此判斷是否讀過。</p>'+
    '<nav class="diff-tabs" aria-label="劃線範圍">'+Object.entries(labels).map(([key,label])=>
      '<a href="'+bookHash('compare/'+key)+'"'+(selected===key?' aria-current="page"':'')+'><b>'+g[key].length+'</b>'+label+'</a>').join('')+'</nav>'+
    (pages>1?bar:'')+(rows.slice((n-1)*20,n*20).map(r=>'<article class="comparison-line">'+
      listedQuote(book,r,(r.kind==='popular'?'熱門':'我的')+' · '+sourceTitle(book,r))+
      '</article>').join('')||'<p>目前沒有符合這一類的原文。可以切換到其他類別。</p>')+
    (pages>1?bar:'')+'<a href="'+bookHash('chapters')+'">回到逐章複習</a>';
}

// Display choices are independent of the review journal.
function initPreferences() {
  const dialog=document.querySelector('#preferences');
  const root=document.documentElement;
  const storage='reading-review.appearance.v1';
  const defaults={theme:'day',size:'standard',leading:'normal'};
  let state={...defaults};
  try { Object.assign(state,JSON.parse(localStorage.getItem(storage))); } catch {}
  function paint() {
    for(const key of Object.keys(defaults)) {
      const group=dialog.querySelectorAll('[data-pref="'+key+'"]');
      if(![...group].some(el=>el.value===state[key])) state[key]=defaults[key];
      root.dataset[key]=state[key];
      for(const el of group)el.setAttribute('aria-pressed',String(el.value===state[key]));
    }
  }
  for(const btn of document.querySelectorAll('[data-appearance]'))btn.onclick=()=>dialog.showModal();
  dialog.addEventListener('click',event=>{
    const el=event.target.closest('button');
    if(!el)return;
    if(el.dataset.pref)state[el.dataset.pref]=el.value;
    else if(el.id==='reset-appearance')state={...defaults};
    else return;
    paint();
    try { localStorage.setItem(storage,JSON.stringify(state)); } catch {}
  });
  paint();
}
if(document.documentElement)initPreferences();

const forecastLink='<a href="#forecast">四本書談預測</a>';
const forecastBooks=new Map([
  ['note-3',['信心程度','有新證據時，怎樣修正把握？']],
  ['note-42',['預備意外','連可能的結果都列不全，怎麼辦？']],
  ['marks',['第二層思考','判斷正確，就代表預期有價值嗎？']],
  ['note-36',['位置判斷','不知道轉折日，還能觀察什麼？']]
]);
function forecastView() {
  return '<a href="#topics">返回跨書主題</a><h2>面對未來，預測能幫上多少忙？</h2>'+
    '<p class="lead">假設大家都看好明年的市場。你有多少把握？萬一錯了會怎樣？即使猜對，這個好消息會不會早已反映在價格裡？</p>'+
    '<p class="meta">以下是跨書整理。引文保留原文，可回到各書核對。</p>'+
    [...forecastBooks].map(([id,[name,question]])=>{
      const b=booksById.get(id);
      const point=b.deepReview.points.find(p=>p.name===name);
      const r=point.refs[0];
      return '<article><a href="'+bookHash('five',b)+'">'+escape(b.metadata.displayTitle)+'</a>'+
        '<h3>'+question+'</h3><p>'+escape(point.text)+'</p>'+
        listedQuote(b,r,(r.kind==='popular'?'熱門':'我的')+' · '+sourceTitle(b,r))+'</article>';
    }).join('')+
    '<h3>分歧在哪裡？</h3><p>杜克邀請別人修正自己的信心，前提是新資訊能改變判斷。塔勒布提醒，有些意外甚至沒有進入候選清單，這時替每個結果填上機率仍會漏掉風險。</p>'+
    '<p>馬克斯把問題再推一步。即使看對方向，也得檢查別人的預期和當下的價格。辨認市場情緒可以幫助理解處境，距離預報日期還有很遠。</p>'+
    '<p class="tags"><a href="#topic/decision-making">決策</a><a href="#topic/risk">風險</a><a href="#topic/market-cycles">週期</a></p>';
}
