const $=s=>document.querySelector(s),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const CATS=['Mechanical','Tyre','Accident','Fuel','Electrical'],PRI=['','Low','Normal','High','Critical'];
const ORDER=['Accident','Electrical','Fuel','Mechanical','Tyre']; // deterministic priority rule (safety first)
const KW={Accident:/accident|collision|crash|hit/i,Electrical:/battery|wiring|electrical|light|short.?circuit|fuse/i,Fuel:/fuel|diesel|petrol|out of gas/i,Mechanical:/engine|brake|gearbox|clutch|overheat|mechanical|axle/i,Tyre:/tyre|tire|puncture|flat|burst/i};
const CODES={ACC:'Accident',ELE:'Electrical',FUL:'Fuel',MEC:'Mechanical',TYR:'Tyre'};
const DEPOTS=[{n:'North Depot',cap:2},{n:'South Depot',cap:2},{n:'East Depot',cap:1},{n:'West Depot',cap:2},{n:'Central Depot',cap:3}];
const DIST={A:[2,9,7,8,4],B:[3,10,6,9,5],C:[6,9,2,10,5],D:[7,8,3,9,4],E:[9,2,8,6,5],F:[10,3,9,5,4],G:[8,6,10,2,5],H:[9,7,9,3,4]};
const ZONE={A:'North Zone',B:'North Zone',C:'East Zone',D:'East Zone',E:'South Zone',F:'South Zone',G:'West Zone',H:'West Zone'},CENTRAL=[9,9,9,9,1];
const L=c=>x=>x===c,D=x=>x>='0'&&x<='9',A=x=>x>='A'&&x<='Z';
const TOK=[L('B'),L('U'),L('S'),D,D,D,D,L('-'),L('R'),L('O'),L('U'),L('T'),L('E'),A,D,D];
const NAMES=['B','U','S','digit','digit','digit','digit','"-"','R','O','U','T','E','letter A-Z','digit','digit','end of input'];
const RX=/^BUS\d{4}-ROUTE[A-Z]\d{2}$/;
function dfa(s){let q=0,tr=['q0'];for(let i=0;i<s.length;i++){if(q>=TOK.length||!TOK[q](s[i]))return{ok:false,dead:true,pos:i,from:q,tr:[...tr,'DEAD']};q++;tr.push('q'+q)}return{ok:q===TOK.length,dead:false,from:q,pos:s.length,tr}}
function dfaMsg(s,d){return d.ok?'':d.dead?`Unexpected "${s[d.pos]}" at position ${d.pos+1}; expected ${NAMES[d.from]}`:s?`Incomplete identifier; expected ${NAMES[d.from]} next`:'Identifier is empty'}
const fmt=m=>{m+=480;return String(Math.floor(m/60)%24).padStart(2,'0')+':'+String(m%60).padStart(2,'0')};
const mkState=()=>({clock:0,seq:0,reports:[],alerts:[],events:[],depots:DEPOTS.map(d=>({...d,avail:true}))});
let S=mkState(),tab='report',auto=null,last=null,q='',tr=null;
try{const x=localStorage.getItem('cbt');if(x)S=JSON.parse(x)}catch(e){}
const save=()=>{try{localStorage.setItem('cbt',JSON.stringify(S))}catch(e){}};
const used=i=>S.reports.filter(r=>['Assigned','In Progress'].includes(r.status)).reduce((n,r)=>n+r.vehicles.filter(v=>v.d===i).length,0);
const log=(r,m)=>{r.log.push(fmt(S.clock)+' '+m);S.events.unshift({t:fmt(S.clock),id:r.id,m})};
const pri=r=>r.cat==='Accident'?'Critical':r.urgency;
function classify(code,desc){const cc=code?CODES[code]:null;if(code&&!cc)return{cat:null,why:`Unknown code "${code}" — not silently mapped; sent to correction queue`};
 const m=new Set(cc?[cc]:[]);ORDER.forEach(c=>{if(KW[c].test(desc))m.add(c)});if(!m.size)return{cat:null,why:'No category pattern matched; sent to correction queue'};
 const cat=ORDER.find(c=>m.has(c));return{cat,why:m.size>1?`Conflict [${[...m]}] resolved by priority Accident > Electrical > Fuel > Mechanical > Tyre`:''}}
function submit(f){const id=(f.id||'').trim(),d=dfa(id),rx=RX.test(id);
 const r={id:'CBT-'+String(++S.seq).padStart(4,'0'),full:id,bus:id.slice(0,7),key:id.slice(13),reporter:f.reporter||'',code:(f.code||'').trim().toUpperCase(),desc:f.desc||'',urgency:f.urgency||'Normal',dfa:d.ok,regex:rx,errors:[],cat:null,priority:null,zone:null,status:'Rejected',handler:'-',vehicles:[],log:[],t:S.clock,alerted:false,escalated:false,note:''};
 S.reports.push(r);
 if(!d.ok||!rx)r.errors.push(dfaMsg(id,d)||'Regex mismatch');
 if(!r.reporter.trim())r.errors.push('Reporter name is required');if(!r.desc.trim())r.errors.push('Description is required');
 if(!r.errors.length&&S.reports.some(x=>x!==r&&x.full===id&&!['Resolved','Rejected'].includes(x.status)))r.errors.push('Duplicate: an open report already exists for this bus/route');
 if(r.errors.length){log(r,'Rejected: '+r.errors.join('; '));return r}
 const c=classify(r.code,r.desc);r.cat=c.cat;r.note=c.why;r.priority=r.cat?pri(r):r.urgency;r.zone=ZONE[r.key[0]]||null;r.status='Pending';
 log(r,'Validated (DFA+regex). Category: '+(r.cat||'UNCLASSIFIED')+', priority '+r.priority);
 if(!r.zone){r.handler='Central control room (fallback queue)';r.note+=' Unknown routing zone → central fallback queue.';log(r,'Unknown zone → fallback queue')}
 else if(!r.cat){r.handler='Correction queue'}
 processQueue();return r}
