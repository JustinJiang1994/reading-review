// Only a point's checked references can be printed as its evidence.
function pointSources(book,p) {
  const preferred=site.outlines?.evidence?.[book.id]?.[p.name];
  if(!preferred)return p.refs;
  const same=p.refs.find(r=>sourceHash(r,book)===sourceHash(preferred,book));
  return [same||preferred,...p.refs.filter(r=>r!==same)];
}
function reviewPlan(book,limit,points,exclude=[]) {
  const key=r=>lineKey(rowText(book,r));
  const used=new Set(exclude.map(key)),chapters=new Set();
  const short=limit===5;
  const reserved=new Set(short?book.deepReview.points.map(p=>key(pointSources(book,p)[0])):[]);
  const halves={highlight:Math.floor(limit/2),popular:Math.ceil(limit/2)};
  const picked=[],evidence=new Map();
  function add(r) {
    if(!key(r)||used.has(key(r)))return;
    picked.push(r);
    halves[r.kind]--;
    used.add(key(r));
    chapters.add(r.chapter);
  }
  // A repeated idea keeps a source link without printing the same line twice.
  for(const p of points) {
    const r=pointSources(book,p)[0];
    if(!key(r)||used.has(key(r)))continue;
    evidence.set(p,r);
    add(r);
  }
  const refs=points.flatMap(p=>p.refs);
  const mine=bookRows(book,'highlight'), hot=rankHot(book,bookRows(book,'popular'));
  const eligible=(r,min,max)=> {
    const t=rowText(book,r);
    return key(r).length>=min && t.length<=max &&
      !/版[權权]信息|ISBN|[插封][图圖]|出版人|出品人|责任编辑|https?:|^第.{1,4}章$/.test(t);
  };
  const cites=new Set(book.sections.flatMap(s=>(s.synthesisSources||[]).map(r=>sourceHash(r,book))));
  const {list}=reviewOrder(book);
  const start=list.indexOf(site.outlines?.starts?.[book.id]);
  const front=new Set(list.slice(0,Math.max(0,start)));
  const main=r=>!front.has(r.chapter) && !ancillary(book.sections[r.chapter]);
  const pools=['highlight','popular'].map((kind,i)=>{
    const all=i?hot:mine;
    const direct=refs.filter(r=>r.kind===kind);
    const body=all.filter(main);
    const strong=body.filter(r=>cites.has(sourceHash(r,book)) && /[。！？；，]/.test(rowText(book,r)));
    const candidates=[...new Map([...direct.filter(main),...strong,...body,...direct,...all]
      .map(r=>[sourceHash(r,book),r])).values()];
    const valid=candidates.filter(r=>!reserved.has(key(r)) && eligible(r,short?9:12,short?48:115));
    // A book with very few personal lines may need one of the reserved quotes.
    const wider=candidates.filter(r=>eligible(r,8,short?76:165));
    return [valid,wider.filter(r=>!reserved.has(key(r))),wider,all];
  });
  const finish=()=>({evidence,extra:picked.slice(evidence.size),picked});
  for(let j=0;j<limit;j++) {
    const i=j%2;
    if(picked.length>=limit)return finish();
    if(halves[i?'popular':'highlight']<=0)continue;
    for(const tier of [0,1,2]) {
      const options=pools[i][tier];
      const good=r=>!used.has(key(r)) && key(r);
      const next=options.find(r=>!chapters.has(r.chapter)&&good(r))||options.find(good);
      if(next){add(next);break;}
    }
  }
  for(const tier of [0,1,2,3])for(const i of [1,0])for(const r of pools[i][tier]) {
    if(picked.length>=limit)return finish();
    add(r);
  }
  return finish();
}
function minutePoints(book) {
  return site.minutes?.[book.id]?.[1].map(([name])=>book.deepReview.points.find(p=>p.name===name))||[];
}
function minutePlan(book) {
  return reviewPlan(book,5,minutePoints(book));
}
function evidenceLine(book,r) {
  return listedQuote(book,r,(r.kind==='popular'?'熱門':'我的')+' · '+sourceTitle(book,r));
}
function pointLine(book,plan,p) {
  const r=plan.evidence.get(p);
  return r?evidenceLine(book,r):'<a class="origin" href="'+sourceHash(pointSources(book,p)[0],book)+'">核對已列原文 ↗</a>';
}
function studyNav(book) {
  const pages=[['minute','一分鐘'],['five','五分鐘'],['personal','我的重點'],['chapters','逐章']];
  const route=parseHash(location.hash).parts[0];
  return '<nav class="study-nav" aria-label="快速複習">'+pages.map(([id,title])=>
    '<a href="'+bookHash(route==='minute' && id==='five'?'five/more':id,book)+'"'+(route===id?' aria-current="page"':'')+'>'+title+'</a>').join('')+'</nav>';
}
function minuteView(book) {
  const brief=site.minutes?.[book.id];
  if(!brief || !book.deepReview)return quickReview(book);
  const [headline,items]=brief;
  const points=minutePoints(book),plan=minutePlan(book);
  return studyNav(book)+'<div class="minute"><p class="eyeline">一分鐘速覽　·　'+escape(book.metadata.displayTitle)+
    '</p><h2>'+escape(headline)+'</h2><ol class="takeaways">'+items.map(([name,idea],i)=>
    '<li><div><strong>'+conceptLink(topics.findIndex(([n])=>n===name))+'</strong><p>'+escape(idea)+
    '</p>'+pointLine(book,plan,points[i])+'</div></li>').join('')+
    '</ol><h3>再讀 '+plan.extra.length+' 則劃線</h3>'+plan.extra.map(r=>evidenceLine(book,r)).join('')+
    '<div class="actions"><a class="button primary" href="'+bookHash('five/more')+'">接著讀五分鐘 · 看更多原文</a>'+
    '<a href="'+bookHash('personal')+'">看我的重點 →</a></div></div>';
}
function personalView(book) {
  const groups=compareLines(book);
  const mine=[...groups.mine,...groups.both.map(r=>r.original)];
  const nav=studyNav(book)+'<p class="eyeline">'+escape(book.metadata.displayTitle)+'</p><h2>我的重點</h2>';
  if(!mine.length)return nav+'<p>目前沒有收錄這本書的個人劃線。</p>';
  const sections=new Map();
  for(const r of mine) {
    if(!sections.has(r.chapter))sections.set(r.chapter,[]);
    sections.get(r.chapter).push(r);
  }
  const matched=topics.map(([name],i)=>({i,name,refs:(book.conceptSources?.[name]||[]).filter(r=>r.kind==='highlight')}))
    .filter(p=>p.refs.length).sort((a,b)=>b.refs.length-a.refs.length);
  const shown=new Set();
  const quote=r=>{
    const k=lineKey(rowText(book,r));shown.add(k);
    return listedQuote(book,r,'我的 · '+sourceTitle(book,r));
  };
  const cards=matched.map(p=>{
    const r=p.refs.find(r=>!shown.has(lineKey(rowText(book,r))));
    if(!r)return '';
    return '<article><h3>'+conceptLink(p.i)+'</h3>'+quote(r)+'</article>';
  }).join('');
  const top=[...sections].sort((a,b)=>b[1].length-a[1].length).slice(0,4);
  const other=top.map(([,rs])=>{
    const unused=rs.filter(r=>!shown.has(lineKey(rowText(book,r))));
    const r=unused.find(t=>rowText(book,t).length>=12 && rowText(book,t).length<=110)||unused[0];
    return r?quote(r):'';
  }).join('');
  return nav+'<p class="lead">我在 '+sections.size+' 節留下 '+mine.length+' 則不同的劃線。</p>'+
    '<nav class="diff-tabs" aria-label="我的劃線分類"><a href="'+bookHash('compare/both')+'"><b>'+groups.both.length+
    '</b>也在熱門榜</a><a href="'+bookHash('compare/mine')+'"><b>'+groups.mine.length+'</b>只見於我的劃線</a></nav>'+
    '<h3>劃線較多的章節</h3><div class="mine-map">'+top.map(([i,rs])=>
      '<a href="'+bookHash('chapter/'+i+'/mine')+'"><span>'+escape(entryTitle(book,i))+'</span><b>'+rs.length+' 則</b></a>').join('')+'</div>'+
    (cards?'<h3>我的劃線與全書觀點</h3><p class="meta">只列直接引用我劃線的觀點，點標題可連讀相關章節。</p>'+cards:'')+
    (other?'<h3>再讀我的其他劃線</h3>'+other:'')+'<div class="actions"><a href="'+bookHash('compare')+'">對照我的與熱門劃線 →</a></div>';
}
function conceptTrail(book,index) {
  const [name,description]=topics[index],refs=book.conceptSources?.[name]||[];
  const list=orderSections(book).filter(i=>book.sections[i].concepts.includes(index));
  for(const r of refs)if(!list.includes(r.chapter))list.push(r.chapter);
  return '<p class="eyeline">概念串讀 · '+list.length+' 節</p><h2>'+escape(name)+'</h2><p class="lead">'+escape(description)+
    '</p><nav class="tags">'+list.map((i,k)=>jumpTo('idea-'+i,(k+1)+' · '+escape(chapterTitle(book.sections[i])))).join('')+
    '</nav><div class="trail">'+list.map((i,k)=>{
      const s=book.sections[i],local=refs.filter(r=>r.chapter===i);
      return '<article id="idea-'+i+'" tabindex="-1"><span class="eyeline">'+(k+1)+' / '+list.length+'</span><h3>'+chapterLink(i)+
        '</h3><p class="synopsis">'+escape(s.chapterSynthesis||s.summary||'')+'</p>'+
        local.map(r=>listedQuote(book,r,r.kind==='highlight'?'我的劃線':'熱門劃線')).join('')+'</article>';
    }).join('')+'</div><div class="tags"><a href="'+bookHash('concepts')+'">全部概念</a>'+jumpTo('content','回到頂部')+'</div>';
}

