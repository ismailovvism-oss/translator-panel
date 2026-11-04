// The phone's paragraph adapter (android-core.js) in a desktop browser: core.html is
// assembled the way the Gradle task does it, the native bridge is a stub, files live
// behind an in-test fake GitHub. No APK, device, account or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assets=path.join(__dirname,'../android-lab/app/src/main/assets');
const fm='---\ntitle: Раздел\nstatus: draft\ncustom: сохранить\n---\n\n';
const ar='<!-- s001 -->\nالْأَوَّلُ.\n\n<!-- s002 -->\nالثَّانِي.\n\n<!-- s003 -->\nالثَّالِثُ.\n\n<!-- s004 -->\nالرَّابِعُ.\n';
const ru='<!-- s001 -->\nПервый абзац.\n\n<!-- s002 -->\nВторой абзац.\n\n<!-- s003 -->\nТретий абзац.\n\n<!-- s004 -->\nЧетвёртый абзац.\n';
const repo=new Map([['source/01.md',{text:ar,sha:'a1'}],['translation/01.md',{text:fm+ru,sha:'r1'}]]);
let shas=0;
async function github(route){
 const req=route.request(),u=new URL(req.url()),method=req.method(),prefix='/repos/fixture/book';
 const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 if(req.headers().authorization!=='Bearer test-token')return json({message:'Bad credentials'},401);
 if(u.pathname===prefix)return json({default_branch:'main'});
 const p=decodeURIComponent(u.pathname.slice((prefix+'/contents/').length));
 if(method==='GET'){
  const f=repo.get(p);
  if(f)return json({sha:f.sha,encoding:'base64',content:Buffer.from(f.text,'utf8').toString('base64')});
  const list=[...repo.keys()].filter(k=>k.startsWith(p+'/'));
  return list.length?json(list.map(k=>({name:k.split('/').at(-1),path:k,sha:repo.get(k).sha,type:'file'}))):json({message:'Not Found'},404);
 }
 if(method==='PUT'){
  const body=req.postDataJSON(),f=repo.get(p);
  if(f&&body.sha!==f.sha)return json({message:'sha does not match'},409);
  repo.set(p,{text:Buffer.from(body.content,'base64').toString('utf8'),sha:'put-'+(++shas)});
  return json({content:{sha:'put-'+shas}});
 }
 return json({message:'unexpected'},405);
}
const tr=()=>repo.get('translation/01.md').text;
// The computer edits the book on GitHub (as the sync service would push it).
const computer=change=>{const f=repo.get('translation/01.md');repo.set('translation/01.md',{text:change(f.text),sha:'pc-'+(++shas)});};
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'vychitka-core-'));
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  let html=fs.readFileSync(path.join(__dirname,'../vychitka.html'),'utf8');
  assert.ok(html.includes('(async function init(){'),'core init hook (as in app/build.gradle)');
  html=html.replace('(async function init(){','window.androidInit = (async function init(){')
   .replace('<head>','<head>\n<script src="android-files.js"></script>')
   .replace('</head>','<link rel="stylesheet" href="android-core.css"></head>')
   .replace('</body>','<script src="android-core.js"></script></body>');
  fs.writeFileSync(path.join(tmp,'core.html'),html);
  for(const f of ['android-files.js','android-core.js','android-core.css'])fs.copyFileSync(path.join(assets,f),path.join(tmp,f));
  const context=await browser.newContext({viewport:{width:412,height:860}});await context.route('https://api.github.com/**',github);
  await context.addInitScript(()=>{
   window.__results={};window.__notices=[];
   window.NativeCore={ready(){window.__ready=true;},notice(text){window.__notices.push(String(text));},result(id,json){window.__results[id]=JSON.parse(json);}};
   window.NativeFiles={request(){}};
  });
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(tmp,'core.html')).href);await page.waitForFunction(()=>window.__ready===true);
  await page.evaluate(()=>connectGitHub('fixture','book','main','test-token'));
  let seq=0;
  const call=async(name,args={})=>{
   const id=++seq;await page.evaluate(([id,name,args])=>AndroidCore.call(id,name,args),[id,name,args]);
   const r=await page.evaluate(id=>window.__results[id],id);if(r.error)throw new Error(name+': '+r.error);return r.value;
  };
  const notices=()=>page.evaluate(()=>window.__notices.splice(0));
  let v=await call('native');
  const at={workspace:v.workspace,label:v.label};
  const edit=(key,before,text)=>call('edit',{...at,key,before,text,caret:0});
  assert.deepEqual([v.current.key,v.current.text],['ru:0','Первый абзац.']);

  // The phone saves by itself.
  await edit('ru:0','Первый абзац.','Первый абзац с телефона.');
  v=await call('autosave');
  assert.ok(tr().includes('Первый абзац с телефона.'));assert.equal(v.dirty,false);

  // Unsaved phone edit + the computer changed another paragraph: merged on save.
  await edit('ru:0','Первый абзац с телефона.','Первый абзац с телефона, ещё.');
  computer(t=>t.replace('Третий абзац.','Третий абзац с компьютера.'));
  v=await call('autosave');
  for(const part of ['Первый абзац с телефона, ещё.','Третий абзац с компьютера.'])assert.ok(tr().includes(part),'merged on GitHub: '+part);
  assert.deepEqual([v.current.key,v.current.text,v.dirty],['ru:0','Первый абзац с телефона, ещё.',false]);
  assert.ok((await notices()).some(n=>/Слиты правки/.test(n)));

  // The computer inserts a paragraph above while the phone works further down:
  // on return the phone follows its paragraph to the new position.
  await call('select',{key:'ru:2'});
  await edit('ru:2','Третий абзац с компьютера.','Третий абзац с компьютера и телефона.');
  computer(t=>t.replace('<!-- s002 -->','Вставка с компьютера.\n\n<!-- s002 -->'));
  v=await call('refresh');
  assert.deepEqual([v.current.key,v.current.text],['ru:3','Третий абзац с компьютера и телефона.'],'paragraph followed after the merge');
  // A field still holding the old key: the edit finds its paragraph by text.
  v=await edit('ru:2','Третий абзац с компьютера и телефона.','Третий абзац — итог.');
  assert.equal(v.current.key,'ru:3');
  const text=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.ok(text.includes('Вставка с компьютера.\n\n<!-- s002 -->\nВторой абзац.')&&text.includes('<!-- s003 -->\nТретий абзац — итог.'),'neighbours untouched');
  v=await call('autosave');
  for(const part of ['Вставка с компьютера.','Третий абзац — итог.','Первый абзац с телефона, ещё.'])assert.ok(tr().includes(part),'saved: '+part);

  // The same paragraph on both devices: nothing is overwritten, the phone keeps its text.
  await edit('ru:3','Третий абзац — итог.','Третий абзац — телефон.');
  computer(t=>t.replace('Третий абзац — итог.','Третий абзац — компьютер.'));
  const before=tr();
  v=await call('autosave');
  assert.equal(tr(),before,'GitHub keeps the computer text');assert.equal(v.dirty,true);
  assert.ok((await notices()).some(n=>/Это же место изменили/.test(n)));
  v=await call('refresh');
  assert.deepEqual([v.current.key,v.current.text],['ru:3','Третий абзац — телефон.'],'phone text kept on return');
  assert.ok((await notices()).some(n=>/изменили на другом устройстве/.test(n)));
  assert.ok(tr().startsWith(fm),'front matter kept');assert.equal(repo.get('source/01.md').text,ar,'Arabic source untouched');
  assert.deepEqual(errors,[]);
  console.log('PASS: phone core — saves by itself, merges another paragraph from the computer, follows its paragraph moved by an insertion, finds a stale key by text, never replaces the same paragraph, Arabic and front matter intact.');
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
