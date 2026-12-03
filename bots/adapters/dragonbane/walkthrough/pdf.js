/* pdf.js — the built walkthrough page as one A4 PDF (pictures re-encoded as JPEG to keep it ~25 MB).
     node bots/adapters/dragonbane/walkthrough/pdf.js   (after build.js) */
const root="/home/user/dragonbane-player";const fs=require("fs");
const serve=require(root+"/tests/serve");const {launch}=require(root+"/tests/browser");
(async()=>{const site=root+"/bots/walkthrough-out/site";
 const body=fs.readFileSync(site+"/index.html","utf8");fs.writeFileSync(site+"/_pdf.html",'<!doctype html><html data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>'+body+'</body></html>');
 const {server,url}=await serve.start(site);const b=await launch();
 const p=await b.newPage({viewport:{width:900,height:1200},colorScheme:"dark"});
 await p.goto(url+"/_pdf.html",{waitUntil:"load"});await p.waitForSelector("section.chapter[data-key]");
 const n=await p.evaluate(async()=>{let c=0;for(const s of document.querySelectorAll("section.chapter[data-key]")){const k=s.dataset.key;const imgs=await (await fetch(`data/ch${k}.json`)).json();s.querySelectorAll(".shot[data-id]").forEach(d=>{const i=d.querySelector("img");const b=imgs[d.dataset.id];if(i&&b){i.loading="eager";i.src="data:image/webp;base64,"+b;c++;}});}
  document.querySelectorAll(".cov details").forEach(d=>d.open=true);
  const st=document.createElement("style");st.textContent=`.bar,#results,nav.toc{display:none!important}.layout{display:block!important;padding-block:8px!important}.step{break-inside:avoid;page-break-inside:avoid;grid-template-columns:220px minmax(0,1fr)!important;gap:22px!important}.shot{max-width:220px}section.chapter{break-before:page}section.chapter:first-of-type{break-before:auto}html{scroll-behavior:auto}header.top{padding-block:24px 16px}`;document.head.appendChild(st);
  await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));
  for(const i of document.querySelectorAll(".shot img")){ if(!i.src.startsWith("data:image/webp")) continue; const W=330,H=Math.round(W*i.naturalHeight/i.naturalWidth); const cv=document.createElement("canvas"); cv.width=W; cv.height=H; cv.getContext("2d").drawImage(i,0,0,W,H); i.src=cv.toDataURL("image/jpeg",0.6); }
  await Promise.all([...document.images].map(i=>i.decode().catch(()=>{})));return c;});
 console.log("images",n);
 const out=root+"/bots/walkthrough-out/Dragonbane-Solo-Walkthrough.pdf";
 await p.pdf({path:out,format:"A4",printBackground:true,margin:{top:"12mm",bottom:"12mm",left:"10mm",right:"10mm"},displayHeaderFooter:true,headerTemplate:"<span></span>",footerTemplate:'<div style="font-size:8px;width:100%;text-align:center;color:#888">Dragonbane Solo Walkthrough · <span class="pageNumber"></span> / <span class="totalPages"></span></div>'});
 fs.unlinkSync(site+"/_pdf.html");await b.close();server.close();console.log(fs.statSync(out).size);})();
