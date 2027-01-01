// The native driver (Bangle.c16hrs/c16hrsRead, tests/hrs-native.test.js) is faked: one batch of 16 samples per read,
// worn from the 2nd, an estimate per second from the 8th. Set hrsF.worn=false to take the watch off.
const fakeNative = "global.hrsF={on:0,n:0,worn:true,away:false,moved:false,off:0,bpm:75,log:[]};" +
  "Bangle.c16hrs=function(on,away){hrsF.log.push(on?1:away?2:0);hrsF.on=on;hrsF.moved=false;if(on){hrsF.n=hrsF.off=0;hrsF.away=false;}else if(away)hrsF.away=true;return !!on;};" +
  "Bangle.c16hrsRead=function(){var F=hrsF,r=new Int32Array(F.on?16:0),i;if(F.on)F.n++;for(i=0;i<r.length;i++)r[i]=100000+i;" +
  "var w=!!F.on&&F.worn&&F.n>1;F.off=F.worn?0:F.off+1;return {raw:r,fresh:w&&F.n>=8,bpm:w&&F.n>=8?F.bpm:0,confidence:70,rate:16,worn:w,off:F.off,away:F.away,moved:F.moved,mode:1};};";
export const fakeHrs = (id = 0x23) => `global.hrsW=[];Bangle.c16i2cWr=function(a,r,v){if(a==0x44)hrsW.push([r,v]);};` +
  `Bangle.c16i2cRd=function(a,r,c){return c?new Uint8Array(c):a==0x44&&r==0?${id}:0;};` + fakeNative;
