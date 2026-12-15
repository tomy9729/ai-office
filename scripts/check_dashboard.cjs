// Run: node scripts/check_dashboard.cjs. Synthetic data; no browser packages.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {routing:{providerWeights:t3_provider_weights}}=require('../config/t3-model-policy.json');
const html=fs.readFileSync(require('node:path').join(__dirname,'dashboard.html'),'utf8');
class Element {
  constructor(tag){this.tag=tag;this.children=[];this.events={};this.attrs={};this.style={};this.textContent='';}
  append(...nodes){this.children.push(...nodes)} prepend(...nodes){this.children.unshift(...nodes)}
  replaceChildren(...nodes){this.children=[...nodes]}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,f){this.events[k]=f}
  click(){if(!this.disabled)this.events.click?.({})}
  showModal(){this.open=true} close(){this.open=false}
}
const ids=Object.fromEntries(['data','content','cards','tabs','filters','chips','subtitle','archives','detail','detail-body','close'].map(id=>[id,new Element('div')]));
const rows=Array.from({length:28},(_,i)=>({title:'Task '+i,ticket:'AO-'+i,date:i===27?null:'2026-10-'+String(1+i%7).padStart(2,'0'),status:i%2?'PARTIAL':'COMPLETED',work_status:i===27?'UNKNOWN':'COMPLETED',size:i%2?'L':'S',estimated_md:i===0?0:null,final_md:i===0?0:i===1?2:null,md:i===0?0:i===1?2:null,project:i%2?'beta':'alpha',agents:i%2?['Reviewer']:['Implementer'],models:['actual'],metadata:i!==27,path:'Reports/'+i+'.md',url:'../Reports/'+i+'.md',type:i===0?'core':'task',content:'# Task '+i}));
const evidence='Missed a file called "</script><img src=x>".';
const assignment={role:'Explorer',task_type:'find_file_or_code',mapping_tier:'T2',base_tier:'T2',selected_tier:'T2',
  action:'spawn',requested_model:'requested',actual_model:'observed',reasoning_effort:'low',reason:'Find files.',promotions:[],status:'failure'};
