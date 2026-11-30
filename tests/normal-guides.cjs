// Screen-only links: isolated book, no real files or model requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- ص: 390 -->\n<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.\n\n<!-- s003 -->\nثَالِثُ فِقْرَةٍ.';
const ru='<!-- s001a -->\n## Заголовок\n\nПервый перевод.\n\n<!-- s001b -->\nПродолжение первого перевода.\n\n<!-- s002 -->\nВторой перевод.\n\n<!-- s003 -->\nТретий перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  async function fixture(id='main',source=ar,translation=ru){
   await page.evaluate(async({id,source,translation})=>{
    await notebookOpen('test',null,'normal-guides-'+id);window.writes=[];
    const files=new Map([['ar',source],['ru','---\nstatus: draft\n---\n\n'+translation]]);
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.mode='folder';state.book={srcRtl:true,transRtl:false,single:false};state.layout=[{role:'source'},{role:'translation'}];
    state.blocks=[{label:'390-395',title:'Связи абзацев',srcHandle:'ar',trHandle:'ru',status:'draft'}];
    notebook.data.hideServiceMarks=true;await openBlock(state.blocks[0]);alignmentMode('off');
   },{id,source,translation});await settle();
  }
  const pick=async(role,index)=>{await page.evaluate(({role,index})=>{
   const s=alignmentSlot(role),sec=alignmentSectors(role)[index];s.editor.focus({preventScroll:true});s.editor.setSelectionRange(sec.start,sec.start);syncActiveFromEditor(s);
  },{role,index});await settle();};
  const snapshot=()=>page.evaluate(()=>PAIR_ROLES.map(r=>{const s=alignmentSlot(r);return {text:s.editor.value,start:s.editor.selectionStart,end:s.editor.selectionEnd,top:s.editor.scrollTop};}));
  const guide=page.locator('#normalPairGuide'),line=page.locator('.normal-pair-connection');
  await fixture();await pick('translation',0);
  assert.equal(await guide.isVisible(),true);assert.equal(await line.count(),1);
  assert.equal(await line.getAttribute('class'),'normal-pair-connection');
  assert.deepEqual(await guide.locator('button.is-active').allTextContents(),['1','1']);
  assert.deepEqual(await page.evaluate(()=>alignment.picks.translation),{from:0,to:1});
  // An N:M frame spans the heading and both translated paragraphs, not just one line.
  const geometry=await page.evaluate(()=>PAIR_ROLES.map(r=>{
   const s=alignmentSlot(r),frame=s.normalPairFrame.getBoundingClientRect(),g=alignment.picks[r];
   const nodes=[...s.backdrop.querySelectorAll('[data-normal-sector]')].filter(n=>+n.dataset.normalSector>=g.from&&+n.dataset.normalSector<=g.to);
   const rects=nodes.map(n=>n.getBoundingClientRect());return {top:frame.top,bottom:frame.bottom,first:Math.min(...rects.map(r=>r.top)),last:Math.max(...rects.map(r=>r.bottom))};
  }));
  for(const g of geometry)assert.ok(g.top<=g.first&&g.bottom>=g.last,JSON.stringify(g));
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every(r=>alignmentSlot(r).backdrop.textContent===alignmentSlot(r).editor.value)),true);
  assert.equal(await page.evaluate(()=>getComputedStyle(alignmentSlot('source').backdrop.querySelector('.sec-active')).backgroundColor),'rgba(0, 0, 0, 0)');
  // Marks, frames and numbers do not change the selected text or trigger writes.
  const before=await snapshot();await page.locator('#normalMarks').click();await settle();
  assert.deepEqual(await snapshot(),before);await page.locator('#normalMarks').click();await settle();
  assert.deepEqual(await snapshot(),before);assert.deepEqual(await page.evaluate(()=>writes),[]);
  await guide.locator('button[data-role="source"][data-order="1"]').click();await settle();
  assert.deepEqual(await page.evaluate(()=>alignment.picks),{translation:{from:2,to:2},source:{from:1,to:1}});
  assert.equal(await page.evaluate(()=>alignment.mode),null);
  // Menu preference hides the rail without removing any text and survives reopening.
  await page.locator('#normalGuideToggle').click();await settle();
  assert.equal(await guide.isVisible(),false);assert.equal((await snapshot())[0].text,ar);
  await page.reload();await page.waitForSelector('.editor');await fixture();assert.equal(await guide.isVisible(),false);
  await page.locator('#normalGuideToggle').click();await settle();assert.equal(await guide.isVisible(),true);
  // Equal unanchored paragraphs can be linked by order, but mismatched counts cannot.
  await fixture('ordered','أَوَّلٌ.\n\nثَانٍ.','Первый.\n\nВторой.');await pick('translation',0);
  assert.ok((await line.getAttribute('class')).includes('is-provisional'));
  assert.equal(await guide.locator('button[data-paired=true]').count(),4);
  await fixture('unequal','أَوَّلٌ.\n\nثَانٍ.','Единственный.');await pick('translation',0);
  assert.equal(await line.count(),0);assert.equal(await guide.locator('button[data-paired=true]').count(),0);
  assert.ok((await guide.locator('button').allTextContents()).every(s=>s==='—'));
  await fixture('missing','<!-- s001 -->\nأَوَّلٌ.','<!-- s002 -->\nДругой.');await pick('translation',0);
  assert.equal(await line.count(),0);assert.equal(await guide.locator('button[data-paired=true]').count(),0);
  // One document may scroll freely. The active offscreen endpoint has a return arrow.
  const longAr=Array.from({length:24},(_,i)=>`<!-- s${String(i+1).padStart(3,'0')} -->\n`+'نَصٌّ عَرَبِيٌّ لِلْمُرَاجَعَةِ. '.repeat(i%3+3)).join('\n\n');
  const longRu=Array.from({length:24},(_,i)=>`<!-- s${String(i+1).padStart(3,'0')} -->\n`+'Текст перевода для внимательного чтения и сопоставления. '.repeat(i%3+2)).join('\n\n');
  await fixture('scroll',longAr,longRu);await pick('translation',0);
  const selected=await page.evaluate(()=>structuredClone(alignment.picks)),oldPath=await line.getAttribute('d');
  await page.evaluate(()=>alignmentSlot('source').editor.scrollTop=1000);await settle();
  assert.deepEqual(await page.evaluate(()=>alignment.picks),selected);
  assert.ok(Math.abs((await snapshot())[0].top-1000)<1);assert.equal((await snapshot())[1].top,0);
  assert.notEqual(await line.getAttribute('d'),oldPath);
  assert.equal(await guide.locator('button[data-role="source"].is-active').innerText(),'↑1');
  await guide.locator('button[data-role="source"].is-active').click();await settle();
  assert.ok((await snapshot()).every(s=>s.top<80));
  await page.locator('#normalNext').click();await settle();
  if(process.env.NORMAL_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NORMAL_SCREENSHOT_DIR,'normal-links.png')});
  // Narrow windows, focus, hidden editors and nonadjacent panes never get a stray rail.
  await page.locator('#focusBtn').click();await settle();assert.equal(await guide.isVisible(),false);
  await page.locator('#focusExit').click();await settle();assert.equal(await guide.isVisible(),true);
  await page.evaluate(()=>setCollapsed(0,true));await settle();assert.equal(await guide.isVisible(),false);
  await page.evaluate(()=>setCollapsed(0,false));await settle();assert.equal(await guide.isVisible(),true);
  await page.setViewportSize({width:780,height:900});await settle();assert.equal(await guide.isVisible(),false);
  await page.setViewportSize({width:1440,height:900});await settle();assert.equal(await guide.isVisible(),true);
  await page.evaluate(async()=>{state.layout=[{role:'translation'},{role:'source'}];await renderSlots({reload:false});});await pick('translation',1);
  const lefts=await guide.locator('button.is-active').evaluateAll(bs=>bs.map(b=>({role:b.dataset.role,x:b.getBoundingClientRect().x})).sort((a,b)=>a.x-b.x));
  assert.equal(lefts[0].role,'translation');assert.equal(lefts[1].role,'source');
  await page.evaluate(async()=>{state.layout=[{role:'source'},{role:'variant',label:'test'},{role:'translation'}];await renderSlots({reload:false});});await settle();
  assert.equal(await guide.isVisible(),false);
  assert.equal((await snapshot())[0].text,longAr);assert.equal((await snapshot())[1].text,longRu.trimEnd());
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
  console.log('PASS: normal pair guides, N:M bounds/headings, ordered vs missing pairs, screen-only geometry, free scroll + offscreen return, preference/reload, reversed/collapsed/narrow/nonadjacent panes and focus.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
