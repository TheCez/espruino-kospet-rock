/* C16 Smart graphics: run Bangle.js 2 apps (176x176 virtual) on the C16 240x280 panel.
 * original: app draws into a real 176x176 Graphics; modified areas are blitted (scaled) to phys.
 * enhanced: g facade forwards to the native-resolution Graphics with coordinates, font sizes and
 *           image scale mapped; metrics are reported back in virtual units.
 * adaptive: as enhanced but positions stretch to the full 240x280 (sizes stay uniform, so glyphs,
 *           circles and images never distort). Only for apps marked adaptive-safe.
 * Upstream Graphics does all rasterising; this module only maps coordinates. */
var VW=176,VH=176;
// m = screen margin in px: the Rock's bezel and cut corners hide the panel's outer pixels, where Bangle.js 2 apps
// put text (hardware 2026-11-15). The app canvas is mapped inside it.
exports.geometry=function(mode,safe,W,H,m){
  m=m||0;W-=2*m;H-=2*m;
  var s=Math.min(W/VW,H/VH);
  if(mode=="adaptive"&&safe)return {sx:W/VW,sy:H/VH,s:s,ox:m,oy:m};
  if(mode=="stretch")return {sx:W/VW,sy:H/VH,s:s,ox:m,oy:m};
  return {sx:s,sy:s,s:s,ox:m+(W-VW*s)/2,oy:m+(H-VH*s)/2};
};
/* Screen buffers are picked before the app's own code runs, so leave it room: Sonic Clock (many sprite frames and a
 * 384-px landscape) ran out of memory with a 67 KB buffer and only 2500 blocks kept free (hardware 2026-11-15). */
var RESERVE=6000;
function pickBuffer(w,h,bpps){
  var m=process.memory(false),bs=m.blocksize||14,B;
  bpps.some(function(bpp){
    if(m.free-(w*h*bpp/8)/bs<RESERVE)return false;
    try{B=Graphics.createArrayBuffer(w,h,bpp,{msb:true});}catch(e){B=undefined;}
    return !!B;
  });
  return B;
}
exports.pickBuffer=pickBuffer;
/* Bangle.js 2 apps give colours as RGB565 numbers (its g is 16bpp): mtnclock's sun is 0xFD20. In an 8/4bpp buffer a
 * number is a palette index, so such colours came out arbitrary (lime moon, hardware 2026-11-15). Read single numbers
 * as RGB565, and apply the (RGB565) theme the same way on reset(). Strings and r,g,b calls pass through. */
/* setTheme converts colours with the Graphics it is called on, but the theme is global: called on an 8/4bpp buffer
 * it stored palette indices, which reset() then read as RGB565 (Sonic's blue widget bar came out black, hardware
 * 2026-11-15). The buffers' setTheme goes through the 16bpp panel P so the theme stays RGB565 as on Bangle.js 2. */
function rgb565(G,P){
  var sc=G.setColor,sb=G.setBgColor,rs=G.reset;
  if(P&&P.setTheme)G.setTheme=function(t){P.setTheme(t);var th=G.theme;G.setColor(th.fg);G.setBgColor(th.bg);return G;};
  function cv(f){return function(c){
    if(arguments.length==1&&typeof c=="number")return f.call(G,((c>>11)&31)/31,((c>>5)&63)/63,(c&31)/31);
    return f.apply(G,arguments);};}
  G.setColor=cv(sc);G.setBgColor=cv(sb);
  G.reset=function(){rs.apply(G,arguments);var t=G.theme;if(t){G.setColor(t.fg);G.setBgColor(t.bg);}return G;}; // keeps reset("widget")
  G.reset();
  return G;
}
/** RGB565 palette of an n-bpp ArrayBuffer Graphics (as drawImage maps it onto the 16bpp panel). */
function palette(bpp){ // one drawImage of all n entries (one per entry cost ~256 JS round trips at every app load)
  var n=1<<bpp,t=Graphics.createArrayBuffer(n,1,bpp,{msb:true}),t16=Graphics.createArrayBuffer(n,1,16),i;
  for(i=0;i<n;i++)t.setPixel(i,0,i);
  t16.drawImage(t,0,0);
  var pal=new Uint16Array(n);for(i=0;i<n;i++)pal[i]=t16.getPixel(i,0);
  return pal;
}
/** Native scaled copy to the real panel (lcd_spi_unbuf.blit, C16 firmware); false where unavailable (host, buffers). */
function nativeBlit(P,buf,bpp,pal,m,w,h,dx,dy,dw,dh){
  if(typeof lcd_spi_unbuf=="undefined"||!lcd_spi_unbuf.blit||P.buffer)return false;
  return lcd_spi_unbuf.blit(buf,{w:w,h:h,bpp:bpp,pal:pal,x1:m.x1,y1:m.y1,x2:m.x2,y2:m.y2,dx:Math.round(dx),dy:Math.round(dy),dw:Math.round(dw),dh:Math.round(dh)});
}
/* Bangle.setLCDOverlay for the Rock (upstream: Bangle.js 2 memory LCD only). One overlay (as upstream: {id, remove}),
 * in app coordinates, drawn on the panel after every frame a surface sends; removing it re-sends that rectangle from
 * the app's buffer (c16reblit), or asks the app to redraw on an unbuffered surface. Cleared with the module at load(). */
