// Isolated browser; wheel/scroll events on in-memory books, no user files or API.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const shortAr='هٰذِهِ فِقْرَةٌ قَصِيرَةٌ بِالتَّشْكِيلِ.';
const longAr=('هٰذَا نَصٌّ عَرَبِيٌّ طَوِيلٌ لِقِرَاءَةِ الفِقْرَةِ دُونَ فَقْدِ مَوْضِعِهَا. ').repeat(180);
const longRu='## Заголовок длинного абзаца\n\n'+('Длинный перевод для проверки спокойной прокрутки и сохранения выбранной пары. ').repeat(220);
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  // These steps test the manual model (drafts wait for «Сохранить»), so autosave is off.
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))));
  const sample=()=>page.evaluate(()=>PAIR_ROLES.map(role=>{const s=alignmentSlot(role),b=alignmentBounds(s),h=s.editor.clientHeight;
   const start=Math.max(0,b.top-24),end=Math.max(start,b.bottom-h+24);
   return {role,start,end,top:s.editor.scrollTop,height:h,span:end-start,pick:alignment.picks[role],caret:s.editor.selectionStart};
  }));
  async function fixture(source=shortAr,translation=longRu,anchored=false){
   await page.evaluate(async({source,translation,anchored})=>{
    alignmentMode('off');await notebookOpen('test',null,crypto.randomUUID());
    const make=(texts)=>texts.map((t,i)=>(anchored?`<!-- s00${i+1} -->\n`:'')+t).join('\n\n');
    const ar=make(['مُرَاجَعَةٌ.',source,'مُرَاجَعَةٌ أُخْرَى.','نِهَايَةٌ.']);
    const ru=make(['Проверенный первый.',translation,'Проверенный третий.','Последняя непроверенная пара.']);
    window.files=new Map([['ar',ar],['ru',ru]]);window.expectedTexts=[ar,ru];window.writes=0;
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes++;files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'test',title:'Прокрутка',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);window.editors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
    for(const i of [0,2])reviewSet(workPair(reviewCatalogue().entries[i]),true);
    // Review lines are part of the translation; scrolling must not change anything else.
    window.expectedTexts=PAIR_ROLES.map(r=>alignmentSlot(r).editor.value);
    reviewStateChanged();focusPick('translation',1);alignmentMode('focus');setReviewFilter(true);focusEditor();
   },{source,translation,anchored});await settle();
  }
  async function wheel(role,dy){
   const box=await page.locator(`[data-role=${role}] .editor-wrap`).boundingBox();
   await page.mouse.move(box.x+box.width/2,box.y+Math.min(220,box.height/2));
   await page.mouse.wheel(0,dy);await settle();
  }
  async function steady(){
   const before=await sample();await settle();await settle();
   const after=await sample();after.forEach((s,i)=>assert.ok(Math.abs(s.top-before[i].top)<1,'No delayed feedback drift'));
   return after;
  }
  async function inPair(){
   const rows=await steady();for(const s of rows){
    assert.deepEqual(s.pick,{from:1,to:1});
    assert.ok(s.top>=s.start-1 && s.top<=s.end+1,JSON.stringify(s));
   }
   return rows;
  }
  await fixture();await wheel('translation',600);
  let rows=await inPair();assert.ok(rows[1].top>rows[1].start+100);
  // The short source stays visible. Wheeling its empty half controls the long translation.
  assert.ok(Math.abs(rows[0].top-rows[0].start)<1);
  const before=rows[1].top;await wheel('source',240);rows=await inPair();assert.ok(rows[1].top>before+100);
  await wheel('source',-120);assert.ok((await inPair())[1].top<rows[1].top-50);
  for(let i=0;i<8;i++)await wheel(i%2?'source':'translation',i<4?90:-55);
  await inPair();
  // No escape into completed neighbors, even for a large wheel gesture or scrollbar drag.
  await wheel('translation',100000);rows=await inPair();assert.ok(Math.abs(rows[1].top-rows[1].end)<1);
  await wheel('source',1000);assert.ok(Math.abs((await inPair())[1].top-rows[1].top)<1);
  await page.evaluate(()=>{alignmentSlot('source').editor.scrollTop=0;});await settle();
  rows=await inPair();assert.ok(Math.abs(rows[1].top-rows[1].end)<1,'Dragging short column does not reset long column');
  await wheel('translation',-100000);rows=await inPair();assert.ok(rows.every(s=>Math.abs(s.top-s.start)<1));
  // Pending filter toggles retain the reading position; next/prev skip checked pairs.
  await wheel('translation',650);const keep=await sample();
  await page.locator('#focusPendingFilter').click();await settle();
  assert.ok(Math.abs((await sample())[1].top-keep[1].top)<1);
  await page.locator('#focusPendingFilter').click();await settle();await inPair();
  await page.locator('#focusNext').click();await settle();
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),3);
  await wheel('source',10000);assert.equal(await page.evaluate(()=>alignment.picks.translation.from),3);
  await page.locator('#focusPrev').click();await settle();rows=await inPair();assert.ok(rows.every(s=>Math.abs(s.top-s.start)<1));
  // One command returns both sides to the selected pair's beginning.
  await wheel('translation',800);await page.locator('#focusWorkMenu > summary').click();await page.locator('#focusReturn').click();await settle();
  assert.ok((await inPair()).every(s=>Math.abs(s.top-s.start)<1));
  await wheel('source',500);await page.keyboard.press('Alt+Home');await settle();
  assert.ok((await inPair()).every(s=>Math.abs(s.top-s.start)<1));
  // Explicit anchors, opposite length ratio, both long: direction switches cannot amplify drift.
  for(const [source,translation] of [[longAr,'Короткий перевод.'],[longAr,longRu]]){
   await fixture(source,translation,true);
   await wheel('translation',750);rows=await inPair();assert.ok(rows[0].top>rows[0].start);
   const fractions=rows.filter(s=>s.span>0).map(s=>(s.top-s.start)/s.span);
   assert.ok(Math.max(...fractions)-Math.min(...fractions)<.003);
   for(let i=0;i<12;i++)await wheel(i%2?'source':'translation',80);
   rows=await inPair();const saved=rows.map(s=>s.span?(s.top-s.start)/s.span:0);
   await page.setViewportSize({width:1100,height:800});await settle();rows=await inPair();
   rows.forEach((s,i)=>{if(s.span&&saved[i])assert.ok(Math.abs((s.top-s.start)/s.span-saved[i])<.005,'Resize retains relative place');});
   await page.setViewportSize({width:1440,height:960});await settle();await inPair();
  }
  // Real editing and native undo retain exact text/diacritics and the same editors.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),secs=alignmentSelection('translation');s.editor.focus({preventScroll:true});s.editor.setSelectionRange(secs[0].start,secs[0].start);});
  await page.keyboard.insertText('Правка. ');await page.keyboard.press('Control+z');await settle();
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor.value===expectedTexts[i] && alignmentSlot(r).editor===editors[i])),true);
  assert.equal(await page.evaluate(()=>writes),0);
  if(process.env.FOCUS_SCROLL_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.FOCUS_SCROLL_SCREENSHOT_DIR,'focus-scroll.png')});
  // After an ambiguous structural selection, two unrelated ranges must not be
  // presented as a linked pair merely because both editors have selected text.
  await page.evaluate(()=>{alignment.picks.translation={from:1,to:2};alignment.picking=true;alignmentRefresh();alignmentAlign();});await settle();
  const unrelatedBefore=await sample();await wheel('translation',300);
  const unrelatedAfter=await sample();assert.ok(Math.abs(unrelatedAfter[0].top-unrelatedBefore[0].top)<1);
  assert.ok(unrelatedAfter[1].top>unrelatedBefore[1].top+100);
  assert.deepEqual(errors,[]);console.log('PASS: bounded shared focus scrolling, wheel on either column/blank half, alternating direction, no feedback drift, unequal lengths, native drag, pending navigation, return to pair, filter/resize preserve place, editing/undo and Arabic integrity.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
