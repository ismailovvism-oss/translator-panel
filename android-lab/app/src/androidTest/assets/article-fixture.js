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
    if(!url.startsWith(prefix+'/contents/'))throw Error('Unexpected request: '+url);
    const path=decodeURIComponent(url.slice((prefix+'/contents/').length).split('?')[0]);
    if(method==='GET'){
      const f=files[path];return f?reply({sha:f.sha,encoding:'base64',content:b64encodeUtf8(f.text)}):reply({message:'not found'},404);
    }
    if(method==='PUT'){
      const body=JSON.parse(opts.body),f=files[path];
      if(f&&body.sha!==f.sha)return reply({message:'conflict'},409);
      files[path]={text:b64decodeUtf8(body.content),sha:'saved-'+requests.length};
      return reply({content:{sha:files[path].sha}});
    }
    throw Error('Unexpected write: '+method);
  };
  window.testArticles={files,requests,delay:0,front,arabic,restore:()=>{window.fetch=original;}};
})();
