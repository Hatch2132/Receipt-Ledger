// Receipt Ledger: itemize receipts against a monthly bank statement.
{
const CFG = window.APP_CONFIG || {};
// Categories follow the 2026/2027 Bare Necessities Budget, grouped by its sections.
const GROUPS = [
  ['Housing', ['Mortgage','Property tax','Utilities','Cable & streaming','Cell phone','Security','Land payment & tax']],
  ['Transportation', ['Car payments','Fuel','Car maintenance']],
  ['Insurance', ['Home/Land insurance','Medical insurance','Life insurance','Car insurance']],
  ['Food', ['Groceries','Dining out','Fast food','Bulk & one-time food']],
  ['Kids', ['Kids clothing','School tuition & supplies','Kids activities','Kids medical']],
  ['Personal care', ['Medical & Rx','Hair & nails','Toiletries']],
  ['Household & lifestyle', ['Household supplies & improvement','Adult clothing','Gifts','Entertainment','Other']],
  ['Loans, savings & giving', ['Loan payments','Savings & investments','Church & giving']],
  ['Not spending', ['Transfer (not spending)']],
];
const CATS = GROUPS.flatMap(g => g[1]);
// Months saved before the budget categories keep their meaning.
const LEGACY = {'Dining & takeout':'Dining out','Gas & auto':'Fuel','Clothing & shoes':'Adult clothing','Health & personal care':'Toiletries','Kids & school':'School tuition & supplies','Electronics':'Household supplies & improvement','Entertainment & hobbies':'Entertainment','Pets':'Other','Bills & services':'Utilities','Household supplies':'Household supplies & improvement','Home improvement':'Household supplies & improvement','Mortgage & property tax':'Mortgage','Insurance':'Home/Land insurance'};
const NOSPEND = 'Transfer (not spending)';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10));
const okCat = c => CATS.includes(c) ? c : (LEGACY[c] || 'Other');
const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : null;
const short = d => { if (!d) return '—'; const [, m, dd] = d.split('-').map(Number); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1] + ' ' + dd; };
const opts = sel => GROUPS.map(([g, cs]) => `<optgroup label="${esc(g)}">${cs.map(c => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('')}</optgroup>`).join('');

/* ---------- Supabase ---------- */
const configured = CFG.supabaseUrl && !CFG.supabaseUrl.includes('YOUR-PROJECT') && window.supabase;
const sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {auth: {persistSession: true, autoRefreshToken: true}}) : null;
let me = null;
// The household whose data this sign-in uses: their own, or the household they were added to as a member.
let OWNER = null;

/* ---------- month and sample ---------- */
const now = new Date(), pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
$('#month').value = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
const empty = m => ({month: m, txns: [], receipts: []});
const SAMPLE = {sample: true, month: '2026-11', txns: [
  {id:'t1',date:'2026-11-02',desc:'TARGET 00012345 ANN ARBOR MI',amount:186.41,type:'debit',cat:'Household supplies & improvement',rid:'r1'},
  {id:'t2',date:'2026-11-04',desc:'SHELL OIL 57444 YPSILANTI',amount:52.18,type:'debit',cat:'Fuel',rid:null},
  {id:'t3',date:'2026-11-06',desc:'KROGER #642',amount:143.07,type:'debit',cat:'Groceries',rid:'r2'},
  {id:'t4',date:'2026-11-08',desc:'PAYROLL DEPOSIT',amount:3850,type:'credit',cat:'Other',rid:null},
  {id:'t5',date:'2026-11-15',desc:'CHIPOTLE 1123',amount:31.40,type:'debit',cat:'Dining out',rid:null},
  {id:'t6',date:'2026-11-18',desc:'DTE ENERGY BILL PAY',amount:164.20,type:'debit',cat:'Utilities',rid:null},
  {id:'t7',date:'2026-11-21',desc:'CHASE CREDIT CRD AUTOPAY',amount:600,type:'debit',cat:NOSPEND,rid:null}],
 receipts: [
  {id:'r1',file:'target.jpg',merchant:'Target',date:'2026-11-02',total:186.41,items:[
   {name:'Boys hoodie',price:24.99,cat:'Kids clothing'},{name:'Girls leggings 2pk',price:14,cat:'Kids clothing'},{name:'Tide pods 81ct',price:21.99,cat:'Household supplies & improvement'},{name:'Paper towels 12pk',price:19.49,cat:'Household supplies & improvement'},{name:'Goldfish crackers',price:8.79,cat:'Groceries'},{name:'Milk 1 gallon',price:3.89,cat:'Groceries'},{name:'Lego Classic set',price:34.99,cat:'Gifts'},{name:'Shampoo',price:7.99,cat:'Toiletries'},{name:'Ibuprofen 200ct',price:11.49,cat:'Medical & Rx'},{name:'Throw pillow',price:25,cat:'Household supplies & improvement'}]},
  {id:'r2',file:'kroger.jpg',merchant:'Kroger',date:'2026-11-06',total:143.07,items:[
   {name:'Chicken breast',price:18.42,cat:'Groceries'},{name:'Produce',price:27.85,cat:'Groceries'},{name:'Bread and cereal',price:14.37,cat:'Groceries'},{name:'Frozen meals',price:22.10,cat:'Groceries'},{name:'Rotisserie chicken',price:7.99,cat:'Dining out'},{name:'Birthday card',price:5.49,cat:'Gifts'},{name:'Dog food 30lb',price:39.99,cat:'Other'},{name:'Store coupon',price:-3,cat:'Groceries'}]},
  {id:'r3',file:'menards.jpg',merchant:'Menards',date:'2026-11-23',total:47.63,include:false,items:[
   {name:'Furnace filters 3pk',price:29.97,cat:'Household supplies & improvement'},{name:'Light bulbs',price:14.98,cat:'Household supplies & improvement'}]}]};

