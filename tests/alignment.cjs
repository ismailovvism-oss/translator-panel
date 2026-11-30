// node tests/alignment.cjs (Playwright; CHROME_PATH and PLAYWRIGHT_MODULE optional)
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const Contract = require('../contract.js');
const ar = 'أَوَّلُ فِقْرَةٍ، وَهِيَ طَوِيلَةٌ. نِهَايَتُهَا هُنَا.\n\nثَانِي فِقْرَةٍ.\n\nثَالِثُ فِقْرَةٍ.';
const ru = '# Глава\n\n## Подзаголовок\n\nПервый абзац.\n\nПродолжение первого.\n\n## Следующая тема\n\nВторой абзац.\n\nТретий абзац.';
(async () => {
 const browser = await chromium.launch({headless:true, ...(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {})});
 try {
 const page=await browser.newPage({viewport:{width:1440,height:960}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);
 await page.waitForSelector('.editor');
 async function fixture(source=ar,translation=ru){
  await page.evaluate(async({source,translation})=>{
   await notebookOpen('test',null,crypto.randomUUID());
   alignmentMode('off');
   window.testFiles = new Map([['source/t.md',source],['translation/t.md','---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n'+translation]]);
   state.fs={read:async h=>testFiles.get(h),write:async(h,text)=>{testFiles.set(h,text);},ensureWrite:async()=>true,getFile:async(dir,name)=>dir+'/'+name};
   state.mode='folder';state.drafts.clear();
   state.current={label:'t',title:'Тест',status:'draft',srcHandle:'source/t.md',trHandle:'translation/t.md'};
   state.blocks=[state.current];
   await renderSlots({reload:true});
  },{source,translation});
 }
 await fixture();
 const parsed=await page.evaluate(()=>{
  const v=alignmentSlot('translation').editor.value,b=parseBlocks(v),secs=sectorsOf(b);
  return {count:secs.length,head:sectorAtCaret(b,v.indexOf('Подзаголовок')),next:sectorAtCaret(b,v.indexOf('Следующая тема')),lead:secs[0].leadStart,
    range:sectorRange(b,2),split:splitTextAtPoint(v,{type:'ordinal',idx:2})};
 });
 assert.equal(parsed.count,4);assert.equal(parsed.head,0);assert.equal(parsed.next,2);assert.equal(parsed.lead,0);
 assert.ok(parsed.split[1].startsWith('## Следующая тема'));assert.ok(!parsed.split[0].includes('Следующая тема'));
 await page.locator('#alignmentBtn').click();
 assert.equal(await page.locator('#alignmentBar').isVisible(),true);
 const ruTo=page.locator('[data-role="translation"] [data-pair-to]');
 await ruTo.fill('2');await ruTo.press('Tab');
 await page.locator('#pairPin').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*1 ↔ 2/);
 const linked=await page.evaluate(()=>({ar:alignmentSlot('source').editor.value,ru:alignmentSlot('translation').editor.value,id:alignmentPairId()}));
 assert.equal(linked.ar.replace(/^<!-- s\d+[a-z]? -->\n/gm,''),ar);
 assert.equal(linked.ru.replace(/^<!-- s\d+[a-z]? -->\n/gm,''),ru);
 assert.match(linked.ru,/s001a/);assert.match(linked.ru,/s001b/);
 // Atomic undo of pairing preserves both texts and Arabic marks exactly.
 await page.locator('#pairMenu summary').click();await page.locator('#pairUndo').click();await page.locator('#pairMenu summary').click();
 assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
 assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),ru);
 await page.locator('#pairPin').click();
 await page.locator('#pairSave').click();
 const saved=await page.evaluate(()=>Object.fromEntries(testFiles));
 assert.match(saved['translation/t.md'],/custom: сохранить/);
 assert.match(saved['source/t.md'],/s001/);
 await page.evaluate(async()=>{alignmentMode('off');state.drafts.clear();await renderSlots({reload:true});});
 await page.locator('#alignmentBtn').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*1 ↔ 2/);
 await page.locator('#pairNext').click();
 assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:1,to:1},translation:{from:2,to:2}});
 assert.match(await page.locator('#pairStatus').innerText(),/По порядку/);
 await page.locator('#pairPin').click();
 await page.locator('#pairMenu summary').click();await page.locator('#pairReview').click();await page.locator('#pairMenu summary').click();
 await page.locator('#pairPrev').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Проверено/);
 // Content edits invalidate a review, without removing the linkage.
 const trEditor=page.locator('[data-role="translation"] .editor');
 await page.evaluate(()=>{const s=alignmentSlot('translation'),r=alignmentRange('translation');s.editor.focus();s.editor.setSelectionRange(r[1],r[1]);});
 await page.keyboard.insertText(' Дополнение.');
 await page.waitForFunction(()=>!document.querySelector('#pairStatus').textContent.includes('Проверено'));
 assert.match(await page.locator('#pairStatus').innerText(),/Связано/);
 // Native undo of typing remains functional in the same textarea.
 await page.keyboard.press('Control+z');
 await page.waitForFunction(()=>document.querySelector('#pairStatus').textContent.includes('Проверено'));
 // Heading click follows the next paragraph in ordinary mode.
 await page.locator('[data-pair-mode="off"]').click();
 const headed=await page.evaluate(()=>{
  const s=alignmentSlot('translation');s.editor.focus();s.editor.setSelectionRange(s.editor.value.indexOf('Следующая тема'),s.editor.value.indexOf('Следующая тема'));
  syncActiveFromEditor(s);return {id:state.activeSector,expected:sectorsOf(parseBlocks(s.editor.value))[2].id};
 });
 assert.equal(headed.id,headed.expected);
 await page.locator('#alignmentBtn').click();
 await page.locator('[data-pair-mode="rows"]').click();
 assert.ok(await page.locator('.pair-row').count()>=3);
 assert.equal(await page.locator('#pairRows').innerText().then(t=>t.includes('vychitka-reviewed')),false);
 await page.locator('.pair-row').first().getByRole('button',{name:'Открыть в фокусе'}).click();
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*1 ↔ 2/);
 // Pair removal does not remove headings or text; undo is disabled after later typing.
 await page.locator('#focusMatch').click();await page.locator('#pairMenu summary').click();await page.locator('#pairUnlink').click();await page.locator('#pairMenu summary').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Не закреплено/);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(ed.value.length,ed.value.length);});
 await page.keyboard.insertText(' Ещё.');
 await page.waitForFunction(()=>document.querySelector('#pairUndo').disabled);
 // Headings in all six levels remain attached, including consecutive headings.
 for(let n=1;n<=6;n++){
  assert.equal(await page.evaluate(n=>sectorAtCaret(parseBlocks('Начало.\n\n'+'#'.repeat(n)+' Заголовок\n\nТекст.'),12),n),1);
 }
 // Export combines parts into one group and does not publish review metadata.
 const converted=Contract.convert('<!-- vychitka-reviewed 0123456789abcdef -->\n'+linked.ru+'\n\n<!-- vychitka-reviewed s001 abcd -->\n');
 assert.equal(converted.sectors,3);
 const ids=[...converted.content.matchAll(/<!-- (s\d+[a-z]?) -->/g)].map(m=>m[1]);
 assert.equal(new Set(ids).size,ids.length);assert.ok(!converted.content.includes('vychitka-reviewed'));
 assert.ok(converted.content.includes('**Глава**'));assert.ok(converted.content.includes('**Подзаголовок**'));
 // Many-to-one, reversibility, and preserving an intervening heading.
 await fixture();await page.locator('#alignmentBtn').click();
 await page.locator('[data-role="source"] [data-pair-extend="1"]').click();
 await page.locator('#pairPin').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*2 ↔ 1/);
 await page.locator('#pairNext').click();
 assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:2,to:2},translation:{from:1,to:1}});
 await page.locator('#pairPrev').click();
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*2 ↔ 1/);
 // A crossing link is rejected, without changing either document.
 await fixture('<!-- s010 -->\nالأول\n\nالثاني\n\n<!-- s030 -->\nالثالث','الأول بالروسية\n\n<!-- s010 -->\nПервая пара\n\n<!-- s030 -->\nТретья пара');
 await page.locator('#alignmentBtn').click();
 const refused=await page.evaluate(()=>{
  alignmentPick('source',1);alignmentPick('translation',0);alignment.picking=true;
  const before=PAIR_ROLES.map(r=>alignmentSlot(r).editor.value);alignmentPin();
  return before.every((t,i)=>t===alignmentSlot(PAIR_ROLES[i]).editor.value);
 });
 assert.equal(refused,true);
 // Continuous scroll follows exact anchors and proportional position within long pairs.
 const longAr='<!-- s001 -->\n'+('أَوَّلُ نَصٍّ لِلِاخْتِبَارِ. '.repeat(100))+'\n\n<!-- s002 -->\n'+('النص الثاني. '.repeat(60));
 const longRu='## Русский заголовок\n\n<!-- s001 -->\n'+('Длинный русский перевод для проверки прокрутки. '.repeat(100))+'\n\n<!-- s002 -->\n'+('Второй перевод. '.repeat(60));
 await fixture(longAr,longRu);await page.locator('#alignmentBtn').click();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await page.waitForFunction(()=>{
  const tops=PAIR_ROLES.map(r=>{const s=alignmentSlot(r),b=alignmentBounds(s);return s.editor.getBoundingClientRect().top+b.top-s.editor.scrollTop;});
  return Math.abs(tops[0]-tops[1])<2;
 });
 const tops=await page.evaluate(()=>PAIR_ROLES.map(r=>{const s=alignmentSlot(r),b=alignmentBounds(s);return s.editor.getBoundingClientRect().top+b.top-s.editor.scrollTop;}));
 assert.ok(Math.abs(tops[0]-tops[1])<2,JSON.stringify(tops));
 await page.evaluate(()=>{
  const s=alignmentSlot('source'),b=alignmentBounds(s);
  s.alignmentScrollExpected=null;s.editor.scrollTop=b.top+(b.bottom-b.top)*.3-24;
 });
 await page.waitForFunction(()=>alignmentSlot('translation').editor.scrollTop>200);
 const fraction=await page.evaluate(()=>PAIR_ROLES.map(r=>{const s=alignmentSlot(r),b=alignmentBounds(s);return(s.editor.scrollTop+24-b.top)/(b.bottom-b.top);}));
 assert.ok(Math.abs(fraction[0]-fraction[1])<.02,JSON.stringify(fraction));
 // Switching chapter while focus stays open expands all parts of the saved group.
 await fixture(linked.ar,linked.ru);await page.locator('#alignmentBtn').click();
 await page.evaluate(async()=>{await renderSlots({reload:true});});
 assert.match(await page.locator('#pairStatus').innerText(),/Связано.*1 ↔ 2/);
 // Missing exact anchor must not scroll to a numerically adjacent sector.
 await fixture('<!-- s005 -->\n'+ar,'<!-- s099 -->\n'+ru);
 const noFallback=await page.evaluate(()=>{const s=alignmentSlot('translation');s.editor.scrollTop=0;scrollSlotToSector(s,'s005');return s.editor.scrollTop;});
 assert.equal(noFallback,0);
 // Structural edit within a selected group is not silently treated as a confirmed link.
 await fixture();await page.locator('#alignmentBtn').click();await page.locator('#pairPin').click();
 await page.evaluate(()=>{const s=alignmentSlot('translation'),sec=alignmentSelection('translation')[0];s.editor.focus();s.editor.setSelectionRange(sec.start+6,sec.start+6);});
 await page.keyboard.insertText('\n\nНовый абзац. ');
 await page.waitForFunction(()=>document.querySelector('#pairStatus').textContent.includes('Не закреплено'));
 // Legacy pairing by paragraph breaks works without inserting or confirming anchors.
 const oldRu='# Только русский заголовок\n\nПервый перевод.\n\n## Ещё заголовок\n\nВторой перевод.\n\nТретий перевод.';
 await fixture(ar,oldRu);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();const pos=ed.value.indexOf('Второй');ed.setSelectionRange(pos,pos);});
 await page.locator('#focusBtn').click();
 assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:1,to:1},translation:{from:1,to:1}});
 assert.match(await page.locator('#focusStatus').innerText(),/по порядку/);
 assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
 assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),[ar,oldRu]);
 assert.equal(await page.evaluate(()=>PAIR_ROLES.some(r=>slotDirty(alignmentSlot(r)))),false);
 await page.locator('#focusNext').click();
 assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:2,to:2},translation:{from:2,to:2}});
 await page.locator('#focusPrev').click();
 // Changing paragraph count invalidates automatic pairing; native undo restores it.
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor,pos=ed.value.indexOf('Второй')+6;ed.focus();ed.setSelectionRange(pos,pos);});
 await page.keyboard.insertText('\n\nНовый абзац.');
 await page.waitForFunction(()=>document.querySelector('#focusStatus').textContent.includes('разное число абзацев'));
 assert.equal(await page.evaluate(()=>alignment.picks.source),null);
 assert.match(await page.locator('[data-role="source"] .focus-empty').innerText(),/оригинале: 3, в переводе: 4/);
 await page.keyboard.press('Control+z');
 await page.waitForFunction(()=>alignmentIsOrderedPair());
 assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),oldRu);
 assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
 // Extra headings do not change the pairing count.
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor,pos=ed.value.indexOf('Второй');ed.focus();ed.setSelectionRange(pos,pos);});
 await page.keyboard.insertText('### Новый заголовок\n\n');
 await page.waitForFunction(()=>alignmentIsOrderedPair());
 assert.equal(await page.evaluate(()=>alignmentSectors('translation').length),3);
 await page.keyboard.press('Control+z');
 // Unanchored gaps follow their common anchor boundaries, including N:M offsets.
 await fixture('<!-- s001 -->\nالأول\n\nالثاني\n\n<!-- s003 -->\nالثالث',
  '<!-- s001a -->\nПервый.\n\n<!-- s001b -->\nПродолжение.\n\n## Заголовок\n\nМежду парами.\n\n<!-- s003 -->\nТретий.');
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();const pos=ed.value.indexOf('Между');ed.setSelectionRange(pos,pos);});
 await page.locator('#focusBtn').click();
 assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:1,to:1},translation:{from:2,to:2}});
 assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
 await page.locator('#focusPrev').click();assert.equal(await page.evaluate(()=>alignmentPairId()),'s001');
 await page.locator('#focusNext').click();assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
 await page.locator('#focusNext').click();assert.equal(await page.evaluate(()=>alignmentPairId()),'s003');
 // Unequal counts and unmatched anchor boundaries never silently use an ordinal.
 await fixture();await page.locator('#focusBtn').click();
 assert.equal(await page.evaluate(()=>alignment.picks.source),null);
 assert.match(await page.locator('#focusStatus').innerText(),/разное число абзацев/);
 await fixture('<!-- s010 -->\nأول\n\nثان','Первый.\n\nВторой.');
 assert.equal(await page.evaluate(()=>alignmentOrderedGroup('source',1)),null);
 assert.equal(await page.evaluate(()=>alignmentOrderedGroup('translation',1)),null);
 // Existing sample has already been paired by paragraph breaks: no manual pinning.
 const sampleAr=fs.readFileSync(path.join(__dirname,'../sample/source/390-393.md'),'utf8');
 const sampleRu=fs.readFileSync(path.join(__dirname,'../sample/translation/390-393.md'),'utf8').replace(/^---[\s\S]*?---\s*/,'').trim();
 await fixture(sampleAr,sampleRu);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(0,0);});
 await page.locator('#focusBtn').click();
 const sampleCount=await page.evaluate(()=>alignmentSectors('translation').length);
 assert.equal(sampleCount,8);
 for(let i=0;i<sampleCount;i++){
  assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
  assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:i,to:i},translation:{from:i,to:i}});
  if(i<sampleCount-1)await page.locator('#focusNext').click();
 }
 assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),[sampleAr,sampleRu]);
 await page.evaluate(async()=>{state.drafts.clear();await renderSlots({reload:true});});
 assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
 // Focus maps only scrollable overflow, keeping a short counterpart fully visible.
 // Ordinal pairs use the same bounded progress as explicitly linked pairs.
 await fixture(longAr.replace(/^<!-- s\d+ -->\n/gm,''),longRu.replace(/^<!-- s\d+ -->\n/gm,''));
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(0,0);});
 await page.locator('#focusBtn').click();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await page.evaluate(()=>{const s=alignmentSlot('translation'),b=alignmentBounds(s),start=Math.max(0,b.top-24),span=Math.max(0,b.bottom-s.editor.clientHeight+24-start);s.alignmentScrollExpected=null;s.editor.scrollTop=start+span*.3;});
 await page.waitForFunction(()=>PAIR_ROLES.every(r=>{const s=alignmentSlot(r),b=alignmentBounds(s),start=Math.max(0,b.top-24),span=Math.max(0,b.bottom-s.editor.clientHeight+24-start);return Math.abs(s.editor.scrollTop-(start+span*.3))<2;}));
 // Work focus is a separate, compact editing mode that opens at the cursor.
 const workAr='<!-- s001 -->\n'+ar.split('\n\n')[0]+'\n\n<!-- s002 -->\n'+ar.split('\n\n')[1]+'\n\n<!-- s003 -->\n'+ar.split('\n\n')[2];
 const workRu='# Глава\n\n<!-- s001a -->\nПервый абзац.\n\n<!-- s001b -->\nПродолжение первого.\n\n## Следующая тема\n\n<!-- s002 -->\nВторой абзац.\n\n<!-- s003 -->\nТретий абзац.';
 await fixture(workAr,workRu);
 const initialUI=await page.evaluate(()=>({side:document.querySelector('.layout').className,heads:els.panes.classList.contains('heads-hidden')}));
 await page.evaluate(()=>{const s=alignmentSlot('translation');window.originalEditor=s.editor;s.editor.focus();const pos=s.editor.value.indexOf('Второй абзац');s.editor.setSelectionRange(pos,pos);});
 await page.locator('#focusBtn').click();
 assert.equal(await page.evaluate(()=>alignment.mode),'focus');
 assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===window.originalEditor),true);
 assert.equal(await page.locator('#alignmentBar').isVisible(),false);
 assert.equal(await page.locator('.topbar').isVisible(),false);
 assert.equal(await page.locator('.sidebar').isVisible(),false);
 assert.equal(await page.locator('[data-role="translation"] .pair-picker').isVisible(),false);
 assert.match(await page.locator('#focusStatus').innerText(),/Абзац 3 из 4/);
 assert.equal(await page.evaluate(()=>alignmentPairId()),'s002');
 const geometry=await page.evaluate(()=>({
  viewport:{width:innerWidth,height:innerHeight},
  rail:$('actionRail').getBoundingClientRect().toJSON(),panes:els.panes.getBoundingClientRect().toJSON(),
  focus:$('focusBar').getBoundingClientRect().toJSON(),
  editors:PAIR_ROLES.map(role=>alignmentSlot(role).editor.getBoundingClientRect().toJSON())
 }));
 const [left,right]=geometry.editors;
 assert.ok(Math.abs(left.width-right.width)<1);
 assert.ok(Math.abs(left.left)<1 && Math.abs(right.right-geometry.rail.left)<1);
 assert.ok(Math.abs(geometry.panes.right-geometry.rail.left)<1);
 assert.ok(Math.abs(geometry.rail.right-geometry.viewport.width)<1);
 assert.ok(geometry.editors.every(r=>r.top>=geometry.focus.bottom && r.height>geometry.viewport.height*.8
   && Math.abs(r.bottom-geometry.viewport.height)<1),JSON.stringify(geometry));
 await page.keyboard.insertText('Правка. ');
 await page.waitForFunction(()=>document.querySelector('#focusSave').classList.contains('dirty-save'));
 await page.keyboard.press('Control+z');
 assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),workRu);
 // Formatting in Actions preserves the native selection and undo in Focus.
 await page.locator('#rail-tab-actions').click();
 assert.equal(await page.locator('#rail-pane-actions #mdTools').isVisible(),true);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor,pos=ed.value.indexOf('Второй');ed.focus();ed.setSelectionRange(pos,pos+6);});
 await page.locator('#mdTools [data-md="bold"]').click();
 assert.ok(await page.evaluate(()=>alignmentSlot('translation').editor.value.includes('**Второй**')));
 await page.keyboard.press('Control+z');
 assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),workRu);
 await page.locator('#focusPrev').click();
 assert.equal(await page.evaluate(()=>alignmentPairId()),'s001');
 assert.match(await page.locator('#focusStatus').innerText(),/Абзац 1–2 из 4/);
 await page.keyboard.press('Alt+ArrowDown');
 assert.equal(await page.evaluate(()=>alignmentPairId()),'s002');
 await page.keyboard.insertText('Дополнение. ');
 await page.keyboard.press('Control+s');
 await page.waitForFunction(()=>!document.querySelector('#focusSave').classList.contains('dirty-save'));
 const focusSaved=await page.evaluate(()=>Object.fromEntries(testFiles));
 assert.match(focusSaved['translation/t.md'],/Дополнение\. /);assert.match(focusSaved['translation/t.md'],/custom: сохранить/);
 assert.equal(focusSaved['source/t.md'],workAr);
 const beforeSwitch=await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
 await page.locator('#focusMatch').click();assert.equal(await page.evaluate(()=>alignment.mode),'match');
 assert.equal(await page.locator('[data-role="translation"] .pair-picker').isVisible(),true);
 assert.equal(await page.evaluate(()=>alignmentPairId()),'s002');
 await page.locator('#pairWork').click();
 assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value)),beforeSwitch);
 await page.keyboard.press('Escape');
 assert.equal(await page.evaluate(()=>alignment.mode),null);
 assert.deepEqual(await page.evaluate(()=>({side:document.querySelector('.layout').className,heads:els.panes.classList.contains('heads-hidden')})),initialUI);
 assert.equal(await page.locator('#mdTools').count(),1);
 assert.equal(await page.locator('#rail-pane-actions #mdTools').isVisible(),true);
 await page.locator('#focusBtn').click();
 await page.locator('#rail-pane-actions #normalAddFootnote').click();
 assert.equal(await page.evaluate(()=>alignment.mode),'focus');
 assert.ok(await page.locator('#rail-pane-footnotes #nearFootnoteText').isVisible());
 await page.locator('#rail-tab-actions').click();
 assert.match(await page.evaluate(()=>alignmentSlot('translation').editor.value),/\[\^1\]:/);
 // Missing IDs are never treated as a corresponding original in work focus.
 await fixture('<!-- s099 -->\n'+ar,'<!-- s001 -->\n'+ru);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor,pos=alignmentSectors('translation')[0].start;ed.focus();ed.setSelectionRange(pos,pos);});
 await page.locator('#focusBtn').click();
 assert.equal(await page.evaluate(()=>alignment.picks.source),null);
 assert.match(await page.locator('#focusStatus').innerText(),/без связи/);
 assert.equal(await page.locator('[data-role="source"] .focus-empty').isVisible(),true);
 // A long paragraph stays selected when scrolling within or beyond its text.
 await fixture(longAr,longRu);
 await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(ed.value.indexOf('Длинный'),ed.value.indexOf('Длинный'));});
 await page.locator('#focusBtn').click();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 await page.evaluate(()=>{const s=alignmentSlot('translation'),sec=alignmentSectors('translation')[1];s.alignmentScrollExpected=null;s.editor.scrollTop=caretTopInBackdrop(s.backdrop,sec.start);});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 assert.equal(await page.evaluate(()=>alignmentPairId()),'s001');
 // Mobile editors stack, stay inside their wrappers, and masks do not cover selected text.
 await fixture();await page.locator('#alignmentBtn').click();
 await page.locator('[data-role="translation"] [data-pair-extend="1"]').click();
 await page.locator('#pairPin').click();await page.setViewportSize({width:390,height:844});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r)))));
 const mobile=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,panes:PAIR_ROLES.map(r=>{
  const s=alignmentSlot(r),box=s.editor.getBoundingClientRect(),last=[...s.backdrop.querySelectorAll('.sec-active')].at(-1).getBoundingClientRect();
  return{top:box.top,bottom:box.bottom,height:box.height,wrap:s.editor.parentElement.clientHeight,textBottom:last.bottom,maskTop:s.pairBottom.getBoundingClientRect().top};
 })}));
 assert.ok(mobile.width<=mobile.viewport);
 assert.ok(mobile.panes[1].top>=mobile.panes[0].bottom);
 assert.ok(mobile.panes.every(p=>Math.abs(p.height-p.wrap)<1 && p.maskTop>=p.textBottom));
 await page.locator('#pairWork').click();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const workMobile=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,boxes:PAIR_ROLES.map(r=>alignmentSlot(r).editor.getBoundingClientRect().toJSON())}));
 assert.ok(workMobile.width<=workMobile.viewport);
 assert.ok(workMobile.boxes[1].top>=workMobile.boxes[0].bottom);
 await page.setViewportSize({width:1440,height:960});
 assert.deepEqual(errors,[]);
 if(process.env.SCREENSHOT_DIR){
  await fixture();await page.locator('#alignmentBtn').click();await ruTo.fill('2');await ruTo.press('Tab');await page.locator('#pairPin').click();
  await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'matching-implemented.png')});
  await page.locator('#pairWork').click();
  await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'work-focus-implemented.png')});
  await page.locator('#focusMatch').click();
  await page.locator('[data-pair-mode="rows"]').click();
  await page.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'rows-implemented.png')});
 }
 console.log('PASS: headings, 1:N/N:1 pairs, atomic undo, save/reopen, review invalidation, native undo, rows, scroll, exact anchors, Arabic integrity, export, mobile layout, separate work focus, cursor entry, compact layout, formatting, focus navigation/save/exit, legacy ordinal pairing, mixed anchors, count changes and undo.');
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