const queue=()=>S.reports.filter(r=>r.status==='Pending'&&r.zone&&r.cat).sort((a,b)=>PRI.indexOf(b.priority)-PRI.indexOf(a.priority)||a.t-b.t||a.id.localeCompare(b.id));
const processQueue=()=>queue().forEach(r=>dispatch(r));
function dispatch(r,role='primary',excl=[]){const dist=DIST[r.key[0]]||CENTRAL,o=[0,1,2,3,4].sort((a,b)=>dist[a]-dist[b]).filter(i=>!excl.includes(i));
 let i=o.find(i=>S.depots[i].avail&&used(i)<S.depots[i].cap);
 if(i===undefined&&r.priority==='Critical'&&role==='primary')for(const j of o){if(!S.depots[j].avail)continue;
  const v=S.reports.find(x=>x!==r&&x.status==='Assigned'&&PRI.indexOf(x.priority)<4&&x.vehicles.some(w=>w.d===j));
  if(v){v.vehicles=v.vehicles.filter(w=>w.d!==j);if(!v.vehicles.length){v.status='Pending';v.handler='Waiting queue';v.alerted=false}log(v,`Vehicle pre-empted by Critical ${r.id}`);log(r,`PRIORITY OVERRIDE: took vehicle from ${S.depots[j].n} (was on ${v.id})`);i=j;break}}
 if(i===undefined){if(role==='primary'){r.handler='Waiting queue';if(!r.log.some(l=>l.includes('waiting')))log(r,'All depots full/unavailable → waiting queue')}else{r.escalated=true;log(r,'No backup vehicle available → ESCALATED to control room')}return false}
 if(i!==o[0])log(r,`Overflow: nearest depot ${S.depots[o[0]].n} full/unavailable → ${S.depots[i].n}`);
 r.vehicles.push({d:i,role,at:S.clock,path:role==='backup'?'Alternate route (bypass)':'Primary corridor'});r.status='Assigned';
 if(role==='primary')r.handler=S.depots[i].n;log(r,`${role==='backup'?'Backup':'Vehicle'} dispatched from ${S.depots[i].n} via ${r.vehicles.at(-1).path}`);return true}
function tick(m){S.clock+=m;S.reports.forEach(r=>{const v=r.vehicles.find(v=>v.role==='primary');
 if(r.status==='Assigned'&&v&&!r.alerted&&S.clock-v.at>=30){r.alerted=true;const msg=`${r.id} (${r.full}): vehicle from ${S.depots[v.d].n} has NOT reached the breakdown location after 30 min. Contact the driver.`;S.alerts.unshift({id:r.id,t:fmt(S.clock),msg,ack:false});log(r,'ALERT sent to handler: 30 min elapsed, not arrived')}})}
const get=id=>S.reports.find(r=>r.id===id);
function reroute(id){const r=get(id);if(!r||r.status!=='Assigned')return;r.traffic=true;log(r,'Heavy traffic reported on primary route');dispatch(r,'backup',r.vehicles.map(v=>v.d));S.alerts.forEach(a=>{if(a.id===id)a.ack=true})}
function arrive(id){const r=get(id);r.vehicles=[r.vehicles[0]];r.status='In Progress';log(r,'Vehicle arrived; repair in progress (other vehicles released)');S.alerts.forEach(a=>{if(a.id===id)a.ack=true});processQueue()}
function resolve(id){const r=get(id);r.status='Resolved';S.alerts.forEach(a=>{if(a.id===id)a.ack=true});log(r,'Resolved');processQueue()}
const A_=(f,...a)=>{f(...a);save();draw()};
// ---------- UI ----------
const TABS=[['report','Report'],['mine','My Reports'],['handler','Handler'],['routing','Routing'],['stats','Analytics'],['dfa','DFA Lab'],['tests','Tests']];
function head(){$('#hdr').innerHTML=`<span>🕒 Sim clock <b>${fmt(S.clock)}</b></span><button onclick="A_(tick,10)">+10 min</button><button onclick="A_(tick,30)">+30 min</button><button onclick="toggleAuto()">${auto?'⏸ Stop':'▶ Auto'} (1s=1min)</button><button onclick="demo()">Load demo</button><button onclick="if(confirm('Clear all data?')){S=mkState();save();draw()}">Reset</button>`;
 $('#nav').innerHTML=TABS.map(([k,n])=>`<button class="${tab===k?'on':''}" onclick="tab='${k}';draw()">${n}</button>`).join('');
 $('#alerts').innerHTML=S.alerts.filter(a=>!a.ack).map(a=>`<div class="alert"><div>🚨 <b>${a.t}</b> ${esc(a.msg)}</div><div class="row"><button onclick="ack('${a.id}')">📞 Contacted driver</button><button class="d" onclick="A_(reroute,'${a.id}')">🚦 Heavy traffic → dispatch backup</button></div></div>`).join('')}
