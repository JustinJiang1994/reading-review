const site = JSON.parse(document.querySelector('#book').textContent);
const {books, crossBookTopics} = site;
const crossBookTopicsById = new Map(crossBookTopics.map(topic => [topic.id, topic]));
const topicsByBook = new Map();
const topicBooks=t=>new Set([...t.sources.map(s=>s.book),...t.menu.flatMap(([, ,ids])=>ids)]);
for (const topic of crossBookTopics) {
  for (const id of topicBooks(topic)) {
    if (!topicsByBook.has(id)) topicsByBook.set(id, []);
    topicsByBook.get(id).push(topic);
  }
}
const booksById = new Map(books.map(book => [book.id, book]));
const booksByAuthor = new Map();
for (const book of books) {
  for (const author of book.metadata.authors) {
    if (!booksByAuthor.has(author)) booksByAuthor.set(author, []);
    booksByAuthor.get(author).push(book);
  }
}
const authorHash = author => '#author/' + encodeURIComponent(author);
function decodeAuthor(parameter) {
  try { return decodeURIComponent(parameter || ''); } catch { return ''; }
}
const categories = [...new Set(books.map(book => book.metadata.category))];
const chapterList = document.querySelector('#chapter-list');
const toc = document.querySelector('#toc');
let activeBook, sections, topics, metadata;
const bookHash = (route, book = activeBook) => '#book/' + book.id + '/' + route;
function parseHash(hash) {
  const parts = hash.slice(1).split('/');
  if (parts[0] === 'book') return {book: booksById.get(parts[1]), parts: parts.slice(2)};
  return {book: books[0], parts};
}
const content = document.querySelector('#content');
const rail = document.querySelector('#rail');
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const chapterLink = index => '<a href="' + bookHash('chapter/' + index) + '">' + escape(chapterTitle(sections[index])) + '</a>';
const conceptLink = index => '<a href="' + bookHash('concept/' + index) + '">' + escape(topics[index][0]) + '</a>';
const preview = document.querySelector('#link-preview');
const highlightLink = (chapter, index) => '<a href="' + bookHash('chapter/' + chapter + '/highlight/' + index) + '">第 ' + (index + 1) + ' 則</a>';

