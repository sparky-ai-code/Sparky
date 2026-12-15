import { weeklyOutput, formatEnergy } from './forecast.js';
import { files } from './changes.js';

// Only the Helio sample is available. No account, remote model, file or storage API.
const week = weeklyOutput();
const dayNames = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const previous = [21, 34, 24, 39, 34, 41, 45];
const sum = (values) => values.reduce((a, b) => a + b, 0);
const total = sum(week.map(d => d.value));
const lastTotal = sum(previous);
const peak = week.findIndex(d => d.isPeak);
const lowest = week.findIndex(d => d.value === Math.min(...week.map(x => x.value)));
const output = (day, unit) => value(week[day].value, unit, true) + ' ' + unit;
const initial = () => ({ day: peak, unit: 'kWh', contrast: false, compare: false, summary: false });

function value(kwh, unit, decimal=false) {
  if (unit === 'Wh') return Math.round(kwh * 1000).toLocaleString('en-US');
  if (unit === 'MWh') return (kwh / 1000).toFixed(Number.isInteger(kwh) ? 3 : 4);
  return decimal ? formatEnergy(kwh).split(' ')[0] : String(kwh);
}

const samples = [
  { title: 'Build the solar dashboard', time:'56s' },
  { title: 'Wire up the forecast API', time:'2m 24s', compare:true,
    request: 'Compare this week’s solar output with last week.',
    reply: 'The sample data shows 268 kWh this week and 238 kWh last week, up 12.6%. The thinner bars are last week’s readings. Select a day to compare both weeks.' },
  { title: 'Audit chart accessibility', time:'38s', contrast:true,
    request: 'Make the chart easier to read without relying on color.',
    reply: 'I’ve outlined the selected bar and increased the contrast. Each day has a text label with its output. Use the left and right keys on the chart to inspect the other days.' },
  { title: 'Add a weekly summary', time:'1m 36s', summary:true,
    request: 'How much power came from the weekend?',
    reply: 'Saturday and Sunday produced 100 kWh together, or 37.3% of the week. I’ve put the weekday and weekend totals under the chart.' }
];

function thread(sample) {
  const { title, time, request, reply, ...view } = sample;
  return { title, time, request, reply, view:{ ...initial(), ...view }, draft:'', turns:[], file:0 };
}

// A constrained local command parser, not a chat service. User text never becomes markup.
export function interpret(text, current) {
  const q = text.trim().toLowerCase().replace(/[-‐–]/g, ' ');
  const v = { ...current };
  if (/^(?:please )?(?:start over|reset(?: (?:demo|everything))?)[.! ]*$/.test(q)) return { action:'reset' };
  if (/\b(?:diff|source|code|changed files|changes made)\b/.test(q)) {
    const file = /\b(?:test|tests)\b/.test(q) ? 2 : /\b(?:theme|css|styles)\b/.test(q) ? 1 : 0;
    return { action:'diff', file, reply:'Here’s the original sample diff for ' + files[file].name + '.' };
  }
  const parts = [];
  const units = [...q.matchAll(/\b(kwh|kilowatt ?hours?|mwh|megawatt ?hours?|wh|watt ?hours?)\b/g)];
  if (units.length || /\b(?:toggle|switch|convert|change) (?:the )?units?\b/.test(q)) {
    const target = units.at(-1)?.[1][0];
    v.unit = target === 'm' ? 'MWh' : target === 'k' ? 'kWh' : target === 'w' ? 'Wh' : current.unit === 'kWh' ? 'Wh' : 'kWh';
    parts.push('The week totals ' + value(total, v.unit) + ' ' + v.unit + '. I’ve converted the chart and summary, too.');
  }
  if (/\b(?:contrast|accessibility|accessible|legible)\b/.test(q)) {
    v.contrast = !/\b(?:off|normal|regular|lower|less|remove|disable|turn down)\b/.test(q);
    parts.push(v.contrast ? 'High contrast is on. The selected day also has a dark outline.' : 'The chart is back to its original colors.');
  }
  if (/\b(?:compare|comparison|last week|previous week|this week only|hide comparison)\b/.test(q)) {
    v.compare = !/\b(?:hide|only|stop|off|disable|remove|without|no)\b/.test(q);
    v.summary = false;
    parts.push(v.compare ? 'This week is up 12.6% from ' + value(lastTotal,v.unit) + ' ' + v.unit + '. The thin bars show last week.' : 'Only this week’s readings are visible now.');
  }
  if (/\b(?:weekly summary|weekend|weekday|weekdays|summary)\b/.test(q)) {
    v.summary = !/\b(?:hide|remove|off)\b/.test(q);
    v.compare = false;
    parts.push(v.summary ? 'The weekend produced ' + value(week[5].value+week[6].value, v.unit) + ' ' + v.unit + ', or 37.3% of the week.' : 'Daily statistics are back below the chart.');
  }
  let chosen = dayNames.findIndex((day, n) => new RegExp('\\b(?:' + day.toLowerCase() + '|' + week[n].day.toLowerCase() + ')\\b').test(q));
  if (chosen < 0 && /\b(?:lowest|worst|minimum|weakest|least)\b/.test(q)) chosen = lowest;
  if (chosen < 0 && /\b(?:peak|best|highest|maximum|strongest|most productive|top day)\b/.test(q)) chosen = peak;
  if (chosen >= 0) {
    v.day = chosen;
    v.summary = false;
    parts.push(dayNames[chosen] + ' is highlighted at ' + output(chosen, v.unit) + (chosen === peak ? ', the week’s peak.' : '.'));
  }
  if (parts.length) return { action:'update', view:v, reply:parts.join(' ') };
  if (/\b(?:preview|dashboard|helio)\b/.test(q) && /\b(?:open|back|return|show|see|view)\b/.test(q))
    return { action:'preview', reply:'The Helio preview is open.' };
  return { action:'help', reply:'This local demo uses sample replies. Try “Highlight Tuesday”, “Show Wh”, “Compare weeks”, “High contrast”, “Weekly summary” or “Show diff”.' };
}