function ack(id){const r=get(id);log(r,'Handler contacted driver');S.alerts.forEach(a=>{if(a.id===id)a.ack=true});save();draw()}
function toggleAuto(){if(auto){clearInterval(auto);auto=null}else auto=setInterval(()=>{tick(1);save();(['report','dfa','tests'].includes(tab))?head():draw()},1000);head()}
const badge=s=>`<span class="badge s-${s}">${s}</span>`;
function rep(r){return `<tr><td><b>${r.id}</b><br><span class="mu">${fmt(r.t)}</span></td><td>${esc(r.full)}<br><span class="mu">${esc(r.reporter)}</span></td><td>${r.cat||'<span class="warn">Unclassified</span>'}</td><td>${r.priority||'-'}</td><td>${r.zone||'<span class="warn">Unknown</span>'}</td><td>${badge(r.status)}${r.escalated?' <span class="badge bad">escalated</span>':''}</td><td>${esc(r.handler)}${r.vehicles.length?`<br><span class="mu">${r.vehicles.map(v=>S.depots[v.d].n.split(' ')[0]+(v.role=='backup'?' (backup)':'')).join(', ')}</span>`:''}</td></tr>`}
const TH='<tr><th>ID</th><th>Bus / reporter</th><th>Category</th><th>Priority</th><th>Zone</th><th>Status</th><th>Handler / vehicles</th></tr>';
const V={
report(){return `<div class="grid"><div class="card"><h2>Submit breakdown report</h2>
<label>Bus / route ID (BUS####-ROUTE<i>A</i>##)</label><input id="f_id" placeholder="BUS1234-ROUTEA12" oninput="live()"><div id="live" class="mu"></div>
<label>Reporter name</label><input id="f_rep"><label>Relevant code (ACC, TYR, MEC, FUL, ELE — optional)</label><input id="f_code" maxlength="5">
<label>Description</label><textarea id="f_desc" rows="3" placeholder="e.g. Front tyre puncture near the flyover"></textarea>
<label>Urgency</label><select id="f_urg"><option>Low</option><option selected>Normal</option><option>High</option><option>Critical</option></select><br><button class="p" onclick="doSubmit()" style="margin-top:10px">Submit report</button></div>
<div class="card"><h2>Result</h2>${last?res(get(last)||{}):'<p class="mu">Detected category, priority, routing and a unique report ID appear here.</p>'}</div></div>`},
mine(){const R=S.reports,c=s=>R.filter(r=>r.status===s).length,f=R.find(r=>r.id===q.toUpperCase()||r.full===q);
 return `<div class="grid">${[['Total',R.length],['Pending',c('Pending')],['Assigned / In progress',c('Assigned')+c('In Progress')],['Resolved',c('Resolved')]].map(([a,b])=>`<div class="card"><div class="mu">${a}</div><h2>${b}</h2></div>`).join('')}</div>
<div class="card"><h2>Track a report</h2><div class="row"><input id="q" value="${esc(q)}" placeholder="CBT-0001" style="max-width:260px" onkeydown="if(event.key=='Enter')sq()"><button class="p" onclick="sq()">Search</button></div>
${q?(f?`<p>${badge(f.status)} Handler: <b>${esc(f.handler)}</b></p><ul class="log">${f.log.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`:'<p class="bad">No report found.</p>'):''}</div>
<div class="card scroll"><h2>All reports</h2><table>${TH}${R.slice().reverse().map(rep).join('')||'<tr><td>No reports yet — load demo data.</td></tr>'}</table></div>`},
handler(){const act=S.reports.filter(r=>['Assigned','In Progress'].includes(r.status)),cq=S.reports.filter(r=>r.status==='Pending'&&(!r.zone||!r.cat)),wq=queue();
 return `<div class="card"><h2>Handler availability &amp; capacity</h2><div class="grid">${S.depots.map((d,i)=>`<div class="card" style="margin:0"><b>${d.n}</b><div class="mu">Load ${used(i)}/${d.cap}</div><label style="display:inline"><input type="checkbox" style="width:auto" ${d.avail?'checked':''} onchange="S.depots[${i}].avail=this.checked;processQueue();save();draw()"> Available</label><label>Max vehicles</label><input type="number" min="0" max="9" value="${d.cap}" onchange="S.depots[${i}].cap=+this.value;processQueue();save();draw()"></div>`).join('')}</div></div>
<div class="card"><h2>Active assignments</h2>${act.map(r=>`<div style="border-top:1px solid var(--bd);padding:8px 0"><b>${r.id}</b> ${esc(r.full)} · ${r.cat} · ${r.priority} · ${r.zone} · ${fmt(r.t)} ${badge(r.status)}${r.alerted?' <span class="badge bad">30-min alert</span>':''}${r.traffic?' <span class="badge warn">traffic reroute</span>':''}
<div class="row" style="margin-top:6px">${r.status==='Assigned'?`<button onclick="A_(arrive,'${r.id}')">Vehicle arrived</button><button class="d" onclick="A_(reroute,'${r.id}')">🚦 Heavy traffic → backup via another route</button>`:''}<button class="p" onclick="A_(resolve,'${r.id}')">Mark resolved</button></div><ul class="log">${r.log.slice(-4).map(l=>`<li>${esc(l)}</li>`).join('')}</ul></div>`).join('')||'<p class="mu">None.</p>'}</div>
<div class="card"><h2>Correction / fallback queue</h2>${cq.map(r=>`<div style="padding:6px 0;border-top:1px solid var(--bd)"><b>${r.id}</b> ${esc(r.full)} — <span class="warn">${esc(r.note)}</span><div class="row">${!r.cat?`<select id="c_${r.id}">${CATS.map(c=>`<option>${c}</option>`).join('')}</select><button onclick="setCat('${r.id}')">Set category</button>`:''}${!r.zone?`<button onclick="central('${r.id}')">Dispatch via Central Depot</button>`:''}</div></div>`).join('')||'<p class="mu">Empty.</p>'}</div>
<div class="card"><h2>Waiting queue (priority → time → ID)</h2>${wq.map((r,i)=>`<div>${i+1}. ${r.id} · ${r.priority} · ${r.zone}</div>`).join('')||'<p class="mu">Empty.</p>'}</div>`},
routing(){return `<div class="card scroll"><h2>Routing table (distance lookup by route prefix)</h2><table><tr><th>Prefix</th><th>Zone</th>${DEPOTS.map(d=>`<th>${d.n}</th>`).join('')}</tr>${Object.keys(DIST).map(k=>{const m=Math.min(...DIST[k]);return `<tr><td>ROUTE${k}##</td><td>${ZONE[k]}</td>${DIST[k].map(x=>`<td class="${x==m?'ok':''}">${x} km${x==m?' ★':''}</td>`).join('')}</tr>`}).join('')}</table><p class="mu">★ = nearest. Overflow goes to next nearest. Unknown prefix → central fallback queue.</p></div>
<div class="card"><h2>Current handler loads</h2>${S.depots.map((d,i)=>`<div class="bar"><span>${d.n}${d.avail?'':' (off)'}</span><i style="width:${used(i)/Math.max(d.cap,1)*200}px"></i><span>${used(i)}/${d.cap}</span></div>`).join('')}</div>
<div class="card"><h2>Rules</h2><p class="mu">Priority: Critical &gt; High &gt; Normal &gt; Low; ties by time then ID. Accident = Critical and may pre-empt a lower-priority <i>Assigned</i> vehicle. Conflicting categories: Accident &gt; Electrical &gt; Fuel &gt; Mechanical &gt; Tyre. 30 min without arrival → handler alert; heavy traffic → backup from a different depot via an alternate route.</p></div>
<div class="card"><h2>Backup, escalation &amp; override log</h2>${S.events.filter(e=>/backup|Backup|ESCALAT|OVERRIDE|pre-empt|Overflow|ALERT|traffic/.test(e.m)).slice(0,30).map(e=>`<div class="mu">${e.t} · <b>${e.id}</b> ${esc(e.m)}</div>`).join('')||'<p class="mu">No events.</p>'}</div>`},
stats(){const R=S.reports.filter(r=>r.status!=='Rejected'),cnt=(a,k)=>Object.fromEntries(a.map(x=>[x,R.filter(r=>(r[k]||'Unknown')===x).length])),
 z=cnt([...new Set(Object.values(ZONE)),'Unknown'],'zone'),c=cnt([...CATS,'Unclassified'].map(x=>x),'cat');c.Unclassified=R.filter(r=>!r.cat).length;delete c.Unclassified&&0;c.Unclassified=R.filter(r=>!r.cat).length;
 const bars=o=>{const m=Math.max(1,...Object.values(o));return Object.entries(o).map(([k,v])=>`<div class="bar"><span>${k}</span><i style="width:${v/m*220}px"></i><span>${v}</span></div>`).join('')},
 rs=R.filter(r=>r.status==='Resolved').length;
 return `<div class="grid"><div class="card"><h2>Zone-wise</h2>${bars(z)}</div><div class="card"><h2>Category-wise</h2>${bars(c)}</div><div class="card"><h2>Resolved vs unresolved</h2>${bars({Resolved:rs,Unresolved:R.length-rs,Rejected:S.reports.length-R.length})}</div></div>`},
dfa(){const s=tr===null?'BUS1234-ROUTEA12':tr,d=dfa(s),rx=RX.test(s);
 return `<div class="card"><h2>DFA ⇄ Regex simulator</h2><input id="t" value="${esc(s)}" oninput="tr=this.value;draw();$('#t').focus();$('#t').setSelectionRange(tr.length,tr.length)">
<p>DFA: <b class="${d.ok?'ok':'bad'}">${d.ok?'ACCEPT':'REJECT'}</b> · Regex: <b class="${rx?'ok':'bad'}">${rx?'ACCEPT':'REJECT'}</b> · Agree: <b>${d.ok===rx?'✔':'✘'}</b></p><p class="mu">Trace: ${d.tr.join(' → ')}</p><p class="${d.ok?'ok':'bad'}">${d.ok?'Valid identifier':esc(dfaMsg(s,d))}</p></div>
<div class="card scroll"><h2>DFA definition</h2><p class="mu">Regex <code>^BUS\d{4}-ROUTE[A-Z]\d{2}$</code> · Σ = A–Z, 0–9, "-" · start q0 · accept q16 · any other move → dead state</p><table><tr><th>State</th>${TOK.map((_,i)=>`<th>q${i}</th>`).join('')}<th>q16</th></tr><tr><td>on</td>${NAMES.slice(0,16).map(n=>`<td>${n}→</td>`).join('')}<td>accept</td></tr></table></div>`},
tests(){return `<div class="card"><h2>Test suite (${TESTS.length} cases)</h2><button class="p" onclick="runTests()">▶ Run all tests</button><p id="sum" class="mu">Each test runs on an isolated, fresh state; your data is untouched.</p><div class="scroll"><table><tr><th>#</th><th>Test</th><th>Result</th><th>Detail</th></tr>${TESTS.map((t,i)=>`<tr><td>${i+1}</td><td>${t[0]}</td><td id="tr${i}">—</td><td id="td${i}" class="mu"></td></tr>`).join('')}</table></div></div>`}};
function res(r){if(!r.id)return'';if(r.status==='Rejected')return `<p class="bad"><b>Rejected</b> (${r.id})</p><ul>${r.errors.map(e=>`<li>${esc(e)}</li>`).join('')}</ul>`;
 return `<p><b>${r.id}</b> ${badge(r.status)}</p><p>Category: <b>${r.cat||'Unclassified'}</b> · Priority: <b>${r.priority}</b> · Zone: <b>${r.zone||'Unknown'}</b></p><p>Handler: <b>${esc(r.handler)}</b></p>${r.note?`<p class="warn">${esc(r.note)}</p>`:''}<ul class="log">${r.log.map(l=>`<li>${esc(l)}</li>`).join('')}</ul>`}
function live(){const s=$('#f_id').value,d=dfa(s),rx=RX.test(s);$('#live').innerHTML=s?`<span class="${d.ok?'ok':'bad'}">${d.ok?'✔ Valid':'✘ '+esc(dfaMsg(s,d))}</span> · DFA ${d.ok?'accept':'reject'} / Regex ${rx?'accept':'reject'}`:''}
function doSubmit(){if(!/^[A-Za-z]+( [A-Za-z]+)*$/.test($('#f_rep').value.trim())){$('#resbox').innerHTML='<p class="bad">Reporter name must contain letters only.</p>';return}
 const r=submit({id:$('#f_id').value,reporter:$('#f_rep').value,code:$('#f_code').value,desc:$('#f_desc').value,urgency:$('#f_urg').value});last=r.id;save();draw()}
function sq(){q=$('#q').value.trim();draw()}
function setCat(id){const r=get(id);r.cat=$('#c_'+id).value;r.priority=pri(r);r.note+=' Manually classified.';log(r,'Handler set category '+r.cat);if(r.zone)processQueue();save();draw()}
function central(id){const r=get(id);r.zone='Central (manual)';r.note+=' Handler dispatched via central depot.';log(r,'Manual central dispatch');processQueue();save();draw()}
function demo(){const s=(b,l,d,u,c)=>submit({id:`BUS${b}-ROUTE${l}`,reporter:'Demo',desc:d,urgency:u||'Normal',code:c||''});
 s('1001','A12','Front tyre puncture');s('1002','A07','Engine overheating','High');s('1003','A21','Battery wiring fault');s('1004','C05','Out of diesel');s('1005','E10','Collision with a car','Normal');s('1006','Z99','Brake failure');s('1007','B03','Unknown issue','Normal','QQQ');submit({id:'bus12-routeA1',reporter:'x',desc:'x'});save();draw()}
function draw(){head();$('#view').innerHTML=V[tab]()}
// ---------- TESTS ----------
const sub=(n,l,d,o={})=>submit({id:`BUS${n}-ROUTE${l}12`,reporter:'T',desc:d,...o});
const TESTS=[
['Valid ID accepted by DFA and regex',()=>{const s='BUS1234-ROUTEA12';return[dfa(s).ok&&RX.test(s),'both accept']}],
['Too few digits rejected with message',()=>{const s='BUS123-ROUTEA12',d=dfa(s);return[!d.ok&&!RX.test(s),dfaMsg(s,d)]}],
['Lowercase / wrong letter case rejected',()=>{const s='bus1234-ROUTEA12',d=dfa(s);return[!d.ok&&!RX.test(s),dfaMsg(s,d)]}],
['Missing 2-digit suffix rejected',()=>{const s='BUS1234-ROUTEA1',d=dfa(s);return[!d.ok&&!RX.test(s),dfaMsg(s,d)]}],
['DFA and regex agree on 10 inputs',()=>{const a=['BUS0000-ROUTEZ99','BUS12345-ROUTEA12','BUS1234ROUTEA12','BUS1234-ROUTE112','BUS1234-ROUTEAB1','','BUS1234-ROUTEA123','BUS9999-ROUTEQ00','XUS1234-ROUTEA12','BUS1234-ROUTEA12 '];return[a.every(s=>dfa(s).ok===RX.test(s)),'10/10 agree']}],
['Category: Mechanical',()=>{const r=sub('1001','A','Engine overheating');return[r.cat==='Mechanical',r.cat]}],
['Category: Tyre',()=>{const r=sub('1002','A','Front tyre puncture');return[r.cat==='Tyre',r.cat]}],
['Category: Accident (auto Critical)',()=>{const r=sub('1003','A','Collision at junction');return[r.cat==='Accident'&&r.priority==='Critical',r.cat+'/'+r.priority]}],
['Category: Fuel',()=>{const r=sub('1004','A','Ran out of diesel');return[r.cat==='Fuel',r.cat]}],
['Category: Electrical',()=>{const r=sub('1005','A','Battery and wiring fault');return[r.cat==='Electrical',r.cat]}],
['Conflicting patterns → deterministic priority',()=>{const r=sub('1006','A','Tyre burst then collision',{code:'TYR'});return[r.cat==='Accident',r.note]}],
['Unknown code not silently classified',()=>{const r=sub('1007','A','Engine noise',{code:'QQQ'});return[r.cat===null&&r.handler==='Correction queue'&&!r.vehicles.length,r.note]}],
['Unknown routing zone → central fallback',()=>{const r=sub('1008','Z','Engine noise');return[r.zone===null&&/fallback/.test(r.handler)&&!r.vehicles.length,r.handler]}],
['Capacity overflow → next nearest depot',()=>{sub('2001','A','Tyre puncture');sub('2002','A','Tyre puncture');const r=sub('2003','A','Tyre puncture');return[r.handler==='Central Depot',r.log.find(l=>/Overflow/.test(l))||r.handler]}],
['Depot unavailable → fallback dispatch',()=>{S.depots[0].avail=false;const r=sub('2004','A','Tyre puncture');return[r.handler==='Central Depot',r.handler]}],
['Priority override pre-empts lower job',()=>{S.depots.forEach((d,i)=>{if(i)d.avail=false});S.depots[0].cap=1;const a=sub('3001','A','Tyre puncture'),b=sub('3002','A','Collision');return[b.status==='Assigned'&&a.status==='Pending',`${a.id}:${a.status}, ${b.id}:${b.status}`]}],
['Queue ordering (priority, then time)',()=>{S.depots[0].avail=false;S.depots.forEach(d=>d.cap=1);const a=sub('4001','A','Tyre puncture',{urgency:'Low'}),b=sub('4002','A','Tyre puncture',{urgency:'Normal'}),c=sub('4003','A','Tyre puncture',{urgency:'High'});S.depots.forEach((d,i)=>{d.avail=i==0;d.cap=1});processQueue();return[c.status==='Assigned'&&a.status==='Pending'&&b.status==='Pending',`High:${c.status}, Normal:${b.status}, Low:${a.status}`]}],
['Duplicate assignment prevented',()=>{sub('5001','A','Tyre puncture');const d=sub('5001','A','Tyre puncture again');return[d.status==='Rejected'&&/Duplicate/.test(d.errors[0]),d.errors[0]]}],
['30-min no-arrival alert to handler',()=>{sub('6001','A','Tyre puncture');tick(29);const n=S.alerts.length;tick(1);return[n===0&&S.alerts.length===1,S.alerts[0]?S.alerts[0].msg:'no alert']}],
['Heavy traffic → backup via another route',()=>{const r=sub('7001','A','Tyre puncture');reroute(r.id);const b=r.vehicles[1];return[r.vehicles.length===2&&b.d!==r.vehicles[0].d&&b.role==='backup',b?b.path+' from '+S.depots[b.d].n:'none']}]];
function runTests(){const keep=S;let p=0;TESTS.forEach((t,i)=>{S=mkState();let ok,d;try{[ok,d]=t[1]()}catch(e){ok=false;d=String(e)}if(ok)p++;$('#tr'+i).innerHTML=ok?'<b class="ok">PASS</b>':'<b class="bad">FAIL</b>';$('#td'+i).textContent=d});S=keep;$('#sum').innerHTML=`<b>${p}/${TESTS.length} passed</b>`}
// ---- single site: landing + reporter portal + gated handler portal, driver IDs ----
const DN=['Ravi Kumar','Anita Rao','Suresh N','Meena S','Imran Khan','Divya P','Arjun M','Latha R'];
const DRV=b=>{const n=+String(b).slice(3)||0;return{id:'DRV-'+(100+n%900),name:DN[n%8],phone:'98000'+String(n).padStart(5,'0')}};
const HT=['handler','routing','stats','tests'];let H=false;tab='home';
let pend='handler',lerr='';
function go(k){if(HT.includes(k)&&!H){pend=k;lerr='';tab='login';draw();setTimeout(()=>{const e=$('#hk');e&&e.focus()},0);return}tab=k;draw()}
V.login=()=>`<div class="card" style="max-width:380px;margin:30px auto"><h2>🔒 Handler login</h2><p class="mu">Demo key: <code>handler123</code></p><input id="hk" type="password" placeholder="Handler key" onkeydown="if(event.key==='Enter')doLogin()"><p class="bad">${lerr}</p><button class="p" onclick="doLogin()">Log in</button> <button onclick="go('home')">Cancel</button></div>`;
function doLogin(){if($('#hk').value==='handler123'){H=true;lerr='';tab=pend;draw()}else{lerr='Wrong key, try again.';draw();setTimeout(()=>$('#hk').focus(),0)}}
function ack(id){const r=get(id),d=DRV(r.bus);log(r,`Handler contacted driver ${d.id} ${d.name} (${d.phone})`);r.contacted=true;S.alerts.forEach(a=>{if(a.id===id)a.contacted=true});save();draw()}
function tick(m){S.clock+=m;S.reports.forEach(r=>{const v=r.vehicles.find(v=>v.role==='primary');if(r.status==='Assigned'&&v&&!r.alerted&&S.clock-v.at>=30){r.alerted=true;const d=r.driverId?{...DRV(r.bus),id:r.driverId}:DRV(r.bus);S.alerts.unshift({id:r.id,t:fmt(S.clock),drv:d,ack:false,msg:`${r.id} (${r.full}): vehicle from ${S.depots[v.d].n} has NOT reached the breakdown location after 30 min.`});log(r,`ALERT to handler: 30 min, not arrived. Driver ${d.id}`)}})}
function head(){
 $('#hdr').innerHTML=H?`<span>🕒 <b>${fmt(S.clock)}</b></span><button onclick="A_(tick,10)">+10 min</button><button onclick="A_(tick,30)">+30 min</button><button onclick="toggleAuto()">${auto?'⏸ Stop':'▶ Auto'}</button><button onclick="demo()">Load demo</button><button onclick="S=mkState();save();draw()">Reset</button><button onclick="H=false;if(HT.includes(tab))tab='home';draw()">Logout</button>`:`<button onclick="go('handler')">🔒 Handler login</button>`;
 $('#nav').innerHTML=[['home','Home'],['report','Report'],['mine','My Reports'],['dfa','DFA Lab'],['handler','🔒 Handler'],['routing','🔒 Routing'],['stats','🔒 Analytics'],['tests','🔒 Tests']].map(([k,n])=>`<button class="${tab===k?'on':''}" onclick="go('${k}')">${n}</button>`).join('');
 $('#alerts').innerHTML=H?S.alerts.filter(a=>!a.ack).map(a=>{const d=a.drv||{id:'n/a',name:'-',phone:''};return `<div class="alert"><div>🚨 <b>${a.t}</b> ${esc(a.msg)}<br>👤 Driver <b>${d.id}</b> · ${d.name} · <a href="tel:${d.phone}">📞 ${d.phone}</a></div><div class="row">${a.contacted?"<span class='badge s-Resolved'>✔ Contacted driver</span>":`<button onclick="ack('${a.id}')">📞 Contact driver</button>`}<button class="d" onclick="A_(reroute,'${a.id}')">🚦 Heavy traffic → backup via another route</button></div></div>`}).join(''):''}
const oh=V.handler;V.handler=()=>oh().replace(/<b>(CBT-\d+)<\/b> (BUS\d{4}-ROUTE[A-Z]\d{2}) ·/g,(m,i,f)=>{const d=DRV(f.slice(0,7)),rr=get(i);return `<b>${i}</b> ${f} · 👤 ${(rr&&rr.driverId)||d.id} ${d.name} <a href="tel:${d.phone}">${d.phone}</a> ·`});
V.home=()=>{const R=S.reports,o=R.filter(r=>!['Resolved','Rejected'].includes(r.status)).length;return `<section class="hero"><h1>When a bus breaks down, help should already be on the way.</h1><p>Report a breakdown in seconds. We validate it, classify it and dispatch the nearest available recovery vehicle, then watch the clock so no bus is left waiting.</p><div class="row"><button class="p" onclick="go('report')">🚌 Report a breakdown</button><button onclick="go('handler')">🔒 Handler control room</button></div><p class="mu">${R.length} reports filed · ${o} open right now</p></section>
<div class="grid f">${[['c1','🔎','Strict validation','A DFA and an equivalent regex check every BUS####-ROUTEA## ID, with clear reasons for rejection.'],['c2','🏷️','Five categories','Mechanical, Tyre, Accident, Fuel or Electrical, with a fixed priority rule when signals conflict.'],['c3','🗺️','Smart dispatch','Nearest of 5 depots, overflow to the next one, and priority override for emergencies.'],['c4','⏱️','30-minute watch','Vehicle late? The handler gets the driver ID and number. Heavy traffic? A backup goes via another route.']].map(([c,i,t,d])=>`<div class="card ${c}"><div class="ic">${i}</div><h2>${t}</h2><p class="mu">${d}</p></div>`).join('')}</div>
<div class="card"><h2>How it works</h2><div class="steps">${['Submit','Validate','Classify','Route','Dispatch','Track','Resolve'].map((s,i)=>`<span><b>${i+1}</b>${s}</span>`).join('')}</div></div>`};
// ---- report page: driver ID, location, dispatch route, urgency colours ----
const UC={Low:'#3fa66b',Normal:'#4a8de0',High:'#e0952a',Critical:'#d9483b'};
const ub=p=>`<span class='badge' style='background:${UC[p]}33;color:${UC[p]};border:1px solid ${UC[p]}'>${p}</span>`;
let U='Normal';
function pickU(u){U=u;document.querySelectorAll('.urg button').forEach(b=>b.classList.toggle('sel',b.textContent===u))}
function routeSVG(r){const v=r.vehicles,k=(DIST[r.key[0]]||CENTRAL),p=v[0],b=v[1];if(!p)return'';const t=(d,y)=>`<text x='40' y='${y}' font-size='11' text-anchor='middle' fill='currentColor'>${S.depots[d].n.split(' ')[0]}</text>`;
 return `<svg viewBox='0 0 360 ${b?125:70}' width='100%'><line x1='40' y1='30' x2='318' y2='30' stroke='${UC.Normal}' stroke-width='4' stroke-linecap='round'/>${b?`<path d='M40 95 Q180 80 318 30' fill='none' stroke='${UC.High}' stroke-width='4' stroke-dasharray='8 6'/><circle cx='40' cy='95' r='9' fill='${UC.High}'/>${t(b.d,120)}`:''}<circle cx='40' cy='30' r='9' fill='${UC.Normal}'/>${t(p.d,56)}<text x='320' y='38' font-size='22' text-anchor='middle'>📍</text><text x='180' y='20' font-size='11' text-anchor='middle' fill='currentColor'>${k[p.d]} km · ETA ${Math.max(5,k[p.d]*3)} min</text>${b?`<text x='200' y='88' font-size='11' fill='currentColor'>Backup · ${k[b.d]+3} km via bypass</text>`:''}</svg>`}
function live(){const s=$('#f_id').value,d=dfa(s),rx=RX.test(s);$('#live').innerHTML=s?`<span class='${d.ok?'ok':'bad'}'>${d.ok?'✔ Valid':'✘ '+esc(dfaMsg(s,d))}</span> · DFA ${d.ok?'accept':'reject'} / Regex ${rx?'accept':'reject'}`:'';const b=s.slice(0,7);if(/^BUS\d{4}$/.test(b))$('#f_drv').placeholder='Suggested: '+DRV(b).id+' ('+DRV(b).name+')'}
function doSubmit(){if(!$('#f_loc').value.trim()){$('#resbox').innerHTML='<p class="bad">Breakdown location is required.</p>';return}
 const r=submit({id:$('#f_id').value,reporter:$('#f_rep').value,code:$('#f_code').value,desc:$('#f_desc').value,urgency:U});r.loc=$('#f_loc').value.trim();r.driverId=$('#f_drv').value.trim()||DRV(r.bus).id;last=r.id;save();draw()}
V.report=()=>`<div class='grid'><div class='card'><h2>Submit breakdown report</h2>
<label>Bus / route ID (BUS####-ROUTE<i>A</i>##)</label><input id='f_id' placeholder='BUS1001-ROUTEA12' oninput='live()'><div id='live' class='mu'></div>
<label>Driver ID</label><input id='f_drv' placeholder='Auto-suggested from bus ID, e.g. DRV-101'>
<label>Breakdown location</label><input id='f_loc' placeholder='e.g. Silk Board flyover, near bus stop 14'>
<label>Reporter name (letters only)</label><input id='f_rep' placeholder='e.g. Ravi Kumar' oninput="this.value=this.value.replace(/[^A-Za-z ]/g,'').replace(/ {2,}/g,' ')"><label>Relevant code (ACC, TYR, MEC, FUL, ELE — optional)</label><select id='f_code'><option value=''>None — detect from description</option><option value='ACC'>ACC — Accident / collision</option><option value='TYR'>TYR — Tyre puncture / burst</option><option value='MEC'>MEC — Mechanical (engine, brakes, gearbox)</option><option value='FUL'>FUL — Fuel (out of fuel / diesel)</option><option value='ELE'>ELE — Electrical (battery, wiring, lights)</option></select>
<label>Description</label><textarea id='f_desc' rows='3' placeholder='e.g. Front tyre puncture'></textarea>
<label>Urgency level</label><div class='urg'>${Object.keys(UC).map(u=>`<button type='button' class='${u===U?'sel':''}' style='--uc:${UC[u]}' onclick='pickU(this.textContent)'>${u}</button>`).join('')}</div>
<button class='p' onclick='doSubmit()' style='margin-top:12px'>Submit report</button></div>
<div class='card'><h2>Result &amp; dispatch route</h2><div id='resbox'>${last&&get(last)?res(get(last)):'<p class="mu">Category, urgency, driver, location and the dispatch route appear here.</p>'}</div></div></div>`;
function res(r){if(!r||!r.id)return'';if(r.status==='Rejected')return `<p class='bad'><b>Rejected</b> (${r.id})</p><ul>${r.errors.map(e=>`<li>${esc(e)}</li>`).join('')}</ul>`;
 const d=DRV(r.bus);return `<div style='border-left:5px solid ${UC[r.priority]};padding-left:10px'><p><b>${r.id}</b> ${badge(r.status)} ${ub(r.priority)}</p><p>Category <b>${r.cat||'Unclassified'}</b> · Zone <b>${r.zone||'Unknown'}</b></p><p>🚌 ${esc(r.full)} · 👤 Driver <b>${esc(r.driverId||d.id)}</b>${r.loc?`<br>📍 ${esc(r.loc)}`:''}</p><p>Handler: <b>${esc(r.handler)}</b></p>${r.vehicles.length?`<div class='card' style='margin:6px 0;background:var(--c1)'><b>🧭 Dispatch route</b>${routeSVG(r)}<div class='mu'>${r.vehicles.map(v=>`${S.depots[v.d].n} via ${v.path}`).join(' + ')}</div></div>`:''}${r.note?`<p class='warn'>${esc(r.note)}</p>`:''}<ul class='log'>${r.log.map(l=>`<li>${esc(l)}</li>`).join('')}</ul></div>`}
function rep(r){const p=r.priority;return `<tr><td><b>${r.id}</b><br><span class='mu'>${fmt(r.t)}</span></td><td>${esc(r.full)}<br><span class='mu'>${esc(r.reporter)}${r.driverId?' · '+esc(r.driverId):''}</span>${r.loc?`<br><span class='mu'>📍 ${esc(r.loc)}</span>`:''}</td><td>${r.cat||'<span class="warn">Unclassified</span>'}</td><td>${p?ub(p):'-'}</td><td>${r.zone||'<span class="warn">Unknown</span>'}</td><td>${badge(r.status)}${r.escalated?' <span class="badge bad">escalated</span>':''}</td><td>${esc(r.handler)}${r.vehicles.length?`<br><span class='mu'>${r.vehicles.map(v=>S.depots[v.d].n.split(' ')[0]+(v.role=='backup'?' (backup)':'')).join(', ')}</span>`:''}</td></tr>`}
const oh2=V.handler;V.handler=()=>oh2().replace(/ · (Low|Normal|High|Critical) · /g,(m,p)=>` · ${ub(p)} · `).replace(/<b>(CBT-\d+)<\/b> (BUS\d{4}-ROUTE[A-Z]\d{2}) · 👤/g,(m,i,f)=>{const r=get(i);return `<b>${i}</b> ${f}${r&&r.loc?' 📍 '+esc(r.loc):''} · 👤`});
// ---- handler: driver ID shown everywhere (queues + drivers table) ----
const drvId=r=>r?(r.driverId||DRV(r.bus).id):'';
const oh3=V.handler;V.handler=()=>oh3()
 .replace(/<div>(\d+)\. (CBT-\d+) /g,(m,n,i)=>`<div>${n}. ${i} 👤 <b>${drvId(get(i))}</b> `)
 .replace(/<b>(CBT-\d+)<\/b> (BUS\d{4}-ROUTE[A-Z]\d{2}) — /g,(m,i,f)=>`<b>${i}</b> ${f} 👤 <b>${drvId(get(i))}</b> — `)
 +`<div class='card scroll'><h2>👤 Drivers on reports</h2><table><tr><th>Report</th><th>Bus</th><th>Driver ID</th><th>Name</th><th>Phone</th><th>Location</th><th>Status</th></tr>${S.reports.filter(r=>r.status!=='Rejected').slice().reverse().map(r=>{const d=DRV(r.bus);return `<tr><td>${r.id}</td><td>${esc(r.bus)}</td><td><b>${esc(drvId(r))}</b></td><td>${d.name}</td><td><a href='tel:${d.phone}'>${d.phone}</a></td><td>${esc(r.loc||'-')}</td><td>${r.status}</td></tr>`}).join('')||'<tr><td colspan=7 class=mu>No reports yet</td></tr>'}</table></div>`;
draw();
