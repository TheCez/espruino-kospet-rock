/* Five small Bangle.js-API sample apps, installed into Storage through the normal app mechanism
 * (Storage.write + .info, started with load()). Written for C16 Open; Bangle.js 2 API only.
 * They are Bangle-style apps (176x176), so they run through the C16Smart render mode. */
var A={
 c16digi:["Sample Clock","clock",
  'Bangle.loadWidgets();function d(){var t=new Date();g.reset().clearRect(Bangle.appRect);g.setFont("Vector",48).setFontAlign(0,0).drawString(("0"+t.getHours()).substr(-2)+":"+("0"+t.getMinutes()).substr(-2),88,100);g.setFont("6x8",2).drawString(require("locale").date(t,1),88,140);}d();var iv=setInterval(d,60000);Bangle.setUI({mode:"clock",remove:function(){clearInterval(iv);}});Bangle.drawWidgets();'],
 c16gfx:["Sample Graphic Face","clock",
  'var R=70;function d(){var t=new Date(),i,a;g.reset().setBgColor(0).clear();for(i=0;i<60;i++){a=i*Math.PI/30;g.setColor(i%5?"#444":"#0cf").fillCircle(88+Math.sin(a)*R,98-Math.cos(a)*R,i%5?1:3);}function h(a,l,c){g.setColor(c).fillPoly(g.transformVertices([-3,0,0,-l,3,0],{x:88,y:98,rotate:a}));}h((t.getHours()%12+t.getMinutes()/60)*Math.PI/6,40,"#fff");h(t.getMinutes()*Math.PI/30,60,"#f80");h(t.getSeconds()*Math.PI/30,65,"#f00");g.setColor("#fff").fillCircle(88,98,4);}d();var iv=setInterval(d,1000);Bangle.setUI({mode:"clock",remove:function(){clearInterval(iv);}});'],
 c16paint:["Sample Touch Paint","app",
  'var c=0,C=["#f00","#0f0","#00f","#ff0","#fff"];g.reset().clear();g.setFont("6x8").drawString("Drag to paint, tap top bar = colour",2,2);Bangle.on("drag",function(e){if(e.b&&e.y>12)g.setColor(C[c]).fillCircle(e.x,e.y,4);});Bangle.setUI({mode:"custom",back:load,touch:function(b,e){if(e.y<12){c=(c+1)%C.length;g.setColor(C[c]).fillRect(0,0,175,10);}}});'],
 c16count:["Sample Storage Counter","app",
  'var S=require("Storage"),d=S.readJSON("c16count.json",1)||{n:0};function s(){g.reset().clearRect(0,24,175,175).setFont("Vector",40).setFontAlign(0,0).drawString(d.n,88,90).setFont("6x8").drawString("tap +1, persists in Storage",88,140);}s();Bangle.setUI({mode:"custom",back:load,touch:function(){d.n++;S.writeJSON("c16count.json",d);s();}});'],
 c16level:["Sample Level","app",
  'var n=0;function a(v){n++;g.reset().clearRect(0,24,175,175).drawCircle(88,100,60).drawLine(28,100,148,100).drawLine(88,40,88,160);g.setColor("#0f0").fillCircle(88+v.x*60,100+v.y*60,8);g.setColor(-1).setFont("6x8").drawString("x "+v.x.toFixed(2)+" y "+v.y.toFixed(2)+" #"+n,4,166);}Bangle.on("accel",a);var t=setTimeout(function(){if(!n)g.reset().setFont("6x8",2).drawString("no accel events",10,80);},2000);Bangle.setUI({mode:"custom",back:load,remove:function(){Bangle.removeListener("accel",a);clearTimeout(t);}});']
};
exports.install=function(){
  var S=require("Storage"),n=0;
  for(var id in A){S.write(id+".app.js",A[id][2]);S.writeJSON(id+".info",{id:id,name:A[id][0],type:A[id][1],src:id+".app.js",c16sample:true});n++;}
  return n;
};
