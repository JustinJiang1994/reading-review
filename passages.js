function fingerprint(text) {
  let n = 2166136261;
  for (const char of text) n = Math.imul(n ^ char.codePointAt(0), 16777619);
  return (n >>> 0).toString(36);
}
const lineKey = text => text.normalize('NFKC').replace(/[\s\p{P}]/gu,'').toLowerCase();
function collectPassages(books) {
  const own=[], hot=[], chapters=[], stats=new Map(), seen=new Set();
  for (const b of books) {
    const category = b.metadata.category;
    if (!stats.has(category)) stats.set(category,{category,own:[],hot:[],books:0,overlap:0});
    const group=stats.get(category);
    group.books++;
    const mine=new Set(), popular=new Set();
    b.sections.forEach((s,i) => {
      if (!s.highlightReview && !s.popularOnly && s.sourceLabel && s.sourceLabel !== '原始劃線') return;
      const base='#book/'+b.id+'/chapter/'+i;
      if (s.chapterSynthesis && s.aliasOf == null) chapters.push({b,hash:base,text:s.chapterSynthesis});
      for (const [kind,lines,set,list] of [
        ['highlight',s.highlights.concat(s.syncedHighlights || []),mine,group.own],
        ['popular',(s.popularHighlights || []).map(p=>p.text),popular,group.hot]
      ]) lines.forEach((text,n) => {
        const k=lineKey(text);
        if (!k || set.has(k)) return;
        set.add(k);
        const row={b,hash:base+'/'+kind+'/'+n,text,k};
        list.push(row);
        if (kind==='highlight') {own.push(row);seen.add(k);}
        else hot.push(row);
      });
    });
    group.overlap += [...mine].filter(k=>popular.has(k)).length;
  }
  const usable = r => r.k.length >= 22 && /[，。？！；、,?!]/u.test(r.text) &&
    !/插图|版权|版權|ISBN|排版|出品人|责任编辑|責任編輯/i.test(r.text);
  return {stats:[...stats.values()].sort((a,b)=>b.own.length-a.own.length),
    own:own.filter(usable),hot:hot.filter(r=>usable(r) && !seen.has(r.k)),chapters};
}

function profileStats(stats) {
  return stats.map(g => {
    const alternate = g.hot.find(r=>!g.own.some(x=>x.b===r.b && x.k===r.k));
    const sample = r => r && ({book:r.b.id, hash:r.hash, text:r.text});
    return {category:g.category, books:g.books, overlap:g.overlap, own:g.own.length, hot:g.hot.length,
      sample:sample(g.own[0]), alternate:sample(alternate)};
  });
}

function pickReview({own,hot,chapters},day) {
  const picked=[], used=new Set(),texts=new Set();
  function pick(list,step,label) {
    for(let i=0;i<list.length;i++) {
      const r=list[(day*step+i)%list.length];
      if(used.has(r.b.id) || texts.has(r.k)) continue;
      picked.push({...r,label});
      used.add(r.b.id);texts.add(r.k);
      return;
    }
  }
  for(let i=0;i<3;i++) pick(own, [137,313,541][i], '我的劃線');
  pick(chapters,37,'章節摘要');
  pick(hot,389,'熱門劃線 · 個人劃線未見同句');
  return picked;
}

const chapterTitle = chapter => (chapter.chapterContext ? chapter.chapterContext + ' / ' : '') +
  chapter.title + (chapter.aliasOf != null ? ' · 熱門劃線' : '');
function reviewPairs(book) {
  const ss=book.sections, pairs=[];
  // Reviewed one-to-one matches between numbered notes and titled lessons.
  if(book.id==='note-60') {
    const titles=['第一课 富人不为钱工作','第二课 为什么要教授财务知识','第三课 关注自己的事业',
      '第四课 税收的历史和公司的力量','第五课 富人的投资','第六课 学会不为钱工作',
      '克服困难','开始行动','还想要更多吗？这里有一些要做的事情'];
    titles.forEach((title,n)=>{
      const a=ss.findIndex(s=>s.title==='第'+'一二三四五六七八九'[n]+'章');
      const b=ss.findIndex(s=>s.title===title);
      if(a<0 || b<0 || !ss[b].synthesisSources?.some(r=>r.chapter===a && r.kind==='highlight'))return;
      pairs.push([a,b]);
    });
  }
  return pairs;
}
function materialCounts(b) {
  const totals={reviews:0,notes:0,mine:0,hot:0};
  for (const s of b.sections) {
    if (s.highlightReview || s.popularOnly || !s.sourceLabel || s.sourceLabel==='原始劃線') {
      if (s.aliasOf == null) totals.reviews++;
      totals.mine+=s.highlights.length+(s.syncedHighlights?.length||0);
      totals.hot+=s.popularHighlights?.length||0;
    } else totals.notes++;
  }
  totals.reviews-=reviewPairs(b).length;
  return totals;
}

// Share exactly the same selection rules with the offline page and the web packer.
if (typeof module !== 'undefined' && module.exports) module.exports={collectPassages,profileStats,fingerprint,pickReview,chapterTitle,materialCounts};
