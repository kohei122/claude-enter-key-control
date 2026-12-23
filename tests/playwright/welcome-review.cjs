const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const os=require('node:os');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const screenshots=process.env.CEKC_SCREENSHOTS;
const wait=(ms)=>new Promise(r=>setTimeout(r,ms));
async function actual(channel){
 const td=await fs.mkdtemp(path.join(os.tmpdir(),'cekc-welcome-'));
 const context=await chromium.launchPersistentContext(path.join(td,'profile'),{channel,headless:true,viewport:{width:1200,height:850},args:['--disable-extensions-except='+root,'--load-extension='+root,'--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 let errors=[];context.on('weberror',e=>errors.push(e.error().message));
 try{
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker',{timeout:15000});
  const origin=new URL(worker.url()).origin==='null'?worker.url().split('/').slice(0,3).join('/'):new URL(worker.url()).origin;
  assert(worker.url().endsWith('/service_worker.js'));
  let page=context.pages().find(p=>p.url().endsWith('/welcome.html'));
  if(!page){page=await context.waitForEvent('page',{timeout:10000});await page.waitForURL('**/welcome.html');}
  await page.locator('#demo:not(:disabled)').waitFor();
  assert.equal(await page.locator('#toggle').count(),0);
  await page.locator('#language-select:not(:disabled)').waitFor();
  assert.equal(await page.locator('.step.done').count(),1);
  const pin=await page.evaluate(async()=>({settings:await chrome.action.getUserSettings(),event:!!chrome.action.onUserSettingsChanged}));
  console.log(channel,'real pin API',JSON.stringify(pin));
  assert.equal(pin.settings.isOnToolbar,false);
  await page.locator('#language-select').selectOption('ja');
  await page.waitForFunction(()=>document.documentElement.lang==='ja');
  if(screenshots&&channel==='chromium')await page.screenshot({path:path.join(screenshots,'01-ja-initial.png'),fullPage:true});
  // Same-extension settings with actual storage, real trusted keyboard events; no network or Claude.
  const popup=await context.newPage();await popup.goto(origin+'/popup.html');
  await popup.locator('input[name=mode]').first().waitFor();
  await popup.locator('input[value=ctrl]').check();
  await page.waitForFunction(()=>document.querySelector('input[value=ctrl]')?.checked);
  await popup.locator('#toggle').uncheck();
  await page.locator('#demo:disabled').waitFor();
  assert(await page.locator('#feedback.off-notice').isVisible());
  const disabledPage=await context.newPage();await disabledPage.goto(origin+'/welcome.html');
  await disabledPage.locator('#feedback.off-notice').waitFor();
  assert(await disabledPage.locator('#demo').isDisabled());
  assert.equal(await disabledPage.evaluate(async()=> (await chrome.storage.local.get('enabled')).enabled),false);
  if(screenshots&&channel==='chromium')await disabledPage.screenshot({path:path.join(screenshots,'07-ja-off.png'),fullPage:true});
  await disabledPage.close();
  await popup.locator('#toggle').check();
  await page.locator('#demo:not(:disabled)').waitFor();
  assert(await page.locator('#feedback.off-notice').isHidden());
  // Practice with actual repeat and all 4 Windows and 6 simulated Mac modes;
  // both mode is tested for all of its allowed shortcuts.
  for(const [mac,list] of [[false,[['shift','Shift+Enter'],['ctrl','Control+Enter'],['both','Shift+Enter'],['both','Control+Enter'],['combo','Shift+Control+Enter']]],[true,[['shift','Shift+Enter'],['ctrl','Control+Enter'],['cmd','Meta+Enter'],['both','Shift+Enter'],['both','Control+Enter'],['both','Meta+Enter'],['combo','Shift+Control+Enter'],['shiftCmd','Shift+Meta+Enter']]]]){
   await page.evaluate(mac=>chrome.storage.local.set({devForceMacPlatform:mac}),mac);
   await page.waitForFunction(n=>document.querySelectorAll('#mode-options input').length===n,mac?6:4);
   for(const [mode,keys] of list){
    await page.locator('input[value='+mode+']').check();
    await page.waitForFunction(mode=>document.querySelector('#mode-options input:checked')?.value===mode,mode);
    const demo=page.locator('#demo');await demo.fill('test');await demo.press('End');await demo.press('Enter');
    assert.equal(await demo.inputValue(),'test\n');await demo.press(keys);assert.equal(await demo.inputValue(),'');
    assert(await page.locator('#practice-step').evaluate(el=>el.classList.contains('done')));
   }
  }
  await page.evaluate(()=>chrome.storage.local.set({devForceMacPlatform:false,mode:'shift'}));
  await page.waitForFunction(()=>document.querySelector('#mode-options input:checked')?.value==='shift');
  // Composition gate: simulated composition events, actual keypress; no external send.
  const demo=page.locator('#demo');
  await demo.fill('abc');await demo.dispatchEvent('compositionstart');await demo.press('Shift+Enter');
  assert.notEqual(await demo.inputValue(),'');
  await demo.dispatchEvent('compositionend');await wait(100);
  await demo.fill('abc');await demo.press('Shift+Enter');assert.equal(await demo.inputValue(),'');
  await demo.fill('repeat');await demo.focus();await page.keyboard.down('Shift');await page.keyboard.down('Enter');await page.keyboard.type('again');await page.keyboard.down('Enter');await page.keyboard.up('Enter');await page.keyboard.up('Shift');assert.notEqual(await demo.inputValue(),'');
  // Existing settings must not be changed by opening welcome or popup.
  const snapshot=await page.evaluate(()=>chrome.storage.local.get(null));
  const reopened=await context.newPage();await reopened.goto(origin+'/welcome.html');await reopened.locator('#demo:not(:disabled)').waitFor();
  assert.deepEqual(await reopened.evaluate(()=>chrome.storage.local.get(null)),snapshot);
  for(const lang of ['en','ja','ko','zh_CN','zh_TW','es','pt_BR','fr','de','it','ru','hi','id','vi','th','tr','ar','nl','pl','uk']){
   await reopened.locator('#language-select').selectOption(lang);await reopened.waitForFunction(lang=>document.documentElement.lang===lang.replace('_','-'),lang);
   assert(await reopened.evaluate(()=>[...document.querySelectorAll('[data-i18n]')].every(el=>el.textContent.trim()&& !el.textContent.includes('\ufffd'))));
   for(const width of [1200,390]){
    await reopened.setViewportSize({width,height:850});await reopened.waitForFunction(()=>document.documentElement.scrollWidth<=innerWidth+1);
    if(screenshots&&channel==='chromium'){
     const filename=lang==='en'&&width===1200?'04-en-initial.png':lang==='ja'&&width===390?'05-narrow.png':lang==='ar'&&width===1200?'06-rtl.png':null;
     if(filename)await reopened.screenshot({path:path.join(screenshots,filename),fullPage:true});
    }
   }
  }
  // Controlled test-only pin state injection into a real rendered extension page.
  // Actual API support already observed; toolbar clicks are not tested headless.
  if(screenshots&&channel==='chromium'){
   await reopened.setViewportSize({width:1200,height:850});await reopened.locator('#language-select').selectOption('ja');await reopened.waitForFunction(()=>document.documentElement.lang==='ja');
   await reopened.evaluate(()=>{chrome.action.getUserSettings=async()=>({isOnToolbar:true});window.dispatchEvent(new Event('focus'));});
   await reopened.waitForFunction(()=>document.querySelector('#pin-step').classList.contains('done'));
   await reopened.screenshot({path:path.join(screenshots,'02-ja-pin-模拟.png'.replace('模拟','mock')),fullPage:true});
   await reopened.locator('#demo').fill('test');await reopened.locator('#demo').press('Enter');await reopened.locator('#demo').press('Shift+Enter');
   await reopened.locator('#complete').waitFor();await reopened.screenshot({path:path.join(screenshots,'03-ja-all-mock-pin.png'),fullPage:true});
   await reopened.evaluate(()=>{chrome.action.getUserSettings=async()=>({isOnToolbar:false});window.dispatchEvent(new Event('focus'));});
   await reopened.waitForFunction(()=>!document.querySelector('#pin-step').classList.contains('done'));assert(await reopened.locator('#complete').isHidden());
   await reopened.evaluate(()=>{chrome.action.getUserSettings=async()=>{throw new Error('simulated')};window.dispatchEvent(new Event('focus'));});
   await wait(100);assert(await reopened.locator('#pin-instructions').isVisible());
  }
  assert.deepEqual(errors,[]);console.log(channel,'PASS live extension install, settings, practice, locale/layout', '20 x 2');
 }finally{await context.close();/* keep isolated profile for evidence; never user profile */}
}
(async()=>{for(const c of process.argv.slice(2))await actual(c);})().catch(e=>{console.error(e);process.exitCode=1;});