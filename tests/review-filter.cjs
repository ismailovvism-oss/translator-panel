// Isolated local browser. No user documents or network/API requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source=['أَوَّلُ فِقْرَةٍ.','ثَانِي فِقْرَةٍ.','ثَالِثُ فِقْرَةٍ.','رَابِعُ فِقْرَةٍ.','خَامِسُ فِقْرَةٍ.'].join('\n\n');
const translation='## Заголовок\n\nПервый перевод.\n\nВторой перевод.\n\nТретий перевод.\n\nЧетвёртый перевод.\n\nПятый перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  const shot=async name=>{if(process.env.REVIEW_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.REVIEW_SCREENSHOT_DIR,name+'.png')});};
  async function fixture(id,ar=source,ru=translation){
   await page.evaluate(async({id,ar,ru})=>{
    await notebookOpen('test',null,id);
    // Reopening a workspace must reuse its saved files, just like a real folder.
    const workspaces=window.reviewFilterFiles||=new Map();
    if(!workspaces.has(id))workspaces.set(id,new Map([['ar',ar],['ru',ru]]));
    const files=workspaces.get(id);
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'chapter',title:'Тестовый раздел',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);window.originalEditor=alignmentSlot('translation').editor;
   },{id,ar,ru});
  }
  const pick=async index=>page.evaluate(i=>{focusPick('translation',i);alignmentMode('focus');focusEditor();},index);
  const counts=()=>page.evaluate(()=>{const c=reviewCatalogue();return {total:c.entries.length,remaining:c.pending.length};});
  const current=()=>page.evaluate(()=>alignment.picks.translation?.from);
  await fixture('review-filter');
  for(const index of [0,2,4]){await pick(index);await page.locator('#focusReview').click();}
  assert.deepEqual(await counts(),{total:5,remaining:2});
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),source);
  // Each review is one service line before its paragraph; the paragraph texts are unchanged.
  assert.equal(await page.evaluate(()=>reviewStripMarks(alignmentSlot('translation').editor.value)),translation);
  assert.equal(await page.evaluate(()=>(alignmentSlot('translation').editor.value.match(/^<!-- vychitka-reviewed [a-f0-9]{16} -->$/gm)||[]).length),3);
  assert.equal(await page.locator('[data-role="source"] .bd-reviewed').count(),3);
  assert.equal(await page.locator('[data-role="translation"] .bd-reviewed').count(),3);
  // Backdrop decoration cannot add text nodes or move textarea offsets/Arabic marks.
  assert.equal(await page.evaluate(()=>alignmentSlot('source').backdrop.textContent),source);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').backdrop.textContent===alignmentSlot('translation').editor.value),true);
  await page.evaluate(()=>alignmentMode('off'));
  await shot('reviewed-paragraphs');
  await page.locator('#alignmentBtn').click();await page.locator('[data-pair-mode=rows]').click();
  assert.equal(await page.locator('.pair-row.is-reviewed').count(),3);
  assert.equal(await page.locator('.pair-row').count(),5);
  await shot('reviewed-rows');
  await page.locator('#rowPendingFilter').click();
  assert.equal(await page.locator('.pair-row').count(),2);
  assert.deepEqual(await page.locator('.pair-row').evaluateAll(es=>es.map(e=>Number(e.dataset.reviewIndex))),[1,3]);
  await shot('pending-rows');
  await page.locator('.pair-row').last().getByRole('button',{name:'Открыть в фокусе'}).click();
  assert.equal(await current(),3);
  assert.equal(await page.locator('#focusPendingFilter').getAttribute('aria-pressed'),'true');
  await page.locator('#focusPrev').click();assert.equal(await current(),1);
  await page.keyboard.press('Alt+ArrowDown');assert.equal(await current(),3);
  assert.equal(await page.locator('#focusNext').isDisabled(),true);
  await shot('pending-focus');
  // Reviewing the last item in document order wraps to an earlier skipped paragraph.
  await page.locator('#focusReview').click();assert.equal(await current(),1);
  assert.deepEqual(await counts(),{total:5,remaining:1});
  await page.locator('#focusReview').click();
  assert.deepEqual(await counts(),{total:5,remaining:0});
  assert.equal(await page.locator('#focusComplete').isVisible(),true);
  assert.equal(await page.locator('#panes').isVisible(),false);
  await shot('review-complete');
  await page.locator('#focusComplete').getByRole('button',{name:'Показать все'}).click();
  assert.equal(await page.locator('#panes').isVisible(),true);
  assert.equal(await page.locator('#focusReviewState').innerText(),'✓ Проверено');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===originalEditor),true);
  // Accidental completion can be reversed, including with an active queue.
  await page.locator('#normalUnreview').click();
  assert.equal(await page.locator('#focusReviewState').innerText(),'Не проверено');
  assert.deepEqual(await counts(),{total:5,remaining:1});
  await page.locator('#focusReview').click();
  // Ordinary-mode edits invalidate both sides' marks immediately. Native undo restores them.
  await page.evaluate(()=>{alignmentMode('off');const s=alignmentSlot('translation'),i=s.editor.value.indexOf('Третий');s.editor.focus();s.editor.setSelectionRange(i,i);});
  await page.keyboard.insertText('Правка. ');
  assert.deepEqual(await counts(),{total:5,remaining:1});
  assert.equal(await page.locator('[data-role="source"] .bd-reviewed').count(),4);
  assert.equal(await page.locator('[data-role="translation"] .bd-reviewed').count(),4);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await counts(),{total:5,remaining:0});
  assert.equal(await page.locator('[data-role="source"] .bd-reviewed').count(),5);
  assert.equal(await page.evaluate(()=>reviewStripMarks(alignmentSlot('translation').editor.value)),translation);
  // Questions have their own queue and do not invalidate a reviewed paragraph.
  await pick(2);await page.evaluate(()=>showPairQuestion());await page.locator('#pairQuestionText').fill('Уточнить смысл.');await page.locator('#noteRequiresResolution').check();
  assert.deepEqual(await counts(),{total:5,remaining:0});
  await page.locator('#workbenchClose').click();await page.locator('#normalPending').click();
  assert.equal(await current(),2);
  assert.equal(await page.locator('#focusComplete').isVisible(),true);
  assert.equal(await page.evaluate(()=>notebook.data.notes.filter(n=>!n.resolved).length),1);
  await page.evaluate(()=>showPairQuestion());await page.locator('#workbenchContent').getByRole('button',{name:'Отметить решённой'}).click();
  assert.equal(await page.locator('#focusComplete').isVisible(),true);
  // Filter is remembered per workspace; all-complete state also works after reopening.
  // Save explicitly so this checks persistence on disk, independent of the autosave timer.
  await page.evaluate(()=>saveAll());
  assert.equal(await page.evaluate(()=>slotDirty(alignmentSlot('translation'))),false);
  assert.equal(await page.evaluate(()=>(reviewFilterFiles.get('review-filter').get('ru').match(/^<!-- vychitka-reviewed [a-f0-9]{16} -->$/gm)||[]).length),5);
  await fixture('other-workspace');assert.equal(await page.evaluate(()=>reviewView.onlyPending),false);
  await fixture('review-filter');assert.equal(await page.evaluate(()=>reviewView.onlyPending),true);
  assert.deepEqual(await counts(),{total:5,remaining:0});
  await page.locator('#focusBtn').click();assert.equal(await page.locator('#focusComplete').isVisible(),true);
  await page.locator('#focusComplete').getByRole('button',{name:'Показать все'}).click();
  // Old file markers and N:M groups use the same status/filter as ordinal pairs.
  await fixture('anchored','<!-- s001 -->\n'+source.split('\n\n')[0]+'\n\n<!-- s002 -->\n'+source.split('\n\n')[1],
   '<!-- s001a -->\n## Тема\n\nПервая часть.\n\n<!-- s001b -->\nПродолжение.\n\n<!-- s002 -->\nВторая пара.');
  await pick(0);await page.evaluate(()=>alignmentReview());await pick(0);
  assert.equal(await page.locator('#focusReviewState').innerText(),'✓ Проверено');
  assert.deepEqual(await counts(),{total:2,remaining:1});
  assert.equal(await page.locator('[data-role="translation"] .bd-reviewed').count(),2);
  await page.evaluate(()=>workUnreview());assert.deepEqual(await counts(),{total:2,remaining:2});
  await page.evaluate(()=>alignmentReview());assert.deepEqual(await counts(),{total:2,remaining:1});
  await page.locator('#normalPending').click();assert.equal(await current(),2);
  // Missing/ambiguous correspondence must remain visible, never marked as completed.
  await fixture('missing','<!-- s001 -->\nأَوَّلٌ.\n\n<!-- s002 -->\nثَانٍ.','<!-- s001 -->\nПервый.');
  await pick(0);await page.locator('#focusReview').click();await page.locator('#normalPending').click();
  assert.deepEqual(await counts(),{total:2,remaining:1});
  assert.equal(await page.evaluate(()=>alignment.picks.source?.from),1);
  assert.equal(await page.locator('#focusReview').isDisabled(),true);
  assert.equal(await page.locator('#focusComplete').isVisible(),false);
  // Desktop and mobile controls fit; green source decoration keeps connected Arabic text.
  await fixture('visual');await pick(0);await page.locator('#focusReview').click();await pick(0);
  await shot('reviewed-focus');
  for(const width of [1100,390]){
   await page.setViewportSize({width,height:844});
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.ok(await page.locator('#focusPendingFilter').isVisible());
   assert.ok(await page.locator('[data-role="translation"] .editor').isVisible());
   if(width===390)await shot('reviewed-focus-mobile');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: visible review marks + exact backdrop text, row filter + original numbering, pending navigation + wrap, completion screen, unreview, edit/undo invalidation on both sides, independent question queue, per-book filter persistence, legacy markers + N:M, missing pairs, desktop/mobile.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
