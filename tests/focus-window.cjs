// Isolated browser: visual geometry + native editing. No user files or APIs.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='التَّوْحِيدُ أَصْلُ الدِّينِ.\n\nهٰذِهِ فِقْرَةٌ ثَانِيَةٌ.';
const ru='## Заголовок раздела\n\nЕдинобожие — основа религии. '+('Этот перевод заметно длиннее оригинала, чтобы проверить ровную общую рамку. ').repeat(5)+'\n\nСледующий абзац перевода.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const shot=async name=>{if(process.env.FOCUS_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.FOCUS_SCREENSHOT_DIR,name+'.png')});};
  async function fixture(id,source=ar,translation=ru){
   await page.evaluate(async({id,source,translation})=>{
    await notebookOpen('test',null,id);window.files=new Map([['ar',source],['ru',translation]]);
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'test',title:'Тест',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);window.oldEditor=alignmentSlot('translation').editor;
    focusPick('translation',0);alignmentMode('focus');focusEditor();
   },{id,source,translation});await settle();
  }
  const geometry=()=>page.evaluate(()=>({
   frame:$('pairFocusWindow').getBoundingClientRect().toJSON(),
   columns:PAIR_ROLES.map(r=>{const s=alignmentSlot(r),b=alignmentBounds(s),box=s.editor.getBoundingClientRect();return {
    left:box.left,right:box.right,width:box.width,top:box.top+Math.max(0,b.top-s.editor.scrollTop-6),
    bottom:box.top+Math.min(box.height,b.bottom-s.editor.scrollTop+6),
    fill:s.focusFillBottom.hidden?null:s.focusFillBottom.getBoundingClientRect().toJSON(),
    border:getComputedStyle(s.pairBottom).borderTopWidth
   };})
  }));
  await fixture('unified-ru-long');
  let g=await geometry();assert.ok(Math.abs(g.columns[0].width-g.columns[1].width)<1);
  assert.ok(Math.abs(g.frame.bottom-Math.max(...g.columns.map(x=>x.bottom)))<1);
  assert.ok(Math.abs(g.frame.top-Math.min(...g.columns.map(x=>x.top)))<1);
  assert.ok(Math.abs(g.frame.left-Math.min(...g.columns.map(x=>x.left)))<1);
  assert.ok(Math.abs(g.frame.right-Math.max(...g.columns.map(x=>x.right)))<1);
  const dockedWidth=g.frame.width;
  await page.locator('#actionRailClose').click();await settle();
  const expanded=await geometry();
  assert.ok(Math.abs(expanded.frame.width-page.viewportSize().width)<1);
  assert.ok(expanded.frame.width>dockedWidth);
  await page.locator('#focusActionsToggle').click();await settle();
  g=await geometry();assert.ok(Math.abs(g.frame.width-dockedWidth)<1);
  assert.ok(g.columns[0].fill.height>80);assert.equal(g.columns[1].fill,null);
  assert.ok(g.columns.every(x=>x.border==='0px'));
  // Blank half is genuinely empty, and clicking it keeps the same paragraph.
  await page.locator('[data-role=source] .focus-fill').last().click();await settle();
  assert.equal(await page.evaluate(()=>alignment.picks.source.from),0);
  await shot('unified-focus');
  await page.locator('#focusReview').click();await page.locator('#focusPrev').click();await settle();
  for(const role of ['source','translation']){
   const deco=await page.locator(`[data-role=${role}] .bd-reviewed`).first().evaluate(e=>({shadow:getComputedStyle(e).boxShadow,line:getComputedStyle(e).textDecorationLine}));
   assert.deepEqual(deco,{shadow:'none',line:'none'});
  }
  await shot('unified-reviewed-focus');
  // The review is one service line in the translation; the paragraph text itself is unchanged.
  const reviewed=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.equal(await page.evaluate(t=>reviewStripMarks(t),reviewed),ru);assert.match(reviewed,/^<!-- vychitka-reviewed [a-f0-9]{16} -->\n## Заголовок/);
  // Editing, native undo and paragraph movement keep the same textarea and text.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),r=alignmentRange('translation');s.editor.focus();s.editor.setSelectionRange(r[1],r[1]);});
  await page.keyboard.insertText(' Правка.');await page.keyboard.press('Control+z');await settle();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),reviewed);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===oldEditor),true);
  await page.locator('#focusNext').click();await settle();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  g=await geometry();assert.ok(Math.abs(g.frame.bottom-Math.max(...g.columns.map(x=>x.bottom)))<1);
  await page.locator('#focusMatch').click();assert.equal(await page.locator('#pairFocusWindow').isVisible(),false);
  assert.equal(await page.locator('.focus-fill:visible').count(),0);
  await page.evaluate(()=>alignmentMode('off'));assert.equal(await page.locator('#pairFocusWindow').isVisible(),false);
  // Arabic may be longer instead; diacritics and exact source stay untouched.
  const longAr=('التَّوْحِيدُ أَصْلُ الدِّينِ، وَهٰذَا نَصٌّ طَوِيلٌ لِلتَّجْرِبَةِ. ').repeat(13)+'\n\nثَانِيَةٌ.';
  await fixture('unified-ar-long',longAr,'Короткий перевод.\n\nВторой.');g=await geometry();
  assert.ok(g.columns[1].fill.height>80);assert.equal(g.columns[0].fill,null);
  await shot('unified-ar-long');
  // Long selected paragraphs scroll in sync without jumping to their neighbors.
  await page.evaluate(()=>{const s=alignmentSlot('source');s.alignmentScrollExpected=null;s.editor.scrollTop+=100;});await settle();
  assert.equal(await page.evaluate(()=>alignment.picks.source.from),0);assert.equal(await page.evaluate(()=>alignment.picks.translation.from),0);
  g=await geometry();assert.ok(Math.abs(g.frame.bottom-Math.max(...g.columns.map(x=>x.bottom)))<1);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),longAr);
  // Resize retains readable stacked editors, with no leftover blank-fill overlays.
  await page.setViewportSize({width:390,height:844});await settle();
  assert.equal(await page.locator('#pairFocusWindow').isVisible(),false);
  assert.equal(await page.locator('.focus-fill:visible').count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await shot('unified-focus-mobile');
  await page.setViewportSize({width:1440,height:960});await settle();assert.equal(await page.locator('#pairFocusWindow').isVisible(),true);
  // A missing counterpart must not reveal unrelated text in the shared window.
  await fixture('unified-missing',ar,'Один непарный абзац.');
  assert.equal(await page.locator('[data-role=source] .focus-empty').isVisible(),true);
  assert.equal(await page.locator('[data-role=source] .focus-fill').first().isVisible(),true);
  assert.equal(await page.evaluate(()=>alignment.picks.source),null);
  assert.deepEqual(errors,[]);
  console.log('PASS: shared frame and equal widths, unequal paragraph lengths both ways, blank space + click, no review underlines, heading, typing/undo, native editor identity, navigation, scrolling, resize/mobile, missing pair, Arabic integrity.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
