// Offline fake GitHub repository of articles for the article mode; never contacts an account.
(() => {
  const original=window.fetch;
  const front='---\ntags: [статья]\ntitle: Проба\n---\n';
  const arabic='بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ';
  const text=front+'# Проба вычитки\n\nПервый абзац о доводе.\nВторая строка абзаца.\n\n'+arabic+'\n\n## Раздел со списком\n\n- пункт один\n- пункт два\n  продолжение пункта\n- пункт три\n\n'+
    '> [!note] Выноска\n> Текст выноски.\n\nАбзац со сноской.[^1] И ещё слова.\n\nПоследний абзац.\n\n[^1]: Текст сноски.\n';
  const files={'Статья.md':{text,sha:'a-1'},'Черновики/Вторая.md':{text:'Вторая статья.\n',sha:'b-1'}},requests=[];
  window.fetch=async(url,opts={})=>{
    url=String(url);const method=opts.method||'GET';requests.push({url,method});
    if(opts.headers?.Authorization!=='Bearer android-offline-fixture')throw Error('Unexpected test token');
    if(window.testArticles.delay)await new Promise(r=>setTimeout(r,window.testArticles.delay));
    const prefix='https://api.github.com/repos/fixture/articles';
    const reply=(json,status=200)=>new Response(JSON.stringify(json),{status,headers:{'Content-Type':'application/json'}});
    if(url===prefix)return reply({default_branch:'main'});
    if(url.startsWith(prefix+'/git/trees/'))return reply({tree:Object.entries(files).map(([path,f])=>({path,type:'blob',sha:f.sha}))});
    // As GitHub does: a file over 1 MB comes without content, its text is read as a blob by sha.
    if(url.startsWith(prefix+'/git/blobs/')){
      const sha=decodeURIComponent(url.slice((prefix+'/git/blobs/').length)),f=Object.values(files).find(x=>x.sha===sha);
      window.testArticles.blobs++;
      return f?reply({sha,encoding:'base64',content:b64encodeUtf8(f.text)}):reply({message:'not found'},404);
    }
    if(!url.startsWith(prefix+'/contents/'))throw Error('Unexpected request: '+url);
    const path=decodeURIComponent(url.slice((prefix+'/contents/').length).split('?')[0]);
    if(method==='GET'){
      const f=files[path];if(!f)return reply({message:'not found'},404);
      return new TextEncoder().encode(f.text).length>1048576?reply({sha:f.sha,encoding:'none',content:''}):reply({sha:f.sha,encoding:'base64',content:b64encodeUtf8(f.text)});
    }
    if(method==='PUT'){
      const body=JSON.parse(opts.body),f=files[path];
      if(f&&body.sha!==f.sha)return reply({message:'conflict'},409);
      files[path]={text:b64decodeUtf8(body.content),sha:'saved-'+requests.length};
      return reply({content:{sha:files[path].sha}});
    }
    throw Error('Unexpected write: '+method);
  };
  // A long article shaped like the real large ones (a tafsir of ~1 MB): sections, service
  // comments, paragraphs with marks and footnotes, list items, tables, Arabic quotes.
  const big=(sections=200)=>{
    const words=['довод','сказал','имам','аят','смысл','толкование','передатчик','хадис','знание','община','слово','вера','основа','признак','мнение','учёный'];
    let seed=7;const next=()=>(seed=seed*1103515245+12345&0x7fffffff)%words.length;
    const sentence=n=>{let s=[];for(let i=0;i<n;i++)s.push(words[next()]);s[0]=s[0][0].toUpperCase()+s[0].slice(1);return s.join(' ')+'.';};
    let out=front+'# Большая статья\n\n',notes=0,defs='';
    for(let s=1;s<=sections;s++){
      out+='## Раздел '+s+'\n\n<!-- из: урок '+s+' › служебная пометка -->\n\n';
      for(let p=0;p<8;p++){
        let para='';for(let k=0;k<6;k++)para+=sentence(7)+' ';
        para=para.replace(' сказал ',' **сказал** ').replace(' смысл ',' *смысл* ').trim();
        if(p%3===0){notes++;para+='[^'+notes+']';defs+='[^'+notes+']: Сноска '+notes+'. '+sentence(9)+'\n';}
        out+=para+'\n\n';
      }
      out+='- '+sentence(5)+'\n- '+sentence(6)+'\n- '+sentence(4)+'\n\n';
      if(s%10===0)out+='| Имя | Смысл |\n|---|---|\n| '+sentence(2)+' | '+sentence(3)+' |\n\n';
      out+=arabic+' — '+sentence(3)+'\n\n';
    }
    return out+defs;
  };
  window.testArticles={files,requests,delay:0,front,arabic,big,blobs:0,restore:()=>{window.fetch=original;}};
})();
