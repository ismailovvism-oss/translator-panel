// Browser-only book. Ordinary/focus reading, one exception, safe navigation and offline summaries.
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try {
    const page=await browser.newPage({viewport:{width:1440,height:950}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.route(/^https?:/,route=>route.abort());
    await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
    await page.goto(pathToFileURL(path.join(__dirname,'../vychitka.html')).href);
    await page.waitForSelector('.editor');
    await page.evaluate(async()=>{
      await notebookOpen('test',null,'rail-term-tests');
      state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
      const a='<!-- s001 -->\nخبر الكاذب.\n\n<!-- s002 -->\nعلم.',r='<!-- s001 -->\nСообщение.\n\n<!-- s002 -->\nЗнание.';
      const files=new Map([['a1',a],['r1',r],['a2',a],['r2',r]]);
      state.fs={read:async h=>files.get(h),write:async()=>{throw new Error('Unexpected file write');}};
      state.layout=[{role:'source'},{role:'translation'}];
      state.blocks=['I','II'].map((label,i)=>({label,title:label,srcHandle:'a'+(i+1),trHandle:'r'+(i+1)}));
      notebook.data.glossary=[{id:'first',term:'خبر',keys:['خبر الكاذب'],translation:'высказывание',alternatives:'высказывани*',avoid:'сообщени*',note:''},
        {id:'second',term:'الكاذب',translation:'лжеца',note:''}];
      await openBlock(state.blocks[0]);normalOpenEntry(reviewCatalogue().entries[0]);
    });
    const rail=page.locator('#rail-terms-overview'),tab=page.locator('#rail-tab-terms');
    const bodies=()=>page.evaluate(()=>PAIR_ROLES.map(r=>alignmentSlot(r).editor.value));
    const original=await bodies();
    assert.equal(await tab.innerText(),'Термины · 2');
    await tab.click();
    assert.equal(await rail.locator('[data-term]').count(),2);
    assert.ok(await page.locator('.backdrop .term-ink-source').count()>0);
    assert.ok(await page.locator('.backdrop .term-ink-avoid').count()>0);
    await rail.locator('[data-term=first]').getByText('Здесь перевод подходит').click();
    assert.equal(await rail.locator('[data-term=first] .term-state').innerText(),'Здесь перевод подходит');
    assert.equal(await rail.locator('[data-term=second] .term-state').innerText(),'Проверьте перевод');
    await page.locator('#rail-tab-reader').click();
    assert.equal(await page.locator('.backdrop [class^=term-ink]').count(),0);
    await tab.click();await rail.getByText('По книге',{exact:true}).click();
    const list=page.locator('#workbenchContent');
    await list.getByText('Только расхождения').click();
    assert.equal(await list.locator('.term-result-section').count(),2);
    await list.locator('select').selectOption('first');
    assert.equal(await list.locator('.term-result-section').count(),1);
    assert.match(await list.locator('summary').innerText(),/II/);
    await list.getByRole('button',{name:'s001 · خبر'}).click();
    assert.equal(await page.evaluate(()=>state.current.label),'II');
    assert.equal(await rail.locator('[data-term=first] .term-state').innerText(),'Есть нежелательный вариант');
    await page.evaluate(()=>openWorkFocus());
    assert.ok(await rail.locator('[data-term=first]').isVisible());
    await rail.getByText('К результатам').click();
    assert.ok(await list.getByText('Только расхождения').isVisible());
    await page.locator('#workbenchClose').click();
    await page.evaluate(async()=>{await openBlock(state.blocks[0]);reviewOpenEntry(reviewCatalogue().entries[0]);selectRailTab('terms');});
    assert.equal(await rail.locator('[data-term=first] .term-state').innerText(),'Здесь перевод подходит');
    assert.deepEqual(await bodies(),original);
    await page.evaluate(()=>{
      const slot=alignmentSlot('translation');slot.editor.setRangeText(' новое',slot.editor.value.indexOf('.'),slot.editor.value.indexOf('.'),'end');
      slot.editor.dispatchEvent(new Event('input',{bubbles:true}));refreshNormalWork();
    });
    assert.equal(await rail.locator('[data-term=first] .term-state').innerText(),'Есть нежелательный вариант');
    assert.deepEqual(errors,[]);
    console.log('PASS pair hints, scoped highlights, per-rule exceptions, live text and cross-section navigation');
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