var OV;
function ovDraw(P,G){if(OV)try{P.drawImage(OV.i,Math.round(G.ox+OV.x*G.sx),Math.round(G.oy+OV.y*G.sy),G.s!=1?{scale:G.s}:undefined);}catch(e){}}
function ovSize(P,i){if(i&&i.getWidth)return {w:i.getWidth(),h:i.getHeight()};var m=P.imageMetrics(i);return {w:m.width,h:m.height};}
function ovRestore(S,P,o){if(!o)return;var z=ovSize(P,o.i),r={x1:o.x,y1:o.y,x2:o.x+z.w-1,y2:o.y+z.h-1};
  if(S&&S.c16reblit)S.c16reblit(r);else if(Bangle.uiRedraw)try{Bangle.uiRedraw();}catch(e){}}
exports.setOverlay=function(S,P,img,x,y,o){
  if(x&&typeof x=="object"){o=x;x=0;y=0;}
  o=o||{};
  var G=(S&&S.c16geom)||{ox:0,oy:0,sx:1,sy:1,s:1},old=OV;
  if(!img){if(!old||(o.id!==undefined&&old.id!==o.id))return;OV=undefined;if(old.rm)try{old.rm();}catch(e){}ovRestore(S,P,old);return;}
  if(old&&old.rm&&old.rm!==o.remove)try{old.rm();}catch(e){}
  OV={i:img,x:x|0,y:y|0,id:o.id,rm:o.remove};
  if(old&&(old.x!=OV.x||old.y!=OV.y||old.i!==img))ovRestore(S,P,old);
  ovDraw(P,G);
};
/* Screenshots (g.dump(), used by Gadgetbridge and the Web IDE): Espruino writes 8bpp canvases as a BMP with no colour
 * table, which viewers show black (hardware 2026-11-15, Gadgetbridge screenshot of Mountain Pass). Write a standard
 * BMP (40-byte header + the canvas palette, bottom-up rows), streamed as base64 so it needs no 42 KB string. */
function bmpDump(buf,w,h,bpp,pal){
  var n=1<<bpp,rs=w*bpp/8,off=54+4*n,size=off+rs*h,H=new Uint8Array(off),i,c,D=global[E.getConsole&&E.getConsole()]||Bluetooth;
  function u32(o,v){H[o]=v&255;H[o+1]=(v>>8)&255;H[o+2]=(v>>16)&255;H[o+3]=(v>>24)&255;}
  H[0]=66;H[1]=77;u32(2,size);u32(10,off);u32(14,40);u32(18,w);u32(22,h);H[26]=1;H[28]=bpp;u32(34,rs*h);u32(46,n);
  for(i=0;i<n;i++){c=pal[i];H[54+i*4]=(c&31)<<3;H[55+i*4]=((c>>5)&63)<<2;H[56+i*4]=(c>>11)<<3;}
  var q=E.toString(H),k=510; // any multiple of 3 keeps the base64 pieces seamless
  D.write("data:image/bmp;base64,");
  function out(str){while(str.length>=k){D.write(btoa(str.substr(0,k)));str=str.substr(k);}return str;}
  q=out(q);
  for(var r=h-1;r>=0;r--){q=out(q+E.toString(new Uint8Array(buf.buffer||buf,r*rs,rs)));}
  if(q.length)D.write(btoa(q));
  D.write("\n");
}
/* Bangle.js 2 memory-LCD buffer for apps whose compiled C writes Bangle.getOptions().lcdBufferPtr directly
 * (Synthwave, Warp Drive). The Rock's panel has no such buffer: emulate one with the same layout (176 rows of 68
 * bytes, 3 bits per pixel, pointer 2 bytes in as &lcdBuffer[ROWHEADER]) and copy it to the panel natively, scaled by
 * the app's canvas geometry, after each frame function. The app's own g text and widgets are drawn after that and
 * land on top, as in the shared buffer on Bangle.js 2 (Synthwave draws its time with a solid background). */
var LCDAPPS={"synthwave.app.js":"tick","warpdrive.app.js":"render"},LB,PAL3=new Uint16Array([0,0xF800,0x07E0,0xFFE0,0x001F,0xF81F,0x07FF,0xFFFF]);
exports.lcdPtr=function(){return LB?E.getAddressOf(LB,true)+2:0;};
/* One-pass composite (patch 0005 blit overlay): on Bangle.js 2 the C scene and the app's g share one screen buffer
 * and are sent once. Copying the scene, then the canvas, made the clock flicker every frame (hardware 2026-11-16).
 * Before each frame the app's canvas is cleared to index 255 (8bpp: never chosen by setColor, indices 216-255 repeat
 * colours), the C code draws the scene, the app draws its text/widgets into the canvas, then one native blit sends
 * the scene with the canvas on top wherever it is not 255. 4bpp canvases have no free index: two copies as before. */