export function mount(doc) {
  const $ = selector => doc.querySelector(selector);
  const app = $('#sd-demo');
  if (!app || app.dataset.ready) return;
  const all = selector => [...app.querySelectorAll(selector)];
  const input = $('#sd-input');
  const history = $('#sd-history');
  const preview = $('#sd-helio');
  const diff = $('#sd-diff');
  const threads = $('#sd-thread-list');
  const status = $('#sd-status');
  const make = (tag, className='', text='') => {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    element.textContent = text;
    return element;
  };
  const button = (className, text) => {
    const element = make('button',className,text);
    element.type = 'button';
    return element;
  };
  const pressed = (el, on) => el.setAttribute('aria-pressed',String(on));
  const focus = el => el.focus({preventScroll:true});
  const announce = text => { status.textContent = text; };
  let list;
  let active;
  const selected = () => list[active];

  function panel(name) {
    app.dataset.panel = name;
    // A compact screen keeps the history hidden while the preview is active.
    if (name==='chat' && selected().turns.length) history.scrollTop = history.scrollHeight;
    all('.sd-phone [data-panel-target]').forEach(b => pressed(b,b.dataset.panelTarget === name));
  }
  function outputTab(showDiff) {
    preview.hidden = showDiff;
    diff.hidden = !showDiff;
    pressed($('#sd-open-diff'),showDiff);
    pressed($('#sd-open-helio'),!showDiff);
    if (showDiff) renderFile(selected().file);
  }
  function renderFile(index) {
    selected().file = index;
    const file = files[index];
    all('#sd-diff-list button').forEach((b,i)=>pressed(b,i===index));
    $('#sd-filename').textContent = file.name + '   +' + file.added + '  −' + file.deleted;
    $('#sd-lines').replaceChildren(...file.lines.map(line => {
      const style = ({'+':'sd-add','-':'sd-sub','@':'sd-hunk'})[line.charAt(0)] || '';
      return make('span',style,line || ' ');
    }));
    $('.sd-diff-scroll').scrollTop = 0;
  }
  function openDiff(index) {
    selected().file = index;
    panel('preview');
    outputTab(true);
    focus($('#sd-open-diff'));
    announce('Showing changes to ' + files[index].name);
  }
  files.forEach((file,i)=>{
    const b = button('',file.name.replace(/^src\//,''));
    b.addEventListener('click',()=>{renderFile(i); announce('Showing changes to ' + file.name);});
    $('#sd-diff-list').append(b);
  });

  function chooseDay(index) {
    const view = selected().view;
    view.day = index;
    view.summary = false;
    renderChart();
    announce(chartLabel(index));
  }
  const bars = week.map((reading,index)=>{
    const d = button('sd-day','');
    const stem = make('span','sd-stem');
    stem.style.setProperty('--value',String(reading.height));
    stem.style.setProperty('--last',String(previous[index] / reading.value * 100)+'%');
    stem.append(make('b'),make('i'));
    d.append(stem,make('span','',reading.day));
    d.addEventListener('click',()=>chooseDay(index));
    d.addEventListener('keydown',event=>{
      const next = { ArrowLeft:(index+6)%7, ArrowRight:(index+1)%7, Home:0, End:6 }[event.key];
      if (typeof next !== 'number') return;
      event.preventDefault();
      focus(bars[next]);
      chooseDay(next);
    });
    $('#sd-bars').append(d);
    return d;
  });
  function chartLabel(index) {
    const v = selected().view;
    return dayNames[index] + ': ' + output(index,v.unit) + (index===peak?', peak':'') +
      (v.compare ? '; last week ' + value(previous[index],v.unit) + ' ' + v.unit : '');
  }
  function renderChart() {
    const v = selected().view;
    preview.dataset.unit = v.unit;
    preview.classList.toggle('sd-strong',v.contrast);
    pressed($('#sd-contrast'),v.contrast);
    all('[data-units]').forEach(el=>{el.textContent = v.unit;});
    $('#sd-total').textContent = value(total,v.unit);
    const nextUnits = v.unit === 'kWh' ? 'Wh' : 'kWh';
    $('#sd-unit').title = 'Switch to ' + nextUnits;
    $('#sd-unit').setAttribute('aria-label', v.unit + '. Switch to ' + nextUnits);
    $('[data-ask=units]').textContent='Show ' + nextUnits;
    $('[data-ask=day]').textContent=v.day === 4 ? 'Highlight peak' : 'Highlight Friday';
    $('[data-ask=compare]').textContent=v.compare ? 'This week only' : 'Compare weeks';
    $('#sd-highlight').textContent = v.day === peak ? 'Peak on Sunday' : dayNames[v.day] + ' selected';
    $('#sd-bars').classList.toggle('sd-comparing',v.compare);
    week.forEach((reading,index)=>{
      const b = bars[index];
      pressed(b,v.day===index);
      b.setAttribute('aria-label',chartLabel(index));
      b.title = chartLabel(index);
      b.querySelector('b').textContent = v.unit === 'Wh' ? reading.value + 'k' : value(reading.value,v.unit).replace(/^0\./,'.');
    });
    let stats = ['Daily average',total / week.length,v.day===peak?'Peak production':dayNames[v.day],week[v.day].value];
    if (v.summary) stats = ['Weekdays',sum(week.slice(0,5).map(d=>d.value)),'Weekend',week[5].value+week[6].value];
    if (v.compare) stats = [week[v.day].day+' last week',previous[v.day],week[v.day].day+' this week',week[v.day].value];
    $('#sd-a-label').textContent = stats[0];
    $('#sd-a').textContent = value(stats[1],v.unit,true);
    $('#sd-b-label').textContent = stats[2];
    $('#sd-b').textContent = value(stats[3],v.unit,true);
    $('#sd-chart-tip').textContent = v.compare ? 'Thin bars show last week’s readings.' : 'Select a day to inspect its output.';
  }

  function renderThreads() {
    threads.replaceChildren();
    list.forEach((item,index)=>{
      const b = button('sd-thread','');
      b.append(make('span','',item.title));
      b.append(make('span','sd-branch',index < samples.length ? 'helio · main' : 'helio · local'));
      const line = make('small');
      if (item.time) {
        const done = make('span','sd-done','Done');
        const icon = doc.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('aria-hidden','true');
        const use = doc.createElementNS('http://www.w3.org/2000/svg','use');
        use.setAttribute('href','#sd-check-icon');
        icon.append(use);
        done.prepend(icon);
        line.append(done,' · '+item.time);
      } else line.textContent = 'Demo chat';
      b.append(line);
      b.setAttribute('aria-label',item.title);
      pressed(b,index===active);
      b.addEventListener('click',()=>{selectThread(index); announce(item.title);});
      threads.append(b);
    });
  }
  function turn(user,reply,isNew=false) {
    const prompt = make('p','sd-user',user);
    const response = make('p',isNew?'sd-new-turn':'',reply);
    $('#sd-turns').append(prompt,response);
  }
  function inputChanged() {
    selected().draft = input.value;
    $('#sd-send').disabled=!input.value.trim();
  }
  function selectThread(index, activePanel='chat') {
    active = index;
    const item = selected();
    $('#sd-title').textContent = item.title;
    $('#sd-intro').hidden = index !== 0;
    $('#sd-files').hidden = index >= samples.length;
    const intro = $('#sd-thread-intro');
    intro.hidden = index === 0;
    intro.replaceChildren();
    if (item.request) intro.append(make('p','sd-user',item.request));
    if (item.reply) intro.append(make('p','',item.reply));
    $('#sd-turns').replaceChildren();
    item.turns.forEach(({user,reply})=>turn(user,reply));
    input.value=item.draft;
    inputChanged();
    all('.sd-thread').forEach((b,i)=>pressed(b,i===index));
    panel(activePanel);
    outputTab(false);
    renderChart();
    history.scrollTop = item.turns.length ? history.scrollHeight : 0;
    $('.sd-dashboard').scrollTop = 0;
    if (activePanel === 'chat' && doc.defaultView.matchMedia?.('(max-width:64rem)').matches) focus(history);
  }
  function newChat() {
    let index = list.findIndex((item,i)=>i>=samples.length && !item.turns.length && !item.draft);
    if (index<0) {
      index = list.length;
      list.push(thread({title:'New chat' + (index === samples.length ? '' : ' ' + (index-samples.length+1)),
        reply:'Try changing Helio’s weekly solar dashboard. Ask to highlight a day, change units, compare weeks or show the diff.'}));
      renderThreads();
    }
    selectThread(index);
    threads.scrollTop = threads.scrollHeight;
    focus(input);
    announce('New Helio demo chat');
  }
  function reset() {
    list = samples.map(thread);
    active = 0;
    renderThreads();
    threads.scrollTop = 0;
    selectThread(0,'preview');
    announce('Demo reset. Sunday is the peak at 51 kilowatt-hours.');
  }

  function send(text) {
    const user = text.trim().slice(0,240);
    if (!user) return;
    const item=selected();
    const result = interpret(user,item.view);
    if (result.action === 'reset') {reset();return;}
    if (result.view) item.view=result.view;
    item.turns.push({user,reply:result.reply});
    turn(user,result.reply,true);
    // Bounded in-memory transcript; nothing is written to browser storage.
    if (item.turns.length>30) {
      item.turns.shift();
      $('#sd-turns').firstChild.remove();
      $('#sd-turns').firstChild.remove();
    }
    renderChart();
    if (result.action==='diff') openDiff(result.file);
    else if (result.action==='help') panel('chat');
    else { panel('preview'); outputTab(false); }
    history.scrollTop = history.scrollHeight;
    announce(result.reply);
  }
  all('[data-panel-target]').forEach(b=>b.addEventListener('click',()=>{
    const name = b.dataset.panelTarget;
    panel(name);
    if (name==='preview') outputTab(false);
    if (!b.closest('.sd-phone')) focus(name==='threads'?$('.sd-thread[aria-pressed=true]'):history);
  }));
  all('[data-file]').forEach(b=>b.addEventListener('click',()=>openDiff(Number(b.dataset.file))));
  all('[data-diff]').forEach(b=>b.addEventListener('click',()=>openDiff(selected().file)));
  all('[data-helio]').forEach(b=>b.addEventListener('click',()=>{
    outputTab(false);
    focus($('#sd-open-helio'));
    announce('Helio preview');
  }));
  all('[data-new]').forEach(b=>b.addEventListener('click',newChat));
  all('[data-reset]').forEach(b=>b.addEventListener('click',reset));
  all('[data-ask]').forEach(b=>b.addEventListener('click',()=>send(b.textContent)));
  $('#sd-unit').addEventListener('click',()=>send($('[data-ask=units]').textContent));
  $('#sd-contrast').addEventListener('click',()=>send(selected().view.contrast?'Normal contrast':'High contrast'));
  input.addEventListener('input',inputChanged);
  $('#sd-compose').addEventListener('submit',e=>{
    e.preventDefault();
    const text=input.value;
    input.value='';
    inputChanged();
    send(text);
    if (doc.defaultView.matchMedia?.('(max-width:47rem)').matches) input.blur();
  });
  app.addEventListener('keydown',e=>{
    if (e.key!=='Escape') return;
    if (!diff.hidden) { outputTab(false); focus($('#sd-open-helio')); }
    else if (app.dataset.panel==='threads') { panel('chat'); focus(history); }
  });

  reset();
  const original = $('#sd-original');
  original.querySelector('img').hidden = true;
  original.querySelector('span').hidden = false;
  $('#note-preview').replaceChildren('Try a prompt, select a bar or inspect the diff. ',original);
  app.hidden = false;
  app.dataset.ready = 'true';
}
if (typeof document !== 'undefined') mount(document);
