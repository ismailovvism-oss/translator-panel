// In-memory documents, a fresh browser profile, and mocked OpenRouter. No paid requests.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const original='<!-- ص: 390 -->\n<!-- s001 -->\nالتَّوْحِيدُ أَصْلٌ.\n\n<!-- s002 -->\nثَانِي فِقْرَةٍ.';
const translation='<!-- s001 -->\n## Единобожие\n\nЕдинобожие — это основа. تَوْحِيدٌ [^1].\n\n<!-- s002 -->\nВторая фраза. ==?Уточнить термин==\n\n[^1]: Примечание редактора.\n\n<!-- note -->\nЛичная заметка.\n<!-- /note -->';
const candidate=translation.replace('Единобожие — это основа.','Единобожие — основа.');
const questions=[{marker:'==?Уточнить термин==',comment:'Нужно решение редактора; вопрос остаётся открытым.'}];
const report={complete:true,issues:[
 {severity:'major',origin:'existing',location:'s002',before:'Вторая фраза.',after:'Второй абзац.',reason:'Тестовый смысловой дефект.',evidence:'ثَانِي فِقْرَةٍ.'},
 {severity:'uncertain',origin:'unclear',location:'s001',before:'Единобожие — основа.',after:'Единобожие — основание.',reason:'<img src=x onerror=alert(1)> Тестовый спорный вариант.',evidence:'التَّوْحِيدُ أَصْلٌ.'}
],questions};
const clean={complete:true,issues:[],questions};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];
  // These steps test the manual model (drafts wait for «Сохранить»), so autosave is off.
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  page.on('pageerror',e=>errors.push(e.message));
  let replies=[],held=null;
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());const reply=replies.shift();
   if(!reply)throw new Error('Unexpected request');
   if(reply.hold)await new Promise(resolve=>held=resolve);
   await route.fulfill({status:reply.status||200,contentType:'application/json',body:reply.status?JSON.stringify({error:{message:'test failure'}}):JSON.stringify({choices:[{message:{content:reply.text}}]})}).catch(()=>{});
  });
  const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
  await page.goto(url);await page.waitForSelector('.editor');
  async function fixture(id='main',variant='Прежний справочный вариант.'){
   await page.evaluate(async({id,variant,original,translation})=>{
    await notebookOpen('test',null,'polish-'+id);window.files=new Map([['ar',original],['ru',translation],['variant',variant]]);window.writes=[];
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    state.fs={read:async h=>files.get(h),write:async(h,t)=>{writes.push(h);files.set(h,t);},getFile:async()=> 'variant',ensureWrite:async()=>true};
    state.layout=[{role:'source'},{role:'translation'},{role:'variant',label:'Gemini'}];
    state.blocks=[{label:'390-395',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);window.target=state.slots.find(s=>s.role==='variant');window.editorBefore=target.editor;
    localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');
    window.getRun=()=>notebook.data.polishRuns?.[draftKey(state.current.label,slotKeyOf(target))];
   },{id,variant,original,translation});
  }
  const open=()=>page.evaluate(()=>showPolishWorkflow(target));
  const run=async mode=>{await page.locator('#polishMode').selectOption(mode);await page.locator('#polishRun').click();await page.waitForFunction(()=>document.querySelector('#polishRun')&&!document.querySelector('#polishRun').disabled);};
  const value=()=>page.evaluate(()=>target.editor.value);
  const shot=async name=>{if(process.env.POLISH_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.POLISH_SCREENSHOT_DIR,name+'.png')});};
  await fixture();
  // User's real menu path; merely opening never sends a request.
  await page.locator('[data-role=variant] .pane-menu > summary').click();
  await page.locator('[data-role=variant] .request-details > summary').click();
  await page.locator('[data-action=polish]').click();assert.equal(requests.length,0);
  assert.equal(await page.locator('#polishModel').inputValue(),'google/gemini-3.1-pro-preview');
  await shot('start');
  replies=[{text:candidate},{text:JSON.stringify(report)}];await run('both');
  assert.equal(requests.length,2);assert.equal(await value(),candidate);
  assert.ok(requests[0].messages[0].content.includes(JSON.stringify(translation)));
  assert.ok(!requests[0].messages[0].content.includes(original));
  const check=requests[1].messages[0].content;assert.ok(check.includes(JSON.stringify(original)));assert.ok(check.includes(JSON.stringify(candidate)));assert.ok(check.includes(JSON.stringify(translation)));
  assert.equal(await page.locator('.polish-issue').count(),2);assert.equal(await page.locator('#polishResults img').count(),0);
  assert.equal(await page.evaluate(()=>target.editor===editorBefore),true);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),original);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  assert.equal(await page.evaluate(()=>notebook.data.history.some(h=>h.text==='Прежний справочный вариант.')),true);
  assert.equal(await page.evaluate(()=>Object.keys(notebook.data.reviews).length),0);
  assert.deepEqual(await page.evaluate(()=>writes),[]);await shot('review');
  await page.locator('.polish-issue').first().getByRole('button',{name:'Принять в вариант',exact:true}).click();
  assert.equal(await value(),candidate.replace('Вторая фраза.','Второй абзац.'));
  await page.locator('.polish-issue').nth(1).getByRole('button',{name:'Отклонить',exact:true}).click();
  assert.equal(await page.evaluate(()=>getRun().report.issues[1].decision),'rejected');
  await page.locator('#workbenchClose').click();await page.evaluate(()=>target.editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await value(),candidate,'accept uses native undo');
  await open();assert.equal(await page.locator('#polishNotice').isVisible(),true);
  // Checking an existing variant is one request, uses that variant, and never rewrites it.
  replies=[{text:JSON.stringify(clean)}];await run('check');assert.equal(await value(),candidate);
  assert.ok((await page.locator('#polishResults').innerText()).includes('Обязательных правок не обнаружено'));
  const count=requests.length;
  await page.reload();await page.waitForSelector('.editor');await fixture();await open();
  assert.equal(await value(),candidate);assert.equal(await page.locator('#polishMode').inputValue(),'check');
  assert.equal(await page.evaluate(()=>getRun().phase),'checked');assert.equal(requests.length,count);
  // Retain stage one when stage two fails; checking it again is only one extra request.
  await fixture('failure');await open();replies=[{text:candidate},{status:503}];await run('both');
  assert.equal(await value(),candidate);assert.equal(await page.evaluate(()=>getRun().phase),'error');
  assert.ok(!(await page.locator('#polishResults').innerText()).includes('Обязательных правок не обнаружено'));
  replies=[{text:JSON.stringify(clean)}];await run('check');assert.equal(await page.evaluate(()=>getRun().phase),'checked');
  // Protected structure and Arabic diacritics are validated before editor insertion and second API call.
  for(const broken of [candidate.replace('<!-- s001 -->','<!-- s999 -->'),candidate.replace('تَوْحِيدٌ','تَوحيد'),candidate.replace('Примечание редактора.','Изменённая сноска.'),candidate.replace('==?Уточнить термин==','')]){
   await fixture('protected-'+requests.length);await open();const start=requests.length;replies=[{text:broken}];await run('both');
   assert.equal(requests.length,start+1);assert.equal(await value(),'Прежний справочный вариант.');assert.equal(await page.evaluate(()=>getRun().phase),'error');
   assert.equal(await page.locator('#polishResults textarea').inputValue(),broken);
  }
  // An invalid or incomplete report is never represented as an all-clear result.
  for(const bad of ['Not JSON',JSON.stringify({complete:true,issues:[],questions:[]}),JSON.stringify({issues:[],questions})]){
   await fixture('bad-'+requests.length,candidate);await open();replies=[{text:bad}];await run('check');
   assert.equal(await page.evaluate(()=>getRun().phase),'error');assert.equal(await value(),candidate);
   assert.ok((await page.locator('#polishStatus').innerText()).includes('неполный'));
  }
  // Editor changes during generation are retained; generated text is available for manual comparison only.
  await fixture('stale');await open();replies=[{text:candidate,hold:true}];
  await page.locator('#polishRun').click();await page.waitForFunction(()=>workRequest!==null);
  while(!held)await new Promise(r=>setTimeout(r,10));
  await page.evaluate(()=>replaceEditorRange(target,0,0,'Моя новая правка. '));held();held=null;
  await page.waitForFunction(()=>!document.querySelector('#polishRun').disabled);
  assert.equal(await value(),'Моя новая правка. Прежний справочный вариант.');assert.equal(await page.evaluate(()=>getRun().candidate),candidate);
  // A hidden destination must never redirect execCommand into the user's active main editor.
  await fixture('hidden');await open();replies=[{text:candidate,hold:true}];await page.locator('#polishRun').click();
  while(!held)await new Promise(r=>setTimeout(r,10));
  await page.evaluate(()=>{focusPick('translation',0);alignmentMode('focus');focusEditor();});held();held=null;
  await page.waitForFunction(()=>!document.querySelector('#polishRun').disabled);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  assert.equal(await page.evaluate(()=>alignmentSlot('source').editor.value),original);
  assert.equal(await value(),'Прежний справочный вариант.');assert.equal(await page.evaluate(()=>getRun().candidate),candidate);
  await page.evaluate(()=>alignmentMode('off'));
  await page.getByRole('button',{name:'Вставить полученный вариант',exact:true}).click();assert.equal(await value(),candidate);
  // Layout rebuilding during a request must target the new editor, never the detached one.
  await fixture('layout');await open();replies=[{text:candidate,hold:true}];await page.locator('#polishMode').selectOption('polish');await page.locator('#polishRun').click();
  while(!held)await new Promise(r=>setTimeout(r,10));
  await page.evaluate(async()=>{await renderSlots({reload:false});window.target=state.slots.find(s=>s.role==='variant');alignmentSlot('translation').editor.focus();});held();held=null;
  await page.waitForFunction(()=>!document.querySelector('#polishRun').disabled);
  assert.equal(await value(),candidate);assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  // Late answers after cancellation or switching books cannot change either workspace.
  for(const action of ['cancel','close','book']){
   await fixture('late-'+action);await open();replies=[{text:candidate,hold:true}];await page.locator('#polishRun').click();
   while(!held)await new Promise(r=>setTimeout(r,10));
   if(action==='cancel')await page.locator('#polishCancel').click();
   if(action==='close')await page.locator('#workbenchClose').click();
   if(action==='book')await fixture('new-book');
   held();held=null;await page.waitForTimeout(70);
   assert.equal(await value(),'Прежний справочный вариант.');
   assert.equal(await page.evaluate(()=>getRun()?.candidate||''),'');
  }
  // Cancelling only the second stage keeps stage one's output and ignores the late report.
  await fixture('cancel-check');await open();replies=[{text:candidate},{text:JSON.stringify(report),hold:true}];
  await page.locator('#polishRun').click();while(!held)await new Promise(r=>setTimeout(r,10));
  assert.equal(await value(),candidate);await page.locator('#polishCancel').click();held();held=null;await page.waitForTimeout(70);
  assert.equal(await page.evaluate(()=>getRun().report),undefined);assert.equal(await page.evaluate(()=>getRun().rawCheck),undefined);
  assert.equal(await value(),candidate);
  // A closed workflow must not block ordinary requests after another workbench panel is opened.
  await page.locator('#workbenchClose').click();await page.evaluate(()=>showQuestionQueue());
  await page.evaluate(()=>openRequest(target));assert.equal(await page.locator('#reqModal').isVisible(),true);
  await page.locator('#reqCancel').click();await page.locator('#workbenchClose').click();
  // A changed source blocks an otherwise exact suggestion.
  await fixture('stale-report',candidate);await open();replies=[{text:JSON.stringify(report)}];await run('check');
  await page.evaluate(()=>replaceEditorRange(alignmentSlot('source'),0,0,'تَنْبِيهٌ.\n\n'));
  assert.equal(await page.locator('#polishNotice').isVisible(),true);
  await page.locator('.polish-issue').first().getByRole('button',{name:'Принять в вариант',exact:true}).click();assert.equal(await value(),candidate);
  // False evidence and ambiguous fragments cannot be applied.
  await fixture('false-evidence',candidate);await open();
  replies=[{text:JSON.stringify({...report,issues:[{...report.issues[0],evidence:'Нет такой цитаты'}]})}];await run('check');
  assert.equal(await page.locator('.polish-issue').getByRole('button',{name:'Принять в вариант',exact:true}).isDisabled(),true);
  // Polish-only consumes one request and leaves the main text alone.
  await fixture('polish-only');await open();replies=[{text:candidate}];const start=requests.length;await run('polish');
  assert.equal(requests.length,start+1);assert.equal(await value(),candidate);assert.equal(await page.evaluate(()=>getRun().report),undefined);
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),translation);
  await page.locator('#workbenchClose').click();await page.evaluate(()=>target.editor.focus());await page.keyboard.press('Control+z');
  assert.equal(await value(),'Прежний справочный вариант.','the whole generated variant also has native undo');
  assert.deepEqual(await page.evaluate(()=>writes),[]);assert.deepEqual(errors,[]);
  console.log('PASS: three workflow modes, exact second-stage inputs, separate saved issues, manual apply/reject/native undo, no automatic main-text or file edits, failure/resume, reload, protected Arabic/metadata/notes, invalid report, stale/cancel/book guards.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
