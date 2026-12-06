/* @scry.entry
id: code.iris-words-tab-mock-shared~31e72cb6
kind: code
summary: Shared sample data and behavior for the four Iris Words tab mocks. Holds the sample vocabulary (word, meaning, CEFR level, chapter, times heard and said, state seen / learning / mastered, mastery percent, due, on study list), level and chapter totals, the Progress page chrome, the full-screen Word details sheet with the Add to study list toggle and its approved alert copy, and a practice chooser (Flashcards, Quiz, Fill in the blank, der/die/das) where each activity is generated from the due words and auto-graded; in the app these are the existing widgets Iris can also start by voice. Rules: words Iris only said are "seen" and never due unless you add them; adding a seen word moves it into learning and makes it due; practice is capped at 12 a day. Also: words tab mock data, vocabulary states, study list toggle, practice queue, daily review cap, word details sheet, chapters per level
status: draft
weight: 0.4
tags: ["topic:iris", "iris", "mock", "vocabulary", "words-tab", "spaced-repetition"]
rationale: Gives the four layout variants identical data and identical word and practice behavior, so the comparison is only about layout.
applies: editing the words tab mocks, changing sample vocabulary, changing practice queue rules in the mocks
seeded_questions: ["What data do the words tab mocks use?", "words seen vs learning vs study list rules mock", "practice daily cap words tab"]
@scry.entry.end */
(function(){
const LEVELS={
  A1:{total:678,chapters:[
    {name:'Familie und Freunde',total:84,seen:71,mastered:38},
    {name:'Essen und Trinken',total:112,seen:88,mastered:31},
    {name:'Einkaufen',total:96,seen:64,mastered:22},
    {name:'Zahlen und Zeit',total:121,seen:109,mastered:70},
    {name:'Wohnen',total:98,seen:41,mastered:9},
    {name:'Alltag',total:167,seen:96,mastered:28}]},
  A2:{total:1400,chapters:[
    {name:'Reisen und Verkehr',total:214,seen:97,mastered:18},
    {name:'Arbeit und Beruf',total:236,seen:58,mastered:6},
    {name:'Gesundheit',total:171,seen:34,mastered:4},
    {name:'Freizeit und Hobbys',total:259,seen:121,mastered:15},
    {name:'Feste und Feiern',total:148,seen:22,mastered:1},
    {name:'Stadt und Land',total:372,seen:63,mastered:5}]},
  B1:{total:2792,chapters:[
    {name:'Gesellschaft',total:512,seen:41,mastered:2},
    {name:'Medien',total:388,seen:30,mastered:1},
    {name:'Umwelt',total:421,seen:19,mastered:0},
    {name:'Bildung',total:466,seen:27,mastered:1},
    {name:'Gefühle und Meinungen',total:605,seen:52,mastered:3},
    {name:'Wirtschaft',total:400,seen:12,mastered:0}]}
};
// [de, gloss, level, chapter, heard, said, state, pct, due, study, lastDays, example de, example en]
const RAW=[
['die Mutter','mother','A1','Familie und Freunde',31,9,'mastered',94,0,0,1,'Meine Mutter wohnt in Hamburg.','My mother lives in Hamburg.'],
['der Bruder','brother','A1','Familie und Freunde',12,3,'learning',61,1,0,3,'Mein Bruder ist älter als ich.','My brother is older than me.'],
['heiraten','to marry','A1','Familie und Freunde',4,0,'seen',0,0,0,6,'Sie heiraten im Mai.','They are getting married in May.'],
['das Brötchen','bread roll','A1','Essen und Trinken',26,8,'mastered',91,0,0,1,'Zwei Brötchen, bitte.','Two rolls, please.'],
['die Brezel','pretzel','A1','Essen und Trinken',14,5,'learning',72,1,1,1,'Eine Brezel und einen Kaffee.','A pretzel and a coffee.'],
['bestellen','to order','A1','Essen und Trinken',18,4,'learning',48,1,1,1,'Ich möchte bestellen.','I would like to order.'],
['das Frühstück','breakfast','A1','Essen und Trinken',7,1,'learning',35,1,0,2,'Das Frühstück ist fertig.','Breakfast is ready.'],
['der Käse','cheese','A1','Essen und Trinken',9,2,'seen',0,0,0,1,'Ein Käsebrot, bitte.','A cheese sandwich, please.'],
['kosten','to cost','A1','Einkaufen',22,6,'mastered',88,0,0,1,'Was kostet das?','How much does that cost?'],
['die Tüte','bag','A1','Einkaufen',6,1,'learning',40,1,1,2,'Brauchen Sie eine Tüte?','Do you need a bag?'],
['bar','in cash','A1','Einkaufen',5,0,'seen',0,0,0,4,'Ich zahle bar.','I am paying cash.'],
['das Angebot','special offer','A1','Einkaufen',3,0,'seen',0,0,0,9,'Das ist heute im Angebot.','That is on offer today.'],
['gestern','yesterday','A1','Zahlen und Zeit',19,7,'mastered',97,0,0,1,'Gestern war es kalt.','It was cold yesterday.'],
['dann','then','A1','Zahlen und Zeit',40,15,'mastered',99,0,0,1,'Und dann?','And then?'],
['die Uhr','clock; o’clock','A1','Zahlen und Zeit',11,2,'learning',66,0,0,2,'Um acht Uhr.','At eight o’clock.'],
['die Wohnung','apartment','A1','Wohnen',8,2,'learning',52,1,0,3,'Die Wohnung ist hell.','The apartment is bright.'],
['die Miete','rent','A1','Wohnen',4,0,'seen',0,0,0,5,'Die Miete ist zu hoch.','The rent is too high.'],
['frei','free','A1','Alltag',16,4,'mastered',86,0,0,1,'Ist der Platz frei?','Is this seat free?'],
['deshalb','therefore','A2','Alltag',9,1,'learning',22,1,1,1,'Es regnet, deshalb bleibe ich zu Hause.','It is raining, so I am staying home.'],
['der Zug','train','A2','Reisen und Verkehr',13,4,'learning',58,1,0,1,'Wir fahren mit dem Zug.','We are taking the train.'],
['umsteigen','to change (trains)','A2','Reisen und Verkehr',5,1,'learning',30,1,1,2,'Wir müssen in Köln umsteigen.','We have to change in Cologne.'],
['die Verspätung','delay','A2','Reisen und Verkehr',7,0,'seen',0,0,0,2,'Der Zug hat Verspätung.','The train is delayed.'],
['die Kutsche','carriage','A2','Reisen und Verkehr',2,1,'seen',0,0,0,1,'Eine Kutsche, bitte.','A carriage, please.'],
['die Erfahrung','experience','A2','Arbeit und Beruf',6,1,'learning',44,1,0,3,'Ich habe viel Erfahrung.','I have a lot of experience.'],
['der Termin','appointment','A2','Arbeit und Beruf',10,3,'learning',63,0,0,2,'Ich habe morgen einen Termin.','I have an appointment tomorrow.'],
['sich kümmern','to take care of','A2','Gesundheit',4,1,'learning',38,1,1,1,'Ich kümmere mich darum.','I will take care of it.'],
['das Rezept','prescription; recipe','A2','Gesundheit',3,0,'seen',0,0,0,7,'Haben Sie ein Rezept?','Do you have a prescription?'],
['wandern','to hike','A2','Freizeit und Hobbys',8,3,'learning',69,0,0,4,'Am Wochenende wandern wir.','We hike at the weekend.'],
['das Wiederhören','goodbye (phone)','A2','Freizeit und Hobbys',5,1,'learning',28,1,0,1,'Auf Wiederhören!','Goodbye!'],
['der Feiertag','public holiday','A2','Feste und Feiern',3,0,'seen',0,0,0,8,'Morgen ist Feiertag.','Tomorrow is a public holiday.'],
['die Geschwindigkeitsbegrenzung','speed limit','B1','Gesellschaft',2,0,'seen',0,0,0,1,'Hier gilt eine Geschwindigkeitsbegrenzung.','There is a speed limit here.'],
['international','international','B1','Gesellschaft',6,2,'learning',75,0,0,1,'Das ist eine internationale Firma.','That is an international company.'],
['die Nachricht','message; news','B1','Medien',9,2,'learning',57,1,0,2,'Hast du meine Nachricht gelesen?','Did you read my message?'],
['der Abfall','waste','B1','Umwelt',2,0,'seen',0,0,0,6,'Wohin mit dem Abfall?','Where does the waste go?'],
['obwohl','although','B1','Gefühle und Meinungen',7,1,'learning',33,1,1,1,'Obwohl es spät ist, bin ich wach.','Although it is late, I am awake.'],
['meiner Meinung nach','in my opinion','B1','Gefühle und Meinungen',4,2,'learning',51,1,0,3,'Meiner Meinung nach ist das gut.','In my opinion that is good.'],
['der Followspot','followspot (stage light)','—','Outside the word lists',3,0,'seen',0,0,0,1,'Der Followspot ist zu hell.','The followspot is too bright.'],
['das Gaffa','gaffer tape','—','Outside the word lists',2,0,'seen',0,0,0,1,'Gib mir mal das Gaffa.','Hand me the gaffer tape.']
];
const WORDS=RAW.map((r,i)=>({id:i,de:r[0],gloss:r[1],lvl:r[2],ch:r[3],heard:r[4],said:r[5],state:r[6],pct:r[7],due:!!r[8],study:!!r[9],last:r[10],exde:r[11],exen:r[12]}));
const SEEN_TOTAL=1493, SEEN_WEEK=23, CAP=12;

const I={
  back:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>',
  chev:'<svg class="chev" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>',
  x:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  search:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  bm:'<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  bmOn:'<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>',
  play:'<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 5v14l11-7z"/></svg>',
  plus:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  check:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  circleCheck:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><path d="M22 4L12 14.01l-3-3"/></svg>',
  rotate:'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>'
};
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const ago=d=>d<=1?'today':d===2?'yesterday':d+' days ago';
const stateLabel={seen:'Seen',learning:'Learning',mastered:'Mastered'};
const mcolor=p=>p>=80?'var(--ok)':p>=40?'var(--alm)':'var(--accent)';
const listeners=new Set();
function changed(){listeners.forEach(f=>f())}
function practiceQueue(){
  // Only words you practiced or chose come due; words Iris merely said stay "seen".
  return WORDS.filter(w=>w.due&&(w.state!=='seen'||w.study)).sort((a,b)=>a.pct-b.pct).slice(0,CAP);
}
function dueTotal(){return WORDS.filter(w=>w.due&&(w.state!=='seen'||w.study)).length}
function toggleStudy(w){
  w.study=!w.study;
  if(w.study&&w.state==='seen'){w.state='learning';w.pct=0;w.due=true}
  changed();
  return w.study;
}
function sortWords(arr,mode){
  const a=arr.slice();
  if(mode==='weakest')a.sort((x,y)=>x.pct-y.pct);
  else if(mode==='strongest')a.sort((x,y)=>y.pct-x.pct);
  else if(mode==='recent')a.sort((x,y)=>x.last-y.last);
  else if(mode==='heard')a.sort((x,y)=>y.heard-x.heard);
  else if(mode==='az')a.sort((x,y)=>x.de.replace(/^(der|die|das|sich) /,'').localeCompare(y.de.replace(/^(der|die|das|sich) /,''),'de'));
  else if(mode==='due')a.sort((x,y)=>(y.due-x.due)||(x.pct-y.pct));
  return a;
}
function chrome(root){
  root.innerHTML=`<div class="ph"><button class="back" type="button" aria-label="Back to chat">${I.back}</button><h1>Progress</h1><span class="pill">German</span></div>
  <div class="ptabs" role="tablist"><button type="button" role="tab" aria-selected="false">Overview</button><button type="button" role="tab" aria-selected="true">Words</button><button type="button" role="tab" aria-selected="false">Lessons</button><button type="button" role="tab" aria-selected="false">World</button></div>
  <div class="scroll" id="content"></div>`;
  return root.querySelector('#content');
}
function wordRow(w,opts={}){
  const right=opts.right||'mastery';
  let r='';
  if(right==='mastery'&&w.state!=='seen')r=`<span class="pct">${w.pct}%</span><span class="mbar"><i style="width:${w.pct}%;background:${mcolor(w.pct)}"></i></span>`;
  else if(right==='mastery')r=`<span class="meta">seen</span>`;
  else if(right==='heard')r=`<span class="meta">seen ${w.heard}× · used ${w.said}×</span>`;
  else if(right==='dot')r=`<span class="dot st-${w.state}" title="${stateLabel[w.state]}"></span>`;
  const meta=opts.meta===false?'':`<span class="meta">${w.lvl} · ${esc(w.ch)}${w.due&&(w.state!=='seen'||w.study)?' · revisit today':''}</span>`;
  return `<button class="wrow" type="button" data-id="${w.id}"><span class="w"><span class="de" lang="de">${esc(w.de)}</span><span class="en">${esc(w.gloss)}</span>${meta}</span><span class="right">${r}${I.chev}</span></button>`;
}
function bindRows(scope){scope.querySelectorAll('.wrow[data-id]').forEach(b=>b.addEventListener('click',()=>openWord(WORDS[+b.dataset.id])))}
function openWord(w){
  const app=document.querySelector('.app');
  const L=document.createElement('div');L.className='layer';L.setAttribute('role','dialog');L.setAttribute('aria-label','Word details');
  let alert=false;
  function render(){
    const on=w.study;
    L.innerHTML=`<div class="lt"><span class="t">Word details</span><button class="ic" type="button" aria-label="Close">${I.x}</button></div>
    <div class="wd"><h2 lang="de">${esc(w.de)} ${w.lvl!=='—'?`<span class="lvl">${w.lvl}</span>`:''}</h2><div class="gl">${esc(w.gloss)}</div>
    <div class="stats"><div class="stat"><b>${w.heard}×</b><span>times seen</span></div><div class="stat"><b>${w.said}×</b><span>times you used it</span></div><div class="stat"><b>${w.state==='seen'?'—':w.pct+'%'}</b><span>${stateLabel[w.state]}</span></div></div>
    <div class="sub">${esc(w.ch)} · last seen ${ago(w.last)}${w.due&&(w.state!=='seen'||w.study)?' · revisit today':''}</div>
    <div class="ex"><i lang="de">${esc(w.exde)}</i><span>${esc(w.exen)}</span></div>
    ${alert&&on?`<div class="alert" role="status">${I.circleCheck}<span>Added "${esc(w.de)}" to your study list. Iris will work it into your conversations.</span></div>`:''}</div>
    <div class="foot"><button class="cta ghost add" type="button" aria-pressed="${on}">${on?I.check+' On your study list':I.plus+' Add to study list'}</button></div>`;
    L.querySelector('.ic').onclick=()=>{L.remove();changed()};
    L.querySelector('.add').onclick=()=>{alert=toggleStudy(w);render()};
  }
  render();app.appendChild(L);
}
function startPractice(opts={}){
  // Practice opens a choice of activities, each generated from the due words. In the app these are the
  // existing widgets (flashcards, generated quiz, fill-in-the-blank, gender pick) that Iris can also start by voice.
  const q=(opts.words||practiceQueue()).slice(0,CAP);if(!q.length)return;
  const setName=opts.title||'Words to revisit';
  const app=document.querySelector('.app');
  const L=document.createElement('div');L.className='layer';L.setAttribute('role','dialog');L.setAttribute('aria-label','Practice');
  const shuffle=a=>a.map(x=>[Math.random(),x]).sort((p,r)=>p[0]-r[0]).map(x=>x[1]);
  const art=w=>(w.de.match(/^(der|die|das) /)||[])[1];
  const bare=w=>w.de.replace(/^(der|die|das|sich) /,'');
  const others=(w,n,key)=>shuffle(WORDS.filter(o=>o.id!==w.id&&key(o)!==key(w))).slice(0,n).map(key);
  const norm=s=>s.toLowerCase().replace(/[.,!?;:()’']/g,'').replace(/\s+/g,' ').trim();
  const nouns=q.filter(art);
  const ACTS0=[
    {id:'typed',name:'Type the meaning',desc:'See the German word, type what it means',icon:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/></svg>',words:q,
      make:w=>({w,label:'Type the meaning',prompt:`<b lang="de">${esc(w.de)}</b>`,sub:'What does it mean?',type:true,check:a=>{const g=norm(w.gloss).replace(/^to /,'');return norm(a).replace(/^to /,'').length>1&&(g.split(/;|,/).map(x=>x.trim().replace(/^to /,'')).some(x=>x&&(norm(a).replace(/^to /,'')===x||x.includes(norm(a).replace(/^to /,''))&&norm(a).length>3)))},answer:w.gloss})},
    {id:'quiz',name:'Quiz',desc:'Mixed questions: meaning, German word, article',icon:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M10 6h11M10 12h11M10 18h11"/><path d="m3 6 1.5 1.5L7 5M3 12l1.5 1.5L7 11M3 18l1.5 1.5L7 17"/></svg>',words:q,
      make:(w,i)=>art(w)&&i%3===0?{w,label:'Article',prompt:`<b lang="de">___ ${esc(bare(w))}</b>`,sub:esc(w.gloss),opts:['der','die','das'],answer:art(w),row3:true,de:true}:i%2?{w,label:'German word',prompt:`How do you say <b>“${esc(w.gloss)}”</b>?`,opts:shuffle([w.de,...others(w,3,o=>o.de)]),answer:w.de,de:true}:{w,label:'Meaning',prompt:`What does <b lang="de">${esc(w.de)}</b> mean?`,opts:shuffle([w.gloss,...others(w,3,o=>o.gloss)]),answer:w.gloss}},
    {id:'blank',name:'Fill in the blank',desc:'Type the missing word in a sentence',icon:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h4M16 7h4M4 17h16"/><path d="M10 12h4"/></svg>',words:q.filter(w=>w.exde.toLowerCase().includes(bare(w).toLowerCase().slice(0,5))),
      make:w=>{const b=bare(w);const re=new RegExp(b.slice(0,Math.max(4,b.length-2))+'\\S*','i');const hit=(w.exde.match(re)||[b])[0];
        return {w,label:'Fill in the blank',prompt:`<span lang="de">${esc(w.exde.replace(hit,'_____'))}</span>`,sub:esc(w.exen),type:true,check:a=>norm(a)===norm(hit)||norm(a)===norm(b),answer:hit}}},
    {id:'gender',name:'der, die, das',desc:'Pick the article for each noun',icon:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="12" r="3"/><circle cx="12" cy="12" r="3"/><circle cx="18" cy="12" r="3"/></svg>',words:nouns,
      make:w=>({w,label:'Article',prompt:`<b lang="de">___ ${esc(bare(w))}</b>`,sub:esc(w.gloss),opts:['der','die','das'],answer:art(w),row3:true,de:true})}
  ];
  const FLASH={id:'flash',name:'Flashcards',desc:'See the German word, tap its meaning',icon:'<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="6" width="14" height="14" rx="2"/><path d="M7 3h12a2 2 0 0 1 2 2v12"/></svg>',words:q,
    make:w=>({w,label:'',big:true,prompt:`<span lang="de">${esc(w.de)}</span>`,opts:shuffle([w.gloss,...others(w,3,o=>o.gloss)]),answer:w.gloss,auto:true})};
  const ACTS=[ACTS0[1],FLASH,ACTS0[2],ACTS0[3],ACTS0[0]];
  function chooser(){
    L.innerHTML=`<div class="lt"><span class="t">Practice</span><button class="ic" type="button" aria-label="Close">${I.x}</button></div>
    <div class="wd"><div class="sub">${esc(setName)} \u00b7 ${q.length} word${q.length===1?'':'s'}. Pick how you want to practice them.</div>
    <div class="acts">${ACTS.map(a=>`<button class="act" type="button" data-a="${a.id}" ${a.words.length?'':'disabled'}><span class="ai">${a.icon}</span><span class="at"><b>${a.name}</b><span>${a.desc}</span></span><span class="an">${a.words.length}</span>${I.chev}</button>`).join('')}</div></div>`;
    L.querySelector('.ic').onclick=()=>{L.remove();changed()};
    L.querySelectorAll('[data-a]').forEach(b=>b.onclick=()=>run(ACTS.find(a=>a.id===b.dataset.a)));
  }
  function run(act){
    const items=act.words.map((w,i)=>act.make(w,i));
    let i=0,picked=null;const results=[];
    function grade(it,ans,good){const w=it.w;if(w.state==='seen')w.state='learning';if(good){w.pct=Math.min(100,w.pct+15);if(w.pct>=80)w.state='mastered'}else w.pct=Math.max(0,w.pct-10);w.due=false;w.last=1;results.push({w,ok:good});picked=ans;step();if(it.auto)setTimeout(()=>{i++;picked=null;step()},400)}
    function step(){
      if(i>=items.length){
        const right=results.filter(r=>r.ok).length;
        L.innerHTML=`<div class="lt"><span class="t">${esc(act.name)}</span><button class="ic" type="button" aria-label="Close">${I.x}</button></div><div class="pbar"><i style="width:100%"></i></div>
        <div class="wd"><div style="text-align:center;padding:8px 0"><div class="big">${right} / ${items.length}</div><div class="sub">correct · mastery updated</div></div>
        <div class="list" style="margin:0 -16px">${results.map(r=>`<div class="wrow" style="cursor:default"><span style="color:${r.ok?'var(--ok)':'#d07a55'};display:flex">${r.ok?I.check:I.x}</span><span class="w"><span class="de" lang="de">${esc(r.w.de)}</span><span class="en">${esc(r.w.gloss)}</span><span class="meta">${r.ok?'next revisit in a few days':'revisit again tomorrow'}</span></span><span class="right"><span class="pct">${r.w.pct}%</span><span class="mbar"><i style="width:${r.w.pct}%;background:${mcolor(r.w.pct)}"></i></span></span></div>`).join('')}</div></div>
        ${!opts.words&&practiceQueue().length?`<div class="foot"><button class="cta keep" type="button" style="margin-bottom:10px">${I.play} Keep going \u00b7 ${practiceQueue().length} more to revisit</button><div class="two"><button class="cta ghost again" type="button">Another activity</button><button class="cta ghost done" type="button">Back to words</button></div></div>`:`<div class="foot two"><button class="cta ghost again" type="button">Another activity</button><button class="cta done" type="button">Back to words</button></div>`}`;
        L.querySelector('.ic').onclick=L.querySelector('.done').onclick=()=>{L.remove();changed()};
        L.querySelector('.again').onclick=()=>{L.remove();changed();startPractice({words:q,title:setName})};
        const kg=L.querySelector('.keep');if(kg)kg.onclick=()=>{L.remove();changed();startPractice({act:act.id})};
        return;
      }
      const it=items[i], done=picked!=null, last=results[results.length-1], ok=done&&last.ok;
      let body='';
      if(it.type){
        body=`<form class="typed" autocomplete="off"><input id="ans" type="text" ${it.de!==false?'lang="de"':''} placeholder="Type your answer" aria-label="Your answer" ${done?'disabled':''} value="${done?esc(picked):''}"><button class="cta" type="submit" ${done?'disabled':''}>Check</button></form>`;
      }else{
        body=`<div class="opts ${it.row3?'row3':''}">${it.opts.map(o=>{let cls='',mark='';if(done){if(o===it.answer){cls=' ok';mark=I.check}else if(o===picked){cls=' bad';mark=I.x}}return `<button class="opt${cls}" type="button" data-o="${esc(o)}" ${done?'disabled':''} ${it.de?'lang="de"':''}><span>${esc(o)}</span>${mark}</button>`}).join('')}</div>`;
      }
      L.innerHTML=`<div class="lt"><span class="t">${esc(act.name)}</span><span class="sub" style="margin-right:4px">${i+1} / ${items.length}</span><button class="ic" type="button" aria-label="Close">${I.x}</button></div><div class="pbar"><i style="width:${i/items.length*100}%"></i></div>
      <div class="wd">${it.label?`<span class="label">${esc(it.label)}</span>`:''}<div class="qtext${it.big?' fcword':''}">${it.prompt}</div>${it.sub?`<div class="sub">${it.sub}</div>`:''}${body}
      ${done&&!it.auto?`<div class="fb ${ok?'ok':'bad'}">${ok?'Richtig!':`It’s <b ${it.de!==false&&!it.type?'lang="de"':''}>${esc(it.answer)}</b>.`} <span class="sub">${esc(it.w.de)} · ${esc(it.w.gloss)}</span></div>`:''}</div>
      ${it.auto?'':`<div class="foot"><button class="cta next" type="button" ${done?'':'disabled'}>${i===items.length-1?'See results':'Next'}</button></div>`}`;
      L.querySelector('.ic').onclick=()=>{L.remove();changed()};
      L.querySelectorAll('.opt').forEach(b=>b.onclick=()=>{if(picked==null)grade(it,b.dataset.o,b.dataset.o===it.answer)});
      const f=L.querySelector('form.typed');if(f){f.onsubmit=e=>{e.preventDefault();if(picked!=null)return;const v=L.querySelector('#ans').value.trim();if(!v)return;grade(it,v,it.check(v))};if(!done)L.querySelector('#ans').focus()}
      const nx=L.querySelector('.next');if(nx)nx.onclick=()=>{if(picked==null)return;i++;picked=null;step()};
    }
    step();
  }
  if(opts.act){const a=ACTS.find(x=>x.id===opts.act);if(a&&a.words.length)run(a);else chooser()}else chooser();
  app.appendChild(L);
}

function pushLayer(title,build){
  const app=document.querySelector('.app');
  const L=document.createElement('div');L.className='layer';
  const draw=()=>{L.innerHTML=`<div class="lt left"><button class="ic" type="button" aria-label="Back">${I.back}</button><span class="t">${esc(title)}</span></div><div class="scroll"></div>`;
    L.querySelector('.ic').onclick=()=>{L.remove();listeners.delete(draw);changed()};build(L.querySelector('.scroll'));};
  listeners.add(draw);draw();app.appendChild(L);
}
window.W={WORDS,LEVELS,SEEN_TOTAL,SEEN_WEEK,CAP,I,esc,ago,mcolor,stateLabel,practiceQueue,dueTotal,toggleStudy,sortWords,chrome,wordRow,bindRows,openWord,startPractice,pushLayer,onChange:f=>listeners.add(f)};
})();
