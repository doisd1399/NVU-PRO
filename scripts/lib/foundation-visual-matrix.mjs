import assert from "node:assert/strict";
import fs from "node:fs/promises";
export async function visualMatrix({page,suite,mode,manifest,errors,outbound,body,expected}){
 const out="verification/foundation/"+suite+"-"+mode;
 await fs.mkdir(out,{recursive:true});
 const records=[];
 page.setDefaultTimeout(7000);
 page.setDefaultNavigationTimeout(15000);
 async function inspect(name,selector,min,{carousel=false,maxWidth=480,requireBorder=true,expectedDisplay=null}={}){
  await page.evaluate(()=>document.fonts.ready);
  await page.locator(selector+":visible").first().waitFor({timeout:6000});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const g=await page.evaluate(({selector,min,carousel,maxWidth,requireBorder,expectedDisplay})=>{
   const b=n=>n.getBoundingClientRect(),visible=n=>{const r=b(n);return r.width>0&&r.height>0&&getComputedStyle(n).visibility!=="hidden"&&!n.closest("[inert],[hidden]");};
   const nodes=[...document.querySelectorAll(selector)].filter(visible),failures=[];
   const cards=nodes.slice(0,8).map(n=>{const r=b(n),s=getComputedStyle(n);return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height,display:s.display,background:s.backgroundColor,border:parseFloat(s.borderTopWidth),radius:parseFloat(s.borderTopLeftRadius),overflow:n.scrollWidth-n.clientWidth,overflowDetails:n.scrollWidth-n.clientWidth>4?[...n.querySelectorAll("*")].filter(visible).map(el=>{const q=b(el),cs=getComputedStyle(el);return {tag:el.tagName,classes:el.getAttribute("class"),left:q.left,right:q.right,width:q.width,scrollWidth:el.scrollWidth,clientWidth:el.clientWidth,display:cs.display,whiteSpace:cs.whiteSpace};}).filter(el=>el.right>r.right+2||el.left<r.left-2||el.scrollWidth-el.clientWidth>4).slice(0,20):[]};});
   const dock=document.querySelector(".nvu-workspace-dock-region > nav"),d=dock&&b(dock);
   if(nodes.length<min)failures.push("missing cards");
   if(document.documentElement.scrollWidth>innerWidth+2)failures.push("document overflow");
   for(const c of cards){
    if((requireBorder&&c.border<1)||c.radius<6||c.display==="block"||(expectedDisplay&&c.display!==expectedDisplay)||c.height<30||(!requireBorder&&["transparent","rgba(0, 0, 0, 0)"].includes(c.background)))failures.push("missing card styles");
    if(c.overflow>4)failures.push("card internal overflow");
    if(innerWidth>innerHeight&&c.width>maxWidth+2)failures.push("stretched card");
    if(!carousel&&(c.left< -2||c.right>innerWidth+2))failures.push("card outside viewport");
    if(!carousel&&d&&innerWidth>innerHeight&&d.width>0&&d.height>0&&Math.min(c.right,d.right)-Math.max(c.left,d.left)>2&&Math.min(c.bottom,d.bottom)-Math.max(c.top,d.top)>2)failures.push("dock overlap");
   }
   for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=cards[i],b=cards[j];if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>2)failures.push("card overlap");}
   return {count:nodes.length,cards,failures:[...new Set(failures)],width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth};
  },{selector,min,carousel,maxWidth,requireBorder,expectedDisplay});
  await page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
  records.push({name,...g});console.log("FOUNDATION_VISUAL_CASE",suite,mode,name,JSON.stringify(g.failures));
  if(g.failures.length)console.error("FOUNDATION_VISUAL_GEOMETRY",suite,mode,name,JSON.stringify(g));
 }
 const sizes=[[393,873],[740,390],[915,412],[964,434],[1366,600],[1280,720],[1920,1080],[393,873]];
 for(const [i,[w,h]] of sizes.entries())for(const theme of ["light","dark"]){
  const name=w+"x"+h+"-"+theme+"-"+i;
  try{await page.setViewportSize({width:w,height:h});await body({name,theme,w,h,inspect});}
  catch(e){records.push({name,failures:[String(e)]});console.error("FOUNDATION_VISUAL_ERROR",suite,mode,name,String(e));await page.screenshot({path:out+"/"+name+"-failure.png"}).catch(()=>{});}
 }
 await fs.writeFile(out+"/results.json",JSON.stringify({suite,mode,manifest,records,errors,outbound},null,2));
 assert.equal(records.length,expected);assert.deepEqual(errors,[]);if(outbound)assert.deepEqual(outbound,[]);
 assert(records.every(r=>r.failures.length===0),"Visual gate failed: "+suite+" "+mode);
 console.log("FOUNDATION_VISUAL_PASS",suite,mode,expected);
}
