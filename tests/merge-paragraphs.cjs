// Three-way paragraph merge used when the other device changed the same file:
// different paragraphs combine, the same place is a conflict, nothing is guessed.
// The merged text replaces the editor content with caret and native undo kept.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const doc=(...p)=>p.join('\n\n');
const base=doc('<!-- s001 -->\n## Заголовок\n\nПервый.','<!-- s002 -->\nВторой.','<!-- s003 -->\nТретий.');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  const merge=(b,o,t)=>page.evaluate(([b,o,t])=>mergeThree(b,o,t),[b,o,t]);
  const edit=(s,from,to)=>s.replace(from,to);
  // Different paragraphs: both kept.
  assert.equal(await merge(base,edit(base,'Первый.','Первый, здесь.'),edit(base,'Третий.','Третий, там.')),edit(edit(base,'Первый.','Первый, здесь.'),'Третий.','Третий, там.'));
  // One side unchanged, or the same change on both: that change.
  assert.equal(await merge(base,base,edit(base,'Второй.','Второй!')),edit(base,'Второй.','Второй!'));
  assert.equal(await merge(base,edit(base,'Второй.','Второй!'),edit(base,'Второй.','Второй!')),edit(base,'Второй.','Второй!'));
  // The same paragraph changed differently: a conflict, never a guess.
  assert.equal(await merge(base,edit(base,'Второй.','Второй А.'),edit(base,'Второй.','Второй Б.')),null);
  // A paragraph inserted on one side, another edited on the other.
  const inserted=edit(base,'<!-- s003 -->','Новый абзац.\n\n<!-- s003 -->');
  assert.equal(await merge(base,edit(base,'Первый.','Первый, здесь.'),inserted),edit(inserted,'Первый.','Первый, здесь.'));
  // A deleted paragraph on one side, an edit elsewhere on the other.
  const removed=base.replace('\n\n<!-- s002 -->\nВторой.','');
  assert.equal(await merge(base,removed,edit(base,'Третий.','Третий, там.')),edit(removed,'Третий.','Третий, там.'));
  // Deleting a paragraph the other side edited is the same place.
  assert.equal(await merge(base,removed,edit(base,'Второй.','Второй, там.')),null);
  // A review mark on one pair and a text edit of another pair: both kept.
  const marked=edit(base,'<!-- s003 -->','<!-- vychitka-reviewed s003 0123456789abcdef -->\n<!-- s003 -->');
  assert.equal(await merge(base,marked,edit(base,'Первый.','Первый, там.')),edit(marked,'Первый.','Первый, там.'));
  // A review mark and a text edit of the same pair: the same place (the mark would be stale).
  assert.equal(await merge(base,marked,edit(base,'Третий.','Третий, там.')),null);
  // A heading (its own block) and the paragraph text below it: both kept.
  assert.equal(await merge(base,edit(base,'## Заголовок','## Новый заголовок'),edit(base,'Первый.','Первый, там.')),edit(edit(base,'## Заголовок','## Новый заголовок'),'Первый.','Первый, там.'));
  // Adjacent lines with nothing unchanged between them: a conflict, as in git.
  assert.equal(await merge('а\nб\nв','А\nб\nв','а\nБ\nв'),null);
  // Arabic letters and diacritics come through byte for byte.
  const ar=doc('<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.','<!-- s002 -->\nثَانِي فِقْرَةٍ.');
  assert.equal(await merge(ar,edit(ar,'أَصْلٌ','أَصْلٌ عَظِيمٌ'),edit(ar,'ثَانِي','الثَّانِيَةُ')),edit(edit(ar,'أَصْلٌ','أَصْلٌ عَظِيمٌ'),'ثَانِي','الثَّانِيَةُ'));
  // Huge unrelated rewrites are not merged.
  const big=n=>Array.from({length:n},(_,i)=>'Строка '+i).join('\n');
  assert.equal(await merge(big(2500),big(2500).replace(/Строка/g,'Своя'),big(2500).replace(/Строка/g,'Чужая')),null);

  // The merged text enters the editor: caret stays in the user's paragraph, Ctrl+Z works.
  await page.evaluate(async base=>{
   await notebookOpen('test',null,'merge-editor');window.files=new Map([['ar','<!-- s001 -->\nأ.\n\n<!-- s002 -->\nب.\n\n<!-- s003 -->\nج.'],['ru',base]]);
   state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
   state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true,getFile:async dir=>dir==='source'?'ar':'ru'};
   state.layout=[{role:'source'},{role:'translation'}];
   state.blocks=[{label:'test',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'}];
   await openBlock(state.blocks[0]);
  },base);
  const caret=await page.evaluate(()=>{const s=alignmentSlot('translation'),i=s.editor.value.indexOf('Второй.')+6;s.editor.focus();s.editor.setSelectionRange(i,i);return i;});
  await page.keyboard.insertText(' мой');
  const mine=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  const merged=await page.evaluate(m=>{const t=mergeThree(m.replace(' мой',''),m,m.replace(' мой','').replace('Первый.','Первый с телефона.').replace('Третий.','Третий с телефона.'));mergeIntoEditor(alignmentSlot('translation'),t);return t;},mine);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),merged);
  assert.ok(merged.includes('Второй мой.')&&merged.includes('Первый с телефона.')&&merged.includes('Третий с телефона.'));
  const shift='Первый с телефона.'.length-'Первый.'.length;
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.selectionStart),caret+' мой'.length+shift,'caret right after the typed word');
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),mine,'native undo returns the text before the merge');
  assert.deepEqual(errors,[]);
  console.log('PASS: paragraph merge — different paragraphs, insertions, deletions, review marks, same place and adjacent lines as conflicts, Arabic intact, size limit; editor keeps caret and native undo.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