var SCENE=0,SDIRTY=0;
function scene(S,changed){
  var c=S&&S.c16canvas;if(!SCENE||!LB||!c||c.bpp!=8)return false;
  if(!changed&&!SDIRTY)return true;SDIRTY=0;
  var G=S.c16geom;
  lcd_spi_unbuf.blit(new Uint8Array(LB.buffer,2),{w:176,h:176,bpp:3,stride:68,pal:PAL3,x1:0,y1:0,x2:175,y2:175,
    dx:Math.round(G.ox),dy:Math.round(G.oy),dw:Math.round(176*G.sx),dh:Math.round(176*G.sy),
    ovl:new Uint8Array(c.buf),ovlW:c.w,ovlH:c.h,ovlDst:c.dst,ovlPal:c.pal,ovlT:255});
  return true;
}
exports.lcdWrap=function(k,o){var fr=LCDAPPS[k],f=fr&&o[fr];if(!f)return o;
  if(!LB)try{LB=new Uint8Array(E.toArrayBuffer(E.toFlatString(new Uint8Array(68*178+4))));}catch(e){return o;} // contiguous: C writes by address
  if(!E.getAddressOf(LB,true)){LB=undefined;return o;} // not flat: the app reports "Not enough memory" itself
  o[fr]=function(){var S=global.g,c=S&&S.c16canvas,one=typeof lcd_spi_unbuf!="undefined"&&c&&c.bpp==8;
    if(one){var u=new Uint8Array(c.buf);if(!(lcd_spi_unbuf.memset&&lcd_spi_unbuf.memset(u,255)))u.fill(255);SCENE=1;SDIRTY=1;if(S.c16dropText)S.c16dropText();} // native memset: fill() iterated per element
    var r=f.apply(o,arguments);
    if(one){if(!S.c16q){S.c16q=1;setTimeout(function(){S.c16q=0;S.flip();},0);}}else lcdBlit();
    return r;};return o;};
function lcdBlit(){
  if(typeof lcd_spi_unbuf=="undefined"||!lcd_spi_unbuf.blit)return;
  var G=(global.g&&g.c16geom)||{ox:0,oy:0,sx:1,sy:1,s:1};
  lcd_spi_unbuf.blit(new Uint8Array(LB.buffer,2),{w:176,h:176,bpp:3,stride:68,pal:PAL3,x1:0,y1:0,x2:175,y2:175,
    dx:Math.round(G.ox),dy:Math.round(G.oy),dw:Math.round(176*G.sx),dh:Math.round(176*G.sy)});
  ovDraw(C16Gpanel(),G);
}
function C16Gpanel(){return global.C16G||g;}
var DRAW="clear clearRect drawCircle drawCircleAA drawEllipse drawImage drawImages drawLine drawLineAA drawLineString drawPoly drawPolyAA drawRect drawString fillAnnulus fillCircle fillEllipse fillPoly fillPolyAA fillRect floodFill lineTo scroll setPixel blit filter".split(" ");
exports.original=function(P,o){
  var G=exports.geometry("original",0,P.getWidth(),P.getHeight(),o.margin);
  var v=Graphics.createArrayBuffer(VW,VH,o.bpp||4,{msb:true}),pending=0; // 4bpp: same Mac-16 palette as the C16 LCD (no 3bpp ArrayBuffer upstream)
  rgb565(v,P);
  var opal=palette(v.getBPP());
  function flush(R){
    pending=0;var m=(R&&typeof R=="object")?R:v.getModified(true);
    if(scene(v,!!m)){ovDraw(P,G);return;}
    if(!m)return;
    if(nativeBlit(P,v.buffer,v.getBPP(),opal,m,VW,VH,G.ox,G.oy,VW*G.s,VH*G.s)){ovDraw(P,G);return;}
    P.setClipRect(Math.floor(G.ox+m.x1*G.s),Math.floor(G.oy+m.y1*G.s),Math.ceil(G.ox+(m.x2+1)*G.s)-1,Math.ceil(G.oy+(m.y2+1)*G.s)-1);
    P.drawImage(v,G.ox,G.oy,{scale:G.s});
    P.setClipRect(0,0,P.getWidth()-1,P.getHeight()-1);
    ovDraw(P,G);
    if(P.flip)P.flip();
  }
  DRAW.forEach(function(n){var f=v[n];if(f)v[n]=function(){var r=f.apply(v,arguments);if(!pending){pending=1;setTimeout(flush,0);}return r;};});
  v.flip=function(){flush();return v;};v.c16geom=G;v.c16reblit=flush;
  v.dump=function(){bmpDump(v.buffer,VW,VH,v.getBPP(),opal);};
  v.c16canvas={buf:v.buffer,w:VW,h:VH,bpp:v.getBPP(),pal:opal,dst:false};
  return v;
};
/* stretch: the app draws at Bangle.js 2 size into a 176x176 8bpp buffer; modified rows are copied to the whole
 * 240x280 panel, 1.36x across and 1.59x down. Fills the screen for faces built from 176-px artwork (Sonic Clock's
 * landscape ended ~35 px short in adaptive, hardware 2026-11-15) at the cost of a ~17% taller aspect.
 * drawImage only scales uniformly, so each source row is drawn as a 1-row image (a view into the buffer) at the
 * horizontal scale, clipped to each destination row it covers. */
