const site = JSON.parse(document.querySelector('#book').textContent);
const {books, crossBookTopics} = site;
const crossBookTopicsById = new Map(crossBookTopics.map(topic => [topic.id, topic]));
const topicsByBook = new Map();
for (const topic of crossBookTopics) {
  for (const id of new Set(topic.sources.map(source => source.book))) {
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
const chapterTitle = chapter => (chapter.chapterContext ? chapter.chapterContext + ' / ' : '') +
  chapter.title + (chapter.aliasOf != null ? ' · 熱門劃線' : '');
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
      book.preview || book.sections?.[0]?.chapterSynthesis || book.sections?.[0]?.summary].filter(Boolean).join(' · ');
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
function bookCover(book, eager = true) {
  const info = book.metadata;
  return '<div class="book-cover' + (info.coverFile ? ' has-cover' : '') + '" aria-hidden="true">' +
    (info.coverFile ? '<img src="' + escape(info.coverFile) + '" alt="" ' +
      (eager ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" fetchpriority="low"') + ' decoding="async">' : '') +
    '<span>' + escape(info.displayTitle) + '</span></div>';
}
function bookDetails(info) {
  const publication = [info.publisher, info.year && info.year + ' 年', info.edition].filter(Boolean).join(' · ');
  const authors = info.authors.map(author =>
    '<a href="' + authorHash(author) + '">' + escape(author) + '</a>').join('、');
  return (authors ? '<p>' + authors + '</p>' : '') +
    (publication ? '<p class="meta">' + escape(publication) + '</p>' : '');
}
document.addEventListener('error', event => {
  if (event.target.matches?.('.book-cover img')) event.target.parentElement.classList.remove('has-cover');
}, true);
function bookShelf(items) {
  return '<div class="shelf">' + items.map((book,i) => {
    const info = book.metadata;
    return '<article class="book-card">' + bookCover(book,i<3) + '<div><h3><a href="' +
      bookHash('home', book) + '">' + escape(info.displayTitle) + '</a></h3>' +
      bookDetails(info) + '<p class="meta">' + escape(info.category) + ' · ' +
      (info.chapterCount || info.sectionCount) + ' 節 · ' + info.highlightCount + ' 則劃線</p>' +
      (visited(book) ? progress(book) : '') +
      '</div></article>';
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

function reviewSources(chapter) {
  if (!chapter.synthesisSources) return '';
  const kinds = new Set(chapter.synthesisSources.map(ref => ref.kind));
  return kinds.size > 1 ? '個人與熱門劃線' : kinds.has('highlight') ? '個人劃線' : '熱門劃線';
}

function chapterReview(chapter, index) {
  const review = chapter.highlightReview;
  const own = chapter.highlights.concat(chapter.syncedHighlights || []);
  const summary = chapter.chapterSynthesis;
  const refs = chapter.synthesisSources || review.points;
  const sources = refs.map(point => {
    const target = point.chapter ?? index;
    const label = point.kind === 'highlight' ? '我的劃線' : '熱門劃線';
    const context = target === index ? '' : ' · ' + chapterTitle(sections[target]);
    return '<li><a href="' + bookHash('chapter/' + target + '/' + point.kind + '/' + point.index) + '">' +
      escape(label + ' ' + (point.index + 1) + context) + '</a>' + (summary ? '' : ' · ' + escape(point.text)) + '</li>';
  }).join('');
  const originals = own.map((text, i) => '<blockquote tabindex="-1" id="highlight-' + i +
    '" lang="zh-Hans">' + escape(text) + '</blockquote>').join('');
  const related = refs.some(ref => ref.chapter != null && ref.chapter !== index);
  const count = '本頁有 ' + review.own + ' 則個人劃線、' + review.popular + ' 則熱門劃線' +
    (related ? ' · 摘要亦參考同章其他條目' : '');
  return '<h2>' + escape(chapterTitle(chapter)) + '</h2><article><h3>' +
    (summary ? '章節摘要' : '章節重點節錄') + '</h3><p class="meta">' +
    count + '</p>' +
    (chapter.needsReview ? '<p class="scope">本節有新增劃線，以下保留上次整理的摘要，待補充。</p>' : '') +
    (summary ? '<p>' + escape(summary) + '</p>' : '') +
    (summary ? '<p class="meta">對照原文</p>' : '') +
    '<ul>' + sources + '</ul></article><div class="highlight-columns"><article><h3>我的劃線</h3>' +
    (originals || '<p>目前沒有對應的個人劃線。</p>') + '</article>' +
    popularHighlights(chapter) + '</div><div class="tags">' +
    chapter.concepts.map(conceptLink).join('') + '</div><div class="jump">' +
    (index > 0 ? chapterLink(index - 1) : '') +
    (index < sections.length - 1 ? chapterLink(index + 1) : '') + '</div>';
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
    const title = chapterTitle(book.sections[chapter]);
    return '<a href="' + bookHash('chapter/' + chapter + '/' + kind + '/' + index, book) +
      '">' + label + ' · ' + escape(title) + ' · ' + (index + 1) + '</a>';
  }).join('') + '</div>';
}

function deepReview(book) {
  const review = book.deepReview;
  return '<article class="deep"><h3>' + escape(review.question) + '</h3><p>' + escape(review.thesis) +
    '</p><ol>' + review.points.map(point => '<li><strong>' +
      conceptLink(topics.findIndex(([name]) => name === point.name)) + '</strong><p>' +
      escape(point.text) + '</p>' + sourceLinks(book, point.refs) + '</li>').join('') +
    '</ol><div class="scope"><h4>適用邊界</h4><p>' + escape(review.limit) +
    '</p><h4>複習時可以試試</h4><p>' + escape(review.application) + '</p></div></article>';
}

function bookReview(book) {
  const indices = book.highlightReviewChapters.filter(i => sections[i].aliasOf == null ||
    !sections[sections[i].aliasOf]?.chapterSynthesis);
  if (!indices?.length) return '';
  const summarized = indices.filter(i => sections[i].chapterSynthesis).length;
  const paired = indices.filter(i => {
    const chapter = sections[i];
    return chapter.highlightReview.own && chapter.highlightReview.popular ||
      new Set(chapter.synthesisSources?.map(ref => ref.kind)).size === 2;
  }).length;
  const synthesis = book.highlightSynthesis;
  const samples = indices.length <= 3 ? indices : [
    indices[0], indices[Math.floor(indices.length / 2)], indices.at(-1),
  ];
  const bookExcerpts = synthesis ? '' : samples.map(i => '<article><h4>' + chapterLink(i) +
    '</h4>' + reviewPoints(sections[i].highlightReview) + '</article>').join('');
  const summaries = indices.map(i => {
    const s = sections[i];
    const sources = reviewSources(s);
    return '<article><h3>' + chapterLink(i) + '</h3>' +
      (sources ? '<p class="meta">' + sources + '</p>' : '') +
      (s.chapterSynthesis ? '<p>' + escape(s.chapterSynthesis) + '</p>' : reviewPoints(s.highlightReview)) +
      '</article>';
  }).join('');
  return '<section><h3 class="section-heading">' + (book.deepReview ? '全書深度摘要' : '全書重點') + '</h3><p class="meta">依目前可用劃線整理 · ' +
    indices.length + ' 節有素材 · ' + summarized + ' 節已整理摘要 · ' + paired + ' 節兼有個人與熱門劃線</p>' +
    (indices.some(i => sections[i].needsReview || !sections[i].chapterSynthesis) ?
      '<p class="scope">部分章節尚待整理，全書重點可能未涵蓋最新劃線。</p>' : '') +
    (book.deepReview ? deepReview(book) : synthesis ? '<article><ol>' + synthesis.map(point => '<li>' + escape(point) + '</li>').join('') +
      '</ol></article>' : '<h4>全書重點節錄</h4>' + bookExcerpts) + '<div class="tags">' +
    topics.map((_, i) => conceptLink(i)).join('') + '</div><h3 class="section-heading">各章重點索引</h3>' + summaries + '</section>';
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
    '</p><h4>帶回日常</h4><p>' + escape(pair.practice) + '</p></section>';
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
    branch('相關書籍', [...new Set(topic.sources.map(s => s.book))].map(k => {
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
  return '<h2>知識點索引</h2><div class="tags"><a href="#graph">知識關聯圖譜</a><a href="#authors">作者觀點</a></div><div class="section-heading grid">' + crossBookTopics.map(topic =>
    '<article><h3><a href="#topic/' + topic.id + '">' + escape(topic.title) +
    '</a></h3><p>' + escape(topic.summary) + '</p><p class="meta">' +
    new Set(topic.sources.map(source => source.book)).size + ' 本書 · ' + topic.relations.length + ' 個關聯</p></article>').join('') + '</div>';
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
    const section = book.sections[chapter];
    const hash = bookHash('chapter/' + chapter + '/highlight/' + highlight, book);
    const text = section.highlights[highlight];
    const excerpt = !guide && text.length > 240 ? text.slice(0, 240).trimEnd() + '…' : text;
    return '<article><h3>' + escape(book.metadata.displayTitle) +
      '</h3><p class="meta">' + escape(book.metadata.displayAuthor) + '</p>' +
      (guide ? '<p>' + escape(guide) + '</p>' : '') + '<blockquote lang="zh-Hans">' + escape(excerpt) +
      '</blockquote><p><a href="' + hash + '">查看原始劃線 · ' + escape(section.title) + '</a></p></article>';
  }).join('');
  return '<p><a href="#topics">返回知識點索引</a></p><h2>' + escape(topic.title) +
    '</h2><p><a href="#graph/topic/' + topic.id + '">探索關聯圖譜</a></p>' + comparison(topic) + '<article><h3>摘要</h3><p>' + escape(topic.summary) +
    '</p><h3 class="section-heading">內容</h3><p>' + escape(topic.content) + '</p></article>' +
    topicRelations(topic) +
    (topic.question ? '<article><h3>先想一個問題</h3><p>' + escape(topic.question) + '</p></article>' : '') +
    '<h3 class="section-heading">相關書籍的劃線</h3><div class="topic-passages">' + passages + '</div>' +
    (topic.action ? '<section class="section-heading"><article><h3>如何使用</h3><p>' +
      escape(topic.action) + '</p><h3>怎麼知道有改變</h3><p>' + escape(topic.followUp) + '</p></article></section>' : '');
}

function relatedTopics(book) {
  const related = topicsByBook.get(book.id) || [];
  if (!related.length) return '';
  return '<section><h3 class="section-heading">相關跨書主題</h3><div class="tags">' +
    related.map(topic => '<a href="#topic/' + topic.id + '">' + escape(topic.title) + '</a>').join('') +
    '</div></section>';
}

function render() {
  const state = parseHash(location.hash || '#library');
  const [requestedRoute, parameter, segment, quote] = state.parts;
  const route = state.book ? requestedRoute : 'library';
  activeBook = state.book || books[0];
  ({sections, metadata} = activeBook);
  topics = Object.entries(activeBook.concepts || {});
  const onTopics = ['author','authors','topics','topic','graph'].includes(route);
  const readingTitles = new Map([['saved','我的複習'],['daily','每日溫故'],['profile','個人認知畫像']]);
  const onShelf = route === 'library' || readingTitles.has(route) || onTopics;
  const author = route === 'author' ? decodeAuthor(parameter) : '';
  toc.hidden = onShelf;
  rail.hidden = onShelf || !topics.length;
  chapterList.innerHTML = toc.hidden ? '' : sections.map((_, index) => chapterLink(index)).join('');
  for (const link of document.querySelectorAll('header [data-mode]')) {
    if (['library','topics','saved','daily'].includes(link.dataset.mode)) continue;
    link.hidden = toc.hidden || (link.dataset.mode === 'concepts' && !topics.length);
    link.href = bookHash(link.dataset.mode);
  }
  const pageTitle = readingTitles.get(route) || author || ({authors:'作者觀點',graph:'知識關聯圖譜'})[route]
    || (onTopics ? crossBookTopicsById.get(parameter)?.title || '跨書主題' : onShelf ? '書架' : metadata.displayTitle);
  document.title = pageTitle + '｜讀書複習';
  hidePreview();
  const index = Number(parameter);
  let body;
  switch (route) {
    case 'saved':
      body = savedView();
      break;
    case 'daily':
      body = dailyView();
      break;
    case 'profile':
      body = profileView();
      break;
    case 'authors':
      body = authorsIndex();
      break;
    case 'graph':
      body = graphView(parameter, segment);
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
        body = chapterReview(chapter, index);
        break;
      }
      if (chapter.popularOnly) {
        body = '<h2>' + escape(chapter.title) + '</h2>' + popularHighlights(chapter);
        break;
      }
      const original = chapter.highlights.map((text, i) => '<blockquote tabindex="-1" id="highlight-' + i + '" lang="zh-Hans">' + escape(text) + '</blockquote>').join('');
      body = '<h2>' + escape(chapter.title) + '</h2><article><p class="meta">' + escape(chapter.summaryLabel || '複習摘要') + '</p><p>' + escape(chapter.chapterSynthesis || chapter.summary) + '</p><p class="refs">對應' + escape(chapter.sourceLabel || '原始劃線') + ' ' + chapter.references.map(ref => highlightLink(index, ref)).join(' ') + '</p><div class="tags">' + chapter.concepts.map(conceptLink).join('') + '</div></article><article><section aria-labelledby="highlights-title"><h3 id="highlights-title">' + escape(chapter.sourceLabel || '原始劃線') + '（' + chapter.highlights.length + ' 則）</h3>' + original + '</section></article>' + popularHighlights(chapter) + '<div class="jump">' + (index > 0 ? chapterLink(index-1) : '') + (index < sections.length-1 ? chapterLink(index+1) : '') + '</div>';
      break;
    }
    case 'chapters':
      body = '<h2>按章閱讀</h2><nav class="grid chapter-grid" aria-label="選擇章節">' +
        sections.map((_, i) => chapterLink(i)).join('') + '</nav>';
      break;
    case 'concepts':
      body = '<h2>概念索引</h2><div class="grid">' + topics.map(([name, description], i) => '<article><h3>' + conceptLink(i) + '</h3><p>' + escape(description) + '</p></article>').join('') + '</div>';
      break;
    case 'concept':
      if (topics[index]) {
        const [name, description] = topics[index];
        body = '<h2>' + escape(name) + '</h2><p class="intro">' + escape(description) + '</p>' + sourceLinks(activeBook, activeBook.conceptSources?.[name]) + sections.map((chapter, i) => chapter.concepts.includes(index) ? '<article><h3>' + chapterLink(i) + '</h3><p>' + escape(chapter.chapterSynthesis || chapter.summary) + '</p></article>' : '').join('');
      }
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
      body = '<h2>書架</h2><nav class="shelf-filters" aria-label="書籍分類">' + menu + '</nav><h3 class="section-heading">' +
        escape(selectedCategory || '全部書籍') + '（' + visibleBooks.length + ' 本）</h3>' + bookShelf(visibleBooks);
      break;
    }
  }
  if (!body) {
    const first = activeBook.id === 'marks' ? 2 : 0;
    const review = topics.length
      ? '<div class="grid">' + topics.slice(0, 3).map(([_, description], i) =>
        '<section class="card"><h3>' + conceptLink(i) + '</h3><p>' + escape(description) + '</p></section>').join('') + '</div>'
      : sections.filter(section => !section.sourceLabel || section.sourceLabel === '原始劃線').slice(0, 3)
        .map(section => '<article><h3>' + chapterLink(sections.indexOf(section)) + '</h3><p>' + escape(section.chapterSynthesis || section.summary) + '</p></article>').join('');
    body = '<section class="hero book-hero">' + bookCover(activeBook) + '<div><h1>' +
      escape(metadata.displayTitle) + '</h1>' + bookDetails(metadata) + '<div class="actions"><a class="button primary" href="' +
      bookHash('chapter/' + (visited(activeBook)?.i ?? first)) + '">' + (visited(activeBook) ? '接續閱讀' : '開始閱讀') + '</a><a class="button" href="#graph/book/' + activeBook.id + '">書籍關聯</a></div></div></section>' +
      (activeBook.highlightReviewChapters?.length ? bookReview(activeBook) :
        '<h3 class="section-heading">' + (topics.length ? '三分鐘複習' : '重點節錄') + '</h3>' + review) + bookPopularSamples(activeBook) + relatedTopics(activeBook);
  }
  content.innerHTML = body;
  const controls = readingControls(route, index);
  if (controls) document.querySelector('#content h1, #content h2')?.insertAdjacentHTML?.('afterend',
    '<div class="reading-controls">' + controls + '</div>');
  document.querySelector('#storage-notice').hidden = !temporary;
  const related = route === 'chapter' && sections[index] ? sections[index].concepts : topics.map((_, i) => i);
  rail.innerHTML = '<h3>' + (route === 'chapter' ? '本章概念' : '跨章概念') + '</h3>' + related.map(conceptLink).join('');

  const mode = onTopics ? 'topics' : ({profile:'saved',chapter:'chapters',concept:'concepts'}[route] || route || 'home');
  document.querySelectorAll('[data-mode], #chapter-list a').forEach(link => {
    if (link.dataset.mode === mode || (route === 'chapter' && link.hash === bookHash('chapter/' + index))) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  });
  const target = route === 'chapter' && ['highlight', 'popular'].includes(segment) && /^\d+$/.test(quote)
    ? document.getElementById(segment + '-' + quote) : null;
  if (target) {
    target.focus({preventScroll:true});
    target.scrollIntoView({block:'start'});
  } else {
    window.scrollTo(0,0);
  }
}
// Share requests across routes. A superseded navigation may populate the cache
// but must never replace a newer page or change its recorded reading position.
const pendingParts = new Map();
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
    case 'profile':
      site.profile ??= await loadPart(site.profileAsset);
      return;
    case 'daily':
      readingPool ??= expandRotation(await loadPart(site.rotationAsset));
      required = dailyItems(dayNumber(new Date())).map(row => row.b);
      break;
    case 'topic':
      required = crossBookTopicsById.get(param)?.sources.map(s => booksById.get(s.book)) || [];
      break;
    case 'author':
      required = booksByAuthor.get(decodeAuthor(param)) || [];
      break;
    case 'saved':
      required = journal.stars.filter(s => s.hash?.startsWith('#book/')).map(s => parseHash(s.hash).book);
      break;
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

let navigation = 0;
async function navigate() {
  const current = ++navigation;
  const hash = location.hash || '#library';
  const state = parseHash(hash);
  if (!site.rotationAsset || ['library','authors','topics'].includes(state.parts[0])) {
    render();
    return;
  }
  const loading = setTimeout(() => {
    if (navigation !== current) return;
    rail.hidden = toc.hidden = true;
    hidePreview();
    content.innerHTML = '<p role="status">正在載入' + (hash.startsWith('#book/') && state.book ?
      '《' + escape(state.book.metadata.displayTitle) + '》' : '閱讀內容') + '…</p>';
    window.scrollTo(0,0);
  }, 120);
  try {
    await loadRoute(state);
    if (navigation === current && (location.hash || '#library') === hash) render();
  } catch (error) {
    if (navigation !== current) return;
    rail.hidden = toc.hidden = true;
    content.innerHTML = '<p role="alert">閱讀內容暫時無法載入。</p><button id="retry-load">重新載入</button>　<a href="#library">回到書架</a>';
    document.querySelector('#retry-load').onclick = navigate;
    console.error(error);
  } finally {
    clearTimeout(loading);
  }
}
window.addEventListener('hashchange', navigate);
navigate();