let S = empty($('#month').value), open = new Set();
const V = () => (S.txns.length || S.receipts.length) ? S : SAMPLE;
const live = () => { if (V() === SAMPLE) S = empty($('#month').value); return S; };

/* ---------- matching and allocation ---------- */
const STOP = new Set('the and inc llc store stores pos purchase debit card visa mastercard checkcard recurring payment online com www whse'.split(' '));
const toks = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w.length > 2 && !STOP.has(w) && !/^\d+$/.test(w));
const sim = (m, d) => { const a = toks(m), b = toks(d); if (!a.length) return 0; return a.filter(w => b.some(x => x.startsWith(w) || w.startsWith(x))).length / a.length; };
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

function autoMatch(st) {
  for (const t of st.txns) if (!t.manual) t.rid = null;
  const usedR = new Set(st.txns.map(t => t.rid).filter(Boolean)), pairs = [];
  for (const r of st.receipts) {
    if (usedR.has(r.id)) continue;
    for (const t of st.txns) {
      if (t.rid || t.manual || t.type !== 'debit') continue;
      const dd = r.date && t.date ? days(r.date, t.date) : 0;
      if (dd < -1 || dd > 6) continue;              // banks post 0 to 5 days after the purchase
      const s = sim(r.merchant, t.desc), diff = t.amount - r.total;
      let sc = null;
      if (Math.abs(diff) <= 0.011) sc = Math.abs(dd) - s;
      else if (s >= 0.5 && diff > 0 && diff <= r.total * 0.35) sc = 10 + Math.abs(dd) - s;  // tip added after printing
      if (sc !== null) pairs.push({sc, r, t});
    }
  }
  pairs.sort((a, b) => a.sc - b.sc);
  const usedT = new Set();
  for (const p of pairs) {
    if (usedR.has(p.r.id) || usedT.has(p.t.id)) continue;
    p.t.rid = p.r.id; usedR.add(p.r.id); usedT.add(p.t.id);
  }
}

// Spread tax, fees and tips across the lines so they add up to the actual charge.
function alloc(r, amount) {
  const it = r.items || [], s = it.reduce((a, i) => a + num(i.price), 0);
  if (!it.length || s <= 0) return null;
  const f = amount / s;
  return it.map(i => ({...i, amt: num(i.price) * f}));
}

function rows(st) {
  const out = [], rm = new Map(st.receipts.map(r => [r.id, r]));
  for (const t of st.txns) {
    if (t.type !== 'debit') continue;
    const r = t.rid && rm.get(t.rid), a = r && alloc(r, t.amount);
    if (a) a.forEach(x => out.push({date: t.date, where: r.merchant || t.desc, item: x.name, cat: okCat(x.cat), amt: x.amt, src: 'Receipt line'}));
    else out.push({date: t.date, where: t.desc, item: '(whole charge)', cat: okCat(t.cat), amt: t.amount, src: 'Statement only'});
  }
  const linked = new Set(st.txns.map(t => t.rid).filter(Boolean));
  for (const r of st.receipts) {
    if (linked.has(r.id) || !r.include) continue;
    const a = alloc(r, r.total);
    if (a) a.forEach(x => out.push({date: r.date, where: r.merchant, item: x.name, cat: okCat(x.cat), amt: x.amt, src: 'Receipt (off statement)'}));
  }
  return out;
}

/* ---------- render ---------- */
const itemRows = (r, a) => a.map((x, i) => `<div class="item"><span>${esc(x.name)}</span><span class="n">${money(x.amt)}</span><select class="sm" data-act="icat" data-r="${esc(r.id)}" data-i="${i}" aria-label="Category for ${esc(x.name)}">${opts(okCat(x.cat))}</select></div>`).join('');

