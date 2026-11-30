// Section progress uses isolated in-memory books; no user files or online requests.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=['أَوَّلُ فِقْرَةٍ.','ثَانِي فِقْرَةٍ.','ثَالِثُ فِقْرَةٍ.','رَابِعُ فِقْرَةٍ.','خَامِسُ فِقْرَةٍ.'].join('\n\n');
const translation='## Заголовок\n\nПервый перевод.\n\nВторой перевод.\n\nТретий перевод.\n\nЧетвёртый перевод.\n\nПятый перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route(/^https?:/,route=>{requests.push(route.request().url());return route.abort();});
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  await page.evaluate(()=>window.testWrites=[]);
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const bar=page.locator('#sectionReviewProgress'),remaining=page.locator('#sectionReviewRemaining'),notes=page.locator('#sectionReviewNotes');
  const shot=async name=>{if(process.env.PROGRESS_SCREENSHOT_DIR){fs.mkdirSync(process.env.PROGRESS_SCREENSHOT_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.PROGRESS_SCREENSHOT_DIR,name+'.png')});}};
  async function fixture(id,ar=source,ru=translation){
   await page.evaluate(async({id,ar,ru})=>{
    closeWorkbench();alignmentMode('off');await notebookOpen('test',null,'section-progress-'+id);
    const files=new Map([['ar',ar],['ru',ru]]);
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{testWrites.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'chapter',title:'Прогресс раздела',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);alignmentMode('off');refreshNormalWork();
   },{id,ar,ru});await settle();
  }
  const pick=async index=>{await page.evaluate(i=>normalOpenEntry(reviewCatalogue().entries[i]),index);await settle();};
  async function expectProgress(done,total){
   assert.equal(await bar.isVisible(),true);
   assert.equal(await page.locator('#sectionReviewLabel').innerText(),total?`Проверено ${done} из ${total}`:'Нет пар для проверки');
   assert.equal(await remaining.innerText(),`· осталось ${total-done}`);
   assert.equal(await remaining.isDisabled(),done===total);
   assert.equal(await page.locator('#sectionReviewTrack').getAttribute('aria-valuemax'),String(Math.max(1,total)));
   assert.equal(await page.locator('#sectionReviewTrack').getAttribute('aria-valuenow'),String(done));
   const fill=await page.locator('#sectionReviewFill').evaluate(e=>parseFloat(e.style.width));
   assert.ok(Math.abs(fill-(total?done/total*100:0))<.001,`fill=${fill}, expected ${done}/${total}`);
  }
  await fixture('ordinary');await expectProgress(0,5);assert.equal(await notes.isVisible(),false);
  // Review in ordinary mode, then jump from the end to the first skipped pair.
  for(const i of [0,2]){await pick(i);await page.locator('#normalReview').click();}
  await expectProgress(2,5);await pick(4);await remaining.click();
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  assert.equal(await page.evaluate(()=>alignment.mode),null);
  await page.locator('#actionRailClose').click();assert.equal(await page.locator('#actionRail').isVisible(),false);
  await expectProgress(2,5);await shot('normal-rail-collapsed');
  // Filtering changes the queue, not the denominator; focus keeps the same jump behavior.
  await page.evaluate(()=>setReviewFilter(true));await expectProgress(2,5);
  await page.evaluate(()=>{focusPick('translation',4);alignmentMode('focus');focusEditor();});await settle();
  await expectProgress(2,5);await remaining.click();
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  assert.equal(await page.locator('#actionRail').isVisible(),false);
  await shot('focus-rail-collapsed');
  for(let i=0;i<3;i++)await page.locator('#focusReview').click();
  await expectProgress(5,5);assert.equal(await page.locator('#focusComplete').isVisible(),true);
  // Ordinary notes do not block completion; required notes have an independent clickable badge.
  await page.evaluate(()=>showPairQuestion());await page.locator('#pairQuestionText').fill('Комментарий для дальнейшей работы.');
  await expectProgress(5,5);assert.equal(await notes.isVisible(),false);
  await page.locator('#noteRequiresResolution').check();await page.locator('#workbenchClose').click();
  await expectProgress(5,5);assert.equal(await notes.innerText(),'Требуют решения: 1');
  await shot('complete-with-required-note');await notes.click();
  await page.waitForSelector('[data-questions-ready=true]');assert.equal(await page.locator('.question-card').count(),1);
  assert.match(await page.locator('.question-card').innerText(),/Комментарий для дальнейшей работы/);
  await page.locator('.question-card').getByRole('button',{name:'Отметить решённой',exact:true}).click();
  await page.locator('#workbenchClose').click();await expectProgress(5,5);assert.equal(await notes.isVisible(),false);
  // Native edits invalidate the reviewed pair immediately, and undo restores progress.
  await page.evaluate(()=>{setReviewFilter(false);alignmentMode('off');const e=alignmentSlot('translation').editor,at=e.value.indexOf('Третий');e.focus();e.setSelectionRange(at,at);});
  await page.keyboard.insertText('Правка. ');await expectProgress(4,5);
  await page.keyboard.press('Control+z');await expectProgress(5,5);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),source);
  assert.equal(await page.evaluate(()=>reviewStripMarks(alignmentSlot('translation').editor.value)),translation);
  // N:M is one review unit despite containing multiple translation paragraphs.
  await fixture('grouped','<!-- s001 -->\nأَوَّلٌ.\n\n<!-- s002 -->\nثَانٍ.',
   '<!-- s001a -->\n## Тема\n\nПервая часть.\n\n<!-- s001b -->\nПродолжение.\n\n<!-- s002 -->\nВторая пара.');
  await expectProgress(0,2);await pick(0);await page.locator('#normalReview').click();await expectProgress(1,2);
  await remaining.click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),2);
  // Missing correspondence remains pending, even after every available pair was reviewed.
  await fixture('unmatched','<!-- s001 -->\nأَوَّلٌ.\n\n<!-- s002 -->\nثَانٍ.','<!-- s001 -->\nПервый.');
  await pick(0);await page.locator('#normalReview').click();await expectProgress(1,2);
  await page.evaluate(()=>alignmentMode('focus'));await remaining.click();
  assert.equal(await page.evaluate(()=>alignment.picks.source.from),1);
  assert.equal(await page.locator('#focusReview').isDisabled(),true);await expectProgress(1,2);
  // Empty and unsupported views cannot show a stale completion from the preceding section.
  await fixture('empty','','');await expectProgress(0,0);
  await fixture('modes');await expectProgress(0,5);
  for(const mode of ['match','rows']){await page.evaluate(m=>alignmentMode(m),mode);assert.equal(await bar.isVisible(),false);}
  await page.evaluate(()=>alignmentMode('off'));await expectProgress(0,5);
  await page.evaluate(()=>{state.current=null;refreshNormalWork();});assert.equal(await bar.isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>testWrites),[]);assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('PASS: section progress in ordinary/focus modes with collapsed rail; first-pending navigation preserves mode; fixed filter denominator; complete state and independent required/resolved/ordinary notes; edit/undo; N:M and unmatched pairs; empty and hidden modes; Arabic intact; no writes or network.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