exports.stretch=function(P,o){
  var v=pickBuffer(VW,VH,[8,4]);
  if(!v)return null; // no room: install() falls back to adaptive
  rgb565(v,P);
  var G=exports.geometry("stretch",1,P.getWidth(),P.getHeight(),o.margin),M=G.ox;
  var bpp=v.getBPP(),stride=VW*bpp/8,W=P.getWidth()-2*M,H=P.getHeight()-2*M,sx=G.sx,pending=0,n=1<<bpp;
  var pal=palette(bpp); // the buffer's own palette
  /* Sharp text: Vector and built-in bitmap font text is not rasterised into the 176 px canvas (it was enlarged as
     pixels with the rest, blocky on stretched faces, user 2026-11-16). It is recorded, solid backgrounds are still
     cleared in the canvas, and after every frame copy it is drawn at panel resolution on top. A later drawing over
     its area removes it, as paint would. Custom fonts and rotated text are rasterised as before. */
  /* Vector fonts are always drawn sharp (vector is their original look); built-in pixel fonts only with smooth text
     (off for watch faces, which keep their pixel fonts). */
  var T=[],D,ax=-1,ay=-1,rot=0,CL,OP,SH=true,VF=o.smooth!==false?/^(Vector|4x6|6x8|6x15|12x20|14|17|22|28)(:|$)/:/^Vector(:|$)/;
  function uni(a,b){return !a?b:!b?a:{x1:Math.min(a.x1,b.x1),y1:Math.min(a.y1,b.y1),x2:Math.max(a.x2,b.x2),y2:Math.max(a.y2,b.y2)};}
  function hit(a,b){return a.x1<=b.x2&&b.x1<=a.x2&&a.y1<=b.y2&&b.y1<=a.y2;}
  function took(){var m=v.getModified(true);if(m)D=uni(D,m);return m;}
  /* Text is clipped to the canvas area and the app's clip rectangle: a title wider than the screen was drawn into
     the margins and never erased (glyph slivers at both edges, hardware 2026-11-16). */
  function pc(e){var c=e.cl||{x1:0,y1:0,x2:VW-1,y2:VH-1};
    return [M+Math.floor(c.x1*W/VW),M+Math.floor(c.y1*H/VH),M+Math.floor((c.x2+1)*W/VW)-1,M+Math.floor((c.y2+1)*H/VH)-1];}
  function sharp(m){var Z=P.getWidth()-1,Y=P.getHeight()-1;T.forEach(function(e){if(!hit(e.r,m))return;
    var c=pal[e.c],k=pc(e); // RGB565 as fractions: right on the 16-bit panel and on any other Graphics
    P.setClipRect(k[0],k[1],k[2],k[3]).setFont("Vector",Math.max(4,Math.round(e.h*sx))).setFontAlign(e.ax,e.ay).setColor(((c>>11)&31)/31,((c>>5)&63)/63,(c&31)/31).drawString(e.t,M+e.x*sx,M+e.y*G.sy);});
    P.setFontAlign(-1,-1).setClipRect(0,0,Z,Y);}
  /* Native path: text composited into the same blit as its background (patch 0005 band overlay, index 255 = none).
     Drawn after the copy, a scrolling title was erased and redrawn every step (flicker). Rows without text are sent
     plain; the text rows go in one band when memory allows: ~12 KB strips with the text rendered between them swept
     visibly on long titles (hardware 2026-11-16). A band of <=16 KB is kept for the next frame (scrolling titles). */
  /* One band, the canvas's panel width, kept for the surface's life and only replaced by a taller one when memory
     allows: allocating per frame fragmented memory until no flat buffer was left, and the JS row copy fallback swept
     and erased scrolling titles (gbmusic, hardware 2026-11-16). */
  var BB;
  /* Its own small reserve: the canvas RESERVE (6000 blocks) refused every band in gbmusic, so text was drawn glyph by
     glyph on the panel after its background (visible left-to-right redraw, hardware video 2026-11-16). Smaller
     bands are tried before giving up; strips are fine, drawing on the panel is not. */
  function band(bh){
    bh=Math.min(bh,Math.floor(20000/W));
    if(BB&&BB.getHeight()>=bh)return BB;
    var mm=process.memory(false),bs=mm.blocksize||14,B,h;
    for(h=bh;h>=8&&!(BB&&BB.getHeight()>=h);h=h>>1){
      if(mm.free-(W*h+500)/bs<1500)continue;
      try{B=Graphics.createArrayBuffer(W,h,8,{msb:true});}catch(x){B=undefined;continue;}
      if(E.getAddressOf(B.buffer,true))return BB=B;
      B=undefined;}
    return BB;}
  function txtBlit(m){
    var L=T.filter(function(e){return hit(e.r,m);});
    if(!L.length)return nativeBlit(P,v.buffer,bpp,pal,m,VW,VH,M,M,W,H);
    if(typeof lcd_spi_unbuf=="undefined"||!lcd_spi_unbuf.blit||P.buffer)return false;
    var t1=m.y2,t2=m.y1,i;L.forEach(function(e){t1=Math.min(t1,e.r.y1);t2=Math.max(t2,e.r.y2);});
    t1=Math.max(t1,m.y1);t2=Math.min(t2,m.y2);
    var X0=M+Math.floor(m.x1*W/VW),bw=M+Math.floor((m.x2+1)*W/VW)-X0,B=band(Math.ceil((t2-t1+1)*H/VH)+1);
    if(!B){if(!nativeBlit(P,v.buffer,bpp,pal,m,VW,VH,M,M,W,H))return false;sharp(m);return true;} // no band: two passes
    var bw0=B.getWidth(),n=Math.max(1,Math.floor((B.getHeight()-1)*VH/H));
    if(!OP){OP=pal;if(bpp!=8){OP=new Uint16Array(256);OP.set(pal);}}
    function plain(a,b){if(a<=b)nativeBlit(P,v.buffer,bpp,pal,{x1:m.x1,y1:a,x2:m.x2,y2:b},VW,VH,M,M,W,H);}
    plain(m.y1,t1-1);
    for(var r0=t1,r1;r0<=t2;r0=r1+1){r1=Math.min(t2,r0+n-1);var Y0=M+Math.floor(r0*H/VH),bh=M+Math.floor((r1+1)*H/VH)-Y0;
      B.setClipRect(0,0,bw0-1,bh-1).setBgColor(255).clearRect(0,0,bw0-1,bh-1);
      for(i=0;i<L.length;i++){var e=L[i],k=pc(e);if(e.r.y2<r0||e.r.y1>r1)continue;
        B.setClipRect(Math.max(0,k[0]-X0),Math.max(0,k[1]-Y0),Math.min(bw-1,k[2]-X0),Math.min(bh-1,k[3]-Y0))
          .setFont("Vector",Math.max(4,Math.round(e.h*sx))).setFontAlign(e.ax,e.ay).setColor(e.c).drawString(e.t,M+e.x*sx-X0,M+e.y*G.sy-Y0);}
      lcd_spi_unbuf.blit(v.buffer,{w:VW,h:VH,bpp:bpp,pal:pal,x1:m.x1,y1:r0,x2:m.x2,y2:r1,dx:M,dy:M,dw:W,dh:H,
        ovl:B.buffer,ovlW:bw0,ovlH:bh,ovlDst:true,ovlX:X0,ovlY:Y0,ovlPal:OP,ovlT:255});}
    plain(t2+1,m.y2);
    return true;}
  function flush(R){
    pending=0;took();var m=(R&&typeof R=="object")?R:D;D=undefined;
    if(scene(v,!!m)){sharp({x1:0,y1:0,x2:VW-1,y2:VH-1});ovDraw(P,G);return;}
    if(!m)return;
    if(txtBlit(m)){ovDraw(P,G);return;} // one native pass with the text (the JS row copy below swept visibly)
    var xa=M+Math.floor(m.x1*sx),xb=M+Math.min(W-1,Math.ceil((m.x2+1)*sx)-1),r,y,y0,y1,img={width:VW,height:1,bpp:bpp,palette:pal};
    for(r=m.y1;r<=m.y2;r++){
      img.buffer=new Uint8Array(v.buffer,r*stride,stride);
      y0=M+Math.floor(r*H/VH);y1=M+Math.floor((r+1)*H/VH)-1;
      for(y=y0;y<=y1;y++)P.setClipRect(xa,y,xb,y).drawImage(img,M,y,{scale:sx});
    }
    P.setClipRect(0,0,P.getWidth()-1,P.getHeight()-1);
    sharp(m);ovDraw(P,G);
    if(P.flip)P.flip();
  }
  function sched(){if(!pending){pending=1;setTimeout(flush,0);}}
  var clr=v.clearRect; // native, captured before the DRAW wrappers
  DRAW.forEach(function(n){var f=v[n];if(!f)return;
    if(n=="drawString"&&SH){v[n]=function(t,x,y,solid){
      t=String(t);var fn=String(v.getFont());
      /* While a memory-LCD app runs (SCENE), text goes into the canvas like Bangle.js 2's shared buffer: recorded text
         was redrawn over every composite (flicker) and outlived the per-frame clear ("[LOADING]" stuck, Warp Drive). */
      if(SCENE||rot||!VF.test(fn)||t===""){var r0=f.apply(v,arguments),m0=took();if(m0)T=T.filter(function(e){return !hit(e.r,m0);});sched();return r0;}
      var w=v.stringWidth(t),h=v.getFontHeight()*t.split("\n").length,x1=Math.round(x-(ax+1)*w/2),y1=Math.round(y-(ay+1)*h/2),
        r={x1:Math.max(0,x1),y1:Math.max(0,y1),x2:Math.min(VW-1,x1+w-1),y2:Math.min(VH-1,y1+h-1)};
      if(CL)r={x1:Math.max(r.x1,CL.x1),y1:Math.max(r.y1,CL.y1),x2:Math.min(r.x2,CL.x2),y2:Math.min(r.y2,CL.y2)};
      if(r.x2<r.x1||r.y2<r.y1)return v;
      if(solid){clr.call(v,r.x1,r.y1,r.x2,r.y2);took();} // native clearRect paints the background colour
      T=T.filter(function(e){return !hit(e.r,r);});
      T.push({t:t,x:x,y:y,h:v.getFontHeight(),ax:ax,ay:ay,c:v.getColor(),r:r,cl:CL});if(T.length>40)T.shift();
      D=uni(D,r);sched();return v;};return;}
    v[n]=function(){var r=f.apply(v,arguments),m=took();if(m&&T.length)T=T.filter(function(e){return !hit(e.r,m);});sched();return r;};});
  var sfa=v.setFontAlign,vrs=v.reset,scr=v.setClipRect;
  v.setClipRect=function(a,b,c,d){CL={x1:Math.max(0,Math.min(a,c)),y1:Math.max(0,Math.min(b,d)),x2:Math.min(VW-1,Math.max(a,c)),y2:Math.min(VH-1,Math.max(b,d))};return scr.apply(v,arguments);};
  v.setFontAlign=function(x,y,r){ax=x|0;ay=y|0;rot=r|0;return sfa.apply(v,arguments);};
  v.reset=function(){ax=-1;ay=-1;rot=0;CL=undefined;return vrs.apply(v,arguments);};
  v.flip=function(){flush();return v;};v.c16geom=G;v.c16reblit=flush;
  v.c16dropText=function(){T=[];};
  v.dump=function(){bmpDump(v.buffer,VW,VH,bpp,pal);};
  v.c16canvas={buf:v.buffer,w:VW,h:VH,bpp:bpp,pal:pal,dst:false};
  return v;
};
exports.enhanced=function(P,G){
  var f=Object.create(Graphics.prototype),s=G.s,vfont="6x8";
  function X(x){return G.ox+x*G.sx;} function Y(y){return G.oy+y*G.sy;}
  function X2(x){return Math.round(G.ox+(x+1)*G.sx)-1;} function Y2(y){return Math.round(G.oy+(y+1)*G.sy)-1;}
  function XC(x){return G.ox+(x+0.5)*G.sx-0.5;} function YC(y){return G.oy+(y+0.5)*G.sy-0.5;}
  var fs=G.fs||s; // font scale: s, times the user's text size (adaptive defaults to 110%: the screen is taller)
  function sc(k){return Math.max(1,Math.round((k||1)*fs));}
  function R(v){return v===P?f:v;}
  function pts(a){var r=[],i;for(i=0;i+1<a.length;i+=2)r.push(XC(a[i]),YC(a[i+1]));return r;}
  "reset setColor setBgColor setFontAlign setTheme getColor getBgColor getBPP flip toColor blendColor transformVertices quadraticBezier imageMetrics getFonts getVectorFontPolys setFontBitmap asImage asBMP asURL dump saveScreenshot filter setRotation setOffset".split(" ").forEach(function(n){if(P[n])f[n]=function(){return R(P[n].apply(P,arguments));};});
  Object.defineProperty(f,"theme",{get:function(){return P.theme;}});
  f.getWidth=function(){return VW;};f.getHeight=function(){return VH;};
  f.clear=function(r){P.clear(r);if(r)vfont="6x8";return f;};
  function rect(n){f[n]=function(a,b,c,d){
    if(typeof a=="object"){var o={x:X(a.x),y:Y(a.y),w:a.w*G.sx,h:a.h*G.sy};if(a.r)o.r=a.r*s;P[n](o);}
    else P[n](X(a),Y(b),X2(c),Y2(d));return f;};}
  ["fillRect","drawRect","clearRect","drawEllipse","fillEllipse"].forEach(rect);
  f.setClipRect=function(a,b,c,d){P.setClipRect(X(a),Y(b),X2(c),Y2(d));return f;};
  ["drawLine","drawLineAA"].forEach(function(n){f[n]=function(a,b,c,d){P[n](XC(a),YC(b),XC(c),YC(d));return f;};});
  ["lineTo","moveTo"].forEach(function(n){f[n]=function(a,b){P[n](XC(a),YC(b));return f;};});
  ["drawCircle","fillCircle","drawCircleAA"].forEach(function(n){f[n]=function(x,y,r){P[n](XC(x),YC(y),r*s);return f;};});
  f.fillAnnulus=function(x,y,r1,r2){P.fillAnnulus(XC(x),YC(y),r1*s,r2*s);return f;};
  ["drawPoly","fillPoly","drawPolyAA","fillPolyAA","drawLineString"].forEach(function(n){f[n]=function(p,c){P[n](pts(p),c);return f;};});
  f.setPixel=function(x,y,c){var o;if(c!==undefined){o=P.getColor();P.setColor(c);}P.fillRect(X(x),Y(y),X2(x),Y2(y));if(c!==undefined)P.setColor(o);return f;};
  f.getPixel=function(x,y){return P.getPixel(XC(x),YC(y));};
  f.floodFill=function(x,y,c){P.floodFill(XC(x),YC(y),c);return f;};
  f.scroll=function(x,y){P.scroll(Math.round(x*G.sx),Math.round(y*G.sy));return f;};
  f.blit=function(o){P.blit({x1:X(o.x1),y1:Y(o.y1),w:Math.round(o.w*G.sx),h:Math.round(o.h*G.sy),x2:X(o.x2),y2:Y(o.y2),setModified:o.setModified});return f;};
  f.drawString=function(t,x,y,solid){P.drawString(t,X(x),Y(y),solid);return f;};
  function io(o){var r={},k;o=o||{};for(k in o)r[k]=o[k];r.scale=(o.scale||1)*s;return r;}
  f.drawImage=function(i,x,y,o){P.drawImage(i,X(x),Y(y),io(o));return f;};
  f.drawImages=function(l,o){P.drawImages(l.map(function(e){var r=io(e);r.x=X(e.x||0);r.y=Y(e.y||0);return r;}),o?{x:X(o.x||0),y:Y(o.y||0),width:Math.round((o.width||VW)*G.sx),height:Math.round((o.height||VH)*G.sy)}:undefined);return f;};
  f.getModified=function(r){var m=P.getModified(r);return m&&{x1:Math.floor((m.x1-G.ox)/G.sx),y1:Math.floor((m.y1-G.oy)/G.sy),x2:Math.ceil((m.x2-G.ox)/G.sx),y2:Math.ceil((m.y2-G.oy)/G.sy)};};
  // Fonts: drawn at physical size (virtual*s). Metrics are measured with the *virtual* font
  // applied to P, so stringWidth/wrapString/findFont match Bangle.js 2 exactly.
  var virt=0,inset=0,phys=function(){P.setFont("6x8:"+sc(1));},vir=function(){P.setFont("6x8");};
  function use(p,v,name){phys=p;vir=v;vfont=name;inset=1;try{p();}finally{inset=0;}return f;}
  function measure(fn){virt=1;try{vir();return fn();}finally{virt=0;phys();}}
  f.setFont=function(n,k){
    var m=String(n).match(/^([^:]+)(?::(\d+)(?:x(\d+))?)?$/),b=m?m[1]:n,a=m&&m[2]?+m[2]:(k||1),c=m&&m[3]?+m[3]:0,js=Graphics.prototype["setFont"+b];
    var name=n+(k?":"+k:"");
    if(b=="Vector"){var z=m&&m[2]?+m[2]:k||8;return use(function(){P.setFont("Vector",Math.max(1,Math.round(z*fs)));},function(){P.setFont("Vector",z);},name);}
    if(js&&String(js).indexOf("[native code]")<0)return use(function(){js.call(f,a);},function(){js.call(f,a);},name); // app font setter -> our setFontCustom/PBF
    /* Smooth text: Espruino's built-in bitmap fonts could only be enlarged in whole-pixel steps (x1.27 rounds to x1 or
       x2), so app text looked blocky and off-size (user 2026-11-16). Draw them as vector text at panel resolution,
       sized to the font's measured height, so the layout (measured with the bitmap font) still holds. */
    if(G.smooth&&/^(4x6|6x8|6x15|12x20|14|17|22|28)$/.test(b)){var bm=b+":"+a+(c?"x"+c:""),hv;
      return use(function(){if(hv===undefined){P.setFont(bm);hv=P.getFontHeight();}P.setFont("Vector",Math.max(4,Math.round(hv*fs)));},function(){P.setFont(bm);},name);}
    return use(function(){P.setFont(b+":"+sc(a)+(c?"x"+sc(c):""));},function(){P.setFont(b+":"+a+(c?"x"+c:""));},name);
  };
  f.getFont=function(){return vfont;};
  f.setFontVector=function(n){return f.setFont("Vector",n);};
  ["6x15","12x20","14","17","22","28"].forEach(function(n){f["setFont"+n]=function(k){return f.setFont(n,k||1);};});
  // Called directly by apps or via an app font setter (virt=1 while measuring).
  f.setFontCustom=function(b,c,w,h){
    if(virt){P.setFontCustom(b,c,w,h);return f;}
    var ph=(h&0xFF00FF)|(sc((h>>8)&255)<<8);
    P.setFontCustom(b,c,w,ph);if(!inset){phys=function(){P.setFontCustom(b,c,w,ph);};vir=function(){P.setFontCustom(b,c,w,h);};vfont="Custom";}
    return f;
  };
  f.setFontPBF=function(file,k){
    if(virt){P.setFontPBF(file,k);return f;}
    P.setFontPBF(file,sc(k));if(!inset){phys=function(){P.setFontPBF(file,sc(k));};vir=function(){P.setFontPBF(file,k);};vfont="PBF";}return f;
  };
  f.stringWidth=function(t){return measure(function(){return P.stringWidth(t);});};
  f.getFontHeight=function(){return measure(function(){return P.getFontHeight();});};
  f.stringMetrics=function(t){return measure(function(){return P.stringMetrics(t);});};
  f.wrapString=function(t,w){return measure(function(){return P.wrapString(t,w);});};
  f.findFont=function(t,o){var r=measure(function(){return P.findFont(t,o);});f.setFont(r.font);return r;}; // upstream returns {text,font}
  // Every remaining upstream Graphics method forwards to P (never runs natively on the facade).
  "asBMP asImage asURL blendColor dump filter flip getBPP getBgColor getColor getFonts getVectorFontPolys imageMetrics quadraticBezier reset saveScreenshot setBgColor setColor setFontAlign setFontBitmap setOffset setRotation setTheme toColor transformVertices".split(" ").forEach(function(n){if(!f.hasOwnProperty(n))f[n]=function(){return P[n]?R(P[n].apply(P,arguments)):f;};});
  return f;
};
/** Physical touch -> virtual 176x176 app coordinates for geometry G (inverse of the drawing map). Without it a
 * Bangle.js app painted where its 176-unit canvas scaled the *physical* y to (lower and right; hardware 2026-11-15). */
