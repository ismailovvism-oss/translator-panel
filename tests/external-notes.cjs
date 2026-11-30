// Offline file handoff; isolated books, fake save picker, no user files/API calls.
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.';
const ru='<!-- s001 -->\nПервый перевод.\n\n<!-- s002 -->\nВторой перевод. ==?Проверить оттенок==';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1050},acceptDownloads:true}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('openrouter.ai'))requests.push(r.url());});
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(){await page.evaluate(async({ar,ru})=>{
   await notebookOpen('test',null,'external-notes');window.files=new Map([['ar',ar],['ru','---\nstatus: draft\n---\n\n'+ru],['ar2','آخَرُ.'],['ru2','---\nstatus: draft\n---\n\nДругой раздел.']]);window.writes=[];window.reads=[];
   state.mode='folder';state.book={srcRtl:true,transRtl:false,single:false};state.fs={read:async h=>{reads.push(h);return files.get(h);},write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
   state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'390-395',title:'Передача заметок',status:'draft',srcHandle:'ar',trHandle:'ru'},{label:'400',title:'Другой раздел',status:'draft',srcHandle:'ar2',trHandle:'ru2'}];
   await openBlock(state.blocks[0]);alignmentMode('off');normalOpenEntry(reviewCatalogue().entries[0]);window.editors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   if(!notebook.data.notes.length){
    const pair=workPair();notebook.data.notes=[{id:'task',pair,text:'Подготовь сноску о термине التَّوْحِيدُ.\n```\nСохрани арабскую цитату.',requiresResolution:true,resolved:false},{id:'comment',pair,text:'Комментарий без поручения',requiresResolution:false,resolved:false},{id:'other',pair:{...pair,label:'400',source:'آخَرُ.',translation:'Другой раздел.'},text:'Запись другого раздела',resolved:false}];
    notebook.data.glossary=[{id:'term',term:'التوحيد',preferred:'единобожие',variants:'',avoid:'',note:'Термин книги'}];
    reviewStateChanged();const q=reviewCatalogue().notes.find(q=>q.noteId==='task');notebook.data.questionAnswers={[q.key]:{text:'Прежний ответ OpenRouter',model:'test/model',fingerprint:questionFingerprint(q),at:1}};notebookPersist();
   }
   localStorage.setItem('vychitka-api-key','SECRET-DO-NOT-EXPORT');window.savedExports=[];window.cancelPicker=false;
   window.showSaveFilePicker=async options=>{if(cancelPicker)throw new DOMException('cancel','AbortError');return {name:'selected-task.md',createWritable:async()=>({write:async text=>savedExports.push({text,options}),close:async()=>{},abort:async()=>{}})};};
  },{ar,ru});}
  const ready=()=>page.waitForSelector('[data-questions-ready=true]');
  const openList=async()=>{await page.evaluate(()=>showSectionQuestions());await ready();};
  const shot=async name=>{if(process.env.NOTES_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NOTES_SCREENSHOT_DIR,name+'.png')});};
  const upload=async data=>{await page.locator('#notesImportFile').setInputFiles({name:'selected-task.answers.json',mimeType:'application/json',buffer:Buffer.from(typeof data==='string'?data:JSON.stringify(data))});await page.waitForFunction(()=>!document.querySelector('#notesImportStatus').textContent.includes('Читаю'));};
  await fixture();const initial=await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
  await openList();await page.locator('#noteQueuePending').check();await ready();
  await page.getByText('Экспорт и загрузка ответов…',{exact:true}).click();
  await page.getByRole('button',{name:'Передать в Claude…',exact:true}).click();await page.waitForSelector('[data-notes-export-ready=true]');
  assert.ok((await page.locator('#notesExportStatus').innerText()).includes('заметок: 2'));
  await page.evaluate(()=>window.cancelPicker=true);await page.locator('#notesExportSave').click();
  await page.waitForFunction(()=>document.querySelector('#notesExportStatus').textContent.includes('отменено'));assert.equal(await page.evaluate(()=>savedExports.length),0);
  await page.evaluate(()=>window.cancelPicker=false);await page.locator('#notesExportSave').click();await page.waitForSelector('#notesExternalCommand:visible');
  const markdown=await page.evaluate(()=>savedExports.at(-1).text),reply=JSON.parse(markdown.match(/```json\n([\s\S]*?)\n```/)[1]);
  assert.equal(reply.format,'vychitka-notes-answers');assert.equal(reply.scope.label,'390-395');assert.equal(reply.answers.length,2);
  assert.ok(markdown.includes('التَّوْحِيدُ أَصْلٌ.'));assert.ok(markdown.includes('ثَانِي فِقْرَةٍ.'));assert.ok(markdown.includes('Подготовь сноску'));
  assert.ok(markdown.includes('````text\nПодготовь сноску'),'embedded Markdown is safely fenced');
  assert.ok(!markdown.includes('Комментарий без поручения'));assert.ok(!markdown.includes('Запись другого раздела'));assert.ok(!markdown.includes('SECRET-DO-NOT-EXPORT'));
  assert.ok((await page.locator('#notesExternalCommand').inputValue()).includes('selected-task.md'));assert.ok(markdown.includes('selected-task.answers.json'));
  assert.deepEqual(await page.evaluate(()=>reads.filter(h=>h==='ar2'||h==='ru2')),[],'section handoff reads no other sections');await shot('external-notes-export');
  reply.answers.forEach((a,i)=>a.text=i?'Оттенок передан верно.':'Сноска: التَّوْحِيدُ — единобожие. <script>window.injected=true</script>');
  await page.getByRole('button',{name:'Загрузить ответы…',exact:true}).click();
  await upload({...reply,workspace:'wrong-book'});assert.ok((await page.locator('#notesImportStatus').innerText()).includes('другой рабочей книге'));
  assert.equal(await page.locator('#notesImportApply').count(),0);await upload('not JSON');assert.ok((await page.locator('#notesImportStatus').innerText()).includes('Нужен JSON'));
  await upload({...reply,answers:[reply.answers[0],reply.answers[0]]});assert.ok((await page.locator('#notesImportStatus').innerText()).includes('повторён'));
  await upload(reply);assert.ok((await page.locator('#notesImportStatus').innerText()).includes('Готово к сохранению: 2'));
  assert.equal(await page.evaluate(()=>notebook.data.noteExternalAnswers),undefined,'preview is read-only');assert.equal(await page.evaluate(()=>window.injected),undefined);await shot('external-notes-import');
  await page.locator('#notesImportApply').click();await page.waitForFunction(()=>document.querySelector('#notesImportStatus').textContent.includes('Добавлено ответов: 2'));
  assert.equal(await page.evaluate(()=>notebook.data.questionAnswers['note:task'].text),'Прежний ответ OpenRouter');
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].resolved),false);
  await page.getByRole('button',{name:'Открыть заметки с ответами',exact:true}).click();await ready();
  const content=await page.locator('#workbenchContent').innerText();assert.ok(content.includes('Claude Code · из файла'));assert.ok(content.includes('Прежний ответ OpenRouter'));assert.ok(content.includes('Сноска: التَّوْحِيدُ'));
  await page.locator('.question-card').first().getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).first().click();await page.waitForSelector('#noteFootnoteDraft');
  assert.ok((await page.locator('#noteFootnoteDraft').inputValue()).includes('Сноска: التَّوْحِيدُ'));assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),initial);
  // Imported answers persist across reload and an identical import cannot duplicate them.
  await page.reload();await page.waitForSelector('.editor');await fixture();await page.evaluate(()=>showNotesImport());await upload(reply);
  assert.ok((await page.locator('#notesImportStatus').innerText()).includes('Готово к сохранению: 0'));assert.equal(await page.locator('#notesImportApply').isDisabled(),true);
  assert.equal(await page.evaluate(()=>notebook.data.noteExternalAnswers['note:task'].length),1);
  // Unknown/empty entries are explained; stale context is checked again on Apply.
  const later={...reply,exportId:'second-pass',answers:[...reply.answers.map(a=>({...a,text:'Новый ответ'})),{key:'note:missing',fingerprint:'none',text:'Нет привязки'},{key:'note:comment',fingerprint:'none',text:''}]};
  await upload(later);assert.ok((await page.locator('#notesImportStatus').innerText()).includes('Готово к сохранению: 2. Пропущено: 2'));
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('Первый перевод');replaceEditorRange(s,at,at,'Изменённый ');});
  const changed=await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));await page.locator('#notesImportApply').click();
  await page.waitForFunction(()=>document.querySelector('#notesImportStatus').textContent.includes('Добавлено ответов: 0'));
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),changed);assert.equal(await page.evaluate(()=>notebook.data.noteExternalAnswers['note:task'].length),1);
  await upload(later);assert.ok((await page.locator('#notesImportStatus').innerText()).includes('Готово к сохранению: 0'));
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('контекст изменились'));
  // Download fallback remains usable without the file picker; no API key required.
  await openList();await page.evaluate(()=>{window.showSaveFilePicker=undefined;localStorage.removeItem('vychitka-api-key');});
  await page.getByText('Экспорт и загрузка ответов…',{exact:true}).click();
  await page.getByRole('button',{name:'Передать в Claude…',exact:true}).click();await page.waitForSelector('[data-notes-export-ready=true]');
  const downloading=page.waitForEvent('download');await page.locator('#notesExportSave').click();const download=await downloading;
  const downloaded=await fs.readFile(await download.path(),'utf8');assert.ok(downloaded.includes('Изменённый Первый перевод'));assert.ok(download.suggestedFilename().endsWith('.md'));
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===editors[i])),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);assert.equal(await page.evaluate(()=>alignmentSlot('source').backdrop.textContent),ar);
  assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);
  console.log('PASS: scoped/filtered Markdown handoff, UTF-8 Arabic + fences, no keys, save cancel/download fallback, JSON preview/import, foreign/invalid/duplicate/stale guards, persisted external answers + original API answer, footnote draft, native editors and no network/book writes.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
