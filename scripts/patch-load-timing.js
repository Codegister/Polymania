#!/usr/bin/env node
/* Add dev-only load timing marks to the deployable main bundle.
 *
 * Runs after patch-0.6.3-fixes.js and patch-f1look.js. Every mark is guarded
 * by window.PolyTrackLoadTiming, so normal play does no console logging and
 * little extra work. With ?loadtiming=1 the marks cover boot, first frame,
 * track fetch/parse/generate/mesh build/scenery build, and the first rendered
 * frame of a track load.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const repoRoot = path.resolve(__dirname, "..");
const mainPath = path.join(repoRoot, "dist", "main.bundle.js");

function replaceOnce(source, from, to, label) {
  const count = source.split(from).length - 1;
  if (count === 1) return source.replace(from, to);
  if (count === 0 && from !== to && source.split(to).length - 1 === 1) return source;
  throw new Error(`${label}: expected 1 match, found ${count}`);
}

function patchMain(source) {
  // Script start/end for the main bundle itself.
  const startLine = ';window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.scriptStart("main.bundle.js");';
  const endLine = '\n;window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.scriptEnd("main.bundle.js");\n';
  if (!source.startsWith(startLine)) source = startLine + source;
  if (!source.endsWith(endLine)) source += endLine;

  // Menu responsiveness runtime: defer and cache thumbnail renders, pause them
  // while the player taps, and hold the light preview guard until the menu has
  // been quiet for a moment so the first frame is cheap and interactive.
  if (!source.includes("window.PolyTrackThumbQueue=")) {
    const menuRuntime = `;(function(g){
  var cache=new Map(),jobs=[],active=false,started=false,quietUntil=0,io=null;
  function ready(el){
    if(!el)return true;
    if(!el.isConnected)return false;
    var r=el.getBoundingClientRect();
    if(r.width<=0||r.height<=0)return false;
    return r.bottom>0&&r.top<g.innerHeight&&r.right>0&&r.left<g.innerWidth;
  }
  function watch(el){
    if(!el||typeof IntersectionObserver==="undefined")return;
    if(!io){try{io=new IntersectionObserver(function(){pump();},{root:null,threshold:0.01});}catch(e){return;}}
    try{io.observe(el);}catch(e){}
  }
  function pump(){
    if(active||!jobs.length)return;
    var wait=quietUntil-Date.now();
    if(wait>0){setTimeout(pump,wait+20);return;}
    var idx=-1;
    for(var i=0;i<jobs.length;i++){if(ready(jobs[i].waitEl)){idx=i;break;}}
    if(idx<0)return;
    active=true;var job=jobs.splice(idx,1)[0];
    function finish(){active=false;setTimeout(pump,80);}
    try{Promise.resolve().then(job.run).then(function(v){finish();job.resolve(v);},function(e){finish();job.reject(e);});}
    catch(e){finish();job.reject(e);}
  }
  function startAfterPaint(){var tries=0;function wait(){var m=document.querySelector(".customization-ui,.editor-ui");if(!m||m.offsetParent===null){if(tries++<300)setTimeout(wait,100);return;}var raf=g.requestAnimationFrame||function(fn){return setTimeout(fn,16);};raf(function(){setTimeout(function(){quietUntil=Math.max(quietUntil,Date.now()+100);pump();},1500);});}wait();}
  function queueTask(run,waitEl){return new Promise(function(resolve,reject){jobs.push({run:run,resolve:resolve,reject:reject,waitEl:waitEl||null});watch(waitEl);if(!started){started=true;startAfterPaint();}else{pump();}});}
  g.addEventListener("pointerdown",function(){quietUntil=Date.now()+1200;pump();},true);
  g.addEventListener("touchstart",function(){quietUntil=Date.now()+1200;},true);
  g.PolyTrackThumbQueue={
    cache:cache,
    has:function(k){return cache.has(k);},
    fetch:function(key,run,addCancel,waitEl){
      if(cache.has(key))return cache.get(key);
      var p=new Promise(function(resolve,reject){
        var settled=false,queued=true;
        function done(v){if(settled)return;settled=true;resolve(v);}
        if(addCancel)try{addCancel(function(){if(settled||!queued)return;settled=true;cache.delete(key);resolve("");});}catch(e){}
        queueTask(function(){
          if(settled)return "";
          queued=false;
          return Promise.resolve().then(run).then(function(v){if(!v)cache.delete(key);done(v);return v;},function(e){if(!settled){settled=true;cache.delete(key);reject(e);}throw e;});
        },waitEl);
      });
      cache.set(key,p);p.catch(function(){});return p;
    },
    stats:function(){return {jobs:jobs.length,active:active,started:started,cached:cache.size};}
  };
  var timer=null,released=true,lastInput=Date.now(),menuHold=false,settleFrames=0,raceActive=false;
  function touch(){lastInput=Date.now();}
  // A race is active from the play click until the menu is built again. The
  // preview guard must never be set while a race is starting or running.
  function isRace(){return raceActive||!!g.__ptRaceStarting||!!document.querySelector(".game-ui");}
  function menuVisible(){var m=document.querySelector(".menu-ui");return !!(m&&m.offsetParent!==null&&!m.classList.contains("hidden"));}
  function clearPreview(){clearTimeout(timer);g.__ptMenuPreview=false;g.__ptMenuPreviewScene=null;released=true;menuHold=false;settleFrames=0;}
  function hold(ms){if(isRace()){clearPreview();return;}lastInput=Date.now();g.__ptMenuPreview=true;g.__ptMenuPreviewScene=null;released=false;menuHold=true;settleFrames=0;clearTimeout(timer);timer=setTimeout(function(){if(isRace()||!g.__ptMenuPreview)return;g.__ptMenuPreview=false;g.__ptMenuPreviewScene=null;released=true;settleFrames=6;},ms||600000);}
  // After the user stops tapping in a non-home menu, let the full look build
  // once (deferred from the first interactive frame) and then go idle again.
  setInterval(function(){
    if(!menuHold||isRace()||!g.__ptMenuPreview)return;
    if(!menuVisible()&&(Date.now()-lastInput)>4000){g.__ptMenuPreview=false;g.__ptMenuPreviewScene=null;released=true;settleFrames=6;}
  },100);
  g.PolyTrackPreviewLook={
    begin:function(){if(isRace())return;hold(600000);},
    end:function(){clearTimeout(timer);lastInput=Date.now();if(isRace()){g.__ptMenuPreview=false;g.__ptMenuPreviewScene=null;released=true;menuHold=false;settleFrames=0;return;}g.__ptMenuPreview=true;g.__ptMenuPreviewScene=null;released=true;menuHold=true;settleFrames=0;},
    hold:function(ms){if(isRace())return;hold(ms||600000);},
    release:function(){raceActive=false;clearPreview();},
    raceStart:function(){raceActive=true;clearPreview();},
    menuStart:function(){raceActive=false;clearPreview();},
    inRace:function(){return isRace();},
    touch:function(){touch();},
    idle:function(){if(isRace())return false;if(settleFrames>0){settleFrames--;return false;}return !!(menuHold&&(Date.now()-lastInput)>120);},
    state:function(){return {preview:!!g.__ptMenuPreview,scene:!!g.__ptMenuPreviewScene,released:released,hold:menuHold,settle:settleFrames,race:raceActive};}
  };
  g.addEventListener("pointerdown",function(){touch();if(!released&&g.__ptMenuPreview&&!isRace())hold(600000);},true);
  ["pointermove","touchstart","touchmove","mousedown","keydown","wheel"].forEach(function(t){g.addEventListener(t,touch,{capture:true,passive:true});});
  try{var mo=new MutationObserver(function(){if(isRace()||g.__ptMenuPreview)return;if(menuVisible()){g.__ptMenuPreview=true;g.__ptMenuPreviewScene=null;menuHold=true;}});mo.observe(document.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});}catch(e){}
})(window);`;
    source = startLine + menuRuntime + source.slice(startLine.length);
  }

  // Webpack lazy chunk cache key: bump it with the main bundle so 604/112 are not served stale.
  source = replaceOnce(
    source,
    'i.u=e=>e+".bundle.js?v=0.7.41"',
    'i.u=e=>e+".bundle.js?v=0.7.43"',
    "chunk cache key"
  );

  // Garage/editor thumbnails: cache results across menu opens and send them
  // through the deferred queue. Thumbnail pattern textures only need 256 px.
  source = replaceOnce(
    source,
    'n.d(t,{F:()=>u});var i=n(4922),a=n(641)',
    'n.d(t,{F:()=>__ptThumbF});var i=n(4922),a=n(641)',
    "thumbnail export"
  );
  source = replaceOnce(
    source,
    'try{f=await u}finally{d=null}return f}}',
    'try{f=await u}finally{d=null}return f};const __ptThumbKey=function(e,n){try{var o={};for(var k in e)if(Object.prototype.hasOwnProperty.call(e,k)&&typeof e[k]!="object"&&typeof e[k]!="function")o[k]=e[k];var p=null;if(n){p={zoom:n.zoom,position:n.position&&[n.position.x,n.position.y,n.position.z],look:n.look&&[n.look.x,n.look.y,n.look.z]};}return JSON.stringify([o,p]);}catch(_){return "";}};const __ptThumbF=function(e,t,n,w){const q=window.PolyTrackThumbQueue;if(!q)return u(e,t,n);const key=__ptThumbKey(e,n);return q.fetch(key,function(){window.__ptThumbMode=true;try{return u(e,t,n);}finally{window.__ptThumbMode=false;}},t&&t.addCancelCallback?function(cb){t.addCancelCallback(cb);}:null,w||null);}}',
    "thumbnail cache wrapper"
  );
  source = replaceOnce(
    source,
    'const cv=document.createElement("canvas");cv.width=2048,cv.height=2048;',
    'const cv=document.createElement("canvas");cv.width=2048,cv.height=2048;if(window.__ptThumbMode){cv.width=256;cv.height=256;}',
    "thumbnail pattern texture size"
  );

  // First rendered frame (the scene draw call).
  source = replaceOnce(
    source,
    '(0,i.gn)(this,y,"m",G).call(this),window.PolyTrackMaterials&&window.PolyTrackMaterials.scene&&',
    '(0,i.gn)(this,y,"m",G).call(this),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.firstFrame(),window.PolyTrackMaterials&&window.PolyTrackMaterials.scene&&',
    "first frame mark"
  );

  // Track string parse (all official, community and multiplayer tracks).
  source = replaceOnce(
    source,
    'static fromExportString(e){const t=e.replace(/\\s+/g,"")',
    'static fromExportString(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.start("track:parse");const __r=this.__parseExport(e);__lt&&__lt.end("track:parse");return __r}static __parseExport(e){const t=e.replace(/\\s+/g,"")',
    "track parse mark"
  );

  // Track data generation (parts into the Track object).
  source = replaceOnce(
    source,
    'loadTrackData(e){return this.clear(),this.environment=e.environment,this.sunDirection=e.sunDirection.clone(),e.forEachPart(((e,t,n,i,a,r,s,o,l)=>{this.setPart(e,t,n,i,a,r,s,o,l)})),!0}',
    'loadTrackData(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.start("track:generate");try{return this.clear(),this.environment=e.environment,this.sunDirection=e.sunDirection.clone(),e.forEachPart(((e,t,n,i,a,r,s,o,l)=>{this.setPart(e,t,n,i,a,r,s,o,l)})),!0}finally{__lt&&__lt.end("track:generate")}}',
    "track generate mark"
  );

  // Track mesh building.
  source = replaceOnce(
    source,
    'refreshMeshes(){const e=null!=(0,A.gn)(this,f,"f")&&(0,A.gn)(this,f,"f")!=this.environment;',
    'refreshMeshes(){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.start("track:meshes");try{const e=null!=(0,A.gn)(this,f,"f")&&(0,A.gn)(this,f,"f")!=this.environment;',
    "track mesh start mark"
  );
  source = replaceOnce(
    source,
    '(0,A.gn)(this,i,"m",m).call(this),(0,A.gn)(this,u,"f").clear()}getCheckpoints(){',
    '(0,A.gn)(this,i,"m",m).call(this),(0,A.gn)(this,u,"f").clear()}finally{__lt&&__lt.end("track:meshes")}__lt&&__lt.trackReady&&__lt.trackReady()}getCheckpoints(){',
    "track mesh end mark"
  );

  // Scenery / dressing placement per track mesh.
  source = replaceOnce(
    source,
    'window.PolyTrackScenery&&window.PolyTrackScenery.group&&window.PolyTrackScenery.group((0,A.gn)(this,a,"f"),e,n,o);',
    'window.PolyTrackScenery&&window.PolyTrackScenery.group&&(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("track:scenery"),window.PolyTrackScenery.group((0,A.gn)(this,a,"f"),e,n,o),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("track:scenery"));',
    "track scenery mark"
  );

  // Scenery init (the shared track dressing setup).
  source = replaceOnce(
    source,
    'window.PolyTrackScenery&&window.PolyTrackScenery.init&&window.PolyTrackScenery.init(M,e)',
    'window.PolyTrackScenery&&window.PolyTrackScenery.init&&(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("track:scenery-init"),window.PolyTrackScenery.init(M,e),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("track:scenery-init"))',
    "track scenery init mark"
  );

  // Official / community track file fetch (XHR helper lu and fetch helper).
  source = replaceOnce(
    source,
    'lu=function(e){return new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState)if(200==i.status){const e=Ul.A.fromExportString(i.responseText);if(null==e)throw new La.A;const{trackMetadata:n,trackData:a}=e;t({trackMetadata:n,trackData:a})}else n(new La.A)},i.open("GET",e,!0),i.send()}))}',
    'lu=function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("track:fetch");return new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("track:fetch");if(200==i.status){const e=Ul.A.fromExportString(i.responseText);if(null==e)throw new La.A;const{trackMetadata:n,trackData:a}=e;t({trackMetadata:n,trackData:a})}else n(new La.A)}},i.open("GET",e,!0),i.send()}))}',
    "track fetch mark"
  );

  // Track loading performance layer:
  //   - wait for lazy race scripts before any track builds;
  //   - read the track file through fetch (service-worker cache-aware);
  //   - reuse per-track built data from IndexedDB keyed by the file hash;
  //   - store fresh built data after parsing;
  //   - fall back to the original XHR + parse path on any failure.
  source = replaceOnce(
    source,
    'ou=async function(e){const t=(0,R.gn)(this,au,"f").get(e.id);',
    'ou=async function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.trackStart("track");const t=(0,R.gn)(this,au,"f").get(e.id);',
    "lazy scripts before track load"
  );
  source = replaceOnce(
    source,
    'lu=function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("track:fetch");return new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("track:fetch");if(200==i.status){const e=Ul.A.fromExportString(i.responseText);if(null==e)throw new La.A;const{trackMetadata:n,trackData:a}=e;t({trackMetadata:n,trackData:a})}else n(new La.A)}},i.open("GET",e,!0),i.send()}))}',
    'lu=async function(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.start("track:fetch");let __text;try{const __res=await fetch(e);if(!__res.ok)throw new La.A;const __len=Number(__res.headers.get("content-length"))||0;if(__res.body&&__res.body.getReader&&typeof TextDecoder!="undefined"){const __reader=__res.body.getReader(),__dec=new TextDecoder;let __out="";for(;;){const __r=await __reader.read();if(__r.done)break;__out+=__dec.decode(__r.value,{stream:!0})}__out+=__dec.decode();__text=__out}else __text=await __res.text()}catch(__fe){__lt&&__lt.end("track:fetch");__text=await new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState)if(200==i.status)t(i.responseText);else n(new La.A)},i.open("GET",e,!0),i.send()}));__lt&&__lt.start("track:fetch")}__lt&&__lt.end("track:fetch");const __cache=window.PolyTrackTrackCache;if(__cache&&__cache.prepare){__lt&&__lt.start("track:cache");try{const __hit=await __cache.prepare(__text,Ul.A);if(__hit){__lt&&__lt.end("track:cache");__lt&&__lt.mark("track:cache-hit");return __hit}}catch(__ce){}__lt&&__lt.end("track:cache")}const __parsed=Ul.A.fromExportString(__text);if(null==__parsed)throw new La.A;if(__cache&&__cache.store){try{Promise.resolve(__cache.store(__text,__parsed.trackMetadata,__parsed.trackData)).catch((()=>{}))}catch(__se){}}return{trackMetadata:__parsed.trackMetadata,trackData:__parsed.trackData}}',
    "track fetch + cache helper"
  );

  // Expose the game's SunDirection class so a cached track rebuilds the exact
  // same sun object (with its real Vector3 getSunPosition result).
  source = replaceOnce(
    source,
    'i=new WeakMap;const o=s},7943:',
    'i=new WeakMap;window.__PolyTrackSunClass=s;const o=s},7943:',
    "expose sun direction class"
  );

  // Deferred audio loader: fetch/decode a sound without adding it to the boot
  // resource manager count, so large music does not hold the menu or game.
  source = replaceOnce(
    source,
    'load(e,t){(0,R.gn)(this,m,"f").addResource(),(0,R.gn)(this,g,"m",k).call(this,t).then((t=>{(0,R.gn)(this,m,"f").loadedResource(),null==t?(console.warn(\'Audio "\'+e+\'" failed to load\'),(0,R.gn)(this,A,"f").set(e,null)):(0,R.gn)(this,A,"f").set(e,t)})).catch((e=>{throw(0,R.gn)(this,m,"f").loadedResource(),e}))}getBuffer(e){',
    'load(e,t){(0,R.gn)(this,m,"f").addResource(),(0,R.gn)(this,g,"m",k).call(this,t).then((t=>{(0,R.gn)(this,m,"f").loadedResource(),null==t?(console.warn(\'Audio "\'+e+\'" failed to load\'),(0,R.gn)(this,A,"f").set(e,null)):(0,R.gn)(this,A,"f").set(e,t)})).catch((e=>{throw(0,R.gn)(this,m,"f").loadedResource(),e}))}loadDeferred(e,t){if(null!=(0,R.gn)(this,A,"f").get(e))return Promise.resolve((0,R.gn)(this,A,"f").get(e));if(this.__deferredAudio&&this.__deferredAudio[e])return this.__deferredAudio[e];const p=(0,R.gn)(this,g,"m",k).call(this,t).then((t=>{null==t?(console.warn(\'Audio "\'+e+\'" failed to load\'),(0,R.gn)(this,A,"f").set(e,null)):(0,R.gn)(this,A,"f").set(e,t);return t})).catch((e=>{console.warn(e);return null}));return(this.__deferredAudio||(this.__deferredAudio={}))[e]=p}getBuffer(e){',
    "deferred audio loader"
  );
  source = replaceOnce(
    source,
    'l.load("music",["audio/music.ogg","audio/music.mp3"]),',
    'window.PolyTrackDeferredAudio={audio:l,music:["audio/music.ogg","audio/music.mp3"]},',
    "defer music at boot"
  );
  source = replaceOnce(
    source,
    'l.load("editor_edit",["audio/editor_edit.ogg","audio/editor_edit.mp3"]),l.load("checkpoint",["audio/checkpoint.ogg","audio/checkpoint.mp3"]),l.load("record",["audio/record.ogg","audio/record.mp3"]),l.load("position_tick",["audio/position_tick.ogg","audio/position_tick.mp3"]),',
    'window.PolyTrackDeferredAudio.extra={editor_edit:["audio/editor_edit.ogg","audio/editor_edit.mp3"],checkpoint:["audio/checkpoint.ogg","audio/checkpoint.mp3"],record:["audio/record.ogg","audio/record.mp3"],position_tick:["audio/position_tick.ogg","audio/position_tick.mp3"]},',
    "defer extra sounds at boot"
  );

  // Track load start (cached official/community fetch path and custom tracks).
  // Track start mark is added together with the lazy-script gate above.
  source = replaceOnce(
    source,
    'cu=function(e){return new Promise((t=>{setTimeout((()=>{',
    'cu=function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.trackStart("custom");return new Promise((t=>{setTimeout((()=>{',
    "custom track start mark"
  );

  // Track of the week / community fetch helper.
  source = replaceOnce(
    source,
    'async loadTrackCodeFromUrl(e){const t=new AbortController',
    'async loadTrackCodeFromUrl(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.trackStart("community");__lt&&__lt.start("track:fetch");const t=new AbortController',
    "community fetch start mark"
  );
  source = replaceOnce(
    source,
    'return await n.text()}finally{clearTimeout(n)}}async getAdminTrackOfTheWeekList',
    'const __txt=await n.text();__lt&&__lt.end("track:fetch");return __txt}finally{clearTimeout(n)}}async getAdminTrackOfTheWeekList',
    "community fetch end mark"
  );


  // ------------------------------------------------------ boot chain marks
  source = replaceOnce(
    source,
    'M.ppV.enabled=!1,async function(){await async function(){const e=Uint8Array.from(atob(',
    'M.ppV.enabled=!1,window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("boot:main-start"),async function(){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("boot:wasm"),await async function(){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("boot:wasm-compile");const e=Uint8Array.from(atob(',
    "boot main start + wasm start mark"
  );
  source = replaceOnce(
    source,
    'n=(await WebAssembly.instantiate(t)).exports;Math={',
    'n=(await WebAssembly.instantiate(t)).exports;window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("boot:wasm-compile");Math={',
    "boot wasm compile mark"
  );
  source = replaceOnce(
    source,
    'await Mt.checkConnectionsConsistency()}}();const e=new nf;await e.initialize(),e.migrate();const t=new Wd;',
    'await Mt.checkConnectionsConsistency()}}(),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("boot:wasm"),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("boot:sqlite");const e=new nf;await e.initialize(),e.migrate();window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("boot:sqlite"),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("boot:resources");const t=new Wd;',
    "boot wasm end + sqlite mark"
  );
  source = replaceOnce(
    source,
    't.addCompleteListener((()=>{E.cleanUpRecords(),I.R_()}))',
    't.addCompleteListener((()=>{window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("boot:resources"),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("boot:resources-complete"),E.cleanUpRecords(),I.R_()}))',
    "boot resources complete mark"
  );
  source = replaceOnce(
    source,
    'A=m.testDeterminism()',
    'A=(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("worker:determinism-start"),m.testDeterminism())',
    "worker determinism start mark"
  );
  source = replaceOnce(
    source,
    'A.then((i=>{T.determinismState',
    'A.then((i=>{window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("worker:determinism-done"),T.determinismState',
    "worker determinism done mark"
  );
  source = replaceOnce(
    source,
    'e.addResource(),t.loadCallback().then((()=>{e.loadedResource()}))',
    'window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("boot:prefetch-start"),window.__PolyTrackMenuPrefetch=t.loadCallback().then((()=>{window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("boot:prefetch-done");return!0})).catch((()=>!1))',
    "menu prefetch out of boot resources"
  );
  source = replaceOnce(
    source,
    'm.hasLoaded()?(0,R.gn)(this,sd,"m",yd).call(this):m.addCompleteListener((()=>{(0,R.gn)(this,sd,"m",yd).call(this)}))',
    'window.__ptRaceStarting=!1;window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.menuStart&&window.PolyTrackPreviewLook.menuStart();window.__ptMenuPreview=!1;window.__ptMenuPreviewScene=null;window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("menu:background-pending");const __menuBg=()=>{const __run=()=>{if(document.querySelector(".game-ui")||window.__ptRaceStarting||(window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.inRace&&window.PolyTrackPreviewLook.inRace()))return;try{window.__ptMenuPreview=!0;window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("menu:background-start");(0,R.gn)(this,sd,"m",yd).call(this);window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("menu:background-ready")}catch(__e){window.__ptMenuPreview=!1}};setTimeout(()=>{(window.__PolyTrackMenuPrefetch||Promise.resolve(!0)).then(()=>{setTimeout(__run,900)}).catch(()=>{})},900)};m.hasLoaded()?__menuBg():m.addCompleteListener(__menuBg)',
    "defer menu background track"
  );
  // The home menu preview guard stays set when the home screen is disposed:
  // garage and editor change the shared scene, and their own constructor calls
  // PolyTrackPreviewLook.begin(). Race start clears the guard explicitly.
  source = replaceOnce(
    source,
    ',!1,null,q,Q,J,X,Y,Z),ee=0;',
    ',!1,null,q,Q,J,X,Y,Z);window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("boot:menu-created");let ee=0;',
    "boot menu created mark"
  );
  source = replaceOnce(
    source,
    '(0,R.gn)(this,Bh,"f").classList.remove("hidden")',
    '(0,R.gn)(this,Bh,"f").classList.remove("hidden"),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("menu:buttons")',
    "menu buttons shown mark"
  );
  source = replaceOnce(
    source,
    '(0,R.gn)(this,Eh,"f").classList.remove("loading-screen")',
    '(0,R.gn)(this,Eh,"f").classList.remove("loading-screen"),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("menu:ready")',
    "menu ready mark"
  );

  // ------------------------------------------------------- worker + input marks
  source = replaceOnce(
    source,
    'new Worker("simulation_worker.bundle.js")',
    '(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("worker:create"),new Worker("simulation_worker.bundle.js"))',
    "worker create mark"
  );
  source = replaceOnce(
    source,
    '(0,a.gn)(this,h,"f").postMessage(i)',
    '(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("worker:init-sent"),(0,a.gn)(this,h,"f").postMessage(i))',
    "worker init sent mark"
  );
  source = replaceOnce(
    source,
    'case o.UpdateResult:{const e=t.carStateBuffers;for(const t of e){const e=new Uint8Array(t),n=e[0]|e[1]<<8|e[2]<<16|e[3]<<24,i=(0,a.gn)(this,p,"f").get(n);if(null!=i){i(m.VO(e.subarray(4)).carState)}}break}',
    'case o.UpdateResult:{const e=t.carStateBuffers;for(const t of e){const e=new Uint8Array(t),n=e[0]|e[1]<<8|e[2]<<16|e[3]<<24,i=(0,a.gn)(this,p,"f").get(n);if(null!=i){const __cs=m.VO(e.subarray(4)).carState;if(window.PolyTrackLookHold&&(__cs.frames>0||__cs.hasStarted))window.PolyTrackLookHold=!1;window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.carState(__cs);i(__cs)}}break}',
    "car state mark"
  );
  source = replaceOnce(
    source,
    'startCar(e,t){const n={messageType:o.StartCar',
    'startCar(e,t){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("car:start-sent");const n={messageType:o.StartCar',
    "car start sent mark"
  );
  source = replaceOnce(
    source,
    'controlCar(e,t,n,i,r,s){const l={messageType:o.ControlCar',
    'controlCar(e,t,n,i,r,s){const l={messageType:o.ControlCar',
    "control car noop"
  );
  source = replaceOnce(
    source,
    'controlCar(e,t,n,i,r,s){const l={messageType:o.ControlCar,carId:e,up:t,right:n,down:i,left:r,reset:s};(0,a.gn)(this,h,"f").postMessage(l)}',
    'controlCar(e,t,n,i,r,s){const l={messageType:o.ControlCar,carId:e,up:t,right:n,down:i,left:r,reset:s};if(t||n||i||r||s){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.mark("car:control-sent",(t?"up ":"")+(i?"down ":""))}(0,a.gn)(this,h,"f").postMessage(l)}',
    "control car sent mark"
  );
  source = replaceOnce(
    source,
    'addChangeCallback((e=>{!e.up&&!e.down||(0,R.gn)(this,Kr,"f")||((0,R.GG)(this,Kr,!0,"f"),(0,R.GG)(this,Qr,new Date,"f"))}))',
    'addChangeCallback((e=>{!e.up&&!e.down||(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("input:first",(e.up?"up ":"")+(e.down?"down":"")),(0,R.gn)(this,Kr,"f")||((0,R.GG)(this,Kr,!0,"f"),(0,R.GG)(this,Qr,new Date,"f")))}))',
    "input first mark"
  );
  source = replaceOnce(
    source,
    '(e.up||e.down)&&((0,R.gn)(this,Xr,"f").hasStarted()||(0,R.gn)(this,Xr,"f").start())',
    '(e.up||e.down)&&((0,R.gn)(this,Xr,"f").hasStarted()||(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("car:start-request"),(0,R.gn)(this,Xr,"f").start()))',
    "car start request mark"
  );

  // --------------------------------------------------------- race chain marks
  source = replaceOnce(
    source,
    'J=(t,i,r,c,h,u)=>{o.trigger',
    'J=(t,i,r,c,h,u)=>{if(window.PolyTrackLazy&&window.PolyTrackLazy.isReady&&!window.PolyTrackLazy.isReady()){window.PolyTrackLazy.ensure().then((()=>J(t,i,r,c,h,u)));return}window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.raceStart("play");window.__ptRaceStarting=!0;window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.raceStart&&window.PolyTrackPreviewLook.raceStart();window.__ptMenuPreview=!1;window.__ptMenuPreviewScene=null;window.PolyTrackLookHold=!0;try{clearTimeout(window.__ptLookHold)}catch(__e){}window.__ptLookHold=setTimeout(()=>{window.PolyTrackLookHold=!1},10000);o.trigger',
    "race start mark and lazy gate"
  );
  source = replaceOnce(
    source,
    'try{if(t=(await o.loadCallback()).trackData,e.isCancelled)return!1}',
    'try{window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("race:official-data-start");if(t=(await o.loadCallback()).trackData,window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("race:official-data-end"),e.isCancelled)return!1}',
    "race official data marks"
  );
  source = replaceOnce(
    source,
    '})),I.PM()}))))},X=(e,t,n,i)=>{',
    '})),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("race:state-built"),I.PM()}))))},X=(e,t,n,i)=>{',
    "race state built mark"
  );

  // Slow spans for the remaining render hooks around the scene draw.
  const hookTargets = [
    ['window.PolyTrackScenery&&window.PolyTrackScenery.render&&window.PolyTrackScenery.render((0,i.gn)(this,S,\"f\"),(0,i.gn)(this,E,\"f\"),(0,i.gn)(this,M,\"f\"),a),', 'look:scenery-render', 'window.PolyTrackScenery&&window.PolyTrackScenery.render&&(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.spanSlow("look:scenery-render",()=>{window.PolyTrackScenery.render((0,i.gn)(this,S,\"f\"),(0,i.gn)(this,E,\"f\"),(0,i.gn)(this,M,\"f\"),a)},25)),'],
    ['window.PolyTrackSpeedFx&&window.PolyTrackSpeedFx.frame&&window.PolyTrackSpeedFx.frame((0,i.gn)(this,S,\"f\"),(0,i.gn)(this,E,\"f\"),(0,i.gn)(this,M,\"f\"),a),', 'look:speedfx-frame', 'window.PolyTrackSpeedFx&&window.PolyTrackSpeedFx.frame&&(window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.spanSlow("look:speedfx-frame",()=>{window.PolyTrackSpeedFx.frame((0,i.gn)(this,S,\"f\"),(0,i.gn)(this,E,\"f\"),(0,i.gn)(this,M,\"f\"),a)},25)),'],
  ];
  for (const [from, name, to] of hookTargets) {
    source = replaceOnce(source, from, to, name);
  }

  // Worker timing and car creation marks.
  source = replaceOnce(
    source,
    'const t=e.data;switch(t.messageType){case o.VerifyResult:',
    'const t=e.data;if(t&&t.__lt){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.external(t.__lt);return}switch(t.messageType){case o.VerifyResult:',
    "worker timing listener"
  );
  source = replaceOnce(
    source,
    '.postMessage(m),{id:g,carState:',
    '.postMessage(m),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.mark("car:create-sent"),{id:g,carState:',
    "car create sent mark"
  );

  // First complete game render call (post chain, scene draw) and long frames.
  source = replaceOnce(
    source,
    'window.PolyTrackRealism&&window.PolyTrackRealism.render?window.PolyTrackRealism.render((0,i.gn)(this,S,"f"),(0,i.gn)(this,E,"f"),(0,i.gn)(this,M,"f"),a):(0,i.gn)(this,S,"f").render((0,i.gn)(this,E,"f"),(0,i.gn)(this,M,"f"))}addMaterial',
    'window.PolyTrackRealism&&window.PolyTrackRealism.render?window.PolyTrackRealism.render((0,i.gn)(this,S,"f"),(0,i.gn)(this,E,"f"),(0,i.gn)(this,M,"f"),a):(0,i.gn)(this,S,"f").render((0,i.gn)(this,E,"f"),(0,i.gn)(this,M,"f")),window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.viewDrawn()}addMaterial',
    "race view drawn mark"
  );
  source = replaceOnce(
    source,
    'd.setAnimationLoop((function(e){const t=Math.max(e-ee,0)/1e3;ee=e,$.update(t),M.update(t)}))',
    'd.setAnimationLoop((function(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.frameBegin($ instanceof Is?"race":"menu");try{if(window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.idle&&window.PolyTrackPreviewLook.idle())return;const t=Math.max(e-ee,0)/1e3;ee=e,$.update(t),M.update(t)}finally{__lt&&__lt.frameEnd()}}))',
    "frame begin/end marks"
  );

  return source;
}

function patchWorker(source) {
  if (source.includes("__lt")) return source;
  source = replaceOnce(
    source,
    "function r(i){const r=i.data;switch(r.messageType){",
    "function r(i){const r=i.data;const __t0=performance.now();try{switch(r.messageType){",
    "worker handler start"
  );
  source = replaceOnce(
    source,
    "}(r)}}for(const t of $o)r(t);",
    '}(r)}}finally{const __d=performance.now()-__t0;if(__d>=1||r.messageType===3||r.messageType===0){postMessage({__lt:{name:["Init","Verify","TestDeterminism","CreateCar","DeleteCar","StartCar","ControlCar","PauseCar"][r.messageType]||("msg"+r.messageType),type:r.messageType,ms:__d,detail:"worker handler"}})}}}for(const t of $o)r(t);',
    "worker handler end"
  );
  return source;
}

function main() {
  if (!fs.existsSync(mainPath)) throw new Error("dist/main.bundle.js is missing; run npm run build first");
  const source = fs.readFileSync(mainPath, "utf8");
  const patched = patchMain(source);
  try {
    new vm.Script(patched, { filename: "dist/main.bundle.js" });
  } catch (err) {
    throw new Error(`dist/main.bundle.js does not parse after the load timing patch: ${err.message}`);
  }
  if (patched !== source) fs.writeFileSync(mainPath, patched);
  // ------------------------------------------------------- menu chunks
  const chunk604 = path.join(repoRoot, "dist", "604.bundle.js");
  if (fs.existsSync(chunk604)) {
    let c = fs.readFileSync(chunk604, "utf8");
    c = replaceOnce(c, "class Ae{constructor(t,n,e,o,a,c,r,h,d,g,f,p){", "class Ae{constructor(t,n,e,o,a,c,r,h,d,g,f,p){window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.begin();", "garage preview begin");
    c = replaceOnce(c, 'dispose(){(0,i.gn)(this,be,"f").clear(),', 'dispose(){window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.end(),(0,i.gn)(this,be,"f").clear(),', "garage preview end");
    c = replaceOnce(c, 'kt.F(s.carStyle,(0,i.gn)(this,wt,"f")).then((t=>{e.src=t,n.classList.remove("show"),e.classList.add("show")}))', 'kt.F(s.carStyle,(0,i.gn)(this,wt,"f"),void 0,e).then((t=>{e.src=t,n.classList.remove("show"),e.classList.add("show")}))', "garage profile thumb target");
    c = replaceOnce(c, 'kt.F(l,(0,i.gn)(this,hn,"f")).then((t=>{c.src=t,c.classList.remove("loading")}))', 'kt.F(l,(0,i.gn)(this,hn,"f"),void 0,c).then((t=>{c.src=t,c.classList.remove("loading")}))', "garage pattern thumb target");
    c = replaceOnce(c, 'kt.F(c,(0,i.gn)(this,hn,"f"),{position:new s.Pq0(1e3,.19190498995780947,1.3478),look:new s.Pq0(0,.19190498995780947,1.3478),zoom:2.5}).then((t=>{r.src=t,r.classList.remove("loading")}))', 'kt.F(c,(0,i.gn)(this,hn,"f"),{position:new s.Pq0(1e3,.19190498995780947,1.3478),look:new s.Pq0(0,.19190498995780947,1.3478),zoom:2.5},r).then((t=>{r.src=t,r.classList.remove("loading")}))', "garage rims thumb target");
    c = replaceOnce(c, 'kt.F(c,(0,i.gn)(this,hn,"f"),{position:new s.Pq0(1100,-800.5,-1001.7),look:new s.Pq0(0,.5,-1.7),zoom:2}).then((t=>{r.src=t,r.classList.remove("loading")}))', 'kt.F(c,(0,i.gn)(this,hn,"f"),{position:new s.Pq0(1100,-800.5,-1001.7),look:new s.Pq0(0,.5,-1.7),zoom:2},r).then((t=>{r.src=t,r.classList.remove("loading")}))', "garage exhaust thumb target");
    new vm.Script(c, { filename: "dist/604.bundle.js" });
    fs.writeFileSync(chunk604, c);
  }
  const chunk112 = path.join(repoRoot, "dist", "112.bundle.js");
  if (fs.existsSync(chunk112)) {
    let c = fs.readFileSync(chunk112, "utf8");
    c = replaceOnce(c, "async function Rt(t){", "async function __ptRawRt(t){", "editor thumbnail raw");
    c = replaceOnce(c, "try{n=await e}finally{Ht=null}return n}", 'try{n=await e}finally{Ht=null}return n};function Rt(t,img){var q=window.PolyTrackThumbQueue;if(!q)return __ptRawRt(t);var key=(t&&t.geometry&&t.geometry.uuid||"")+"|"+(t&&t.material&&t.material.uuid||"")+"|"+(t&&t.material&&t.material.color?t.material.color.getHexString():"");return q.fetch("part|"+key,function(){return __ptRawRt(t);},null,img||null)}', "editor thumbnail cache wrapper");
    c = replaceOnce(c, "Rt(t).then((t=>{o.src=t,o.className=\"\"}))", "Rt(t,o).then((t=>{o.src=t,o.className=\"\"}))", "editor category thumb target");
    c = replaceOnce(c, "Rt(e).then((e=>{t.image.src=e,t.image.className=\"\"}))", "Rt(e,t.image).then((e=>{t.image.src=e,t.image.className=\"\"}))", "editor category refresh thumb target");
    c = replaceOnce(c, "Rt(n).then((t=>{e.image.src=t,e.image.className=\"\"}))", "Rt(n,e.image).then((t=>{e.image.src=t,e.image.className=\"\"}))", "editor category switch thumb target");
    c = replaceOnce(c, "Rt(t).then((t=>{n.image.src=t,n.image.className=\"\"}))", "Rt(t,n.image).then((t=>{n.image.src=t,n.image.className=\"\"}))", "editor part thumb target");
    c = replaceOnce(c, "Rt(n).then((t=>{o.src=t,o.className=\"\"}))", "Rt(n,o).then((t=>{o.src=t,o.className=\"\"}))", "editor color thumb target");
    c = replaceOnce(c, "const Gi=class{constructor(t,e,n,s,o,a,r,h,l,c,d,g,f,p,u,m,v,w){", "const Gi=class{constructor(t,e,n,s,o,a,r,h,l,c,d,g,f,p,u,m,v,w){window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.begin();", "editor preview begin");
    c = replaceOnce(c, 'dispose(){(0,i.gn)(this,bi,"f").dispose(),(0,i.gn)(this,pi,"f").clear()}', 'dispose(){window.PolyTrackPreviewLook&&window.PolyTrackPreviewLook.end(),(0,i.gn)(this,bi,"f").dispose(),(0,i.gn)(this,pi,"f").clear()}', "editor preview end");
    new vm.Script(c, { filename: "dist/112.bundle.js" });
    fs.writeFileSync(chunk112, c);
  }
  const workerFile = path.join(repoRoot, "dist", "simulation_worker.bundle.js");
  if (fs.existsSync(workerFile)) {
    const workerSource = fs.readFileSync(workerFile, "utf8");
    const patchedWorker = patchWorker(workerSource);
    try {
      new vm.Script(patchedWorker, { filename: "dist/simulation_worker.bundle.js" });
    } catch (err) {
      throw new Error(`dist/simulation_worker.bundle.js does not parse after the load timing patch: ${err.message}`);
    }
    if (patchedWorker !== workerSource) fs.writeFileSync(workerFile, patchedWorker);
  }
  console.log("Applied load timing marks to dist/main.bundle.js, dist/simulation_worker.bundle.js, dist/604.bundle.js and dist/112.bundle.js");
}

if (require.main === module) main();

module.exports = { patchMain };
