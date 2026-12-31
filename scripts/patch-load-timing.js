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
    'ou=async function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.trackStart("track");await (window.PolyTrackLazy&&window.PolyTrackLazy.ensure?window.PolyTrackLazy.ensure():Promise.resolve());const t=(0,R.gn)(this,au,"f").get(e.id);',
    "lazy scripts before track load"
  );
  source = replaceOnce(
    source,
    'lu=function(e){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.start("track:fetch");return new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState){window.PolyTrackLoadTiming&&window.PolyTrackLoadTiming.end("track:fetch");if(200==i.status){const e=Ul.A.fromExportString(i.responseText);if(null==e)throw new La.A;const{trackMetadata:n,trackData:a}=e;t({trackMetadata:n,trackData:a})}else n(new La.A)}},i.open("GET",e,!0),i.send()}))}',
    'lu=async function(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.start("track:fetch");let __text;try{const __res=await fetch(e);if(!__res.ok)throw new La.A;const __len=Number(__res.headers.get("content-length"))||0;if(__res.body&&__res.body.getReader&&typeof TextDecoder!="undefined"){const __reader=__res.body.getReader(),__dec=new TextDecoder;let __got=0,__out="";for(;;){const __r=await __reader.read();if(__r.done)break;__got+=__r.value.byteLength;const __tp=window.PolyTrackTrackProgress;__tp&&__tp.bytes&&__tp.bytes(__got,__len);__out+=__dec.decode(__r.value,{stream:!0})}__out+=__dec.decode();__text=__out}else __text=await __res.text()}catch(__fe){__lt&&__lt.end("track:fetch");__text=await new Promise(((t,n)=>{const i=new XMLHttpRequest;i.overrideMimeType("text/plain"),i.onreadystatechange=()=>{if(4==i.readyState)if(200==i.status)t(i.responseText);else n(new La.A)},i.open("GET",e,!0),i.send()}));__lt&&__lt.start("track:fetch")}__lt&&__lt.end("track:fetch");const __cache=window.PolyTrackTrackCache;if(__cache&&__cache.prepare){__lt&&__lt.start("track:cache");try{const __hit=await __cache.prepare(__text,Ul.A);if(__hit){__lt&&__lt.end("track:cache");__lt&&__lt.mark("track:cache-hit");return __hit}}catch(__ce){}__lt&&__lt.end("track:cache")}const __parsed=Ul.A.fromExportString(__text);if(null==__parsed)throw new La.A;if(__cache&&__cache.store){try{Promise.resolve(__cache.store(__text,__parsed.trackMetadata,__parsed.trackData)).catch((()=>{}))}catch(__se){}}return{trackMetadata:__parsed.trackMetadata,trackData:__parsed.trackData}}',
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
    'async loadTrackCodeFromUrl(e){const __lt=window.PolyTrackLoadTiming;__lt&&__lt.trackStart("community");await (window.PolyTrackLazy&&window.PolyTrackLazy.ensure?window.PolyTrackLazy.ensure():Promise.resolve());__lt&&__lt.start("track:fetch");const t=new AbortController',
    "community fetch start mark"
  );
  source = replaceOnce(
    source,
    'return await n.text()}finally{clearTimeout(n)}}async getAdminTrackOfTheWeekList',
    'const __txt=await n.text();__lt&&__lt.end("track:fetch");return __txt}finally{clearTimeout(n)}}async getAdminTrackOfTheWeekList',
    "community fetch end mark"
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
  console.log("Applied load timing marks to dist/main.bundle.js");
}

if (require.main === module) main();

module.exports = { patchMain };
