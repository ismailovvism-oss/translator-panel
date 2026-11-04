// Isolated Edge/Chrome, in-memory files. No user books or API requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='أَوَّلُ فِقْرَةٍ. ثَانِي جُمْلَةٍ. ثَالِثُ جُمْلَةٍ.\n\nالفِقْرَةُ التَّالِيَةُ.';
const ru='# Русский заголовок\n\nПервое предложение. Второе предложение. Третье предложение.\n\nСледующий абзац.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  async function fixture(source=ar,translation=ru){
   await page.evaluate(async({source,translation})=>{
    alignmentMode('off');await notebookOpen('test',null,crypto.randomUUID());
    window.files=new Map([['ar',source],['ru','---\ntitle: Тест\ncustom: сохранить\n---\n\n'+translation]]);
    window.writes=0;
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes++;files.set(h,t);},ensureWrite:async()=>true};
    state.mode='folder';state.drafts.clear();state.layout=[{role:'source'},{role:'translation'}];
    state.current={label:'test',title:'Тест',srcHandle:'ar',trHandle:'ru'};state.blocks=[state.current];
    await renderSlots({reload:true});focusPick('translation',0);alignmentMode('focus');focusEditor();
    window.editors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   },{source,translation});
  }
  const texts=()=>page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
  const pairs=()=>page.evaluate(()=>reviewCatalogue().entries.map(p=>({p:workPair(p),reviewed:p.reviewed})));
  async function carets(a='ثَانِي',b='Второе'){
   // Keep both real textarea selections through focus/blur and menu clicks.
   for(const [role,needle] of [['source',a],['translation',b]]){
    await page.locator(`[data-role=${role}] .editor`).focus();
    await page.evaluate(({role,needle})=>{const ed=alignmentSlot(role).editor,pos=typeof needle==='number'?needle:ed.value.indexOf(needle);ed.setSelectionRange(pos,pos);ed.dispatchEvent(new MouseEvent('click',{bubbles:true}));},{role,needle});
   }
  }
  async function split(){await page.locator('#focusWorkMenu > summary').click();await page.locator('#focusSplitPair').click();}
  await fixture();
  await page.evaluate(()=>{
   for(const entry of reviewCatalogue().entries)reviewSet(workPair(entry),true);
   const next=workPair(reviewCatalogue().entries[1]);notebook.data.notes.push({id:'next',pair:next,text:'Вопрос к следующему',resolved:true});
   reviewStateChanged();
  });
  // Review lines sit before each pair; the split keeps them in place.
  const reviewedTexts=await texts();assert.equal(reviewedTexts[0],ar);
  assert.equal(await page.evaluate(t=>reviewStripMarks(t),reviewedTexts[1]),ru);
  await carets();await split();
  assert.deepEqual(await texts(),[ar.replace(' ثَانِي','\n\nثَانِي'),reviewedTexts[1].replace(' Второе','\n\nВторое')]);
  let list=await pairs();assert.equal(list.length,3);assert.deepEqual(list.map(p=>p.reviewed),[false,false,true]);
  assert.equal(list[0].p.id,null);assert.match(list[0].p.translation,/^# Русский заголовок/);
  assert.ok(!list[1].p.translation.includes('#'));
  assert.equal(await page.evaluate(()=>workPairNote(workPair(reviewCatalogue().entries[2])).id),'next');
  assert.equal(await page.evaluate(()=>writes),0);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===editors[i])),true);
  const splitTexts=await texts();
  // Undo regular typing first, then undo/redo the split on both sides together.
  await page.keyboard.insertText('Правка. ');await page.keyboard.press('Control+z');assert.deepEqual(await texts(),splitTexts);
  await page.keyboard.press('Control+z');assert.deepEqual(await texts(),reviewedTexts);
  assert.deepEqual((await pairs()).map(p=>p.reviewed),[true,true]);
  await page.keyboard.press('Control+Shift+z');assert.deepEqual(await texts(),splitTexts);
  assert.deepEqual((await pairs()).map(p=>p.reviewed),[false,false,true]);
  // Repeated splits have compound undo/redo; regular caret movement adds no history.
  await page.locator('#focusNext').click();await carets('ثَالِثُ','Третье');await split();
  const twice=await texts();assert.equal((await pairs()).length,4);
  await page.keyboard.press('Control+z');assert.deepEqual(await texts(),splitTexts);
  await page.keyboard.press('Control+z');assert.deepEqual(await texts(),reviewedTexts);
  await page.keyboard.press('Control+y');assert.deepEqual(await texts(),splitTexts);
  await page.keyboard.press('Control+y');assert.deepEqual(await texts(),twice);
  // Chromium has a document-wide undo stack: a later edit in another field
  // must never be overwritten or mistaken for either half of the split.
  await page.evaluate(()=>{const t=document.createElement('textarea');t.id='otherField';t.value='Вопрос';document.body.append(t);t.focus();t.setSelectionRange(t.value.length,t.value.length);document.execCommand('insertText',false,' дополнен');alignmentSlot('translation').editor.focus();});
  await page.locator('#focusWorkMenu > summary').click();await page.locator('#focusUndoSplit').click();
  assert.deepEqual(await texts(),twice);assert.equal(await page.locator('#otherField').inputValue(),'Вопрос дополнен');
  await page.locator('[data-role=translation] .editor').focus();await page.keyboard.press('Control+z');
  assert.deepEqual(await texts(),twice);assert.equal(await page.locator('#otherField').inputValue(),'Вопрос');
  await page.keyboard.press('Control+z');assert.deepEqual(await texts(),splitTexts);
  await page.evaluate(()=>document.querySelector('#otherField').remove());
  // An invalid caret must not change either side. No split inside words/diacritics/headings/selection.
  for(const kind of ['word','mark','heading','start','end','selection','inline']){
   await fixture(ar,kind==='inline'?ru.replace('Второе предложение.','**Второе предложение.**'):ru);await carets();
   await page.evaluate(kind=>{
    const ed=alignmentSlot(kind==='mark'?'source':'translation').editor;
    let at=kind==='word'?ed.value.indexOf('Второе')+2:kind==='mark'?ed.value.indexOf('ثَانِي')+1:kind==='heading'?3:
      kind==='start'?sectorsOf(parseBlocks(ed.value))[0].start:kind==='end'?sectorsOf(parseBlocks(ed.value))[0].end:
      kind==='inline'?ed.value.indexOf('предложение.',ed.value.indexOf('Второе')):ed.selectionStart;
    ed.setSelectionRange(at,at+(kind==='selection'?4:0));
   },kind);
   const before=await texts();await split();assert.deepEqual(await texts(),before,kind);
   await page.evaluate(()=>closeUIMenus());
  }
  // Explicit N:M linkage, metadata and unique ID; adjacent saved links untouched.
  const source='<!-- s001 -->\n'+ar.replace('\n\n','\n\n<!-- s009 -->\n');
  const translation='<!-- s001a -->\n# Русский заголовок\n\nПервое предложение.\n\n<!-- s001b -->\n## Подтема\n\nВторое предложение. Третье предложение.\n\n<!-- s009 -->\nСледующий абзац.';
  await fixture(source,translation);
  await page.evaluate(()=>{const p=workPair();notebook.data.notes.push({id:'own',pair:p,text:'Уточнить',resolved:true});alignmentReview();focusPick('translation',0);alignmentRefresh();});
  const anchoredBefore=await texts();
  await carets('ثَانِي','## Подтема');await split();
  list=await pairs();assert.deepEqual(list.map(x=>x.p.id),['s001','s010','s009']);
  assert.equal(list[0].reviewed,false);assert.equal(list[1].reviewed,false);
  assert.match(list[1].p.translation,/^## Подтема/);
  assert.deepEqual(await page.evaluate(()=>alignment.picks),{source:{from:0,to:0},translation:{from:0,to:0}});
  assert.equal(await page.evaluate(()=>workPairNote(workPair()).id),'own');
  const strip=t=>t.replace(/^<!-- (?:s\d+[a-z]?|vychitka-reviewed[^\n]*) -->\n/gm,'').replace(/\s+/gu,'');
  const anchoredSplit=await texts();assert.equal(strip(anchoredSplit[0]),strip(source));assert.equal(strip(anchoredSplit[1]),strip(translation));
  await page.evaluate(()=>{notebook.data.notes.find(n=>n.id==='own').text='Дополненный вопрос';});
  await page.locator('#focusWorkMenu > summary').click();await page.locator('#focusUndoSplit').click();
  assert.deepEqual(await texts(),anchoredBefore);
  assert.equal(await page.evaluate(()=>workPairNote(workPair()).text),'Дополненный вопрос');
  assert.equal((await pairs())[0].reviewed,true);
  await page.keyboard.press('Control+y');assert.deepEqual(await texts(),anchoredSplit);
  await page.keyboard.press('Control+s');assert.equal(await page.evaluate(()=>writes),2);
  assert.match(await page.evaluate(()=>files.get('ru')),/custom: сохранить/);
  await page.evaluate(async()=>{state.drafts.clear();await renderSlots({reload:true});focusPick('translation',0);alignmentMode('focus');});
  assert.deepEqual((await pairs()).map(x=>x.p.id),['s001','s010','s009']);
  // A multi-part right group keeps its subanchors and all Arabic characters.
  await fixture('<!-- s002a -->\n'+ar.split('\n\n')[0]+'\n\n<!-- s002b -->\n'+ar.split('\n\n')[1],
    '<!-- s002a -->\n'+ru.split('\n\n').slice(0,2).join('\n\n')+'\n\n<!-- s002b -->\n'+ru.split('\n\n')[2]);
  await carets();await split();
  list=await pairs();assert.deepEqual(list.map(x=>x.p.id),['s002','s003']);
  assert.deepEqual(await page.evaluate(()=>alignmentGroup('source','s003')),{from:1,to:2});
  assert.match((await texts())[0],/s003a/);assert.match((await texts())[0],/s003b/);
  if(process.env.SPLIT_SCREENSHOT_DIR){await page.locator('#focusWorkMenu > summary').click();await page.screenshot({path:path.join(process.env.SPLIT_SCREENSHOT_DIR,'split-pair-menu.png')});}
  assert.deepEqual(errors,[]);
  console.log('PASS: paired split via retained carets; ordinal + N:M anchors; headings/Arabic integrity; no partial edits; review/question migration; compound undo/redo + typing + repeated splits; explicit save/reopen; unchanged editors.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
