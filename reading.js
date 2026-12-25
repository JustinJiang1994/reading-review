// Browser-only state. Store source identities instead of copying passages into storage.
const stateKey = 'reading-review.v1';
const emptyJournal = () => ({stars:[], visits:{}, done:{}, days:[]});
let journal = emptyJournal(), temporary = false;
try {
  const stored = JSON.parse(localStorage.getItem(stateKey));
  if (stored && Array.isArray(stored.stars) && Array.isArray(stored.days) && stored.visits && stored.done) journal = stored;
} catch { temporary = true; }

function persist() {
  try { localStorage.setItem(stateKey, JSON.stringify(journal)); }
  catch { temporary = true; }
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
function starButton(hash, savedKey) {
  const key = savedKey || resolveItem(hash)?.key;
  if (!key) return '';
  const on = journal.stars.some(item => item.key === key);
  return '<button class="star" data-star="' + escape(hash) + '" data-key="' + escape(key) +
    '" aria-pressed="' + on + '">' + (on ? '★ 已收藏' : '☆ 收藏') + '</button>';
}
function savedView() {
  return '<h2>我的複習</h2><p class="meta">收藏只保存在此瀏覽器。點選標題可回到原文。</p>' +
    '<div class="tags"><a href="#profile">個人認知畫像</a><a href="#daily">每日溫故</a></div>' +
    (location.protocol === 'file:' && location.pathname?.includes('/.weread-local/') ?
      '<article class="section-heading"><h3>微信讀書增量同步</h3><p>在專案目錄執行 <code>python3 -B sync_weread.py preview</code> 更新清單。確認比對日期後再選擇匯入項目。</p>' +
      '<a href="sync-preview.html">查看本機預覽與待核對版本</a>　<a href="pending-reviews.html">待更新的章節摘要</a></article>' : '') +
    '<h3 class="section-heading">收藏 · ' + journal.stars.length + '</h3>' +
    (journal.stars.map(({hash,key}) => {
      const item = typeof hash === 'string' && hash.startsWith('#') ? resolveItem(hash) : null;
      return '<article>' + (item && item.key === key ?
        '<h3><a href="' + escape(hash) + '">' + escape(item.title) + '</a></h3><p>' + escape(snippet(item.text)) + '</p>' :
        '<p>原文位置已變動，請重新核對。</p>') + starButton(hash,key) + '</article>';
    }).join('') || '<p>在書頁、章節、劃線或主題旁點選「收藏」，即可在這裡重讀。</p>');
}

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
    t.sources.some(s=>hash.startsWith('#book/'+s.book+'/'))).length})).filter(r=>r.stars).sort((a,b)=>b.stars-a.stars);
  return '<h2>個人認知畫像</h2><p class="intro">依目前書架的劃線和本機收藏整理。分類反映本次收錄範圍，無法由數量推斷能力或立場。</p>' +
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
  if (route==='home') return starButton(bookHash('home'));
  if (route==='concept' || route==='topic') return starButton(location.hash);
  return '';
}
document.addEventListener('click', event => {
  const button = event.target.closest('button[data-star], button[data-day]');
  if (!button) return;
  const {star,key,day}=button.dataset;
  if (star) {
    const exists = journal.stars.some(x=>x.key===key);
    if (exists) journal.stars=journal.stars.filter(x=>x.key!==key);
    else journal.stars.unshift({hash:star,key});
    persist();
    if (location.hash==='#saved') {render();return;}
    for (const match of document.querySelectorAll('button[data-star]')) {
      if (match.dataset.key !== key) continue;
      match.setAttribute('aria-pressed',String(!exists));
      match.textContent=exists?'☆ 收藏':'★ 已收藏';
    }
  } else {
    const n=Number(day);
    const exists=journal.days.includes(n);
    journal.days=exists?journal.days.filter(d=>d!==n):[n,...journal.days].slice(0,365);
    persist();
    button.setAttribute('aria-pressed',String(!exists));
    button.textContent=exists?'完成今日溫故':'✓ 今日已溫故 · 撤銷';
  }
  if(temporary) document.querySelector('#storage-notice').hidden=false;
});
