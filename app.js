// Receipt Ledger: itemize receipts against a monthly bank statement.
{
const CFG = window.APP_CONFIG || {};
const CATS = ['Groceries','Dining & takeout','Gas & auto','Clothing & shoes','Household supplies','Health & personal care','Kids & school','Home improvement','Electronics','Entertainment & hobbies','Pets','Gifts','Bills & services','Other','Transfer (not spending)'];
const NOSPEND = 'Transfer (not spending)';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n => (n < 0 ? '−' : '') + '$' + Math.abs(n).toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2});
const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return isFinite(n) ? n : 0; };
const uid = () => (crypto.randomUUID ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10));
const okCat = c => CATS.includes(c) ? c : 'Other';
const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) ? d : null;
const short = d => { if (!d) return '—'; const [, m, dd] = d.split('-').map(Number); return ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][m - 1] + ' ' + dd; };
const opts = sel => CATS.map(c => `<option${c === sel ? ' selected' : ''}>${esc(c)}</option>`).join('');

/* ---------- Supabase ---------- */
const configured = CFG.supabaseUrl && !CFG.supabaseUrl.includes('YOUR-PROJECT') && window.supabase;
const sb = configured ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, {auth: {persistSession: true, autoRefreshToken: true}}) : null;
let me = null;

/* ---------- month and sample ---------- */
const now = new Date(), pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
$('#month').value = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
const empty = m => ({month: m, txns: [], receipts: []});
const SAMPLE = {sample: true, month: '2026-11', txns: [
  {id:'t1',date:'2026-11-02',desc:'TARGET 00012345 ANN ARBOR MI',amount:186.41,type:'debit',cat:'Household supplies',rid:'r1'},
  {id:'t2',date:'2026-11-04',desc:'SHELL OIL 57444 YPSILANTI',amount:52.18,type:'debit',cat:'Gas & auto',rid:null},
  {id:'t3',date:'2026-11-06',desc:'KROGER #642',amount:143.07,type:'debit',cat:'Groceries',rid:'r2'},
  {id:'t4',date:'2026-11-08',desc:'PAYROLL DEPOSIT',amount:3850,type:'credit',cat:'Other',rid:null},
  {id:'t5',date:'2026-11-15',desc:'CHIPOTLE 1123',amount:31.40,type:'debit',cat:'Dining & takeout',rid:null},
  {id:'t6',date:'2026-11-18',desc:'DTE ENERGY BILL PAY',amount:164.20,type:'debit',cat:'Bills & services',rid:null},
  {id:'t7',date:'2026-11-21',desc:'CHASE CREDIT CRD AUTOPAY',amount:600,type:'debit',cat:NOSPEND,rid:null}],
 receipts: [
  {id:'r1',file:'target.jpg',merchant:'Target',date:'2026-11-02',total:186.41,items:[
   {name:'Boys hoodie',price:24.99,cat:'Clothing & shoes'},{name:'Girls leggings 2pk',price:14,cat:'Clothing & shoes'},{name:'Tide pods 81ct',price:21.99,cat:'Household supplies'},{name:'Paper towels 12pk',price:19.49,cat:'Household supplies'},{name:'Goldfish crackers',price:8.79,cat:'Groceries'},{name:'Milk 1 gallon',price:3.89,cat:'Groceries'},{name:'Lego Classic set',price:34.99,cat:'Kids & school'},{name:'Shampoo',price:7.99,cat:'Health & personal care'},{name:'Ibuprofen 200ct',price:11.49,cat:'Health & personal care'},{name:'Throw pillow',price:25,cat:'Household supplies'}]},
  {id:'r2',file:'kroger.jpg',merchant:'Kroger',date:'2026-11-06',total:143.07,items:[
   {name:'Chicken breast',price:18.42,cat:'Groceries'},{name:'Produce',price:27.85,cat:'Groceries'},{name:'Bread and cereal',price:14.37,cat:'Groceries'},{name:'Frozen meals',price:22.10,cat:'Groceries'},{name:'Rotisserie chicken',price:7.99,cat:'Dining & takeout'},{name:'Birthday card',price:5.49,cat:'Gifts'},{name:'Dog food 30lb',price:39.99,cat:'Pets'},{name:'Store coupon',price:-3,cat:'Groceries'}]},
  {id:'r3',file:'menards.jpg',merchant:'Menards',date:'2026-11-23',total:47.63,include:false,items:[
   {name:'Furnace filters 3pk',price:29.97,cat:'Home improvement'},{name:'Light bulbs',price:14.98,cat:'Home improvement'}]}]};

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

  const loose = st.receipts.filter(r => !used.has(r.id));
  $('#loose').innerHTML = loose.length ? loose.map(r => `<div class="card"><h3>${esc(r.merchant || r.file)}</h3><div class="tag">${short(r.date)} · ${money(r.total)} · ${r.items.length} lines</div><div class="tools"><label><input type="checkbox" data-act="inc" data-r="${esc(r.id)}"${r.include ? ' checked' : ''}> Count this month</label><button class="link" data-act="rtoggle" data-r="${esc(r.id)}">${open.has(r.id) ? 'Hide' : 'Show'} lines</button><button class="link" data-act="delr" data-r="${esc(r.id)}">Remove</button></div>${open.has(r.id) ? `<div class="items" style="margin-top:10px">${itemRows(r, alloc(r, r.total) || [])}</div>` : ''}</div>`).join('') : '<p class="empty">Every receipt matched a statement charge.</p>';
}

