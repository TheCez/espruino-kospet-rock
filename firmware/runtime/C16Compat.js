/* C16 Open boot module. Rock pin/register values are from Jeffmer/WatchApps.
 * HRS is deliberately absent: no sensor identity has been verified. */
/* BLE Battery Service (0x180F/0x2A19), as phones read it from bonded watches (Pixel battery widget, user
 * 2026-11-16; Gadgetbridge's own battery reading is separate). Called from jsbootcode before .boot0 so every later
 * NRF.setServices (Bangle HID setting, apps) keeps it; services persist across load(), so it is only set when
 * updateServices finds none (a set while connected applies at the next disconnect, as upstream). */
exports.bas=function(){
  /* Android Settings and the Pixel battery widget list a device's battery only while a profile Settings knows is
     connected (SettingsLib CachedBluetoothDevice.isConnected; it has no BAS profile, so At a Glance showed the level
     but Settings said "Connect", hardware 2026-11-16). For a BLE-only watch that profile is HID over GATT: a media
     control report (Espruino's ble_hid_controls, no keyboard so the phone's on-screen keyboard is unaffected) is
     added unless an app or the Bangle HID setting brings its own. setting.json c16hid:false turns it off. */
  var o=NRF.setServices,S=0x180F,C=0x2A19,H=(require("Storage").readJSON("setting.json",1)||{}).c16hid!==false&&
    new Uint8Array([5,12,9,1,161,1,21,0,37,1,117,1,149,5,9,181,9,182,9,183,9,205,9,226,129,6,149,2,9,233,9,234,129,2,149,1,129,1,192]);
  function v(){return [Math.max(0,Math.min(100,E.getBattery()|0))];}
  /* No-op calls are skipped: .boot0 calls setServices({},{uart:true}) on every load, and with services or hid set
     Espruino then restarts the SoftDevice (at once, or at the next disconnect), so every app switch dropped the
     phone's links; input device and Gadgetbridge battery took minutes to come up (hardware 2026-11-16). Skipped only
     when no other service is asked for, the battery service is live and the options match the last ones applied. */
  NRF.setServices=function(d,opt){d=d||{};var only=!Object.keys(d).length;
    if(!d[S]&&!d["0x180F"]&&!d["180f"]&&!d["180F"]){d[S]={};d[S][C]={value:v(),readable:true,notify:true};}
    if(H){opt=opt||{};if(!opt.hid){var p={},k;for(k in opt)p[k]=opt[k];p.hid=H;opt=p;}}
    var st=require("Storage"),sig=JSON.stringify(opt||{});
    if(only&&st.read("c16ble.json")===sig)try{up();return;}catch(e){}
    var r=o.call(NRF,d,opt);if(st.read("c16ble.json")!==sig)st.write("c16ble.json",sig);return r;};
  function up(){var d={};d[S]={};d[S][C]={value:v(),notify:true};NRF.updateServices(d);}
  return function(){try{up();}catch(e){NRF.setServices({},{uart:true});}
    setInterval(function(){try{up();}catch(e){}},60000);Bangle.on("charging",function(){try{up();}catch(e){}});};
};
exports.install=function(){
  /* Boot-stage log, readable over BLE as C16BOOT (cheap: a few strings). */
  var B=global.C16BOOT=[],st;function stage(n,f){var t=getTime();try{f();B.push(n+":ok "+Math.round((getTime()-t)*1000));}catch(e){B.push(n+":"+e);}} /* ms per stage */
  stage("storage",function(){st=require("Storage");st.read("setting.json");}); /* cheap usability probe (getFree scanned all of Storage on every load) */
  var hq=[],ha,ht,henabled=true,hstore=require("Storage");
  var hsettings=hstore.readJSON("setting.json",1)||{};
  henabled=hsettings.haptics!==undefined?!!hsettings.haptics:hsettings.vibrate!==false;
  function motor(on){if(on)D6.reset();else D6.set();}
  motor(false); // Fail safe: Jeffmer's Rock implementation establishes high as off.
  D7.set(); // fanoush Magic3/Rock pinout + eucWatch: D7=1 enables the motor and turns the HR red LED off
  function hnext(){
    if(!ha){ha=hq.shift();if(!ha)return;ha.i=0;}
    if(ha.i>=ha.p.length){var done=ha;ha=undefined;motor(false);done.r({played:true});hnext();return;}
    motor((ha.i&1)===0);ht=setTimeout(hnext,ha.p[ha.i++]);
  }
  function haptic(pattern,strength){
    if(!henabled)return Promise.resolve({played:false,reason:"disabled"});
    var p=(pattern instanceof Array?pattern:[pattern]).map(function(v){v=0|v;return v<1?1:v>5000?5000:v;});
    /* Strength is accepted for API compatibility. PWM is intentionally unsafe/unverified. */
    return new Promise(function(resolve){hq.push({p:p,r:resolve,s:strength});if(!ha)hnext();});
  }
  function hcancel(){if(ht){clearTimeout(ht);ht=undefined;}motor(false);var q=ha?[ha].concat(hq):hq;ha=undefined;hq=[];q.forEach(function(v){v.r({played:false,reason:"cancelled"});});}
  /* Accelerometer (SC7A20), step counting, touch, buttons, battery and LCD are native
   * (patch 0002, from Jeffmer's ROCK sequences). JS must not drive the shared I2C bus. */
  // Bangle.setHRMPower: C16HRM, installed by jsbootcode before .boot0 (a placeholder here dropped boot-time requests)
  /* GPS/compass/barometer: placeholders in stage "sensors". The old unconditional stubs here returned null fixes and
     pressures (apps crashed on .fix/.pressure) and overwrote Android Integration's phone GPS. */
  Bangle.buzz=function(ms,strength){return haptic([ms===undefined?200:ms],strength);};
  Bangle.beep=function(ms){return haptic([ms===undefined?200:ms],1);};
  function hsave(k,v){var f=hstore.readJSON("setting.json",1)||{};f[k]=v;hsettings[k]=v;hstore.writeJSON("setting.json",f);} // fresh read: never write back a stale copy
  Bangle.haptics={setEnabled:function(v){henabled=!!v;hsave("haptics",henabled);if(!henabled)hcancel();return henabled;},
    setTouch:function(v){hsave("touchBuzz",!!v);return !!v;},isEnabled:function(){return henabled;},cancel:hcancel,pattern:haptic,notification:function(){return haptic([80,70,80]);},alarm:function(){return haptic([250,100,250,100,250]);},touch:function(){return haptic([25]);}};
  /* Upstream setUI/menus call Bangle.haptic() on every tap. That buzz was irritating enough that the user switched all
     vibration off, which silenced notifications, calls, alarms and Find my device too (hardware 2026-11-15). Tap
     feedback is now its own setting (setting.json touchBuzz), off by default as on Bangle.js 2; "Vibration" governs
     alerts. Native haptic would use VIBRATE_PIN PWM (not used on C16). */
  Bangle.haptic=function(){return hsettings.touchBuzz?haptic([20]):Promise.resolve({played:false,reason:"touch feedback off"});};
  Bangle.haptics.touch=function(){return Bangle.haptic();};
  E.on("kill",hcancel);
  /* Launcher runs from a clean load() like upstream Bangle launchers, so it never inherits an app's
   * scaled g, timers or listeners. The stub is tiny; if Storage is unusable, draw on the native g. */
  var G=global.C16G=g,LS="c16launch.app.js";
  stage("widgets",function(){require("C16Widgets").install();}); // battery/Bluetooth/lock widgets, once each
  /* Boot code of installed apps (*.boot.js, e.g. Android Integration's GB() handler). The Bangle.js Bootloader app
     (BANGLEJS2-only in the App Loader) normally builds .boot0 from them; without it they never ran (hardware
     2026-11-15: no .boot files). C16 writes its own marked .boot0 when there is none, never over the Bootloader's,
     and reloads once when the set of boot files changes. ponytail: name order, not .info sortorder. */
  stage("boot0",function(){var b=st.read(".boot0"),M="// C16 boot0 ";if(b!==undefined&&b.indexOf(M)!==0)return;
    var h=st.hash(/\.boot\.js$/),k=M+h+"\n";if(b!==undefined&&b.indexOf(k)===0)return;
    var f=st.list(/\.boot\.js$/).sort();if(!f.length&&b===undefined)return;
    st.write(".boot0",k+f.map(function(n){return "// "+n+"\n"+st.read(n)+"\n";}).join(";\n"));
    B.push("boot0:"+f.length);if(!global.__FILE__)return; /* reset() or boot: the next load() picks it up; never load() mid-upload */
    global.__c16b0=1;setTimeout(load,0,global.__FILE__);});
  stage("launcher",function(){if(st.read(LS)===undefined)st.write(LS,'require("C16Launcher").show();');
    /* Power-on/load() entry as the Bangle.js Bootloader's .bootcde (never run by reset()); kept if one exists. */
    if(st.read(".bootcde")===undefined)st.write(".bootcde",'setTimeout(function(){require("C16Launcher").home();},10);');});
  /* Bangle.js 2 display APIs that upstream builds only for its memory LCD (Bangle.js 2 parity, 2026-11-15). */
  if(!Bangle.setLCDOverlay)Bangle.setLCDOverlay=function(i,x,y,o){return require("C16Smart").setOverlay(g,G,i,x,y,o);};
  /* Settings > Factory reset (official Settings app): Bangle.js 2 writes its default Storage image; C16 re-installs
     its defaults (launcher, widgets, .bootcde) at the next boot after the wipe. */
  if(!Bangle.factoryReset)Bangle.factoryReset=function(noReboot){E.showMessage("Factory reset...");require("Storage").eraseAll();if(!noReboot)E.reboot();};
  Bangle.showLauncher=function(){try{if(st.read(LS)!==undefined)return load(LS);}catch(e){}global.g=G;return require("C16Launcher").show();};
  stage("settings",function(){var s=st.readJSON("setting.json",1)||{};
    /* One timeout for backlight, lock and LCD power (3/5/10 s left a dark-but-unlocked window where touch did nothing). */
    Bangle.setLCDTimeout(s.timeout!==undefined?s.timeout:10);
    if(s.brightness!==undefined)Bangle.setLCDBrightness(s.brightness);
    /* Rock: touch chip stays in standby, so a tap can wake the screen (C16 Safe, hardware). Defaults on; setting.json can turn them off. */
    Bangle.setOptions({wakeOnTouch:s.wakeOnTouch!==false,wakeOnTwist:s.wakeOnTwist!==false,wakeOnFaceUp:!!s.wakeOnFaceUp,wakeOnBTN1:s.wakeOnBTN1!==false});
    /* The Bangle.js Bootloader re-applies the time zone on every load (bootupdate.js); Gadgetbridge stores it in
       setting.json. Without it, faces showed UTC after a restart until the phone reconnected. */
    if(s.timezone!==undefined)E.setTimeZone(s.timezone);
    if(s.options)Bangle.setOptions(s.options); /* twistThreshold/twistMaxY etc., as the Bangle.js boot app */
    if(s.theme)g.setTheme(s.theme); /* setting.json theme, as the Bangle.js boot app applies it */});
  /* Lower to sleep (user request 2026-11-15): once the watch has been looked at (y<0; viewing measured y~-0.67),
     dropping the wrist (y>0.5 for ~0.5 s; arm down measured y~+0.85) locks and darkens it. Only while unlocked, so
     the accel listener never runs with the screen off. setting.json lowerToSleep:false turns it off. */
  stage("lowersleep",function(){if((st.readJSON("setting.json",1)||{}).lowerToSleep===false)return;
    var armed=0,n=0;
    function acc(a){if(a.y<0)armed=1;if(armed&&a.y>0.5){if(++n>=6){n=armed=0;Bangle.setLCDPower(0);Bangle.setLocked(true);}}else n=0;}
    function lk(l){Bangle.removeListener("accel",acc);armed=n=0;if(!l)Bangle.on("accel",acc);}
    Bangle.on("lock",lk);lk(Bangle.isLocked());});
  /* Gadgetbridge sends musicinfo only when the track changes, but every app exit reloads and gbmusic (boot + app)
     forgets it: pressing play on the clock then never auto-opened the music app, and a manually opened one stayed
     blank until a skip (hardware 2026-11-15). Keep the last musicinfo in c16music.json and hand it to gbmusic after
     each load. Its GB wrapper is installed by a 1 ms timeout after .boot0, so ours goes on top later. Never replay
     the play state, or leaving the music app would reopen it. Only with gbmusic installed (otherwise the Android
     handler would turn it into a music message). */
  /* One wrapper on GB() (Gadgetbridge -> Android Integration), installed 200 ms after load, i.e. on top of gbmusic's
     1 ms wrapper. Gadgetbridge sends a message only when its own state changes, but every app load on the watch wipes
     the handlers' RAM, so the watch forgot (hardware 2026-11-15):
     - musicinfo (sent only on track change): kept in c16music.json and handed to gbmusic after each load, so play
       auto-opens it and it shows the song. The play state is never replayed (leaving the app would reopen it).
     - act {hrm,stp,int} (real-time heart rate/steps): Gadgetbridge's measuring screen waited forever after an app
       switch with the sensor off. Kept in c16act.json and re-applied after each load while connected; Android
       Integration's own act-off on disconnect clears it.
     C16GBLOG: the last 10 messages in RAM (time, type, detail, clock showing) for diagnosis. */
  stage("gb",function(){
    setTimeout(function(){if(typeof GB!="function")return;var o=GB,L=global.C16GBLOG=[],gm=st.read("gbmusic.boot.js")!==undefined,
      mi=gm&&st.readJSON("c16music.json",1),act=st.readJSON("c16act.json",1);
      /* Battery on connect: Android Integration sends it 2 s after the link comes up, often before Gadgetbridge has
         finished setting up (MTU, notifications), so it showed only minutes later (hardware 2026-11-16). Resend it
         once on the first Gadgetbridge message after a connect, when it is certainly listening. */
      var fresh=0;NRF.on("connect",function(){fresh=1;});
      /* Gadgetbridge heart-rate session log in c16hrlog.json (survives the disconnect when the Web IDE connects, which
         makes Android Integration switch the sensor off): its requests, our readings while it is on, and the real-time
         reports sent back to Gadgetbridge. Written only during a measurement. */
      var HL=st.readJSON("c16hrlog.json",1)||[],hon=0;
      function hl(x){HL.push([Math.round(getTime()%86400)].concat(x));while(HL.length>40)HL.shift();try{st.writeJSON("c16hrlog.json",HL);}catch(z){}}
      Bangle.on("HRM",function(h){if(hon)hl(["HRM",h.bpm,h.confidence]);});
      try{var AM=require("android"),gs=AM.gbSend;AM.gbSend=function(m){if(m&&m.t=="act"&&m.rt)hl(["sent",m.hrm]);return gs.apply(AM,arguments);};}catch(z){}
      function status(){try{require("android").gbSend({t:"status",bat:E.getBattery(),chg:Bangle.isCharging()?1:0});}catch(x){}}
      global.GB=function(e){if(fresh){fresh=0;setTimeout(status,300);}if(e&&e.t){L.push([Math.round(getTime()%86400),e.t,e.state||e.track||e.src||(e.t=="act"?(e.hrm?"hrm":"")+(e.stp?"stp":""):""),!!Bangle.CLOCK]);if(L.length>10)L.shift();
          try{if(gm&&e.t=="musicinfo")st.writeJSON("c16music.json",e);
            if(e.t=="act"){hon=!!e.hrm;hl(["act",e.hrm?1:0,e.int]);var on=!!(e.hrm||e.stp);if(on)st.writeJSON("c16act.json",{t:"act",hrm:e.hrm,stp:e.stp,int:e.int});else if(act||st.read("c16act.json")!==undefined)st.erase("c16act.json");act=on?e:undefined;}}catch(x){}}
        return o(e);};
      try{if(mi)o(mi);if(act&&NRF.getSecurityStatus().connected)o(act);}catch(x){}},200);});
  /* Placeholders for Bangle.js 2 sensors the Rock lacks (user 2026-11-15: keep them faked): apps that call them
     run instead of crashing. GPS: power tracking, never a fix (Android Integration's phone GPS replaces these when
     enabled, its boot code runs first). Compass: no field, heading NaN (uncalibrated). Barometer: standard
     atmosphere with the nRF die temperature. */
  stage("bas",function(){if(global.__c16bas)global.__c16bas();});
  stage("sensors",function(){
    function pw(n){var u={};Bangle["set"+n+"Power"]=function(on,id){id=id||"?";if(on)u[id]=1;else delete u[id];return Object.keys(u).length>0;};
      Bangle["is"+n+"On"]=function(){return Object.keys(u).length>0;};}
    if(!Bangle.setGPSPower){pw("GPS");Bangle.getGPSFix=function(){return {lat:NaN,lon:NaN,alt:NaN,speed:NaN,course:NaN,time:undefined,satellites:0,fix:0,hdop:NaN};};}
    if(!Bangle.setCompassPower){pw("Compass");Bangle.getCompass=function(){return {x:0,y:0,z:0,dx:0,dy:0,dz:0,heading:NaN};};Bangle.resetCompass=function(){};}
    if(!Bangle.setBarometerPower){pw("Barometer");Bangle.getPressure=function(){return Promise.resolve({temperature:E.getTemperature(),pressure:1013.25,altitude:0});};}
  });
  /* Bangle.js 2's memory LCD is always visible, so a new message shows without waking anything; the Messages GUI
     only wakes the screen with its "Unlock watch" option (default off). On the Rock a dark screen is black, so new
     messages and calls opened invisibly (hardware 2026-11-16). Switch the display on at once (still locked: pocket
     touches do nothing); not in quiet mode. */
  stage("msgwake",function(){Bangle.on("message",function(type,msg){
    if(!msg||!msg.new||type=="music"||msg.id=="music")return;
    if(((st.readJSON("setting.json",1)||{}).quiet|0)>0)return;
    Bangle.setLCDPower(1);});});
  /* E.compiledC apps (Synthwave, Warp Drive, QR codes, ...): espruino.com's compiler refuses non-official boards and
     the App Loader uploads console.log("[ COMPILER MESSAGE ] ...") in place of the compiled functions. The Rock has
     the same Cortex-M4F as Bangle.js 2, so C16CompiledC carries those blocks compiled by tools/compile_c_apps.mjs:
     answer that exact call with them (the i-th refusal in a file = its i-th E.compiledC block). Files are found from
     the error stack (modules such as libqr) or __FILE__. Anything else is a normal console.log. */
  stage("compiledC",function(){var cl=console.log,n={};
    console.log=function(m){
      if(typeof m=="string"&&m.indexOf("[ COMPILER MESSAGE ]")>=0)try{var M=require("C16CompiledC"),F=M.files(),k="",i,st="";
        try{throw new Error("");}catch(e){st=String(e.stack||"");}
        for(i=0;i<F.length;i++)if(st.indexOf(F[i])>=0){k=F[i];break;}
        if(!k)k=global.__FILE__;
        var o=M.get(k,n[k]|0);if(o){n[k]=(n[k]|0)+1;B.push("compiledC:"+k);return require("C16Smart").lcdWrap?require("C16Smart").lcdWrap(k,o):o;}
      }catch(x){}
      return cl.apply(console,arguments);};
    /* lcdBufferPtr exists once such an app's compiled block has been handed over (C16Smart.lcdWrap) */
    var go=Bangle.getOptions;Bangle.getOptions=function(){var o=go.apply(Bangle,arguments),p=require("C16Smart").lcdPtr();if(p)o.lcdBufferPtr=p;return o;};});
  stage("hrm",function(){var H=require("C16HRM");H.install();H.settle();}); /* setHRMPower etc. (also installed before .boot0); sensor asleep unless requested */
  /* Boot log (last 8): reset reason (POWER.RESETREAS, read only: 1 pin, 2 watchdog, 4 software, 8 lockup) and the boot
     stage marker (GPREGRET2: 0x26 = fully booted, bit 7 = HardFault), so any restart cause can be read from the IDE. */
  stage("bootlog",function(){if(global.__c16b)return;global.__c16b=1;var L=st.readJSON("c16boot.json",1)||[],z=L[L.length-1],rr=peek32(0x40000400),gp=peek32(0x40000520)&255;
    /* every app switch reruns this: a flash write per load slowed app changes; log only a new restart */
    if(z&&z.rr==rr&&z.gp==gp&&Math.round(Date.now()/1000)-z.t<600)return;
    L.push({t:Math.round(Date.now()/1000),rr:peek32(0x40000400),gp:peek32(0x40000520)&255});while(L.length>8)L.shift();st.writeJSON("c16boot.json",L);});
  /* A fatal BLE/SDK error before the last reset (patch 0007 keeps it in no-init RAM): log it (last 5) and print it. */
  stage("lasterror",function(){if(!Bangle.c16LastError)return;var e=Bangle.c16LastError(true);if(!e)return;
    e.t=Math.round(Date.now()/1000);var L=st.readJSON("c16err.json",1)||[];L.push(e);while(L.length>5)L.shift();st.writeJSON("c16err.json",L);
    print("C16: reset after NRF ERROR 0x"+e.code.toString(16)+" at "+(e.file||"?")+":"+e.line);});
  /* The panel keeps its last image while off; redraw the current UI on wake so stale pixels never come back. */
  Bangle.on("lcdPower",function(on){if(on&&Bangle.uiRedraw)try{Bangle.uiRedraw();}catch(e){}});
  /* Bangle.js apps (176x176) get a C16Smart g unless their .info says c16:true or the mode is native. */
  stage("graphics",function(){
    var f=global.__FILE__;if(!f||!/\.app\.js$/.test(f))return;
    if(f==LS)return; // built-in launcher draws natively
    var id=f.replace(/\.app\.js$/,""),info=st.readJSON(id+".info",1)||{};if(info.c16)return;
    var mode=require("C16GraphicsMode").get(id);if(mode=="native")return;
    /* A clock started by .bootcde already ran before E 'init' (jsiSemiInit order), so swapping g now wiped its widgets
       and left its touch handlers unmapped (hardware 2026-11-15). Re-run it through load(file), where init runs first.
       __c16L is set by jsbootcode: __FILE__ exists then only on the load(file) path. */
    if(global.__c16b0)return;if(global.__c16L===false){B.push("reload");setTimeout(load,0,f);return;} /* deferred: a load() requested while a load is in progress is dropped (JSIS_TODO_FLASH_LOAD cleared after it) */
    var SM=require("C16Smart"),P=g,M=require("C16GraphicsMode");
    /* Adaptive was only applied to apps flagged adaptiveSafe, so choosing it in Settings left most faces letterboxed
       (hardware 2026-11-15). The user's choice (global or per app) now applies; per-app modes fix faces that distort. */
    /* No automatic stretching (user 2026-11-16: faces should look native and original, not stretched). Stretch is
       only used when chosen, globally or per app (Settings > Per-app mode). */
    var safe=!!info.adaptiveSafe||mode=="adaptive";
    global.g=SM.install(mode,P,{adaptiveSafe:safe,fontScale:M.fontScale(mode),margin:M.margin(id),corner:M.corner(),smooth:M.smooth()&&info.type!="clock"});
    /* Watch faces keep their original pixel fonts (their look, user 2026-11-16); Vector fonts stay sharp everywhere. */B.push("mode:"+mode);
    /* Bangle.appRect is native and measured on the 240x280 panel, but the app draws on the 176x176 canvas:
       E.showPrompt centred its text at x=120 with a 238 px font, so it ran off the right edge (gbmusic prompt,
       hardware 2026-11-15). Same algorithm as jswrap_banglejs_appRect, on the canvas size. */
    Object.defineProperty(Bangle,"appRect",{configurable:true,get:function(){var W=g.getWidth(),H=g.getHeight(),t=0,b=H,k,w,y;
      for(k in global.WIDGETS){w=WIDGETS[k];if(!(w.width>0)||typeof w.area!="string")continue;y=w.y|0;
        if(w.area[0]=="t"&&y+24>t)t=y+24;if(w.area[0]=="b"){if(!y)y=H-24;if(y<b)b=y;}}
      return {x:0,y:t,w:W,h:b-t,x2:W-1,y2:b-1};}});
    /* Touch/drag listeners of the app (direct, or via setUI/menus) get virtual 176x176 coordinates. */
    var T=SM.touchMap(g.c16geom||SM.geometry(mode,safe,P.getWidth(),P.getHeight())),on=Bangle.on,rm=Bangle.removeListener; /* the geometry actually used */
    Bangle.on=function(ev,fn){var w=fn;
      if(ev=="drag")w=function(e){fn({x:T.x(e.x),y:T.y(e.y),dx:T.dx(e.dx),dy:T.dy(e.dy),b:e.b});};
      else if(ev=="touch")w=function(b,e){fn(b,e?{x:T.x(e.x),y:T.y(e.y),type:e.type}:e);};
      if(w!==fn)w.c16=fn;return on.call(Bangle,ev,w);};
    Bangle.removeListener=function(ev,fn){var l=Bangle["#on"+ev],i;if(l){l=[].concat(l);for(i=0;i<l.length;i++)if(l[i]&&l[i].c16===fn)return rm.call(Bangle,ev,l[i]);}return rm.call(Bangle,ev,fn);};});
  if(global.__c16T)B.push("total:"+Math.round((getTime()-__c16T)*1000)); /* ms from jsbootcode to the end of the C16 setup */
  return {accelerometer:"native-sc7a20",hrs:"disabled-unverified"};
};
