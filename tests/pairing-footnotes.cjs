const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  await page.evaluate(async()=>{
   await notebookOpen('test',null,'footnote-rules');state.mode='folder';state.layout=[{role:'source'},{role:'translation'}];
   window.files=new Map([['ar','التَّوْحِيدُ أَصْلٌ.[^1]\n\nثَانِي فِقْرَةٍ.\n\n[^1]: حَاشِيَةُ الْمُؤَلِّفِ.'],
    ['ru','Основа.[^1][^ed-1]\n\nВторой абзац.\n\n---\n\n[^1]: Авторская сноска.\nПродолжение с огласовками: أَصْلٌ.\n\n    Ещё часть сноски.\n\n[^ed-1]: Редакторская. ==?Уточнить сноску==']]);
   state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};
   state.blocks=[{label:'test',srcHandle:'ar',trHandle:'ru',status:'draft'}];await openBlock(state.blocks[0]);
   focusPick('translation',0);alignmentMode('focus');
   window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);window.originalText=originalEditors.map(e=>e.value);
  });
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSectors(r).length)),[2,2]);
  assert.equal(await page.evaluate(()=>chapterIssues().filter(i=>i.kind==='pair').length),0);
  assert.equal(await page.evaluate(()=>chapterIssues().filter(i=>i.kind==='footnote').length),0);
  assert.equal(await page.evaluate(()=>chapterIssues().filter(i=>i.kind==='question').length),1);
  assert.ok(await page.evaluate(()=>renderPreviewHtml(alignmentSlot('translation').editor.value).includes('Редакторская.')));
  assert.equal(await page.evaluate(()=>sectorAtCaret(parseBlocks(originalText[1]),originalText[1].indexOf('[^ed-1]:'))),null);
  async function setting(mode,separators=true){
   await page.evaluate(()=>showPairingSettings());await page.locator('#pairingFootnotes').selectOption(mode);
   await page.locator('#pairingSeparators').setChecked(separators);
   if(process.env.QUESTION_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.QUESTION_SCREENSHOT_DIR,'pairing-settings.png')});
   await page.getByRole('button',{name:'Применить',exact:true}).click();
  }
  await setting('editorial');
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSectors(r).length)),[3,3]);
  assert.equal(await page.evaluate(()=>chapterIssues().filter(i=>i.kind==='pair').length),0);
  assert.equal(await page.evaluate(()=>alignmentSectors('translation').some(s=>originalText[1].slice(s.start,s.end).includes('Редакторская.'))),false);
  await setting('include',false);
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSectors(r).length)),[3,5]);
  await setting('skip');
  assert.deepEqual(await page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSectors(r).length)),[2,2]);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===originalEditors[i]&&alignmentSlot(r).editor.value===originalText[i])),true);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.some(r=>slotDirty(alignmentSlot(r)))),false);
  // Changing the preference does not reset native text undo.
  await page.evaluate(()=>{const s=alignmentSlot('translation');replaceEditorRange(s,0,0,'Добавление. ');});
  await setting('include');await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),await page.evaluate(()=>originalText[1]));
  // Contract-format footnotes and their references are recognized, not counted as paragraphs.
  await setting('skip');
  assert.deepEqual(await page.evaluate(()=>{
   const text='<!-- s001 -->\nТекст.[^1]\n\n<!-- fn1 -->\nСноска.\n\nЕщё абзац сноски.\n\n<!-- s002 -->\nОсновной текст.';
   return sectorsOf(parseBlocks(text)).map(s=>text.slice(s.start,s.end));
  }),['Текст.[^1]','Основной текст.']);
  // Neither blank lines nor ordinary paragraphs after a Markdown note are swallowed.
  assert.deepEqual(await page.evaluate(()=>{
   const text='Первый.\n\n[^1]: Сноска.\n\nВторой.';return sectorsOf(parseBlocks(text)).map(s=>text.slice(s.start,s.end));
  }),['Первый.','Второй.']);
  assert.equal(await page.evaluate(()=>{
   const text='Текст.\n\n## Примечания\n\n[^1]: Сноска.';return parseBlocks(text).find(b=>b.type==='heading').unpaired;
  }),true,'heading of ignored notes is not an orphan main heading');
  await page.evaluate(()=>showQuestionQueue());await page.waitForSelector('[data-questions-ready=true]');
  assert.equal(await page.locator('.question-card').count(),1,'ignored footnote still contributes open questions');
  assert.deepEqual(errors,[]);
  console.log('PASS: configurable Markdown and Contract footnotes, editorial convention, separators, continued notes, question retention, preview preservation, editor/text/undo integrity.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
