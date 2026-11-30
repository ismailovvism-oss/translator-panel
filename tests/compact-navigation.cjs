// Offline desktop navigation, dynamic labels and a touch viewport without hover.
const assert=require('node:assert/strict');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const url=pathToFileURL(path.join(__dirname,'../vychitka.html')).href;
async function loadBook(page){
  await page.route(/^https?:/,r=>r.abort());
  await page.addInitScript(()=>localStorage.setItem('vychitka-autosync','off'));
  await page.goto(url);await page.waitForSelector('.editor');
  await page.evaluate(async()=>{
    await notebookOpen('test',null,'compact-navigation');
    state.mode='library';state.book={srcRtl:true,transRtl:false,single:false};
    const source='<!-- s001 -->\nالْقَوْلُ وَالْعَمَلُ.\n\n<!-- s002 -->\nوَالْعِلْمُ.';
    const translation='<!-- s001 -->\nСлово и дело.\n\n<!-- s002 -->\nИ знание.';
    state.fs={read:async key=>key==='ar'?source:translation,write:async()=>{throw Error('Unexpected write');}};
    state.layout=[{role:'source'},{role:'translation'}];state.blocks=[{label:'390–395',title:'Слово и дело',srcHandle:'ar',trHandle:'ru'}];
    notebook.data.actionRailOpen=true;
    notebook.data.glossary=[{id:'word',term:'القول',translation:'слово'}];
    await openBlock(state.blocks[0]);normalOpenEntry(reviewCatalogue().entries[0]);
    await new Promise(r=>requestAnimationFrame(r));
  });
}
(async()=>{
 const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
 try{
  const point=async(width,touch=false)=>{
    const ctx=await browser.newContext({viewport:{width,height:900},hasTouch:touch,isMobile:touch});
    const page=await ctx.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await loadBook(page);
    if(!await page.locator('#actionRail').isVisible())await page.locator('#normalActionsToggle').click();
    const names=await page.locator('.rail-tabs [role=tab]').allTextContents();
    assert.deepEqual(names,['Действия','Сноски','Заметки','Для читателя','Термины · 1']);
    const metrics=await page.evaluate(()=>{
      const tabs=[...document.querySelectorAll('.rail-tab')],rects=tabs.map(el=>el.getBoundingClientRect());
      return {tops:rects.map(r=>r.top),sizes:tabs.map(el=>parseFloat(getComputedStyle(el).fontSize)),
        rail:$('actionRail').clientWidth,overflow:document.documentElement.scrollWidth>innerWidth,
        icon:getComputedStyle($('searchBtn'),'::before').maskImage,count:getComputedStyle($('rail-tab-terms'),'::after').content};
    });
    assert.ok(!metrics.overflow,JSON.stringify(metrics));
    if(touch){
      assert.ok(metrics.sizes.every(s=>s>=12),JSON.stringify(metrics));
      assert.ok(await page.getByRole('tab',{name:'Для читателя'}).isVisible());
    }else{
      assert.equal(new Set(metrics.tops).size,1,JSON.stringify(metrics));
      assert.ok(metrics.sizes.every(s=>s===0),JSON.stringify(metrics));
      assert.ok(metrics.icon.includes('image/svg+xml'),metrics.icon);
      assert.equal(metrics.count,'"1"');
      assert.ok(await page.getByRole('tab',{name:'Термины · 1'}).isVisible());
      await page.locator('#searchBtn').click();assert.ok(await page.locator('#findClose').isVisible());await page.keyboard.press('Escape');
      await page.locator('#rail-tab-actions').focus();await page.keyboard.press('End');
      assert.ok(await page.locator('#rail-pane-terms').isVisible());await page.keyboard.press('Home');
      assert.ok(await page.locator('#rail-pane-actions').isVisible());
      const editor=page.locator('[data-role=translation] .editor');
      await editor.focus();await editor.press('End');await editor.press('Space');
      assert.equal(await page.locator('#saveAllBtn').isEnabled(),true);
      assert.equal(await page.locator('#saveAllBtn').getAttribute('class').then(v=>v.includes('has-changes')),true);
      const fix=page.locator('#railFormat [data-md=bold]');await fix.hover();
      await page.locator('#railToolHint').waitFor({state:'visible'});
      if(process.env.COMPACT_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.COMPACT_SCREENSHOT_DIR,'desktop-'+width+'.png')});
    }
    assert.deepEqual(errors,[]);await ctx.close();
  };
  await point(1440);await point(900);await point(390,true);
  console.log('OK compact navigation at two desktop widths, tab count, editing, keyboard navigation and visible touch labels.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
