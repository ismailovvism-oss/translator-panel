// Offline fake server for the real GitHub adapter; never contacts an account.
(() => {
  const original=window.fetch, files={
    'source/01.md':{text:'نَصٌّ مِنْ مَسْتَوْدَعِ التَّجْرِبَةِ.',sha:'ar-1'},
    'translation/01.md':{text:'---\ntitle: Из GitHub\nstatus: draft\n---\n\nПеревод из репозитория.',sha:'ru-1'}
  },requests=[];
  window.fetch=async(url,opts={})=>{
    url=String(url);const method=opts.method||'GET';requests.push({url,method});
    if(opts.headers?.Authorization!=='Bearer android-offline-fixture')throw Error('Unexpected test token');
    const prefix='https://api.github.com/repos/fixture/book';
    const reply=(json,status=200)=>new Response(JSON.stringify(json),{status,headers:{'Content-Type':'application/json'}});
    if(url===prefix)return reply({default_branch:'main'});
    if(!url.startsWith(prefix+'/contents/'))throw Error('Unexpected request: '+url);
    const path=decodeURIComponent(url.slice((prefix+'/contents/').length).split('?')[0]);
    if(method==='GET'){
      if(path==='source'||path==='translation')return reply(Object.entries(files).filter(([k])=>k.startsWith(path+'/')).map(([k,f])=>({name:k.split('/').at(-1),path:k,sha:f.sha,type:'file'})));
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
  window.testGitHub={files,requests,restore:()=>{window.fetch=original;}};
})();