function guideLinks(book) {
  const guides=(site.guides||[]).filter(g=>!book||g.books.includes(book.id));
  if(!guides.length)return '';
  return '<section class="guides"><h3>從問題讀四本書</h3>'+guides.map(g=>
    '<a href="#guide/'+g.id+'">'+escape(g.title)+' <span>→</span></a>').join('')+'</section>';
}
function guideView(id) {
  const g=site.guides.find(row=>row.id===id);
  if(!g?.data)return '<a href="#topics">返回跨書主題</a>';
  const {scene,lenses,common,tension,apply}=g.data;
  return '<a href="#topics">‹ 跨書主題</a><div class="guide"><h2>'+escape(g.title)+'</h2><p class="lead">'+escape(scene)+
    '</p><nav class="within">'+jumpTo('views','四個角度')+jumpTo('common','共識')+jumpTo('tension','分歧')+jumpTo('apply','應用')+
    '</nav><section id="views" tabindex="-1">'+lenses.map(({book,name,ask,text,concept,lines},i)=>{
      const b=booksById.get(book);
      return '<article><a href="'+bookHash('minute',b)+'">'+escape(b.metadata.displayTitle)+'</a><h3>'+ (i+1)+' · '+escape(ask)+
        '</h3><p class="synopsis">'+escape(text)+'</p><a class="origin" href="'+bookHash('concept/'+concept,b)+'">'+escape(name)+' · 串讀章節 ↗</a>'+
        lines.map(([r,quote,title])=>'<div class="quote-item"><blockquote lang="zh-Hans">'+escape(quote)+'</blockquote>'+
          '<a class="origin" href="'+sourceHash(r,b)+'">'+(r.kind==='highlight'?'我的':'熱門')+' · '+escape(title)+' ↗</a></div>').join('')+'</article>';
    }).join('')+'</section>'+[['common','四本書的交集',common],['tension','各自的側重與分歧',tension],['apply','帶回當下 · 延伸練習',apply]].map(
      ([key,title,text])=>'<section id="'+key+'" tabindex="-1"><h3>'+title+'</h3><p class="synopsis">'+escape(text)+'</p></section>'
    ).join('')+jumpTo('content','回到頂部')+'</div>';
}
