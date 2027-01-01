/* C16 Open built-in UI (240x280, direct RGB565). Storage-independent so a broken
 * third-party launcher/clock cannot strand the user. Apps are started with load(). */
var W=240,H=280,face=0,timer;
function bat(){return E.getBattery();} // native, single battery formula
function status(){
  // The panel has rounded corners (~30 px radius): keep the status row clear of them (hardware photo 2026-11-15).
  g.reset().setFont("6x8",2).setFontAlign(-1,-1).setColor("#888").drawString("C16",34,10);
  var s=bat()+"%"+(Bangle.isCharging()?" +":"");
  g.setFontAlign(1,-1).setColor(bat()<20?"#f00":"#0f0").drawString(s,W-34,10);
  if(NRF.getSecurityStatus().connected)g.setColor("#08f").fillCircle(W/2,17,5);
}
function two(n){return ("0"+n).slice(-2);}
var faces=[
  function(d){ // digital
    g.setColor("#fff").setFont("Vector",72).setFontAlign(0,0).drawString(two(d.getHours())+":"+two(d.getMinutes()),W/2,120);
    g.setColor("#0cf").setFont("Vector",24).drawString(require("locale").dow(d,1)+" "+d.getDate()+" "+require("locale").month(d,1),W/2,185);
    g.setColor("#fa0").setFont("6x8",2).drawString(Bangle.getHealthStatus("day").steps+" steps",W/2,235);
  },
  function(d){ // analog
    var cx=W/2,cy=150,r=100,i,a;
    g.setColor("#333").fillCircle(cx,cy,r).setColor("#000").fillCircle(cx,cy,r-6);
    for(i=0;i<12;i++){a=i*Math.PI/6;g.setColor(i%3?"#888":"#fff").fillCircle(cx+Math.sin(a)*(r-16),cy-Math.cos(a)*(r-16),i%3?3:6);}
    function hand(a,l,w,c){g.setColor(c).fillPoly(g.transformVertices([-w,0,0,-l,w,0,0,10],{x:cx,y:cy,rotate:a}));}
    hand((d.getHours()%12+d.getMinutes()/60)*Math.PI/6,55,7,"#fff");
    hand(d.getMinutes()*Math.PI/30,85,5,"#0cf");
    g.setColor("#f40").fillCircle(cx,cy,6);
  }
];
function drawClock(){
  var d=new Date();g.reset().setBgColor(0).clear();status();faces[face](d);
  if(timer)clearTimeout(timer);
  timer=setTimeout(drawClock,60000-(Date.now()%60000));
}
/* Start the default clock: setting.json "clock" (the key the Bangle.js settings app writes), else the built-in one. */
exports.home=function(){
  var c=(require("Storage").readJSON("setting.json",1)||{}).clock;
  if(c&&c!="c16"&&require("Storage").read(c))return load(c);
  exports.clock();
};
function clocks(){return apps().filter(function(a){return a.type=="clock";});}
/* Heart rate: the Bangle.js HRM API (C16HRM) on the Rock sensor; bpm + live signal. Wear the watch, keep still. */
function heart(){
  if(!Bangle.setHRMPower)return E.showAlert("Heart rate sensor not available").then(exports.show);
  /* Light drawing: number/status only when they change, graph area only. Full-screen redraws every 500 ms stalled
     the sampling and the gaps broke the estimate (hardware 2026-11-15: graph moved, bpm never shown). */
  var pts=new Float32Array(W),ph=0,pn=0,bpm=0,conf=0,ev=0,rate=0,t0=getTime(),shown,worn=true;
  function text(){
    var st=!worn?"not on wrist":bpm?"bpm  ("+conf+"%)":ev?"no pulse found, hold still":"measuring "+Math.round(getTime()-t0)+"s";
    var k=bpm+st+rate;if(k===shown)return;shown=k;
    g.reset().setBgColor(0).clearRect(0,40,W-1,185);
    g.setColor("#f44").setFont("Vector",64).setFontAlign(0,0).drawString(bpm?bpm:"--",W/2,105);
    g.setColor("#fff").setFont("Vector",20).drawString(st,W/2,155);
    g.setColor("#888").setFont("6x8",2).drawString(rate?rate.toFixed(1)+" Hz  #"+ev:"",W/2,178);
  }
  function graph(){
    g.reset().setBgColor(0).clearRect(0,190,W-1,H-1);
    if(pn<2)return;var i,k,mn=1e9,mx=-1e9,v,y=new Array(pn*2),o=W-pn;
    for(i=0;i<pn;i++){v=pts[(ph-pn+i+W)%W];if(v<mn)mn=v;if(v>mx)mx=v;}
    var r=(mx-mn)||1,sc=(H-200)/r;
    for(i=0,k=0;i<pn;i++){y[k++]=o+i;y[k++]=H-6-(pts[(ph-pn+i+W)%W]-mn)*sc;}
    g.setColor("#0f0").drawPoly(y);
  }
  function onH(h){ev++;worn=h.worn!==false;bpm=h.bpm;conf=h.confidence;rate=h.rate||0;}
  function onR(h){pts[ph]=h.raw;ph=(ph+1)%W;if(pn<W)pn++;} /* ring: Array.shift per sample starved the sampler */
  g.reset().setBgColor(0).clear().setColor("#f44").setFont("Vector",24).setFontAlign(0,-1).drawString("Heart Rate",W/2,4);
  Bangle.on("HRM",onH);Bangle.on("HRM-raw",onR);
  if(!Bangle.setHRMPower(1,"c16hr")){Bangle.removeListener("HRM",onH);Bangle.removeListener("HRM-raw",onR);return E.showAlert("No heart rate sensor (ID != 0x23)").then(exports.show);}
  var iv=setInterval(function(){text();graph();},1000);text();
  Bangle.setUI({mode:"custom",back:exports.show,remove:function(){clearInterval(iv);Bangle.removeListener("HRM",onH);Bangle.removeListener("HRM-raw",onR);Bangle.setHRMPower(0,"c16hr");}});
}
exports.heart=heart;
exports.clock=function(){
  Bangle.setUI({mode:"clock",remove:function(){if(timer)clearTimeout(timer);timer=undefined;Bangle.removeListener("lcdPower",onLcd);Bangle.removeListener("charging",onCharge);}});
  // mode "clock": BTN1 -> Bangle.showLauncher (C16Compat points it here). Tap switches face.
  Bangle.on("touch",onTouch);
  Bangle.on("lcdPower",onLcd);
  Bangle.on("charging",onCharge); // show the charger state at once, not at the next minute
  drawClock();
};
function onLcd(on){if(on)drawClock();}
function onCharge(){drawClock();}
function onTouch(_,p){if(p&&p.y>30){face=(face+1)%faces.length;drawClock();}}
function apps(){
  try{var S=require("Storage"),h=S.hash(/\.info$/),c=S.readJSON("c16apps.json",1),L=c&&c.h===h?c.a:undefined;
  /* Cached by the hash of the .info files (changes on every install/update/removal): building the list read every
     .info and scanned every app's whole source on each open, which made the apps screen slow (user 2026-11-15). */
  if(!L){
    // Skip apps written for Jeffmer's ROCK OS: they need its global wOS and fail at once on Bangle (hardware 2026-11-15).
    L=S.list(/\.info$/).map(function(f){return S.readJSON(f,1);}).filter(function(a){var c=a&&a.src&&a.type!="widget"&&a.type!="boot"&&S.read(a.src);return c&&c.indexOf("wOS")<0;})
      .map(function(a){return {id:a.id||a.src.replace(/\.app\.js$/,""),name:a.name||a.id,type:a.type,src:a.src};});
    S.writeJSON("c16apps.json",{h:h,a:L});
  }
  return L.map(function(a){a.run=function(){load(a.src);};return a;});
  }catch(e){return [];} // missing/corrupt Storage must not break the built-in launcher
}
function settings(){
  var S=require("Storage"),s=S.readJSON("setting.json",1)||{},M=require("C16GraphicsMode"),modes=M.MODES;
  function save(){S.writeJSON("setting.json",s);}
  E.showMenu({"":{title:"Settings",back:exports.show},
    "Brightness":{value:s.brightness===undefined?1:s.brightness,min:0.1,max:1,step:0.1,onchange:function(v){s.brightness=v;Bangle.setLCDBrightness(v);save();}},
    "Screen timeout":{value:s.timeout===undefined?10:s.timeout,min:0,max:60,step:5,format:function(v){return v?v+"s":"never";},onchange:function(v){s.timeout=v;Bangle.setLCDTimeout(v);save();}},
    "Vibration":{value:Bangle.haptics.isEnabled(),onchange:function(v){Bangle.haptics.setEnabled(v);}}, // alerts: messages, calls, alarms, find
    "Touch vibration":{value:!!s.touchBuzz,onchange:function(v){s.touchBuzz=v;Bangle.haptics.setTouch(v);}}, // buzz on menu taps; off by default
    "App mode":{value:Math.max(0,modes.indexOf(M.get())),min:0,max:modes.length-1,format:function(v){return modes[v];},onchange:function(v){M.set(null,modes[v]);}},
    "Text size":{value:Math.round(M.fontScale(M.get())*100),min:80,max:140,step:10,format:function(v){return v+"%";},onchange:function(v){M.setFontScale(v/100);}},
    "Screen margin":{value:M.margin(),min:0,max:20,step:2,format:function(v){return v+"px";},onchange:function(v){M.setMargin(v);}},
    "Per-app mode":function(){
      var m={"":{title:"Per-app mode",back:settings}};
      apps().forEach(function(a){m[a.name]={value:Math.max(0,modes.indexOf(M.get(a.id))),min:0,max:modes.length-1,format:function(v){return modes[v];},onchange:function(v){M.set(a.id,modes[v]);}};});
      E.showMenu(m);
    },
    "Smooth text":{value:M.smooth(),onchange:function(v){M.setSmooth(v);}}, // vector text instead of enlarged pixel fonts
    "Corner text inset":{value:M.corner(),min:0,max:50,step:2,format:function(v){return v?v+"px":"off";},onchange:function(v){M.setCorner(v);}},
    "Per-app margin":function(){
      var m={"":{title:"Per-app margin",back:settings}};
      apps().forEach(function(a){m[a.name]={value:M.margin(a.id),min:0,max:30,step:2,format:function(v){return v+"px";},onchange:function(v){M.setMargin(v,a.id);}};});
      E.showMenu(m);
    },
    "Install sample apps":function(){var n=require("C16Apps").install();E.showAlert(n+" sample apps installed").then(exports.show);},
    /* From the Bangle.js settings app (setting.json keys are the same, so Bangle.js apps see them). */
    "Clock":function(){
      var m={"":{title:"Clock",back:settings}},cur=s.clock||"c16";
      function pick(c){s.clock=c;save();settings();}
      m[(cur=="c16"?"* ":"")+"C16 built-in"]=function(){pick("c16");};
      clocks().forEach(function(a){m[(cur==a.src?"* ":"")+a.name]=function(){pick(a.src);};});
      E.showMenu(m);
    },
    "Theme":{value:!(s.theme&&s.theme.dark===false),format:function(v){return v?"Dark":"Light";},onchange:function(v){
      s.theme=v?{fg:0xFFFF,bg:0,fg2:0xFFFF,bg2:0x0007,fgH:0xFFFF,bgH:0x02F7,dark:true}:{fg:0,bg:0xFFFF,fg2:0,bg2:0xCF7F,fgH:0,bgH:0x07FF,dark:false};
      g.setTheme(s.theme);save();}},
    "Wake on":function(){
      function o(k,d){return {value:s[k]===undefined?d:!!s[k],onchange:function(v){s[k]=v;save();if(/^wakeOn/.test(k)){var x={};x[k]=v;Bangle.setOptions(x);}}};}
      E.showMenu({"":{title:"Wake on",back:settings},"BTN1":o("wakeOnBTN1",true),"Touch":o("wakeOnTouch",true),"Twist":o("wakeOnTwist",true),"Face up":o("wakeOnFaceUp",false),"Lower to sleep":o("lowerToSleep",true)});
    },
    "Quiet mode":{value:s.quiet|0,min:0,max:2,format:function(v){return ["Off","Alarms","Silent"][v];},onchange:function(v){s.quiet=v;save();}},
    "Set time":function(){
      var d=new Date(),t={h:d.getHours(),m:d.getMinutes(),D:d.getDate(),M:d.getMonth()+1,Y:d.getFullYear()};
      function setT(){setTime(new Date(t.Y,t.M-1,t.D,t.h,t.m).getTime()/1000);}
      function f(k,mn,mx){return {value:t[k],min:mn,max:mx,wrap:true,onchange:function(v){t[k]=v;setT();}};}
      E.showMenu({"":{title:"Set time",back:settings},"Hour":f("h",0,23),"Minute":f("m",0,59),"Day":f("D",1,31),"Month":f("M",1,12),"Year":f("Y",2024,2099)});
    },
    /* Each app's own settings (*.settings.js), as the Bangle.js Settings app's "Apps" menu: e.g. the Health app's
       24/7 heart rate interval and step goal, gbmusic, Messages. */
    "App settings":function(){
      var S=require("Storage"),m={"":{title:"App settings",back:settings}};
      S.list(/\.settings\.js$/).forEach(function(f){var id=f.replace(/\.settings\.js$/,""),i=S.readJSON(id+".info",1)||{};
        m[i.name||id]=function(){try{eval(S.read(f))(function(){m[""].back();});}catch(e){E.showAlert(String(e)).then(settings);}};});
      if(Object.keys(m).length==1)m["(no app settings)"]=function(){};
      E.showMenu(m);
    },
    "Utilities":function(){
      E.showMenu({"":{title:"Utilities",back:settings},
        "Compact Storage":function(){E.showMessage("Compacting...");require("Storage").compact();settings();},
        "Reset settings":function(){E.showPrompt("Reset all settings?").then(function(ok){if(ok){require("Storage").erase("setting.json");require("Storage").erase("c16.graphics.json");}load();});},
        "Last error":function(){var L=require("Storage").readJSON("c16err.json",1)||[],e=L[L.length-1];
          E.showAlert(e?"NRF ERROR 0x"+e.code.toString(16)+"\n"+(e.file||"?").split("/").pop()+":"+e.line+"\n"+new Date(e.t*1000).toString().substr(0,21)+"\n("+L.length+" logged)":"No errors logged","Last error").then(settings);},
        "Reboot to DFU":function(){E.showPrompt("Reboot into the bootloader (DfuTarg) to install firmware?").then(function(ok){if(ok&&global.dfu)global.dfu();else settings();});},
        "Battery":function(){E.showAlert(E.getBattery()+"%  "+(7*analogRead(D30)).toFixed(2)+"V"+(Bangle.isCharging()?" charging":""),"Battery").then(settings);}
      });
    }
  });
}
exports.show=function(){
  if(timer){clearTimeout(timer);timer=undefined;}
  Bangle.removeListener("touch",onTouch);
  var menu={"":{title:"C16 Open",back:function(){load();}}};
  menu["Clock"]=function(){load();};
  apps().forEach(function(a){menu[a.name]=a.run;});
  menu["Heart Rate"]=heart;
  menu["Hardware Test"]=function(){require("C16HWTest").show();};
  menu["Settings"]=settings;
  menu["About"]=function(){
    var m=process.memory(false),b={};try{b=require("C16Build");}catch(e){}
    E.showAlert("Espruino "+process.version+"\n"+process.env.BOARD+"\ncommit "+(b.commit||"?").substr(0,8)+"\nRAM "+m.usage+"/"+m.total+" vars\nStorage free "+Math.round(require("Storage").getFree()/1024)+"KB","About").then(function(){exports.show();});
  };
  E.showMenu(menu);
};
exports.apps=apps; // after the declaration: Espruino does not hoist it here
