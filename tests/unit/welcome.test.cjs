const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'../..');
const source=fs.readFileSync(path.join(root,'service_worker.js'),'utf8');
function worker(initial={},failRead=false){
 let callback, opens=[],sets=[],state={...initial};
 vm.runInNewContext(source,{console:{warn(){}},chrome:{runtime:{onInstalled:{addListener(fn){callback=fn}},getURL(p){return 'chrome-extension://test/'+p}},storage:{local:{async get(k){if(failRead)throw Error('read');return Object.fromEntries((Array.isArray(k)?k:[k]).filter(key=>key in state).map(key=>[key,state[key]]))},async set(v){sets.push(v);Object.assign(state,v)}}},tabs:{async create(t){opens.push(t.url)}}}});
 return {run:reason=>callback({reason}),opens,sets,state};
}
test('install opens only once and does not overwrite saved settings',async()=>{const w=worker();await w.run('install');await w.run('install');assert.deepEqual(w.opens,['chrome-extension://test/welcome.html']);assert.equal(w.sets.length,1);});
for(const reason of ['update','chrome_update','shared_module_update']) test(reason+' never opens welcome',async()=>{const w=worker({enabled:false,mode:'ctrl'});await w.run(reason);assert.equal(w.opens.length,0);assert.equal(w.sets.length,0);});
test('failed read is not considered new install',async()=>{const w=worker({},true);await w.run('install');assert.equal(w.opens.length,0);});
test('20 locales: keep same keys, no blanks and all page keys exist',()=>{
 const dirs=fs.readdirSync(path.join(root,'_locales'));assert.equal(dirs.length,20);
 const html=fs.readFileSync(path.join(root,'welcome.html'),'utf8');
 const keys=[...html.matchAll(/data-i18n(?:-label|-placeholder)?="([^"]+)"/g)].map(x=>x[1]);
 const first=Object.keys(JSON.parse(fs.readFileSync(path.join(root,'_locales',dirs[0],'messages.json'),'utf8'))).sort();
 for(const lang of dirs){const m=JSON.parse(fs.readFileSync(path.join(root,'_locales',lang,'messages.json'),'utf8'));assert.deepEqual(Object.keys(m).sort(),first);for(const k of keys)assert(m[k]?.message?.trim(),lang+': '+k);for(const k of first)assert(m[k].message.trim()&&!m[k].message.includes('\ufffd'));}
});
test('same-ID reinstall label with old settings does not open',async()=>{const w=worker({enabled:false,mode:'ctrl'});await w.run('install');assert.equal(w.opens.length,0);assert.equal(w.sets.length,0);assert.equal(w.state.enabled,false);assert.equal(w.state.mode,'ctrl');});
