import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

// Read-only navigation on the local fixture. Never click an offer decision,
// confirmation, payment, deletion or transfer action.
export async function reviewDetails({page,output,go,tick,setTheme,mode}) {
  const cdp=await page.context().newCDPSession(page);
  const samples=[], details=[];
  const paint=await page.evaluate(()=>performance.getEntriesByType('paint').map(({name,startTime})=>({name,startTime})));
  await page.evaluate(()=>{
    window.__detailLongTasks=[];
    window.__detailObserver=new PerformanceObserver(list=>{
      for(const entry of list.getEntries())window.__detailLongTasks.push(Math.round(entry.duration));
    });
    window.__detailObserver.observe({type:'longtask'});
  });
  const tabs=page.getByRole('tablist',{name:'Seções de parcerias'});
  try {
    for(const [width,height] of [[740,390],[1366,600],[393,873]]) {
      await page.setViewportSize({width,height});
      for(const theme of ['dark','light']) {
        await go('/admin/parcerias');
        await setTheme(theme);
        for(const label of ['Ofertas','Carteira','Histórico']) {
          const name=[width+'x'+height,theme,label,'detail'].join('-');
          await tabs.getByRole('tab',{name:new RegExp('^'+label)}).click();
          if(label==='Ofertas') {
            await page.getByRole('tab',{name:/Enviadas/}).click();
            await page.locator('.b2p-row').first().click();
          } else if(label==='Carteira') {
            await page.getByRole('button',{name:'Ver parceria',exact:true}).first().click();
          } else await page.locator('.b2p-wrow').first().click();
          const summary=page.getByRole('region',{name:'Resumo da operação'});
          await summary.waitFor();
          await tick();
          const geometry=await summary.evaluate(el=>{
            const rect=el.getBoundingClientRect();
            const nav=document.querySelector('.nvu-workspace-dock-region > nav');
            return {left:rect.left,right:rect.right,overflow:el.scrollWidth-el.clientWidth,
              viewportOverflow:document.documentElement.scrollWidth-innerWidth,
              dockLeft:nav.getBoundingClientRect().left};
          });
          await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
          assert(geometry.left>=-2 && geometry.right<=width+2 && geometry.overflow<=3 &&
            geometry.viewportOverflow<=2 && (width<=height||geometry.right<=geometry.dockLeft-3),JSON.stringify(geometry));
          await summary.getByRole('button',{name:/Mais informações/}).click({trial:true});
          await page.locator('.b2p-back').click();
          await tabs.waitFor();
          assert.equal(await tabs.getByRole('tab',{name:new RegExp('^'+label)}).getAttribute('aria-selected'),'true');
          details.push({name,geometry});
        }
      }
    }
    await page.setViewportSize({width:915,height:412});
    for(let cycle=1;cycle<=10;cycle++) {
      await go('/admin/recompensas');
      await page.getByRole('tablist',{name:'Seções de pagamentos'}).waitFor();
      await go('/admin/parcerias');
      await tabs.waitFor();
      await tick();
      if([1,3,6,10].includes(cycle)) {
        await cdp.send('HeapProfiler.collectGarbage');
        const {usedSize}=await cdp.send('Runtime.getHeapUsage');
        samples.push({cycle,usedSize,...await cdp.send('Memory.getDOMCounters')});
      }
    }
    assert.equal(details.length,18);
    console.log('DETAIL_NAVIGATION_PASS',mode,details.length,JSON.stringify(samples));
  } finally {
    const longTasks=await page.evaluate(()=>{window.__detailObserver.disconnect();return window.__detailLongTasks;});
    await fs.writeFile(path.join(output,'detail-review.json'),JSON.stringify({mode,details,paint,longTasks,samples},null,2));
    await cdp.detach();
  }
}
