// General comments, required tasks and AI footnote drafts; no user books or paid requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.';
const ru='<!-- s001 -->\nПервый перевод.\n\n<!-- s002 -->\nВторой перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(id){
   await page.evaluate(async({id,ar,ru})=>{
    await notebookOpen('test',null,'general-notes-'+id);window.writes=[];window.files=new Map([['ar',ar],['ru','---\nstatus: draft\ncustom: сохранить\n---\n\n'+ru]]);
    state.mode='folder';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'390-395',title:'Заметки к переводу',status:'draft',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);alignmentMode('off');normalOpenEntry(reviewCatalogue().entries[0]);
    window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   },{id,ar,ru});
  }
  const ready=()=>page.waitForSelector('[data-questions-ready=true]'),close=()=>page.locator('#workbenchClose').click();
  const stateNotes=()=>page.evaluate(()=>({total:reviewCatalogue().notes.length,pending:reviewCatalogue().questions.length}));
  const shot=async name=>{if(process.env.NOTES_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NOTES_SCREENSHOT_DIR,name+'.png')});};
  // The sharh template is an editable assignment for a terminal assistant, saved with the pair.
  await fixture('sharh');await page.locator('#normalQuestion').click();
  const template=page.locator('#noteSharhTask');
  assert.ok(await template.isVisible());await template.click();
  const assignment=await page.locator('#pairQuestionText').inputValue();
  assert.match(assignment,/summary\//);assert.match(assignment,/статуса раздела/);
  assert.ok(await page.locator('#noteRequiresResolution').isChecked());
  assert.ok(await template.isHidden());
  const sharhNote=await page.evaluate(()=>JSON.parse(notesFileDocument(notesFileLocal())).notes[0]);
  assert.equal(sharhNote.text,assignment);assert.equal(sharhNote.pair.id,'s001');
  assert.equal(sharhNote.requiresResolution,true);
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),[ar,ru]);
  await close();
  await fixture('statuses');await page.locator('#normalQuestion').click();
  assert.equal(await page.locator('#workbenchTitle').innerText(),'Заметка к абзацу');
  assert.equal(await page.locator('#noteRequiresResolution').isChecked(),false);
  await page.locator('#pairQuestionText').fill('Комментарий: сохранить эту формулировку при дальнейшей работе.');await shot('note-editor');await close();
  assert.deepEqual(await stateNotes(),{total:1,pending:0});assert.equal(await page.locator('.bd-annotation').count(),2);
  assert.equal(await page.locator('#normalQuestions.is-informational').count(),1);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').backdrop.textContent),ar);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),ru);
  assert.deepEqual(await page.evaluate(()=>writes),[]);
  await page.evaluate(()=>setStatus('verified'));assert.equal(await page.evaluate(()=>state.current.status),'verified','ordinary comments do not block document verification');
  await page.evaluate(()=>setStatus('draft'));await page.locator('#normalQuestion').click();await page.locator('#noteRequiresResolution').check();await close();
  assert.deepEqual(await stateNotes(),{total:1,pending:1});assert.equal(await page.locator('.bd-question').count(),2);
  const written=await page.evaluate(()=>writes.length);await page.evaluate(()=>setStatus('verified'));
  assert.equal(await page.evaluate(()=>state.current.status),'draft');assert.equal(await page.evaluate(()=>writes.length),written);
  await page.evaluate(()=>reviewSet(workPair(),true));assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),true,'the paragraph can still be confirmed');
  await page.locator('#normalQuestion').click();await page.locator('#noteResolve').click();assert.deepEqual(await stateNotes(),{total:1,pending:0});
  await page.locator('#normalSectionQuestions').click();await ready();assert.equal(await page.locator('.question-card').count(),1);
  assert.ok((await page.locator('.question-card').innerText()).includes('✓ Решено'));
  await page.locator('#noteQueuePending').check();await ready();assert.equal(await page.locator('.question-card').count(),0);
  await page.locator('#noteQueuePending').uncheck();await ready();await page.getByRole('button',{name:'Вернуть к решению',exact:true}).click();await ready();
  assert.deepEqual(await stateNotes(),{total:1,pending:1});await close();
  await page.locator('#normalQuestion').click();await page.locator('#noteAddAnother').click();
  assert.equal(await page.locator('#noteRequiresResolution').isChecked(),false);await page.locator('#pairQuestionText').fill('Памятка: сопоставить формулировку со следующей главой.');await close();
  assert.deepEqual(await stateNotes(),{total:2,pending:1});
  await page.locator('#normalSectionQuestions').click();await ready();assert.equal(await page.locator('.question-card').count(),2);await shot('notes-list');
  await page.locator('#noteQueuePending').check();await ready();assert.equal(await page.locator('.question-card').count(),1);await close();
  await page.evaluate(()=>{const n=notebook.data.notes.find(n=>n.requiresResolution===false);showNoteEditor(n.pair,n);});
  await page.locator('#noteEditorAI').click();await ready();assert.equal(await page.locator('#noteQueuePending').isChecked(),false);
  assert.ok((await page.locator('.question-card').innerText()).includes('Памятка'));assert.equal(requests.length,0);await close();
  // Old questions retain their default required status, IDs and cached answers after reload.
  await fixture('legacy');await page.evaluate(()=>{
   const pair=workPair();notebook.data.notes.push({id:'old-open',pair,text:'Старый вопрос',resolved:false},{id:'old-done',pair,text:'Решённый вопрос',resolved:true});
   reviewStateChanged();const q=reviewCatalogue().notes.find(q=>q.noteId==='old-open');
   notebook.data.questionAnswers={[q.key]:{text:'Сохранённый старый ответ',model:'test/model',fingerprint:questionFingerprint(q),at:1}};notebookPersist();
  });
  await page.reload();await page.waitForSelector('.editor');await fixture('legacy');
  assert.deepEqual(await stateNotes(),{total:2,pending:1});assert.equal(await page.evaluate(()=>Object.hasOwn(notebook.data.notes[0],'requiresResolution')),false);
  await page.locator('#normalSectionQuestions').click();await ready();assert.ok((await page.locator('#workbenchContent').innerText()).includes('Сохранённый старый ответ'));
  assert.equal(await page.locator('.question-card').count(),2);await close();
  // A note can be an AI instruction for a footnote. Opening its editor sends nothing.
  await fixture('ai');await page.locator('#normalQuestion').click();
  await page.locator('#pairQuestionText').fill('Напиши краткую сноску о значении слова التَّوْحِيدُ в этом абзаце.');await page.locator('#noteRequiresResolution').check();
  await page.evaluate(()=>localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test'));
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Проект сноски: Пояснение термина.\nЗамечание редактору: проверьте формулировку. <script>window.injected=true</script>'}}]})});
  });
  await page.locator('#noteEditorAI').click();await ready();assert.equal(requests.length,0);
  const before=await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
  await page.locator('#questionAIRun').click();await page.waitForFunction(()=>workRequest===null&&document.querySelector('#questionAIStatus').textContent.includes('Ответов получено: 1'));
  assert.equal(requests.length,1);assert.ok(requests[0].messages[0].content.includes('Напиши краткую сноску'));
  assert.ok(requests[0].messages[0].content.includes('готовый проект текста сноски'));assert.equal(await page.evaluate(()=>window.injected),undefined);
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),before);assert.deepEqual(await stateNotes(),{total:1,pending:1});
  await close();await page.locator('#normalQuestions').click();await ready();assert.equal(await page.locator('#questionAIRun').isDisabled(),true);
  await page.getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).click();await page.waitForSelector('#noteFootnoteDraft');
  await page.locator('#noteFootnoteDraft').fill('Пояснение термина التَّوْحِيدُ.\n\nВторой абзац сноски.');await close();
  await page.locator('#normalQuestions').click();await ready();await page.getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).click();
  assert.equal(await page.locator('#noteFootnoteDraft').inputValue(),'Пояснение термина التَّوْحِيدُ.\n\nВторой абзац сноски.');await shot('note-footnote-draft');
  await page.locator('#noteFootnoteInsert').click();await page.waitForSelector('#nearFootnoteText');
  assert.equal(await page.evaluate(()=>nearbyFootnoteDefs(alignmentSlot('translation').editor.value)[0].body),'Пояснение термина التَّوْحِيدُ.\n\nВторой абзац сноски.');
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('Первый перевод.[^1]'));
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].resolved),false);
  await page.locator('#rail-tab-actions').click();await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),before);
  // A later source edit cannot be overwritten by the old AI draft.
  await page.locator('#normalQuestions').click();await ready();await page.getByRole('button',{name:'Подготовить сноску из ответа…',exact:true}).click();
  await page.evaluate(()=>{const s=alignmentSlot('source'),at=s.editor.value.indexOf('أَصْلٌ');replaceEditorRange(s,at,at,'نَصٌّ ');});
  const changed=await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));await page.locator('#noteFootnoteInsert').click();
  assert.ok((await page.locator('#noteFootnoteStatus').innerText()).includes('Сноска не вставлена'));
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),changed);
  assert.equal(requests.length,1);assert.deepEqual(await page.evaluate(()=>writes),[]);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===originalEditors[i])),true);assert.deepEqual(errors,[]);
  console.log('PASS: general/required/resolved/multiple notes, exact document guards, neutral badges, filters + individual AI, old data/answer persistence, explicit AI footnote draft/apply/undo/stale guard, unchanged Arabic/editors and no implicit requests.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
