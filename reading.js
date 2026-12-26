// Browser-only state. Store source identities instead of copying passages into storage.
const stateKey = 'reading-review.v1';
const emptyJournal = () => ({stars:[], visits:{}, done:{}, days:[]});
let journal = emptyJournal(), temporary = false;
function refreshJournal() {
  if(temporary)return;
  try {
    const raw=localStorage.getItem(stateKey);
    const stored=JSON.parse(raw);
    if(raw===null)journal=emptyJournal();
    else if(Array.isArray(stored?.stars) && stored.stars.every(r=>typeof r?.hash==='string' && typeof r.key==='string') &&
      Array.isArray(stored.days) && stored.visits && stored.done)journal=stored;
    else temporary=true; // Never overwrite an unrecognized or damaged journal.
  } catch { temporary=true; }
}
refreshJournal();
function persist() {
  try { if(!temporary)localStorage.setItem(stateKey, JSON.stringify(journal)); }
  catch { temporary = true; }
  if(temporary)document.querySelector('#storage-notice').hidden=false;
}
const chapterKey = (b,i,heading=b.sections[i]) => b.id + '/' + i + '/' + fingerprint(chapterTitle(heading));
const ownLines = s => s.highlights.concat(s.syncedHighlights || []);
const snippet = t => Array.from(t).length > 165 ? Array.from(t).slice(0,165).join('') + '…' : t;
function resolveItem(hash) {
  const {book:b,parts:[route,n,kind,id]} = parseHash(hash);
  if (b && !b.sections && route === "chapter") return reviewCards.get(hash) || null;
  if (!b) return null;
  const title = b.metadata.displayTitle;
  if (route === 'topic') {
    const t = crossBookTopicsById.get(n);
    if (t) return {title:t.title, text:t.summary, key:hash};
  }
  if (route === 'concept') {
    const idea = Object.entries(b.concepts)[n];
    if (idea) return {title:title + ' · ' + idea[0],text:idea[1],key:hash + '/' + fingerprint(idea[0])};
  }
  if (route === 'home') return {title,text:b.deepReview?.thesis || b.highlightSynthesis?.[0] || '',key:hash};
  if (route !== 'chapter' || !b.sections[n]) return null;
  const s = b.sections[n];
  const text = kind==='popular' ? s.popularHighlights?.[id]?.text : kind==='highlight' ?
    ownLines(s)[id] : s.chapterSynthesis || s.summary || '';
  if (text == null) return null;
  const label = kind ? (kind==='popular' ? '熱門劃線' : s.highlightReview ? '我的劃線' : s.sourceLabel || '我的劃線') : '章節';
  return {title:title + ' · ' + chapterTitle(s) + ' · ' + label, text,
    key:chapterKey(b,n) + (kind ? '/' + kind + '/' + fingerprint(text) : '')};
}
function starButton(hash, savedKey, caption) {
  const key = savedKey || resolveItem(hash)?.key;
  if (!key) return '';
  const on = journal.stars.some(item => item.key === key);
  return '<button class="star" data-star="' + escape(hash) + '" data-key="' + escape(key) +
    '" aria-pressed="' + on + '"' + (caption?' aria-label="收藏'+escape(caption)+'"':'') +
    '>' + (on ? '★ 已收藏' : '☆ 收藏') + '</button>';
}
const savedBook=hash=>hash.startsWith('#topic/')?'topics':hash.split('/')[1];
const savedPage=()=>parseHash(location.hash).parts[0]==='saved';
function savedRows(filter) {
  const group=booksById.has(filter) || filter==='topics'?filter:'';
  return journal.stars.filter(r=>!group || savedBook(r.hash)===group);
}
function savedView(filter) {
  return '<h2>我的複習</h2><p class="meta">點標題回原文。收藏只存於此瀏覽器，換裝置前可匯出備份。</p>' +
    '<div class="tags"><a href="#interests">我的關注點</a><a href="#profile">個人認知畫像</a><a href="#daily">每日溫故</a></div>' +
    (location.protocol === 'file:' && location.pathname?.includes('/.weread-local/') ?
      '<article class="section-heading"><h3>微信讀書增量同步</h3><p>在專案目錄執行 <code>python3 -B sync_weread.py preview</code> 更新清單。確認比對日期後再選擇匯入項目。</p>' +
      '<a href="sync-preview.html">查看本機預覽與待核對版本</a>　<a href="pending-reviews.html">待更新的章節摘要</a></article>' : '') +
    '<div id="saved-list">'+savedList(filter)+'</div>';
}
function savedList(filter) {
  const counts=new Map();
  for(const {hash} of journal.stars){
    const id=savedBook(hash);
    counts.set(id,(counts.get(id)||0)+1);
  }
  const rows=savedRows(filter);
  const picker=counts.size>1 || filter?'<select id="saved-filter" aria-label="依書籍篩選收藏">'+
    '<option value="">全部收藏 · '+journal.stars.length+'</option>'+
    [...books,{id:'topics',metadata:{displayTitle:'跨書主題'}}].filter(b=>counts.has(b.id)||filter===b.id).map(b=>
      '<option value="'+escape(b.id)+'"'+(filter===b.id?' selected':'')+'>'+escape(b.metadata.displayTitle)+' · '+(counts.get(b.id)||0)+'</option>').join('')+'</select>':'';
  return '<div class="headrow section-heading"><h3>收藏 · '+rows.length+'</h3>'+
    '<div class="backup">'+(journal.stars.length?'<button id="export-stars">匯出全部</button>':'')+
      '<button id="import-stars">合併備份</button><input hidden type="file" accept=".json" id="star-file"></div></div>'+
    '<div role="status" id="star-status"></div>'+picker+
    rows.map(({hash,key}) => {
      const book=hash.startsWith('#book/') && parseHash(hash).book;
      const missing=book && !book.sections;
      const item=!missing && hash.startsWith('#') && resolveItem(hash);
      return '<article>' + (missing?'<p>《'+escape(book.metadata.displayTitle)+'》暫時無法載入，收藏仍保留。</p><button data-retry-stars>重試</button> ':
        item && item.key===key?'<h3><a href="'+escape(hash)+'">'+escape(item.title)+'</a></h3><p>'+escape(snippet(item.text))+'</p>':
        '<p>原文位置已變動，請重新核對。</p>')+starButton(hash,key)+'</article>';
    }).join('')+(rows.length?'':filter?'<p>這一類暫無收藏。<a href="#saved">查看全部收藏</a></p>':
      '<p>在書頁、章節、劃線或主題旁點選「收藏」，即可在這裡重讀。</p>');
}