function render() {
  const st = V(), rm = new Map(st.receipts.map(r => [r.id, r]));
  $('#sampleTag').innerHTML = st.sample ? '<span class="sample">Sample month: upload a statement and receipts to replace it</span>' : '';

  const all = rows(st).filter(r => r.cat !== NOSPEND), by = {};
  let it = 0, es = 0;
  for (const r of all) { const k = r.src === 'Statement only' ? 'e' : 'i'; (by[r.cat] ??= {i: 0, e: 0})[k] += r.amt; if (k === 'i') it += r.amt; else es += r.amt; }
  const cats = Object.entries(by).map(([c, v]) => ({c, ...v, t: v.i + v.e})).filter(x => x.t > 0.005).sort((a, b) => b.t - a.t);
  const max = cats[0]?.t || 1, tot = it + es;
  $('#total').textContent = money(tot);
  $('#itempct').textContent = tot ? Math.round(it / tot * 100) + '%' : '—';
  const linkedCount = st.txns.filter(t => t.rid && rm.has(t.rid)).length;
  $('#matched').textContent = st.receipts.length ? `${linkedCount} of ${st.receipts.length}` : '—';
  $('#bars').innerHTML = cats.length ? cats.map(x => `<div class="row"><span class="lab">${esc(x.c)}</span><span class="track"><i class="it" style="width:${(x.i / max * 100).toFixed(2)}%"></i><i class="es" style="width:${(x.e / max * 100).toFixed(2)}%"></i></span><span class="amt">${money(x.t)}<small>${Math.round(x.t / tot * 100)}%</small></span></div>`).join('') : '<p class="empty">No spending for this month yet.</p>';

  const tx = [...st.txns].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const used = new Set(st.txns.map(t => t.rid).filter(Boolean));
  $('#ledger').innerHTML = tx.length ? `<table class="stack"><thead><tr><th>Date</th><th>Statement line</th><th class="n">Amount</th><th>Receipt</th><th>Category</th></tr></thead><tbody>${tx.map(t => {
    const r = t.rid && rm.get(t.rid), cr = t.type !== 'debit';
    const ro = cr ? '<span class="tag">Deposit or credit</span>' : `<select class="sm" data-act="link" data-id="${esc(t.id)}" aria-label="Receipt for ${esc(t.desc)}"><option value="">No receipt</option>${st.receipts.filter(x => x.id === t.rid || !used.has(x.id)).map(x => `<option value="${esc(x.id)}"${x.id === t.rid ? ' selected' : ''}>${esc(x.merchant || x.file)} · ${money(x.total)} · ${short(x.date)}</option>`).join('')}</select>`;
    const co = cr ? '' : r ? `<button class="link" data-act="toggle" data-id="${esc(t.id)}" aria-expanded="${open.has(t.id)}">Itemized · ${r.items.length} lines ${open.has(t.id) ? '▴' : '▾'}</button>` : `<select class="sm" data-act="cat" data-id="${esc(t.id)}" aria-label="Category for ${esc(t.desc)}">${opts(okCat(t.cat))}</select>`;
    let sub = '';
    if (r && open.has(t.id)) {
      const a = alloc(r, t.amount) || [], gap = t.amount - r.total;
      sub = `<tr class="sub"><td colspan="5"><div class="items">${itemRows(r, a)}</div><p class="note">Line amounts include their share of tax${Math.abs(gap) > 0.011 ? ', fees and the ' + money(gap) + ' tip or difference' : ' and fees'}, so they add up to the ${money(t.amount)} charge.</p></td></tr>`;
    }
    return `<tr class="${cr ? 'cr' : ''}"><td data-l="Date">${short(t.date)}</td><td data-l="Statement line">${esc(t.desc)}</td><td class="n" data-l="Amount">${cr ? '+' : ''}${money(t.amount)}</td><td data-l="Receipt">${ro}</td><td data-l="Category">${co}</td></tr>${sub}`;
  }).join('')}</tbody></table>` : '<p class="empty">Upload a statement to see each charge here.</p>';

  const sts = [...(st.statements || [])];
  const older = st.txns.filter(t => !t.sid).length;   // uploads from before statements were listed
  if (older) sts.unshift({id: '_old', name: 'Earlier upload', count: older});
  $('#stmts').innerHTML = !st.sample && sts.length ? `<p class="tag" style="margin:12px 0 4px">Statements in this month</p><ul class="slist">${sts.map(s => `<li><span>${esc(s.name)}</span><span class="tag">${s.count} lines</span><button class="link" data-act="dels" data-s="${esc(s.id)}">Remove</button></li>`).join('')}</ul>` : '';

  const loose = st.receipts.filter(r => !used.has(r.id));
  $('#loose').innerHTML = loose.length ? loose.map(r => `<div class="card"><h3>${esc(r.merchant || r.file)}</h3><div class="tag">${short(r.date)} · ${money(r.total)} · ${r.items.length} lines</div><div class="tools"><label><input type="checkbox" data-act="inc" data-r="${esc(r.id)}"${r.include ? ' checked' : ''}> Count this month</label><button class="link" data-act="rtoggle" data-r="${esc(r.id)}">${open.has(r.id) ? 'Hide' : 'Show'} lines</button><button class="link" data-act="delr" data-r="${esc(r.id)}">Remove</button></div>${open.has(r.id) ? `<div class="items" style="margin-top:10px">${itemRows(r, alloc(r, r.total) || [])}</div>` : ''}</div>`).join('') : '<p class="empty">Every receipt matched a statement charge.</p>';
  if (typeof renderBudget === 'function') renderBudget();
}

/* ---------- edits ---------- */
function onAct(e) {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, st = V(), fromSample = st === SAMPLE;
  if ((e.type === 'click') !== ['toggle', 'rtoggle', 'delr', 'dels'].includes(act)) return;
  const t = st.txns.find(x => x.id === el.dataset.id), r = st.receipts.find(x => x.id === el.dataset.r);
  if (act === 'toggle') { open.has(t.id) ? open.delete(t.id) : open.add(t.id); return render(); }
  if (act === 'rtoggle') { open.has(r.id) ? open.delete(r.id) : open.add(r.id); return render(); }
  if (act === 'cat') t.cat = el.value;
  if (act === 'icat') r.items[+el.dataset.i].cat = el.value;
  if (act === 'inc') r.include = el.checked;
  if (act === 'link') { t.rid = el.value || null; t.manual = true; autoMatch(st); }
  if (act === 'dels') {
    if (el.dataset.arm !== '1') { el.dataset.arm = '1'; el.textContent = 'Tap again to remove'; setTimeout(() => { if (el.isConnected) { el.dataset.arm = ''; el.textContent = 'Remove'; } }, 3000); return; }
    const s = el.dataset.s, gone = new Set(st.txns.filter(x => s === '_old' ? !x.sid : x.sid === s).map(x => x.id));
    st.txns = st.txns.filter(x => !gone.has(x.id));
    st.statements = (st.statements || []).filter(x => x.id !== s);
    autoMatch(st);
  }
  if (act === 'delr') { st.receipts = st.receipts.filter(x => x !== r); for (const x of st.txns) if (x.rid === r.id) { x.rid = null; x.manual = false; } autoMatch(st); }
  render(); if (!fromSample) save();
}
document.addEventListener('change', onAct);
document.addEventListener('click', onAct);