rows[0].model_assignments=[
  {...assignment,assignment_id:'A1',task_id:'AO-0/A1',provider_family:'codex',elapsed_ms:0,test_outcome:'fail',
    usage:{output_tokens:1,cost_usd:0.5},usage_sources:{cost_usd:'billing'}},
  {...assignment,assignment_id:'A2',task_id:'AO-0/A2',selected_tier:'T3',requested_model:'retried',actual_model:'retried',status:'success',retry_of:'A1',
    promotions:[{task_type:'find_file_or_code',from_tier:'T2',to_tier:'T3',reason:'result_error',evidence,reused_result:false}],
    provider_family:'claude',difficulty:'M',elapsed_ms:30,trigger_reason:'initial_assignment',transition_reason:'insufficient_result',
    policy_version:2,test_outcome:'pass',review_outcome:'not_run',usage:{output_tokens:0},usage_sources:{output_tokens:'runtime'}},
];
rows[1].model_assignments=[
  {...assignment,assignment_id:'A1',task_id:'AO-1/A1',task_type:'complex_bug_analysis',mapping_tier:'T4',base_tier:'T4',
    provider_family:'codex',elapsed_ms:40,review_outcome:'fail',usage:{output_tokens:2,cost_usd:0.25},usage_sources:{cost_usd:'billing',output_tokens:'runtime'}},
  {...assignment,assignment_id:'A2',task_id:'AO-1/A2',task_type:'unregistered',mapping_tier:null,base_tier:'T3',selected_tier:'T3',
    exception:'default',requested_model:'requested-only',actual_model:null,status:'unknown'},
  {...assignment,assignment_id:'A3',task_id:'AO-1/A3',action:'followup',requested_model:'followup-only',actual_model:'existing',
    exception:'user_tier',selected_tier:'T4',status:'success',provider_family:'gemini'},
];
ids.data.textContent=JSON.stringify({t3_provider_weights,view:'current',date:'2026-10-07',timezone:'UTC',navigation:{current:'index.html'},periods:Object.fromEntries(['current','daily','weekly','monthly'].map(k=>[k,{reports:rows,decisions:Array.from({length:7},(_,i)=>({date:'2026-10-07',text:'Decision '+i,url:'../Decisions/DECISIONS.md'})),start:null,end:null}]))});
const events={},location={_hash:'',get hash(){return this._hash},set hash(v){this._hash='#'+v.replace(/^#/,'');events.hashchange?.()}};
const context=vm.createContext({document:{getElementById:id=>ids[id],createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)},window:{addEventListener:(k,f)=>events[k]=f},location,URLSearchParams,console});
const code=html.split('<script>')[1].split('</script>')[0];vm.runInContext(code,context);
const evalJS=s=>vm.runInContext(s,context),all=n=>[n,...n.children.flatMap(all)],text=n=>[n.textContent,...n.children.map(text)].join(' '),find=(root,label)=>all(root).find(n=>n.tag==='button'&&n.textContent===label);
assert.equal(evalJS('visible.length'),28);
assert.match(text(ids.content),/Decision 6/);assert.doesNotMatch(text(ids.content),/Decision 0/);
assert.equal(evalJS('trendRows(visible,"weekly").length'),2);
assert.equal(evalJS('trendRows(visible,"daily").find(v=>v.from==="2026-10-01").md'),0);
assert.equal(evalJS('trendRows(visible,"daily").find(v=>v.from==="2026-10-03").md'),null);
const metric=all(ids.content).find(n=>n.tag==='select'&&n.attrs['aria-label']==='업무량 지표');metric.value='md';metric.events.change();assert.equal(evalJS('state.metric'),'md');
assert.equal(all(ids.content).filter(n=>n.tag==='circle'&&n.attrs['aria-label']?.startsWith('2026-')).length,2);
assert.equal(evalJS('sum(visible)'),2);
assert.equal(evalJS("sum(visible.filter(r=>r.project==='alpha'))"),0);
assert.equal(evalJS("sum(visible.filter(r=>r.md===null))"),null);
// Donut legend -> shared filter and matching table.
find(ids.content,'PARTIAL 14').click();assert.equal(evalJS('visible.length'),14);assert.match(text(ids.chips),/status: PARTIAL/);assert.match(location.hash,/status=PARTIAL/);
find(ids.chips,'status: PARTIAL ×').click();assert.equal(evalJS('visible.length'),28);
// Keyboard SVG activation -> date range, list, removable chips.
const point=all(ids.content).find(n=>n.tag==='circle'&&n.attrs['aria-label']?.startsWith('2026-'));
point.events.keydown({key:'Enter',preventDefault(){}});assert(evalJS('state.from===state.to && visible.every(r=>r.date===state.from)'));
find(ids.chips,'필터 초기화').click();
find(ids.tabs,'History').click();assert.equal(all(ids.content).filter(n=>n.tag==='tbody')[0].children.length,25);
find(ids.content,'다음').click();assert.equal(evalJS('state.page'),2);assert.equal(all(ids.content).filter(n=>n.tag==='tbody')[0].children.length,3);
// Sorting and detail dialog use the same records.
find(ids.content,'대표 MD').click();assert.equal(evalJS('state.sort'),'md');assert.equal(evalJS('state.page'),1);
const task=all(ids.content).find(n=>n.className==='title-button');task.click();assert(ids.detail.open);assert.match(text(ids['detail-body']),/# Task/);ids.close.click();assert(!ids.detail.open);
location.hash='view=history&work_status=COMPLETED';assert.equal(evalJS('visible.length'),27);assert.match(text(ids.content),/업무 완료 · 기록 미완료/);assert.match(text(ids.chips),/work_status: COMPLETED/);assert.equal(evalJS("decodeState('#'+encodeState(state)).work_status"),'COMPLETED');
find(ids.content,'업무 상태').click();assert.equal(evalJS('state.sort'),'work_status');
location.hash='view=history&work_status=UNKNOWN';assert.equal(evalJS('visible.length'),1);
find(ids.chips,'필터 초기화').click();
// Back/forward hash restoration is handled by the browser hashchange event.
location.hash='view=analytics&project=beta&role=Reviewer&model=actual&size=L';assert.equal(evalJS('visible.length'),14);assert.match(text(ids.content),/Estimated vs Final/);
const metricTable=(label)=>all(ids.content).find(n=>n.tag==='table'&&n.attrs['aria-label']===label);
const metricRows=label=>metricTable(label).children[1].children.map(row=>row.children.map(cell=>cell.textContent));
assert.match(text(ids.content),/매핑 준수율 0% \(0 \/ 1\) · 예외 1건 · 미등록 1건/);
assert.match(text(ids.content),/실제 모델 미확인 생성 기록 1건 · 기존 에이전트 후속 요청 1건/);
assert.deepEqual(metricRows('모델별 호출 및 요청 기록'),[['observed',1,0],['requested',0,1],['requested-only',0,1]]);
assert(metricRows('작업 유형별 모델 사용').some(row=>row[0]==='unregistered'&&row[3]===1&&row[6]===1));
assert.deepEqual(metricRows('제공자별 실행 결과').map(row=>[row[0],row[4]]),
  [['Codex','100% (1 / 1)'],['Gemini','0% (0 / 1)'],['미기록','—']]);
location.hash='view=analytics';assert.match(text(ids.content),/매핑 준수율 50% \(1 \/ 2\) · 예외 2건 · 미등록 1건/);
assert.match(text(ids.content),/계층 변경 배정 3건 · 승급 1회/);
assert.deepEqual(metricRows('계층별 배정 결과').slice(1,4),[['T2',2,2,0,0],['T3',2,0,1,1],['T4',1,0,0,0]]);
assert.deepEqual(metricRows('모델별 호출 및 요청 기록'),[['observed',2,0],['requested',0,2],['requested-only',0,1],['retried',1,1]]);
assert.match(text(ids.content),/현재 T3 최초 배정 정책 비중 Codex 35% \/ Claude 40% \/ Gemini 25%/);
assert.deepEqual(metricRows('제공자별 실행 결과'),[
  ['Claude',1,'1 / 0 / 0','1 / 0 / 0','50% (1 / 2)','30 ms · 1건','1 / 0 / 0 / 0','0 / 0 / 1 / 0'],
  ['Codex',2,'0 / 2 / 0','0 / 1 / 0','50% (1 / 2)','20 ms · 2건','0 / 1 / 0 / 1','0 / 1 / 0 / 1'],
  ['Gemini',1,'1 / 0 / 0','1 / 0 / 0','0% (0 / 2)','—','0 / 0 / 0 / 1','0 / 0 / 0 / 1'],
  ['미기록',1,'0 / 0 / 1','0 / 0 / 1','—','—','0 / 0 / 0 / 1','0 / 0 / 0 / 1'],
]);
assert.deepEqual(metricRows('제공자별 관측 사용량'),[
  ['Claude','output_tokens','runtime','0',1],
  ['Codex','cost_usd','billing','0.75',2],
  ['Codex','output_tokens','미기록','1',1],
  ['Codex','output_tokens','runtime','2',1],
]);
// Only the last member of a transitive retry chain is terminal, even across providers.
context.chain=[{model_assignments:[
  {...assignment,assignment_id:'A1',provider_family:'codex'},
  {...assignment,assignment_id:'A2',retry_of:'A1',provider_family:'claude'},
  {...assignment,assignment_id:'A3',retry_of:'A2',status:'success'},
  {...assignment,assignment_id:'A4',provider_family:'gemini',status:'unknown'},
]}];
assert.equal(evalJS('providerMetrics(chain).shareCount'),0);
assert.equal(evalJS('providerMetrics(chain).providers.get(null).terminalStatus.success'),1);
assert.equal(evalJS('providerMetrics(chain).providers.get("claude").terminalStatus.failure'),0);
assert.equal(evalJS('providerMetrics(chain).providers.get("gemini").terminalStatus.unknown'),1);
location.hash='view=analytics&search=Task+0';
find(ids.content,'Task 0').click();assert(ids.detail.open);
assert.match(text(ids['detail-body']),/AO-0\/A2 · Explorer/);
assert.match(text(ids['detail-body']),/output_tokens 0 \(runtime\)/);
assert.match(text(ids['detail-body']),/제공자 claude · 난이도 M · 경과 시간 30 ms · 시작 사유 initial_assignment · 전환 사유 insufficient_result · 정책 버전 2 · 테스트 pass · 리뷰 not_run/);
assert(all(ids['detail-body']).some(n=>n.tag==='p'&&n.textContent.includes(evidence)));
assert(!all(ids['detail-body']).some(n=>n.tag==='img'||n.tag==='script'));
ids.close.click();
location.hash='view=analytics&search=Task+27';
assert.match(text(ids.content),/선택한 업무에 모델 배정 기록이 없습니다/);
assert(!metricTable('계층별 배정 결과'));
location.hash='view=health&health=md';assert.equal(evalJS('visible.length'),26);assert.match(text(ids.chips),/health: md/);
find(ids.chips,'필터 초기화').click();assert.equal(evalJS('visible.length'),28);
assert.equal(evalJS("decodeState('#view=invalid&page=-4&sort=bad').page"),1);
assert.equal(evalJS("decodeState('#view=invalid').view"),'overview');
for(const key of ['__proto__','constructor','toString']){location.hash='view=health&health='+key;assert.equal(evalJS('state.health'),'');assert.equal(evalJS('visible.length'),28)}
assert.equal(evalJS("decodeState('#page=Infinity').page"),1);
location.hash='view=history&search=Task+1&from=2026-10-01&to=2026-10-07';assert(evalJS("visible.every(r=>r.title.includes('Task 1')&&r.date)"));
assert.equal(evalJS("decodeState('#'+encodeState(state)).search"),'Task 1');
// Recording states and issue content share node()/textContent; no HTML parsing.
const issue='Dashboard: denied "quote" </script><img src=x onerror=alert(1)>';
for(const status of ['PARTIAL','BLOCKED']) {
  const fixture={...rows[0],status,recording_issue:issue};
  context.fixture=fixture;evalJS('detail(fixture)');
  const label=status==='BLOCKED'?'업무 완료 · 기록 차단':'업무 완료 · 기록 미완료';
  assert.equal(evalJS('recordingState(fixture)'),label);
  assert(all(ids['detail-body']).some(n=>n.tag==='p'&&n.textContent===issue));
  assert.equal(all(ids['detail-body']).filter(n=>n.tag==='img'||n.tag==='script').length,0);
  evalJS("content.replaceChildren();table('Recording',[fixture])");
  assert.match(text(ids.content),new RegExp(label));assert(!text(ids.content).includes(issue));
  for(const recording_issue of [undefined,null,'']) {
    context.fixture={...fixture,recording_issue};evalJS('detail(fixture)');
    assert.match(text(ids['detail-body']),new RegExp(label));
    assert(!all(ids['detail-body']).some(n=>n.textContent===issue));
  }
}
for(const fixture of [{...rows[0],status:'COMPLETED',recording_issue:issue},{...rows[0],status:'UNKNOWN',recording_issue:issue},{...rows[0],status:'BLOCKED',work_status:'UNKNOWN',recording_issue:issue},{...rows[0],status:'PARTIAL',work_status:'PARTIAL',recording_issue:issue}]) {
  context.fixture=fixture;assert.equal(evalJS('recordingState(fixture)'),'');evalJS('detail(fixture)');
  assert(!text(ids['detail-body']).includes('업무 완료 · 기록'));assert(!text(ids['detail-body']).includes(issue));
}
console.log('Dashboard interaction check passed: shared filters, keyboard, dates, sort, pagination, dialog, URL restoration, health, null/zero, and model selection metrics.');
