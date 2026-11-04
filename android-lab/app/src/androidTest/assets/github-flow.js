// Offline fake GitHub server for keyboard and review flows; never contacts an account.
// testGitHub.delay slows every answer to imitate a slow network.
(() => {
  const original=window.fetch;
  const ar=['<!-- s001 -->\nالْفِقْرَةُ الْأُولَى.','<!-- s002 -->\nفِقْرَةٌ لَهَا جُزْآنِ فِي التَّرْجَمَةِ.','<!-- s003 -->\nالْفِقْرَةُ الثَّالِثَةُ.',
    '<!-- s004 -->\nالْفِقْرَةُ الرَّابِعَةُ.','<!-- s005 -->\nالْفِقْرَةُ الْخَامِسَةُ.','<!-- s006 -->\nالْفِقْرَةُ السَّادِسَةُ.'].join('\n\n');
  const ru='---\ntitle: Поток\nstatus: draft\ncustom: сохранить\n---\n\n# Заголовок\n\n'+['<!-- s001 -->\nПервый абзац.','<!-- s002a -->\nПервая часть связки.',
    '<!-- s002b -->\nВторая часть связки.','<!-- s003 -->\nТретий абзац.','<!-- s004 -->\nЧетвёртый абзац.','<!-- s005 -->\nПятый абзац.','<!-- s006 -->\nШестой абзац.[^1]'].join('\n\n')+'\n\n[^1]: Сноска к шестому абзацу.\n';
  const files={'source/01.md':{text:ar,sha:'ar-1'},'translation/01.md':{text:ru,sha:'ru-1'}},requests=[];
  window.fetch=async(url,opts={})=>{
    url=String(url);const method=opts.method||'GET';requests.push({url,method});
    if(opts.headers?.Authorization!=='Bearer android-offline-fixture')throw Error('Unexpected test token');
    if(window.testGitHub.delay)await new Promise(r=>setTimeout(r,window.testGitHub.delay));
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
  window.testGitHub={files,requests,delay:0,source:ar,restore:()=>{window.fetch=original;}};
})();
