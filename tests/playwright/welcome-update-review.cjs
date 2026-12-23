const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const old=process.env.CEKC_BASELINE;
const channel=process.argv[2]||'chromium';
const product=['manifest.json','content.js','popup.js','popup.html','icon16.png','icon48.png','icon128.png','_locales'];
const newFiles=['settings.js','service_worker.js','welcome.html','welcome.js','welcome.css','welcome-logo-horizontal.webp','welcome-logo-footer.webp'];
(async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cekc-update-')),ext=path.join(dir,'unpacked'),profile=path.join(dir,'profile');
 await fs.mkdir(ext);
 const options={channel,headless:true,args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']};
 // Isolated path probe: browser itself reports the unpacked extension ID, then close it.
 for(const file of [...product,...newFiles])await fs.cp(path.join(root,file),path.join(ext,file),{recursive:true});
 const probe=await chromium.launchPersistentContext(path.join(dir,'probe'),options);
 let id;
 try{const worker=probe.serviceWorkers()[0]||await probe.waitForEvent('serviceworker',{timeout:15000});id=worker.url().split('/')[2];}finally{await probe.close();}
 const base='chrome-extension://'+id;
 // Remove new-only locales from our disposable probe copy before testing a seven-locale baseline.
 const oldLocales=new Set(await fs.readdir(path.join(old,'_locales')));
 for(const locale of await fs.readdir(path.join(ext,'_locales'))){
  if(oldLocales.has(locale))continue;
  assert.match(locale,/^[a-z]{2}(?:_[A-Z]{2})?$/);
  const folder=path.join(ext,'_locales',locale);
  assert.equal(path.dirname(folder),path.join(ext,'_locales'));
  await fs.unlink(path.join(folder,'messages.json'));await fs.rmdir(folder);
 }
 for(const file of product)await fs.cp(path.join(old,file),path.join(ext,file),{recursive:true,force:true});
 for(const file of newFiles)await fs.unlink(path.join(ext,file));
 let context=await chromium.launchPersistentContext(profile,options);
 try{
 const p=await context.newPage();await p.goto(base+'/popup.html');await p.locator('input[name=mode]').first().waitFor();
 await p.evaluate(async()=>{await chrome.storage.local.set({enabled:false,mode:'ctrl',unknownExistingSetting:'preserve'});localStorage.setItem('forceLang','ja')});await p.close();
 }finally{await context.close();}
 for(const file of [...product,...newFiles])await fs.cp(path.join(root,file),path.join(ext,file),{recursive:true,force:true});
 for(const phase of ['update','restart']){
 context=await chromium.launchPersistentContext(profile,options);
 try{
 await new Promise(r=>setTimeout(r,1500));
 const guides=context.pages().filter(p=>p.url().endsWith('/welcome.html')); assert.equal(guides.length,0,phase+' unexpectedly opens guide');
 const p=await context.newPage();await p.goto(base+'/popup.html');await p.locator('input[name=mode]').first().waitFor();
 assert.equal(await p.evaluate(()=>chrome.runtime.getManifest().version),'1.5.0');
 const data=await p.evaluate(async()=>({stored:await chrome.storage.local.get(null),lang:localStorage.getItem('forceLang')}));
 assert.equal(data.stored.enabled,false);assert.equal(data.stored.mode,'ctrl');assert.equal(data.stored.unknownExistingSetting,'preserve');assert.equal(data.lang,'ja');
 assert.notEqual(data.stored.welcomeOpenedV150,true);assert.equal(guides.length,0,phase+' unexpectedly opens guide');await p.close();console.log(channel,phase,'PASS same path/id, settings retained, no auto welcome');
 }finally{await context.close();}
 }
})().catch(e=>{console.error(e);process.exitCode=1;});