function showPreview(link) {
  const {book, parts: [route, param, segment, quote]} = parseHash(link.hash);
  const chapter = book?.sections?.[Number(param)];
  const topic = Object.values(book?.concepts ?? {})[Number(param)];
  if (route === 'chapter' && chapter) {
    preview.textContent = segment === 'highlight' ? chapter.highlights.concat(chapter.syncedHighlights || [])[Number(quote)]
      : segment === 'popular' ? chapter.popularHighlights?.[Number(quote)]?.text : chapter.chapterSynthesis || chapter.summary;
  } else if (route === 'chapter' && !chapter && (reviewCards.has(link.hash) || topicExcerpts.has(book?.id+'/'+param))) {
    preview.textContent = reviewCards.get(link.hash)?.text || topicExcerpts.get(book?.id+'/'+param)?.lines.get(Number(quote)) || '';
  } else if (route === 'chapter' && !chapter && site.profile) {
    preview.textContent = site.profile.flatMap(g=>[g.sample,g.alternate]).find(r=>r?.hash===link.hash)?.text || '';
  } else if (route === 'concept' && topic) {
    preview.textContent = topic;
  } else if (route === 'topic') {
    preview.textContent = crossBookTopicsById.get(param)?.description || '';
  } else if (route === 'author') {
    preview.textContent = booksByAuthor.get(decodeAuthor(param))
      ?.map(item => item.metadata.displayTitle).join('、') || '';
  } else if (route === 'home' && book) {
    preview.textContent = [book.metadata.displayAuthor, book.metadata.category,
      book.preview || book.deepReview?.thesis || book.sections?.[0]?.chapterSynthesis || book.sections?.[0]?.summary].filter(Boolean).join(' · ');
  } else {
    return;
  }
  if (!preview.textContent) return;
  preview.hidden = false;
  link.setAttribute('aria-describedby', 'link-preview');
  const rect = link.getBoundingClientRect();
  preview.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - preview.offsetWidth - 8)) + 'px';
  const below = rect.bottom + 8;
  preview.style.top = (below + preview.offsetHeight < window.innerHeight
    ? below : Math.max(8, rect.top - preview.offsetHeight - 8)) + 'px';
}
function hidePreview(link) {
  preview.hidden = true;
  link?.removeAttribute('aria-describedby');
}
for (const [show, hide] of [['mouseover', 'mouseout'], ['focusin', 'focusout']]) {
  document.addEventListener(show, event => {
    if(window.matchMedia?.('(hover: none)').matches)return;
    const link = event.target.closest('a[href^="#"]');
    if (link && !link.contains(event.relatedTarget)) showPreview(link);
  });
  document.addEventListener(hide, event => {
    const link = event.target.closest('a[href^="#"]');
    if (link && !link.contains(event.relatedTarget)) hidePreview(link);
  });
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hidePreview(document.activeElement);
});
window.addEventListener('scroll', () => hidePreview(), {passive:true});
// Native image lazy loading may fetch the entire shelf on a fast connection.
const coverObserver=typeof IntersectionObserver==='function' ? new IntersectionObserver(entries=>{
  for(const {target:img,isIntersecting} of entries) {
    if(!isIntersecting || !img.isConnected)continue;
    coverObserver.unobserve(img);
    if(img.dataset.large)img.srcset=img.dataset.large+' 2x';
    img.src=img.dataset.src;
  }
},{rootMargin:'100px 0px'}):null;
function bookCover(book, eager = true, shelf = false) {
  const info = book.metadata;
  const large=info.coverFile;
  const small=shelf && book.small && large?large.replace('covers/','covers/small-'):null;
  const deferred=!eager && coverObserver && book.asset;
  const file=(deferred?'data-src':'src')+'="'+escape(small || large || '')+'"';
  const variant=small?(deferred?' data-large="'+escape(large)+'"':' srcset="'+escape(large)+' 2x"'):'';
  return '<div class="book-cover' + (large ? ' has-cover' : '') + '" aria-hidden="true">' +
    (large ? '<img '+file+variant+' alt="" ' +
      (eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" fetchpriority="low"') + ' decoding="async">' : '') +
    '<span>' + escape(info.displayTitle) + '</span></div>';
}
document.addEventListener('error', event => {
  if (event.target.matches?.('.book-cover img')) event.target.parentElement.classList.remove('has-cover');
}, true);
document.addEventListener('change',event=>{
  if(event.target.id==='category-select')location.hash=event.target.value;
});
function bookShelf(items) {
  return '<div class="shelf">' + items.map((book,i) => {
    const info=book.metadata, home=bookHash('home',book);
    return '<article class="book-card"><a class="jacket" href="'+home+'" aria-label="複習 '+escape(info.displayTitle)+'">'+
      bookCover(book,i<3,true)+'</a><div><h3><a href="'+home+'">'+escape(info.displayTitle)+'</a></h3>'+
      '<p class="byline">'+authorLinks(book)+'</p><div class="metrics">'+statLine(book)+'</div>'+
      '<div class="shortcuts"><a href="'+bookHash('minute',book)+'">一分鐘</a><a href="'+bookHash('five',book)+'">五分鐘</a><a href="'+bookHash('chapters',book)+'">逐章</a>'+
      '<a href="'+bookHash('chapters/popular',book)+'">逐章熱門</a></div></div></article>';
  }).join('') + '</div>';
}
function popularHighlights(chapter) {
  if (!chapter.highlightReview && !chapter.popularOnly && chapter.sourceLabel && chapter.sourceLabel !== '原始劃線') return '';
  const items = chapter.popularHighlights;
  const body = items?.length
    ? items.map((item, i) => '<blockquote id="popular-' + i + '" tabindex="-1" lang="zh-Hans">' + escape(item.text) + '</blockquote>' +
        (Number.isInteger(item.count) ? '<p class="meta">' + item.count.toLocaleString('zh-Hant') + ' 人劃線</p>' : '')).join('')
    : '<p class="meta">' + (items ? '這一章目前沒有可顯示的熱門劃線。' : '這一章尚未匯入熱門劃線。') + '</p>';
  return '<article aria-labelledby="popular-title"><h3 id="popular-title">微信讀書熱門劃線</h3>' +
    (metadata.popularEdition ? '<p class="meta">' + escape(metadata.popularEdition) + '</p>' : '') + body + '</article>';
}
function reviewPoints(review) {
  return '<ul>' + review.points.map(point =>
    '<li><span class="meta">' + escape(point.source) + '</span> ' + escape(point.text) + '</li>').join('') + '</ul>';
}

function bookPopularSamples(book) {
  const items = book.popularBookSamples;
  if (!items?.length) return '';
  return '<section><h3 class="section-heading">全書熱門劃線</h3><p class="meta">微信讀書全書榜' +
    (book.metadata.popularEdition ? ' · ' + escape(book.metadata.popularEdition) : '') + '</p>' +
    items.map(item => '<article><p class="meta">' + escape(item.title) +
      (Number.isInteger(item.count) ? ' · ' + item.count.toLocaleString('zh-Hant') + ' 人劃線' : '') +
      '</p><blockquote lang="zh-Hans">' + escape(item.text) + '</blockquote></article>').join('') + '</section>';
}

function sourceLinks(book, refs = []) {
  if (!refs.length) return '';
  return '<div class="tags sources">' + refs.map(({chapter, kind, index}) => {
    const label = kind === 'highlight' ? '我的劃線' : '熱門劃線';
    const title = book.sections ? chapterTitle(book.sections[chapter]) : topicExcerpts.get(book.id+'/'+chapter)?.title || '';
    return '<a href="' + bookHash('chapter/' + chapter + '/' + kind + '/' + index, book) +
      '">' + label + ' · ' + escape(title) + ' · ' + (index + 1) + '</a>';
  }).join('') + '</div>';
}

function deepReview(book) {
  const review = book.deepReview;

  return '<article class="deep"><h3>' + escape(review.question) + '</h3><ol>' + review.points.map(point => {
    const [first,...other]=pointSources(book,point);
    return '<li><strong>' +
      conceptLink(topics.findIndex(([name]) => name === point.name)) + '</strong><p>' +
      escape(point.text) + '</p>' + evidenceLine(book,first) + sourceLinks(book,other) + '</li>';
    }).join('') +
    '</ol><div class="scope"><h4>適用邊界</h4><p>' + escape(review.limit) +
    '</p><h4>複習時可以試試</h4><p>' + escape(review.application) + '</p></div></article>';
}

function comparison(topic) {
  const pair = topic.comparison;
  if (!pair) return '';
  return '<section class="compare"><h3>跨書觀點對照</h3><h3 class="question">' + escape(pair.question) +
    '</h3><div class="grid">' + pair.sides.map(side => {
      const b = booksById.get(side.book);
      const src = topic.sources.find(entry => entry.book === side.book);
      return '<article><h4><a href="' + bookHash('home', b) + '">' + escape(b.metadata.displayTitle) +
        '</a></h4><p class="meta">' + authorLinks(b) + '</p><p>' + escape(side.text) + '</p>' +
        sourceLinks(b, [{chapter:src.chapter, kind:'highlight', index:src.highlight}]) + '</article>';
    }).join('') + '</div><h4>放在一起看</h4><p>' + escape(pair.contrast) +
    '</p><h4>什麼情況下用哪個角度？</h4><p>' + escape(pair.context) +
    '</p><h4>帶回日常</h4><p>' + escape(pair.practice) + '</p>' +
    (['risk','market-cycles','decision-making'].includes(topic.id)?forecastLink:'')+'</section>';
}

const authorLinks = book => book.metadata.authors.map(name =>
  '<a href="' + authorHash(name) + '">' + escape(name) + '</a>').join('、');
const authorThreads = new Map([
  ['霍華德・馬克斯', '從單筆投資的價格與風險，走到整體市場的心理與信用週期。兩本書都追問，當預測並不可靠，今天的價格給了多少犯錯餘地？'],
  ['安妮·杜克', '一冊從撲克說明資訊不完整時，技巧和運氣如何交織。實踐版再把事前記錄、比較選項與想像失敗，變成事後能核對的步驟。'],
  ['史蒂芬·柯维', '從選擇回應、釐清方向到把時間留給要事，個人的優先次序最後還得經過合作關係的考驗。'],
  ['凌波', '把不同指標放回量價、位置和時間的背景裡比較。讀圖提供假設，管理每筆可能損失與回看交易紀錄，才有機會檢驗整套方法。'],
  ['纳西姆·尼古拉斯·塔勒布', '從一次成功背後看不見的其他結局，延伸到少數足以改寫全局的意外。兩個角度都提醒讀者留意歷史樣本沒有呈現的部分。'],
  ['罗伯特·清崎', '先辨認收入有多少能留下，再區分收入依賴個人工作、企業系統還是資產。投資計畫把這些來源接回想要維持的生活。'],
  ['莎伦·莱希特', '兩部合著從工作與企業的分工，談到經營者和投資人掌握的資訊差異。讀時可以沿著「誰讓收入繼續產生」這個問題比較。'],
]);
for (const name of ['史蒂芬·列维特','史蒂芬·都伯纳']) {
  authorThreads.set(name, '兩部合著從動機出發，追查人們在規則改變後真正做了什麼。比較不同案例時，尤其值得留意原本沒算進去的間接後果。');
}

function authorView(author, works) {
  const thread = authorThreads.get(author);
  const links = new Set(works.flatMap(b => topicsByBook.get(b.id) || []));
  return '<p><a href="#authors">全部作者</a></p><h2>' + escape(author) + '</h2><p class="meta">' +
    works.length + ' 本書 · 依書架筆記整理，合著觀點按作品呈現</p>' +
    (thread ? '<article class="thread"><h3>貫穿作品的問題</h3><p>' + escape(thread) + '</p></article>' : '') +
    '<div class="tags">' + [...links].map(t => '<a href="#topic/' + t.id + '">' + escape(t.title) + ' · 跨書對照</a>').join('') +
    '</div><h3 class="section-heading">作品與觀點</h3>' + works.map(b => {
      const review = b.deepReview;
      const lead = review?.thesis || b.highlightSynthesis?.join(' ') || b.sections[0]?.chapterSynthesis || '';
      const ideas = Object.entries(b.concepts);
      return '<article><h3><a href="' + bookHash('home', b) + '">' + escape(b.metadata.displayTitle) + '</a></h3>' +
        (b.metadata.authors.length > 1 ? '<p class="meta">合著 · ' + authorLinks(b) + '</p>' : '') +
        '<p>' + escape(lead) + '</p><div class="tags">' + ideas.map(([name],i) =>
          '<a href="' + bookHash('concept/' + i,b) + '">' + escape(name) + '</a>').join('') + '</div>' +
        sourceLinks(b, Object.values(b.conceptSources || {}).flat().filter((r,i,all) =>
          i === all.findIndex(v => v.kind === r.kind))) +
        '<p class="meta"><a href="' + bookHash('chapters',b) + '">章節筆記</a> · <a href="#graph/book/' + b.id + '">書籍關聯</a></p></article>';
    }).join('');
}

function authorsIndex() {
  const groups = [...booksByAuthor].sort((a,b) => b[1].length - a[1].length || a[0].localeCompare(b[0],'zh'));
  return '<h2>作者觀點</h2><p class="intro">從書架上的 ' + groups.length + ' 位作者與編者，回到每本書的觀點及原文。</p>' +
    '<div class="grid">' + groups.map(([name, works]) => '<article><h3><a href="' + authorHash(name) + '">' +
      escape(name) + '</a></h3><p class="meta">' + works.length + ' 本 · ' + escape(works[0].metadata.displayTitle) +
      (works.length > 1 ? ' 等' : '') + '</p></article>').join('') + '</div>';
}

// Each branch is an actual curated relation or book passage. Native links also work offline.
function graphView(kind, id) {
  const book = kind === 'book' ? booksById.get(id) : null;
  const topic = book ? null : crossBookTopicsById.get(id) || crossBookTopics[0];
  const title = book ? book.metadata.displayTitle : topic.title;
  const node = (href, label, detail) => '<li><a href="' + href + '"><span class="meta">' +
    escape(detail) + '</span><strong>' + escape(label) + '</strong></a></li>';
  const branch = (label, items) => items.length ?
    '<section class="branch"><h3>' + label + '</h3><ul>' + items.join('') + '</ul></section>' : '';
  const branches = book ?
    branch('關聯主題', (topicsByBook.get(book.id) || []).map(t => node('#graph/topic/'+t.id,t.title,'回到主題'))) +
    branch('作者', book.metadata.authors.map(a => node(authorHash(a),a,'作者觀點'))) +
    branch('書中概念', Object.keys(book.concepts).map((name,i) => node(bookHash('concept/'+i,book),name,'章節與原文'))) :
    branch('相關主題', topic.relations.map(r => node('#graph/topic/'+r.topic,crossBookTopicsById.get(r.topic).title,r.label))) +
    branch('相關書籍', [...topicBooks(topic)].map(k => {
      const b = booksById.get(k);
      return node('#graph/book/'+b.id,b.metadata.displayTitle,b.metadata.displayAuthor);
    }));
  return '<h2>知識關聯圖譜</h2><nav class="shelf-filters" aria-label="選擇圖譜主題">' +
    crossBookTopics.map(t => '<a href="#graph/topic/' + t.id + '"' + (t===topic ? ' aria-current="page"' : '') +
      '>' + escape(t.title) + '</a>').join('') + '</nav><p class="intro">點選分支切換主題或書籍，從概念讀到原文。</p>' +
    '<nav class="tree" aria-label="關聯分支"><a class="root" href="' + (book ? bookHash('home',book) : '#topic/'+topic.id) +
    '"><strong>' + escape(title) + '</strong><span>' + (book ? '查看全書重點' : '查看跨書對照') +
    ' ↗</span></a><div class="branches">' + branches + '</div></nav>';
}

function renderTopics() {
  return '<h2>跨書主題</h2>'+contrastIndex()+guideLinks()+'<h3>知識點索引</h3><div class="tags">' + forecastLink + '<a href="#interests">我的關注點</a><a href="#graph">知識關聯圖譜</a><a href="#authors">作者觀點</a></div><div class="section-heading grid">' + crossBookTopics.map(topic =>
    '<article><h3><a href="#topic/' + topic.id + '">' + escape(topic.title) +
    '</a></h3><p>' + escape(topic.summary) + '</p><p class="meta">' +
    topicBooks(topic).size + ' 本書 · ' + topic.relations.length + ' 個關聯</p></article>').join('') + '</div>';
}

function topicRelations(topic) {
  const neighbors = topic.relations.map(({topic: id, label}) => {
    const destination = crossBookTopicsById.get(id);
    return '<li><span>' + escape(label) + '</span><a href="#topic/' + id + '">' +
      escape(destination.title) + '</a></li>';
  }).join('');
  return '<nav class="topic-relations" aria-label="知識點關聯"><h3>沿著知識點探索</h3><ul>' +
    neighbors + '</ul></nav>';
}

function renderTopic(topic) {
  if (!topic) return '<h2>找不到主題</h2><p><a href="#topics">返回知識點索引</a></p>';
  const passages = topic.sources.map(({book: id, chapter, highlight, guide}) => {
    const book = booksById.get(id);
    const section = book.sections?.[chapter];
    const cached=topicExcerpts.get(id+'/'+chapter);
    const hash = bookHash('chapter/' + chapter + '/highlight/' + highlight, book);
    const text = section?.highlights[highlight] ?? cached.lines.get(highlight);
    const excerpt = !guide && text.length > 240 ? text.slice(0, 240).trimEnd() + '…' : text;
    return '<article><h3>' + escape(book.metadata.displayTitle) +
      '</h3><p class="meta">' + escape(book.metadata.displayAuthor) + '</p>' +
      (guide ? '<p>' + escape(guide) + '</p>' : '') + '<blockquote lang="zh-Hans">' + escape(excerpt) +
      '</blockquote><p><a href="' + hash + '">查看原始劃線 · ' + escape(section?.title ?? cached.title) + '</a></p></article>';
  }).join('');
  return '<p><a href="#topics">返回知識點索引</a></p><h2>' + escape(topic.title) +
    '</h2><p><a href="#graph/topic/' + topic.id + '">探索關聯圖譜</a>　<a href="#interests/'+topic.id+'">只看我的劃線</a></p>' + caseLinks(null,topic) + comparison(topic) + '<article><h3>摘要</h3><p>' + escape(topic.summary) +
    '</p>' + (topic.content ? '<h3 class="section-heading">內容</h3><p>' + escape(topic.content) + '</p>' :
      '<p class="meta">對照內容載入失敗，以下保留書中原文。</p>') + '</article>' +
    topicRelations(topic) +
    (topic.question ? '<article><h3>先想一個問題</h3><p>' + escape(topic.question) + '</p></article>' : '') +
    '<h3 class="section-heading">相關書籍的劃線</h3><div class="topic-passages">' + passages + '</div>' +
    (topic.action ? '<section class="section-heading"><article><h3>如何使用</h3><p>' +
      escape(topic.action) + '</p><h3>怎麼知道有改變</h3><p>' + escape(topic.followUp) + '</p></article></section>' : '');
}

function relatedTopics(book) {
  const related = topicsByBook.get(book.id) || [];
  if (!related.length) return '';
  return guideLinks(book)+'<section><h3 class="section-heading">相關跨書主題</h3><div class="tags">' +
    (forecastBooks.has(book.id)?forecastLink:'')+related.map(topic => '<a href="#topic/' + topic.id + '">' + escape(topic.title) + '</a>').join('') +
    '</div></section>';
}

// Each browser history entry owns its own return target. No journal or
// cross-session reading position is needed, including in the offline file.
let returnTo=null, pendingVisit=null;
if(window.history)window.history.scrollRestoration='manual';
const currentHash=()=>location.hash||'#library';
function visit() {
  const state=window.history?.state?.review;
  return state?.hash===currentHash()?state:{hash:currentHash()};
}
function saveVisit(fields) {
  if(!window.history)return;
  window.history.replaceState({...window.history.state,review:{...visit(),...fields}},'');
}
function enterVisit() {
  if(pendingVisit?.hash===currentHash())saveVisit(pendingVisit);
  pendingVisit=null;
  returnTo=visit().origin;
}
function rememberLink(link,to) {
  const {hash,origin,shelf}=visit();
  if(to===hash)return;
  const [route,mode,filter]=parseHash(hash).parts;
  const label={minute:'一分鐘',five:'五分鐘',personal:'我的重點',guide:'專題',contrast:'觀點對照',chapters:mode==='paired'?'對讀':'逐章',
    home:'全書摘要',compare:'對照',concept:'串讀',daily:'溫故',saved:'收藏',interests:'關注點'}[route]||'上頁';
  const inPage=link?.closest('#content') && !link.hasAttribute('data-switch');
  const n=inPage?[...content.querySelectorAll('a')].filter(a=>a.hash===to).indexOf(link):-1;
  const mark={to,n,y:inPage?link.getBoundingClientRect().top:0,scroll:window.scrollY};
  saveVisit({mark});
  const back={from:hash,depth:1,label,mark,section:visit().section,picks:mode==='popular' && filter==='picks'};
  const deeper=ref=>ref && {...ref,depth:ref.depth+1};
  pendingVisit={hash:to,shelf:route==='library'?back:deeper(shelf)};
  if(parseHash(to).parts[0]==='library')pendingVisit.shelf=null;
  if(parseHash(to).parts[0]==='chapter')pendingVisit.origin=route==='chapter'?deeper(origin):back;
}
document.addEventListener('click',e=>{
  if(e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey)return;
  const link=e.target.closest('a[href^="#"]');
  if(!link || link.target)return;
  const back=link.hasAttribute('data-back')?returnTo:link.matches('header a[href^="#library"]')?visit().shelf:null;
  if(back && link.hash===back.from) {
    // Long reading sessions can outlive the browser's finite Back stack.
    // Follow the real href with the original anchor if that entry was evicted.
    if(back.depth>=window.history.length) {
      pendingVisit={hash:back.from,section:back.section,mark:back.mark,
        shelf:back===returnTo?visit().shelf:null};
      return;
    }
    e.preventDefault();
    window.history.go(-back.depth);
    return;
  }
  rememberLink(link,link.hash);
});
function restoreSource(mark) {
  const link=mark.n>=0 && [...content.querySelectorAll('a')].filter(a=>a.hash===mark.to)[mark.n];
  if(!link) {
    window.scrollTo(0,mark.scroll);
    return;
  }
  const bar=content.querySelector('.index-tools,.within');
  const top=document.querySelector('header').getBoundingClientRect().bottom+
    (bar && getComputedStyle(bar).position!=='fixed'?bar.offsetHeight:0);
  const y=Math.min(innerHeight-40,Math.max(top+4,mark.y));
  if(link.closest('.within'))window.scrollTo(0,mark.scroll);
  else window.scrollBy(0,link.getBoundingClientRect().top-y);
  link.focus({preventScroll:true});
  hidePreview(link);
  const item=link.closest('.quote-item,.pair-lines>div,.pair-shared,.peak,.book-card,.case-book')||link;
  item.classList.add('returned');
  setTimeout(()=>item.classList.remove('returned'),2000);
}
function render() {
  hidePreview();
  const {mark,shelf}=visit();
  for(const a of document.querySelectorAll('header a[href^="#library"]'))a.href=shelf?.from||'#library';
  currentList?.resize?.disconnect();
  currentList=null;
  const state = parseHash(location.hash || '#library');
  const [requestedRoute, parameter, segment, quote] = state.parts;
  const route = state.book ? requestedRoute : 'library';
  activeBook = state.book || books[0];
  if(!['chapter','chapters'].includes(route) || switchTarget?.book!==activeBook.id)switchTarget=null;
  ({sections, metadata} = activeBook);
  topics = Object.entries(activeBook.concepts || {});
  const onTopics = ['author','authors','topics','topic','graph','forecast','guide','contrast'].includes(route);
  const readingTitles = new Map([['saved','我的複習'],['daily','每日溫故'],['profile','個人認知畫像'],['interests','我的關注點']]);
  const onShelf = route === 'library' || readingTitles.has(route) || onTopics;
  const author = route === 'author' ? decodeAuthor(parameter) : '';
  toc.hidden = onShelf;
  rail.hidden = onShelf || !topics.length;
  document.querySelector('.booknav').hidden=toc.hidden;
  const label=document.querySelector('#book-name');
  label.textContent=metadata.displayTitle;
  if(route==='chapter' && sections[Number(parameter)] && (['hot','popular'].includes(segment) || pairAtSource(activeBook,Number(parameter)))) {
    label.insertAdjacentHTML?.('beforeend','<span class="reader-chapter">'+escape(entryTitle(activeBook,Number(parameter)))+'</span>');
  }
  label.href=bookHash('home');
  chapterList.innerHTML = toc.hidden || route==='chapters' ? '' : readingOrder(activeBook).map(tocEntry).join('');
  for (const link of document.querySelectorAll('header [data-mode]')) {
    if (['library','topics','saved','daily'].includes(link.dataset.mode)) continue;
    link.hidden = toc.hidden || (link.dataset.mode === 'concepts' && !topics.length);
    link.href = bookHash(link.dataset.mode);
  }
  const pageTitle = readingTitles.get(route) || author || ({forecast:'面對預測',authors:'作者觀點',graph:'知識關聯圖譜'})[route]
    || (onTopics ? crossBookTopicsById.get(parameter)?.title || '跨書主題' : onShelf ? '書架' : metadata.displayTitle);
  document.title = pageTitle + '｜讀書複習';
  hidePreview();
  const index = Number(parameter);
  let body;
  switch (route) {
    case 'saved':
      body = savedView(parameter);
      break;
    case 'daily':
      body = dailyView();
      break;
    case 'profile':
      body = profileView();
      break;
    case 'interests':
      body=interestsView(crossBookTopicsById.get(parameter));
      break;
    case 'authors':
      body = authorsIndex();
      break;
    case 'graph':
      body = graphView(parameter, segment);
      break;
    case 'contrast':
      body=contrastView(crossBookTopicsById.get(parameter),segment,quote);
      break;
    case 'guide':
      body=guideView(parameter);
      break;
    case 'forecast':
      body = forecastView();
      break;
    case 'topics':
      body = renderTopics();
      break;
    case 'topic':
      body = renderTopic(crossBookTopicsById.get(parameter));
      break;
    case 'chapter': {
      const chapter = sections[index];
      if (!chapter) break;
      if (chapter.highlightReview) {
        body = chapterReview(chapter, index, segment);
        break;
      }
      if (chapter.popularOnly) {
        body = '<h2>' + escape(chapter.title) + '</h2>' + popularHighlights(chapter);
        break;
      }
      const original = chapter.highlights.map((text, i) => '<blockquote tabindex="-1" id="highlight-' + i + '" lang="zh-Hans">' + escape(text) + '</blockquote>').join('');
      body = '<h2>' + escape(chapter.title) + '</h2><article><p class="meta">' + escape(chapter.summaryLabel || '複習摘要') + '</p><p>' + escape(chapter.chapterSynthesis || chapter.summary) + '</p><p class="refs">對應' + escape(chapter.sourceLabel || '原始劃線') + ' ' + chapter.references.map(ref => highlightLink(index, ref)).join(' ') + '</p><div class="tags">' + chapter.concepts.map(conceptLink).join('') + '</div></article><article><section aria-labelledby="highlights-title"><h3 id="highlights-title">' + escape(chapter.sourceLabel || '原始劃線') + '（' + chapter.highlights.length + ' 則）</h3>' + original + '</section></article>' + popularHighlights(chapter) + chapterNav(activeBook,index);
      break;
    }
    case 'minute':
      body=minuteView(activeBook);
      break;
    case 'personal':
      body=personalView(activeBook);
      break;
    case 'compare':
      body=differenceView(activeBook,parameter,segment);
      break;
    case 'five':
      body=fiveMinutes(activeBook,parameter==='more');
      break;
    case 'chapters':
      body = renderIndex(activeBook,parameter,segment);
      break;
    case 'concepts':
      body = '<h2>概念索引</h2><div class="grid">' + topics.map(([name, description], i) => '<article><h3>' + conceptLink(i) + '</h3><p>' + escape(description) + '</p></article>').join('') + '</div>';
      break;
    case 'concept':
      if (topics[index]) body=conceptTrail(activeBook,index);
      break;
    case 'author': {
      const works = booksByAuthor.get(author) || [];
      body = works.length ? authorView(author, works) : '<p>書架上沒有這位作者的筆記。</p>';
      break;
    }
    case 'library': {
      const selectedCategory = categories.find((_, i) => String(i) === parameter)
        || (parameter === 'category' ? books[0].metadata.category : '');
      const menu = ['全部', ...categories].map((label, i) =>
        '<a href="#library' + (i ? '/' + (i - 1) : '') + '"' +
        ((selectedCategory || '全部') === label ? ' aria-current="page"' : '') + '>' + escape(label) + '</a>').join('');
      const visibleBooks = books.filter(book => !selectedCategory || book.metadata.category === selectedCategory);
      const picker=['全部分類',...categories].map((label,i)=>
        '<option value="#library'+(i?'/'+(i-1):'')+'"'+(label===selectedCategory?' selected':'')+'>'+escape(label)+'</option>').join('');
      body = '<div class="shelf-heading"><h2>我的書架 <span>'+visibleBooks.length+' 本</span></h2>'+
        '<select aria-label="書籍分類" id="category-select">'+picker+'</select></div>'+
        '<nav class="shelf-filters" aria-label="書籍分類">' + menu + '</nav>' + bookShelf(visibleBooks);
      break;
    }
  }
  if (!body) body=quickReview(activeBook);
  coverObserver?.disconnect();
  content.innerHTML = body;
  paintExcerpts(content);
  if(route==='five' && parameter==='more') {
    const first=content.querySelector?.('.quote-item');
    if(first) {
      first.id='brief-first';
      first.tabIndex=-1;
    }
  }
  if(coverObserver && route==='library'){
    for(const img of content.querySelectorAll('img[data-src]'))coverObserver.observe(img);
  }
  const controls = readingControls(route, index);
  if (controls) document.querySelector(route==='home'?'.book-hero .metrics':'#content h1, #content h2')?.insertAdjacentHTML?.('afterend',
    '<div class="reading-controls">' + controls + '</div>');
  document.querySelector('#storage-notice').hidden = !temporary;
  const related = route === 'chapter' && sections[index] ? sections[index].concepts : topics.map((_, i) => i);
  rail.innerHTML = '<h3>' + (route === 'chapter' ? '本章概念' : '跨章概念') + '</h3>' + related.map(conceptLink).join('');

  rail.hidden=onShelf || !related.length;
  const mode = onTopics ? 'topics' : ({interests:'saved',profile:'saved',chapter:'chapters',concept:'concepts',minute:'home',personal:'home',five:'home',compare:'home'}[route] || route || 'home');
  document.querySelectorAll('[data-mode], #chapter-list a').forEach(link => {
    if (link.dataset.mode === mode || (route === 'chapter' && link.hash === bookHash('chapter/' + primarySection(activeBook,index)))) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  if (document.documentElement) {
    const height=document.querySelector('header').getBoundingClientRect().height;
    document.documentElement.style.setProperty('--bar',height+'px');
  }
  const current=chapterList.querySelector?.('[aria-current]');
  if (current) revealToc(current);
  const column=segment==='hot'?'col-popular':segment==='mine'?'col-highlight':null;
  const target = route === 'chapter' && column ? document.getElementById(column) : route === 'chapter' && ['highlight', 'popular'].includes(segment) && /^\d+$/.test(quote)
    ? document.getElementById(segment + '-' + quote) : null;
  if (target) {
    focusPassage(target);
  } else {
    window.scrollTo(0,0);
  }
  mountIndex();
  if(mark && navigation>1)restoreSource(mark);
}
function revealToc(current) {
    const pane=window.innerWidth<=690?chapterList:chapterList.closest('aside');
    const box=current.getBoundingClientRect(),area=pane.getBoundingClientRect();
    if(box.left<area.left || box.right>area.right) pane.scrollLeft+=box.left-area.left-8;
    if(box.top<area.top || box.bottom>area.bottom) pane.scrollTop+=box.top-area.top-area.height/3;
  }
// Share requests across routes. A superseded navigation may populate the cache
// but must never replace a newer page or change its recorded reading position.
const pendingParts = new Map(), topicExcerpts=new Map();
function receivePart(payload) {
  document.currentScript.readingPayload = payload;
}
function loadPart(path) {
  if (pendingParts.has(path)) return pendingParts.get(path);
  const request = new Promise((resolve,reject) => {
    const script = document.createElement('script');
    const finish = () => {
      clearTimeout(timer);
      script.remove();
      if (script.readingPayload) resolve(script.readingPayload);
      else reject(new Error('Missing reading data'));
    };
    const timer = setTimeout(finish, 40000);
    script.onload = script.onerror = finish;
    script.src = path;
    document.head.appendChild(script);
  }).finally(() => pendingParts.delete(path));
  pendingParts.set(path,request);
  return request;
}
async function loadBook(book) {
  if (!book?.asset || book.sections) return;
  const data = await loadPart(book.asset);
  if (data.id !== book.id || !Array.isArray(data.sections)) throw new Error('Book mismatch');
  Object.assign(book, data);
}
async function loadSavedBooks(rows) {
  const items=rows.filter(r=>r.hash.startsWith('#book/')).map(r=>parseHash(r.hash).book);
  await Promise.allSettled([...new Set(items)].map(loadBook));
}
function expandRotation(index) {
  const expand = (rows,kind) => rows.map(([n,slot,offset,repeated],i) => {
    const b = books[n];
    const hash = bookHash('chapter/'+slot+(kind ? '/'+kind+'/'+offset : ''), b);
    return {b,hash,k:kind ? repeated || kind+i : undefined};
  });
  return {own:expand(index.own,'highlight'), hot:expand(index.hot,'popular'), chapters:expand(index.chapters)};
}
async function loadRoute({book,parts:[route,param,segment]}) {
  if (!book) return;
  let required;
  switch(route) {
    case 'guide': {
      const g=site.guides.find(row=>row.id===param);
      if(g?.asset) g.data ??= await loadPart(g.asset);
      return;
    }
    case 'forecast':
      required = Array.from(forecastBooks.keys(),id=>booksById.get(id));
      break;
    case 'minute':
      await Promise.all([loadBook(book), (async()=>{
        if(site.minuteAsset) site.minutes ??= await loadPart(site.minuteAsset);
      })()]);
      return;
    case 'five':
      await Promise.all([loadBook(book),
        param==='more' && site.minuteAsset && !site.minutes && loadPart(site.minuteAsset).then(data=>{site.minutes=data;}),
        site.practiceAsset && !site.practice && loadPart(site.practiceAsset).then(data=>{site.practice=data;})]);
      return;
    case 'profile':
      site.profile ??= await loadPart(site.profileAsset);
      return;
    case 'daily': {
      const day=dayNumber(new Date()), offset=day-site.firstDay;
      if(dailyCache.has(day)) return;
      const path=site.dailyAssets?.[Math.floor(offset/15)];
      if(path) {
        try {
          const cards=(await loadPart(path))[offset%15];
          const rows=cards.map(card=>({...card,b:parseHash(card.hash).book}));
          for(const card of rows) reviewCards.set(card.hash,card);
          dailyCache.set(day,rows);
          return;
        } catch { /* A missing preview batch can use the full rotation. */ }
      }
      readingPool ??= expandRotation(await loadPart(site.rotationAsset));
      required = dailyItems(day).map(row => row.b);
      break;
    }
    case 'interests':
    case 'contrast':
    case 'topic': {
      const topic=crossBookTopicsById.get(param);
      if(!topic) return;
      if(topic.excerptAsset) {
        if(topic.ready) return;
        try {
          const {details,rows}=await loadPart(topic.excerptAsset);
          Object.assign(topic,details);
          topic.sources.forEach(({book,chapter,highlight},i)=>{
            const key=book+'/'+chapter;
            if(!topicExcerpts.has(key)) topicExcerpts.set(key,{title:rows[i][0],heading:rows[i][2]||{title:rows[i][0]},lines:new Map()});
            topicExcerpts.get(key).lines.set(highlight,rows[i][1]);
          });
          topic.ready=true;
          return;
        } catch (error) {
          if(route!=='topic') throw error;
          // The overview can still use the canonical passages.
        }
      }
      required = topic.sources.map(s => booksById.get(s.book));
      break;
    }
    case 'author':
      required = booksByAuthor.get(decodeAuthor(param)) || [];
      break;
    case 'saved':
      return loadSavedBooks(savedRows(param));
    case 'graph':
      required = param === 'book' ? [booksById.get(segment)] : [];
      break;
    case 'library': case 'authors': case 'topics':
      return;
    default:
      required = [book];
  }
  await Promise.all([...new Set(required)].map(loadBook));
}

// Start the secondary stylesheet alongside the first book request. The
// shelf needs no data files or extra CSS. A failed request can be retried.
let styleReady;
function loadReaderStyle() {
  if(!site.readerStyle)return;
  return styleReady??=new Promise((resolve,reject)=>{
    const link=document.createElement('link');
    link.rel='stylesheet';
    link.href=site.readerStyle;
    const fail=()=>{
      clearTimeout(timer);
      link.remove();
      styleReady=null;
      reject(new Error('Reading stylesheet unavailable'));
    };
    const timer=setTimeout(fail,15000);
    link.onerror=fail;
    link.onload=()=>{clearTimeout(timer);resolve();};
    document.head.appendChild(link);
  });
}
let navigation = 0;
async function navigate() {
  enterVisit();
  const current = ++navigation;
  const hash = location.hash || '#library';
  const state = parseHash(hash);
  if (!site.rotationAsset || state.parts[0]==='library') {
    render();
    return;
  }
  const loading = setTimeout(() => {
    if (navigation !== current) return;
    document.querySelector('.booknav').hidden=rail.hidden = toc.hidden = true;
    hidePreview();
    content.innerHTML = '<p role="status">正在載入' + (hash.startsWith('#book/') && state.book ?
      '《' + escape(state.book.metadata.displayTitle) + '》' : '閱讀內容') + '…</p>';
    window.scrollTo(0,0);
  }, 120);
  try {
    const needsOrder=hash.startsWith('#book/') && site.outlineAsset && !site.outlines;
    await Promise.all([loadReaderStyle(),loadRoute(state),needsOrder && loadPart(site.outlineAsset).then(data=>{site.outlines=data;})]);
    if (navigation === current && (location.hash || '#library') === hash) render();
  } catch (error) {
    if (navigation !== current) return;
    document.querySelector('.booknav').hidden=rail.hidden = toc.hidden = true;
    content.innerHTML = '<p role="alert">閱讀內容暫時無法載入。</p><button id="retry-load">重新載入</button>　<a href="#library">回到書架</a>';
    document.querySelector('#retry-load').onclick = navigate;
    console.error(error);
  } finally {
    clearTimeout(loading);
  }
}
if (typeof ResizeObserver !== 'undefined') {
  const header=document.querySelector('header');
  new ResizeObserver(()=>document.documentElement.style.setProperty('--bar',header.getBoundingClientRect().height+'px')).observe(header);
}
window.addEventListener('hashchange', navigate);
navigate();
