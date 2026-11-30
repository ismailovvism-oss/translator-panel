// UI workflows use isolated browser state and an in-memory filesystem.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:960}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  // A fresh browser opens a writable scratchpad before a book or folder is selected.
  const scratch=page.locator('[data-role="translation"] .editor');
  await scratch.fill('Черновик');await scratch.press('Control+a');
  if(!await page.locator('#actionRail').isVisible())await page.locator('#normalActionsToggle').click();
  await page.locator('#rail-tab-actions').click();
  await page.locator('#rail-pane-actions [data-md="italic"]').click();
  assert.equal(await scratch.inputValue(),'*Черновик*');
  await scratch.press('Control+z');assert.equal(await scratch.inputValue(),'Черновик');
  await scratch.fill('');
  const source='أَوَّلُ فِقْرَةٍ، بِكُلِّ حَرَكَاتِهَا.\n\nثَانِي فِقْرَةٍ.';
  const translation='## Заголовок\n\nПервый перевод.\n\nВторой перевод.';
  await page.evaluate(async({source,translation})=>{
   await notebookOpen('test',null,'rail-formatting');
   window.files=new Map([['a',source],['b','---\ntitle: Заголовок\nstatus: draft\ncustom: оставить\n---\n\n'+translation]]);
   state.fs={read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true};state.mode='folder';
   state.current={label:'test',title:'Заголовок',status:'draft',srcHandle:'a',trHandle:'b'};state.blocks=[state.current];
   state.layout=[{role:'source'},{role:'translation'}];await openBlock(state.current);renderCounts();renderList();
  },{source,translation});
  const ed=page.locator('[data-role="translation"] .editor');
  const sourceEd=page.locator('[data-role="source"] .editor');
  assert.equal(await page.locator('#normalFormat,#focusFormat').count(),0);
  assert.ok(await page.locator('#rail-pane-actions #mdTools').isVisible());
  assert.equal(await page.locator('.req-group').first().isVisible(),false);
  assert.equal(await page.locator('#saveAllBtn').isVisible(),true);
  assert.equal(await page.locator('#saveAllBtn').isDisabled(),true);
  const initial=await page.evaluate(()=>({height:document.querySelector('.topbar').offsetHeight,workbar:document.querySelector('#normalWorkBar').offsetHeight,progress:document.querySelector('#sectionReviewProgress').offsetHeight,editor:alignmentSlot('translation').editor.getBoundingClientRect().top}));
  // Pair actions occupy one row, section progress adds at most 28px; AI/settings stay in menus.
  assert.ok(initial.height<55 && initial.workbar<48 && initial.progress<=28 && initial.editor-initial.progress<190,JSON.stringify(initial));
  // New menu locations expose every file operation without triggering one.
  await page.locator('#openMenuBtn').click();
  assert.equal(await page.locator('#openMenuBtn').getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('#openPop #openFileBtn').isVisible(),true);
  assert.equal(await page.locator('#openPop #openBookBtn').isVisible(),true);
  await page.keyboard.press('Escape');assert.equal(await page.locator('#openPop').isVisible(),false);
  assert.equal(await page.locator('#openMenuBtn').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#openMenuBtn').evaluate(e=>e===document.activeElement),true);
  // Keyboard access to formatting restores the selected editor and native undo.
  await page.evaluate(()=>{const ed=alignmentSlot('translation').editor,pos=ed.value.indexOf('Первый');ed.focus();ed.setSelectionRange(pos,pos+6);window.sameEditor=ed;});
  await page.locator('#actionRailClose').click();
  assert.equal(await page.locator('#actionRail').isVisible(),false);
  await page.locator('#normalActionsToggle').focus();await page.keyboard.press('Enter');
  assert.ok(await page.locator('#rail-pane-actions #mdTools').isVisible());
  await page.locator('#mdTools [data-md="bold"]').focus();await page.keyboard.press('Enter');
  assert.ok((await ed.inputValue()).includes('**Первый**'));
  await page.keyboard.press('Control+z');assert.equal(await ed.inputValue(),translation);
  // The advanced insert menu preserves selection as well.
  await page.locator('.format-more > summary').click();
  await page.locator('#mdTools [data-md="note"]').click();
  assert.ok((await ed.inputValue()).includes('<!-- note -->'));
  await page.keyboard.press('Control+z');assert.equal(await ed.inputValue(),translation);
  await ed.evaluate(e=>{const start=e.value.indexOf('Первый');e.focus();e.setSelectionRange(start,start+6);});
  const callout=page.locator('#mdTools [data-md="callout"]');
  if(!await callout.isVisible())await page.locator('.format-more > summary').click();
  await callout.click();await page.locator('#calloutPop [data-callout="tip"]').click();
  assert.ok((await ed.inputValue()).includes('> [!tip] \n> Первый'));
  await ed.press('Control+z');assert.equal(await ed.inputValue(),translation);
  // A user can apply formatting from Actions after reading the rendered translation.
  await page.locator('#rail-tab-reader').click();
  assert.equal(await page.locator('#mdTools').isVisible(),false);
  await page.locator('#rail-tab-actions').click();
  assert.ok(await page.locator('#mdTools [data-md="quote"]').isVisible());
  // Result-only mode offers the rendered page without any edits to the hidden textarea.
  const cycleView=async()=>{
   if(!await page.locator('#previewBtn').isVisible())await page.locator('#viewMenu > summary').click();
   await page.locator('#previewBtn').click();
  };
  await cycleView();assert.equal(await page.evaluate(()=>state.previewMode),'split');
  assert.ok(await page.locator('#mdTools [data-md="bold"]').isVisible());
  assert.ok(await page.locator('#normalAddFootnote').isEnabled());
  await cycleView();assert.equal(await page.evaluate(()=>state.previewMode),'result');
  assert.equal(await page.locator('#mdTools [data-md="bold"]').isVisible(),false);
  assert.ok(await page.locator('#normalAddFootnote').isDisabled());
  assert.ok(await page.locator('#normalFootnotes').isEnabled());
  await cycleView();assert.equal(await page.evaluate(()=>state.previewMode),'md');
  assert.ok(await page.locator('#mdTools [data-md="bold"]').isVisible());
  assert.ok(await page.locator('#normalAddFootnote').isEnabled());
  assert.equal(await ed.inputValue(),translation);

  // Find is compact; replacement only opens explicitly or with Ctrl+H.
  await ed.click();await page.locator('#searchBtn').click();
  assert.equal(await page.locator('#findBar').isVisible(),true);
  assert.equal(await page.locator('#replaceFields').isVisible(),false);
  await page.locator('#findInput').fill('Первый');await page.locator('#toggleReplace').click();
  await page.locator('#replInput').fill('Исправленный');await page.locator('#replOne').click();
  assert.ok((await ed.inputValue()).includes('Исправленный'));
  await page.keyboard.press('Escape');await page.keyboard.press('Control+z');assert.equal(await ed.inputValue(),translation);
  await page.keyboard.press('Control+h');assert.equal(await page.locator('#replaceFields').isVisible(),true);await page.keyboard.press('Escape');
  // Pane menu placement stays on screen, with AI controls nested and usable.
  const menu=page.locator('[data-role="translation"] .pane-menu');
  await menu.locator('summary').first().click();
  const box=await menu.locator('.menu-content').boundingBox();assert.ok(box.x>=0&&box.x+box.width<=1440,JSON.stringify(box));
  assert.equal(await menu.locator('.model-input').isVisible(),false);
  await menu.locator('.request-details > summary').click();await menu.locator('.model-input').fill('test/model');await menu.locator('.model-input').press('Tab');
  assert.equal(await page.evaluate(()=>state.slots.find(s=>s.role==='translation').model),'test/model');
  await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('open'),null);
  // Entering and leaving focus keeps a single toolbar and the same editors.
  await page.locator('#focusBtn').click();assert.equal(await page.evaluate(()=>alignmentIsOrderedPair()),true);
  assert.ok(await page.locator('#rail-pane-actions #mdTools').isVisible());
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#rail-pane-actions #mdTools').count(),1);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor===window.sameEditor),true);
  // Save all remains obvious, and keeps source + frontmatter intact.
  await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.focus();ed.setSelectionRange(ed.value.length,ed.value.length);});
  await page.keyboard.insertText(' Правка.');assert.equal(await page.locator('#saveAllBtn').isDisabled(),false);
  await page.locator('#saveAllBtn').click();await page.waitForFunction(()=>document.querySelector('#saveAllBtn').disabled);
  assert.equal(await sourceEd.inputValue(),source);
  assert.match(await page.evaluate(()=>files.get('b')),/custom: оставить/);
  assert.match(await page.evaluate(()=>files.get('b')),/Правка\./);
  // Status values in files stay stable; only their presentation is translated.
  await page.locator('#statusMenu > summary').click();await page.locator('#statusBar [data-st="review"]').click();
  await page.waitForFunction(()=>state.current.status==='review');assert.match(await page.locator('#statusMenu > summary').innerText(),/На проверке/);
  await page.waitForFunction(()=>files.get('b').includes('status: review'));
  // Sidebar menu does not open/reset the current chapter or discard text.
  const before=await ed.inputValue();await page.locator('.bi-menu > summary').click();
  assert.equal(await ed.inputValue(),before);assert.equal(await page.locator('.bi-menu .bi-trash').isVisible(),true);await page.keyboard.press('Escape');
  // Auxiliary menus and the complete editor fit narrow layouts too.
  for(const width of [1100,390]){
   await page.setViewportSize({width,height:844});
   await page.evaluate(()=>window.scrollTo(0,0));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const sizes=await page.locator('.editor').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().width));assert.ok(sizes.every(w=>w>250),JSON.stringify(sizes));
   await page.locator('#viewMenu > summary').click();
   const b=await page.locator('#viewMenu > .menu-content').boundingBox();assert.ok(b.x>=0&&b.x+b.width<=width,JSON.stringify(b));
   await page.keyboard.press('Escape');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: compact desktop/mobile layout, keyboard menus, formatting + undo, search/replace, AI settings, focus, save + frontmatter, Russian statuses, Arabic integrity.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
