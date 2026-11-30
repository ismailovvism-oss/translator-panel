// Permanent shared notes, browser migration and concurrent terminal edits. In-memory disk only.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.';
const ru='<!-- s001 -->\nПервый перевод.\n\n<!-- s002 -->\nВторой перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().startsWith('https:'))requests.push(r.url());});
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  await page.evaluate(async({ar,ru})=>{
   await notebookOpen('test',null,'notes-disk-legacy');window.files=new Map([['ar',ar],['ru','---\nstatus: draft\n---\n\n'+ru]]);window.writes=[];
   window.disk={kind:'local',notesFile:true,read:async h=>files.get(h),write:async(h,t)=>{if(window.delayWrite){window.writeWaiting=true;await new Promise(r=>window.finishWrite=r);window.delayWrite=false;}writes.push(h);files.set(h,t);},ensureWrite:async()=>true,getFile:async(dir,name,create)=>{if(dir)throw new Error('unexpected dir');if(!files.has(name)){if(!create)throw new DOMException('missing','NotFoundError');files.set(name,'');}return name;}};
   state.fs=disk;state.mode='folder';state.book={single:false};state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'396-400',title:'Заметки',status:'draft',srcHandle:'ar',trHandle:'ru'}];
   await openBlock(state.blocks[0]);alignmentMode('off');normalOpenEntry(reviewCatalogue().entries[0]);window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   const pair=workPair();notebook.data.notes.push({id:'legacy',pair,text:'Напиши сноску о термине التَّوْحِيدُ.',resolved:false},{id:'done',pair,text:'Старый решённый вопрос',resolved:true});reviewStateChanged();
   const q=reviewCatalogue().notes.find(q=>q.noteId==='legacy');notebook.data.questionAnswers={[q.key]:{text:'Старый ответ Gemini',model:'test/gemini',fingerprint:questionFingerprint(q),at:1}};
   localStorage.setItem('vychitka-api-key','NEVER-EXPORT-THIS');notebookPersist();await notesFilePull();
  },{ar,ru});
  assert.equal(await page.evaluate(()=>files.has(NOTES_FILE)),false,'autosave off delays migration until Save');
  await page.evaluate(()=>saveAll());
  let disk=await page.evaluate(()=>JSON.parse(files.get(NOTES_FILE)));
  assert.equal(disk.notes.length,2);assert.equal(disk.notes[0].resolved,false);assert.equal(disk.notes[1].resolved,true);
  assert.equal(disk.notes[0].requiresResolution,undefined,'legacy required default remains intact');
  assert.equal(disk.notes[0].pair.workspace,undefined);assert.ok(disk.notes[0].context.source.current.includes('التَّوْحِيدُ أَصْلٌ.'));
  assert.equal(disk.notes[0].reply.fingerprint,disk.notes[0].contextFingerprint);assert.equal(disk.apiAnswers['note:legacy'].text,'Старый ответ Gemini');
  assert.ok(!JSON.stringify(disk).includes('NEVER-EXPORT-THIS'));assert.ok(!JSON.stringify(disk).includes('test:notes-disk-legacy'));
  assert.deepEqual(await page.evaluate(()=>writes),['vychitka-notes.json']);assert.equal(await page.evaluate(()=>notesFileDirty()),false);
  // Terminal Claude fills a reply. Returning to the window pulls it without importing.
  await page.evaluate(()=>{const data=JSON.parse(files.get(NOTES_FILE));data.notes[0].reply.text='Сноска: التَّوْحِيدُ — единобожие.';files.set(NOTES_FILE,JSON.stringify(data));localStorage.setItem(AUTOSYNC_KEY,'on');autoSync.delay.local=120;});
  await page.evaluate(()=>autoSyncTick('focus'));assert.equal(await page.evaluate(()=>notebook.data.notes[0].reply.text),'Сноска: التَّوْحِيدُ — единобожие.');
  await page.evaluate(()=>showSectionQuestions());await page.waitForSelector('[data-questions-ready=true]');
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('Claude Code · из файла'));
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('Старый ответ Gemini'));
  await page.locator('.question-card').first().getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).first().click();await page.waitForSelector('#noteFootnoteDraft');
  assert.equal(await page.locator('#noteFootnoteDraft').inputValue(),'Сноска: التَّوْحِيدُ — единобожие.');await page.locator('#workbenchClose').click();
  // New notes are automatically written, even with no dirty translation editor.
  await page.evaluate(()=>{normalOpenEntry(reviewCatalogue().entries[0]);showNoteEditor(workPair());});await page.locator('#pairQuestionText').fill('Обычный комментарий, созданный в Вычитке.');
  await page.waitForFunction(()=>JSON.parse(files.get(NOTES_FILE)).notes.some(n=>n.text.startsWith('Обычный комментарий')));
  assert.ok((await page.locator('[data-notes-file-status]').innerText()).includes('сохранено'));
  if(process.env.NOTES_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NOTES_SCREENSHOT_DIR,'notes-file-editor.png')});
  const newId=await page.evaluate(()=>notebook.data.notes.find(n=>n.text.startsWith('Обычный комментарий')).id);
  // External changes in the open note update the form, preserving the editor object.
  await page.evaluate(id=>{const data=JSON.parse(files.get(NOTES_FILE));data.notes.find(n=>n.id===id).text='Комментарий исправлен в терминале.';files.set(NOTES_FILE,JSON.stringify(data));},newId);
  await page.evaluate(()=>notesFilePull());assert.equal(await page.locator('#pairQuestionText').inputValue(),'Комментарий исправлен в терминале.');await page.locator('#workbenchClose').click();
  await page.evaluate(()=>localStorage.setItem(AUTOSYNC_KEY,'off'));
  // Different fields of one note merge; a stale response is retained, not misapplied.
  await page.evaluate(()=>{
   notebook.data.notes[0].text='Вопрос уточнён в браузере.';notebookPersist();
   const data=JSON.parse(files.get(NOTES_FILE));data.notes[0].reply.text='Дополненный ответ Клода.';data.notes.push({...data.notes[1],id:'terminal-added',text:'Отдельная запись терминала'});files.set(NOTES_FILE,JSON.stringify(data));
  });await page.evaluate(()=>saveAll());disk=await page.evaluate(()=>JSON.parse(files.get(NOTES_FILE)));
  assert.equal(disk.notes.find(n=>n.id==='legacy').text,'Вопрос уточнён в браузере.');assert.equal(disk.notes.find(n=>n.id==='legacy').reply.text,'Дополненный ответ Клода.');assert.ok(disk.notes.some(n=>n.id==='terminal-added'));
  await page.evaluate(()=>showQuestionQueue(['note:legacy'],'396-400',false));await page.waitForSelector('[data-questions-ready=true]');
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('нужен новый разбор'));assert.equal(await page.getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).first().isDisabled(),true);await page.locator('#workbenchClose').click();
  // Same field: no automatic overwrite; resolve with both versions visible.
  await page.evaluate(()=>{notebook.data.notes[0].text='Мой вариант';notebookPersist();const data=JSON.parse(files.get(NOTES_FILE));data.notes[0].text='Вариант из файла';files.set(NOTES_FILE,JSON.stringify(data));});
  const conflicting=await page.evaluate(()=>files.get(NOTES_FILE));await page.evaluate(()=>saveAll());
  assert.equal(await page.evaluate(()=>files.get(NOTES_FILE)),conflicting);assert.ok(await page.evaluate(()=>notesDisk.conflicts.length));assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),'Мой вариант');
  await page.evaluate(()=>showNotesFileConflict());await page.waitForSelector('#notesConflictApply');assert.equal(await page.locator('#notesConflictApply').isDisabled(),true);
  if(process.env.NOTES_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NOTES_SCREENSHOT_DIR,'notes-file-conflict.png')});
  await page.getByRole('button',{name:'Взять из файла',exact:true}).click();await page.locator('#notesConflictApply').click();await page.waitForFunction(()=>document.querySelector('#notesConflictStatus').textContent.includes('Выбранные версии сохранены'));
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),'Вариант из файла');assert.equal(await page.evaluate(()=>notebook.data.notesFileConflictBackup.browser.notes.legacy.text),'Мой вариант');
  await page.locator('#workbenchClose').click();await page.evaluate(()=>saveAll());
  // Typing during an async write is preserved and remains pending for the next save.
  await page.evaluate(()=>{notebook.data.notes[0].text='Снимок перед записью';notebookPersist();window.delayWrite=true;window.saving=saveAll();});
  await page.waitForFunction(()=>window.writeWaiting);await page.evaluate(()=>{notebook.data.notes[0].text='Набрано во время записи';notebookPersist();finishWrite();});await page.evaluate(()=>saving);
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),'Набрано во время записи');assert.equal(await page.evaluate(()=>notesFileDirty()),true);await page.evaluate(()=>saveAll());
  assert.equal(await page.evaluate(()=>JSON.parse(files.get(NOTES_FILE)).notes[0].text),'Набрано во время записи');
  // Invalid JSON cannot destroy the good browser copy, and repair resumes sync.
  const valid=await page.evaluate(()=>files.get(NOTES_FILE));await page.evaluate(()=>{files.set(NOTES_FILE,'{broken');notebook.data.notes[0].text='Сохранить эту правку';notebookPersist();});await page.evaluate(()=>saveAll());
  assert.equal(await page.evaluate(()=>files.get(NOTES_FILE)),'{broken');assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),'Сохранить эту правку');assert.ok(await page.evaluate(()=>notesDisk.error.includes('не удалось прочитать JSON')));
  await page.evaluate(valid=>files.set(NOTES_FILE,valid),valid);await page.evaluate(()=>saveAll());assert.equal(await page.evaluate(()=>JSON.parse(files.get(NOTES_FILE)).notes[0].text),'Сохранить эту правку');
  // Remote deletion is respected after migration; no resurrection from cached records.
  await page.evaluate(()=>{const data=JSON.parse(files.get(NOTES_FILE));data.notes=data.notes.filter(n=>n.id!=='done');files.set(NOTES_FILE,JSON.stringify(data));});await page.evaluate(()=>notesFilePull());
  assert.equal(await page.evaluate(()=>notebook.data.notes.some(n=>n.id==='done')),false);await page.evaluate(()=>saveAll());assert.equal(await page.evaluate(()=>JSON.parse(files.get(NOTES_FILE)).notes.some(n=>n.id==='done')),false);
  // A clean browser namespace recovers notes/answers from the same file, rebinding workspace only.
  const recordCount=await page.evaluate(()=>notebook.data.notes.length);await page.evaluate(async()=>{await notebookOpen('test',null,'notes-new-browser');state.fs=disk;await notesFilePull();await openBlock(state.blocks[0]);});
  assert.equal(await page.evaluate(()=>notebook.data.notes.length),recordCount);assert.equal(await page.evaluate(()=>notebook.data.notes.every(n=>n.pair.workspace===notebook.id)),true);
  assert.equal(await page.evaluate(()=>notebook.data.questionAnswers['note:legacy'].text),'Старый ответ Gemini');assert.equal(await page.evaluate(()=>notesDisk.error),'');
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);assert.equal(await page.evaluate(()=>alignmentSlot('source').backdrop.textContent),ar);assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),ru);
  assert.ok((await page.evaluate(()=>writes)).every(p=>p==='vychitka-notes.json'),'only notes file was written');
  assert.equal(await page.evaluate(async()=>{const root={name:'Книга',getFileHandle:async(n,o)=>({name:n,create:o.create})};return (await localAdapter(root,{}).getFile('',NOTES_FILE,true)).name;}),'vychitka-notes.json');
  // Verification reads newly added required notes from disk before changing the status.
  await page.evaluate(()=>{for(const n of notebook.data.notes)n.requiresResolution=false;notebookPersist();});await page.evaluate(()=>saveAll());
  await page.evaluate(()=>{const data=JSON.parse(files.get(NOTES_FILE));data.notes[0].requiresResolution=true;data.notes[0].resolved=false;files.set(NOTES_FILE,JSON.stringify(data));});
  await page.evaluate(()=>setStatus('verified'));assert.equal(await page.evaluate(()=>state.current.status),'draft');
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  // Actual GitHub adapter: create-on-PUT and SHA revisions, with every request mocked.
  const remote=new Map(),puts=[];let revision=0;
  await page.route('https://api.github.com/**',async route=>{
   const req=route.request(),u=new URL(req.url()),name=decodeURIComponent(u.pathname.split('/contents/')[1]||'');
   const json=(body,status=200)=>route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
   if(req.method()==='GET'){const f=remote.get(name);return f?json({path:name,sha:f.sha,encoding:'base64',content:Buffer.from(f.text).toString('base64')}):json({message:'missing'},404);}
   if(req.method()==='PUT'){
    const payload=req.postDataJSON(),old=remote.get(name);if(old&&payload.sha!==old.sha)return json({message:'conflict'},409);
    const sha='notes-'+(++revision);remote.set(name,{text:Buffer.from(payload.content,'base64').toString('utf8'),sha});puts.push(name);return json({content:{sha}});
   }return json({message:'unexpected'},405);
  });
  remote.set('source/396-400.md',{text:ar,sha:'ar'});remote.set('translation/396-400.md',{text:'---\nstatus: draft\n---\n\n'+ru,sha:'ru'});
  await page.evaluate(async()=>{
   await notebookOpen('test',null,'notes-github');state.fs=githubAdapter({owner:'fixture',repo:'notes',branch:'main',token:'isolated-test'});state.rootHandle=null;
   state.blocks=[{label:'396-400',title:'Github',status:'draft',srcHandle:{path:'source/396-400.md',sha:'ar'},trHandle:{path:'translation/396-400.md',sha:'ru'}}];
   await openBlock(state.blocks[0]);normalOpenEntry(reviewCatalogue().entries[0]);notebook.data.notes=[{id:'github-note',pair:workPair(),text:'Заметка в GitHub',requiresResolution:true,resolved:false}];notebookPersist();await notesFilePull();await saveAll();
  });
  assert.deepEqual(puts,['vychitka-notes.json']);let shared=JSON.parse(remote.get('vychitka-notes.json').text);assert.equal(shared.notes[0].text,'Заметка в GitHub');
  shared.notes[0].reply.text='Ответ в общем файле';remote.set('vychitka-notes.json',{text:JSON.stringify(shared),sha:'terminal'});
  await page.evaluate(()=>notesFilePull());assert.equal(await page.evaluate(()=>notebook.data.notes[0].reply.text),'Ответ в общем файле');
  await page.evaluate(()=>{notebook.data.notes[0].requiresResolution=false;notebookPersist();});await page.evaluate(()=>saveAll());
  shared=JSON.parse(remote.get('vychitka-notes.json').text);assert.equal(shared.notes[0].requiresResolution,false);assert.equal(shared.notes[0].reply.text,'Ответ в общем файле');assert.deepEqual(errors,[]);
  console.log('PASS: automatic shared notes file, legacy migration + answers, terminal replies without import, autosave and external form updates, independent-field merge, conflict selection + backup, typing during write, corrupt JSON, remote deletion, new browser recovery and untouched Arabic/book files.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
