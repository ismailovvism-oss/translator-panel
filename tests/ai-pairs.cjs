// Isolated Edge/Chrome with in-memory files and mocked OpenRouter. Never uses a real key.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const source='<!-- s010 -->\nأَصْلٌ ثَابِتٌ.\n\nالتَّوْحِيدُ أَصْلُ الدِّينِ.\n\nوَالْعِبَادَةُ لِلَّهِ وَحْدَهُ.\n\nهَذَا بَيَانُ الْمَسْأَلَةِ.\n\nقَالَ الْمُؤَلِّفُ قَوْلًا آخَرَ.\n\nفِقْرَةٌ لَمْ تُتَرْجَمْ.';
const translation='<!-- s010 -->\nСохранённая пара.\n\n## О единобожии\n\nЕдинобожие — основа религии.\n\nПоклонение посвящается одному Аллаху.\n\nРазъяснение этого вопроса.\n\nПродолжение разъяснения.\n\nАвтор сказал ещё.\n\nДополнение редактора.';
const reply={summary:'Просмотрите предложенные пары.',pairs:[
 {source:[2,3],translation:[2,3],confidence:'likely',reason:'Смысл двух абзацев соответствует.'},
 {source:[4,4],translation:[4,5],confidence:'uncertain',reason:'В переводе мысль разделена. <img src=x onerror=alert(1)>'},
 {source:[5,5],translation:[6,6],confidence:'likely',reason:'Следующее высказывание автора.'},
 {source:[6,6],translation:null,confidence:'uncertain',reason:'Перевод отсутствует.'}
]};
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  // Автосохранение выключено, как в остальных тестах: тест сам решает, когда сохранять
  // (saveAll). Иначе на загруженной машине оно срабатывало через 1,5 с после «Принять»
  // раньше проверки «ничего не записано».
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  let content=JSON.stringify(reply),hold=null;
  await page.route('https://openrouter.ai/api/v1/chat/completions',async route=>{
   requests.push(route.request().postDataJSON());const result=content;
   if(hold)await hold.promise;
   await route.fulfill({contentType:'application/json',body:JSON.stringify({choices:[{message:{content:result}}]})}).catch(()=>{});
  });
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  async function fixture(id='main',ar=source,ru=translation){
   await page.evaluate(async({id,ar,ru})=>{
    await notebookOpen('test',null,id);aiPairProposal=null;
    window.files=new Map([['ar',ar],['ru','---\ntitle: Тест\nstatus: draft\ncustom: сохранить\n---\n\n'+ru+'\n']]);window.writes=[];
    state.fs={kind:'test',read:async h=>files.get(h),write:async(h,t)=>{files.set(h,t);writes.push(h);},ensureWrite:async()=>true,getFile:async dir=>dir==='source'?'ar':'ru'};
    state.mode='folder';state.layout=[{role:'source'},{role:'translation'},{role:'variant',label:'Справочный'}];
    state.blocks=[{label:'test',title:'Тест',status:'draft',srcHandle:'ar',trHandle:'ru'}];
    await openBlock(state.blocks[0]);state.slots.find(s=>s.role==='variant').editor.value='<!-- s900 -->\nСправочный вариант, не для отправки.';
    window.originalEditors=PAIR_ROLES.map(r=>alignmentSlot(r).editor);window.originalTexts=Object.fromEntries(PAIR_ROLES.map(r=>[r,alignmentSlot(r).editor.value]));
    alignmentMode('match');
   },{id,ar,ru});
  }
  async function generate(){
   await page.locator('#pairAI').click();await page.locator('#pairAIRun').click();
   await page.waitForFunction(()=>aiPairProposal?.show&&alignment.mode==='rows');
  }
  const card=i=>page.locator(`[data-ai-key="${i}"]`);
  await fixture();
  // Opening never sends text; missing key never sends a request.
  await page.locator('#pairAI').click();assert.equal(requests.length,0);
  await page.locator('#pairAIRun').click();assert.match(await page.locator('#pairAIStatus').textContent(),/API-ключ/);assert.equal(requests.length,0);
  await page.locator('#workbenchClose').click();
  await page.evaluate(()=>{
   localStorage.setItem('vychitka-api-key','sk-or-v1-isolated-test');
   const p=workPair({source:{from:0,to:0},translation:{from:0,to:0}});reviewSet(p,true);
   const secs=alignmentSectors('source'),text=alignmentSlot('source').editor.value;
   notebook.data.notes.push({id:'question',text:'Уточнить термин.',resolved:false,pair:{workspace:notebook.id,label:state.current.label,id:null,index:1,translationIndex:1,source:text.slice(secs[1].leadStart,secs[1].end),before:text.slice(secs[0].leadStart,secs[0].end),translation:'Единобожие — основа религии.'}});
  });
  // The fixed pair's review is one ID line before its anchor; texts are otherwise unchanged.
  const reviewed=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  assert.equal(await page.evaluate(t=>reviewStripMarks(t),reviewed),translation);assert.ok(reviewed.startsWith('<!-- vychitka-reviewed s010 '));
  await generate();assert.equal(requests.length,1);
  const sent=JSON.parse(requests[0].messages[0].content.split('\nДанные:\n')[1]);
  assert.equal(sent.source.length,6);assert.equal(sent.translation.length,7);assert.equal(sent.source[1].text,'التَّوْحِيدُ أَصْلُ الدِّينِ.');
  assert.match(sent.translation[1].text,/## О единобожии/);assert.equal(sent.source[0].anchor,'s010');
  assert.ok(!requests[0].messages[0].content.includes('Справочный вариант'));assert.ok(!requests[0].messages[0].content.includes('Уточнить термин'));
  assert.equal(await page.locator('[data-ai-status=pending]').count(),3);assert.equal(await page.locator('[data-ai-status=unmatched]').count(),2);
  assert.equal(await page.locator('#pairRows input:checked').count(),0);assert.equal(await page.locator('#pairAIAcceptSelected').isDisabled(),true);
  assert.equal(await page.locator('#pairRows img').count(),0);assert.equal(await page.evaluate(()=>writes.length),0);
  assert.deepEqual(await page.evaluate(()=>aiPairSnapshot().texts),{source,translation:reviewed});
  // Skip / restore does not touch editors, and skipped paragraphs remain visible as unmatched.
  await card(2).getByRole('button',{name:'Пропустить',exact:true}).click();assert.equal(await page.locator('[data-ai-status=unmatched]').count(),4);
  await card(2).getByRole('button',{name:'Вернуть',exact:true}).click();assert.equal(await page.locator('[data-ai-status=unmatched]').count(),2);
  // Correcting a proposed range validates overlap before allowing any mutation.
  await card(1).getByRole('button',{name:'Поправить',exact:true}).click();
  await card(1).getByRole('spinbutton',{name:'Перевод: конец',exact:true}).fill('6');
  await card(1).getByRole('button',{name:'Изменить предложение',exact:true}).click();assert.match(await card(1).locator('.pair-ai-error').textContent(),/несколько/);
  await card(1).getByRole('spinbutton',{name:'Перевод: конец',exact:true}).fill('4');
  await card(1).getByRole('button',{name:'Изменить предложение',exact:true}).click();assert.equal(await page.locator('[data-ai-status=unmatched]').count(),3);
  await card(1).getByRole('button',{name:'Поправить',exact:true}).click();
  await card(1).getByRole('spinbutton',{name:'Перевод: конец',exact:true}).fill('5');
  await card(1).getByRole('button',{name:'Изменить предложение',exact:true}).click();
  if(process.env.AI_PAIRS_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.AI_PAIRS_SCREENSHOT_DIR,'ai-pairs-proposals.png')});
  // Accept one, with IDs above those in reference variants; text stays byte-for-byte intact.
  await card(0).getByRole('button',{name:'Принять',exact:true}).click();
  const linked=await page.evaluate(()=>({texts:aiPairSnapshot().texts,rows:aiPairProposal.rows,notes:notebook.data.notes,
   same:PAIR_ROLES.every((r,i)=>originalEditors[i]===alignmentSlot(r).editor),fixed:workPairReviewed(workPair({source:{from:0,to:0},translation:{from:0,to:0}})),reviewed:workPairReviewed(workPair(aiPairProposal.rows[0]))}));
  assert.equal(linked.rows[0].id,'s901');assert.equal(linked.same,true);assert.equal(linked.fixed,true);assert.equal(linked.reviewed,false);assert.equal(linked.notes[0].pair.id,'s901');
  const strip=s=>s.replace(/<!-- s90[1-3][a-z]? -->\n/g,'');assert.equal(strip(linked.texts.source),source);assert.equal(strip(linked.texts.translation),reviewed);
  assert.equal(await page.evaluate(()=>writes.length),0);
  await card(0).getByRole('button',{name:'Открыть в фокусе',exact:true}).click();
  assert.equal(await page.evaluate(()=>alignmentPairId()),'s901');assert.equal(await page.evaluate(()=>workPairNote(workPair()).text),'Уточнить термин.');
  await page.evaluate(()=>notebook.data.notes[0].text='Уточнить термин подробнее.');
  await page.locator('#focusMatch').click();await page.locator('[data-pair-mode=rows]').click();
  await page.locator('#pairRows').getByRole('button',{name:'Отменить принятие',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>aiPairSnapshot().texts),{source,translation:reviewed});
  assert.equal(await page.evaluate(()=>notebook.data.notes[0].pair.id),null);assert.equal(await page.evaluate(()=>notebook.data.notes[0].text),'Уточнить термин подробнее.');
  // Batch is one reversible action, and acceptance does not mark any proposed pair reviewed.
  await page.locator('#pairRows').getByLabel('Выбрать все предложения',{exact:true}).check();await page.locator('#pairAIAcceptSelected').click();
  assert.equal(await page.locator('[data-ai-status=accepted]').count(),3);assert.equal(await page.evaluate(()=>aiPairProposal.rows.some(p=>workPairReviewed(workPair(p)))),false);
  assert.equal(strip((await page.evaluate(()=>aiPairSnapshot())).texts.source),source);
  await page.locator('#pairRows').getByRole('button',{name:'Отменить принятие',exact:true}).click();
  assert.deepEqual(await page.evaluate(()=>aiPairSnapshot().texts),{source,translation:reviewed});
  await page.locator('#pairRows').getByLabel('Выбрать все предложения',{exact:true}).check();await page.locator('#pairAIAcceptSelected').click();
  await page.evaluate(()=>saveAll());const saved=await page.evaluate(()=>Object.fromEntries(files));
  assert.ok(saved.ar.includes('s901a'));assert.ok(saved.ru.includes('s902b'));assert.ok(saved.ru.includes('custom: сохранить'));assert.equal(strip(saved.ar).trim(),source);
  const savedText=await page.evaluate(()=>aiPairSnapshot().texts);
  await page.reload();await page.waitForSelector('.editor');await fixture('reload',savedText.source,savedText.translation);
  assert.equal(await page.evaluate(()=>alignmentGroup('source','s901').to-alignmentGroup('source','s901').from),1);
  // Invalid model responses are rejected wholly: malformed, out-of-range, overlap, crossings, fixed anchors.
  await fixture('validation');
  const valid=(s,t)=>({source:s,translation:t,confidence:'likely',reason:''});
  const invalid=[null,{pairs:[]}, {pairs:[valid([0,1],[2,2])]}, {pairs:[valid([2,99],[2,2])]},
   {pairs:[valid([2,2],[2,2]),valid([2,3],[3,3])]}, {pairs:[valid([2,2],[4,4]),valid([3,3],[2,2])]},
   {pairs:[valid([1,1],[2,2])]}, {pairs:[valid([2,2],[1,1])]}, {pairs:[valid(null,null)]},
   {pairs:[{...valid([2,2],[2,2]),confidence:'certain'}]}];
  invalid.splice(1,1); // Empty pairs is valid and must show every free paragraph as unmatched.
  for(const data of invalid){
   assert.ok(await page.evaluate(data=>{try{aiPairParse(JSON.stringify(data),aiPairSnapshot());return false;}catch{return true;}},data));
  }
  assert.equal(await page.evaluate(()=>{aiPairProposal=aiPairParse('{"pairs":[]}',aiPairSnapshot());alignmentMode('rows');return document.querySelectorAll('[data-ai-status=unmatched]').length;}),11);
  assert.deepEqual(await page.evaluate(()=>aiPairSnapshot().texts),{source,translation});
  // Fixed barriers in the middle, and malformed existing anchors cannot be crossed.
  assert.ok(await page.evaluate(()=>{
   const s={workspace:notebook.id,label:'test',texts:{source:'أول\n\n<!-- s1 -->\nثابت\n\nآخر',translation:'Первый\n\n<!-- s1 -->\nФиксированный\n\nПоследний'}};
   try{aiPairParse('{"pairs":[{"source":[1,1],"translation":[3,3],"confidence":"likely"}]}',s);return false;}catch{return true;}
  }));
  content='not json';await page.locator('#pairAI').click();await page.locator('#pairAIRun').click();
  await page.waitForFunction(()=>document.getElementById('pairAIStatus').textContent.includes('не в формате'));assert.equal(await page.evaluate(()=>writes.length),0);
  content=JSON.stringify(reply);await page.locator('#pairAIRun').click();await page.waitForFunction(()=>aiPairProposal?.rows.length===3);
  // An edit invalidates all pending suggestions; accepting stale data cannot overwrite it.
  await page.evaluate(()=>{const ed=alignmentSlot('translation').editor;ed.value+='\n\nНовый абзац.';ed.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.waitForFunction(()=>document.getElementById('pairRows').textContent.includes('устарели'));
  await page.evaluate(()=>aiPairAccept([0]));assert.ok((await page.evaluate(()=>alignmentSlot('translation').editor.value)).endsWith('Новый абзац.'));assert.equal(await page.evaluate(()=>alignmentSectors('source').some(s=>s.id==='s901')),false);
  // Late response after editing is ignored. Cancel is retryable and performs no text mutation.
  await fixture('late');hold={};hold.promise=new Promise(resolve=>hold.release=resolve);
  await page.locator('#pairAI').click();const beforeRequests=requests.length;await page.locator('#pairAIRun').click();
  await page.waitForFunction(()=>document.getElementById('pairAIRun').disabled);
  while(requests.length===beforeRequests)await new Promise(r=>setTimeout(r,20));
  await page.evaluate(()=>{alignmentSlot('source').editor.value+='\n\nإِضَافَةٌ.';});hold.release();hold=null;
  await page.waitForFunction(()=>document.getElementById('pairAIStatus').textContent.includes('За время запроса'));
  assert.equal(await page.evaluate(()=>aiPairProposal),null);await page.locator('#workbenchClose').click();
  hold={};hold.promise=new Promise(resolve=>hold.release=resolve);await page.locator('#pairAI').click();await page.locator('#pairAIRun').click();
  await page.locator('#workbenchContent').getByRole('button',{name:'Отменить запрос',exact:true}).click();hold.release();hold=null;
  assert.equal(await page.locator('#pairAIRun').isDisabled(),false);assert.equal(await page.evaluate(()=>aiPairProposal),null);
  await page.locator('#workbenchClose').click();
  // Adding an anchor after an Arabic heading changes a neighbouring legacy key,
  // but not that pair's review or question. Undo restores both associations.
  await fixture('neighbour','## بَابٌ\n\nأَوَّلُ فَقْرَةٍ.\n\nثَانِي فَقْرَةٍ.','Первый абзац.\n\nВторой абзац.');
  await page.evaluate(()=>{
   const picks={source:{from:1,to:1},translation:{from:1,to:1}},p=workPair(picks);window.neighbourKey=workPairKey(p);
   reviewSet(p,true);notebook.data.notes.push({id:'next',pair:p,text:'Решённый вопрос.',resolved:true});
   aiPairProposal=aiPairParse('{"pairs":[{"source":[1,1],"translation":[1,1],"confidence":"likely"}]}',aiPairSnapshot());
   alignmentMode('rows');aiPairAccept([0]);
  });
  assert.ok(await page.evaluate(()=>{const p=workPair({source:{from:1,to:1},translation:{from:1,to:1}});return workPairReviewed(p)&&workPairNote(p)?.id==='next'&&workPairKey(p)!==neighbourKey;}));
  await page.locator('#pairRows').getByRole('button',{name:'Отменить принятие',exact:true}).click();
  assert.ok(await page.evaluate(()=>{const p=workPair({source:{from:1,to:1},translation:{from:1,to:1}});return workPairReviewed(p)&&workPairNote(p)?.id==='next'&&workPairKey(p)===neighbourKey;}));
  // Snapshot workspace and section are checked even when both texts are identical.
  assert.equal(await page.evaluate(()=>{const snapshot=aiPairSnapshot();return aiPairCurrent({...snapshot,workspace:'another-book'});}),false);
  assert.equal(await page.evaluate(()=>{const snapshot=aiPairSnapshot();return aiPairCurrent({...snapshot,label:'another-section'});}),false);
  // Notes are absent from model context, including heading-looking lines inside them.
  assert.ok(await page.evaluate(()=>{
   const snapshot=aiPairSnapshot();snapshot.texts.source+='\n\n<!-- note -->\n# личное\nсекрет заметки\n<!-- /note -->';
   return !aiPairPrompt(snapshot).includes('секрет заметки');
  }));
  // Notes in a merged pair prefer an unresolved question over an older resolved note.
  await page.evaluate(()=>{const pair={label:'test',id:'s123'};notebook.data.notes=[{id:'a',pair,text:'Решён',resolved:true},{id:'b',pair,text:'Открыт',resolved:false}];window.notePair=pair;});
  assert.equal(await page.evaluate(()=>workPairNote(notePair).text),'Открыт');
  assert.deepEqual(errors,[]);console.log('AI pairing: preview, grouped links, correction, skip, explicit batch, notes, undo, save, validation, stale response and cancel passed.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
