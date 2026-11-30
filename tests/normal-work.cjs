// Isolated fixtures and mocked AI; never touches the user's book or API account.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- ص: 390 -->\n<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.[^1]\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.\n\n[^1]: تَعْلِيقٌ عَرَبِيٌّ.';
const ru='<!-- s001a -->\n## Заголовок\n\nПервый перевод.[^1]\n\n<!-- s001b -->\nПродолжение.\n\n<!-- s002 -->\nВторой перевод. ==?Уточнить==\n\n[^1]: Первая строка.\n    Продолжение сноски.\n\n    Ещё абзац сноски.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];let requests=0;
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(id='main',source=ar,translation=ru,mode='folder'){
   await page.evaluate(async({id,source,translation,mode})=>{
    await notebookOpen('test',null,'normal-'+id);window.writes=[];window.files=new Map([['ar',source],['ru',mode==='folder'?'---\nstatus: draft\n---\n\n'+translation:translation]]);
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push(h);files.set(h,t);},ensureWrite:async()=>true};
    state.mode=mode;state.book={srcRtl:true,transRtl:false,single:false};state.layout=[{role:'source'},{role:'translation'}];
    state.blocks=[{label:'390-395',title:'Обычная работа',srcHandle:'ar',trHandle:'ru',status:'draft'}];
    await openBlock(state.blocks[0]);alignmentMode('off');window.editorsBefore=PAIR_ROLES.map(r=>alignmentSlot(r).editor);
   },{id,source,translation,mode});
  }
  const pick=(role,index)=>page.evaluate(({role,index})=>{const s=alignmentSlot(role),sec=alignmentSectors(role)[index];s.editor.focus();s.editor.setSelectionRange(sec.start,sec.start);syncActiveFromEditor(s);}, {role,index});
  const close=async()=>{if(await page.locator('#workbenchClose').isVisible())await page.locator('#workbenchClose').click();else await page.locator('#rail-tab-actions').click();};
  const normal=async()=>assert.equal(await page.evaluate(()=>alignment.mode),null);
  const shot=async name=>{if(process.env.NORMAL_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.NORMAL_SCREENSHOT_DIR,name+'.png')});};
  await fixture();await pick('translation',2);await normal();
  assert.equal(await page.locator('#normalPrev').innerText(),'←');
  assert.equal(await page.locator('#normalNext').innerText(),'→');
  assert.equal(await page.locator('#normalNext').getAttribute('aria-label'),'Следующая пара');
  assert.equal(await page.locator('#normalReview').innerText(),'✓ →');
  assert.equal(await page.locator('#normalReview').getAttribute('aria-label'),'Отметить пару проверенной и перейти дальше');
  const reviewStyle=await page.locator('#normalReview').evaluate(b=>({bg:getComputedStyle(b).backgroundColor,token:getComputedStyle(document.documentElement).getPropertyValue('--review-bg').trim(),width:b.getBoundingClientRect().width}));
  assert.equal(reviewStyle.bg,'rgb(237, 244, 235)');assert.ok(reviewStyle.width<50,JSON.stringify(reviewStyle));
  assert.deepEqual(await page.evaluate(()=>alignment.picks),{translation:{from:2,to:2},source:{from:1,to:1}});
  assert.equal(await page.locator('#normalQuestions').isVisible(),true);
  await page.locator('#normalPrev').click();assert.deepEqual(await page.evaluate(()=>alignment.picks.translation),{from:0,to:1});
  await page.locator('#normalQuestion').click();await normal();await page.locator('#pairQuestionText').fill('Уточнить первую мысль.');await close();
  assert.equal(await page.locator('#normalQuestions').isVisible(),true);
  await page.locator('#normalQuestions').click();await page.waitForSelector('[data-questions-ready=true]');
  assert.equal(await page.locator('.question-card').count(),1);
  await page.locator('.question-card').getByRole('button',{name:'К абзацу',exact:true}).click();await normal();
  // Review + pending navigation remain in ordinary mode and use actual N:M pairs.
  await page.locator('#normalReview').click();await normal();
  assert.equal(await page.evaluate(()=>reviewCatalogue().pending.length),1);
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),2);
  await page.locator('#normalPending').click();
  await page.locator('#normalReview').click();assert.equal(await page.evaluate(()=>reviewCatalogue().pending.length),0);await normal();
  assert.equal(await page.locator('#panes').isVisible(),true);
  await page.locator('#normalUnreview').click();assert.equal(await page.evaluate(()=>reviewCatalogue().pending.length),1);
  await page.locator('#normalPending').click();
  // Hidden marks retain text nodes, geometry, textarea identity and native editing/undo.
  await pick('translation',0);
  const before=await page.evaluate(()=>PAIR_ROLES.map(r=>{const s=alignmentSlot(r);return {text:s.editor.value,height:s.editor.scrollHeight,top:caretTopInBackdrop(s.backdrop,alignmentSectors(r)[0].start)};}));
  await page.locator('#normalMarks').click();
  assert.equal(await page.evaluate(()=>getComputedStyle(alignmentSlot('translation').backdrop.querySelector('.bd-service')).visibility),'hidden');
  assert.notEqual(await page.evaluate(()=>getComputedStyle(alignmentSlot('translation').editor).caretColor),'rgba(0, 0, 0, 0)');
  const after=await page.evaluate(()=>PAIR_ROLES.map((r,i)=>{const s=alignmentSlot(r);return {text:s.backdrop.textContent,height:s.editor.scrollHeight,top:caretTopInBackdrop(s.backdrop,alignmentSectors(r)[0].start)};}));
  assert.deepEqual(after,before);
  await page.evaluate(()=>{const s=alignmentSlot('translation');s.editor.focus();});await page.keyboard.insertText('Правка. ');await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),before[1].text);
  assert.equal(await page.evaluate(()=>PAIR_ROLES.every((r,i)=>alignmentSlot(r).editor===editorsBefore[i])),true);
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('<!-- s001a -->')+4;s.editor.setSelectionRange(at,at);syncActiveFromEditor(s);});
  assert.equal(await page.evaluate(()=>getComputedStyle([...alignmentSlot('translation').backdrop.querySelectorAll('.bd-service')].find(e=>e.textContent==='<!-- s001a -->')).visibility),'visible');
  await pick('translation',0);await shot('normal-clean');
  // Hiding metadata must not hide native selection (mouse or keyboard).
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('Первый');s.editor.focus();s.editor.setSelectionRange(at,at);});
  await page.keyboard.down('Shift');await page.keyboard.press('End');await page.keyboard.up('Shift');
  await shot('normal-selection');
  const selection=await page.evaluate(()=>{const e=alignmentSlot('translation').editor,c=getComputedStyle(e,'::selection');return {background:c.backgroundColor,color:c.color,text:e.value.slice(e.selectionStart,e.selectionEnd)};});
  assert.equal(selection.text,'Первый перевод.[^1]');
  assert.notEqual(selection.background,'rgba(0, 0, 0, 0)',JSON.stringify(selection));
  assert.notEqual(selection.color,'rgba(0, 0, 0, 0)',JSON.stringify(selection));
  await page.keyboard.press('ArrowLeft');
  const word=await page.evaluate(()=>{
   const walker=document.createTreeWalker(alignmentSlot('translation').backdrop,NodeFilter.SHOW_TEXT);let node;
   while(node=walker.nextNode()){
    const i=node.textContent.indexOf('Первый');if(i<0)continue;
    const range=document.createRange();range.setStart(node,i);range.setEnd(node,i+6);const r=range.getBoundingClientRect();
    return {left:r.left,right:r.right,y:(r.top+r.bottom)/2};
   }
  });
  await page.mouse.move(word.left+.2,word.y);await page.mouse.down();await page.mouse.move(word.right+.2,word.y,{steps:8});await page.mouse.up();
  assert.equal(await page.evaluate(()=>{const e=alignmentSlot('translation').editor;return e.value.slice(e.selectionStart,e.selectionEnd);}), 'Первый');
  await shot('normal-selection');
  // Both sides' notes are visible; edit a multiline note without leaving the paragraph.
  await page.locator('#normalFootnotes').click();assert.ok((await page.locator('#rail-footnotes-overview').innerText()).includes('تَعْلِيقٌ عَرَبِيٌّ.'));
  await page.locator('#rail-footnotes-overview .rail-context-item').filter({hasText:'перевод · [^1]'}).first().getByRole('button',{name:/Редактировать сноску/}).click();
  assert.equal(await page.locator('#nearFootnoteText').inputValue(),'Первая строка.\nПродолжение сноски.\n\nЕщё абзац сноски.');
  const position=await page.evaluate(()=>{const e=alignmentSlot('translation').editor;return [e.selectionStart,e.selectionEnd,e.scrollTop];});
  await page.locator('#nearFootnoteText').fill('Новая сноска.\n\nВторой абзац.');await shot('footnote-editor');await page.locator('#nearFootnoteApply').click();await normal();
  assert.deepEqual(await page.evaluate(()=>{const e=alignmentSlot('translation').editor;return [e.selectionStart,e.selectionEnd,e.scrollTop];}),position);
  assert.equal(await page.evaluate(()=>nearbyFootnoteDefs(alignmentSlot('translation').editor.value)[0].body),'Новая сноска.\n\nВторой абзац.');
  assert.equal(await page.evaluate(()=>reviewCatalogue().entries[0].reviewed),false,'changing a cited footnote invalidates review');
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
  await close();await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>nearbyFootnoteDefs(alignmentSlot('translation').editor.value)[0].body),'Первая строка.\nПродолжение сноски.\n\nЕщё абзац сноски.');
  // Clicking a reference opens its note without relocating the original caret.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('[^1]');s.editor.setSelectionRange(at+2,at+2);s.editor.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  assert.equal(await page.locator('#nearFootnoteText').count(),1);await normal();
  await page.locator('#nearFootnoteText').fill('Сохранённый черновик сноски.');await close();
  await page.evaluate(()=>showNearbyFootnote(alignmentSlot('translation'),'1'));
  assert.equal(await page.locator('#nearFootnoteText').inputValue(),'Сохранённый черновик сноски.');
  // A concurrent definition change must not be overwritten; side draft survives.
  await page.evaluate(()=>{const s=alignmentSlot('translation'),d=nearbyFootnoteDefs(s.editor.value)[0];reviewApplyEditor(s,[{start:d.start,end:d.end,text:'[^1]: Чужая правка.'}]);});
  await page.locator('#nearFootnoteApply').click();assert.ok((await page.locator('#nearFootnoteStatus').innerText()).includes('изменилась'));
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('Чужая правка.'));
  // Side drafts and mark visibility survive reload in the same workspace.
  await page.reload();await page.waitForSelector('.editor');await fixture();await page.evaluate(()=>showNearbyFootnote(alignmentSlot('translation'),'1'));
  assert.equal(await page.locator('#nearFootnoteText').inputValue(),'Сохранённый черновик сноски.');
  assert.equal(await page.evaluate(()=>notebook.data.hideServiceMarks),true);await close();
  // New reference + definition form one undo operation and keep the main viewport.
  await fixture('new');await pick('translation',2);
  const initial=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  const oldTop=await page.evaluate(()=>alignmentSlot('translation').editor.scrollTop);
  const noteAt=await page.evaluate(()=>alignmentSlot('translation').editor.selectionEnd);
  await page.locator('#normalAddFootnote').click();
  assert.equal(await page.locator('#rail-footnote-editor h3').innerText(),'Сноска [^2] · перевод');
  assert.equal(await page.evaluate(at=>alignmentSlot('translation').editor.value.slice(at,at+5),noteAt),'[^2]'+initial[noteAt]);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.scrollTop),oldTop);
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('[^2]: '));
  await close();await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),initial);
  // Library footnotes stay in their native format, including unreferenced high IDs.
  await fixture('library','<!-- s001 -->\nنَصٌّ.[^1]\n\n<!-- fn1 -->\nحَاشِيَةٌ.','<!-- s001 -->\nТекст.[^1]\n\n<!-- fn1 -->\nАвторская сноска.\n\n<!-- fn9 -->\nДругая.', 'library');
  await pick('translation',0);await page.evaluate(()=>showNearbyFootnote(alignmentSlot('translation'),'1'));
  await page.locator('#nearFootnoteText').fill('Обновлённая авторская сноска.');await page.locator('#nearFootnoteApply').click();
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('<!-- fn1 -->\nОбновлённая авторская сноска.\n\n<!-- fn9 -->'));
  await close();await page.evaluate(()=>addNearbyFootnote(alignmentSlot('translation')));
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('<!-- fn10 -->'));
  await close();
  // AI actions use the selected ordinary-mode pair without forcing focus or auto-sending.
  await fixture('ai');await pick('translation',2);
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{requests++;const body=route.request().postDataJSON();assert.ok(body.messages[0].content.includes('ثَانِي فِقْرَةٍ.'));await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'{"summary":"Нет предложений","suggestions":[]}'}}]})});});
  await page.evaluate(()=>{localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');showAIReview();});await normal();assert.equal(requests,0);
  await page.getByRole('button',{name:'Проверить абзац',exact:true}).click();await page.waitForFunction(()=>workRequest===null);assert.equal(requests,1);await normal();
  await close();
  // Empty text and an end-of-document caret still create a separate definition.
  await fixture('empty','','');
  await page.evaluate(()=>{const s=alignmentSlot('translation');s.editor.focus();addNearbyFootnote(s);});
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'[^1]\n\n[^1]: ');await close();
  // Splitting a pair from the ordinary menu keeps the ordinary mode.
  await fixture('split','أَوَّلٌ ثَانٍ.','Первая часть. Вторая часть.');await pick('source',0);
  await page.evaluate(()=>{const s=alignmentSlot('source');s.editor.setSelectionRange(s.editor.value.indexOf('ثَانٍ'),s.editor.value.indexOf('ثَانٍ'));});
  await pick('translation',0);await page.evaluate(()=>{const s=alignmentSlot('translation'),at=s.editor.value.indexOf('Вторая');s.editor.setSelectionRange(at,at);syncActiveFromEditor(s);});
  await page.locator('#normalSplit').click();await normal();
  assert.equal(await page.evaluate(()=>reviewCatalogue().entries.length),2);
  // A long next pair opens at its beginning on both sides, not in its middle.
  await fixture('long','<!-- s001 -->\nأَوَّلٌ.\n\n<!-- s002 -->\n'+('نَصٌّ طَوِيلٌ. '.repeat(500)),
   '<!-- s001 -->\nПервый.\n\n<!-- s002 -->\n'+('Длинный перевод. '.repeat(500)));
  await pick('translation',0);await page.locator('#normalNext').click();
  const tops=await page.evaluate(()=>PAIR_ROLES.map(r=>{const s=alignmentSlot(r);return caretTopInBackdrop(s.backdrop,alignmentSectors(r)[1].leadStart)-s.editor.scrollTop;}));
  assert.ok(tops.every(n=>n>=0&&n<=26),JSON.stringify(tops));
  // The same footnote action in the Actions rail is safe in Focus.
  await fixture('focus-note');await pick('translation',0);await page.locator('#focusBtn').click();
  await page.evaluate(()=>focusEditor());await page.locator('#rail-tab-actions').click();await page.locator('#rail-pane-actions #normalAddFootnote').click();assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  assert.equal(await page.locator('#nearFootnoteText').isVisible(),true);await page.locator('#nearFootnoteText').fill('Сноска из фокуса.');await page.locator('#nearFootnoteApply').click();
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),ar);
  assert.equal(await page.evaluate(()=>nearbyFootnoteDefs(alignmentSlot('translation').editor.value).find(d=>d.id==='2').body),'Сноска из фокуса.');
  await close();
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
  console.log('PASS: ordinary pair selection/N:M, review/pending/question/AI without focus, hidden marks + exact geometry/undo/Arabic, nearby Markdown and library notes, draft persistence, targeted edits + stale guards, new note atomic undo.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
