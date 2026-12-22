import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const server=spawn(process.execPath,['scripts/serve.mjs','--dist'],{stdio:'ignore'});
const browser=await chromium.launch({headless:true,executablePath:process.env.FRAMELABS_BROWSER});
const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,hasTouch:true,isMobile:true,acceptDownloads:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));

const bodyHas=name=>page.locator('body').evaluate((el,cls)=>el.classList.contains(cls),name);
const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('framelabs.project.v1')||'{}'));
const activeZoom=()=>page.evaluate(()=>{
  const t=window.FrameLabsV3.template;
  return Number((JSON.parse(localStorage.getItem('framelabs.project.v1')||'{}').styles?.[t]?.cropZoom)||100);
});
const sheetHeight=()=>page.evaluate(()=>document.querySelector('.inspector').scrollHeight);
const openAdvanced=()=>page.evaluate(()=>{const d=document.getElementById('advanced');if(!d.open)d.open=true;});

try{
  await mkdir('artifacts',{recursive:true});
  let loaded=false;
  for(let i=0;i<50;i++){
    try{await page.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded',timeout:1200});loaded=true;break;}
    catch{await new Promise(r=>setTimeout(r,150));}
  }
  assert.ok(loaded,'Server not ready');
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');

  // One frame switcher, one dock, no gallery screen.
  assert.equal(await page.locator('.dock .dock-item, .dock .dock-fab').count(),5,'The dock holds five actions');
  assert.equal(await page.locator('#gallery-toggle').count(),0,'No frame gallery button');
  assert.equal(await page.locator('.template').count(),0,'No gallery thumbnails');
  assert.equal(await page.locator('[data-frame]').count(),3,'Three frame chips');
  assert.equal(await bodyHas('gallery-open'),false);
  assert.equal(await bodyHas('sheet-open'),false,'The app opens on the editor');
  assert.equal(await page.locator('#download').isVisible(),true,'The dock disc is the export action');
  assert.equal(await page.locator('#dock-batch').isVisible(),true,'Batch has a dock slot of its own');
  assert.equal(await page.locator('#upload-top').isVisible(),true,'Importing lives in the dock');
  assert.equal(await page.locator('#settings').isHidden(),true);

  // Frames switch from the editor chips alone.
  await page.locator('[data-frame="white"]').click();
  assert.equal(await page.evaluate(()=>window.FrameLabsV3.template),'white');
  await page.locator('[data-frame="soft"]').click();
  assert.equal(await page.evaluate(()=>window.FrameLabsV3.template),'soft');

  // Settings opens from the top bar, shows the essentials, and keeps Lanjutan closed.
  await page.locator('#settings-toggle').click();
  assert.equal(await bodyHas('sheet-open'),true);
  assert.equal(await page.locator('#settings').isVisible(),true);
  assert.equal(await page.locator('#open-crop').isVisible(),true);
  assert.equal(await page.locator('#ratio-options').isVisible(),true,'Aspect ratio stays an essential');
  assert.equal(await page.locator('#padding').isVisible(),true,'Frame thickness stays an essential');
  assert.equal(await page.locator('#frame-palette').isVisible(),true,'Frame colour stays an essential');
  assert.equal(await page.locator('#blur').isVisible(),false,'Blur sits under Lanjutan');
  assert.equal(await page.locator('#advanced').evaluate(el=>el.open),false,'Lanjutan starts collapsed');
  const short=await sheetHeight();
  assert.ok(short<700,`Closed sheet stays short, got ${short}px`);
  await openAdvanced();
  assert.equal(await page.locator('#blur').isVisible(),true,'Lanjutan reveals the rest');
  assert.equal(await page.locator('.settings-section').count(),5);
  assert.ok(await sheetHeight()>short,'Expanded sheet is taller');
  await page.keyboard.press('Escape');
  assert.equal(await bodyHas('sheet-open'),false);

  // Nothing is stacked: the sheet parks above the dock, so both stay usable at once.
  await page.locator('#settings-toggle').click();
  await page.waitForFunction(()=>document.body.classList.contains('sheet-open'));
  await page.waitForTimeout(520);
  const dockBox=await page.locator('.dock').boundingBox();
  const sheetBox=await page.locator('.inspector').boundingBox();
  assert.ok(sheetBox.y+sheetBox.height<=dockBox.y+1,`The sheet clears the dock: sheet ends ${sheetBox.y+sheetBox.height}, dock starts ${dockBox.y}`);
  assert.equal(await page.locator('#download').isVisible(),true,'Export stays reachable while the sheet is open');

  // A downward swipe on the grabber dismisses the sheet.
  await page.locator('.sheet-grabber').evaluate(el=>{
    const r=el.getBoundingClientRect(),x=Math.round(r.x+r.width/2),y=Math.round(r.y+r.height/2);
    const ev=(type,clientY)=>el.dispatchEvent(new PointerEvent(type,{pointerId:7,clientX:x,clientY, bubbles:true,pointerType:'touch'}));
    ev('pointerdown',y);ev('pointermove',y+70);ev('pointermove',y+180);ev('pointerup',y+180);
  });
  await page.waitForFunction(()=>!document.body.classList.contains('sheet-open'),undefined,{timeout:4000});

  // Asal is a view toggle, not a preset: it reports its own state.
  await page.locator('#compare').click();
  assert.equal(await page.locator('#compare').getAttribute('aria-pressed'),'true');
  await page.locator('#compare').click();
  assert.equal(await page.locator('#compare').getAttribute('aria-pressed'),'false');

  // Import seven photos, review them, then edit.
  const samples=await page.evaluate(()=>{
    const result=[];for(let i=0;i<7;i++){
      const c=document.createElement('canvas');c.width=i===0?1800:420;c.height=i===0?1200:280;
      const ctx=c.getContext('2d');
      const g=ctx.createLinearGradient(0,0,c.width,c.height);
      g.addColorStop(0,'hsl('+i*45+',70%,55%)');g.addColorStop(1,'#0a0a0a');
      ctx.fillStyle=g;ctx.fillRect(0,0,c.width,c.height);
      // Bands make any crop or zoom change visible to the pixel check below.
      ctx.fillStyle='rgba(255,255,255,.7)';
      for(let k=0;k<8;k++)ctx.fillRect(0,k*c.height/8,c.width,6);
      result.push(c.toDataURL('image/png').split(',')[1]);
    }
    return result;
  });
  const files=samples.map((base64,i)=>({name:'foodfest-'+(i+1)+'.png',mimeType:'image/png',buffer:Buffer.from(base64,'base64')}));
  const chooserPromise=page.waitForEvent('filechooser');
  await page.locator('#upload-top').click();
  const chooser=await chooserPromise;
  assert.equal(chooser.isMultiple(),true,'Import stays multi-photo');
  await chooser.setFiles(files);
  await page.waitForFunction(()=>!document.querySelector('#v3-selection')?.hidden,undefined,{timeout:8000});
  assert.equal(await page.locator('.v3-selection-item').count(),7);
  assert.match(await page.locator('#v3-size').textContent(),/7\/30/);
  await page.waitForFunction(()=>window.FrameLabsV3.items.every(i=>Boolean(i.previewImage)||Boolean(i.previewError)),undefined,{timeout:15000});
  await page.screenshot({path:'artifacts/v3-selection.png'});
  await page.locator('#v3-finish').click();
  await page.waitForFunction(()=>document.querySelector('#v3-selection').hidden&&window.FrameLabsV3.activeIndex>=0,{timeout:30000});
  assert.equal(await page.locator('.v3-scope').evaluate(el=>el.hidden),false,'A real batch shows the edit scope');
  assert.equal(await page.locator('#batch-focus-bar').isVisible(),true,'A real batch keeps the stepper bar');
  const stepper=await page.locator('#batch-focus-bar').boundingBox();
  const exportDisc=await page.locator('.dock-disc').boundingBox();
  assert.ok(stepper.y+stepper.height<=exportDisc.y+1,'The raised export disc clears the stepper');

  // The focused photo is copied to storage, and that copy carries a ten minute deadline.
  await page.waitForFunction(()=>/Salinan sementara · \d+:\d{2}$/.test(document.querySelector('#save-state').textContent),undefined,{timeout:10000});
  const deadline=Number((await stored()).photoExpiresAt);
  const remaining=deadline-Date.now();
  assert.ok(remaining>9*60*1000&&remaining<=10*60*1000,`deadline should be about ten minutes, got ${remaining}`);
  await page.screenshot({path:'artifacts/v3-editor.png'});

  // Touch moves a crop corner, and cancelling leaves the applied preview untouched.
  const hash=()=>page.evaluate(()=>{
    const c=document.getElementById('preview'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    let h=0;for(let i=0;i<d.length;i+=4*997)h=(h*31+d[i]+d[i+1]*3+d[i+2]*7)>>>0;return h;
  });
  const before=await hash();
  await page.locator('#settings-toggle').click();
  const cropDialog=page.locator('#crop-editor');
  const openCrop=async()=>{
    await page.locator('#open-crop').click();
    await cropDialog.waitFor();
    await page.waitForFunction(()=>document.querySelector('.crop-surface').clientWidth>100);
  };
  await openCrop();
  const handle=page.locator('[data-corner="se"]');
  const touch=await page.context().newCDPSession(page);
  async function dragCornerWithTouch(){
    const box=await handle.boundingBox(), x=box.x+box.width*.7, y=box.y+box.height*.7;
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-75,y:y-50}]});
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await dragCornerWithTouch();
  assert.ok(Number(await page.locator('#crop-zoom').inputValue())>110);
  await page.locator('#crop-cancel').click();
  await cropDialog.waitFor({state:'hidden'});
  assert.equal(await hash(),before);

  await openCrop();
  await dragCornerWithTouch();
  await page.screenshot({path:'artifacts/v3-crop-mobile.png'});
  await page.locator('#crop-apply').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('framelabs.project.v1')).styles.soft.cropZoom>110);
  assert.notEqual(await hash(),before);
  assert.ok(await activeZoom()>110);

  // Applying a crop to one photo leaves the global crop and other photos intact.
  await openAdvanced();
  await page.locator('#v3-individual').click();
  await page.locator('#caption').fill('Special food shot');
  await openCrop();
  await page.locator('#reset-crop').click();
  await page.locator('#crop-apply').click();
  const overrides=await page.evaluate(()=>FrameLabsV3.items[FrameLabsV3.activeIndex].overrides);
  assert.equal(overrides.caption,'Special food shot');
  assert.equal(overrides.cropZoom,100);
  assert.ok(await activeZoom()>110);
  await page.locator('#v3-global').click();

  // Export one PNG from the top bar, then the ZIP from the sheet.
  await page.locator('#format').selectOption('png');
  const singleDownload=page.waitForEvent('download',{timeout:30000});
  await page.locator('#download').click();
  const single=await singleDownload;
  assert.ok(single.suggestedFilename().endsWith('.png'));
  await page.locator('#v3-export-all').waitFor({state:'visible'});
  const zipPromise=page.waitForEvent('download',{timeout:120000});
  await page.locator('#v3-export-all').click();
  const zip=await zipPromise;
  assert.ok(zip.suggestedFilename().endsWith('.zip'));
  await page.screenshot({path:'artifacts/v3-export.png'});
  await page.locator('#sheet-close').click();

  // One photo skips the review picker and lands straight in the editor.
  await page.evaluate(()=>window.FrameLabsV3.clear());
  await page.locator('#photo-input').setInputFiles([{name:'single.png',mimeType:'image/png',buffer:files[0].buffer}]);
  await page.waitForFunction(()=>window.FrameLabsV3.items.length===1&&Boolean(window.FrameLabsV3.activeId),undefined,{timeout:15000});
  assert.equal(await page.locator('#v3-selection').isVisible(),false,'A single photo opens straight in the editor');
  await page.waitForFunction(()=>!document.body.classList.contains('v3-picking'));
  assert.equal(await page.locator('#batch-focus-bar').isHidden(),true,'A single photo gets no 1/1 stepper bar');
  assert.equal(await page.evaluate(()=>document.querySelector('#photo-name').textContent.includes('/')),false,'No 1/1 prefix on the caption');

  // RAW preview still comes from the embedded JPEG, on a worker.
  const rawWorker=await page.evaluate(async()=>{
    const c=document.createElement('canvas');c.width=512;c.height=512;
    const ctx=c.getContext('2d');
    for(let y=0;y<512;y++){ctx.fillStyle='hsl('+y+',70%,'+(30+y%45)+'%)';ctx.fillRect(0,y,512,1);}
    const data=c.toDataURL('image/jpeg',.97).split(',')[1];
    const binary=atob(data);const bytes=new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
    const file=new File([new Uint8Array(10),bytes,new Uint8Array(40)],'synthetic.ARW');
    const {scanEmbeddedJpeg,openPhoto}=await import('./image-io.js');
    const embedded=await scanEmbeddedJpeg(file),decoded=await openPhoto(file);
    const result={embedded,source:decoded.source,width:decoded.img.naturalWidth};
    URL.revokeObjectURL(decoded.url);decoded.img.removeAttribute('src');
    return result;
  });
  assert.ok(rawWorker.embedded?.length>4096);
  assert.equal(rawWorker.source,'RAW preview');
  assert.equal(rawWorker.width,512);

  // An expired photo copy is deleted on the next load, settings stay.
  await page.evaluate(()=>{
    const rec=JSON.parse(localStorage.getItem('framelabs.project.v1'));
    rec.photoExpiresAt=Date.now()-1000;
    localStorage.setItem('framelabs.project.v1',JSON.stringify(rec));
    localStorage.setItem('framelabs.project.v1.photo','data:image/jpeg;base64,AAAA');
  });
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  assert.equal(await page.evaluate(()=>localStorage.getItem('framelabs.project.v1.photo')),null,'Expired copy is purged');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('framelabs.project.v1')).photoExpiresAt),null);


  // The same markup adapts: inspector docked on desktop, sheet on tablet and phone.
  const desktopPage=await browser.newPage({viewport:{width:1440,height:900}});
  desktopPage.on('pageerror',e=>errors.push('desktop: '+e.message));
  await desktopPage.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded'});
  await desktopPage.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  assert.equal(await desktopPage.locator('#settings').isVisible(),true,'Desktop docks the inspector without opening a sheet');
  assert.equal(await desktopPage.locator('#settings-toggle').isVisible(),false,'No sheet toggle when the panel is docked');
  assert.equal(await desktopPage.locator('#sheet-close').isVisible(),false,'No close control on a docked panel');
  assert.equal(await desktopPage.locator('.dock button:visible').count(),4,'Desktop keeps four dock slots');
  assert.equal(await desktopPage.locator('#download').isVisible(),true,'Export stays in the dock on desktop');
  const dockEdge=await desktopPage.locator('.dock').boundingBox();
  const panelEdge=await desktopPage.locator('.inspector').boundingBox();
  assert.ok(dockEdge.x+dockEdge.width<=panelEdge.x+1,'The dock stays inside the preview column');
  assert.equal(await desktopPage.locator('.preview-panel').evaluate(el=>el.inert),false,'The photo stays live beside the panel');
  const desktopPreview=await desktopPage.evaluate(()=>document.querySelector('#preview').getBoundingClientRect().width);
  assert.ok(desktopPreview>500,`Preview keeps a usable width on desktop, got ${desktopPreview}`);
  assert.equal(await desktopPage.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,'No horizontal overflow on desktop');
  await desktopPage.screenshot({path:'artifacts/v3-desktop.png'});

  const tabletPage=await browser.newPage({viewport:{width:820,height:1180},hasTouch:true,isMobile:true});
  tabletPage.on('pageerror',e=>errors.push('tablet: '+e.message));
  await tabletPage.goto('http://127.0.0.1:4173/',{waitUntil:'domcontentloaded'});
  await tabletPage.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  assert.equal(await tabletPage.locator('#settings').isVisible(),false,'Tablet keeps the sheet closed');
  await tabletPage.locator('#settings-toggle').click();
  await tabletPage.waitForFunction(()=>document.body.classList.contains('sheet-open'));
  assert.equal(await tabletPage.locator('#settings').isVisible(),true,'Tablet opens the sheet');
  assert.equal(await tabletPage.locator('.preview-panel').evaluate(el=>el.inert),false,'An open sheet keeps the canvas interactive');
  assert.equal(await tabletPage.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,'No horizontal overflow on tablet');
  await tabletPage.screenshot({path:'artifacts/v3-tablet.png'});
  await desktopPage.close();await tabletPage.close();

  for(const [width,height] of [[320,568],[390,844],[844,390]]){
    const mobile=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    mobile.on('pageerror',e=>errors.push('mobile: '+e.message));
    await mobile.goto('http://127.0.0.1:4173/');
    await mobile.waitForFunction(()=>document.documentElement.dataset.ready==='true');
    await mobile.locator('#settings-toggle').click();
    for(const expanded of [false,true]){
      if(expanded)await mobile.locator('#advanced > summary').click();
      const canvas=await mobile.locator('#preview').boundingBox();
      const panel=await mobile.locator('#settings-sheet').boundingBox();
      assert.ok(canvas.height>=48, `Photo shrank to ${canvas.height}px at ${width}×${height}`);
      assert.ok(canvas.y+canvas.height<=panel.y+1,'The panel must not cover the canvas');
      assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth),width);
    }
    await mobile.close();
  }

  const editor=await browser.newPage({viewport:{width:1366,height:768},reducedMotion:'reduce'});
  editor.on('pageerror',e=>errors.push('regression: '+e.message));
  await editor.goto('http://127.0.0.1:4173/');
  await editor.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const editorPhoto=editor.locator('#photo-input');
  const alert=editor.locator('#error');
  const waitName=name=>editor.waitForFunction(value=>document.querySelector('#photo-name').textContent.includes(value),name);
  const corrupt={name:'broken.png',mimeType:'image/png',buffer:Buffer.from('not a PNG')};
  const rejected={...corrupt,name:'broken.txt',mimeType:'text/plain'};
  for(const bad of [rejected,corrupt]){
    await editorPhoto.setInputFiles(bad);
    await editor.waitForFunction(name=>document.querySelector('#error').textContent.includes(name),bad.name);
    assert.equal(await alert.isVisible(),true);
    assert.equal(await editor.locator('#download').isDisabled(),true,'Failed import must not export the demo');
  }
  await editorPhoto.setInputFiles(files[0]);
  await waitName(files[0].name);
  assert.equal(await editor.locator('#download').isEnabled(),true);
  assert.equal(await editor.locator('#v3-selection').isHidden(),true,'A valid retry opens directly');

  await editorPhoto.setInputFiles([corrupt,files[1]]);
  const review=editor.getByRole('dialog',{name:'Semak pilihan foto'});
  await review.waitFor();
  for(const key of ['Tab','Shift+Tab']){
    for(let i=0;i<16;i++){
      await editor.keyboard.press(key);
      assert.equal(await editor.evaluate(()=>{
        const focused=document.activeElement;
        return focused===document.body||document.querySelector('#v3-selection').contains(focused);
      }),true,'Focus must stay inside the photo review');
    }
  }
  await editor.getByRole('button',{name:'Pratonton',exact:true}).click();
  assert.equal(await editor.evaluate(()=>document.activeElement.id),'v3-peek-back');
  await editor.keyboard.press('Escape');
  assert.equal(await editor.evaluate(()=>document.activeElement.id),'v3-peek');
  await editor.getByRole('button',{name:'Selesai'}).click();
  await review.waitFor({state:'hidden'});
  await editor.locator('#batch-next').click();
  await waitName(files[1].name);
  assert.match(await editor.locator('#photo-name').textContent(),/^3\/3 /);
  await editor.locator('#batch-prev').click();
  await waitName(files[0].name);

  await editor.locator('#dock-batch').click();
  await review.waitFor();
  await editor.keyboard.press('Escape');
  await review.waitFor({state:'hidden'});
  assert.equal(await editor.evaluate(()=>document.activeElement.id),'dock-batch');
  await editor.getByRole('button',{name:'4:5',exact:true}).click();
  assert.equal(await editor.getByRole('button',{name:'4:5',exact:true}).getAttribute('aria-pressed'),'true');
  await editor.locator('#open-crop').click();
  const cropBox=editor.locator('.crop-selection');
  await cropBox.waitFor();
  await editor.waitForFunction(()=>document.querySelector('.crop-surface').clientWidth>100);
  await editor.locator('#crop-ratio').selectOption('1:1');
  const corner=await editor.locator('[data-corner="nw"]').boundingBox();
  const x=corner.x+12,y=corner.y+12;
  await editor.mouse.move(x,y);
  await editor.mouse.down();
  await editor.mouse.move(x+56,y+56,{steps:5});
  await editor.mouse.up();
  const cropZoom=editor.locator('#crop-zoom');
  assert.ok(Number(await cropZoom.inputValue())>110,'A dragged corner shrinks the crop rectangle');
  const beforeMove=await cropBox.evaluate(el=>el.style.left);
  await cropBox.press('ArrowLeft');
  assert.notEqual(await cropBox.evaluate(el=>el.style.left),beforeMove);
  await editor.screenshot({path:'artifacts/v3-crop-desktop.png'});
  await editor.locator('#crop-apply').click();
  await editor.waitForFunction(()=>JSON.parse(localStorage.getItem('framelabs.project.v1')).styles.soft.ratio==='1:1');
  assert.equal(await editor.getByRole('button',{name:'1:1',exact:true}).getAttribute('aria-pressed'),'true');
  await editor.locator('#open-crop').click();
  assert.ok(Number(await cropZoom.inputValue())>110,'Applied crop reopens at the same zoom');
  await editor.locator('#reset-crop').click();
  assert.equal(await cropZoom.inputValue(),'100');
  await editor.keyboard.press('Escape');
  assert.equal(await editor.locator('#crop-editor').isHidden(),true);
  assert.equal(await editor.evaluate(()=>document.activeElement.id),'open-crop');
  await editor.close();

  assert.deepEqual(errors,[]);
  console.log('PASS FrameLabs editor, mobile and desktop layout, import recovery, dialog focus, crop controls, and export');
}finally{
  await page.close();await browser.close();server.kill('SIGTERM');
}
