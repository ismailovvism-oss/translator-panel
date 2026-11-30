// The phone's paragraph adapter (android-core.js) in a desktop browser: core.html is
// assembled the way the Gradle task does it, the native bridge is a stub, files live
// behind an in-test fake GitHub. No APK, device, account or network.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const assets=path.join(__dirname,'../android-lab/app/src/main/assets');
const fm='---\ntitle: Раздел\nstatus: draft\ncustom: сохранить\n---\n\n';
const ar='<!-- s001 -->\nالْأَوَّلُ.\n\n<!-- s002 -->\nالثَّانِي.\n\n<!-- s003 -->\nالثَّالِثُ.\n\n<!-- s004 -->\nالرَّابِعُ.\n';
const ru='<!-- s001 -->\nПервый абзац.\n\n<!-- s002 -->\nВторой абзац.\n\n<!-- s003 -->\nТретий абзац.\n\n<!-- s004 -->\nЧетвёртый абзац.\n';
const ar2='<!-- s001 -->\nالْأَوَّلُ.\n\n<!-- s002 -->\nالثَّانِي.\n\n<!-- s003 -->\nالثَّالِثُ.\n';
const ru2='<!-- s001 -->\n## Глава\n\nАбзац со сноской.[^1]\n\n<!-- s002 -->\nДве сноски.[^2] И ещё.[^ed-3]\n\n<!-- s003 -->\nАбзац с областью.[^4]\n\n'+
 '[^1]: Первая сноска.\n[^2]: Вторая сноска,\nпродолжение.\n[^ed-3]: Редакторская.\n\n<!-- fn4 -->\nСноска-область.\n';
