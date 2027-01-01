/* C16 battery diagnostics and calibration. The percentage shown everywhere comes from the
 * native E.getBattery() (upstream Bangle curve, 8-sample average + smoothing, patch 0002);
 * this module never computes a second percentage.
 * Measurement: analogRead(D30) is ratiometric to VDD (SAADC gain 1/4, ref VDD/4).
 * Scale: Vbat = 4.2*raw/batFullVoltage; default 0.6 == the Jeffmer/eucWatch factor 7.0.
 * The divider ratio and VDD are not documented: calibrate with one multimeter reading. */
var PIN=D30,DEFAULT_FULL=0.6;
function settings(){return require("Storage").readJSON("setting.json",1)||{};}
function sample(n){var a=0,i,r;n=n||8;for(i=0;i<n;i++){r=analogRead(PIN);if(!isFinite(r)||r<0||r>1)return NaN;a+=r;}return a/n;}
exports.read=function(){
  var full=settings().batFullVoltage||DEFAULT_FULL,raw=sample(8),vdd=E.getAnalogVRef(),ok=isFinite(raw)&&raw>0;
  return {raw:ok?raw:null,vdd:vdd,pinVolts:ok?raw*vdd:null,volts:ok?4.2*raw/full:null,percent:E.getBattery(),
    charging:Bangle.isCharging(),batFullVoltage:full,calibrated:full!==DEFAULT_FULL,valid:ok};
};
/** measuredVolts: battery voltage from a multimeter, ideally off-charger and at rest.
 *  Applies after the next load()/reboot (the firmware reads setting.json at init). */
exports.calibrate=function(measuredVolts){
  if(!(measuredVolts>=3.0&&measuredVolts<=4.4))throw new Error("Measured battery voltage must be 3.0-4.4V");
  var raw=sample(16);if(!(raw>0))throw new Error("Invalid ADC reading");
  var full=4.2*raw/measuredVolts;
  if(!(full>0.3&&full<0.9))throw new Error("Calibration out of plausible range: "+full.toFixed(3));
  var s=settings();s.batFullVoltage=full;require("Storage").writeJSON("setting.json",s);return full;
};
/** Diagnostic screen; any button returns via load(). */
exports.show=function(){
  var iv;
  function draw(){var r=exports.read(),y=34,W=g.getWidth();
    g.reset().clearRect(0,24,W-1,g.getHeight()-1).setFont("Vector",22).setFontAlign(0,-1).drawString("Battery",W/2,y);
    g.setFont("6x8",2).setFontAlign(-1,-1);y+=32;
    [["Percent",r.percent+"%"],["Charging",r.charging?"yes":"no"],["Battery",r.volts===null?"invalid":r.volts.toFixed(3)+" V"],
     ["ADC raw",r.raw===null?"invalid":r.raw.toFixed(5)],["VDD",r.vdd.toFixed(3)+" V"],["Pin",r.pinVolts===null?"-":r.pinVolts.toFixed(3)+" V"],
     ["Full cal",r.batFullVoltage.toFixed(4)+(r.calibrated?"":" (default)")]].forEach(function(l){g.drawString(l[0],8,y).setFontAlign(1,-1).drawString(l[1],W-8,y).setFontAlign(-1,-1);y+=24;});}
  draw();iv=setInterval(draw,1000);
  Bangle.setUI({mode:"custom",btn:function(){clearInterval(iv);load();},remove:function(){clearInterval(iv);}});
};