/* ---------- saving ---------- */
let saving = false, again = false, tm = 0;
const save = () => { clearTimeout(tm); tm = setTimeout(flush, 700); };
async function flush() {
  if (!sb || !me || S.sample) return;
  if (saving) { again = true; return; }
  saving = true;
  const {error} = await sb.from('months').upsert({user_id: OWNER, month: S.month, data: S, updated_at: new Date().toISOString()});
  $('#logX').textContent = error ? 'Couldn’t save just now; your changes stay on screen and will save on your next edit.' : '';
  if (!error) await pushShared(S);
  saving = false;
  if (again) { again = false; flush(); }
}
async function loadMonth() {
  const m = $('#month').value; open.clear(); S = empty(m);
  if (sb && me) {
    const {data} = await sb.from('months').select('data').eq('user_id', OWNER).eq('month', m).maybeSingle();
    const d = data?.data;
    if (d) S = {month: m, txns: Array.isArray(d.txns) ? d.txns : [], receipts: Array.isArray(d.receipts) ? d.receipts : [], statements: Array.isArray(d.statements) ? d.statements : []};
  }
  render();
}
$('#month').addEventListener('change', loadMonth);
let hTm = 0;
$('#household').addEventListener('input', () => {
  clearTimeout(hTm);
  hTm = setTimeout(async () => {
    if (!sb || !me) return;
    await sb.from('profiles').upsert({user_id: OWNER, household: hh(), share_totals: share, updated_at: new Date().toISOString()});
    if (share) await sb.from('shared_totals').update({household: hh()}).eq('user_id', OWNER);
  }, 800);
});
$('#clearBtn').addEventListener('click', async () => {
  if (V() === SAMPLE) return;
  const b = $('#clearBtn');
  if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'Tap again to clear'; setTimeout(() => { b.dataset.arm = ''; b.textContent = 'Clear this month'; }, 3000); return; }
  b.dataset.arm = ''; b.textContent = 'Clear this month';
  S = empty($('#month').value); open.clear(); render();
  if (sb && me) {
    await sb.from('months').delete().eq('user_id', OWNER).eq('month', S.month);
    if (share) await sb.from('shared_totals').delete().eq('user_id', OWNER).eq('month', S.month);
  }
});

/* ---------- reading files ---------- */
async function reader(payload) {
  const {data, error} = await sb.functions.invoke('read-document', {body: payload});
  if (error) {
    let msg = 'Something went wrong reading that file; try again.';
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch {}
    throw new Error(msg);
  }
  return data;
}

const loaded = {};
const loadScript = src => loaded[src] ??= new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('A file reader didn’t load; check your connection.')); document.head.append(s); });
async function pdfDoc(file) {
  // Loading the worker as a plain script lets pdf.js run on the page without a cross-site worker.
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
  await loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js');
  return window.pdfjsLib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise;
}
async function pdfText(doc) {
  let out = '';
  for (let p = 1; p <= Math.min(doc.numPages, 40); p++) {
    const tc = await (await doc.getPage(p)).getTextContent();
    out += tc.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('') + '\n';
  }
  return out;
}
const canvasJpeg = c => new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.85));
async function pdfImages(doc, max) {
  const out = [];
  for (let p = 1; p <= Math.min(doc.numPages, max); p++) {
    const pg = await doc.getPage(p), base = pg.getViewport({scale: 1}), scale = Math.min(2, 1800 / Math.max(base.width, base.height));
    const vp = pg.getViewport({scale}), c = document.createElement('canvas');
    c.width = vp.width; c.height = vp.height;
    await pg.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
    out.push(await canvasJpeg(c));
  }
  return out;
}
// Phone photos are large; shrink to about 1800px on the long side before sending.
async function photoJpeg(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That photo format can’t be opened here; try a JPG or PNG.')); i.src = url; });
    const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await canvasJpeg(c);
  } finally { URL.revokeObjectURL(url); }
}
const b64 = blob => new Promise(ok => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.readAsDataURL(blob); });

