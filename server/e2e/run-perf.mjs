// 性能验证: 几百项排程下拖拽的跟手程度(帧时长 / 长任务 / 单次级联重算耗时)
import { Cdp, newPageTarget } from './cdp-client.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const target = await newPageTarget();
const cdp = new Cdp(target.webSocketDebuggerUrl);
await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
const ev = async e => cdp.evaluate(e);
const mouse = (x, y, t, b = 'left') => cdp.send('Input.dispatchMouseEvent',
  { type: t, x, y, button: b, buttons: t === 'mouseReleased' ? 0 : 1, clickCount: 1 });

await cdp.send('Page.navigate', { url: 'http://localhost:5173/?cb=' + Date.now() + '#/login' });
await sleep(1500);
await ev(`document.querySelector('.login-input').value='tech01';document.querySelector('.login-input').dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.login-btn').click()`);
await sleep(2000);

const blockCount = await ev(`document.querySelectorAll('.session-block').length`);
const pick = await ev(`(async()=>{
  const s=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('schedule');
  const head=s.sessions.find(x=>x.status!=='completed'&&!x.conflict&&s.sessions.some(y=>y.course_id===x.course_id&&y.scheduled_date===x.scheduled_date&&y.session_no===x.session_no+1&&!y.conflict));
  const el=document.querySelector('.session-block[data-session-id="'+head.id+'"]');
  el.scrollIntoView({block:'center',inline:'center'});
  await new Promise(r=>setTimeout(r,300));
  const r=el.getBoundingClientRect();
  return {x:r.left+r.width/2,y:r.top+r.height/2};
})()`);

// 注入性能采集: requestAnimationFrame 帧间隔 + PerformanceObserver 长任务
await ev(`(()=>{
  window.__frames=[]; let last=performance.now();
  function tick(now){ window.__frames.push(now-last); last=now; if(window.__frames.length<200) requestAnimationFrame(tick); }
  requestAnimationFrame(tick);
  window.__longTasks=[];
  new PerformanceObserver(list=>list.getEntries().forEach(e=>window.__longTasks.push(e.duration))).observe({entryTypes:['longtask']});
})()`);

// 一段细腻拖拽: 24 步, 模拟真实跟手操作
await mouse(pick.x, pick.y, 'mouseMoved');
await mouse(pick.x, pick.y, 'mousePressed');
const t0 = await ev(`performance.now()`);
for (let i = 1; i <= 24; i++) {
  await mouse(pick.x + 120 * i / 24, pick.y, 'mouseMoved');
  await sleep(16);
}
await mouse(pick.x + 120, pick.y, 'mouseReleased');
await sleep(800);
const t1 = await ev(`performance.now()`);

const metrics = await ev(`(()=>{
  const f=window.__frames.filter(x=>x>0);
  const avg=f.reduce((a,b)=>a+b,0)/f.length;
  const max=Math.max(...f);
  const over=(n)=>f.filter(x=>x>n).length;
  return { frames:f.length, avgFrame:+avg.toFixed(2), maxFrame:+max.toFixed(2),
    over33:over(33.3), over50:over(50), longTasks:window.__longTasks.length,
    longTaskTotal:+window.__longTasks.reduce((a,b)=>a+b,0).toFixed(1) };
})()`);

// 单次级联重算 + 冲突检测的纯计算耗时(数据层)
const recomputeCost = await ev(`(()=>{
  const s=document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('schedule');
  const a=performance.now(); s.recomputeConflicts(); const b=performance.now();
  return +(b-a).toFixed(2);
})()`);

console.log(`排程块总数: ${blockCount}`);
console.log(`拖拽 24 步耗时: ${(t1 - t0).toFixed(0)}ms`);
console.log('帧指标:', JSON.stringify(metrics));
console.log(`单次全量冲突重算: ${recomputeCost}ms`);

let pass = 0, fail = 0;
const check = (name, cond, extra='') => { cond ? pass++ : fail++; console.log(`  ${cond?'PASS':'FAIL'}  ${name}`, extra); };
check('排程规模达数百项(>=150块)', blockCount >= 150, blockCount);
check('平均帧时长接近16.7ms(跟手)', metrics.avgFrame <= 24, metrics.avgFrame + 'ms');
check('无超过50ms的卡顿帧', metrics.over50 === 0, `${metrics.over50} 帧`);
check('拖拽期间无长任务(>50ms)', metrics.longTasks === 0, `${metrics.longTasks} 个`);
check('全量冲突重算 < 10ms', recomputeCost < 10, recomputeCost + 'ms');
console.log(`\n性能结果: ${pass} 通过, ${fail} 失败`);
await cdp.close();
process.exit(fail ? 1 : 0);