// Only local coordinates and fingerprints travel between devices. Check
// each against this edition before merging, never replacing existing stars.
const backupFormat='reading-review.stars.v1';
function mergeStars(rows) {
  refreshJournal();
  const seen=new Set(journal.stars.map(r=>r.key));
  const fresh=rows.filter(r=>!seen.has(r.key) && seen.add(r.key));
  journal.stars.unshift(...fresh);
  persist();
  return fresh.length;
}
function redrawStars(message='') {
  document.querySelector('#saved-list').innerHTML=savedList(parseHash(location.hash).parts[1]);
  document.querySelector('#star-status').textContent=message;
}
document.addEventListener('change',async event=>{
  const el=event.target;
  if(el.id==='saved-filter')location.hash='#saved'+(el.value?'/'+el.value:'');
  if(el.id!=='star-file' || !el.files.length)return;
  const status=document.querySelector('#star-status');
  const file=el.files[0];
  el.value='';
  status.textContent='正在核對本機書目…';
  const open=document.querySelector('#import-stars');
  open.disabled=true;
  try {
    if(file.size>8*1024*1024)throw new Error();
    const data=JSON.parse(await file.text());
    if(!status.isConnected)return;
    if(data.format!==backupFormat || !Array.isArray(data.stars))throw new Error();
    const valid=data.stars.filter(s=>typeof s?.hash==='string' && typeof s.key==='string' &&
      /^#(?:topic\/[\w-]+|book\/[\w-]+\/(?:home|concept\/\d+|chapter\/\d+(?:\/(?:popular|highlight)\/\d+)?))$/.test(s.hash));
    await loadSavedBooks(valid);
    const verified=valid.filter(({hash,key})=>{
      const {book}=parseHash(hash);
      return (hash.startsWith('#topic/') || book?.sections) && resolveItem(hash)?.key===key;
    }).map(({hash,key})=>({hash,key}));
    if(!status.isConnected)return;
    const skipped=data.stars.length-verified.length;
    status.textContent='核對成功 '+verified.length+' 筆，無法核對 '+skipped+' 筆。保留已有收藏，跳過重複。';
    if(verified.length) {
      const button=document.createElement('button');
      button.textContent='確認合併';
      button.onclick=()=>{
        const added=mergeStars(verified);
        redrawStars('已新增 '+added+' 筆，重複 '+(verified.length-added)+' 筆，未匯入 '+skipped+' 筆。');
      };
      status.append(button);
    }
  } catch {status.textContent='無法讀取備份。請選擇本站匯出的 JSON 檔案。';}
  finally {open.disabled=false;}
});
document.addEventListener('click',event=>{
  const el=event.target;
  if(el.id==='import-stars')document.querySelector('#star-file').click();
  if(el.hasAttribute?.('data-retry-stars'))navigate();
  if(el.id!=='export-stars')return;
  refreshJournal();
  const stars=journal.stars.map(({hash,key})=>({hash,key}));
  const data=JSON.stringify({format:backupFormat,stars});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));
  a.download='review-stars-'+new Date().toISOString().slice(0,10)+'.json';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  document.querySelector('#star-status').textContent='備份含 '+stars.length+' 筆收藏位置，不含書摘。請妥善保管。';
});

