// Local in-memory files and intercepted model responses. No user's book or API is used.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
const texts={
 ar:'<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\nمَا الْمَعْنَى؟\n\n<!-- s003 -->\nثَالِثُ فِقْرَةٍ.',
 ru:'<!-- s001a -->\n## Заголовок\n\nПервая часть.\n\n<!-- s001b -->\nПродолжение.\n\nВторая пара. ==?Как перевести слово?==\n\n<!-- s003 -->\nТретья пара.',
 ar2:'نَصٌّ آخَرُ.',ru2:'Другой раздел. ==?Чужой вопрос=='
};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  async function fixture(data){
   await page.evaluate(async data=>{
    await notebookOpen('test',null,'section-review');window.files=new Map(Object.entries(data));window.writes=[];window.reads=[];
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>{reads.push(h);return files.get(h);},write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[
     {label:'390-395',title:'Тестовый раздел',srcHandle:'ar',trHandle:'ru',status:'verified'},
     {label:'other',title:'Другой раздел',srcHandle:'ar2',trHandle:'ru2'}];
    await openBlock(state.blocks[0]);window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   },data);
  }
  const counts=()=>page.evaluate(()=>{const c=reviewCatalogue();return [c.entries.length,c.pending.length];});
  const reset=async()=>{await page.locator('#normalWorkMenu > summary').click();await page.locator('#normalResetSection').click();};
  const close=()=>page.locator('#workbenchClose').click();
  const ready=()=>page.waitForSelector('[data-questions-ready=true]');
  const shot=async name=>{if(process.env.SECTION_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.SECTION_SCREENSHOT_DIR,name+'.png')});};
  await page.goto(url);await page.waitForSelector('.editor');await fixture(texts);
  await page.evaluate(()=>{
   window.plain=PAIR_ROLES.map(r=>alignmentSlot(r).editor.value);
   focusPick('translation',0);alignmentMode('focus');alignmentReview();
   for(const entry of reviewCatalogue().entries.slice(1))reviewSet(workPair(entry),true);
   // Old browser records are only migration input: a reset leaves them untouched.
   notebook.data.reviews[JSON.stringify(['390-395','','old source','old before'])]='old snapshot';
   notebook.data.reviews[JSON.stringify(['other','s001','',''])]='other snapshot';
   const p=workPair(reviewCatalogue().entries[0]);
   notebook.data.notes.push({id:'question-1',pair:p,text:'Как точнее передать первую фразу?',resolved:false});
   notebookPersist();reviewStateChanged();setReviewFilter(true);
   window.before=PAIR_ROLES.map(r=>alignmentSlot(r).editor.value);window.notesBefore=JSON.stringify(notebook.data.notes);
  });
  assert.deepEqual(await counts(),[3,0]);assert.equal(await page.locator('#focusComplete').isVisible(),true);
  assert.equal(await page.evaluate(()=>(before[1].match(/^<!-- vychitka-reviewed (?:s\d+ )?[a-f0-9]{16} -->$/gm)||[]).length),3);
  assert.equal(await page.evaluate(()=>before[1].includes('<!-- vychitka-reviewed s001 ')),true,'linked N:M pair keeps its ID');
  await reset();assert.deepEqual(await counts(),[3,3]);
  assert.equal(await page.locator('#focusComplete').isVisible(),false);
  assert.equal(await page.locator('.bd-reviewed').count(),0);
  assert.ok((await page.locator('#workbenchContent').innerText()).includes('Статус → На проверке'));
  assert.equal(await page.evaluate(()=>notebook.data.reviews[JSON.stringify(['390-395','','old source','old before'])]),'old snapshot');
  assert.equal(await page.evaluate(()=>notebook.data.reviews[JSON.stringify(['other','s001','',''])]),'other snapshot');
  assert.equal(await page.evaluate(()=>JSON.stringify(notebook.data.notes)===notesBefore),true);
  // Reset removes only the review lines: Arabic, anchors, headings and text are exact.
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===originalEditors[i]&&alignmentSlot(r).editor.value===plain[i]&&alignmentSlot(r).backdrop.textContent===plain[i])),true);
  assert.deepEqual(await page.evaluate(()=>writes),[]);
  await shot('section-reset');
  await page.getByRole('button',{name:'Отменить сброс',exact:true}).click();assert.deepEqual(await counts(),[3,0]);
  assert.equal(await page.evaluate(()=>reviewStripMarks(alignmentSlot('translation').editor.value)===plain[1]),true);
  await reset();
  // Undo must retain reviews made after the reset; text undo remains native.
  await page.evaluate(()=>{
   focusPick('translation',2);const s=alignmentSlot('translation');replaceEditorRange(s,s.editor.value.indexOf('Вторая пара.'),s.editor.value.indexOf('Вторая пара.'),'Правка. ');
   workReviewNext();window.newReview=alignmentSlot('translation').editor.value.match(/^<!-- vychitka-reviewed [a-f0-9]{16} -->$/m)[0];
  });
  await page.getByRole('button',{name:'Отменить сброс',exact:true}).click();
  assert.deepEqual(await counts(),[3,0],'unchanged pairs return, the edited pair keeps its new review');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value.includes(newReview)),true);
  await reset();await close();
  // Going back in native history past the text edit keeps the reset: old reviews do not return.
  // The pending filter is off here: a fully reviewed section would hide the editors.
  await page.evaluate(()=>{setReviewFilter(false);alignmentSlot('translation').editor.focus();});
  for(let i=0;i<12&&await page.evaluate(()=>alignmentSlot('translation').editor.value.includes('Правка.'));i++)await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value===plain[1]),true);
  assert.deepEqual(await counts(),[3,3],'undoing text must not restore old reviews');
  // Reset is available outside focus too, and the row filter immediately refreshes.
  await page.evaluate(()=>{alignmentMode('off');reviewSet(workPair(reviewCatalogue().entries[0]),true);});
  await page.locator('#chapterMenu > summary').click();await page.locator('#chapterUnreviewSection').click();
  await page.getByRole('button',{name:'К первому абзацу',exact:true}).click();
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),0);
  await page.evaluate(()=>alignmentMode('rows'));assert.equal(await page.locator('.pair-row').count(),3);
  // Reopen: only the book text counts. Valid-looking browser snapshots do not mark
  // pairs, and an old browser "unreviewed" record does not hide a review in the file.
  const reopened=await page.evaluate(()=>Object.fromEntries([...files].map(([k,v])=>[k,k==='ru'?plain[1]:v])));
  await page.reload();await page.waitForSelector('.editor');await fixture(reopened);
  await page.evaluate(()=>{for(const entry of reviewCatalogue().entries){const p=workPair(entry);notebook.data.reviews[workPairKey(p)]=workPairSnapshot(p);}reviewStateChanged();});
  assert.deepEqual(await counts(),[3,3]);
  await page.evaluate(()=>{focusPick('translation',0);alignmentMode('focus');workReviewNext();notebook.data.reviews[workPairKey(workPair(reviewCatalogue().entries[0]))]=false;reviewStateChanged();});
  assert.deepEqual(await counts(),[3,2],'a reset pair can be reviewed again; browser records do not override the book');
  // Scope the default questions button and AI to this section without reading other files.
  await page.evaluate(()=>{reads.length=0;localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');});
  await page.locator('#normalSectionQuestions').click();await ready();
  assert.equal(await page.locator('#workbenchTitle').innerText(),'Заметки раздела 390-395');
  assert.equal(await page.locator('.question-card').count(),2);
  assert.deepEqual(await page.evaluate(()=>reads),[]);
  await shot('section-questions');
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());
   await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Тестовый ответ.'}}]})});
  });
  await page.locator('#questionAIRun').click();
  await page.waitForFunction(()=>document.querySelector('#questionAIStatus').textContent.includes('Ответов получено: 2'));
  assert.equal(requests.length,2);
  assert.ok(requests.every(r=>r.messages[0].content.includes('390-395')&&!r.messages[0].content.includes('Чужой вопрос')));
  await page.getByRole('button',{name:'Обновить список',exact:true}).click();await ready();
  assert.equal(await page.locator('.question-card').count(),2);assert.equal(await page.locator('#questionAIRun').isDisabled(),true);
  await page.getByRole('button',{name:'Все заметки книги',exact:true}).click();await ready();
  assert.equal(await page.locator('#workbenchTitle').innerText(),'Заметки книги');assert.equal(await page.locator('.question-card').count(),3);
  await page.getByRole('button',{name:'Заметки этого раздела',exact:true}).click();await ready();
  await page.locator('.question-card').first().getByRole('button',{name:'Отметить решённой',exact:true}).click();await ready();
  assert.equal(await page.locator('.question-card').count(),2,'resolved notes remain in the full list');
  await page.locator('#noteQueuePending').check();await ready();
  assert.equal(await page.locator('.question-card').count(),1);assert.equal(await page.locator('#workbenchTitle').innerText(),'Заметки раздела 390-395');
  await close();
  // Other chapters can be unavailable without hiding or warning about this section's questions.
  await page.evaluate(()=>{state.fs.read=async h=>{if(h==='ar2')throw new Error('нет доступа');return files.get(h);};alignmentMode('off');});
  await page.locator('#chapterQuestions').click();await ready();
  assert.equal(await page.locator('.question-card').count(),1);assert.equal(await page.locator('#workbenchContent .work-warning').count(),0);
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
  console.log('PASS: reset removes all review lines (ordinal + N:M + ID), undo/new progress, book-only state after reopen, native text undo, intact Arabic and editors, per-section persistence, pending filter, scoped questions + AI + refresh/resolution, full-book access.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
