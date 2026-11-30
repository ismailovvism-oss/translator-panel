// Visible actions in ordinary/focus modes; isolated books, no user files or API calls.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const arabicFootnote='تَعْلِيقٌ عَلَى الْفِقْرَةِ الْأُولَى.';
const ar=Array.from({length:5},(_,i)=>`<!-- s00${i+1} -->\n`+'نَصٌّ عَرَبِيٌّ لِلْمُرَاجَعَةِ. '.repeat(6+i)+(i===0?'[^1]':'')).join('\n\n')+'\n\n[^1]: '+arabicFootnote;
const ru=Array.from({length:5},(_,i)=>`<!-- s00${i+1} -->\n`+'Текст перевода для внимательной вычитки. '.repeat(5+i)+(i===1?'==?Уточнить термин==':'')).join('\n\n').trimEnd();
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];let api=0;
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().includes('openrouter.ai'))api++;});
  await page.route(/^https?:/,route=>route.abort());
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  async function fixture(id="action-rail"){
   await page.evaluate(async({ar,ru,id})=>{
    await notebookOpen('test',null,id);window.writes=[];const files=new Map([['ar',ar],['ru',ru]]);
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'390-395',title:'Правая панель',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);alignmentMode('off');notebook.data.hideServiceMarks=true;refreshNormalWork();
    for(const s of state.slots)if(s.editor)updateBackdrop(s);
    window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   },{ar,ru,id});await settle();
  }
  const pick=async index=>{await page.evaluate(i=>normalOpenEntry(reviewCatalogue().entries[i]),index);await settle();};
  const stateOfEditors=()=>page.evaluate(()=>PAIR_ROLES.map(r=>{const e=alignmentSlot(r).editor;return {text:e.value,start:e.selectionStart,end:e.selectionEnd};}));
  const rail=page.locator('#actionRail');
  const tab=name=>rail.locator('#rail-tab-'+name);
  const pane=name=>rail.locator('#rail-pane-'+name);
  async function expectTab(name){
   assert.equal(await tab(name).getAttribute('aria-selected'),'true');
   assert.equal(await tab(name).getAttribute('aria-controls'),'rail-pane-'+name);
   assert.equal(await pane(name).isVisible(),true);
   assert.equal(await rail.getByRole('tab',{selected:true}).count(),1);
  }
  async function expectDocked(){
   const [column,book,tool]=await Promise.all([rail.boundingBox(),page.locator('#panes').boundingBox(),rail.locator('#workbench:visible, #rail-footnote-editor:visible:not(:empty)').first().boundingBox()]);
   assert.ok(column&&book&&tool,'The book and the docked tool must both be visible');
   assert.ok(book.x+book.width<=column.x+1,'The right column overlaps the book');
   assert.ok(tool.x>=column.x-1&&tool.x+tool.width<=column.x+column.width+1,'The tool extends outside the right column');
  }
  const shot=async name=>{if(process.env.ACTION_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.ACTION_SCREENSHOT_DIR,name+'.png')});};
  await fixture();await pick(0);assert.equal(await rail.isVisible(),true);
  await expectTab('actions');assert.equal(await rail.getByRole('tab').count(),5);
  for(const id of ['railNavigation','railNotes','railHelp','railAppearance']){
   assert.ok(await pane('actions').locator('#'+id).isVisible(),id);
  }
  assert.ok(await pane('actions').locator('#mdTools').isVisible());
  for(const id of ['normalFirstPending','normalPrev','normalReview','normalNext','normalPending','normalReturn','normalQuestion','normalSectionQuestions','normalFootnotes','normalAddFootnote','normalAI','normalCompare','normalChapterCheck','normalGlossary','normalSplit','normalMarks','normalGuideToggle']){
   assert.equal(await rail.locator('#'+id).isVisible(),true,id);assert.equal(await page.locator('[id="'+id+'"]').count(),1,id);
  }
  // With the captions collapsed, the same controls remain discoverable by pointer and keyboard.
  const firstPending=rail.locator('#normalFirstPending'),hint=page.locator('#railToolHint[role="tooltip"]');
  assert.equal(await rail.getByRole('button',{name:/к первой непроверенн/i}).getAttribute('id'),'normalFirstPending');
  await firstPending.hover();
  await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/непроверенн/i);
  await page.mouse.move(0,0);
  await hint.waitFor({state:'hidden'});
  const pendingFilter=page.locator('#normalPending');
  await pendingFilter.focus();await page.keyboard.press('Shift+Tab');await page.keyboard.press('Tab');
  assert.ok(await pendingFilter.evaluate(el=>el===document.activeElement));
  await hint.waitFor({state:'visible'});
  assert.match(await hint.innerText(),/проверенн/i);
  await page.keyboard.press('Escape');
  await hint.waitFor({state:'hidden'});
  const bounds=await page.evaluate(()=>{const rail=$('actionRail').getBoundingClientRect(),p=els.panes.getBoundingClientRect(),b=$('normalReview').getBoundingClientRect();return {railLeft:rail.left,right:rail.right,paneRight:p.right,buttonHeight:b.height,buttonWidth:b.width,overflow:document.documentElement.scrollWidth>innerWidth};});
  assert.ok(bounds.paneRight<=bounds.railLeft&&bounds.right<=1440&&!bounds.overflow,JSON.stringify(bounds));
  assert.ok(bounds.buttonHeight<=34&&bounds.buttonWidth<50,JSON.stringify(bounds));
  // The same column remains in place when moving among actions, references and notes.
  // Clicking a reference opens its whole definition in the rail and preserves the editor caret.
  await page.evaluate(()=>{
   const e=alignmentSlot('source').editor,at=e.value.indexOf('[^1]')+2;
   e.focus();e.setSelectionRange(at,at);e.dispatchEvent(new MouseEvent('click',{bubbles:true}));
  });
  await expectTab('footnotes');assert.equal(await rail.locator('#nearFootnoteText').inputValue(),arabicFootnote);
  assert.equal(await page.evaluate(()=>document.activeElement===alignmentSlot('source').editor),true);
  const ordinaryColumn=await rail.boundingBox();
  await tab('actions').click();await tab('actions').focus();await page.keyboard.press('ArrowRight');
  assert.equal(await tab('footnotes').evaluate(e=>e===document.activeElement),true);
  await page.keyboard.press('Enter');await expectTab('footnotes');
  const footnoteOverview=rail.locator('#rail-footnotes-overview');
  assert.equal(await rail.locator("#nearFootnoteText").inputValue(),arabicFootnote);
  await page.locator('#normalWorkBar #normalNext').click();await expectTab('footnotes');assert.ok(!(await footnoteOverview.innerText()).includes(arabicFootnote));
  await pick(0);assert.ok((await footnoteOverview.innerText()).includes(arabicFootnote));
  const ordinaryEditor=page.locator('[data-role="translation"] .editor');
  await ordinaryEditor.click({position:{x:24,y:24}});await page.mouse.wheel(0,100);await settle();
  await expectTab('footnotes');assert.equal(await ordinaryEditor.evaluate(e=>e===document.activeElement),true);
  await tab('notes').click();await expectTab('notes');
  assert.equal(await rail.locator('#rail-notes-overview').isVisible(),true);
  assert.equal((await rail.boundingBox()).width,ordinaryColumn.width);
  await tab('actions').click();await expectTab('actions');
  // Skip checked pairs without opening any menu, from anywhere in the document.
  await page.evaluate(()=>{for(const i of [0,2])reviewSet(workPair(reviewCatalogue().entries[i]),true);});await pick(4);
  await rail.locator('#normalFirstPending').click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  assert.equal(await page.evaluate(()=>alignment.mode),null);
  assert.equal(await page.locator('#actionRailProgress').innerText(),'Осталось 3 из 5');
  await page.locator('#normalPending').click();assert.equal(await page.locator('#normalPending').getAttribute('aria-pressed'),'true');
  await page.locator('#normalReview').click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),3);
  await page.locator('#normalFirstPending').click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),3);
  await shot('action-rail-normal');
  // The existing footnote command retains the editor caret when invoked from the rail.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('Текст',alignmentSectors('translation')[3].start)+5;s.editor.focus();s.editor.setSelectionRange(at,at);window.noteAt=at;});
  const beforeNote=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  await page.locator('#normalAddFootnote').click();assert.equal(await page.locator('#nearFootnoteText').isVisible(),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value.slice(noteAt,noteAt+4)),'[^1]');
  await expectTab('footnotes');await expectDocked();
  await tab('actions').click();await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),beforeNote);
  // Switch tabs while editing an existing footnote. This independent draft never edits the book.
  await pick(0);await tab('footnotes').click();
  await footnoteOverview.getByRole('button',{name:/Редактировать сноску/}).click();
  const footnoteEditor=rail.locator('#nearFootnoteText');
  assert.equal(await footnoteEditor.inputValue(),arabicFootnote);
  await footnoteEditor.fill('Черновик примечания.');
  await footnoteEditor.evaluate(e=>{window.testFootnoteField=e;e.setSelectionRange(2,8);});
  await tab('actions').click();await expectTab('actions');assert.equal(await footnoteEditor.isVisible(),false);
  await tab('footnotes').click();await expectTab('footnotes');await expectDocked();
  assert.equal(await footnoteEditor.inputValue(),'Черновик примечания.');
  assert.deepEqual(await footnoteEditor.evaluate(e=>[e===window.testFootnoteField,e.selectionStart,e.selectionEnd]),[true,2,8]);
  assert.equal((await rail.boundingBox()).width,ordinaryColumn.width);
  assert.equal(await rail.locator('#workbench').isVisible(),false);
  await tab('actions').click();
  // Moving controls, folding and resizing keep the actual editor and selection intact.
  await page.evaluate(()=>{const e=alignmentSlot('translation').editor,at=e.value.indexOf('Текст');e.focus();e.setSelectionRange(at,at+5);});
  const before=await stateOfEditors();await page.locator('#actionRailClose').click();await settle();
  assert.equal(await rail.isVisible(),false);assert.deepEqual(await stateOfEditors(),before);
  assert.equal(await page.locator('#normalWorkBar #normalReview').isVisible(),true);
  await page.locator('#normalWorkMenu > summary').click();assert.equal(await page.locator('#normalFirstPending').isVisible(),true);await page.keyboard.press('Escape');
  await page.reload();await page.waitForSelector('.editor');await fixture();assert.equal(await rail.isVisible(),false);
  await page.locator('#normalActionsToggle').click();await settle();assert.equal(await rail.isVisible(),true);
  const reopenedTranslation=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  await pick(0);await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.insertText('Правка. ');
  await page.locator('#actionRailClose').click();await page.locator('#normalActionsToggle').click();
  await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),reopenedTranslation);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===originalEditors[i])),true);
  // Start a fresh book for the focus navigation checks.
  await fixture('action-rail-focus');
  // The focus uses its own existing navigation/review handlers in the same rail.
  await page.locator('#focusBtn').click();await settle();assert.equal(await rail.isVisible(),true);
  for(const id of ['focusPrev','focusReview','focusNext'])assert.equal(await rail.locator('#'+id).isVisible(),true);
  assert.equal(await page.locator('#normalReview').isVisible(),false);assert.equal(await page.locator('#railAppearance').isVisible(),false);
  await page.locator('#normalFirstPending').click();assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),0);
  await page.locator('#focusReview').click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  await page.locator('#normalSectionQuestions').click();await page.waitForSelector('[data-questions-ready=true]');assert.equal(await page.locator('.question-card').count(),1);
  await expectTab('notes');await expectDocked();await page.locator('#workbenchClose').click();
  await tab('actions').click();await page.locator('#normalQuestion').click();await expectTab('notes');await expectDocked();
  const noteEditor=rail.locator('#pairQuestionText');await noteEditor.fill('Комментарий из правой панели.');
  await tab('actions').click();await expectTab('actions');
  await tab('notes').click();await expectTab('notes');assert.equal(await noteEditor.inputValue(),'Комментарий из правой панели.');
  await shot('action-rail-note-detail');await page.locator('#workbenchClose').click();
  await tab('notes').click();assert.ok((await rail.locator('#rail-notes-overview').innerText()).includes('Комментарий из правой панели.'));
  await tab('actions').click();await page.locator('#normalAI').click();assert.equal(api,0);assert.equal(await page.evaluate(()=>workRequest),null);
  await page.locator('#workbenchClose').click();await shot('action-rail-focus');
  await page.locator('#actionRailClose').click();assert.equal(await page.locator('#focusBar #focusReview').isVisible(),true);
  assert.equal(await page.locator('#focusWorkMenu').isVisible(),true);await page.locator('#focusActionsToggle').click();
  // Mode switches and mobile layout restore the original control locations.
  await page.locator('#focusMatch').click();await settle();assert.equal(await rail.isVisible(),false);
  await page.evaluate(()=>alignmentMode('off'));await settle();assert.equal(await rail.isVisible(),true);
  await page.setViewportSize({width:390,height:844});await settle();assert.equal(await rail.isVisible(),false);
  assert.equal(await page.locator('#normalWorkBar #normalReview').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#normalActionsToggle').click();await tab('footnotes').click();await expectTab('footnotes');
  const narrowRail=await rail.boundingBox(),narrowPanes=await page.locator('#panes').boundingBox();
  assert.ok(narrowPanes.y+narrowPanes.height<=narrowRail.y+1 && narrowRail.x+narrowRail.width<=390);
  await tab('actions').click();await page.locator('#actionRailClose').click();
  await page.setViewportSize({width:1440,height:760});await settle();assert.equal(await rail.isVisible(),true);
  await page.evaluate(()=>document.querySelector('.action-rail-content').scrollTop=10000);await settle();
  assert.equal(await page.locator('#normalGuideToggle').isVisible(),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
  assert.equal(await page.locator('[id="normalReview"]').count(),1);assert.equal(await page.locator('[id="focusReview"]').count(),1);
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);assert.equal(api,0);
  console.log('PASS: rail tabs, keyboard navigation, current paragraph overviews, docked ordinary/focus editors, stable width and draft/selection across tabs, first pending/review/filter, native undo, collapse/persistence, matching/mobile fallback and no network use.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