let readingPool;
function readingData() {
  return readingPool ??= collectPassages(books);
}
function dayNumber(date) {
  return Date.UTC(date.getFullYear(),date.getMonth(),date.getDate()) / 86400000;
}
const dailyCache=new Map(), reviewCards=new Map();
function dailyItems(day) {
  const picked=dailyCache.get(day)?.slice() || pickReview(readingData(),day);
  const t=crossBookTopics[day%crossBookTopics.length];
  if(t) picked.push({hash:'#topic/'+t.id,label:'跨書觀點',text:t.comparison?.contrast || t.contrast || t.summary});
  return picked;
}
function dailyView() {
  const now=new Date(),day=dayNumber(now), done=journal.days.includes(day);
  const items=dailyItems(day);
  return '<h2>每日溫故</h2><p class="intro">' + now.toLocaleDateString('zh-Hant') +
    ' · 今日 ' + items.length + ' 則 · 同一天重開會看到相同內容</p>' +
    items.map((item,i) => '<article class="daily"><p class="meta">' + (i+1) + ' / ' + items.length + '　' +
      item.label + '</p><h3><a href="' + item.hash + '">' + escape(resolveItem(item.hash).title) +
      '</a></h3><p>' + escape(snippet(item.text ?? resolveItem(item.hash).text)) + '</p><div class="actions"><a href="' + item.hash +
      '">' + (item.b ? '回到原文' : '查看對照') + '</a>' + (item.b ? '<a href="'+bookHash('home',item.b)+'">全書摘要</a>':'') + starButton(item.hash) + '</div></article>').join('') +
    '<button data-day="' + day + '" aria-pressed="' + done + '">' +
    (done ? '✓ 今日已溫故 · 撤銷' : '完成今日溫故') + '</button> <a href="#saved">查看收藏</a>';
}

