// Isolated browser and in-memory files. No user books, saves, or API calls.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- s001 -->\nأَوَّلٌ.\n\nحُرٌّ أَوَّلٌ.\n\n<!-- s003a -->\nثَالِثٌ.\n\n<!-- s003b -->\nتَتِمَّةٌ.\n\nحُرٌّ ثَانٍ.\n\n<!-- s005 -->\nخَامِسٌ.\n\n<!-- s900 -->\nبِلَا تَرْجَمَةٍ.';
const ru='<!-- s001a -->\n## Заголовок\n\nПервый.\n\n<!-- s001b -->\nПродолжение.\n\nПервый свободный.\n\n<!-- s003 -->\nТретий.\n\nВторой свободный.\n\n<!-- s005 -->\nПятый.\n\nБез оригинала.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  async function fixture(id,source=ar,translation=ru){
   await page.evaluate(async({id,source,translation})=>{
    await notebookOpen('test',null,id);aiPairProposal=null;window.writes=0;
    window.files=new Map([['ar',source],['ru',translation]]);
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes++;files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'chapter',title:'Сверка',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);window.editors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);alignmentMode('match');
   },{id,source,translation});
  }
  const picks=()=>page.evaluate(()=>alignment.picks);
  const sameText=async(source=ar,translation=ru)=>{
   assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),[source,translation]);
   assert.ok(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===editors[i])));
   assert.equal(await page.evaluate(()=>writes),0);
  };
  await fixture('links');
  // A reviewed ordinal pair still needs an explicit link. Completion is not inferred from green.
  await page.evaluate(()=>{const p=workPair({source:{from:1,to:1},translation:{from:2,to:2}});reviewSet(p,true);});
  const reviewedRu=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.equal(await page.evaluate(t=>reviewStripMarks(t),reviewedRu),ru);
  assert.equal(await page.evaluate(()=>reviewCatalogue().unlinked.length),4);
  await page.locator('#pairFirstUnlinked').click();assert.deepEqual(await picks(),{source:{from:1,to:1},translation:{from:2,to:2}});
  assert.equal(await page.evaluate(()=>alignment.picking),true);
  await page.locator('#pairMenu > summary').click();await page.locator('#pairLastLinked').click();
  assert.deepEqual(await picks(),{source:{from:5,to:5},translation:{from:5,to:5}});assert.equal(await page.evaluate(()=>alignment.picking),false);
  await page.locator('#pairMenu > summary').click();await page.locator('#pairShowUnlinked').click();
  assert.equal(await page.evaluate(()=>alignment.mode),'rows');
  assert.deepEqual(await page.locator('.pair-row[data-review-index]').evaluateAll(es=>es.map(e=>+e.dataset.reviewIndex)),[1,3,5,6]);
  assert.equal(await page.locator('.pair-row.is-reviewed').count(),1);
  assert.equal(await page.locator('#rowUnlinkedFilter').getAttribute('aria-pressed'),'true');
  // Only-unreviewed and only-unlinked views cannot accidentally intersect and hide remaining work.
  await page.locator('#rowPendingFilter').click();assert.equal(await page.locator('#rowUnlinkedFilter').getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('.pair-row.is-reviewed').count(),0);
  await page.locator('#rowUnlinkedFilter').click();assert.equal(await page.locator('#rowPendingFilter').getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('.pair-row.is-reviewed').count(),1);assert.equal(await page.evaluate(()=>reviewView.onlyPending),true);
  // A missing side stays empty when navigating to it; never substitute paragraph 1.
  await page.locator('[data-review-index="5"]').getByRole('button',{name:'Сопоставить',exact:true}).click();
  assert.deepEqual(await picks(),{source:{from:6,to:6},translation:null});
  assert.equal(await page.locator('#pairPin').isDisabled(),true);
  await sameText(ar,reviewedRu);
  await page.locator('#pairFirstUnlinked').click();await page.locator('#pairPin').click();
  // After a link, first-unlinked finds the next gap, even when linked pairs occur farther down.
  await page.locator('#pairFirstUnlinked').click();assert.deepEqual(await picks(),{source:{from:4,to:4},translation:{from:4,to:4}});
  await page.locator('[data-pair-mode=rows]').click();assert.equal(await page.locator('.pair-row[data-review-index]').count(),3);
  await page.evaluate(()=>alignmentUndo());assert.equal(await page.locator('.pair-row[data-review-index]').count(),4);await sameText(ar,reviewedRu);
  if(process.env.PAIR_NAV_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.PAIR_NAV_SCREENSHOT_DIR,'unlinked-rows.png')});
  for(const width of [1440,1100]){
   await page.setViewportSize({width,height:1000});await page.locator('#pairFirstUnlinked').click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.ok(await page.locator('#pairFirstUnlinked').isVisible());
   if(process.env.PAIR_NAV_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.PAIR_NAV_SCREENSHOT_DIR,`unlinked-match-${width}.png`)});
  }
  // Persist per workspace, with a distinct Focus review preference; toggling never writes files.
  await fixture('other');assert.equal(await page.evaluate(()=>alignment.onlyUnlinked),false);
  await fixture('links');assert.equal(await page.evaluate(()=>alignment.onlyUnlinked),true);
  await page.locator('[data-pair-mode=rows]').click();assert.equal(await page.locator('.pair-row[data-review-index]').count(),4);
  // Last-linked always selects the complete N:M group, not just its final paragraph.
  await fixture('group','<!-- s1a -->\nأَوَّلٌ.\n\n<!-- s1b -->\nثَانٍ.','<!-- s1 -->\nОдин перевод.');
  assert.equal(await page.locator('#pairFirstUnlinked').isDisabled(),true);
  await page.locator('#pairMenu > summary').click();await page.locator('#pairLastLinked').click();
  assert.deepEqual(await picks(),{source:{from:0,to:1},translation:{from:0,to:0}});
  await page.locator('[data-pair-mode=rows]').click();await page.locator('#rowUnlinkedFilter').click();
  assert.match(await page.locator('.pair-complete').textContent(),/Все пары этого раздела закреплены/);
  assert.ok(!(await page.locator('.pair-complete').textContent()).includes('проверены'));
  await page.locator('.pair-complete').getByRole('button',{name:'Показать все'}).click();assert.equal(await page.locator('.pair-row[data-review-index]').count(),1);
  // First unlinked can be beyond the first 100 rows; navigation does not depend on rendering.
  const longAR=Array.from({length:105},(_,i)=>`<!-- s${i+1} -->\nفِقْرَةٌ ${i+1}`).join('\n\n')+'\n\nحُرٌّ.';
  const longRU=Array.from({length:105},(_,i)=>`<!-- s${i+1} -->\nАбзац ${i+1}`).join('\n\n')+'\n\nСвободный.';
  await fixture('long',longAR,longRU);await page.locator('[data-pair-mode=rows]').click();await page.locator('#pairFirstUnlinked').click();
  assert.deepEqual(await picks(),{source:{from:105,to:105},translation:{from:105,to:105}});await sameText(longAR,longRU);
  // Navigation/filtering leaves the existing native undo transaction intact.
  await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(ed.value.length,ed.value.length);});await page.keyboard.insertText(' Правка.');
  await page.locator('#pairFirstUnlinked').click();await page.evaluate(()=>setAlignmentFilter(true));await page.locator('#pairFirstUnlinked').click();
  await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');await sameText(longAR,longRU);
  // Existing provisional AI rows remain available after returning to ordinary pairing navigation.
  await fixture('ai','حُرٌّ.','Свободный.');
  await page.evaluate(()=>{aiPairProposal=aiPairParse('{"pairs":[{"source":[1,1],"translation":[1,1],"confidence":"likely"}]}',aiPairSnapshot());alignmentMode('rows');});
  assert.equal(await page.locator('#pairFirstUnlinked').isVisible(),false);
  await page.locator('#pairRows').getByRole('button',{name:'Текущие пары',exact:true}).click();await page.locator('#rowUnlinkedFilter').click();
  assert.equal(await page.locator('.pair-row[data-linked=false]').count(),1);
  await page.locator('#pairRows').getByRole('button',{name:'Предложения ИИ',exact:true}).click();assert.equal(await page.locator('[data-ai-status=pending]').count(),1);
  assert.deepEqual(errors,[]);console.log('PASS: first unlinked, last linked, N:M, skipped gaps, exclusive row filters, reviewed ordinal pairs, one-sided links, completion, persistence, pagination, AI proposals, Arabic integrity and native undo.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