exports.touchMap=function(G){
  function c(v){return v<0?0:v>VW-1?VW-1:v;}
  return {x:function(x){return c(Math.round((x-G.ox)/G.sx));},y:function(y){return c(Math.round((y-G.oy)/G.sy));},
    dx:function(d){return Math.round(d/G.sx);},dy:function(d){return Math.round(d/G.sy);}};
};
/* Text clear of the bezel's cut corners (hardware 2026-11-15: Mountain Pass's date bottom-left was hidden). Only
 * text moves: before drawString, the text box is mapped to panel pixels; if it reaches into a corner triangle
 * (legs C px), the text slides sideways inwards just enough. Artwork, images and shapes stay where the app drew them.
 * Rotated text is left alone. */
function cornerText(S,P,C){
  var G=S.c16geom,PW=P.getWidth(),PH=P.getHeight(),ax=-1,ay=-1,rot=0,sa=S.setFontAlign,rs=S.reset,ds=S.drawString;
  if(!G||!(C>0))return S;
  S.setFontAlign=function(x,y,r){ax=x|0;ay=y|0;rot=r|0;return sa.apply(S,arguments);};
  S.reset=function(){ax=-1;ay=-1;rot=0;return rs.apply(S,arguments);};
  S.drawString=function(t,x,y,solid){
    if(!rot&&t!==undefined&&t!==""){
      var m=S.stringMetrics(String(t)),x1=x-(ax+1)*m.width/2,y1=y-(ay+1)*m.height/2,
        X1=G.ox+x1*G.sx,X2=G.ox+(x1+m.width)*G.sx,v=Math.min(G.oy+y1*G.sy,PH-1-(G.oy+(y1+m.height)*G.sy)),d=0;
      if(v<C){d=(C-v)-X1;if(d<=0){d=X2-(PW-1-(C-v));d=d>0?-d:0;}}
      if(d)x+=d/G.sx;
    }
    return ds.call(S,t,x,y,solid);
  };
  return S;
}
exports.cornerText=cornerText;
/** Returns the g that apps should use. P is the physical 240x280 Graphics. */
exports.install=function(mode,P,o){
  o=o||{};
  return cornerText(installSurface(mode,P,o),P,o.corner===undefined?40:o.corner);
};
function installSurface(mode,P,o){
  if(o.margin)P.setColor(0).fillRect(0,0,P.getWidth()-1,P.getHeight()-1); // margin starts black, not the old app
  if(mode=="original")return exports.original(P,o);
  if(mode=="stretch"){
    var st=exports.stretch(P,o);
    if(st){st.c16mode="stretch";print("C16Smart: stretch "+st.getBPP()+"bpp, free "+process.memory(false).free);return st;}
    mode="adaptive";o.adaptiveSafe=true; // not enough memory for the stretch canvas
  }
  var G=exports.geometry(mode,o.adaptiveSafe,P.getWidth(),P.getHeight(),o.margin);
  /* Text never wider than the layout: apps measure strings with Bangle.js 2 fonts and place them on the width scale
     (sx), so a font scaled beyond sx (adaptive's 110% default) ran labels and menu options off the right edge
     (hardware 2026-11-16). The text-size setting can shrink text, never push it past the layout. */
  if(o.fontScale)G.fs=Math.min(G.s*o.fontScale,G.sx||G.s);
  G.smooth=o.smooth!==false;
  // Bangle.js 2 apps clear and redraw freely because its LCD keeps a RAM copy until the frame is sent. The Rock
  // panel has none, so every intermediate state showed (banding on animated clocks, hardware video 2026-11-15).
  // Draw into a full-resolution 240x280 buffer and copy only the modified rectangle to the panel once the drawing
  // pass ends. No memory: draw directly as before.
  // Depth by free memory (pickBuffer keeps RESERVE blocks for the app): 8bpp (256-colour web palette, 67 KB) keeps
  // artwork close to its real colours (the 16-colour buffer turned coloured faces wrong, hardware 2026-11-15),
  // then 4bpp (33.6 KB), then direct drawing.
  var B=o.buffered===false?undefined:pickBuffer(P.getWidth(),P.getHeight(),[8,4]);
  if(!B){var D=exports.enhanced(P,G);D.c16mode=mode;D.c16geom=G;print("C16Smart: "+mode+" direct, free "+process.memory(false).free);return D;}
  rgb565(B,P);
  var pending=0,bpal=palette(B.getBPP());
  function flush(R){
    pending=0;var m=(R&&typeof R=="object")?R:B.getModified(true);
    if(scene(F,!!m)){ovDraw(P,G);if(P.flip)P.flip();return;}
    if(!m)return;
    if(!nativeBlit(P,B.buffer,B.getBPP(),bpal,m,B.getWidth(),B.getHeight(),0,0,B.getWidth(),B.getHeight()))
      P.setClipRect(m.x1,m.y1,m.x2,m.y2).drawImage(B,0,0).setClipRect(0,0,P.getWidth()-1,P.getHeight()-1);
    ovDraw(P,G);
    if(P.flip)P.flip();
  }
  DRAW.forEach(function(n){var f=B[n];if(f)B[n]=function(){var r=f.apply(B,arguments);if(!pending){pending=1;setTimeout(flush,0);}return r;};});
  var F=exports.enhanced(B,G);
  F.flip=function(){flush();return F;};
  F.c16buffer=B;F.c16mode=mode;F.c16geom=G;
  F.dump=function(){bmpDump(B.buffer,B.getWidth(),B.getHeight(),B.getBPP(),bpal);};
  F.c16canvas={buf:B.buffer,w:B.getWidth(),h:B.getHeight(),bpp:B.getBPP(),pal:bpal,dst:true};
  F.c16reblit=function(r){flush({x1:Math.max(0,Math.floor(G.ox+r.x1*G.sx)),y1:Math.max(0,Math.floor(G.oy+r.y1*G.sy)),x2:Math.min(B.getWidth()-1,Math.ceil(G.ox+(r.x2+1)*G.sx)-1),y2:Math.min(B.getHeight()-1,Math.ceil(G.oy+(r.y2+1)*G.sy)-1)});};
  print("C16Smart: "+mode+" "+B.getBPP()+"bpp, free "+process.memory(false).free);
  return F;
}
