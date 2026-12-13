'use strict';
const test=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
function app() {
  const nodes = new Map();
  const node = () => ({textContent:'',hidden:false,readyState:4,paused:false,currentTime:60,
    focus(){},pause(){this.paused=true;},play(){this.paused=false;return Promise.resolve();},load(){},removeAttribute(){},replaceChildren(){},
    addEventListener(){},removeEventListener(){}});
  const intervals=[];
  const window={clearTimeout(){},clearInterval(){},setTimeout(){return 1;},setInterval(fn){intervals.push(fn);return intervals.length;},localStorage:{getItem(){return null;}},RaceWeekendPip:require('../pip-platform')};
  const document={hidden:false,addEventListener(){},getElementById(id){if(!nodes.has(id)) nodes.set(id,node()); return nodes.get(id);}};
  const context={window,document,navigator:{userAgent:''},console};
  vm.createContext(context);vm.runInContext(fs.readFileSync(require.resolve('../app.js'),'utf8'),context);
  const state=vm.runInContext('state',context);
  return {context,state,window,nodes,intervals,run:(s)=>vm.runInContext(s,context)};
}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve};}
test('late secondary manifest after close is released, not attached',async()=>{
  const a=app(), pending=deferred(),requested=deferred(),released=[];
  const pip={channelId:'1009',seq:0,loading:false,box:null};
  Object.assign(a.state,{pip,currentView:'player',lastEngine:'native',selectedItem:{id:'race'},tvCapabilities:{pip:{maxSubHeight:720}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/a.mpd'})},pipClient:{prepare:()=>{requested.resolve();return pending.promise;},release:id=>released.push(id)}});
  const play=a.run('startPipVideo()');await requested.promise;
  a.state.pip=null;pending.resolve({id:'late',url:'http://127.0.0.1:18741/pip/late.mpd'});await play;
  assert.deepEqual(released,['late']);assert.equal(pip.box,null);
});
test('failed deterministic preparation falls back to ordinary full-screen playback',async()=>{
  const a=app(),opened=[],toasts=[];
  const dash={updateSettings(){},on(){},initialize(_video,url,_auto,time){opened.push({url,time});},attachTTMLRenderingDiv(){}};
  const MediaPlayer=()=>({create:()=>dash});MediaPlayer.events={};a.window.dashjs={MediaPlayer};
  a.context.showToast=message=>toasts.push(message);
  a.run('stopPlayback=function(){}; freshPlayerVideo=function(){}; showPlayerChrome=function(){}; hidePipHint=function(){}; setView=function(v){state.currentView=v;};');
  Object.assign(a.state,{pip:{channelId:'1009',seq:0},pipCapable:true,currentView:'player',selectedItem:{id:'race'},tvCapabilities:{pip:{mode:'native',mainHeight:1080}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/original.mpd'})},pipClient:{prepare:async()=>{throw Error('bad manifest');},release(){}}});
  await a.run('startPlayback(state.selectedItem,{resumeAt:123})');
  assert.equal(a.state.pip,null);assert.equal(a.state.lastEngine,'dash');
  assert.deepEqual(opened,[{url:'https://f1prodlive.akamaized.net/original.mpd',time:123}]);
  assert.ok(toasts.some(t=>t.includes('Playing one feed')));
});
test('closing while the service reset is pending never prepares a manifest',async()=>{
  const a=app(),pending=deferred(),calls=[];
  a.run('stopPlayback=function(){}; freshPlayerVideo=function(){}; showPlayerChrome=function(){}; hidePipHint=function(){}; setView=function(v){state.currentView=v;};');
  Object.assign(a.state,{pip:{channelId:'1009',seq:0},pipCapable:true,currentView:'player',selectedItem:{id:'race'},pipServiceReset:pending.promise,tvCapabilities:{pip:{mode:'native',mainHeight:1080}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/a.mpd'})},pipClient:{prepare:async()=>{calls.push('prepare');return {id:'main',url:'http://127.0.0.1:18741/pip/ab.mpd'};},release(){}}});
  const starting=a.run('startPlayback(state.selectedItem,{resumeAt:123})');
  await new Promise(setImmediate);
  a.state.playbackSeq+=1;a.run('closePip({restart:false})');pending.resolve();await starting;
  assert.deepEqual(calls,[]);
});

test('main API failure closes the picture-in-picture window',async()=>{
  const a=app();
  a.run('stopPlayback=function(){}; freshPlayerVideo=function(){}; showPlayerChrome=function(){}; hidePipHint=function(){}; setView=function(v){state.currentView=v;};');
  Object.assign(a.state,{pip:{channelId:'1009',seq:0},pipCapable:true,currentView:'player',selectedItem:{id:'race'},tvCapabilities:{pip:{mode:'native',mainHeight:1080}},session:{play:async()=>{throw Error('upstream unavailable');}},pipClient:{release(){}}});
  await a.run('startPlayback(state.selectedItem,{resumeAt:123})');
  assert.equal(a.state.pip,null);
});

test('secondary first-playing handler runs once without addEventListener once (Chrome 53)',async()=>{
  const a=app(),listeners={};let seeks=0;
  const video={paused:false,pause(){},append(){},addEventListener(type,fn,options){if(options&&options.once) throw Error('once is unsupported on Chrome 53');(listeners[type]=listeners[type]||[]).push(fn);},removeEventListener(type,fn){listeners[type]=(listeners[type]||[]).filter(f=>f!==fn);}};
  a.context.document.createElement=tag=>tag==='video'?video:{addEventListener(){}};
  a.context.countSeek=()=>{seeks++;};
  a.nodes.set('player-view',{insertBefore(){}});
  a.run('element=function(){return {append(){},remove(){}};}; placePip=function(){}; showPipHint=function(){}; feedLabel=function(){return "";}; currentContentId=function(){return "race";}; seekPipToMain=function(){countSeek();};');
  Object.assign(a.state,{pip:{channelId:'1009',seq:0,loading:false,box:null},currentView:'player',lastEngine:'native',tvCapabilities:{pip:{mode:'native',maxSubHeight:720}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/a.mpd'})},pipClient:{prepare:async()=>({id:'sub',url:'http://127.0.0.1:18741/pip/ab.mpd'}),release(){}}});
  await a.run('startPipVideo()');
  [...listeners.playing].forEach(fn=>fn());(listeners.playing||[]).forEach(fn=>fn());
  assert.equal(seeks,1);assert.equal((listeners.playing||[]).length,0);
});

test('hiding the app while the manifest is being prepared does not start the browser player',async()=>{
  const a=app(),pending=deferred(),opened=[];
  const dash={updateSettings(){},on(){},initialize(){opened.push(true);},attachTTMLRenderingDiv(){}};
  const MediaPlayer=()=>({create:()=>dash});MediaPlayer.events={};a.window.dashjs={MediaPlayer};
  a.run('stopPlayback=function(){}; freshPlayerVideo=function(){}; showPlayerChrome=function(){}; hidePipHint=function(){}; setView=function(v){state.currentView=v;};');
  Object.assign(a.state,{pip:{channelId:'1009',seq:0},pipCapable:true,currentView:'player',selectedItem:{id:'race'},tvCapabilities:{pip:{mode:'native',mainHeight:1080}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/a.mpd'})},pipClient:{prepare:()=>pending.promise,release(){}}});
  const starting=a.run('startPlayback(state.selectedItem,{resumeAt:123})');
  await new Promise(setImmediate);
  a.context.document.hidden=true;a.run('closePip({restart:false})');
  pending.resolve({id:'main',url:'http://127.0.0.1:18741/pip/ab.mpd'});await starting;
  assert.deepEqual(opened,[]);
});

test('webOS 6 plays the original manifest when the local PiP listener is unavailable',async()=>{
  const a=app(),played=[];
  a.context.played=played;
  a.run('stopPlayback=function(){}; freshPlayerVideo=function(){}; showPlayerChrome=function(){}; setView=function(v){state.currentView=v;}; startNativePlayback=function(_v,stream){played.push(stream.manifest);};');
  const unavailable=Object.assign(Error('Could not prepare a compatible PiP feed.'),{serviceUnavailable:true});
  Object.assign(a.state,{pip:{channelId:'1009',seq:0},pipCapable:true,currentView:'player',selectedItem:{id:'race'},tvCapabilities:{pip:{mode:'native',mainHeight:1080}},session:{play:async()=>({drmType:'clear',manifest:'https://f1prodlive.akamaized.net/original.mpd'})},pipClient:{prepare:async()=>{throw unavailable;},release(){}}});
  await a.run('startPlayback(state.selectedItem,{resumeAt:123})');
  assert.deepEqual(played,['https://f1prodlive.akamaized.net/original.mpd']);assert.ok(a.state.pip);
});

test('checking PiP capabilities runs nothing as root',async()=>{
  const a=app(),calls=[];
  a.run('webosRelease=async function(){return "6.5.3";}; webosDeviceInfo=function(){return {};}; renderTvSupport=function(){};');
  a.window.PalmSystem={};
  Object.assign(a.state,{pipClient:{deviceInfo:async()=>({modelName:'43UP7500PSF'}),rootStatus:async()=>{calls.push('root');return 'available';},cbcsCommand:async()=>{calls.push('cbcs');return {};}}});
  await a.run('refreshPipCapabilities(true)');
  assert.deepEqual(calls,[]);
});

test('the HD fix applies only on request, with root, and never while PiP is open',async()=>{
  const a=app(),calls=[];
  a.run('renderTvSupport=function(){}; showToast=function(){};');
  const client={cbcsCommand:async action=>{calls.push(action);return {protocol:1,active:true,restartRequired:true};}};
  const fix={needed:true,supported:true,canApply:true,active:false};
  Object.assign(a.state,{pipClient:client,pip:{},hdFix:{root:'available',cbcs:{...fix}}});
  await a.run('applyCbcsFix()');assert.deepEqual(calls,[]);
  Object.assign(a.state,{pip:null,hdFix:{root:'unknown',cbcs:{...fix}}});
  await a.run('applyCbcsFix()');assert.deepEqual(calls,[]);
  Object.assign(a.state,{hdFix:{root:'available',cbcs:{...fix,canApply:false}}});
  await a.run('applyCbcsFix()');assert.deepEqual(calls,[]);
  Object.assign(a.state,{hdFix:{root:'available',cbcs:{...fix}}});
  await a.run('applyCbcsFix()');assert.deepEqual(calls,['apply']);
  assert.equal(a.state.hdFix.cbcs.active,true);assert.equal(a.state.cbcsApplying,false);
});
