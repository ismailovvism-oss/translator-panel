// Autosave and pulling another device's edits. Two isolated browser contexts are
// two devices behind an in-test fake GitHub; the computer's book folder is an
// in-memory disk whose .git/ holds the sync service's state. No real account,
// network, notification or user book is used.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
const fm='---\ntitle: Раздел\nstatus: draft\ncustom: сохранить\n---\n\n';
const ar='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.\n\n<!-- s003 -->\nخَاتِمَةٌ.\n';
const ru=(a='Первый абзац.',b='Второй абзац.',c='Третий абзац.')=>`<!-- s001 -->\n${a}\n\n<!-- s002 -->\n${b}\n\n<!-- s003 -->\n${c}`;
const repo=new Map([['source/01.md',{text:ar,sha:'a1'}],['translation/01.md',{text:fm+ru()+'\n',sha:'r1'}]]);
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
const until=async(fn,what,ms=6000)=>{const end=Date.now()+ms;while(Date.now()<end){if(await fn())return;await new Promise(r=>setTimeout(r,50));}assert.fail('Timed out: '+what);};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const errors=[];
  const open=async page=>{await page.goto(url);await page.waitForSelector('.editor');page.on('pageerror',e=>errors.push(e.message));};
  const typeAfter=async(page,needle,text)=>{
   await page.evaluate(needle=>{const s=alignmentSlot('translation'),i=s.editor.value.indexOf(needle)+needle.length;s.editor.focus();s.editor.setSelectionRange(i,i);},needle);
   await page.keyboard.insertText(text);
  };
  const editor=page=>page.evaluate(()=>alignmentSlot('translation').editor.value);
  async function device(){
   const context=await browser.newContext({viewport:{width:1440,height:960}});await context.route('https://api.github.com/**',github);
   const page=await context.newPage();await open(page);
   await page.evaluate(async()=>{autoSync.delay.github=200;autoSync.poll.github=0;await connectGitHub('fixture','book','main','test-token');await openBlock(state.blocks.find(b=>b.label==='01'));});
   return page;
  }

  // ---- Two devices on GitHub: the edit is saved without a button and appears on the other.
  const a=await device(),b=await device();
  await b.locator('#focusBtn').click();
  await b.evaluate(()=>{focusPick('translation',1);alignmentRefresh();});
  await typeAfter(a,'Первый абзац',', правка с компьютера');
  await until(()=>tr().includes('Первый абзац, правка с компьютера.'),'autosave to GitHub');
  assert.ok(tr().startsWith(fm),'frontmatter kept');
  assert.equal(await a.evaluate(()=>anyDirty()),false);
  assert.doesNotMatch(await a.evaluate(()=>els.toast.textContent),/Сохранено/,'background save is silent');
  assert.match(await a.evaluate(()=>$('syncState').textContent),/✓ GitHub/);
  assert.equal(await b.evaluate(()=>autoSyncTick('focus').then(()=>alignmentSlot('translation').editor.value.includes('правка с компьютера'))),true);
  assert.deepEqual(await b.evaluate(()=>[alignment.mode,alignment.picks.translation.from]),['focus',1],'same pair after pulling');

  // A review mark is an edit like any other: it reaches GitHub and the other device by itself.
  await a.evaluate(()=>reviewSet(workPair(reviewCatalogue().entries[2]),true));
  await until(()=>/<!-- vychitka-reviewed s003 [a-f0-9]+ -->/.test(tr()),'review mark autosaved');
  assert.deepEqual(await b.evaluate(async()=>{await autoSyncTick('focus');return reviewCatalogue().entries.map(e=>e.reviewed);}),[false,false,true]);

  // Both devices edited different paragraphs before syncing: merged on return, nothing lost.
  await b.evaluate(()=>{autoSync.delay.github=60000;alignmentMode('off');});
  await typeAfter(b,'Третий абзац',' — правка телефона');
  await typeAfter(a,'Второй абзац',' — снова компьютер');
  await until(()=>tr().includes('Второй абзац — снова компьютер.'),'second autosave');
  await b.evaluate(()=>autoSyncTick('focus'));
  for(const part of ['Третий абзац — правка телефона.','Второй абзац — снова компьютер.'])assert.ok((await editor(b)).includes(part),'merged in the editor: '+part);
  assert.match(await b.evaluate(()=>els.toast.textContent),/слиты с вашими/);
  await b.evaluate(()=>autoSaveNow());
  for(const part of ['Третий абзац — правка телефона.','Второй абзац — снова компьютер.'])assert.ok(tr().includes(part),'both on GitHub: '+part);
  // Merged on save too, when the other device was faster and no refresh came first.
  await typeAfter(b,'правка телефона',' и ещё');
  await typeAfter(a,'Первый абзац, правка с компьютера',' (третья)');
  await until(()=>tr().includes('(третья)'),'third autosave');
  await b.evaluate(()=>autoSaveNow());
  for(const part of ['правка телефона и ещё.','правка с компьютера (третья).','Второй абзац — снова компьютер.'])assert.ok(tr().includes(part),'merged save: '+part);
  assert.match(await b.evaluate(()=>els.toast.textContent),/Слиты правки/);
  assert.ok(/<!-- vychitka-reviewed s003 [a-f0-9]+ -->/.test(tr())||!/s003/.test(tr()),'review line kept as a line');
  // The same paragraph on both devices: nothing is overwritten, the save stops.
  await typeAfter(b,'Второй абзац',' (телефон)');
  await typeAfter(a,'Второй абзац',' (компьютер)');
  await until(()=>tr().includes('Второй абзац (компьютер)'),'conflicting autosave');
  const before=tr();
  await b.evaluate(()=>autoSyncTick('focus'));
  assert.ok((await editor(b)).includes('Второй абзац (телефон)'),'own edit stays');
  assert.match(await b.evaluate(()=>els.toast.textContent),/изменили на другом устройстве/);
  await b.evaluate(()=>autoSaveNow());
  assert.equal(tr(),before,'nothing overwritten on GitHub');
  assert.equal(await b.evaluate(()=>autoSync.blocked),true);
  assert.ok(await b.evaluate(()=>notebook.data.docs['01 translation'].text.includes('(телефон)')),'draft kept for comparison');

  // Autosave can be switched off: then only «Сохранить» writes.
  await a.evaluate(()=>localStorage.setItem('vychitka-autosync','off'));
  const kept=tr();await typeAfter(a,'Первый абзац, правка с компьютера',' и ещё');await pause(600);
  assert.equal(tr(),kept);assert.equal(await a.evaluate(()=>anyDirty()),true);
  await a.evaluate(()=>saveAll());assert.ok(tr().includes('правка с компьютера и ещё'));
  await a.evaluate(()=>localStorage.removeItem('vychitka-autosync'));

  // ---- The computer's book folder, kept in step with GitHub by the sync service.
  const c=await browser.newPage({viewport:{width:1440,height:960}});await open(c);
  await c.evaluate(async({ar,text})=>{
   window.disk=new Map([['source/01.md',ar],['translation/01.md',text]]);window.git=new Map();window.permission='granted';
   const missing=()=>new DOMException('missing','NotFoundError');
   const file=(map,key)=>({kind:'file',name:key,
    async getFile(){if(!map.has(key))throw missing();return {text:async()=>map.get(key)};},
    async createWritable(){let buf='';return {write:async t=>{buf+=t;},close:async()=>{map.set(key,buf);}};}});
   const gitDir={kind:'directory',name:'.git',async getFileHandle(name,o={}){if(!git.has(name)&&!o.create)throw missing();return file(git,name);}};
   state.rootHandle={kind:'directory',name:'фатава',async getDirectoryHandle(n){if(n==='.git')return gitDir;throw missing();},async queryPermission(){return permission;}};
   await notebookOpen('test',null,'auto-folder');state.mode='folder';
   state.fs={kind:'local',title:'Папка',read:async h=>disk.get(h),write:async(h,t)=>disk.set(h,t),ensureWrite:async()=>true,getFile:async(dir,name)=>dir+'/'+name};
   state.layout=[{role:'source'},{role:'translation'}];
   state.blocks=[{label:'01',title:'Раздел',status:'draft',srcHandle:'source/01.md',trHandle:'translation/01.md'}];
   autoSync.delay.local=100;autoSync.poll.local=0;await openBlock(state.blocks[0]);
  },{ar,text:fm+ru()+'\n'});
  const disk=()=>c.evaluate(()=>disk.get('translation/01.md'));
  // A folder without the service: no indicator and nothing written into .git/.
  await c.evaluate(()=>autoSyncTick('focus'));
  assert.equal(await c.evaluate(()=>[$('syncState').hidden,git.size].join()),'true,0');
  // With the service: coming back asks it to pull at once; leaving asks it to push at once.
  await c.evaluate(()=>git.set('vychitka-sync.json',JSON.stringify({state:'ok',message:'Всё совпадает с GitHub',at:new Date().toISOString(),lastPush:new Date().toISOString()})));
  await c.evaluate(()=>autoSyncTick('focus'));
  assert.equal(await c.evaluate(()=>git.get('vychitka-sync-now')),'pull');
  assert.equal(await c.evaluate(()=>$('syncState').textContent),'✓ GitHub');
  await typeAfter(c,'Второй абзац',', правка в папке');
  await until(async()=>(await disk()).includes('Второй абзац, правка в папке.'),'autosave to the folder');
  assert.ok((await disk()).startsWith(fm));assert.equal(await c.evaluate(()=>disk.get('source/01.md')),ar);
  await c.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await until(()=>c.evaluate(()=>git.get('vychitka-sync-now')==='push'),'push request on leaving');
  // The service pulled the phone's edit into the file: it appears in place, caret kept.
  const caret=await c.evaluate(()=>{const e=alignmentSlot('translation').editor;e.focus();e.setSelectionRange(20,20);return e.selectionStart;});
  await c.evaluate(({fm,text})=>disk.set('translation/01.md',fm.replace('status: draft','status: review')+text+'\n'),{fm,text:ru('Первый абзац.','Второй абзац, правка в папке.','Третий — с телефона.')});
  await c.evaluate(()=>autoSyncTick('poll'));
  assert.equal(await editor(c),ru('Первый абзац.','Второй абзац, правка в папке.','Третий — с телефона.'));
  assert.equal(await c.evaluate(()=>alignmentSlot('translation').editor.selectionStart),caret);
  assert.equal(await c.evaluate(()=>state.current.status),'review','status from the other device');
  assert.match(await c.evaluate(()=>els.toast.textContent),/Подтянуты правки/);
  // Unsaved typing here + the service pulled another paragraph: both kept, caret stays.
  await c.evaluate(()=>{autoSync.delay.local=60000;});
  await typeAfter(c,'Первый абзац',' (набрано здесь)');
  const typedAt=await c.evaluate(()=>alignmentSlot('translation').editor.selectionStart);
  const review=fm.replace('status: draft','status: review');
  await c.evaluate(t=>disk.set('translation/01.md',t),review+ru('Первый абзац.','Второй — снова телефон.','Третий — с телефона.')+'\n');
  await c.evaluate(()=>autoSyncTick('poll'));
  const both=ru('Первый абзац (набрано здесь).','Второй — снова телефон.','Третий — с телефона.');
  assert.equal(await editor(c),both);
  assert.equal(await c.evaluate(()=>alignmentSlot('translation').editor.selectionStart),typedAt,'caret stays after the typed words');
  await c.evaluate(()=>autoSaveNow());
  assert.ok((await disk()).startsWith(review)&&(await disk()).includes(both),'merged text saved with fresh front matter');
  // The same paragraph changed in both places: the folder keeps the pulled text, the typing stays.
  await typeAfter(c,'Второй — снова телефон',' (и здесь)');
  const clash=review+ru('Первый абзац (набрано здесь).','Второй — третья версия.','Третий — с телефона.')+'\n';
  await c.evaluate(t=>disk.set('translation/01.md',t),clash);
  await c.evaluate(()=>autoSyncTick('poll'));
  assert.ok((await editor(c)).includes('Второй — снова телефон (и здесь).'));
  await c.evaluate(()=>autoSaveNow());assert.equal(await disk(),clash);
  assert.equal(await c.evaluate(()=>autoSync.blocked),true);
  // The indicator tells when the service is down or stuck.
  await c.evaluate(()=>git.set('vychitka-sync.json',JSON.stringify({state:'ok',message:'Всё совпадает с GitHub',at:new Date(Date.now()-300000).toISOString()})));
  await c.evaluate(()=>syncStateShow());
  assert.deepEqual(await c.evaluate(()=>[$('syncState').textContent,$('syncState').dataset.tone]),['GitHub: служба не работает','warn']);
  await c.evaluate(()=>git.set('vychitka-sync.json',JSON.stringify({state:'conflict',message:'Правки столкнулись',at:new Date().toISOString()})));
  await c.evaluate(()=>syncStateShow());
  assert.deepEqual(await c.evaluate(()=>[$('syncState').textContent,$('syncState').dataset.tone]),['GitHub: конфликт','bad']);
  // Without a user gesture the browser grants no new access: autosave waits and says so.
  await c.evaluate(async()=>{permission='prompt';state.drafts.clear();notebook.data.docs={};await renderSlots({reload:true});autoSync.delay.local=100;});
  const onDisk=await disk();
  await typeAfter(c,'Первый абзац',' без доступа');await pause(500);
  assert.equal(await disk(),onDisk);assert.match(await c.evaluate(()=>els.toast.textContent),/ждёт доступа к папке/);
  assert.deepEqual(errors,[]);
  console.log('PASS: silent autosave to GitHub and to the folder, pull on return with the same pair/caret, review marks travel, status from the other device, other-paragraph edits merged on return and on save, same paragraph never replaced, switch-off, service requests and indicator, no access without a gesture.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
