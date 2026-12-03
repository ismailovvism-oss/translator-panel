// Variant vs translation: differences by paragraph and footnote, word highlights, accept / keep mine,
// accept all with confirmation, review marks moved to the new text, native undo, variant chips,
// careful cases (Arabic, digits), service lines never transferred, ordinal matching only when safe.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar=['<!-- ص: 12 -->','<!-- s001 -->','التَّوْحِيدُ أَصْلُ الدِّينِ.','','<!-- s002 -->','الإِيمَانُ قَوْلٌ وَعَمَلٌ.','',
  '<!-- s003 -->','الصَّلَاةُ عِمَادُ الدِّينِ فِي مَوْضِعَيْنِ.','','<!-- s004 -->','وَالزَّكَاةُ حَقُّ الْمَالِ.'].join('\n');
const ru=['<!-- s001 -->','Единобожие — основа религии.','','<!-- s002 -->','## Об имане','Иман — это слова и деяния.[^1]','',
  '<!-- s003 -->','Молитва — опора религии, сказал он в 2 местах.','','<!-- s004 -->','Закат — право имущества («حَقُّ الْمَالِ»).','',
  '[^1]: Так считают ахлю-с-сунна.'].join('\n');
// Вариант — копия перевода со служебными строками и правками слоя (+ строка причины).
const variantOf=t=>t.replace('основа религии.','основа веры.')
  .replace('<!-- s002 -->','<!-- why: «деяния → дела», решение автора -->\n<!-- s002 -->')
  .replace('слова и деяния','слова и дела').replace('в 2 местах','в 3 местах')
  .replace('حَقُّ الْمَالِ»','حَقّ الْمَالِ»').replace('Так считают ахлю-с-сунна.','Так считают приверженцы сунны.');
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1500,height:950}}),errors=[];
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));page.on('pageerror',e=>errors.push(e.message));
  let dialogs=[];page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
  await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
  // Книга: перевод проверен целиком, вариант лежит в variants/ и ещё не открыт.
  const reviewed=await page.evaluate(async({ar,ru})=>{
   await notebookOpen('test',null,'variant-diff');state.mode='folder';state.book={srcRtl:true,transRtl:false,single:false};
   window.files=new Map([['ar',ar],['ru','---\ntitle: Тест\nstatus: draft\n---\n\n'+ru]]);
   state.fs={kind:'test',read:async h=>files.get(h),write:async(h,t)=>files.set(h,t),ensureWrite:async()=>true,
     list:async dir=>[...files.keys()].filter(k=>k.startsWith(dir+'/')).map(k=>({name:k.slice(dir.length+1),handle:k})),
     getFile:async(dir,name,create)=>{const k=dir+'/'+name;if(!files.has(k)){if(!create)throw new Error('нет файла');files.set(k,'');}return k;}};
   state.layout=[{role:'source'},{role:'translation'}];
   state.blocks=[{label:'390-395',status:'draft',srcHandle:'ar',trHandle:'ru'}];
   await openBlock(state.blocks[0]);
   for(const p of reviewCatalogue().entries)reviewSet(workPair(p),true);
   await saveAll();
   return alignmentSlot('translation').editor.value;
  },{ar,ru});
  assert.equal((reviewed.match(/vychitka-reviewed/g)||[]).length,4,'all four pairs reviewed');
  const variant=variantOf(reviewed);
  await page.evaluate(v=>{files.set('variants/390-395 слой 1.md',v);files.set('variants/390-395 gemini.md','');},variant);
  await page.evaluate(()=>openBlock(state.blocks[0]));
  await page.waitForFunction(()=>!$('bhVariants').hidden);
  // Ярлыки вариантов раздела видны в строке раздела; окно открывается одним нажатием.
  assert.deepEqual(await page.evaluate(()=>[...$('bhVariants').querySelectorAll('button')].map(b=>b.textContent)),['слой 1','gemini']);
  await page.locator('#bhVariants button',{hasText:'слой 1'}).click();
  await page.waitForFunction(()=>state.slots.some(s=>s.role==='variant'&&s.editor?.value.includes('основа веры')));
  await page.waitForFunction(()=>document.querySelector('.vdiff-bar:not([hidden]) .vdiff-count')?.textContent==='Отличий: 5');
  assert.equal(await page.evaluate(()=>$('bhVariants').querySelector('.is-open')?.textContent),'слой 1');
  const state0=await page.evaluate(()=>{
   const t=alignmentSlot('translation'),v=state.slots.find(s=>s.role==='variant'),r=vdiffResult(v);
   return {items:r.items.map(i=>[i.label,i.flags.join('+'),!!i.manual,i.why,i.refBy||'']),problems:r.problems,
    del:[...t.backdrop.querySelectorAll('.bd-diff-del')].map(e=>e.textContent),ins:[...v.backdrop.querySelectorAll('.bd-diff-ins')].map(e=>e.textContent),
    bars:t.backdrop.querySelectorAll('.bd-diffp').length,vbars:v.backdrop.querySelectorAll('.bd-diffp').length,
    textsIntact:t.backdrop.textContent===t.editor.value&&v.backdrop.textContent===v.editor.value};
  });
  assert.deepEqual(state0.items,[
   ['абзац s001','',false,null,''],['абзац s002','',false,'«деяния → дела», решение автора',''],
   ['сноска 1','',false,null,'s002'],['абзац s003','цифры',false,null,''],['абзац s004','арабский текст',false,null,'']]);
  assert.deepEqual(state0.problems,[]);
  assert.deepEqual(state0.del,['религии','деяния','2','حَقُّ','ахлю-с-сунна'],'in text order: definitions are at the end');
  assert.deepEqual(state0.ins,['веры','дела','3','حَقّ','приверженцы сунны']);
  assert.equal(state0.bars,6,'heading and body of s002 are both marked');assert.equal(state0.vbars,6);
  assert.equal(state0.textsIntact,true,'backdrop text must equal editor text');
  // ▸ — первое отличие: перевод, оригинал и вариант показывают одно место.
  const bar=page.locator('.vdiff-bar');
  await bar.locator('button[title="К первому отличию"]').click();
  assert.equal(await bar.locator('.vdiff-where').textContent(),'абзац s001');
  assert.equal(await bar.locator('.vdiff-chg').textContent(),'религии → веры');
  const beforeAccept=await page.evaluate(()=>alignmentSlot('translation').editor.value);
  await bar.locator('button.vdiff-accept').click();
  const afterAccept=await page.evaluate(()=>{
   const t=alignmentSlot('translation'),c=reviewCatalogue();
   return {text:t.editor.value,reviewed:c.entries.map(p=>p.reviewed),count:document.querySelector('.vdiff-count').textContent,
    where:document.querySelector('.vdiff-where').textContent,focus:document.activeElement===t.editor,variant:state.slots.find(s=>s.role==='variant').editor.value};
  });
  assert.match(afterAccept.text,/Единобожие — основа веры\./);
  assert.deepEqual(afterAccept.reviewed,[true,true,true,true],'accepted pair stays reviewed, others untouched');
  assert.notEqual(afterAccept.text.match(/vychitka-reviewed s001 (\w+)/)[1],beforeAccept.match(/vychitka-reviewed s001 (\w+)/)[1],'mark moved to the new text');
  assert.equal(afterAccept.text.replace(/vychitka-reviewed s001 \w+/,'').replace('основа веры','основа религии'),beforeAccept.replace(/vychitka-reviewed s001 \w+/,''),'only the paragraph and its mark change');
  assert.equal(afterAccept.count,'Отличий: 4');assert.equal(afterAccept.where,'абзац s002','next difference becomes current');
  assert.equal(afterAccept.focus,true);assert.equal(afterAccept.variant,variant,'accept never edits the variant');
  // Ctrl+Z отменяет принятие целиком — вместе с переставленной отметкой.
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),beforeAccept);
  await page.waitForFunction(()=>document.querySelector('.vdiff-count')?.textContent==='Отличий: 5');
  // «Оставить моё» меняет только вариант; причина видна у отличия.
  await page.evaluate(()=>{const v=state.slots.find(s=>s.role==='variant');vdiffShow(v,vdiffResult(v).items[1]);});
  await page.waitForFunction(()=>document.querySelector('.vdiff-why')?.textContent==='Почему: «деяния → дела», решение автора');
  await bar.locator('button',{hasText:'Оставить моё'}).click();
  const kept=await page.evaluate(()=>({t:alignmentSlot('translation').editor.value,v:state.slots.find(s=>s.role==='variant').editor.value,count:document.querySelector('.vdiff-count').textContent}));
  assert.equal(kept.t,beforeAccept,'keep mine never touches the translation');
  assert.match(kept.v,/Иман — это слова и деяния\.\[\^1\]/);assert.match(kept.v,/<!-- why:/,'service lines of the variant stay');
  assert.equal(kept.count,'Отличий: 4');
  // «Принять все»: с подтверждением, без мест с пометкой, одной правкой и с сохранением проверенности.
  await page.evaluate(()=>{window.inputs=0;alignmentSlot('translation').editor.addEventListener('input',()=>window.inputs++);});
  await bar.locator('button.vdiff-all').click();
  assert.equal(dialogs.length,1);assert.match(dialogs[0],/Принять 2 отличия из варианта «слой 1» в перевод\?/);assert.match(dialogs[0],/Ещё 2 — с пометкой \(цифры, арабский текст\)/);
  const all=await page.evaluate(()=>{const t=alignmentSlot('translation');return {text:t.editor.value,reviewed:reviewCatalogue().entries.map(p=>p.reviewed),
    left:vdiffResult(state.slots.find(s=>s.role==='variant')).items.map(i=>i.label)};});
  assert.match(all.text,/основа веры\./);assert.match(all.text,/\[\^1\]: Так считают приверженцы сунны\./);assert.match(all.text,/слова и деяния/);
  assert.doesNotMatch(all.text,/why:/,'service lines of the variant never reach the translation');
  assert.equal((all.text.match(/<!-- s00\d -->/g)||[]).length,4,'anchors untouched');
  assert.deepEqual(all.reviewed,[true,true,true,true],'s002 references the changed footnote and stays reviewed');
  assert.deepEqual(all.left,['абзац s003','абзац s004']);
  // Правка многострочная (от отметки s002 до определения сноски в конце), а окно узнаёт о ней
  // одним событием input. Chrome шлёт их по строке, и окно перерисовывалось сотни раз (14 с).
  const span=(a,b)=>{let p=0,s=0;while(p<a.length&&a[p]===b[p])p++;while(s<a.length-p&&s<b.length-p&&a[a.length-1-s]===b[b.length-1-s])s++;return b.slice(p,b.length-s);};
  assert.match(span(beforeAccept,all.text),/\n/,'the accept-all edit spans several lines');
  assert.equal(await page.evaluate(()=>window.inputs),1,'one input event per edit, not one per inserted line');
  await page.keyboard.press('Control+z');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),beforeAccept,'one undo step for accept all');
  await page.keyboard.press('Control+y');
  assert.equal(await page.evaluate(()=>alignmentSlot('translation').editor.value),all.text);
  // Осторожные места принимаются по одному: цифры и арабский переносятся дословно.
  for(const label of ['абзац s003','абзац s004']){
   await page.evaluate(l=>{const v=state.slots.find(s=>s.role==='variant');vdiffShow(v,vdiffResult(v).items.find(i=>i.label===l));},label);
   await page.waitForFunction(l=>document.querySelector('.vdiff-where')?.textContent===l,label);
   assert.equal(await bar.locator('.vdiff-flag').count(),1);
   await bar.locator('button.vdiff-accept').click();
  }
  const done=await page.evaluate(()=>{const t=alignmentSlot('translation'),v=state.slots.find(s=>s.role==='variant');
   return {text:t.editor.value,ok:document.querySelector('.vdiff-ok')?.textContent,reviewed:reviewCatalogue().entries.map(p=>p.reviewed),src:alignmentSlot('source').editor.value,
    diffs:t.backdrop.querySelectorAll('.bd-diffp,.bd-diff-del').length+v.backdrop.querySelectorAll('.bd-diffp,.bd-diff-ins').length};});
  assert.equal(done.ok,'✓ Совпадает с переводом');assert.equal(done.diffs,0);
  assert.ok(done.text.includes('(«حَقّ الْمَالِ»)'),'Arabic taken from the variant code point for code point');
  assert.match(done.text,/в 3 местах/);assert.deepEqual(done.reviewed,[true,true,true,true]);
  assert.equal(done.src,ar,'original untouched');
  // Набранное после показа отличия не затирается устаревшим решением.
  const stale=await page.evaluate(()=>{
   const t=alignmentSlot('translation'),v=state.slots.find(s=>s.role==='variant');
   v.editor.value=v.editor.value.replace('основа веры','основа истины');updateBackdrop(v);
   const item=vdiffResult(v).items[0];
   t.editor.value=t.editor.value.replace('основа веры','основа веры и');updateBackdrop(t);
   const before=t.editor.value,ok=vdiffApply(v,[item],'translation');return {ok,same:t.editor.value===before};
  });
  assert.deepEqual(stale,{ok:false,same:true});
  // Вариант без якорей сравнивается по порядку только при равном числе абзацев.
  const ordinal=await page.evaluate(({ru})=>{
   const bare=ru.replace(/<!-- s00\d -->\n/g,'').replace('основа религии','основа веры');
   const r1=vdiffCompute(ru,bare),r2=vdiffCompute(ru,bare+'\n\nЛишний абзац.');
   const mixed=vdiffCompute(ru,ru.replace('<!-- s003 -->','<!-- s103 -->'));
   return {ordered:r1.ordered,items:r1.items.map(i=>i.label),extra:r2.items.length,problem:r2.problems[0]||'',mixed:mixed.problems[0]||''};
  },{ru});
  assert.equal(ordinal.ordered,true);assert.deepEqual(ordinal.items,['абзац s001']);
  assert.equal(ordinal.extra,0);assert.match(ordinal.problem,/^Не сопоставлены абзацы: в переводе 4 \(s001, s002, s003, s004\), в варианте 5\./);
  assert.match(ordinal.mixed,/^Не сопоставлены абзацы: в переводе 1 \(s003\), в варианте 1 \(s103\)\./,'a foreign anchor forbids ordinal matching');
  // Скрыть подсветку варианта — настройка тетради; вариант без отличий не мешает работе.
  await page.evaluate(()=>{const v=state.slots.find(s=>s.role==='variant');v.editor.value=v.editor.value.replace('основа истины','основа веры');updateBackdrop(v);vdiffSchedule();});
  await page.locator('.vdiff-bar button.vdiff-hide').click();
  await page.waitForFunction(()=>document.querySelector('.vdiff-bar .vdiff-muted')?.textContent==='Отличия от перевода скрыты.');
  assert.equal(await page.evaluate(()=>notebook.data.vdiffOff['слой 1']),true);
  assert.deepEqual(errors,[]);
  console.log('PASS: variant differences by paragraph and footnote, word highlights, accept/keep/accept all with review marks kept, native undo, chips, careful cases, stale guard, safe ordinal matching.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1);});