async function readStatement(file) {
  const log = $('#logS');
  log.innerHTML = `Reading <b>${esc(file.name)}</b>… this can take up to a minute.`;
  try {
    let text = '', imgs = [];
    if (/\.pdf$/i.test(file.name)) {
      const d = await pdfDoc(file);
      text = await pdfText(d);
      if (text.replace(/\s/g, '').length < 200) { text = ''; imgs = await pdfImages(d, 6); }   // a scanned statement
    } else {
      if (!window.XLSX) throw new Error('The spreadsheet reader didn’t load; reload the page.');
      const wb = XLSX.read(await file.arrayBuffer(), {type: 'array', cellDates: true, dateNF: 'yyyy-mm-dd'});
      text = wb.SheetNames.map(n => XLSX.utils.sheet_to_csv(wb.Sheets[n], {dateNF: 'yyyy-mm-dd'})).join('\n');
    }
    const m = $('#month').value;
    const res = await reader({kind: 'statement', month: m, text, images: await Promise.all(imgs.map(b64))});
    const list = Array.isArray(res?.transactions) ? res.transactions : [];
    if (!list.length) { log.textContent = 'No transactions were found in that file.'; return; }
    const st = live(), sid = uid();
    const incoming = list.map(t => ({id: uid(), sid, date: okDate(t.date) || `${m}-01`, desc: String(t.description || '').slice(0, 140), amount: Math.abs(num(t.amount)), type: t.type === 'credit' ? 'credit' : 'debit', cat: okCat(t.category), rid: null})).filter(t => t.amount > 0);
    // The same statement uploaded twice would double every charge, so stop if most lines are already here.
    const key = t => `${t.date}|${t.desc.toLowerCase()}|${t.amount.toFixed(2)}|${t.type}`;
    const have = new Set(st.txns.map(key)), dup = incoming.filter(t => have.has(key(t))).length;
    if (incoming.length && dup / incoming.length >= 0.8) { log.innerHTML = `<b>${esc(file.name)}</b> looks like a statement that's already in this month, so nothing was added.`; return; }
    st.statements = [...(st.statements || []), {id: sid, name: file.name.slice(0, 80), count: incoming.length}];
    st.txns = [...st.txns, ...incoming];
    autoMatch(st); render(); save();
    log.innerHTML = `<b>${incoming.length} transactions</b> added from ${esc(file.name)} · ${st.txns.filter(t => t.rid).length} charges this month matched to receipts`;
  } catch (e) { log.textContent = e.message || 'Something went wrong reading that file.'; }
}

async function readReceipts(files) {
  const log = $('#logR'), list = [...files], bad = [];
  let ok = 0;
  for (const [k, f] of list.entries()) {
    log.innerHTML = `Reading receipt <b>${k + 1} of ${list.length}</b>: ${esc(f.name)}…`;
    try {
      const isPdf = /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
      const imgs = isPdf ? await pdfImages(await pdfDoc(f), 3) : [await photoJpeg(f)];
      const r = await reader({kind: 'receipt', images: await Promise.all(imgs.map(b64))});
      const items = (Array.isArray(r?.items) ? r.items : []).map(i => ({name: String(i.name || 'Item').slice(0, 80), price: num(i.price), cat: okCat(i.category)})).filter(i => i.price !== 0);
      const total = num(r?.total) || items.reduce((a, i) => a + i.price, 0);
      if (!items.length || total <= 0) { bad.push(f.name + ' (no lines found)'); continue; }
      const st = live();
      st.receipts.push({id: uid(), file: f.name.slice(0, 80), merchant: String(r.merchant || '').slice(0, 60), date: okDate(r.date), total: Math.round(total * 100) / 100, items, include: false});
      autoMatch(st); render(); save(); ok++;
    } catch (e) {
      bad.push(`${f.name}: ${e.message}`);
      if (/limit|busy|sign in/i.test(e.message)) break;
    }
  }
  log.innerHTML = `<b>${ok} receipt${ok === 1 ? '' : 's'}</b> read${bad.length ? ' · couldn’t read ' + esc(bad.join('; ')) : ''}`;
}

for (const [d, i, fn] of [['#dropS', '#fileS', async f => { for (const x of [...f]) await readStatement(x); }], ['#dropR', '#fileR', f => readReceipts(f)], [null, '#fileC', f => readReceipts(f)]]) {
  const I = $(i);
  I.addEventListener('change', () => { if (I.files.length) fn(I.files); I.value = ''; });
  if (!d) continue;
  const D = $(d);
  D.addEventListener('dragover', e => { e.preventDefault(); D.classList.add('on'); });
  D.addEventListener('dragleave', () => D.classList.remove('on'));
  D.addEventListener('drop', e => { e.preventDefault(); D.classList.remove('on'); if (e.dataTransfer.files.length) fn(e.dataTransfer.files); });
}

/* ---------- export ---------- */
$('#exportBtn').addEventListener('click', () => {
  const st = V(), r = rows(st);
  if (!r.length || !window.XLSX) return;
  const lines = r.map(x => ({Date: x.date, Where: x.where, Item: x.item, Category: x.cat, Amount: Math.round(x.amt * 100) / 100, Source: x.src}));
  const by = {};
  for (const x of r) if (x.cat !== NOSPEND) by[x.cat] = (by[x.cat] || 0) + x.amt;
  const sum = Object.entries(by).sort((a, b) => b[1] - a[1]).map(([c, v]) => ({Category: c, Amount: Math.round(v * 100) / 100}));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sum), 'By category');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lines), 'Item lines');
  const name = ($('#household').value.trim() || 'household').replace(/[^A-Za-z0-9 _-]/g, '').replace(/\s+/g, '-');
  XLSX.writeFile(wb, `${name}-spending-${st.month}.xlsx`);
});

