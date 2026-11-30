// Isolated browser, in-memory files and mocked model responses. No real API use.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source='التَّوْحِيدُ أَصْلٌ. عَدَدُهَا ١٢.\n\nثَانِي فِقْرَةٍ.';
const translation='## Заголовок\n\nЕдинобожие — основа. Их 12.\n\nВторой перевод.';
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:960}}),page=await context.newPage(),errors=[];
  // These steps test the manual model (drafts wait for «Сохранить»), so autosave is off.
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  page.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  const screenshot=async name=>{if(process.env.WORKFLOW_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.WORKFLOW_SCREENSHOT_DIR,name+'.png')});};
  await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(id='main',ru=translation,ar=source){
   await page.evaluate(async({id,ru,ar})=>{
    await notebookOpen('test',null,id);
    window.files=new Map([['ar',ar],['ru','---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n'+ru+'\n']]);
    state.fs={kind:'test',read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true,getFile:async(dir)=>dir==='source'?'ar':'ru'};
    state.mode='folder';state.layout=[{role:'source'},{role:'translation'}];
    state.blocks=[{label:'test',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);notebookRestorePosition();
   },{id,ru,ar});
  }
  await fixture();
  await page.evaluate(()=>{const s=alignmentSlot('translation');s.editor.focus();s.editor.setSelectionRange(s.editor.value.length,s.editor.value.length);});
  await page.keyboard.insertText(' Моя правка.');
  await page.locator('#focusBtn').click();
  await page.evaluate(()=>notebookCapture(true));
  const changed=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.equal(await page.evaluate(()=>files.get('ar')),source);
  assert.ok(!(await page.evaluate(()=>files.get('ru'))).includes('Моя правка'));
  await page.reload();await page.waitForSelector('.editor');await fixture();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),changed);
  assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  // Two independent workspaces with the same chapter label never share drafts.
  await fixture('other');assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  await fixture('main');assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),changed);
  assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  // A disk change is kept, while the recovered text remains available for explicit review.
  await fixture('other');await fixture('main','Другая версия файла.');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Другая версия файла.');
  assert.equal(await page.evaluate(()=>notebook.conflicts.size),1);
  await page.evaluate(()=>notebookShowHistory());
  assert.ok((await page.locator('#workbenchContent').textContent()).includes('Моя правка.'));
  await page.locator('#workbenchContent details').first().locator('summary').click();
  await page.locator('#workbenchContent details').first().getByRole('button',{name:'Восстановить в редакторе'}).click();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),changed);
  await page.keyboard.press('Control+z');assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),'Другая версия файла.');
  // Legacy Enter pairing can be reviewed without inserting anchors or touching Arabic.
  await fixture('review');await page.locator('#focusBtn').click();
  await page.locator('#focusReview').click();await page.locator('#focusPrev').click();
  assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),true);
  await page.evaluate(()=>{const s=alignmentSlot('translation'),r=alignmentRange('translation');s.editor.focus();s.editor.setSelectionRange(r[1],r[1]);});
  await page.keyboard.insertText(' Дополнение.');assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),false);
  await page.keyboard.press('Control+z');assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),source);
  await page.evaluate(()=>showPairQuestion());await page.locator('#pairQuestionText').fill('Уточнить термин.');await page.locator('#noteRequiresResolution').check();
  await page.evaluate(()=>setStatus('verified'));assert.equal(await page.evaluate(()=>state.current.status),'draft');
  await page.locator('#workbenchClose').click();
  await page.locator('#focusReview').click();assert.equal(await page.evaluate(()=>alignment.picks.translation.from),1);
  await page.evaluate(()=>showQuestionQueue());
  await page.locator('#workbenchContent').getByRole('button',{name:'К абзацу'}).click();
  assert.equal(await page.evaluate(()=>alignment.picks.source.from),0);
  await page.evaluate(()=>showPairQuestion());await page.locator('#workbenchContent').getByRole('button',{name:'Отметить решённой'}).click();
  await page.evaluate(()=>showPairQuestion());await page.locator('#pairQuestionText').fill('');
  await page.locator('#workbenchClose').click();assert.equal(await page.evaluate(()=>workPairReviewed(workPair())),true);
  // Book glossary preserves Arabic marks and is included in both prompt paths.
  await page.evaluate(()=>showGlossary());
  await page.locator('[name=term]').fill('التوحيد');await page.locator('[name=translation]').fill('Единобожие');
  await page.locator('#workbenchContent form summary').click();
  await page.locator('[name=alternatives]').fill('таухид');await page.locator('[name=avoid]').fill('монотеизм');
  await page.locator('#workbenchContent form').getByRole('button',{name:'Добавить',exact:true}).click();
  assert.equal(await page.evaluate(()=>glossaryMatches(workPair().source).length),1);
  assert.ok(await page.evaluate(()=>buildCommandPrompt({source:'both',prompt:'{original}'},{original:'Текст',translation:''}).includes('Единобожие')));
  await page.locator('#workbenchClose').click();
  // Exact suggestions: individual accept/reject; stale responses never replace another paragraph.
  let requests=[];
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());
   await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:JSON.stringify({summary:'Проверьте формулировку.',suggestions:[
    {before:'Единобожие — основа.',after:'Единобожие — основа веры.',reason:'Уточнение.',evidence:'التَّوْحِيدُ أَصْلٌ.'},
    {before:'Их 12.',after:'Всего их 12.',reason:'Вариант.',evidence:'عَدَدُهَا ١٢.'}
   ]})}}]})});
  });
  // Both reviews above are service lines in the translation; the text itself is unchanged.
  const reviewed=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.equal(await page.evaluate(t=>reviewStripMarks(t),reviewed),translation);
  await page.evaluate(()=>{localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');showAIReview();});
  await page.locator('#workbenchContent').getByRole('button',{name:'Проверить абзац',exact:true}).click();
  await page.locator('#reviewResults .work-card').first().getByRole('button',{name:'Принять',exact:true}).click();
  await screenshot('review-suggestions');
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('основа веры'));
  await page.evaluate(()=>saveAll());
  assert.equal(await page.evaluate(()=>slotDirty(alignmentSlot('translation'))),false);
  assert.ok((await page.evaluate(()=>files.get('ru'))).includes('основа веры'));
  assert.ok((await page.evaluate(()=>files.get('ru'))).includes('custom: сохранить'));
  await page.locator('#reviewResults .work-card').nth(1).getByRole('button',{name:'Отклонить',exact:true}).click();
  assert.ok(!(await page.evaluate(()=>alignmentSlot('translation').editor.value)).includes('Всего'));
  assert.ok(requests[0].messages[0].content.includes('ثَانِي فِقْرَةٍ.'));
  assert.ok(requests[0].messages[0].content.includes('Единобожие'));
  await page.locator('#workbenchClose').click();
  await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),reviewed);
  await page.evaluate(()=>showAIReview());await page.locator('#workbenchContent').getByRole('button',{name:'Проверить абзац',exact:true}).click();
  await page.locator('#reviewResults .work-card').first().waitFor();
  await page.evaluate(()=>focusNavigate(1));
  await page.locator('#reviewResults .work-card').first().getByRole('button',{name:'Принять',exact:true}).click();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),reviewed);
  await page.locator('#workbenchClose').click();
  // Mechanical checks: numeric scripts compare equally; missing notes and actual mismatches are reported.
  assert.equal(await page.evaluate(()=>chapterIssues().length),0);
  await page.evaluate(()=>{const s=alignmentSlot('translation'),i=s.editor.value.indexOf('12');replaceEditorRange(s,i,i+2,'13[^lost]');});
  const issues=await page.evaluate(()=>chapterIssues());assert.ok(issues.some(i=>i.kind==='numbers'));assert.ok(issues.some(i=>i.kind==='footnote'));
  await page.evaluate(()=>showChapterCheck());await page.locator('#workbenchContent .work-card').first().getByRole('button',{name:'Открыть место'}).click();
  assert.equal(await page.evaluate(()=>alignment.picks.translation.from),0);
  // Comparison makes exactly two requested calls, and applies only selected phrases.
  await fixture('compare');await page.locator('#focusBtn').click();
  await page.unroute('https://openrouter.ai/api/v1/chat/completions');requests=[];
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Таухид — основа. Их 12.'}}]})});
  });
  await page.evaluate(()=>showModelComparison());await page.locator('#workbenchContent').getByRole('button',{name:'Получить два варианта'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.compare-variant').length===2);
  await screenshot('compare-desktop');
  assert.equal(requests.length,2);assert.ok(requests.some(r=>r.model==='google/gemini-3.1-pro-preview'));
  await page.evaluate(()=>{const target=$('compareTarget'),at=target.value.indexOf('Единобожие');target.focus();target.setSelectionRange(at,at+10);target.dispatchEvent(new Event('select'));const variant=document.querySelector('.compare-variant');variant.focus();variant.setSelectionRange(0,6);variant.dispatchEvent(new Event('select'));});
  await page.locator('#compareResults .work-card').first().getByRole('button',{name:'Взять фразу'}).click();
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation.replace('Единобожие','Таухид'));
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),source);
  await page.locator('#workbenchClose').click();await page.evaluate(()=>alignmentSlot('translation').editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  // Narrow-screen tools do not widen the page, and Escape closes tools without exiting focus.
  await page.setViewportSize({width:390,height:844});await page.evaluate(()=>showModelComparison());
  await screenshot('compare-mobile');
  const bounds=await page.locator('#workbench').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=390);
  await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>alignment.mode),'focus');
  await page.setViewportSize({width:1440,height:960});
  await screenshot('focus-workflow');
  // A fresh external edit cannot be overwritten by either save path.
  await page.evaluate(()=>{
   const s=alignmentSlot('translation');replaceEditorRange(s,s.editor.value.length,s.editor.value.length,' Правка.');
   files.set('ru','---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\nВнешняя правка.');
  });
  await page.evaluate(()=>saveAll());
  assert.ok((await page.evaluate(()=>files.get('ru'))).endsWith('Внешняя правка.'));
  assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).endsWith(' Правка.'));
  // Malformed output is displayed as text and never enables an automatic edit.
  await fixture('malformed');await page.locator('#focusBtn').click();
  await page.unroute('https://openrouter.ai/api/v1/chat/completions');
  await page.route('https://openrouter.ai/api/v1/chat/completions',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'<img src=x onerror=alert(1)> Обычный ответ.'}}]})}));
  await page.evaluate(()=>showAIReview());await page.locator('#workbenchContent').getByRole('button',{name:'Проверить абзац',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#reviewResults').textContent.includes('Обычный ответ'));
  assert.equal(await page.locator('#reviewResults img').count(),0);
  assert.equal(await page.locator('#reviewResults button').count(),0);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  await page.locator('#workbenchClose').click();
  // A failure on one side leaves the successful model result available.
  await page.unroute('https://openrouter.ai/api/v1/chat/completions');
  await page.route('https://openrouter.ai/api/v1/chat/completions',r=>r.request().postDataJSON().model.startsWith('anthropic/')
   ?r.fulfill({status:429,contentType:'application/json',body:JSON.stringify({error:{message:'Limited'}})})
   :r.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Рабочий вариант.'}}]})}));
  await page.evaluate(()=>showModelComparison());await page.locator('#workbenchContent').getByRole('button',{name:'Получить два варианта'}).click();
  await page.waitForFunction(()=>document.querySelector('#workbenchContent').textContent.includes('Получено вариантов: 1 из 2'));
  assert.equal(await page.locator('.compare-variant').count(),1);
  // Closing the panel aborts both requests. A late result cannot reopen or edit it.
  await page.locator('#workbenchClose').click();await page.unroute('https://openrouter.ai/api/v1/chat/completions');
  await page.route('https://openrouter.ai/api/v1/chat/completions',async r=>{await new Promise(resolve=>setTimeout(resolve,150));try{await r.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:'Поздний ответ'}}]})});}catch{}});
  await page.evaluate(()=>showModelComparison());await page.locator('#workbenchContent').getByRole('button',{name:'Получить два варианта'}).click();
  await page.evaluate(()=>window.cancelledTask=workRequest);await page.locator('#workbenchClose').click();
  assert.equal(await page.evaluate(()=>cancelledTask.controller.signal.aborted),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  // Optional integration test: WORKFLOW_FILE_HANDLES=1 (tested with Edge).
  // Kept separate from the file:// suite because OPFS requires an HTTP origin.
  if(process.env.WORKFLOW_FILE_HANDLES==='1'){
  // Real FileSystemHandle identity in this private test origin: identical filenames stay separate.
  // OPFS is intentionally unavailable on file://; use an isolated loopback origin for this check.
  const http=require('node:http'),fs=require('node:fs');
  const server=http.createServer((req,res)=>{const name=req.url==='/contract.js'?'contract.js':'vychitka.html';res.setHeader('Content-Type',name.endsWith('.js')?'text/javascript':'text/html');res.end(fs.readFileSync(path.join(__dirname,'..',name)));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
  await page.goto(`http://127.0.0.1:${server.address().port}/vychitka.html`);await page.waitForSelector('.editor');
  const ids=await page.evaluate(async()=>{
   const root=await navigator.storage.getDirectory();
   const a=await root.getDirectoryHandle('a',{create:true}),b=await root.getDirectoryHandle('b',{create:true});
   const first=await a.getFileHandle('same.md',{create:true}),second=await b.getFileHandle('same.md',{create:true});
   for(const [h,text] of [[first,'Первый файл.'],[second,'Второй файл.']]){const w=await h.createWritable();await w.write(text);await w.close();}
   await useFile(first);const firstId=notebook.id;replaceEditorRange(state.transSlot,0,state.transSlot.editor.value.length,'Черновик первого.');
   await useFile(second);const secondId=notebook.id,secondText=state.transSlot.editor.value;
   await useFile(first);return {firstId,secondId,secondText,restored:state.transSlot.editor.value};
  });
  assert.notEqual(ids.firstId,ids.secondId);assert.equal(ids.secondText,'Второй файл.');assert.equal(ids.restored,'Черновик первого.');
  }finally{await new Promise(resolve=>server.close(resolve));}
  }
  assert.deepEqual(errors,[]);console.log('PASS: persistent drafts + conflict recovery + undo, workspace isolation, resume focus, ordinal review + invalidation, question queue, glossary, AI suggestions + stale guard + undo, chapter checks, two-model phrase selection + Arabic integrity, mobile panel.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
