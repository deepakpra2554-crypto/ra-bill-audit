/* validate.js - validates the uploaded RA bill (Excel/PDF) against the analysed text agreement.
   Needs: Contract Analysis (contract.js) + RA bill loaded by app.js. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const say = m => { const t = $('toast'); if (!t) return; t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 4500); };
  const fmt = n => (+n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const PCT = /(\d+(?:\.\d+)?)\s*(?:%|per\s?cent|percent)/i;
  const Core = window.ContractCore, DAY = 86400000;
  let rows = [], raFile = null, last = null, dateTouched = false;
  const fmtD = ms => Core.fmtDate(ms);
  const todayMs = () => { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); };
  /* bill date: user-edited field > date written in the RA bill > default (today) in the field */
  function billDate() {
    const f = $('mDate'), fv = f && f.value ? Date.parse(f.value + 'T00:00:00Z') : null;
    if (dateTouched && fv) return { ms: fv, src: 'Bill Date field' };
    for (const r of rows) {
      if (r.length > 250) continue;
      const m = r.match(/(?:bill|invoice|measurement|r\.?a\.?)\s*(?:bill\s*)?date\s*[:\-|]*\s*(.{0,40})/i);
      if (m) { const d = Core.findDates(m[1])[0]; if (d) return { ms: d.ms, src: 'Date written in RA bill' }; }
    }
    return fv ? { ms: fv, src: 'Bill Date field (default is today - enter the correct date)' } : null;
  }

  async function readRows(file) {
    const out = [];
    try {
      const buf = await file.arrayBuffer();
      if (/\.pdf$/i.test(file.name)) {
        pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
        const pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
        for (let p = 1; p <= pdf.numPages; p++) { const tc = await (await pdf.getPage(p)).getTextContent(); out.push(...tc.items.map(i => i.str + (i.hasEOL ? '\n' : ' ')).join('').split('\n')); }
      } else {
        const wb = XLSX.read(buf, { type: 'array' });
        wb.SheetNames.forEach(n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: false, defval: '' }).forEach(r => out.push(r.filter(c => c !== '').join(' | '))));
      }
    } catch (e) { console.error(e); }
    return out;
  }
  function find(re) {
    for (const r of rows) {
      if (r.length > 250 || !re.test(r)) continue;
      const p = r.match(PCT), nums = (r.replace(PCT, '').match(/\d[\d,]*\.?\d*/g) || []).map(x => parseFloat(x.replace(/,/g, ''))).filter(x => !isNaN(x));
      const amt = nums.length ? Math.max.apply(null, nums) : null;
      if (p || amt) return { row: r, pct: p ? +p[1] : null, amt };
    }
    return null;
  }

  function validate() {
    const CA = window.ContractAnalysis, ra = window.RAApp ? window.RAApp.ra() : [], wo = window.RAApp ? window.RAApp.wo() : [];
    const pill = $('valPill'), cfg = window.AppSettings.all();
    if (!CA || !ra.length) {
      pill.textContent = '📑 Agreement: not validated'; pill.style.background = '#fef3c7'; pill.style.color = '#92400e'; last = null; draw(); return;
    }
    const g = k => CA.R.res.find(r => r.key === k), an = k => { const r = g(k); return r && r.val && r.val.n != null && (r.conf === 'high' || r.conf === 'med' || r.conf === 'verify') ? r.val.n : null; }, unsure = k => { const r = g(k); return !!r && !!r.val && (r.conf === 'verify' || r.conf === 'implausible'); };
    const sum = (arr, f) => arr.reduce((a, x) => a + (+x[f] || 0), 0);
    const bases = [sum(ra, 'thisAmt'), sum(ra, 'cummAmt'), sum(ra, 'boqAmt')].filter(x => x > 0);
    const out = [], add = (check, agr, bill, res, detail, key) => out.push({ check, agr, bill, res, detail, key });

    const term = (key, label, re) => {
      const add = (c, a2, b2, r2, d2) => out.push({ check: c, agr: a2, bill: b2, res: r2, detail: d2, key });
      const r0 = g(key);
      if (r0 && r0.conf === 'implausible') return add(label, r0.val.t + ' (unusual)', 'not compared', 'warn', 'The value read from the agreement (' + r0.val.t + ') looks unusual for ' + label + ' and was not used for pass / fail - please verify it in the agreement');
      const a = an(key), b = find(re);
      if (a == null && !b) return;
      if (a != null && !b) return add(label, a + '%', 'row not found', 'warn', 'The agreement specifies ' + label + ' but no deduction row was found in the RA bill');
      if (a == null) return add(label, 'not mentioned', (b.pct != null ? b.pct + '%' : '₹ ' + fmt(b.amt)), 'warn', 'The RA bill has ' + label + ' but it was not found in the agreement - please verify');
      let bp = b.pct, how = '';
      if (bp == null && b.amt) { const m = bases.map(x => b.amt / x * 100).find(x => Math.abs(x - a) <= cfg.estPctTolerance); bp = m != null ? m : b.amt / (bases[0] || 1) * 100; how = ' (estimated from amount)'; }
      if (bp == null) return add(label, a + '%', 'value not found', 'warn', 'Bill row: ' + b.row.slice(0, 120));
      const ok = Math.abs(bp - a) <= (how ? cfg.estPctTolerance : cfg.pctTolerance);
      add(label, a + '%', (+bp.toFixed(2)) + '%' + how, ok ? 'pass' : (how ? 'warn' : 'err'), ok ? 'Matches the agreement' : 'Agreement says ' + a + '%, bill shows ' + (+bp.toFixed(2)) + '%' + (how ? ' - the bill percentage was estimated from an amount, so please verify the row manually' : ''));
    };
    term('retention', 'Retention', /retention/i);
    term('security', 'Security deposit', /security deposit|performance (guarantee|security)/i);
    term('advance', 'Mobilization advance recovery', /mobili[sz]ation advance|advance recovery/i);
    term('tds', 'TDS', /\btds\b|income tax/i);
    term('cess', 'Labour cess', /labou?r cess|bocw/i);
    // GST: CGST + SGST rows add up
    const cg = find(/\bcgst\b/i), sg = find(/\bsgst\b|\bugst\b/i), gs = (cg && sg && cg.pct != null && sg.pct != null) ? { pct: cg.pct + sg.pct, row: 'CGST + SGST' } : find(/\bgst\b|\bigst\b/i);
    const ag = an('gst');
    if (ag != null || gs) {
      if (ag != null && !gs) add('GST', ag + '%', 'row not found', 'warn', 'GST row not found in the bill');
      else if (ag == null) add('GST', 'not mentioned', gs.pct != null ? gs.pct + '%' : '-', 'warn', 'GST rate not found in the agreement - please verify');
      else if (gs.pct == null) add('GST', ag + '%', 'value not found', 'warn', 'Bill row: ' + gs.row.slice(0, 120));
      else add('GST', ag + '%', gs.pct + '%', Math.abs(gs.pct - ag) <= cfg.pctTolerance ? 'pass' : 'err', Math.abs(gs.pct - ag) <= cfg.pctTolerance ? 'Matches the agreement' : 'GST rate differs from the agreement');
    }
    // escalation
    const ec = find(/escalation|price variation/i), ev = g('esc');
    if (ev && ev.val && /^Not allowed/.test(ev.val.t)) {
      const bounded = ev.val.bounded, open = bounded && ev.val.ms && billDate() && billDate().ms > ev.val.ms;
      if (ec && ec.amt) add('Price escalation', ev.val.t, '₹ ' + fmt(ec.amt), bounded ? 'warn' : 'err', bounded ? (open ? 'The no-escalation period appears to have ended before this bill - escalation may be claimable; verify the clause' : 'Escalation is excluded only for a limited period - confirm the bill falls within it') : 'The agreement does not allow escalation, but the RA bill claims it');
      else add('Price escalation', ev.val.t, 'no claim', 'pass', 'No escalation claimed');
    } else if (ec && ec.amt) add('Price escalation', ev && ev.hits ? 'Mentioned' : 'not mentioned', '₹ ' + fmt(ec.amt), 'warn', 'Escalation is claimed - verify against the agreement clause');
    // ---- time rules: start / completion / delay damages / progress ----
    const S = CA.R.schedule || {}, bd = billDate(), ldv = g('ld') && g('ld').val, ldb = find(/liquidated|delay (damages|penalty)|late completion|\bld\b/i);
    const cvNum = an('value'), basis = cvNum || sum(wo, 'boqAmt') || sum(ra, 'boqAmt'), cumAmt = sum(ra, 'cummAmt');
    if (S.mismatchDays != null && S.mismatchDays > cfg.dateMismatchDays) add('Agreement: dates vs period', fmtD(S.end) + ' (stated date)', Math.round(S.periodDays) + ' days period', 'warn', 'Start date + completion period differs from the stated completion date by ' + Math.round(S.mismatchDays) + ' days - please verify the agreement', 'endDate');
    if (S.start && bd) {
      const src = ' [' + bd.src + ']';
      if (bd.ms < S.start) add('Bill date vs commencement', 'Start ' + fmtD(S.start), fmtD(bd.ms) + src, 'err', 'The bill date is before the work started (' + S.startSrc + ')', 'startDate');
      if (S.end) {
        const delay = Math.ceil((bd.ms - S.end) / DAY), tot = S.end - S.start, pctT = tot > 0 ? Math.max(0, (bd.ms - S.start) / tot * 100) : null;
        if (delay > 0) {
          const p = (ldv && ldv.per) || cfg.ldDefaultPeriod, n = p === 'day' ? delay : p === 'week' ? Math.ceil(delay / 7) : Math.ceil(delay / cfg.daysPerMonth);
          let exp = null, capped = false;
          if (ldv && ldv.pct != null && basis) exp = basis * ldv.pct / 100 * n; else if (ldv && ldv.amt) exp = ldv.amt * n;
          if (exp != null && ldv.cap != null && basis && exp > basis * ldv.cap / 100) { exp = basis * ldv.cap / 100; capped = true; }
          const note = exp != null ? ' Estimated LD ≈ ₹ ' + fmt(exp) + ' (' + n + ' ' + p + (n > 1 ? 's' : '') + (capped ? ', maximum cap applied' : '') + ')' + (ldv && !ldv.per ? ' - the agreement does not state the period clearly, assuming per week' : '') + '.' : '';
          add('Completion time (delay)', 'Due ' + fmtD(S.end), fmtD(bd.ms) + src + ' · ' + delay + ' days late', ldb ? 'warn' : 'err',
            ldb ? 'The bill is dated after the scheduled completion. An LD row is present in the bill - verify the amount.' + note : 'The bill is dated after the scheduled completion but no LD deduction was found. Unless an extension of time (EOT) was sanctioned, LD should be deducted.' + note, 'ld');
          if (exp != null && ldb && ldb.amt) { const ok = Math.abs(ldb.amt - exp) <= cfg.ldAmountTolerance / 100 * exp; add('LD amount', '≈ ₹ ' + fmt(exp), '₹ ' + fmt(ldb.amt), ok ? 'pass' : 'warn', ok ? 'LD amount is consistent with the agreement' : 'LD amount differs from the agreement (could be due to EOT or part delay)', 'ld'); }
        } else add('Completion time (delay)', 'Due ' + fmtD(S.end), fmtD(bd.ms) + src, 'pass', 'Bill is within the time limit (' + (-delay) + ' days remaining)', 'period');
        if (pctT != null && basis && cumAmt) {
          const pctB = cumAmt / basis * 100, behind = Math.min(pctT, 100) - pctB;
          add('Progress vs time', 'Time elapsed ' + Math.min(pctT, 999).toFixed(0) + '%', 'Billed ' + pctB.toFixed(1) + '%', pctT >= 100 && pctB < cfg.fullBillingPct ? 'warn' : behind > cfg.progressLag ? 'warn' : 'info',
            pctT >= 100 && pctB < cfg.fullBillingPct ? 'Time has fully elapsed but ' + (100 - pctB).toFixed(1) + '% of the work is still unbilled - check delay / EOT' : behind > cfg.progressLag ? 'Progress is well behind schedule (' + behind.toFixed(0) + ' points)' : 'Progress is in line with the time elapsed', 'period');
        }
      }
    } else if (S.end || S.periodDays) add('Completion time', S.end ? 'Due ' + fmtD(S.end) : Math.round(S.periodDays) + ' days', bd ? fmtD(bd.ms) : 'no bill date', 'info', 'The start date was not found in the agreement, so the time check could not be done - review the dates in the agreement', 'period');
    if (!S.end && ldv == null && ldb) add('Delay damages (LD)', 'not mentioned', ldb.pct != null ? ldb.pct + '%' : '₹ ' + fmt(ldb.amt), 'warn', 'The RA bill has LD but it was not found in the agreement - please verify', 'ld');
    if (S.end && g('dlp') && g('dlp').val) add('Defect liability (info)', g('dlp').val.t, 'DLP end ≈ ' + fmtD(S.end + g('dlp').val.days * DAY), 'info', 'Retention / security should be released only after this date - flag any earlier release', 'dlp');
    const pay = g('payment') && g('payment').val; if (pay && bd) add('Payment due date', 'Within ' + pay.t, fmtD(bd.ms + pay.days * DAY), 'info', 'Interest may apply on late payment (see the agreement clause)', 'payment');
    // contract value
    const cv = an('value');
    if (cv) {
      const tot = sum(ra, 'boqAmt') || sum(wo, 'boqAmt'), cum = sum(ra, 'cummAmt');
      if (tot) { const d = (tot - cv) / cv * 100; add('Contract value vs bill/WO total', '₹ ' + fmt(cv), '₹ ' + fmt(tot), Math.abs(d) <= cfg.contractValueTolerance ? 'pass' : 'warn', Math.abs(d) <= cfg.contractValueTolerance ? 'Matches the agreement value' : 'Differs by ' + d.toFixed(1) + '% (fine if there is an amendment)'); }
      if (cum) add('Cumulative billing vs contract value', '₹ ' + fmt(cv), '₹ ' + fmt(cum), cum > cv ? 'err' : 'pass', cum > cv ? 'Cumulative billing exceeds the contract value' : 'Within the contract value (' + (cum / cv * 100).toFixed(1) + '%)');
    }
    const vr = g('variation') && g('variation').val;
    if (vr && vr.n != null && cvNum) { const tot2 = sum(ra, 'boqAmt') || sum(wo, 'boqAmt'); if (tot2) { const d = (tot2 - cvNum) / cvNum * 100; add('Variation limit', '± ' + vr.n + '%', (d >= 0 ? '+' : '') + d.toFixed(1) + '%', Math.abs(d) > vr.n ? 'err' : 'pass', Math.abs(d) > vr.n ? 'Deviation from the contract value exceeds the limit in the agreement' : 'Within the limit', 'variation'); } }
    out.forEach(x => { if (!x.key) x.key = { 'GST': 'gst', 'Price escalation': 'esc', 'Contract value vs bill/WO total': 'value', 'Cumulative billing vs contract value': 'value' }[x.check]; });
    out.forEach(x => { if (x.res === 'err' && x.key && unsure(x.key)) { x.res = 'warn'; x.detail += ' [Agreement value is uncertain - verify before acting]'; } });
    if (!out.length) add('Terms check', '-', '-', 'info', 'No comparable term was found in the agreement or the bill');

    // item table
    const items = [];
    const AI = CA.AI || [], map = new Map(AI.map(i => [String(i.si), i]));
    if (AI.length >= cfg.minAgreementItems) ra.forEach(r => {
      const a = map.get(String(r.si));
      if (!a) return items.push([r.si, r.desc, 'Item not in the agreement table', '-', 'Qty ' + fmt(r.boqQty) + ' @ ' + fmt(r.rate)]);
      if (r.rate != null && a.rate && Math.abs(r.rate - a.rate) > a.rate * cfg.rateTolerance / 100) items.push([r.si, r.desc, 'Rate mismatch', '₹ ' + fmt(a.rate), '₹ ' + fmt(r.rate)]);
      const q = r.cummQty != null ? r.cummQty : r.boqQty;
      if (q != null && a.boqQty && q > a.boqQty * (1 + cfg.qtyTolerance / 100)) items.push([r.si, r.desc, 'Qty exceeds agreement', fmt(a.boqQty), fmt(q)]);
    });
    last = { out, items, hasItems: AI.length >= cfg.minAgreementItems, nAI: AI.length };
    const e = out.filter(x => x.res === 'err').length + items.length, w = out.filter(x => x.res === 'warn').length, p = out.filter(x => x.res === 'pass').length;
    pill.textContent = '📑 Agreement: ' + p + ' pass · ' + w + ' warn · ' + e + ' err';
    pill.style.background = e ? '#fee2e2' : w ? '#fef3c7' : '#dcfce7'; pill.style.color = e ? '#991b1b' : w ? '#92400e' : '#166534';
    draw();
  }

  function clauseOf(key) {
    const r = key && window.ContractAnalysis ? window.ContractAnalysis.R.res.find(z => z.key === key) : null;
    return r && r.snip ? r.snip.slice(0, 160) + (r.page ? ' (p.' + r.page + ')' : '') : '-';
  }
  function draw() {
    const T = { pass: ['ok', 'Pass'], warn: ['warn', 'Warning'], err: ['err', 'Error'], info: ['info', 'Info'] };
    if (!last) {
      const CA = window.ContractAnalysis, ra = window.RAApp ? window.RAApp.ra() : [];
      $('cvKpis').innerHTML = '';
      $('cvBody').innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px">${!CA ? '⚠ First upload and analyze the agreement (text PDF) under Contract Analysis.' : ''} ${!ra.length ? '⚠ Upload the RA bill (Excel/PDF) from the New analysis page.' : ''}</td></tr>`;
      $('cvItems').innerHTML = ''; $('cvNote').textContent = ''; $('cvItemNote').textContent = ''; return;
    }
    const c = k => last.out.filter(x => x.res === k).length;
    $('cvKpis').innerHTML = [['Checks', last.out.length, ''], ['Pass', c('pass'), 'success'], ['Warnings', c('warn'), 'warning'], ['Errors', c('err'), 'danger'], ['Item mismatches', last.items.length, 'danger']]
      .map(k => `<div class="dash-card ${k[2]}"><div class="d-label">${k[0]}</div><div class="d-value">${k[1]}</div></div>`).join('');
    $('cvNote').textContent = 'Agreement: ' + window.ContractAnalysis.name;
    $('cvBody').innerHTML = last.out.map(x => `<tr><td><b>${esc(x.check)}</b></td><td>${esc(x.agr)}</td><td>${esc(x.bill)}</td><td><span class="ca-tag ${T[x.res][0]}">${T[x.res][1]}</span></td><td class="ca-snip">${esc(x.detail)}</td><td class="ca-snip">${esc(clauseOf(x.key))}</td></tr>`).join('');
    $('cvItemNote').textContent = last.hasItems ? last.nAI + ' agreement items read' : 'No item table (SI/Qty/Rate) found in the agreement - only terms were checked';
    $('cvItems').innerHTML = last.items.length ? last.items.slice(0, window.AppSettings.get('maxItemRows')).map(r => `<tr><td>${esc(r[0])}</td><td class="ca-snip">${esc(r[1])}</td><td>${esc(r[2])}</td><td>${esc(r[3])}</td><td>${esc(r[4])}</td></tr>`).join('')
      : `<tr><td colspan="5" style="text-align:center;padding:20px;color:#64748b">${last.hasItems ? '✅ No item mismatches' : '-'}</td></tr>`;
  }

  document.addEventListener('abstract:loaded', async e => {
    if (e.detail.type === 'ra') {
      raFile = e.detail.file; rows = await readRows(raFile);
      if (!window.ContractAnalysis) say('⚠ The RA bill has not been validated against an agreement yet - upload an agreement under Contract Analysis');
    }
    validate();
  });
  document.addEventListener('contract:analyzed', () => { validate(); if (window.RAApp && window.RAApp.ra().length) say('RA bill validated against the agreement ✓'); });
  if ($('mDate')) $('mDate').addEventListener('input', () => { dateTouched = true; validate(); });
  document.addEventListener('settings:changed', () => validate());
  $('valPill').onclick = () => { $('caNav').classList.add('open'); window.CAGo('validate'); };
  draw();
})();