/* ---------- Budget vs. actual ---------- */
let BUDGET = {}, editing = false;
const FIXED_GROUPS = GROUPS.filter(([g]) => g !== 'Not spending');
function actuals(st) {
  const a = {};
  for (const r of rows(st)) if (r.cat !== NOSPEND) a[r.cat] = (a[r.cat] || 0) + r.amt;
  return a;
}
function renderBudget() {
  const box = $('#bTable'); if (!box) return;
  const st = V(), act = actuals(st);
  $('#bMonth').value = $('#month').value;
  $('#bSample').innerHTML = st.sample ? '<span class="sample">Actuals below are the sample month until you upload your own</span>' : '';
  const hasBudget = Object.values(BUDGET).some(v => num(v) > 0);
  let tb = 0, ta = 0, body = '';
  for (const [g, cs] of FIXED_GROUPS) {
    let gb = 0, ga = 0, lines = '';
    for (const c of cs) {
      const b = num(BUDGET[c]), a = act[c] || 0;
      if (!editing && !b && !a) continue;
      gb += b; ga += a;
      const left = b - a, over = b ? a > b + 0.005 : a > 0, pct = b ? Math.min(a / b, 1) * 100 : (a ? 100 : 0);
      lines += `<tr><td data-l="Category">${esc(c)}</td><td class="n" data-l="Budget">${editing ? `<input class="bin" type="number" inputmode="decimal" min="0" step="1" data-cat="${esc(c)}" value="${b || ''}" aria-label="Monthly budget for ${esc(c)}">` : (b ? money(b) : '<span class="tag">none</span>')}</td><td class="n" data-l="Actual">${money(a)}</td><td class="n${over ? ' over' : ''}" data-l="Left">${b ? (left >= 0 ? money(left) : money(-left) + ' over') : (a ? 'not budgeted' : '—')}</td><td class="meter" data-l=""><span class="mtrack"><i class="${over ? 'mo' : 'mi'}" style="width:${pct.toFixed(1)}%"></i></span></td></tr>`;
    }
    if (!lines) continue;
    tb += gb; ta += ga;
    const gover = gb ? ga > gb + 0.005 : ga > 0;
    body += `<tr class="grp"><td>${esc(g)}</td><td class="n">${gb ? money(gb) : ''}</td><td class="n">${money(ga)}</td><td class="n${gover ? ' over' : ''}">${gb ? (gb - ga >= 0 ? money(gb - ga) : money(ga - gb) + ' over') : ''}</td><td></td></tr>${lines}`;
  }
  $('#bTotalB').textContent = hasBudget ? money(tb) : '—';
  $('#bTotalA').textContent = money(ta);
  const diff = tb - ta;
  $('#bLeft').textContent = hasBudget ? (diff >= 0 ? money(diff) + ' left' : money(-diff) + ' over') : '—';
  $('#bLeft').className = 'big' + (hasBudget && diff < 0 ? ' over' : '');
  box.innerHTML = body ? `<table class="stack btab"><thead><tr><th>Category</th><th class="n">Budget</th><th class="n">Actual</th><th class="n">Left</th><th class="meter"><span class="sr">Progress</span></th></tr></thead><tbody>${body}</tbody></table>`
    : `<p class="empty">${hasBudget ? 'No spending yet this month.' : 'No budget set yet. Click Edit budget to enter your monthly amounts.'}</p>`;
  $('#bEdit').textContent = editing ? 'Save budget' : 'Edit budget';
  $('#bCancel').hidden = !editing;
}
$('#bEdit').addEventListener('click', async () => {
  if (!editing) { editing = true; return renderBudget(); }
  const next = {};
  for (const i of document.querySelectorAll('.bin')) { const v = Math.round(num(i.value) * 100) / 100; if (v > 0) next[i.dataset.cat] = v; }
  const log = $('#logB'); log.textContent = 'Saving…';
  const {error} = await sb.from('profiles').upsert({user_id: OWNER, budget: next, updated_at: new Date().toISOString()});
  if (error) { log.textContent = 'Couldn’t save the budget; try again.'; return; }
  BUDGET = next; editing = false; log.textContent = 'Budget saved. It applies to every month.'; renderBudget();
});
$('#bCancel').addEventListener('click', () => { editing = false; $('#logB').textContent = ''; renderBudget(); });
$('#bMonth').addEventListener('change', () => { $('#month').value = $('#bMonth').value; loadMonth(); });

/* ---------- sign in ---------- */
const logL = $('#logLogin');
$('#emailForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('#email').value.trim();
  logL.textContent = 'Sending…';
  // shouldCreateUser:false keeps the app invite-only: unknown emails get no account.
  const {error} = await sb.auth.signInWithOtp({email, options: {shouldCreateUser: false}});
  if (error) { logL.textContent = /signups not allowed|not found/i.test(error.message) ? 'That email hasn’t been invited yet; ask the family administrator.' : error.message; return; }
  logL.textContent = 'Check your email for a 6-digit code.';
  $('#emailForm').hidden = true; $('#codeForm').hidden = false; $('#code').focus();
});
$('#codeForm').addEventListener('submit', async e => {
  e.preventDefault();
  logL.textContent = 'Signing in…';
  const {error} = await sb.auth.verifyOtp({email: $('#email').value.trim(), token: $('#code').value.trim(), type: 'email'});
  logL.textContent = error ? 'That code didn’t work; check it or request a new one.' : '';
});
$('#backBtn').addEventListener('click', () => { $('#codeForm').hidden = true; $('#emailForm').hidden = false; logL.textContent = ''; });
$('#signOut').addEventListener('click', () => sb.auth.signOut());

async function enter(user) {
  if (user?.id === me) return;
  me = user?.id || null;
  $('#login').hidden = !!me; $('#app').hidden = !me;
  if (!me) { S = empty($('#month').value); return; }
  OWNER = me;
  const mem = await sb.from('household_members').select('owner_id').eq('member_id', me).maybeSingle();
  if (!mem.error && mem.data?.owner_id) OWNER = mem.data.owner_id;
  const {data} = await sb.from('profiles').select('household, share_totals, budget').eq('user_id', OWNER).maybeSingle();
  BUDGET = data?.budget && typeof data.budget === 'object' ? {...data.budget} : {};
  $('#household').value = data?.household || '';
  share = !!data?.share_totals; $('#shareToggle').checked = share;
  await loadMonth();
  route();
}

