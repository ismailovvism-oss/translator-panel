// Inline notes in editor previews and a separate followed result. No writes or network.
const assert=require('node:assert/strict'),path=require('node:path'),{pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const ar='<!-- s001 -->\nعِبَارَةٌ[^1].\n\n<!-- fn1 -->\nتَعْلِيقٌ عَرَبِيٌّ.';
const tail='Последние слова длинной сноски.';
const ru='<!-- s001 -->\nПеревод[^1]. Продолжение[^два].\n\n[^1]: **Первая строка**. Вложенная[^два].\n\n    '+
  'Пояснение. '.repeat(190)+tail+'\n\n[^два]: Второе объяснение.';
(async()=>{
  const b=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try {
    const page=await b.newPage({viewport:{width:1460,height:930}}),errors=[];
    page.on('pageerror',e=>errors.push(e.message));await page.route(/^https?:/,r=>r.abort());
    await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
    await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);await page.waitForSelector('.editor');
    await page.evaluate(async ({ar,ru})=>{
      await notebookOpen('test',null,'preview-footnotes');
      state.mode='library';state.book={srcRtl:true,transRtl:false,single:false,transLang:'ru'};
      state.fs={read:async h=>h==='ar'?ar:ru,write:async()=>{throw Error('unexpected write');}};
      state.layout=[{role:'source'},{role:'translation'},{role:'result'}];
      state.blocks=[{label:'1',title:'Раздел',srcHandle:'ar',trHandle:'ru'}];
      await openBlock(state.blocks[0]);alignmentMode('off');
      alignmentSlot('translation').editor.focus();
    },{ar,ru});
    const result=page.locator('.pane[data-role=result] .result-view'),slot=r=>page.locator('.pane[data-role='+r+']');
    const russian=slot('translation').locator('.pane-preview'),arabic=slot('source').locator('.pane-preview');
    function ref(view,id){return view.locator('.pv-fn[data-fn="'+id+'"]').first();}
    async function cycle(){
      if(!await page.locator('#viewMenu').evaluate(e=>e.open))await page.locator('#viewMenu summary').click();
      await page.locator('#previewBtn').click();
    }
    await ref(result,'1').click();
    assert.ok((await result.locator('.pv-inline-note').innerText()).includes(tail));
    await slot('source').locator('.editor').focus();
    assert.equal(await result.locator('.pv-inline-note').count(),0);
    await ref(result,'1').focus();await page.keyboard.press('Enter');
    assert.ok((await result.locator('.pv-inline-note').innerText()).includes('تَعْلِيقٌ عَرَبِيٌّ.'));
    await page.keyboard.press('Space');assert.equal(await result.locator('.pv-inline-note').count(),0);
    await cycle();assert.ok(await russian.isVisible());
    await ref(russian,'1').click();let note=russian.locator('.pv-inline-note').first();
    assert.equal(await note.locator('strong').innerText(),'Первая строка');
    assert.ok((await note.innerText()).includes(tail));
    assert.ok(await note.evaluate(el=>el.scrollHeight<=el.clientHeight+2));
    await ref(note,'два').click();assert.ok((await note.locator('.pv-inline-note').innerText()).includes('Второе объяснение.'));
    await ref(russian,'1').click();assert.equal(await russian.locator('.pv-inline-note').count(),0);
    await cycle();assert.ok(!await slot('translation').locator('.editor').isVisible());
    await ref(arabic,'1').click();assert.ok((await arabic.locator('.pv-inline-note').innerText()).includes('تَعْلِيقٌ عَرَبِيٌّ.'));
    await ref(russian,'1').click();assert.ok((await russian.locator('.pv-inline-note').innerText()).includes(tail));
    await cycle();
    assert.deepEqual(await page.evaluate(()=>['source','translation'].map(r=>alignmentSlot(r).editor.value)),[ar,ru]);
    assert.deepEqual(errors,[]);
    console.log('Preview notes OK: own text, followed source, nested notes, editable + result modes, keyboard and full length.');
  } finally {await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