/* ---------- edits ---------- */
function onAct(e) {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, st = V(), fromSample = st === SAMPLE;
  if ((e.type === 'click') !== ['toggle', 'rtoggle', 'delr'].includes(act)) return;
  const t = st.txns.find(x => x.id === el.dataset.id), r = st.receipts.find(x => x.id === el.dataset.r);
  if (act === 'toggle') { open.has(t.id) ? open.delete(t.id) : open.add(t.id); return render(); }
  if (act === 'rtoggle') { open.has(r.id) ? open.delete(r.id) : open.add(r.id); return render(); }
  if (act === 'cat') t.cat = el.value;
  if (act === 'icat') r.items[+el.dataset.i].cat = el.value;
  if (act === 'inc') r.include = el.checked;
  if (act === 'link') { t.rid = el.value || null; t.manual = true; autoMatch(st); }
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
  const {error} = await sb.from('months').upsert({user_id: me, month: S.month, data: S, updated_at: new Date().toISOString()});
  $('#logX').textContent = error ? 'Couldn’t save just now; your changes stay on screen and will save on your next edit.' : '';
  saving = false;
  if (again) { again = false; flush(); }
}
async function loadMonth() {
  const m = $('#month').value; open.clear(); S = empty(m);
  if (sb && me) {
    const {data} = await sb.from('months').select('data').eq('month', m).maybeSingle();
    const d = data?.data;
    if (d) S = {month: m, txns: Array.isArray(d.txns) ? d.txns : [], receipts: Array.isArray(d.receipts) ? d.receipts : []};
  }
  render();
}
$('#month').addEventListener('change', loadMonth);
let hTm = 0;
$('#household').addEventListener('input', () => {
  clearTimeout(hTm);
  hTm = setTimeout(() => { if (sb && me) sb.from('profiles').upsert({user_id: me, household: $('#household').value.slice(0, 80), updated_at: new Date().toISOString()}); }, 800);
});
$('#clearBtn').addEventListener('click', async () => {
  if (V() === SAMPLE) return;
  const b = $('#clearBtn');
  if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'Tap again to clear'; setTimeout(() => { b.dataset.arm = ''; b.textContent = 'Clear this month'; }, 3000); return; }
  b.dataset.arm = ''; b.textContent = 'Clear this month';
  S = empty($('#month').value); open.clear(); render();
  if (sb && me) await sb.from('months').delete().eq('month', S.month);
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
    const st = live();
    st.txns = list.map(t => ({id: uid(), date: okDate(t.date) || `${m}-01`, desc: String(t.description || '').slice(0, 140), amount: Math.abs(num(t.amount)), type: t.type === 'credit' ? 'credit' : 'debit', cat: okCat(t.category), rid: null})).filter(t => t.amount > 0);
    autoMatch(st); render(); save();
    log.innerHTML = `<b>${st.txns.length} transactions</b> read · ${st.txns.filter(t => t.type === 'debit').length} charges · ${st.txns.filter(t => t.rid).length} matched to receipts`;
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

for (const [d, i, fn] of [['#dropS', '#fileS', f => readStatement(f[0])], ['#dropR', '#fileR', f => readReceipts(f)], [null, '#fileC', f => readReceipts(f)]]) {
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
  const {data} = await sb.from('profiles').select('household').maybeSingle();
  $('#household').value = data?.household || '';
  loadMonth();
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
