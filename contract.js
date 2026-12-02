/* contract.js - Contract Analysis UI: reads a text PDF agreement, extracts key terms (contract-core.js),
   explains them in plain language, shows dashboard. Fully client-side (pdf.js).
   Everything about the agreement lives inside the "Contract Analysis" dropdown. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const say = m => { const t = $('toast'); if (!t) return; t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 3500); };
  const Core = window.ContractCore;
  const CONF = { high: ['ok', 'Reliable'], med: ['warn', 'Please check'], verify: ['warn', 'Verify (conflicting values)'], implausible: ['err', 'Unusual value - verify'], nov: ['warn', 'No value found'], info: ['mut', 'Mention'], none: ['mut', 'Not found'] };
  const WHERE = r => r.page ? ' · p.' + r.page + (r.clause ? ' · clause ' + r.clause : '') : '';

  async function pdfText(buf) {
    if (!window.pdfjsLib) throw new Error('PDF reader did not load (check your internet connection)');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise, pages = []; let chars = 0;
    for (let p = 1; p <= pdf.numPages; p++) {
      const tc = await (await pdf.getPage(p)).getTextContent(); let line = '', lastY = null; const lines = [];
      tc.items.forEach(it => {
        const y = it.transform ? it.transform[5] : 0;
        if (lastY !== null && Math.abs(y - lastY) > 2) { lines.push(line); line = ''; }
        line += (line && !/\s$/.test(line) && !/^\s/.test(it.str) ? ' ' : '') + it.str; lastY = y;
        if (it.hasEOL) { lines.push(line); line = ''; lastY = null; }
      });
      if (line) lines.push(line);
      const t = lines.join('\n'); chars += t.replace(/\s/g, '').length; pages.push(t);
    }
    if (chars < 50) throw new Error('This is a scanned PDF (no text found) - please upload a text-based PDF');
    return { pages, count: pdf.numPages };
  }

  let R = null;
  const COL = ['#2563eb', '#16a34a', '#d97706', '#dc2626', '#7c3aed', '#0891b2'];
  function pie(d) {
    const tot = d.reduce((a, x) => a + x.v, 0); if (!tot) return '<div class="muted">No data found</div>';
    let a = -Math.PI / 2, paths = '';
    d.forEach((x, i) => { const g = x.v / tot * 2 * Math.PI; if (d.length === 1) { paths += `<circle cx="100" cy="100" r="85" fill="${COL[0]}"/>`; return; }
      const x1 = 100 + 85 * Math.cos(a), y1 = 100 + 85 * Math.sin(a); a += g; const x2 = 100 + 85 * Math.cos(a), y2 = 100 + 85 * Math.sin(a);
      paths += `<path d="M100 100 L${x1} ${y1} A85 85 0 ${g > Math.PI ? 1 : 0} 1 ${x2} ${y2}Z" fill="${COL[i % 6]}"/>`; });
    return `<div class="ca-pie"><svg viewBox="0 0 200 200" width="200" height="200">${paths}<circle cx="100" cy="100" r="42" fill="#fff"/><text x="100" y="106" text-anchor="middle" font-size="20" font-weight="700">${tot}</text></svg>
      <div class="ca-leg">${d.map((x, i) => `<div><i style="background:${COL[i % 6]}"></i>${esc(x.l)} - <b>${x.v}</b> (${Math.round(x.v / tot * 100)}%)</div>`).join('')}</div></div>`;
  }
  function bars(d, unit) {
    if (!d.length) return '<div class="muted">No data found</div>'; const mx = Math.max.apply(null, d.map(x => x.v)) || 1;
    return d.map(x => `<div class="hb"><span>${esc(x.l)}</span><u><i style="width:${x.v / mx * 100}%"></i></u><b>${x.v}${unit || ''}</b></div>`).join('');
  }

  function render() {
    const f = R.res.filter(r => r.hits), g = k => R.res.find(r => r.key === k), vt = k => { const r = g(k); return r && r.val ? r.val.t : '-'; };
    const S = R.schedule, dt = ms => ms ? Core.fmtDate(ms) : '-';
    const kp = [['Pages', R.pages, ''], ['Terms found', f.length + ' / ' + R.res.length, 'success'], ['Contract value', vt('value'), ''], ['Completion period', vt('period'), ''],
      ['Start date', dt(S.start), ''], ['Completion date', dt(S.end), ''], ['Retention', vt('retention'), 'warning'], ['Security deposit', vt('security'), 'warning'],
      ['Delay damages (LD)', vt('ld'), 'danger'], ['Payment terms', vt('payment'), ''], ['Defect liability', vt('dlp'), ''], ['Price escalation', vt('esc'), ''], ['Variation limit', vt('variation'), '']];
    $('caKpis').innerHTML = kp.map(k => `<div class="dash-card ${k[2]}"><div class="d-label">${k[0]}</div><div class="d-value" style="font-size:${String(k[1]).length > 12 ? 15 : 22}px">${esc(k[1])}</div></div>`).join('');
    const cats = {}; R.res.forEach(r => { if (r.hits) cats[r.cat] = (cats[r.cat] || 0) + r.hits; });
    $('caPie').innerHTML = pie(Object.keys(cats).map(c => ({ l: c, v: cats[c] })));
    $('caBarM').innerHTML = bars(f.slice().sort((a, b) => b.hits - a.hits).slice(0, 10).map(r => ({ l: r.label, v: r.hits })));
    $('caBarP').innerHTML = bars(R.res.filter(r => r.val && r.val.n != null && r.v !== 'rs' && r.v !== 'dur' && r.v !== 'date' && r.v !== 'ld' && /%/.test(r.val.t)).map(r => ({ l: r.label, v: r.val.n })), '%');
    $('caTermsBody').innerHTML = R.res.map(r => `<tr><td>${r.cat}</td><td>${esc(r.label)}</td><td><b>${r.val ? esc(r.val.t) : '-'}</b>${r.alts.length ? '<div class="muted">Aur mili: ' + esc(r.alts.join(', ')) + '</div>' : ''}</td><td>${r.hits}</td>
      <td><span class="ca-tag ${CONF[r.conf][0]}">${CONF[r.conf][1]}</span></td><td class="ca-snip">${esc(r.snip) || '-'}<div class="muted">${WHERE(r).replace(/^ · /, '')}</div></td></tr>`).join('');
    explain();
    const cs = ['All'].concat(Object.keys(cats)); $('caCat').innerHTML = cs.map(c => `<option>${c}</option>`).join(''); clauses();
  }

  function explain() {
    $('caSummary').innerHTML = '<ul class="ca-sum">' + R.summary.map(x => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    const order = ['Time', 'Financial', 'Penalty', 'Quality', 'Scope', 'Legal'], found = R.res.filter(r => r.hits), miss = R.res.filter(r => !r.hits);
    let out = '';
    order.forEach(c => {
      const list = found.filter(r => r.cat === c); if (!list.length) return;
      out += `<h3 class="ca-h3">${c}</h3>` + list.map(r => `<div class="ca-ex"><div class="ca-ex-h"><b>${esc(r.label)}</b>${r.val ? '<span class="ca-val">' + esc(r.val.t) + '</span>' : ''}<span class="ca-tag ${CONF[r.conf][0]}">${CONF[r.conf][1]}</span></div>
        <p><i>What it means:</i> ${esc(r.what)}</p>${r.explain ? '<p class="ca-mine"><i>In your agreement:</i> ' + esc(r.explain) + '</p>' : ''}
        <p class="ca-chk"><i>Check in the RA bill:</i> ${esc(r.check)}</p>
        <details><summary>Agreement clause${WHERE(r)}</summary><div class="ca-snip">${esc(r.snip)}</div>${r.alts.length ? '<div class="muted">Other values also found: ' + esc(r.alts.join(', ')) + ' - please confirm against the original PDF.</div>' : ''}</details></div>`).join('');
    });
    if (miss.length) out += `<h3 class="ca-h3">Not found in the agreement text</h3><div class="muted ca-miss">${miss.map(r => esc(r.label)).join(' · ')}<br>If these are in the agreement they may be inside a table or a scanned page - please check the original PDF.</div>`;
    $('caExplain').innerHTML = out;
  }

  function clauses() {
    const q = $('caQ').value.toLowerCase(), c = $('caCat').value; let n = 0, out = '';
    R.res.forEach(r => { if (c !== 'All' && r.cat !== c) return; r.all.forEach(x => { if (q && !(x.t + r.label).toLowerCase().includes(q) || n >= 300) return; n++;
      out += `<div class="ca-cl"><small>${r.cat} · ${esc(r.label)}${esc(WHERE(x))}</small>${esc(x.t)}</div>`; }); });
    $('caClauses').innerHTML = out || '<div class="muted">No clauses found</div>'; $('caCnt').textContent = n + ' clauses';
  }

  /* ---- navigation: every agreement screen lives under the Contract Analysis dropdown ---- */
  const TITLES = { upload: ['Contract Analysis', 'Upload an agreement PDF to extract its terms'], dash: ['Contract Dashboard', 'Agreement KPIs and charts'], terms: ['Contract terms', 'Terms extracted from the agreement'],
    explain: ['Terms explained', 'Contract terms in plain language'], clauses: ['Key clauses', 'Important clauses of the agreement'], validate: ['Validate RA bill', 'Check the RA bill against the agreement rules'],
    agreement: ['Saved agreements', 'Uploaded contract agreement PDFs (Firebase)'] };
  function go(k) {
    const id = k === 'agreement' ? 'v-agreement' : 'v-ca-' + k;
    document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === id));
    document.querySelectorAll('#sideNav button').forEach(b => b.classList.remove('on'));
    document.querySelectorAll('#caSub button').forEach(b => b.classList.toggle('on', b.dataset.ca === k));
    $('pageTitle').textContent = TITLES[k][0]; $('pageSub').textContent = TITLES[k][1]; window.scrollTo(0, 0);
  }
  window.CAGo = go;
  $('caGroup').onclick = () => { const o = $('caNav').classList.toggle('open'); if (o) go('upload'); };
  $('caSub').onclick = e => { const b = e.target.closest('button'); if (b && !b.disabled) go(b.dataset.ca); };
  $('sideNav').addEventListener('click', () => document.querySelectorAll('#caSub button').forEach(b => b.classList.remove('on')));

  /* ---- upload / run ---- */
  let file = null;
  const msg = (m, bad) => { $('caMsg').textContent = m; $('caMsg').style.color = bad ? '#dc2626' : ''; };
  async function run(buf, name) {
    try {
      msg('Reading: ' + name + ' …'); const t = await pdfText(buf); R = Core.analyze(t.pages, window.AppSettings.all()); render();
      let AI = []; try { if (window.PDFAbstract) AI = (await PDFAbstract.parse(new Blob([buf]))).filter(i => i.boqQty > 0 && i.rate > 0 && i.boqAmt > 0 && Math.abs(i.boqQty * i.rate - i.boqAmt) <= Math.max(1, window.AppSettings.get('itemMathTolerance') / 100 * i.boqAmt)); } catch (x) { AI = []; }
      window.ContractAnalysis = { R, AI, name, pages: t.pages }; document.dispatchEvent(new Event('contract:analyzed'));
      document.querySelectorAll('#caSub button').forEach(b => b.disabled = false); msg(name + ' - analysis complete ✓'); go('dash');
    } catch (e) { console.error(e); msg(e.message, true); say(e.message); }
  }
  const pick = f => { if (!f) return; if (!/\.pdf$/i.test(f.name)) return say('Only PDF files are allowed'); file = f; $('caFileName').textContent = f.name; $('caGo').disabled = false; };
  $('caInput').onchange = e => pick(e.target.files[0]);
  const dz = $('caDrop');
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('dragover'); }; dz.ondragleave = () => dz.classList.remove('dragover');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('dragover'); pick(e.dataTransfer.files[0]); };
  $('caGo').onclick = async () => { if (!file) return; if ($('caSave').checked && window.AgreementStore) window.AgreementStore.save(file); run(await file.arrayBuffer(), file.name); };
  function fillSaved() {
    const l = window.AgreementStore ? window.AgreementStore.list() : [];
    $('caSaved').innerHTML = l.length ? l.map(a => `<option value="${a.id}">${esc(a.name)} (v${a.version})</option>`).join('') : '<option value="">- no saved agreement -</option>';
    $('caGoSaved').disabled = !l.length;
  }
  $('caGoSaved').onclick = async () => { const g = window.AgreementStore.list().find(a => a.id === $('caSaved').value); if (!g) return;
    try { msg('Loading saved agreement…'); run(await window.AgreementStore.buffer(g), g.name); } catch (e) { msg('Load failed: ' + (e.code || e.message), true); } };
  if (window.AgreementStore) window.AgreementStore.onChange = fillSaved; fillSaved();
  /* settings changed -> re-read the same agreement text with the new limits */
  document.addEventListener('settings:changed', () => {
    const CA = window.ContractAnalysis; if (!CA || !CA.pages) return;
    R = Core.analyze(CA.pages, window.AppSettings.all()); CA.R = R; render();
  });
  $('caQ').oninput = $('caCat').onchange = () => R && clauses();
  $('caCsv').onclick = () => { if (!R) return; const rows = [['Category', 'Term', 'Value', 'Mentions', 'Confidence', 'Page', 'Meaning', 'Source clause']].concat(R.res.map(r => [r.cat, r.label, r.val ? r.val.t : '', r.hits, CONF[r.conf][1], r.page || '', r.what, r.snip]));
    const b = new Blob([rows.map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n')], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'contract-terms.csv'; a.click(); };
})();
