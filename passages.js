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

// Share exactly the same selection rules with the offline page and the web packer.
if (typeof module !== 'undefined' && module.exports) module.exports={collectPassages,profileStats,fingerprint};