/* ---------- views: Ledger, Analyze, Family ---------- */
let share = false;
const hh = () => $('#household').value.trim().slice(0, 80);
const VIEWS = ['ledger', 'budget', 'analyze', 'family'];
function route() {
  const v = VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'ledger';
  for (const n of VIEWS) $('#view-' + n).hidden = n !== v;
  for (const a of document.querySelectorAll('.tabs a')) a.setAttribute('aria-current', a.hash === '#' + v ? 'page' : 'false');
  if (!me) return;
  if (v === 'analyze') loadAnalyze();
  if (v === 'family') loadFamily();
  if (v === 'budget') renderBudget();
}
window.addEventListener('hashchange', route);

// Category totals for one month, the only thing ever shared with the family.
function monthTotals(st) {
  const t = {};
  for (const r of rows(st)) if (r.cat !== NOSPEND) t[r.cat] = Math.round(((t[r.cat] || 0) + r.amt) * 100) / 100;
  return t;
}
async function pushShared(st) {
  if (!share || !me || st.sample) return;
  await sb.from('shared_totals').upsert({user_id: OWNER, month: st.month, household: hh(), totals: monthTotals(st), updated_at: new Date().toISOString()});
}
async function allMonths() {
  const {data, error} = await sb.from('months').select('month, data').eq('user_id', OWNER).order('month');
  if (error) throw error;
  const list = (data || []).map(r => ({month: r.month, txns: r.data?.txns || [], receipts: r.data?.receipts || []}));
  if (!S.sample && (S.txns.length || S.receipts.length)) {   // use what's on screen for the open month
    const i = list.findIndex(m => m.month === S.month);
    if (i >= 0) list[i] = S; else list.push(S);
  }
  return list.sort((a, b) => a.month.localeCompare(b.month));
}

/* ---------- Analyze: search everything ---------- */
let LINES = [], sortBy = 'date', sortDir = -1;
const monthName = m => { const [y, mm] = m.split('-').map(Number); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][mm - 1] + ' ' + y; };
$('#qCat').innerHTML = '<option value="">All categories</option>' + opts('');
async function loadAnalyze() {
  $('#qResults').innerHTML = '<p class="empty">Loading your months…</p>';
  try {
    const months = await allMonths();
    LINES = months.flatMap(st => rows(st).map(r => ({...r, month: st.month, date: r.date || st.month + '-01', hay: `${r.item} ${r.where} ${r.cat}`.toLowerCase()})));
    const ms = months.map(m => m.month);
    if (ms.length && !$('#qFrom').value) { $('#qFrom').value = ms[0]; $('#qTo').value = ms.at(-1); }
    search();
  } catch { $('#qResults').innerHTML = '<p class="empty">Couldn’t load your months; check your connection and reopen this tab.</p>'; }
}
function search() {
  const words = $('#q').value.toLowerCase().split(/\s+/).filter(Boolean), cat = $('#qCat').value, from = $('#qFrom').value, to = $('#qTo').value;
  const hit = LINES.filter(r => (cat ? r.cat === cat : r.cat !== NOSPEND) && (!from || r.month >= from) && (!to || r.month <= to) && words.every(w => r.hay.includes(w)));
  const total = hit.reduce((a, r) => a + r.amt, 0), byM = {};
  for (const r of hit) byM[r.month] = (byM[r.month] || 0) + r.amt;
  // every month in the range, so empty months show as zero instead of disappearing
  const span = []; if (from && to) { let [y, m] = from.split('-').map(Number); for (let k = 0; k < 120; k++) { const s = `${y}-${String(m).padStart(2, '0')}`; if (s > to) break; span.push(s); if (++m > 12) { m = 1; y++; } } }
  const ms = span.length ? span : Object.keys(byM).sort();
  $('#qTotal').textContent = money(total);
  $('#qCount').textContent = hit.length.toLocaleString();
  $('#qAvg').textContent = ms.length ? money(total / ms.length) : '—';
  const max = Math.max(...ms.map(m => byM[m] || 0), 0.01);
  $('#qTrend').innerHTML = ms.length ? ms.map(m => `<div class="row"><span class="lab">${monthName(m)}</span><span class="track"><i class="it" style="width:${((byM[m] || 0) / max * 100).toFixed(2)}%"></i></span><span class="amt">${money(byM[m] || 0)}</span></div>`).join('') : '<p class="empty">No months saved yet.</p>';
  hit.sort((a, b) => sortBy === 'amt' ? (a.amt - b.amt) * sortDir : String(a[sortBy]).localeCompare(String(b[sortBy])) * sortDir);
  const shown = hit.slice(0, 300), arrow = k => sortBy === k ? (sortDir > 0 ? ' ▴' : ' ▾') : '';
  $('#qResults').innerHTML = hit.length ? `<table class="stack"><thead><tr><th><button class="link" data-sort="date">Date${arrow('date')}</button></th><th><button class="link" data-sort="where">Where${arrow('where')}</button></th><th><button class="link" data-sort="item">Item${arrow('item')}</button></th><th><button class="link" data-sort="cat">Category${arrow('cat')}</button></th><th class="n"><button class="link" data-sort="amt">Amount${arrow('amt')}</button></th></tr></thead><tbody>${shown.map(r => `<tr><td data-l="Date">${short(r.date)} ${r.date.slice(0, 4)}</td><td data-l="Where">${esc(r.where)}</td><td data-l="Item">${esc(r.item)}${r.src === 'Statement only' ? ' <span class="tag">no receipt</span>' : ''}</td><td data-l="Category">${esc(r.cat)}</td><td class="n" data-l="Amount">${money(r.amt)}</td></tr>`).join('')}</tbody></table>${hit.length > shown.length ? `<p class="note">Showing ${shown.length} of ${hit.length.toLocaleString()} lines; narrow the search or export them all.</p>` : ''}` : '<p class="empty">Nothing matches. Try fewer words or a wider date range.</p>';
  LAST = hit;
}
let LAST = [], qTm = 0;
$('#q').addEventListener('input', () => { clearTimeout(qTm); qTm = setTimeout(search, 150); });
for (const id of ['#qCat', '#qFrom', '#qTo']) $(id).addEventListener('change', search);
$('#qResults').addEventListener('click', e => { const b = e.target.closest('[data-sort]'); if (!b) return; const k = b.dataset.sort; sortDir = sortBy === k ? -sortDir : (k === 'amt' || k === 'date' ? -1 : 1); sortBy = k; search(); });
$('#qExport').addEventListener('click', () => {
  if (!LAST.length || !window.XLSX) return;
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(LAST.map(r => ({Date: r.date, Where: r.where, Item: r.item, Category: r.cat, Amount: Math.round(r.amt * 100) / 100, Source: r.src}))), 'Search results');
  XLSX.writeFile(wb, `search-${($('#q').value.trim() || 'all').replace(/[^A-Za-z0-9]+/g, '-').slice(0, 30)}.xlsx`);
});

