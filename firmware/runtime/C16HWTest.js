/* C16 Hardware Test: every screen shows live readings or an explicit error/unavailable status.
 * Exit any test with BTN1 (or the back gesture); holding BTN1 >1.5s always reloads (native). */
var W=240,H=280,T=[];   // T: cleanups for the current screen
function clean(){T.forEach(function(f){try{f();}catch(e){}});T=[];}
function every(f,ms){var i=setInterval(f,ms);T.push(function(){clearInterval(i);});f();}
function on(o,ev,f){o.on(ev,f);T.push(function(){o.removeListener(ev,f);});}
function safe(f){try{return f();}catch(e){return "ERR "+e.message;}}
function hex(n){return n===undefined||n===null?"-":"0x"+("0"+(n&255).toString(16)).slice(-2);}
function head(t){g.reset().setBgColor(0).clear().setColor("#0cf").setFont("Vector",22).setFontAlign(0,-1).drawString(t,W/2,4);g.setColor("#444").drawLine(0,30,W,30);g.reset().setBgColor(0);}
function lines(rows,y){g.setFont("6x15").setFontAlign(-1,-1);rows.forEach(function(r){g.setColor("#999").clearRect(0,y,W-1,y+17).drawString(r[0],6,y).setColor("#fff").setFontAlign(1,-1).drawString(String(r[1]),W-6,y).setFontAlign(-1,-1);y+=19;});}
function screen(title,draw,ui){
  clean();head(title);
  var o={mode:"custom",back:exports.show,remove:clean};for(var k in ui)o[k]=ui[k];
  Bangle.setUI(o);draw();
}
var IMG={width:16,height:16,bpp:2,transparent:0,palette:new Uint16Array([0,0xF800,0x07E0,0xFFFF]),
  buffer:atob("AAAAABVVVVQVVVVUFqqqlBaqqpQWv/6UFr/+lBa//pQWv/6UFr/+lBa//pQWqqqUFqqqlBVVVVQVVVVUAAAAAA==")};

