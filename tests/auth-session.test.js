const fs=require('node:fs');const vm=require('node:vm');const {webcrypto}=require('node:crypto');const assert=require('node:assert/strict');const test=require('node:test');
test('saved sign-in survives temporary failures and respects logout',async()=>{
const source=fs.readFileSync(process.env.AUTH_SOURCE || require('node:path').resolve(__dirname,'../auth.js'),'utf8').replace('window.F1Session = F1Session;','window.F1Session = F1Session; window.testStorage = {saveToken:saveToken,loadToken:loadToken};');
const keys=await webcrypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
const jwk=await webcrypto.subtle.exportKey('jwk',keys.publicKey);jwk.kid='local-diagnostic-fixture';
function b64(x){return Buffer.from(x).toString('base64url')}
async function token(exp,nbf){const message=b64(JSON.stringify({alg:'RS256',kid:jwk.kid}))+'.'+b64(JSON.stringify({exp,nbf}));return message+'.'+b64(await webcrypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,Buffer.from(message)))}
const valid=await token(Math.floor(Date.now()/1000)+3600),expired=await token(Math.floor(Date.now()/1000)-60);
const results=[];
for(const scenario of ['success','jwks_network_offline','jwks_http_503','entitlement_http_503','location_http_503','expired_session','entitlement_http_401','offline_then_recover','explicit_logout','logout_during_restore','concurrent_restore','logout_during_validation','session_not_valid_yet']){
 const store=new Map();let clears=0,calls=[],releaseValidation;let validationStarted;const arrived=new Promise(resolve=>{validationStarted=resolve});
 const db={transaction(_name,mode){const tx={};tx.objectStore=()=>({get(k){const req={};queueMicrotask(()=>{req.result=store.get(k);req.onsuccess?.()});return req;},put(v,k){store.set(k,v);queueMicrotask(()=>tx.oncomplete?.())},clear(){clears++;store.clear();queueMicrotask(()=>tx.oncomplete?.())}});return tx;}};
 const indexedDB={open(){const req={};queueMicrotask(()=>{req.result=db;req.onsuccess?.()});return req;}};
 const fetch=async url=>{const step=url.includes('jwks.json')?'jwks':url.includes('ENTITLEMENT')?'entitlement':url.includes('LOCATION')?'location':'unexpected';calls.push(step);if(scenario==='logout_during_validation'&&step==='location')await new Promise(resolve=>{releaseValidation=resolve;validationStarted()});if((scenario==='jwks_network_offline'||(scenario==='offline_then_recover'&&calls.length===1))&&step==='jwks')throw new TypeError('Synthetic offline failure');const status=scenario===step+'_http_503'?503:scenario===step+'_http_401'?401:200;const body=step==='jwks'?{keys:[jwk]}:step==='entitlement'?{resultObj:{entitlementToken:'synthetic-entitlement'}}:{resultObj:{userLocation:[{country:'synthetic'}]}};return new Response(JSON.stringify(body),{status});};
 const context=vm.createContext({window:{},indexedDB,crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,URL,URLSearchParams,AbortController,atob,fetch,console:{warn(){}},setTimeout:(fn)=>{queueMicrotask(fn);return 1;}});vm.runInContext(source,context);
 await context.window.testStorage.saveToken(scenario==='expired_session'?expired:scenario==='session_not_valid_yet'?await token(Math.floor(Date.now()/1000)+3600,Math.floor(Date.now()/1000)+60):valid);assert(store.has('token'));const session=new context.window.F1Session();let signedIn;if(scenario==='logout_during_validation'){const restoring=session.restore();await arrived;await session.signOut();releaseValidation();signedIn=await restoring;assert.equal(session.signedIn,false);}else if(scenario==='concurrent_restore'){const answers=await Promise.all([session.restore(),session.restore(),session.restore()]);assert(answers.every(Boolean));assert.equal(calls.length,3);signedIn=true;}else if(scenario==='logout_during_restore'){const restoring=session.restore();await session.signOut();signedIn=await restoring;assert.equal(session.signedIn,false);}else{signedIn=await session.restore();}if(scenario==='explicit_logout'){await session.signOut();assert.equal(session.signedIn,false);assert.equal(store.has('token'),false);}
 results.push({scenario,signedIn,savedTokenAfter:store.has('token'),savedEncryptionKeyAfter:store.has('key'),clearOperations:clears,requestStages:calls});
 const transient=['jwks_network_offline','jwks_http_503','entitlement_http_503','location_http_503','session_not_valid_yet'].includes(scenario);
 if(transient){assert.equal(signedIn,false);assert(store.has('token'));assert(store.has('key'));assert.equal(clears,0);assert(session.restoreError);}
 else if(scenario==='expired_session'||scenario==='entitlement_http_401'){assert.equal(signedIn,false);assert.equal(store.has('token'),false);assert.equal(clears,1);assert(!session.restoreError);}
 else if((scenario==='logout_during_restore'||scenario==='logout_during_validation')){assert.equal(store.has('token'),false);assert.equal(session.signedIn,false);}
 else if(scenario!=='explicit_logout'){assert(signedIn);assert(store.has('token'));assert(!session.restoreError);}
 if(scenario==='jwks_network_offline')assert.equal(calls.length,3);
 if(scenario==='offline_then_recover')assert.equal(calls.filter(x=>x==='jwks').length,2);
 console.log('PASS',scenario);
}


});
