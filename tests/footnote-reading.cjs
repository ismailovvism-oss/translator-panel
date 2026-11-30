// Real caret clicks and independent working drafts in an isolated browser book.
const assert = require("node:assert/strict");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {chromium} = require(process.env.PLAYWRIGHT_MODULE||"playwright");
(async()=>{
  const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:910}});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route(/^https?:/,route=>route.abort());
    await page.addInitScript(()=>localStorage.setItem("vychitka-autosync","off"));
    await page.goto(pathToFileURL(path.join(__dirname,"../vychitka.html")).href);
    await page.waitForSelector(".editor");
    const long=Array.from({length:35},(_,i)=>"Длинный абзац "+i+". "+"Строка сноски. ".repeat(5)).join("\n\n");
    await page.evaluate(async long=>{
      await notebookOpen("test",null,"footnote-reading");
      state.mode="folder";state.book=null;
      const files=new Map([["a","<!-- s001 -->\nأَصْلٌ [^س]\n\n[^س]: شَرْحٌ."],["r","<!-- s001 -->\nПеревод[^long] и вторая ссылка[^other].\n\n[^long]: "+long.replaceAll("\n","\n    ")+"\n\n[^other]: Другая сноска."]]);
      state.fs={read:async h=>files.get(h),write:async()=>{throw Error("Unexpected write");}};
      state.layout=[{role:"source"},{role:"translation"}];state.blocks=[{label:"1",title:"Тест",srcHandle:"a",trHandle:"r"}];
      await openBlock(state.blocks[0]);normalOpenEntry(reviewCatalogue().entries[0]);
    },long);
    async function hit(role,id){
      const point=await page.evaluate(({role,id})=>{
        const slot=alignmentSlot(role),walker=document.createTreeWalker(slot.backdrop,NodeFilter.SHOW_TEXT);
        while(walker.nextNode()){
          const node=walker.currentNode,at=node.textContent.indexOf("[^"+id+"]");
          if(at<0)continue;
          const range=document.createRange();range.setStart(node,at+2);range.setEnd(node,at+3);
          const r=range.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};
        }
        throw Error("No reference visible for "+id);
      },{role,id});
      await page.mouse.click(point.x,point.y);
    }
    const input=page.locator("#nearFootnoteText");
    await page.locator("#actionRailClose").click();
    await hit("translation","long");
    assert.equal(await input.inputValue(),long);
    assert.equal(await page.evaluate(()=>railTabs.active),"footnotes");
    async function expectFullHeight(){
      const sizes=await input.evaluate(e=>[e.clientHeight,e.scrollHeight,$("rail-footnotes-overview").clientHeight,$("rail-footnotes-overview").scrollHeight]);
      assert.ok(sizes[1]<=sizes[0]+1,JSON.stringify(sizes));
      assert.ok(sizes[3]>sizes[2]+100,JSON.stringify(sizes));
    }
    await expectFullHeight();
    await page.setViewportSize({width:1120,height:820});await expectFullHeight();
    const edited=long+"\n\nДобавлено.";
    await input.fill(edited);await expectFullHeight();
    await hit("translation","other");assert.equal(await input.inputValue(),"Другая сноска.");
    await hit("translation","long");assert.equal(await input.inputValue(),edited);
    // Use a real second tool while a footnote draft is retained.
    await page.evaluate(()=>{const box=openWorkbench("Незавершённое редактирование",false,{tab:"notes"});const t=document.createElement("textarea");t.id="otherDraft";t.value="Набираю";box.append(t);window.keepField=t;});
    await hit("translation","other");assert.equal(await input.inputValue(),"Другая сноска.");
    await page.locator("#rail-tab-notes").click();
    assert.ok(await page.locator("#otherDraft").evaluate(n=>n===keepField&&n.value==="Набираю"));
    await page.locator("#workbenchClose").click();
    await page.evaluate(()=>{alignmentMode("focus");alignmentAlign();});
    await hit("source","س");
    assert.equal(await input.inputValue(),"شَرْحٌ.");
    assert.equal(await input.getAttribute("dir"),"rtl");
    assert.equal(await page.evaluate(()=>alignment.mode),"focus");
    assert.deepEqual(errors,[]);
    console.log("PASS real clicks in both modes, hidden rail, whole long note after resize, drafts and independent editors");
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