function profileView() {
  const stats=site.profile || profileStats(readingData().stats);
  const count=stats.reduce((sum,g)=>sum+g.own,0);
  const hot=stats.reduce((sum,g)=>sum+g.hot,0);
  const shared=stats.reduce((sum,g)=>sum+g.overlap,0);
  const ranked=stats.filter(g=>g.own);
  const lead=ranked[0];
  const pct=(n,total)=>total?(100*n/total).toFixed(1)+'%':'—';
  const topicsSeen=crossBookTopics.map(t=>({t,stars:journal.stars.filter(({hash})=>hash==='#topic/'+t.id ||
    topicBooks(t).has(hash.split('/')[1]) && hash.startsWith('#book/')).length})).filter(r=>r.stars).sort((a,b)=>b.stars-a.stars);
  return '<h2>個人認知畫像</h2><p class="intro">依目前書架的劃線和本機收藏整理。分類反映本次收錄範圍，無法由數量推斷能力或立場。</p>' +
    '<a class="overlap-link" href="#interests">我的關注點 · 回看不同書裡劃過的同一個問題 →</a>'+
    '<article class="thread"><h3>閱讀重心</h3><p>' + (lead ? '個人劃線最多的是「' + escape(lead.category) +
      '」，佔 ' + pct(lead.own,count) + '。同類書籍佔熱門劃線的 ' + pct(lead.hot,hot) + '。' : '尚無可統計的個人劃線。') +
    '</p><p>個人 ' + count + ' 則 · 熱門 ' + hot + ' 則 · 同書同句 ' + shared +
    ' 則</p><p class="meta">同書內去除空白、標點後按全文去重。劃線長短或版本不同可能漏算重合。熱門數量受章節覆蓋影響。</p></article>' +
    (topicsSeen.length ? '<h3>收藏涉及的主題</h3><p class="meta">依收藏的主題和所屬書籍關聯，一筆可能涉及多個主題。</p><div class="tags">' +
      topicsSeen.map(({t,stars})=>'<a href="#topic/'+t.id+'">'+escape(t.title)+' · '+stars+'</a>').join('') + '</div>' : '') +
    '<h3 class="section-heading">各分類佔比</h3>' + stats.map(g => {
      const {sample,alternate}=g;
      return '<article><h3>' + escape(g.category) + ' · ' + g.books + ' 本</h3>' +
        [['個人',g.own,count],['熱門',g.hot,hot]].map(([label,n,total]) =>
          '<p class="meta">' + label + ' ' + n + ' 則 · ' + pct(n,total) + '</p><progress aria-label="' +
          label + '佔比" value="' + n + '" max="' + (total||1) + '"></progress>').join('') +
        '<p class="meta">重合 ' + g.overlap + ' 則</p>' + [sample,alternate].map((r,i) => r ?
          '<p><a href="' + r.hash + '">' + (i?'熱門另選':'個人例句') + ' · ' +
          escape(booksById.get(r.book).metadata.displayTitle) + '</a>　' + escape(snippet(r.text).slice(0,65)) + '</p>' : '').join('') + '</article>';
    }).join('');
}

function readingControls(route, i) {
  if (route==='chapter' && sections[i]) {
    if (sections[i].highlightReview) return starButton(bookHash('chapter/'+i));
    for (const quote of document.querySelectorAll('#content blockquote[id]')) {
      const suffix=quote.id.replace('-','/');
      quote.insertAdjacentHTML('afterend',starButton(bookHash('chapter/'+i+'/'+suffix)));
    }
    return starButton(bookHash('chapter/'+i));
  }
  if (route==='home') return starButton(bookHash('home'))+
    '<a class="book-stars" href="#saved/'+escape(activeBook.id)+'">本書收藏</a>';
  if (route==='concept' || route==='topic') return starButton(location.hash);
  return '';
}
function updateBadges() {
  const saved=new Set(journal.stars.map(r=>r.key));
  for(const match of document.querySelectorAll('button[data-star]')) {
    const on=saved.has(match.dataset.key);
    match.setAttribute('aria-pressed',String(on));
    match.textContent=on?'★ 已收藏':'☆ 收藏';
  }
}
window.addEventListener('storage',event=>{
  if(temporary || (event.key && event.key!==stateKey))return;
  refreshJournal();
  if(savedPage())navigate();
  else updateBadges();
});
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-star], button[data-day]');
  if (!button) return;
  const {star,key,day}=button.dataset;
  refreshJournal();
  if (star) {
    const index=journal.stars.findIndex(x=>x.key===key);
    const remove=button.getAttribute('aria-pressed')==='true';
    if(remove && index>=0)journal.stars.splice(index,1);
    if(!remove && index<0)journal.stars.unshift({hash:star,key});
    persist();
    if (savedPage()) {
      const y=window.scrollY;
      redrawStars();
      if(remove) {
        const notice=document.querySelector('#star-status');
        notice.className='removed';
        notice.innerHTML='已取消收藏　<button>復原</button>';
        const undo=notice.querySelector('button');
        undo.focus({preventScroll:true});
        undo.onclick=()=>{
          refreshJournal();
          if(!journal.stars.some(r=>r.key===key))journal.stars.splice(Math.max(0,index),0,{hash:star,key});
          persist();
          redrawStars('已復原收藏。');
          window.scrollTo(0,y);
        };
      }
      return;
    }
    updateBadges();
  } else {
    const n=Number(day);
    const exists=journal.days.includes(n);
    journal.days=exists?journal.days.filter(d=>d!==n):[n,...journal.days].slice(0,365);
    persist();
    button.setAttribute('aria-pressed',String(!exists));
    button.textContent=exists?'完成今日溫故':'✓ 今日已溫故 · 撤銷';
  }
});
