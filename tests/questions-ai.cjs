// Isolated in-memory books; every model call is intercepted, no paid API use.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  await page.evaluate(async()=>{
   await notebookOpen('test',null,'visible-questions');
   window.files=new Map([
    ['ar','<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nمَا الْمَعْنَى؟ ==?مَعْنَى الْكَلِمَةِ؟=='],
    ['ru','---\nstatus: draft\n---\n\n<!-- s001 -->\nЕдинобожие — основа.\n\n<!-- s002 -->\nЧто означает это слово?'],
    ['ar2','نَصٌّ آخَرُ.'],['ru2','---\nstatus: draft\n---\n\nДругой текст. ==?Уточнить перевод==']]);
   state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};state.mode='folder';
   state.layout=[{role:'source'},{role:'translation'}];state.blocks=[
    {label:'test',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'},
    {label:'other',title:'Другой раздел',status:'draft',srcHandle:'ar2',trHandle:'ru2'}];
   await openBlock(state.blocks[0]);focusPick('translation',0);alignmentMode('focus');
   const p=workPair();notebook.data.notes.push({id:'n1',pair:p,text:'Как лучше передать «основа»?',resolved:false});
   reviewSet(p,true);notebookPersist();
   window.sourceBefore=alignmentSlot('source').editor.value;window.translationBefore=alignmentSlot('translation').editor.value;
   window.originalEditor=alignmentSlot('translation').editor;
   localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');
  });
  assert.equal(await page.locator('#focusQuestionBadge').count(),1);
  assert.equal(await page.locator('.bd-reviewed.bd-question').count(),2);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').backdrop.textContent),await page.evaluate(()=>translationBefore));
  if(process.env.QUESTION_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.QUESTION_SCREENSHOT_DIR,'question-focus.png')});
  await page.locator('#focusQuestionBadge').click();
  await page.waitForSelector('[data-questions-ready=true]');
  assert.equal(await page.locator('.question-card').count(),1);
  await page.getByRole('button',{name:'Все заметки книги',exact:true}).click();
  await page.waitForSelector('[data-questions-ready=true]');
  assert.equal(await page.locator('.question-card').count(),3);
  assert.equal(requests.length,0);
  let fail=true,hold=false,release;
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());
   if(hold){await new Promise(resolve=>release=resolve);hold=false;}
   if(fail&&requests.length===2){await route.fulfill({status:503,contentType:'application/json',body:'{"error":{"message":"test unavailable"}}'});return;}
   await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Объяснение слова. التَّوْحِيدُ\n<script>window.injected=true</script>'}}]})});
  });
  await page.locator('#questionAIRun').click();
  await page.waitForFunction(()=>document.querySelector('#questionAIStatus').textContent.includes('Ответов сохранено: 1'));
  assert.equal(await page.evaluate(()=>Object.keys(notebook.data.questionAnswers).length),1);
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].resolved),false);
  assert.ok(requests[0].messages[0].content.includes('التَّوْحِيدُ أَصْلٌ.'));
  assert.ok(requests[0].messages[0].content.includes('Что означает это слово?'));
  fail=false;
  await page.locator('#questionAIRun').click();
  await page.waitForFunction(()=>document.querySelector('#questionAIStatus').textContent.includes('Ответов получено: 2'));
  assert.equal(requests.length,4,'resume requests remaining questions only');
  assert.equal(await page.evaluate(()=>window.injected),undefined);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value===sourceBefore&&alignmentSlot('translation').editor.value===translationBefore),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===originalEditor),true);
  assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),true);
  assert.equal(await page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem(notebookKey())).questionAnswers).length),3);
  if(process.env.QUESTION_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.QUESTION_SCREENSHOT_DIR,'question-answers.png')});
  await page.locator('#workbenchClose').click();await page.locator('#normalSectionQuestions').click();
  await page.getByRole('button',{name:'Все заметки книги',exact:true}).click();
  await page.waitForSelector('[data-questions-ready=true]');assert.equal(await page.locator('#questionAIRun').isDisabled(),true);
  // Stale editor content must not be sent by an old panel.
  await page.locator('#questionModel').fill('test/new-model');
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('Единобожие');replaceEditorRange(s,at,at,'Новое слово. ');});
  await page.locator('#questionAIRun').click();
  await page.waitForFunction(()=>document.querySelector('#questionAIStatus').textContent.includes('Нажмите «Обновить список»'));
  assert.equal(requests.length,4);
  await page.getByRole('button',{name:'Обновить список',exact:true}).click();await page.waitForSelector('[data-questions-ready=true]');
  assert.ok((await page.locator('.question-card').first().textContent()).includes('нужен новый разбор'));
  // Cancel leaves completed answers intact and never adds a late response.
  hold=true;await page.locator('#questionModel').fill('test/cancel');await page.locator('#questionAIRun').click();
  await page.waitForFunction(()=>document.querySelector('#questionAIStatus').textContent.startsWith('Разбираю'));
  while(!release)await new Promise(r=>setTimeout(r,20));
  await page.locator('#questionAICancel').click();release();
  await page.evaluate(()=>new Promise(r=>setTimeout(r,50)));
  assert.equal(await page.evaluate(()=>Object.values(notebook.data.questionAnswers).some(a=>a.model==='test/cancel')),false);
  // Questions remain accessible after every pair is green and pending view is empty.
  await page.locator('#workbenchClose').click();await page.evaluate(()=>{
   for(const entry of reviewCatalogue().entries){const p=workPair(entry);if(p)reviewSet(p,true);}
   reviewStateChanged();setReviewFilter(true);
  });
  assert.equal(await page.locator('#focusComplete').isVisible(),true);
  await page.locator('#normalSectionQuestions').click();await page.waitForSelector('[data-questions-ready=true]');
  await page.getByRole('button',{name:'Все заметки книги',exact:true}).click();await page.waitForSelector('[data-questions-ready=true]');
  await page.locator('.question-card').first().getByRole('button',{name:'Отметить решённой',exact:true}).click();
  await page.waitForSelector('[data-questions-ready=true]');assert.equal(await page.locator('.question-card').count(),3);
  await page.locator('#noteQueuePending').check();
  await page.waitForSelector('[data-questions-ready=true]');assert.equal(await page.locator('.question-card').count(),2);
  await page.locator('#workbenchClose').click();
  assert.equal(await page.locator('#focusQuestionBadge.is-informational').count(),1);
  // Unreadable sections and conflicting drafts are reported instead of silently ignored.
  await page.evaluate(()=>{state.fs.read=async h=>{if(h==='ar2')throw new Error('нет доступа');return files.get(h);};});
  await page.locator('#normalSectionQuestions').click();await page.waitForSelector('[data-questions-ready=true]');
  await page.getByRole('button',{name:'Все заметки книги',exact:true}).click();await page.waitForSelector('[data-questions-ready=true]');
  assert.ok((await page.locator('#workbenchContent').textContent()).includes('Список может быть неполным'));
  assert.deepEqual(errors,[]);
  console.log('PASS: visible independent question badges; book-wide notes and inline markers; fresh context; batch resume/cancel; retained escaped answers; no automatic edits/resolution; stale guard; unreadable chapters.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
