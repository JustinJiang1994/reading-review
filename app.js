const {books, crossBookTopics} = JSON.parse(document.querySelector('#book').textContent);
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
  const chapter = book?.sections[Number(param)];
  const topic = Object.values(book?.concepts ?? {})[Number(param)];
  if (route === 'chapter' && chapter) {
    preview.textContent = segment === 'highlight' ? chapter.highlights.concat(chapter.syncedHighlights || [])[Number(quote)]
      : segment === 'popular' ? chapter.popularHighlights?.[Number(quote)]?.text : chapter.chapterSynthesis || chapter.summary;
  } else if (route === 'concept' && topic) {
    preview.textContent = topic;
  } else if (route === 'topic') {
    preview.textContent = crossBookTopicsById.get(param)?.description || '';
  } else if (route === 'author') {
    preview.textContent = booksByAuthor.get(decodeAuthor(param))
      ?.map(item => item.metadata.displayTitle).join('、') || '';
  } else if (route === 'home' && book) {
    preview.textContent = [book.metadata.displayAuthor, book.metadata.category,
      book.sections[0].chapterSynthesis || book.sections[0].summary].filter(Boolean).join(' · ');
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
function bookCover(book) {
  const info = book.metadata;
  return '<div class="book-cover' + (info.coverFile ? ' has-cover' : '') + '" aria-hidden="true">' +
    (info.coverFile ? '<img src="' + escape(info.coverFile) + '" alt="" loading="lazy" decoding="async">' : '') +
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
function bookShelf(items, authorPage = false) {
  return '<div class="shelf">' + items.map(book => {
    const info = book.metadata;
    return '<article class="book-card">' + bookCover(book) + '<div><h3><a href="' +
      bookHash('home', book) + '">' + escape(info.displayTitle) + '</a></h3>' +
      bookDetails(info) + '<p class="meta">' + escape(info.category) + ' · ' +
      (info.chapterCount || info.sectionCount) + ' 節 · ' + info.highlightCount + ' 則劃線</p>' +
      (authorPage ? '<p><a href="' + bookHash('chapters', book) + '">查看章節筆記</a></p>' : '') +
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
  const bookExcerpts = samples.map(i => '<article><h4>' + chapterLink(i) +
    '</h4>' + reviewPoints(sections[i].highlightReview) + '</article>').join('');
  const summaries = indices.map(i => {
    const s = sections[i];
    const sources = reviewSources(s);
    return '<article><h3>' + chapterLink(i) + '</h3>' +
      (sources ? '<p class="meta">' + sources + '</p>' : '') +
      (s.chapterSynthesis ? '<p>' + escape(s.chapterSynthesis) + '</p>' : reviewPoints(s.highlightReview)) +
      '</article>';
  }).join('');
  return '<section><h3 class="section-heading">全書重點</h3><p class="meta">依目前可用劃線整理 · ' +
    indices.length + ' 節有素材 · ' + summarized + ' 節已整理摘要 · ' + paired + ' 節兼有個人與熱門劃線</p>' +
    (synthesis ? '<article><ol>' + synthesis.map(point => '<li>' + escape(point) + '</li>').join('') +
      '</ol></article>' : '<h4>全書重點節錄</h4>' + bookExcerpts) + '<h3 class="section-heading">各章重點索引</h3>' + summaries + '</section>';
}

function renderTopics() {
  return '<h2>知識點索引</h2><div class="grid">' + crossBookTopics.map(topic =>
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
    '</h2><article><h3>摘要</h3><p>' + escape(topic.summary) +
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
  topics = Object.entries(activeBook.concepts);
  const onTopics = route === 'topics' || route === 'topic';
  const onShelf = route === 'library' || route === 'author' || onTopics;
  const author = route === 'author' ? decodeAuthor(parameter) : '';
  toc.hidden = onShelf;
  rail.hidden = onShelf || !topics.length;
  chapterList.innerHTML = toc.hidden ? '' : sections.map((_, index) => chapterLink(index)).join('');
  for (const link of document.querySelectorAll('header [data-mode]')) {
    if (link.dataset.mode === 'library' || link.dataset.mode === 'topics') continue;
    link.hidden = toc.hidden || (link.dataset.mode === 'concepts' && !topics.length);
    link.href = bookHash(link.dataset.mode);
  }
  document.title = (onTopics ? crossBookTopicsById.get(parameter)?.title || '跨書主題' : onShelf ? author || '書架' : metadata.displayTitle) + '｜讀書複習';
  hidePreview();
  const index = Number(parameter);
  let body;
  switch (route) {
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
        body = '<h2>' + escape(name) + '</h2><p class="intro">' + escape(description) + '</p>' + sections.map((chapter, i) => chapter.concepts.includes(index) ? '<article><h3>' + chapterLink(i) + '</h3><p>' + escape(chapter.chapterSynthesis || chapter.summary) + '</p></article>' : '').join('');
      }
      break;
    case 'author': {
      const works = booksByAuthor.get(author) || [];
      body = '<p><a href="#library">返回書架</a></p><h2>' + escape(author || '作者') + '</h2>' +
        (works.length ? '<p class="intro">' + works.length + ' 本書的讀書筆記</p>' + bookShelf(works, true) :
          '<p>書架上沒有這位作者的筆記。</p>');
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
      bookHash('chapter/' + first) + '">開始閱讀</a></div></div></section>' +
      (activeBook.highlightReviewChapters?.length ? bookReview(activeBook) :
        '<h3 class="section-heading">' + (topics.length ? '三分鐘複習' : '重點節錄') + '</h3>' + review) + bookPopularSamples(activeBook) + relatedTopics(activeBook);
  }
  content.innerHTML = body;
  const related = route === 'chapter' && sections[index] ? sections[index].concepts : topics.map((_, i) => i);
  rail.innerHTML = '<h3>' + (route === 'chapter' ? '本章概念' : '跨章概念') + '</h3>' + related.map(conceptLink).join('');

  const mode = {author:'library',topic:'topics',home:'library',chapter:'chapters',concept:'concepts'}[route] || route || 'home';
  document.querySelectorAll('[data-mode], #chapter-list a').forEach(link => {
    if ((!onTopics && link.dataset.mode === 'library' && mode !== 'library') || link.dataset.mode === mode || (route === 'chapter' && link.hash === bookHash('chapter/' + index))) link.setAttribute('aria-current','page');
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
window.addEventListener('hashchange', render);
render();
