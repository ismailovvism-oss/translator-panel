// Recovery UI with in-memory files, isolated browser storage and no network.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
  // These steps test the manual model (drafts wait for «Сохранить»), so autosave is off.
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  async function fixture(id,role,base,draft,disk){
   await page.evaluate(async({id,role,base,draft,disk})=>{
    await notebookOpen('test',null,id);state.mode='folder';state.layout=[{role:'source'},{role:'translation'}];
    window.files=new Map([['source',role==='source'?disk:'التَّوْحِيدُ أَصْلٌ.'],['translation','---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n'+(role==='translation'?disk:'Перевод.')+'\n']]);
    window.writes=[];
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push([h,t]);files.set(h,t);},ensureWrite:async()=>true};
    state.blocks=[{label:'390-395',title:'Тест',status:'draft',srcHandle:'source',trHandle:'translation'}];
    const key=draftKey('390-395',role);notebook.data.docs[key]={label:'390-395',slot:role,text:draft,base,at:Date.now()};
    notebookPersist();await openBlock(state.blocks[0]);
    window.originalEditor=alignmentSlot(role).editor;
   },{id,role,base,draft,disk});
  }
  // A saved copy can survive until next load, with an old base and trailing LF.
  await fixture('already-saved','translation','Старое.','Новое.\n\n','Новое.');
  assert.equal(await page.locator('#draftConflictNotice').isVisible(),false);
  assert.equal(await page.evaluate(()=>notebook.conflicts.size),0);
  assert.equal(await page.evaluate(()=>notebook.data.docs['390-395 translation']),undefined);
  assert.ok(await page.evaluate(()=>notebook.data.history.some(h=>h.text==='Новое.\n\n')));
  // A snapshot with no edits is an old version, not an unsaved competing draft.
  await fixture('unchanged-copy','translation','Было.','Было.','Стало.');
  assert.equal(await page.locator('#draftConflictNotice').isVisible(),false);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Стало.');
  for(const role of ['source','translation']){
   const base=role==='source'?'التَّوْحِيدُ أَصْلٌ.\n\nثَانِي فِقْرَةٍ.':'Первый абзац.\n\nВторой абзац.';
   const draft=base+(role==='source'?'\n\nزِيَادَةٌ.':'\n\nМоя фраза.');
   const disk=base.replace(role==='source'?'أَصْلٌ':'Первый',role==='source'?'أَصْلُ الدِّينِ':'Исправленный');
   await fixture('real-'+role,role,base,draft,disk);
   assert.equal(await page.locator('#draftConflictNotice').isVisible(),true);
   assert.ok((await page.locator('#draftConflictNotice').textContent()).includes(role==='source'?'оригинал':'перевод'));
   const diskBefore=await page.evaluate(()=>[...files]);
   await page.locator('#draftConflictNotice button').click();
   await page.waitForSelector('.draft-difference');
   assert.equal(await page.locator('.draft-difference').count(),2);
   assert.ok((await page.locator('#workbenchContent').textContent()).includes(role==='source'?'زِيَادَةٌ.':'Моя фраза.'));
   assert.deepEqual(await page.evaluate(()=>[...files]),diskBefore,'comparison is read-only');
   if(process.env.DRAFT_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.DRAFT_SCREENSHOT_DIR,role+'-comparison.png')});
   await page.getByRole('button',{name:'Взять черновик в редактор',exact:true}).click();
   assert.equal(await page.evaluate(role=>alignmentSlot(role).editor.value,role),draft);
   assert.equal(await page.locator('#draftConflictNotice').isVisible(),false);
   assert.equal(await page.evaluate(role=>alignmentSlot(role).editor===originalEditor,role),true);
   assert.deepEqual(await page.evaluate(()=>[...files]),diskBefore,'choice does not save');
   await page.keyboard.press('Control+z');assert.equal(await page.evaluate(role=>alignmentSlot(role).editor.value,role),disk);
   await page.keyboard.press('Control+Shift+z');assert.equal(await page.evaluate(role=>alignmentSlot(role).editor.value,role),draft);
   await page.evaluate(role=>role==='source'?saveSource(alignmentSlot(role)):saveTranslation(alignmentSlot(role)),role);
   assert.equal(await page.evaluate(()=>writes.length),1);
   assert.ok(await page.evaluate(({role,disk})=>notebook.data.history.some(h=>h.slot===role&&h.text===disk),{role,disk}));
  }
  // New edits don't erase the unresolved copy; it survives reopening.
  await fixture('continued-work','translation','Основа.','Старая моя правка.','Файл сейчас.');
  await page.evaluate(()=>{const s=alignmentSlot('translation');replaceEditorRange(s,0,s.editor.value.length,'Новая моя правка.');});
  assert.equal(await page.evaluate(()=>notebook.data.conflictCopies['390-395 translation'].text),'Старая моя правка.');
  assert.equal(await page.locator('#draftConflictNotice').isVisible(),true);
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>notebook.data.docs['390-395 translation']),undefined,'undo to disk leaves no stale active draft');
  assert.equal(await page.evaluate(()=>notebook.data.conflictCopies['390-395 translation'].text),'Старая моя правка.');
  await page.keyboard.press('Control+Shift+z');
  const savedFiles=await page.evaluate(()=>{notebookCapture(true);return [...files];});
  await page.reload();await page.waitForSelector('.editor');
  await page.evaluate(async savedFiles=>{
   await notebookOpen('test',null,'continued-work');state.mode='folder';state.layout=[{role:'source'},{role:'translation'}];
   window.files=new Map(savedFiles);window.writes=[];
   state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push([h,t]);files.set(h,t);},ensureWrite:async()=>true};
   state.blocks=[{label:'390-395',title:'Тест',status:'draft',srcHandle:'source',trHandle:'translation'}];await openBlock(state.blocks[0]);
  },savedFiles);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Новая моя правка.');
  assert.equal(await page.locator('#draftConflictNotice').isVisible(),true);
  await page.locator('#draftConflictNotice button').click();await page.waitForSelector('.draft-difference');
  assert.equal(await page.getByRole('button',{name:'Продолжить с текущими правками',exact:true}).count(),1);
  await page.evaluate(()=>files.set('translation',files.get('translation').replace('Файл сейчас.','Ещё новее.')));
  await page.getByRole('button',{name:'Оставить версию файла',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#draftComparisonStatus').textContent.includes('после сравнения'));
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Новая моя правка.');
  await page.getByRole('button',{name:'Обновить сравнение',exact:true}).click();await page.waitForSelector('.draft-difference');
  await page.getByRole('button',{name:'Оставить версию файла',exact:true}).click();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Ещё новее.');
  assert.equal(await page.evaluate(()=>writes.length),0);
  assert.equal(await page.locator('#draftConflictNotice').isVisible(),false);
  const history=await page.evaluate(()=>notebook.data.history.map(h=>h.text));
  for(const text of ['Старая моя правка.','Новая моя правка.','Ещё новее.'])assert.ok(history.includes(text),text);
  // Diff hunks reconstruct exact text, including repeats, whitespace and Arabic marks.
  assert.equal(await page.evaluate(()=>{
   let seed=42;const pick=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return ['', 'a', '  ', 'بِسْمِ اللَّهِ', 'Повтор', '<script>'][seed%6];};
   for(let n=0;n<300;n++){
    const a=Array.from({length:1+n%21},pick),b=Array.from({length:1+n%19},pick),out=[];let at=0;
    for(const h of draftDifference(a.join('\n'),b.join('\n'))){out.push(...a.slice(at,h.a),...h.right);at=h.a+h.left.length;}
    out.push(...a.slice(at));if(out.join('\n')!==b.join('\n'))return false;
   }return true;
  }),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: false recovery conflicts; exact changed fragments; Arabic integrity; no implicit disk writes; explicit choices with native undo; retained competing drafts; stale disk guards; lossless diff reconstruction.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