var TESTS=[
 ["Display & colours",function(){screen("Display",function(){
   var i,c=["#f00","#0f0","#00f","#fff","#000","#ff0","#0ff","#f0f"];
   for(i=0;i<8;i++)g.setColor(c[i]).fillRect(i*30,34,i*30+29,64);
   for(i=0;i<240;i++){g.setColor(i/239,0,0).drawLine(i,68,i,78);g.setColor(0,i/239,0).drawLine(i,80,i,90);g.setColor(0,0,i/239).drawLine(i,92,i,102);g.setColor(i/239,i/239,i/239).drawLine(i,104,i,114);}
   for(i=0;i<240;i++){var h=i/240*6,f=h%1,s=[[1,f,0],[1-f,1,0],[0,1,f],[0,1-f,1],[f,0,1],[1,0,1-f]][h|0];g.setColor(s[0],s[1],s[2]).drawLine(i,116,i,130);}
   g.setColor("#fff").setFont("4x6").drawString("4x6 font",4,136).setFont("6x8").drawString("6x8 font",60,136).setFont("6x8",2).drawString("6x8:2",130,134);
   g.setFont("12x20").drawString("12x20",4,148).setFont("Vector",28).drawString("Vector",100,146);
   g.setColor("#f80").drawRect(4,182,64,232).setColor("#0f8").fillCircle(100,207,24).setColor("#08f").drawCircle(150,207,24);
   g.setColor("#ff0").drawLine(180,182,236,232).drawLine(180,232,236,182);
   g.drawImage(IMG,4,240,{scale:2});
   var n=0;every(function(){g.setColor("#000").fillRect(60,240,236,276).setColor("#0f0").setFont("Vector",30).setFontAlign(0,0).drawString("frame "+(n++),150,258).setFontAlign(-1,-1);},200);
 });}],
 ["Graphics & fonts",function(){screen("Graphics",function(){
   g.setColor("#fff").setFont("6x15").drawString("6x15 Grüße äöü ©",4,34).setFont("14").drawString("Font 14",4,52).setFont("17").drawString("Font 17",110,50);
   g.setFont("22").drawString("Font 22",4,70).setFont("28").drawString("28",150,66);
   for(var i=0;i<12;i++)g.setColor(i&1?"#048":"#024").fillRect(i*20,100,i*20+19,160);
   g.drawImage(IMG,10,110,{scale:3});g.setFont("6x8").setColor("#fff").drawString("transparent",4,162);
   var b=Graphics.createArrayBuffer(40,40,16,{msb:true});b.setColor("#f0f").fillCircle(20,20,18).setColor("#fff").setFont("6x8").setFontAlign(0,0).drawString("buf",20,20);
   g.drawImage(b,80,110).drawImage(b.asImage(),125,110,{scale:1.25});g.drawString("offscreen 16bpp",80,162);
   var a=0;every(function(){g.setColor("#000").fillRect(180,100,239,160);g.drawImage(IMG,210,130,{rotate:a,scale:2});a+=0.3;},150);
   g.setColor("#fff").setFont("Vector",18).setFontAlign(0,-1).drawString("rotate + scale ->",120,180);
   var m=safe(function(){return require("C16GraphicsMode").get("x");});
   lines([["Bangle app mode",m],["Modes","native orig enh adapt"]],205);
 });}],
 ["Touch",function(){var n=0,last="-",xy="-";screen("Touch",function(){
   function show(){lines([["Events",n],["Last",last],["X,Y",xy]],34);}
   show();
   on(Bangle,"drag",function(e){if(e.b){g.setColor("#0f0").fillCircle(e.x,e.y,3);}xy=e.x+","+e.y;n++;show();});
 },{touch:function(b,e){n++;last="tap "+(b==1?"L":"R");xy=e.x+","+e.y;g.setColor("#f00").fillCircle(e.x,e.y,6);},
    swipe:function(x,y){n++;last="swipe "+(x>0?"right":x<0?"left":y>0?"down":"up");}});}],
 ["Buttons",function(){var c1=0,c2=0;clean();head("Buttons");
   g.setColor("#999").setFont("6x8",2).setFontAlign(0,-1).drawString("Tap screen to exit",W/2,250);
   function show(){lines([["BTN1 (D26) presses",c1],["BTN1 now",digitalRead(BTN1)?"DOWN":"up"],["BTN2 (D46) presses",c2],["BTN2 now",typeof BTN2!="undefined"?(digitalRead(BTN2)?"DOWN":"up"):"n/a"]],40);}
   every(show,100);
   if(typeof BTN2!="undefined"){var w=setWatch(function(){c2++;Bangle.buzz(30);},BTN2,{repeat:true,edge:"rising",debounce:20});T.push(function(){clearWatch(w);});}
   Bangle.setUI({mode:"custom",btn:function(){c1++;Bangle.buzz(30);},touch:exports.show,remove:clean});}],
 ["Accelerometer",function(){var n=0;screen("Accelerometer",function(){
   var id=safe(function(){return hex(Bangle.accelRd(0x0F));});
   lines([["WHO_AM_I (0x0F)",id+" (SC7A20=0x11)"]],34);
   on(Bangle,"accel",function(a){n++;if(n%3)return;lines([["x",a.x.toFixed(3)],["y",a.y.toFixed(3)],["z",a.z.toFixed(3)],["mag",a.mag.toFixed(3)],["diff",a.diff.toFixed(3)],["samples",n]],60);});
   every(function(){if(!n)lines([["accel events","none yet"]],60);},2000);
 });}],
 ["Steps",function(){var s=0;screen("Step counter",function(){
   on(Bangle,"step",function(){s++;});
   every(function(){lines([["Steps today",safe(function(){return Bangle.getHealthStatus("day").steps;})],["Step count",safe(function(){return Bangle.getStepCount();})],["Step events here",s]],40);},500);
   g.setColor("#999").setFont("6x8",2).setFontAlign(0,-1).drawString("Walk ~20 steps",W/2,200);
 });}],
 ["Vibration",function(){var r="-";screen("Vibration",function(){
   function show(){lines([["Last result",r],["Motor","D6 active-low, D7=1"]],40);g.setColor("#fff").setFont("Vector",22).setFontAlign(0,0).drawString("Tap to buzz 300ms",W/2,180).setFontAlign(-1,-1);}
   show();
 },{touch:function(){r="running";Bangle.buzz(300).then(function(v){r=JSON.stringify(v)||"ok";lines([["Last result",r]],40);});lines([["Last result",r]],40);}});}],
 ["Battery & charging",function(){var ch=0;screen("Battery",function(){
   on(Bangle,"charging",function(){ch++;});
   every(function(){var b=safe(function(){return require("C16Battery").read();});
     if(typeof b=="string")return lines([["Error",b]],40);
     lines([["Percent (E.getBattery)",b.percent+"%"],["Charging (D8)",b.charging?"YES":"no"],["Charge events",ch],["Battery V",b.volts===null?"invalid":b.volts.toFixed(3)],["ADC raw (D30)",b.raw===null?"invalid":b.raw.toFixed(5)],["VDD",b.vdd===null?"-":b.vdd.toFixed(3)],["Pin V",b.pinVolts===null?"-":b.pinVolts.toFixed(3)],["batFullVoltage",b.batFullVoltage.toFixed(4)+(b.calibrated?"":" dflt")]],40);},1000);
 });}],
 ["Storage",function(){screen("Storage",function(){
   var S=require("Storage"),r=[];
   r.push(["Free",safe(function(){return Math.round(S.getFree()/1024)+" KB";})]);
   r.push(["Files",safe(function(){return S.list().length;})]);
   r.push(["Write/read 1KB",safe(function(){var d="";for(var i=0;i<1024;i++)d+=String.fromCharCode(i*7&255);S.write("c16hwtest.tmp",d);var ok=S.read("c16hwtest.tmp")===d;S.erase("c16hwtest.tmp");return ok&&!S.read("c16hwtest.tmp")?"PASS":"FAIL";})]);
   r.push(["JSON",safe(function(){S.writeJSON("c16hwtest.json",{a:[1,2,3]});var ok=S.readJSON("c16hwtest.json").a[2]===3;S.erase("c16hwtest.json");return ok?"PASS":"FAIL";})]);
   var st=safe(function(){return S.getStats();});if(typeof st=="object"){r.push(["Used",Math.round(st.fileBytes/1024)+" KB"]);r.push(["Trash",Math.round(st.trashBytes/1024)+" KB"]);}
   lines(r,40);
 });}],
 ["Bluetooth",function(){var c=0;screen("Bluetooth",function(){
   on(NRF,"connect",function(){c++;});
   every(function(){var s=safe(function(){return NRF.getSecurityStatus();});lines([["Address",safe(function(){return NRF.getAddress();}).substr(0,17)],["Connected",s.connected?"YES":"no"],["Connections here",c],["Name","C16 Open "+NRF.getAddress().substr(12,5).replace(":","")]],40);},1000);
 });}],
 ["JavaScript runtime",function(){screen("Runtime",function(){
   var m=process.memory(false),t=getTime(),i,x=0;for(i=0;i<5000;i++)x+=i;t=Math.round((getTime()-t)*1000);
   lines([["Espruino",process.version],["Board",process.env.BOARD],["RAM vars",m.usage+"/"+m.total],["5000-loop",t+" ms"],["Temp (die)",safe(function(){return E.getTemperature().toFixed(1)+" C";})],["VDD",safe(function(){return E.getAnalogVRef().toFixed(3);})],["Boot",(global.C16BOOT||[]).join(" ").substr(0,26)]],40);
 });}],
 ["Application launch",function appLaunch(){
   var S=require("Storage"),m={"":{title:"Apps",back:exports.show}};
   S.list(/\.info$/).forEach(function(f){var a=S.readJSON(f,1);if(a&&a.src&&S.read(a.src))m[a.name||a.id]=function(){load(a.src);};});
   m["Install sample apps"]=function(){var n=require("C16Apps").install();E.showAlert(n+" apps installed","Apps").then(appLaunch);};
   clean();E.showMenu(m);}],
 ["Firmware info",function(){screen("Firmware",function(){
   var b=safe(function(){return require("C16Build");});
   lines([["Espruino",process.version],["C16 commit",(b.commit||"?").substr(0,10)],["Built",(b.date||"?").substr(0,16)],["Upstream",(b.upstream||"?").substr(0,10)],["Display","RGB565 direct"],["Vars",process.memory(false).total]],40);
 });}],
 ["Sensor identification",function(){screen("Sensor IDs",function(){
   lines([["Accel 0x18 WHO_AM_I",safe(function(){return hex(Bangle.accelRd(0x0F));})],["Touch 0x15 chip 0xA7",safe(function(){return hex(Bangle.touchRd(0xA7));})],["Touch fw 0xA9",safe(function(){return hex(Bangle.touchRd(0xA9));})],["HR 0x44","not probed"]],40);
   g.setColor("#999").setFont("6x8").drawString("HR sensor (HRS3603?) is unverified; it is not",6,140).drawString("accessed until a read-only probe is approved.",6,152);
 });}]
];
exports.show=function(){
  clean();
  var m={"":{title:"C16 Hardware Test",back:function(){load();}}};
  TESTS.forEach(function(t,i){m[(i+1)+". "+t[0]]=t[1];});
  E.showMenu(m);
};
