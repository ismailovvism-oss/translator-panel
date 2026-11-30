// Reopen chapters with a leading review line: no accidental exposure from caret restoration.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- ص: 390 -->\n<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.';
const ru='<!-- s001 -->\nПервый перевод.\n\n<!-- s002 -->\nВторой перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(saved=null){await page.evaluate(async({ar,ru,saved})=>{
   await notebookOpen('test',null,'reopened-hidden-review');state.mode='folder';state.book={srcRtl:true,transRtl:false,single:false};
   window.files=new Map(saved||[['ar',ar],['ru1','---\nstatus: draft\n---\n\n'+ru],['ru2','---\nstatus: draft\n---\n\n'+ru.replace('Первый','Другой')]]);
   state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};state.layout=[{role:'source'},{role:'translation'}];
   state.blocks=[{label:'390-395',status:'draft',srcHandle:'ar',trHandle:'ru1'},{label:'396-400',status:'draft',srcHandle:'ar',trHandle:'ru2'}];
   if(!saved){
    for(const b of state.blocks){await openBlock(b);reviewSet(workPair(reviewCatalogue().entries[0]),true);await saveAll();}
    notebook.data.hideServiceMarks=true;notebookPersist();
   }
  },{ar,ru,saved});}
  const reviewVisibility=()=>page.evaluate(()=>[...alignmentSlot('translation').backdrop.querySelectorAll('.bd-service')].filter(e=>e.textContent.includes('vychitka-reviewed')).map(e=>getComputedStyle(e).visibility));
  await fixture();
  for(let i=0;i<2;i++){
   await page.evaluate(i=>openBlock(state.blocks[i]),i);
   assert.deepEqual(await reviewVisibility(),['hidden'],'leading review mark must stay hidden after opening a chapter');
   assert.equal(await page.evaluate(()=>{const s=alignmentSlot('translation');return s.editor.selectionStart===alignmentSectors('translation')[0].start;}),true,'opening caret skips service lines');
   assert.equal(await page.evaluate(()=>reviewCatalogue().entries[0].reviewed),true);
   // A deliberate Ctrl+Home must not reveal machine-generated hashes either.
   await page.evaluate(()=>{const s=alignmentSlot('translation');s.editor.focus();s.editor.setSelectionRange(0,0);syncActiveFromEditor(s);});
   assert.deepEqual(await reviewVisibility(),['hidden']);
   for(const role of ['source','translation'])assert.equal(await page.evaluate(r=>{const s=alignmentSlot(r);return s.backdrop.textContent===s.editor.value;},role),true);
  }
  if(process.env.HIDDEN_MARKS_SCREENSHOT)await page.screenshot({path:process.env.HIDDEN_MARKS_SCREENSHOT});
  // Explicit Show marks still reveals them, and native selection remains usable.
  await page.locator('#normalMarks').click();assert.deepEqual(await reviewVisibility(),['visible']);
  await page.locator('#normalMarks').click();assert.deepEqual(await reviewVisibility(),['hidden']);
  // An explicit search is still allowed to reveal the matching service line.
  await page.evaluate(()=>openFind(false));await page.locator('#findInput').fill('vychitka-reviewed');
  assert.deepEqual(await reviewVisibility(),['visible']);await page.locator('#findClose').click();
  assert.deepEqual(await reviewVisibility(),['hidden']);
  // Ordinary comments remain editable by intentionally putting the caret inside them.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('<!-- s001 -->')+5;s.editor.setSelectionRange(at,at);syncActiveFromEditor(s);});
  assert.equal(await page.evaluate(()=>{const s=alignmentSlot('translation');return [...s.backdrop.querySelectorAll('.bd-service')].find(e=>e.textContent==='<!-- s001 -->').classList.contains('service-editing');}),true);
  // A bookmark in a formerly exposed review line is moved to readable text on relaunch.
  const saved=await page.evaluate(()=>{notebook.data.bookmark={label:state.current.label,role:'translation',position:0,index:0,focus:false};notebookPersist();return [...files];});
  await page.reload();await page.waitForSelector('.editor');await fixture(saved);await page.evaluate(()=>notebookResume());
  assert.deepEqual(await reviewVisibility(),['hidden']);
  assert.equal(await page.evaluate(()=>{const s=alignmentSlot('translation');return s.editor.selectionStart===alignmentSectors('translation')[0].start;}),true);
  const original=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  await page.keyboard.insertText('Правка ');await page.keyboard.press('Control+z');assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),original);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);assert.equal(await page.evaluate(()=>files.get('ar')),ar);
  assert.deepEqual(errors,[]);console.log('PASS: hidden review marks after chapter open and app relaunch, safe initial/restored caret, deliberate show/comment editing, unchanged review state, native undo and Arabic.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
