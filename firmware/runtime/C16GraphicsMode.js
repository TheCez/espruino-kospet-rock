/* Per-app render mode for Bangle.js apps on the 240x280 panel (C16Smart). "native" = no mapping
 * (C16 apps / built-in UI). Default "enhanced". Stored in c16.graphics.json. */
var MODES=["native","original","enhanced","adaptive","stretch"];
var C; /* one read per load: get/has/fontScale/margin/corner each read the file at every app start */
function cfg(){return C||(C=require("Storage").readJSON("c16.graphics.json",1)||{});}
exports.MODES=MODES;
exports.get=function(id){var s=cfg(),m=id&&s.apps&&s.apps[id]||s["default"]||"enhanced";return MODES.indexOf(m)>=0?m:"enhanced";};
exports.set=function(id,mode){if(MODES.indexOf(mode)<0)throw new Error("Invalid render mode");var s=cfg();if(id){s.apps=s.apps||{};s.apps[id]=mode;}else s["default"]=mode;require("Storage").writeJSON("c16.graphics.json",s);C=s;return mode;};
/* App text size (C16Smart font scale factor). Default 1, or 1.1 in adaptive mode, where positions stretch to the
 * taller 240x280 screen while sizes follow the width, so text looked small (hardware 2026-11-15). */
exports.fontScale=function(mode){var s=cfg();return s.fontScale||(mode=="adaptive"?1.1:1);};
exports.setFontScale=function(v){var s=cfg();s.fontScale=v;require("Storage").writeJSON("c16.graphics.json",s);C=s;return v;};
exports.has=function(id){var s=cfg();return !!(s.apps&&s.apps[id]);};
/* Screen margin (px) around Bangle.js app canvases: the bezel and cut corners hide the panel edge. Default 8. */
/* Per-app margin (id given): faces drawing to their edges lost text under the cut corners, e.g. Mountain Pass's
 * date bottom-left (hardware 2026-11-15); they get more inset without shrinking every other app. */
exports.margin=function(id){var s=cfg(),a=id&&s.appMargin&&s.appMargin[id];return a!==undefined&&a!==null?a:(s.margin!==undefined?s.margin:8);};
exports.setMargin=function(v,id){var s=cfg();if(id){s.appMargin=s.appMargin||{};s.appMargin[id]=v;}else s.margin=v;require("Storage").writeJSON("c16.graphics.json",s);C=s;return v;};
/* Cut-corner size (px) that text is kept out of (C16Smart cornerText); 0 turns it off. Default 40: with 28 the
 * Mountain Pass date (x 12 px, 15 px above the bottom) moved half a pixel and stayed hidden (hardware 2026-11-15). */
/* Smooth text (C16Smart): built-in bitmap fonts drawn as vector text at panel resolution. Default on. */
exports.smooth=function(){return cfg().smooth!==false;};
exports.setSmooth=function(v){var s=cfg();s.smooth=!!v;require("Storage").writeJSON("c16.graphics.json",s);C=s;return !!v;};
exports.corner=function(){var s=cfg();return s.corner!==undefined?s.corner:40;};
exports.setCorner=function(v){var s=cfg();s.corner=v;require("Storage").writeJSON("c16.graphics.json",s);C=s;return v;};
