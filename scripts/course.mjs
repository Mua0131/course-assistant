import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const [port,action,id,key]=process.argv.slice(2);
function platform(host){
  if(/(^|\.)chaoxing\.com$/.test(host))return '学习通';
  if(/(^|\.)zhihuishu\.com$/.test(host))return '智慧树';
  if(host==='rdjypx.bjut.edu.cn')return 'BJUT';
}
async function page(action,expected,platform){
  const site=platform(location.hostname);
  if(!site||site!==expected)return {stop:'页面已变更'};
  const docs=[],seen=new Set();let inaccessible=0;
  const visible=e=>e.getClientRects().length>0&&e.checkVisibility({visibilityProperty:true,opacityProperty:true});
  function visit(d){
    if(!d||seen.has(d))return;
    seen.add(d);docs.push(d);
    for(const f of d.querySelectorAll('iframe,frame'))if(visible(f)){
      try{if(f.contentDocument)visit(f.contentDocument);else inaccessible++}catch{inaccessible++}
    }
  }
  visit(document);
  const all=s=>docs.flatMap(d=>[...d.querySelectorAll(s)].filter(visible));
  const text=(e,n=120)=>(e?.innerText||e?.getAttribute('aria-label')||e?.title||'').replace(/\s+/g,' ').trim().slice(0,n);
  const unique=a=>[...new Set(a.filter(Boolean))];
  const selectors={
    '学习通':['.posCatalog_select,.catalog_active,.chapter_active','.posCatalog_li,.chapter_item','.TiMu,.questionLi,.singleQuesId'],
    '智慧树':['.video-item.active,.current_play,.lessonItem.active','.video-item,.lessonItem,.lesson-item,.chapter-item,li.video','.subjectBox,.examPaper_subject,.topic-item,.questionBox'],
    BJUT:['.lesson.active','.lesson,.course-item','.test-question']
  }[site];
  const [active,chapters,questions]=selectors;
  const current=text(all(active+',[aria-current="step"],[aria-current="page"],.chapter.active')[0]);
  const course=text(all('.courseName,.course-name,.course_title,h1')[0])||document.title.slice(0,120);
  const questionSelector = questions + ',.question,.question-item';
  const fieldsetSelector = questionSelector + ',fieldset';
  const groupSelector = fieldsetSelector + ',[role=radiogroup]';
  const headingSelector = site === '学习通' ? ',.Zy_TItle' : '';
  const groups = all(groupSelector + headingSelector).filter(group => {
    // Inner headings and answer groups belong to the surrounding question.
    if (group.matches(questionSelector)) return true;
    if (group.matches('fieldset')) {
      const legend = group.querySelector(':scope > legend');
      return (legend && visible(legend) && text(legend)) || !group.parentElement?.closest(questionSelector);
    }
    const ancestorSelector = group.matches('[role=radiogroup]') ? fieldsetSelector : groupSelector;
    return !group.parentElement?.closest(ancestorSelector);
  });
  const qs = groups.filter(group => !groups.some(child => child !== group && group.contains(child)));
  const videos=all('video,audio');
  const controls=all('a,button,[role=button],.next,.next-btn,.nextButton,.nextChapter,.next_lesson,[title="下一节"]')
    .filter(e=>/^(下一节|下一讲|下一视频|下一个视频|下一小节|下一课时)$/.test(text(e))&&!e.matches(':disabled,[aria-disabled=true],.disabled'));
  const dialogs=all('dialog[open],[role=dialog],.el-message-box,.el-dialog,.layui-layer,.vjs-modal-dialog,.popup-test,.captcha,.verifybox');
  const gate=docs.some(d=>/人脸识别验证|请完成验证|请进行身份验证|请拖动滑块|请先登录|请完成以下题目/.test(d.body?.innerText||''));
  const media=videos.map(e=>({seconds:Math.floor(e.currentTime),duration:Number.isFinite(e.duration)?Math.floor(e.duration):null,paused:e.paused,ended:e.ended}));
  const stop=gate||dialogs.length?'核验或弹窗':qs.length||all('input[type=radio],input[type=checkbox]').some(e=>e.closest('form,.quiz,.exam'))?'存在题目或表单':inaccessible?'存在未读取的框架':videos.length!==1?'未找到唯一播放器':null;
  const summary={site,course,current,media,inaccessible,stop,next:controls.length};
  if(action==='play'||action==='next'){
    if(stop)return summary;
    if(document.visibilityState!=='visible')return {...summary,stop:'请将课程标签切到前台'};
    const v=videos[0];
    if(action==='play'){
      if(v.ended)return {...summary,stop:'本节已结束'};
      if(!v.paused)return {...summary,result:'正在播放'};
      await Promise.race([v.play(),new Promise((_,reject)=>setTimeout(()=>reject(Error('播放超时')),4000))]).catch(error=>{v.pause();throw error});
      return {...summary,result:v.paused?'未启动':'已启动',media:[{...media[0],paused:v.paused}]};
    }
    if(!v.ended||controls.length!==1)return {...summary,stop:'尚未结束或下一节入口不唯一'};
    controls[0].click();return {...summary,result:'已点击，需复查新章节'};
  }
  if(action==='questions')return {site,course,current,inaccessible,total:qs.length,questions:qs.slice(0,12).map(g=>({
    text:text(g,1100),options:unique([...g.querySelectorAll('label,li,.option,.answer_p,.answerBg')].filter(visible).map(e=>text(e,240))).slice(0,12),
    images:g.querySelectorAll('img,canvas,math').length}))};
  if (action === 'scan') {
    const chapterSelector = chapters + ',.chapter-list li,[data-lesson-id]';
    const titleSelector = '.catalog_name,.lesson-name,.lesson-title,.video-name';
    const statusLabelSelector = '.chapter-status,.lesson-status,.study-status';
    const completedIcon = { '学习通': '.icon_yiwanc', '智慧树': '.time_icofinish,.icon.finishProgress' }[site];
    const pendingCount = site === '学习通' ? '.catalog_points_yi' : null;
    const markerSelector = [
      '[data-completed],[data-status],[title],[aria-label],img[alt]',
      statusLabelSelector, completedIcon, pendingCount,
    ].filter(Boolean).join(',');
    const details = [];
    for (const row of all(chapterSelector)) {
      const name = [...row.querySelectorAll(titleSelector)]
        .find(label => visible(label) && label.closest(chapterSelector) === row);
      const title = text(name) || text(row);
      if (!title) continue;

      const markers = [row, ...row.querySelectorAll(markerSelector)]
        .filter(marker => visible(marker) && marker.closest(chapterSelector) === row);
      const evidence = new Set();
      for (const marker of markers) {
        const completed = marker.getAttribute('data-completed')?.trim().toLowerCase();
        if (completed === 'true' || (completedIcon && marker.matches(completedIcon))) evidence.add('completed');
        if (completed === 'false') evidence.add('incomplete');
        if (pendingCount && marker.matches(pendingCount) && /^[1-9]\d*$/.test(text(marker))) {
          evidence.add('incomplete');
        }

        const labels = ['data-status', 'title', 'aria-label', 'alt'].map(attr => marker.getAttribute(attr));
        if (marker.matches(statusLabelSelector)) labels.push(text(marker));
        for (const label of labels) {
          const value = label?.trim().toLowerCase();
          if (/^(completed?|finished|已完成|已学完|已看完|已观看完毕)$/.test(value)) evidence.add('completed');
          if (/^(incomplete|unfinished|not[-_ ]started|in[-_ ]progress|未完成|尚未完成|待完成|未开始|进行中|学习中|未学完)$/.test(value)) {
            evidence.add('incomplete');
          }
        }
      }
      // Conflicting or missing signals cannot establish a chapter's completion.
      const status = evidence.size === 1 ? [...evidence][0] : 'unknown';
      details.push({ title, status });
    }
    const items = unique(details.map(chapter => chapter.title));
    const progress = unique(all('progress,[role=progressbar],.progress-text,.study-progress,.progress-num')
      .map(e => e.tagName === 'PROGRESS' ? e.value + '/' + e.max : e.getAttribute('aria-valuenow') || text(e, 50)));
    return {
      ...summary, progress, total: items.length, chapters: items.slice(0, 40), questions: qs.length,
      chapterTotal: details.length, chapterDetails: details.slice(0, 40),
    };
  }
  return summary;
}
async function run(){
  if(!/^\d+$/.test(port)||+port<1||+port>65535||!['list','scan','questions','status','play','next','save','recall'].includes(action))throw Error('PORT list|scan|questions|status|play|next|save|recall ID [course-key]');
  const base='127.0.0.1:'+port;
  const res=await fetch('http://'+base+'/json/list',{redirect:'error',signal:AbortSignal.timeout(3000)});
  const tabs=(await res.json()).filter(t=>t.type==='page'&&/^https?:\/\//.test(t.url)).map(t=>({id:t.id,title:t.title.slice(0,120),site:platform(new URL(t.url).hostname)})).filter(t=>t.site);
  if(action==='list')return tabs;
  const tab=tabs.find(t=>t.id===id);
  if(!tab||!/^[a-z0-9-]+$/i.test(id))throw Error('请重新 list 并选择课程标签 ID');
  const dir=join(homedir(),'.codex','course-assistant','progress');
  const file=join(dir,createHash('sha256').update(tab.site+':'+key).digest('hex')+'.json');
  if(['save','recall'].includes(action)&&!key)throw Error('请提供唯一课程别名');
  if(action==='recall')return JSON.parse(readFileSync(file,'utf8'));
  const ws=new WebSocket('ws://'+base+'/devtools/page/'+id);
  try{
    const data=await new Promise((resolve,reject)=>{
      const t=setTimeout(()=>reject(Error('连接超时，先检查页面再决定是否重试')),8000);
      const fail=()=>{clearTimeout(t);reject(Error('连接已断开，请复查页面'))};
      ws.onerror=fail;ws.onclose=fail;
      ws.onopen=()=>ws.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{
        expression:'('+page.toString()+')('+JSON.stringify(action)+','+JSON.stringify(tab.site)+','+platform.toString()+')',
        returnByValue:true,awaitPromise:true,userGesture:action==='play'}}));
      ws.onmessage=e=>{
        const m=JSON.parse(e.data);if(m.id!==1)return;
        clearTimeout(t);
        if(m.error||m.result.exceptionDetails)reject(Error(m.error?.message||m.result.exceptionDetails.exception?.description?.slice(0,160)||'页面读取失败'));
        else resolve(m.result.result.value);
      };
    });
    if(action!=='save')return data;
    if(!data.current||data.media.length!==1||data.inaccessible)throw Error('无法确认当前章节或播放器，未更新记录');
    mkdirSync(dir,{recursive:true});
    const saved={site:data.site,course:data.course,current:data.current,media:data.media[0],at:new Date().toISOString()};
    writeFileSync(file,JSON.stringify(saved),{mode:0o600});return saved;
  }finally{ws.close()}
}
run().then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message);process.exitCode=1});