const repo=new Map([['source/01.md',{text:ar,sha:'a1'}],['translation/01.md',{text:fm+ru,sha:'r1'}],['source/02.md',{text:ar2,sha:'a2'}],['translation/02.md',{text:fm+ru2,sha:'r2'}]]);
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
   window.__changes=0;window.NativeCore={changed(){window.__changes++;},ready(){window.__ready=true;},notice(text){window.__notices.push(String(text));},result(id,json){window.__results[id]=JSON.parse(json);}};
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
  let v=await call('native');
  const original=tr(), source=repo.get('source/01.md').text;
  const disk=()=>JSON.parse(repo.get('vychitka-notes.json').text);
  const pcNotes=change=>{const d=disk();change(d);repo.set('vychitka-notes.json',{text:JSON.stringify(d),sha:'pc-'+(++shas)});};
  assert.deepEqual(v.progress,{total:4,reviewed:0,pending:4,questions:0});
  assert.equal(v.notesStorage.supported,true);
  // Old phone-only questions/answers migrate without new IDs or lost bindings.
  await page.evaluate(()=>{
   const p=workPair(reviewCatalogue().entries[0]);
   notebook.data.notes.push({id:'legacy',pair:p,text:'Уточнить التَّوْحِيدُ',resolved:false});reviewStateChanged();
   const q=reviewCatalogue().notes.find(q=>q.noteId==='legacy');
   notebook.data.questionAnswers={'note:legacy':{text:'Прежний ответ',model:'fixture',fingerprint:questionFingerprint(q)}};
   notebookPersist();
  });
  await page.waitForFunction(()=>__changes>0);
  v=await call('status');assert.equal(v.dirty,true);assert.equal(v.textDirty,false);assert.equal(v.current.annotations,1);assert.equal(v.current.questions,1);
  v=await call('autosave');assert.equal(v.dirty,false);assert.equal(tr(),original);
  assert.equal(disk().notes[0].id,'legacy');assert.equal(disk().apiAnswers['note:legacy'].text,'Прежний ответ');
  assert.equal(disk().notes[0].pair.workspace,undefined);
  // Shared UI: several ordinary notes, resolved notes are kept, notes-only save.
  await call('addNote');await page.locator('#pairQuestionText').fill('Комментарий с телефона');
  v=await call('status');assert.equal(v.current.annotations,2);assert.equal(v.current.questions,1);
  await call('autosave');assert.equal(disk().notes[1].requiresResolution,false);
  const commentId=disk().notes[1].id;
  await call('addNote');await page.locator('#pairQuestionText').fill('Ещё заметка');
  await page.locator('#noteRequiresResolution').check();await page.locator('#noteResolve').click();
  await call('autosave');assert.equal(disk().notes[2].resolved,true);assert.equal(disk().notes.length,3);
  await call('native');
  v=await call('review',{reviewed:true});assert.equal(v.current.reviewed,true,'a required note does not block individual pair review');
  assert.deepEqual(v.progress,{total:4,reviewed:1,pending:3,questions:1});
  v=await call('pending',{enabled:true});assert.equal(v.current.key,'ru:1');assert.equal(v.progress.total,4);
  await call('pending',{enabled:false});await call('select',{key:'ru:0'});await call('autosave');
  await call('pairNotes');await page.waitForSelector('[data-questions-ready=true]');
  assert.equal(await page.locator('.question-card').count(),3,'all notes of the pair, including resolved');
  await call('native');
  // The actual desktop core reads the same repository, edits a note and saves it.
  const desktopContext=await browser.newContext();await desktopContext.route('https://api.github.com/**',github);
  await desktopContext.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  const desktop=await desktopContext.newPage();desktop.on('pageerror',e=>errors.push(e.message));
  await desktop.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await desktop.waitForSelector('.editor');
  await desktop.evaluate(async()=>{await connectGitHub('fixture','book','main','test-token');await openBlock(state.blocks.find(b=>!b.header));});
  assert.equal(await desktop.evaluate(()=>notebook.data.notes.length),3);
  assert.equal(await desktop.evaluate(()=>notebook.data.questionAnswers['note:legacy'].text),'Прежний ответ');
  await desktop.evaluate(async id=>{notebook.data.notes.find(n=>n.id===id).text='Комментарий с компьютера';notebookPersist();await saveAll();},commentId);
  v=await call('refresh');assert.equal(await page.evaluate(id=>notebook.data.notes.find(n=>n.id===id).text,commentId),'Комментарий с компьютера');
  // A terminal answer appears on return, even while the note form is still open.
  pcNotes(d=>{d.notes[0].reply.text='التَّوْحِيدُ — единобожие.';});
  await call('question');await page.evaluate(()=>{window.noteInput=document.querySelector('#pairQuestionText');noteInput.focus();noteInput.setSelectionRange(2,2);});
  await call('refresh',{tools:true});
  assert.equal(await page.evaluate(()=>document.querySelector('#pairQuestionText')===noteInput&&document.activeElement===noteInput&&noteInput.selectionStart===2),true);
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].reply.text),'التَّوْحِيدُ — единобожие.');
  await call('pairNotes');await page.waitForSelector('[data-questions-ready=true]');
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('Claude Code · из файла'));
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('Прежний ответ'));
  await call('native');
  // Independent fields merge; one field conflict remains visible and never overwrites.
  await page.evaluate(()=>{notebook.data.notes[0].text='Правка телефона';notebookPersist();});
  pcNotes(d=>{d.notes[0].reply.text='Ответ с компьютера';});
  v=await call('autosave');assert.equal(v.notesStorage.error,'');assert.equal(disk().notes[0].text,'Правка телефона');assert.equal(disk().notes[0].reply.text,'Ответ с компьютера');
  await page.evaluate(()=>{notebook.data.notes[0].text='Свой вариант';notebookPersist();});
  pcNotes(d=>{d.notes[0].text='Чужой вариант';});
  v=await call('autosave');assert.ok(v.notesStorage.conflicts>0);assert.equal(v.dirty,true);assert.equal(disk().notes[0].text,'Чужой вариант');
  v=await call('edit',{workspace:v.workspace,label:v.label,key:v.current.key,before:v.current.text,text:v.current.text+' Правка при конфликте.'});
  assert.equal(v.textDirty,true);v=await call('autosave');assert.equal(v.textDirty,false);assert.ok(tr().includes('Правка при конфликте.'));assert.ok(v.notesStorage.conflicts>0);
  await call('notesConflict');await page.waitForSelector('#notesConflictApply');
  await page.getByRole('button',{name:'Взять из файла',exact:true}).click();await page.locator('#notesConflictApply').click();
  await page.waitForFunction(()=>document.querySelector('#notesConflictStatus').textContent.includes('Выбранные версии сохранены'));
  await call('native');v=await call('status');assert.equal(v.notesStorage.conflicts,0);
  // Explicit autosave-off applies to the native scheduler too; manual Save still works.
  await page.evaluate(()=>{localStorage.setItem(AUTOSYNC_KEY,'off');notebook.data.notes[0].text='Сохранить вручную';notebookPersist();});
  v=await call('autosave');assert.equal(v.autosaveEnabled,false);assert.equal(disk().notes[0].text,'Чужой вариант');
  await call('save');assert.equal(disk().notes[0].text,'Сохранить вручную');
  await page.evaluate(()=>localStorage.setItem(AUTOSYNC_KEY,'on'));
  // Broken JSON is surfaced natively and is never replaced by the cached copy.
  const good=repo.get('vychitka-notes.json');repo.set('vychitka-notes.json',{text:'{broken',sha:'broken'});
  v=await call('refresh');assert.ok(v.notesStorage.error);assert.equal(repo.get('vychitka-notes.json').text,'{broken');
  repo.set('vychitka-notes.json',good);v=await call('save');assert.equal(v.notesStorage.error,'');
  // Phone -> repository -> already-open desktop, without a manual export.
  await page.evaluate(id=>{notebook.data.notes.find(n=>n.id===id).resolved=true;notebookPersist();},commentId);await call('autosave');
  await desktop.evaluate(()=>notesFilePull());assert.equal(await desktop.evaluate(id=>notebook.data.notes.find(n=>n.id===id).resolved,commentId),true);
  assert.equal(repo.get('source/01.md').text,source,'exact Arabic, including diacritics');
  assert.deepEqual(errors,[]);
  console.log('PASS: Android notes — legacy migration, notes-only autosave, native change notification, desktop round trip via GitHub, answers, all/resolved notes, progress and filters, required notes, tools focus, independent merges, conflict, malformed JSON and autosave-off.');
 }finally{await browser.close();fs.rmSync(tmp,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});