/* ---------- Family: opt-in category totals ---------- */
$('#fMonth').value = $('#month').value;
$('#shareToggle').addEventListener('change', async e => {
  const on = e.target.checked, log = $('#logF');
  log.textContent = on ? 'Sharing your monthly totals…' : 'Removing your totals from the family view…';
  const {error} = await sb.from('profiles').upsert({user_id: OWNER, household: hh(), share_totals: on, updated_at: new Date().toISOString()});
  if (error) { e.target.checked = share; log.textContent = 'Couldn’t change sharing; try again.'; return; }
  share = on;
  try {
    if (on) {
      if (!hh()) log.textContent = 'Tip: set your household name on the Ledger tab so the family knows which column is yours.';
      const months = await allMonths();
      if (months.length) await sb.from('shared_totals').upsert(months.map(st => ({user_id: OWNER, month: st.month, household: hh(), totals: monthTotals(st), updated_at: new Date().toISOString()})));
    } else await sb.from('shared_totals').delete().eq('user_id', OWNER);
    if (!on) log.textContent = 'Your totals are no longer shared.';
    else if (hh()) log.textContent = 'Your monthly category totals are now shared.';
  } catch { log.textContent = 'Sharing changed, but some months didn’t update; reopen this tab.'; }
  loadFamily();
});
$('#fMonth').addEventListener('change', loadFamily);
async function loadFamily() {
  const m = $('#fMonth').value, box = $('#fTable');
  box.innerHTML = '<p class="empty">Loading…</p>';
  const {data, error} = await sb.from('shared_totals').select('user_id, household, totals').eq('month', m);
  if (error) { box.innerHTML = '<p class="empty">Couldn’t load the family view.</p>'; return; }
  const hs = (data || []).map((r, i) => ({name: r.household || `Household ${i + 1}`, mine: r.user_id === OWNER, t: r.totals || {}}))
    .sort((a, b) => a.name.localeCompare(b.name));
  if (!hs.length) { box.innerHTML = `<p class="empty">No household has shared totals for ${monthName(m)} yet.</p>`; return; }
  const cats = CATS.filter(c => c !== NOSPEND).map(c => ({c, v: hs.map(h => num(h.t[c])), sum: hs.reduce((a, h) => a + num(h.t[c]), 0)})).filter(x => x.sum > 0).sort((a, b) => b.sum - a.sum);
  const tots = hs.map(h => Object.values(h.t).reduce((a, v) => a + num(v), 0)), all = tots.reduce((a, v) => a + v, 0);
  box.innerHTML = `<div class="scroll"><table class="wide"><thead><tr><th>Category</th>${hs.map(h => `<th class="n">${esc(h.name)}${h.mine ? ' <span class="tag">you</span>' : ''}</th>`).join('')}<th class="n">Family</th></tr></thead><tbody>${cats.map(x => `<tr><td>${esc(x.c)}</td>${x.v.map((v, i) => `<td class="n">${v ? money(v) : '—'}<small>${v && tots[i] ? Math.round(v / tots[i] * 100) + '%' : ''}</small></td>`).join('')}<td class="n"><b>${money(x.sum)}</b></td></tr>`).join('')}<tr class="tot"><td>Total spending</td>${tots.map(v => `<td class="n">${money(v)}</td>`).join('')}<td class="n">${money(all)}</td></tr></tbody></table></div><p class="note">Percentages show each category's share of that household's own spending, so households of different sizes compare fairly.</p>`;
}

if (!sb) {
  $('#login').hidden = false;
  $('#emailForm').hidden = true;
  logL.textContent = 'This copy isn’t connected yet: fill in config.js with your Supabase project address and key.';
} else {
  sb.auth.onAuthStateChange((_ev, session) => { setTimeout(() => enter(session?.user), 0); });
  sb.auth.getSession().then(({data}) => enter(data.session?.user));
}
render();
}
