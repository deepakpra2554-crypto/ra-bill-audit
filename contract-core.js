/* contract-core.js - pure text analysis of a contract agreement (no DOM, no network).
   Browser: window.ContractCore   Node: module.exports  (used for testing)
   analyze(pagesOrText) -> { pages, words, res[], schedule, summary[] } */
(function (root) {
  'use strict';
  const DAY = 86400000;
  let CFG = null; /* active settings (see settings.js) - set by analyze() */
  const fmtN = n => (+n).toLocaleString('en-IN', { maximumFractionDigits: 2 });

  /* ---------- number words (five, twenty five, one hundred and twenty) ---------- */
  const NUMW = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
  const NW = Object.keys(NUMW).join('|');
  const WORDSEQ = '(?:(?:' + NW + '|hundred)(?:[\\s-]+(?:and\\s+)?(?:' + NW + '|hundred))*)';
  const NUM = '(\\d+(?:\\.\\d+)?|\\b' + WORDSEQ + '\\b)';
  function wordToNum(s) {
    let cur = 0;
    s.toLowerCase().replace(/-/g, ' ').split(/\s+/).forEach(w => { if (w === 'and' || !w) return; if (w === 'hundred') cur = (cur || 1) * 100; else cur += NUMW[w] || 0; });
    return cur;
  }
  const toN = tok => /^\d/.test(tok) ? parseFloat(tok) : wordToNum(tok);

  const PCT = new RegExp(NUM + '\\s*(?:\\([^)]{0,25}\\)\\s*)?(?:%|per\\s?cent(?:age)?\\b|percent\\b)', 'gi');
  const DUR = new RegExp(NUM + '\\s*(?:\\([^)]{0,30}\\)\\s*)?(?:calendar\\s+)?(months?|days?|weeks?|years?)\\b', 'gi');
  const RS1 = /(?:Rs\.?|INR|₹|Rupees)\s*([\d,]+(?:\.\d+)?)(?:\s*\/-)?\s*(crores?|crs?\b|lakhs?|lacs?)?/gi;
  const RS2 = /(\d+(?:\.\d+)?)\s*(crores?|lakhs?|lacs?)\b/gi;

  function all(re, s) {
    const g = new RegExp(re.source, re.flags.indexOf('g') >= 0 ? re.flags : re.flags + 'g'); const out = []; let m;
    while ((m = g.exec(s))) { out.push(m); if (!m[0].length) g.lastIndex++; }
    return out;
  }
  const trimN = n => String(+(+n).toFixed(2));

  /* ---------- dates ---------- */
  const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  const MONRE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
  const D1 = /\b(\d{1,2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{4}|\d{2})\b/g;
  const D2 = new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?[\\s,-]+(?:day\\s+of\\s+)?' + MONRE + '\\.?[\\s,-]+(\\d{4})\\b', 'gi');
  const D3 = new RegExp('\\b' + MONRE + '\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b', 'gi');
  function mk(y, m, d) {
    if (y < 100) y += 2000;
    if (y < 1990 || y > 2100 || m < 0 || m > 11 || d < 1 || d > 31) return null;
    const ms = Date.UTC(y, m, d); return new Date(ms).getUTCMonth() === m ? ms : null;
  }
  const MN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmtDate = ms => { const d = new Date(ms); return d.getUTCDate() + ' ' + MN[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  function findDates(s) {
    const out = [];
    all(D1, s).forEach(m => { const ms = mk(+m[3], +m[2] - 1, +m[1]); if (ms != null) out.push({ pos: m.index, ms }); });
    all(D2, s).forEach(m => { const ms = mk(+m[3], MON[m[2].slice(0, 3).toLowerCase()], +m[1]); if (ms != null) out.push({ pos: m.index, ms }); });
    all(D3, s).forEach(m => { const ms = mk(+m[3], MON[m[1].slice(0, 3).toLowerCase()], +m[2]); if (ms != null) out.push({ pos: m.index, ms }); });
    return out.sort((a, b) => a.pos - b.pos).map(x => ({ pos: x.pos, ms: x.ms, t: fmtDate(x.ms) }));
  }

  /* ---------- value extractors: return candidates {pos, val} ---------- */
  const per = s => { const m = s.match(/(?:per|each|every|a|for every|for each|for)\s+(?:completed\s+|full\s+)?(?:day|week|month)|daily|weekly|monthly/i); if (!m) return null; const w = m[0].match(/day|week|month|daily|weekly|monthly/i)[0].toLowerCase(); return { daily: 'day', weekly: 'week', monthly: 'month' }[w] || w; };
  const EX = {
    pct(s) {
      const out = []; let last = null;
      all(PCT, s).forEach(m => { const n = toN(m[1]); if (!(n >= 0 && n <= 100)) return; if (last && last.n === n && m.index - last.pos < 45) return; last = { n, pos: m.index }; out.push({ pos: m.index, val: { t: trimN(n) + '%', n } }); });
      return out;
    },
    gst(s) {
      const c = EX.pct(s);
      if (/cgst/i.test(s) && /sgst|utgst/i.test(s) && c.length >= 2) { const n = c[0].val.n + c[1].val.n; return [{ pos: c[0].pos, val: { t: trimN(n) + '% (CGST+SGST)', n } }]; }
      return c;
    },
    rs(s) {
      const out = [];
      all(RS1, s).forEach(m => { let n = parseFloat(m[1].replace(/,/g, '')); if (m[2]) n *= /^c/i.test(m[2]) ? 1e7 : 1e5; if (n >= CFG.minMoneyAmount) out.push({ pos: m.index, val: { t: '₹ ' + fmtN(n), n } }); });
      all(RS2, s).forEach(m => { const n = parseFloat(m[1]) * (/^c/i.test(m[2]) ? 1e7 : 1e5); if (n >= CFG.minMoneyAmount) out.push({ pos: m.index, val: { t: '₹ ' + fmtN(n), n } }); });
      return out;
    },
    dur(s, t) {
      const out = [];
      all(DUR, s).forEach(m => {
        const u = m[2].toLowerCase().replace(/s$/, ''), n = toN(m[1]);
        if (t && t.unit && !t.unit.test(u)) return;
        if (!(n > 0)) return;
        const days = u === 'day' ? n : u === 'week' ? n * 7 : u === 'month' ? n * CFG.daysPerMonth : n * CFG.daysPerYear;
        out.push({ pos: m.index, val: { t: trimN(n) + ' ' + u + (n === 1 ? '' : 's'), n, unit: u, days } });
      });
      return out;
    },
    date(s) { return findDates(s).map(d => ({ pos: d.pos, val: { t: d.t, ms: d.ms } })); },
    freq(s) { const m = s.match(/monthly|fortnightly|quarterly|weekly|bi-?monthly/i); return m ? [{ pos: m.index, val: { t: m[0][0].toUpperCase() + m[0].slice(1).toLowerCase() } }] : []; },
    esc(s) {
      if (/no (?:price )?(?:escalation|variation)|not (?:be )?(?:entitled|eligible|admissible|payable)[^.]{0,60}(?:escalation|variation)|(?:escalation|variation)[^.]{0,60}not (?:be )?(?:admissible|payable|applicable|allowed)|rates? [^.]{0,30}(?:firm|fixed)|firm and fixed|no (?:extra )?(?:claim|payment) (?:on account of|for) (?:escalation|rise)/i.test(s)) {
        const lim = s.match(/\b(?:till|until|upto|up to|before|prior to|for the first|during the first|within the first)\b/i), d = lim ? findDates(s.slice(lim.index))[0] : null;
        if (d) return [{ pos: 0, val: { t: 'Not allowed until ' + d.t, ms: d.ms, bounded: true } }];
        if (lim && /\d+\s*months?/i.test(s.slice(lim.index))) return [{ pos: 0, val: { t: 'Not allowed for an initial period', bounded: true } }];
        return [{ pos: 0, val: { t: 'Not allowed' } }];
      }
      if (/escalation[^.]{0,60}(?:shall|will|is|are) (?:be )?(?:paid|admissible|allowed|applicable|payable)|price (?:variation|adjustment) (?:clause|formula)|\bpvc\b/i.test(s)) return [{ pos: 0, val: { t: 'Allowed (formula)' } }];
      return [{ pos: 0, bias: 100, val: { t: 'Mentioned' } }];
    },
    ld(s) {
      const pcts = all(PCT, s).map(m => ({ pos: m.index, n: toN(m[1]) })).filter(x => x.n >= 0 && x.n <= 100);
      const isCap = p => /(max(?:imum)?|not (?:to )?exceed(?:ing)?|up ?to|ceiling|limited to|not more than|subject to a|aggregate)\b[^%]*$/i.test(s.slice(Math.max(0, p - 70), p));
      const rate = pcts.find(x => !isCap(x.pos)), cap = pcts.find(x => isCap(x.pos));
      const p = per(s);
      if (rate) return [{ pos: rate.pos, val: { t: trimN(rate.n) + '%' + (p ? ' per ' + p : '') + (cap && cap.n !== rate.n ? ', max ' + trimN(cap.n) + '%' : ''), n: rate.n, pct: rate.n, per: p, cap: cap ? cap.n : null } }];
      const a = EX.rs(s)[0];
      if (a) return [{ pos: a.pos, val: { t: a.val.t + (p ? ' per ' + p : ''), n: a.val.n, amt: a.val.n, per: p, cap: cap ? cap.n : null } }];
      return [];
    }
  };

  /* ---------- topics: keyword, value type, plain-language explanation ---------- */
  const T = (key, cat, label, kw, v, extra) => Object.assign({ key, cat, label, kw, v }, extra || {});
  const GET = (g, k) => { const r = g(k); return r && r.val ? r.val : null; };
  const TOPICS = [
    T('value', 'Financial', 'Contract value', /contract (?:value|sum|price|amount)|tendered amount|agreement (?:value|amount)|accepted (?:tender )?(?:amount|value)|(?:total )?(?:cost|value) of (?:the )?(?:work|contract)|lump ?sum price|work order value/i, 'rs', {
      what: 'The total sanctioned amount for the whole work on which the agreement was signed. Security, retention, LD and similar percentages are all applied on this value.',
      check: 'The cumulative billed amount in the RA bill should not exceed this value. If it does, there should be an approved variation / extra item.',
      dyn: v => v ? 'The total contract value is ' + v.t + '.' : ''
    }),
    T('wodate', 'Time', 'Work order / LOA date', /work order|letter of (?:acceptance|award|intent)|\bloa\b|\bloi\b|award of (?:the )?work|agreement (?:is )?(?:made|entered|executed|dated)|dated this/i, 'date', {
      what: 'The date of the Work Order / Letter of Acceptance or the agreement. In many contracts the time for the work is counted from this date.',
      check: 'The RA bill\'s time period should be consistent with this date.',
      dyn: v => v ? 'Reference date: ' + v.t + '.' : ''
    }),
    T('startDate', 'Time', 'Commencement (start) date', /date of (?:commencement|start)|commencement date|start date|date of handing over (?:of )?(?:the )?site|site handover|commence(?:ment)? (?:of )?(?:the )?works?|works? shall commence|stipulated date of start|from the date of (?:issue of )?(?:the )?(?:work order|letter of (?:acceptance|award|intent)|award|handing over)/i, 'date', {
      what: 'The date from which the completion period starts counting.',
      check: 'The RA bill date must be after the commencement date. Time elapsed % is calculated from it.',
      dyn: v => v ? 'The work is treated as starting on ' + v.t + '.' : ''
    }),
    T('period', 'Time', 'Completion period', /(?:time|period) (?:of|for|allowed for) completion|completion period|period of contract|contract period|stipulated period|completed within|complet(?:e|ed|ion) (?:of )?(?:the )?works? within|time is (?:of )?the essence/i, 'dur', {
      what: 'The total time allowed to complete the work.',
      check: 'The bill date should fall within start date + completion period. If it is later, delay damages (LD) may apply unless an extension of time was granted.',
      dyn: (v, g, S) => v ? 'The work must be completed in ' + v.t + ' (≈ ' + Math.round(v.days) + ' days)' + (S && S.end ? ' - scheduled completion ' + fmtDate(S.end) + '.' : '.') : ''
    }),
    T('endDate', 'Time', 'Completion date', /date of completion|completion date|stipulated date of completion|scheduled completion|(?:completed|completion) on or before|(?:shall|to) be completed by/i, 'date', {
      what: 'The final completion date stated in the agreement. Work after this date is treated as delayed.',
      check: 'If the bill date is after this date, delay / LD is checked.',
      dyn: v => v ? 'The work should be completed by ' + v.t + '.' : ''
    }),
    T('retention', 'Financial', 'Retention money', /retention/i, 'pct', {
      what: 'A percentage of each RA bill payment is withheld from the contractor as a guarantee. It is released after the defect liability period / final bill.',
      check: 'The RA bill should have a retention deduction row and the % should equal the agreement.',
      dyn: (v, g) => { if (!v || v.n == null) return ''; const cv = GET(g, 'value'); return '₹' + fmtN(1e5 * v.n / 100) + ' is withheld on every ₹1,00,000 billed' + (cv ? '; across the whole contract up to ≈ ₹' + fmtN(cv.n * v.n / 100) + ' may be retained.' : '.'); }
    }),
    T('security', 'Financial', 'Security deposit / Performance guarantee', /security deposit|performance (?:bank )?guarantee|performance security|\bpbg\b/i, 'pct', {
      what: 'A guarantee that the work will be done properly. Taken as cash, a bank guarantee or deductions from bills, and returned after the defect liability period.',
      check: 'If it is deducted from bills, the deduction row and % should match the agreement.',
      dyn: (v, g) => { if (!v || v.n == null) return ''; const cv = GET(g, 'value'); return v.t + ' of the contract value' + (cv ? ' = ≈ ₹' + fmtN(cv.n * v.n / 100) + '.' : '.'); }
    }),
    T('emd', 'Financial', 'Earnest money (EMD)', /earnest money|\bemd\b|bid security/i, 'pct', {
      what: 'The deposit paid while submitting the tender. It is often adjusted against the security deposit once the work is awarded.',
      check: 'If the RA bill mentions EMD adjustment / refund, match it with the % in the agreement.',
      dyn: (v, g) => { if (!v || v.n == null) return ''; const cv = GET(g, 'value'); return 'EMD ' + v.t + (cv ? ' (≈ ₹' + fmtN(cv.n * v.n / 100) + ')' : '') + '.'; }
    }),
    T('matadvance', 'Financial', 'Machinery / material advance', /(?:machinery|equipment|material)s?(?:\s*(?:\/|&|and|or)\s*(?:machinery|equipment|material)s?)* advance|secured advance|advance against (?:machinery|equipment|material)/i, 'pct', {
      what: 'An advance paid against specific machinery / equipment / material (often against a proforma invoice). It is separate from the mobilization advance and is recovered from later bills.',
      check: 'If paid, the RA bill should show the corresponding recovery. Its percentage can legitimately be high (up to 100% of the invoice).',
      dyn: v => v && v.n != null ? 'Advance of ' + v.t + ' against machinery / material.' : ''
    }),
    T('advance', 'Financial', 'Mobilization advance', /mobili[sz]ation advance|initial advance|advance payment|\bmob(?:\.|ilisation)? advance/i, 'pct', {
      what: 'Money paid to the contractor up front to start the work. It is recovered (deducted) from subsequent RA bills, sometimes with interest.',
      check: 'If an advance was paid, every RA bill should have a recovery row. Cumulative recovery should not exceed the advance.',
      dyn: (v, g) => { if (!v || v.n == null) return ''; const cv = GET(g, 'value'); return 'The advance is ' + v.t + ' of the contract value' + (cv ? ' (≈ ₹' + fmtN(cv.n * v.n / 100) + ')' : '') + ' - it is recovered from RA bills.'; }
    }),
    T('ld', 'Penalty', 'Liquidated damages (delay)', /liquidated damages|delay (?:damages|penalty|compensation)|compensation for (?:delay|late)|late completion|penalty for delay/i, 'ld', {
      what: 'The penalty (damages) deducted from the contractor if the work is late - usually a % of the contract value per week/day, up to a maximum limit.',
      check: 'If the bill date is after the completion date, the bill should carry an LD deduction. LD does not apply if an extension of time (EOT) was granted.',
      dyn: (v, g) => {
        if (!v) return ''; const cv = GET(g, 'value'); const p = v.per || CFG.ldDefaultPeriod;
        let s = 'If the work is late: ' + v.t + ' (for every ' + p + ' of delay).';
        if (v.pct != null && cv) s += ' That is ≈ ₹' + fmtN(cv.n * v.pct / 100) + ' per ' + p + (v.cap != null ? ', maximum ≈ ₹' + fmtN(cv.n * v.cap / 100) : '') + '.';
        return s;
      }
    }),
    T('esc', 'Financial', 'Price escalation', /price (?:variation|escalation|adjustment)|escalation|firm and fixed/i, 'esc', {
      what: 'Whether the contractor gets extra payment when material / labour prices rise.',
      check: 'If escalation is not allowed, the RA bill must not contain any escalation / price variation claim.',
      dyn: v => !v ? '' : v.bounded ? 'Escalation is excluded only for a limited period (' + v.t + ') - it may be claimable afterwards; read the clause.' : v.t === 'Not allowed' ? 'Rates are fixed - no escalation / price variation can be claimed in the RA bill.' : v.t === 'Allowed (formula)' ? 'Escalation is allowed as per a formula - verify the formula in the original agreement.' : 'The clause mentions escalation; check the original agreement to see whether it is allowed.'
    }),
    T('gst', 'Financial', 'GST', /\bgst\b|goods and services tax|\bcgst\b|\bsgst\b|\bigst\b/i, 'gst', {
      what: 'The tax charged on the bill (CGST + SGST or IGST). The rate is fixed in the agreement (rates are often quoted exclusive of GST).',
      check: 'The GST rate in the RA bill should match the rate in the agreement.',
      dyn: v => v ? 'GST of ' + v.t + ' was found.' : ''
    }),
    T('tds', 'Financial', 'TDS', /\btds\b|tax deducted at source|income[- ]tax (?:deduct|at source)|deduct(?:ed|ion)? of income[- ]tax/i, 'pct', {
      what: 'Income tax deducted at source from the payment. It is deposited with the tax department and adjusted against the contractor\'s tax.',
      check: 'The TDS deduction % in the RA bill should match the agreement / applicable rule.',
      dyn: v => v && v.n != null ? 'TDS of ' + v.t + ' is deducted from every bill.' : ''
    }),
    T('cess', 'Financial', 'Labour cess', /labou?r (?:welfare )?cess|\bbocw\b|building and other construction workers/i, 'pct', {
      what: 'A cess deducted for the construction workers\' welfare fund (usually 1%).',
      check: 'The RA bill should have a labour cess deduction row and the % should match.',
      dyn: v => v && v.n != null ? 'Labour cess of ' + v.t + ' is deducted from the bill.' : ''
    }),
    T('payment', 'Financial', 'Payment terms', /payment[^.]{0,80}within|within[^.]{0,60}(?:of|from)[^.]{0,40}(?:bill|invoice|certificate|measurement)|(?:ra|running account|interim|final) bills?|payment (?:shall|will|to) be (?:made|released|paid)/i, 'dur', {
      unit: /day|week|month/,
      what: 'The number of days within which payment must be made after the RA bill is received / certified.',
      check: 'Payment due date = bill date + these days. Interest may apply on late payment.',
      dyn: v => v ? 'Payment should be made within ' + v.t + ' of the bill.' : ''
    }),
    T('billing', 'Financial', 'Billing frequency', /(?:monthly|fortnightly|quarterly|weekly|bi-?monthly)[^.]{0,60}(?:bill|measurement|payment|invoice)|(?:ra|running account|interim)[^.]{0,40}bills?[^.]{0,40}(?:monthly|fortnightly|quarterly)/i, 'freq', {
      what: 'How often RA (running account) bills are to be prepared / submitted.',
      check: 'The gap between two RA bills should follow this frequency.',
      dyn: v => v ? 'RA bills should be submitted ' + v.t.toLowerCase() + '.' : ''
    }),
    T('dlp', 'Quality', 'Defect liability period', /defects? liability|defects? (?:correction|rectification)|maintenance period|warranty period|guarantee period/i, 'dur', {
      what: 'For this period after completion, the contractor must fix defects at their own cost. Retention / security is released after it.',
      check: 'Retention / security should not be released within the DLP (some contracts allow a partial release).',
      dyn: (v, g, S) => v ? 'Defect liability for ' + v.t + ' after completion' + (S && S.end ? ' - until ≈ ' + fmtDate(S.end + v.days * DAY) + '.' : '.') : ''
    }),
    T('eot', 'Time', 'Extension of time (EOT)', /extension of time|\beot\b|time extension|extend(?:ed)? (?:the )?(?:time|period|date) (?:of|for) completion/i, null, {
      what: 'Extra time given to the contractor for reasons such as owner-side delays or force majeure. LD does not apply when EOT is granted.',
      check: 'If the bill date is after the completion date, check whether EOT was sanctioned.',
      dyn: () => ''
    }),
    T('variation', 'Scope', 'Variation / deviation limit', /deviation|variations? (?:in|of|up ?to|limit|order)|quantit(?:y|ies) (?:variation|deviation)|extra items?|excess quantit|\+\/-|plus or minus/i, 'pct', {
      not: /price (?:variation|escalation)/i,
      what: 'How much the BOQ quantities / items may change (up or down) without a new rate. Beyond this a new rate / approval is needed.',
      check: 'The RA bill\'s total value / quantity should not deviate from the contract value by more than this limit.',
      dyn: v => v && v.n != null ? 'Quantity / value may change by up to ' + v.t + '.' : ''
    }),
    T('quality', 'Quality', 'Quality / Testing', /quality|testing|inspection/i, null, {
      what: 'Rules for material quality, testing and inspection (IS codes, lab tests, engineer\'s approval).',
      check: 'Test reports / approvals should be available for the items in the RA bill.', dyn: () => ''
    }),
    T('insurance', 'Legal', 'Insurance', /insurance/i, null, {
      what: 'Responsibility for insuring the work, workers and materials (usually the contractor\'s).',
      check: 'The policy should be valid and cover the whole duration of the work.', dyn: () => ''
    }),
    T('arb', 'Legal', 'Arbitration / Disputes', /arbitrat|dispute/i, null, {
      what: 'How disputes are to be resolved (arbitration, court or the engineer\'s decision).',
      check: 'If a bill is disputed, follow the process in this clause.', dyn: () => ''
    }),
    T('term', 'Legal', 'Termination', /terminat|determination of contract|rescission/i, 'dur', {
      unit: /day|week|month/,
      what: 'The circumstances and notice period under which the owner or contractor can terminate the contract.',
      check: 'If the work has stalled or is badly delayed, check the notice period in the termination clause.',
      dyn: v => v ? 'Notice period ≈ ' + v.t + '.' : ''
    }),
    T('fm', 'Legal', 'Force majeure', /force majeure|act of god|natural calamit/i, null, {
      what: 'External events (floods, earthquakes, war, lockdown) for which the contractor is not responsible and for which a time extension may be granted.',
      check: 'If a delay is due to force majeure, look for the written claim and EOT approval.', dyn: () => ''
    }),
    T('subcon', 'Legal', 'Sub-contracting', /sub-?contract|sub-?let|assign(?:ment)? of (?:the )?contract/i, null, {
      what: 'Whether the contractor may give the work to someone else (usually the owner\'s written permission is needed).',
      check: 'If a sub-contractor\'s name / bill appears, look for the permission letter.', dyn: () => ''
    }),
    T('interest', 'Financial', 'Interest', /interest (?:at|@|on|rate)|bears? interest|rate of interest/i, 'pct', {
      what: 'Interest charged on advances or on late payment.',
      check: 'If interest is deducted in the advance recovery, the rate should match the agreement.',
      dyn: v => v && v.n != null ? 'Interest of ' + v.t + ' (see the clause for what it applies to).' : ''
    }),
    T('final', 'Scope', 'Final bill / completion certificate', /final bill|completion certificate|final measurement|virtual completion|taking over/i, null, {
      what: 'The process for final measurement, completion certificate and final payment when the work ends.',
      check: 'On the final bill, check the conditions for releasing retention / security.', dyn: () => ''
    })
  ];

  /* ---------- text -> clauses (sentences with page + clause number) ---------- */
  function normalize(t) {
    return String(t || '').replace(/ /g, ' ').replace(/[‘’]/g, "'").replace(/[ \t]+/g, ' ')
      .replace(/½/g, '0.5').replace(/¼/g, '0.25').replace(/\b1\s*\/\s*2\s*(?=%|per\s?cent)/gi, '0.5').replace(/\b1\s*\/\s*4\s*(?=%|per\s?cent)/gi, '0.25');
  }
  const NEWPARA = /^(?:\d{1,2}(?:\.\d+){0,3}[.)]\s+\S|\d{1,2}\.\d+(?:\.\d+)*\s+[A-Z]|\([a-z]{1,3}\)\s|\([ivx]+\)\s)/;
  const NEWPARA2 = /^(?:article|clause|section|schedule|annexure)\b/i;
  const DOT = '․';
  const ABBR = /\b(Rs|No|Nos|Sl|Dt|Ref|Art|Sr|Mr|Mrs|Dr|viz|etc|approx|Sec|Cl|Para|Sch|Annx|M\/s|Govt|Dept|Ltd|Pvt|Co|Regd|Esq|St)\./gi;
  /* payment-stage / milestone tables and bullet lists give misleading % values - do not read terms from them */
  function isTable(s) {
    return (s.match(/[•▪●■◦]/g) || []).length >= 2 || /\bS\.?\s?no\b[^.]{0,40}\b(?:payment stages?|milestones?|description)\b/i.test(s) || (s.match(/\d+(?:\.\d+)?\s*%/g) || []).length >= 5;
  }
  function isTableLine(l) {
    return /[•▪●■◦]/.test(l) || /^S\.?\s?no\b/i.test(l) || (l.match(/\d+(?:\.\d+)?\s*%/g) || []).length >= 3;
  }
  function buildUnits(pages) {
    const units = [];
    pages.forEach((pg, pi) => {
      const lines = normalize(pg).split(/\n/).map(l => l.trim()).filter(Boolean);
      const paras = []; let cur = '';
      let prevTbl = false;
      lines.forEach(l => {
        const tbl = isTableLine(l);
        if (cur && (tbl !== prevTbl || NEWPARA.test(l) || NEWPARA2.test(l))) { paras.push(cur); cur = l; } else cur += (cur ? ' ' : '') + l;
        prevTbl = tbl;
      });
      if (cur) paras.push(cur);
      paras.forEach((p, pj) => {
        const cm = p.match(/^(\d{1,2}(?:\.\d+){0,3})[.)]?\s/), clause = cm ? cm[1] : '';
        p.replace(/\s+/g, ' ').replace(ABBR, m => m.slice(0, -1) + DOT).replace(/(\d)\.(\d)/g, '$1' + DOT + '$2')
          .split(/(?<=[.;])\s+(?=[A-Z0-9(“"'])/).forEach(s => {
            s = s.replace(new RegExp(DOT, 'g'), '.').trim();
            if (s.length > 15) units.push({ t: s, page: pi + 1, clause, para: pi + '.' + pj, table: isTable(s) });
          });
      });
    });
    return units;
  }

  /* ---------- evaluate one topic ---------- */
  function pick(t, units, i) {
    if (units[i].table && /^(?:pct|gst|ld)$/.test(t.v)) return null;
    const u = units[i], nx = units[i + 1] && units[i + 1].para === u.para ? units[i + 1] : null, win = u.t + (nx ? ' ' + nx.t : '');
    const kp = (t.kw.exec(u.t) || { index: 0 }).index;
    let best = null;
    (EX[t.v](win, t) || []).forEach(c => {
      let cost = c.pos >= kp ? c.pos - kp : (kp - c.pos) * 3;
      if (c.pos > u.t.length) cost += 80;
      cost += c.bias || 0;
      if (cost <= 280 && (!best || cost < best.cost)) best = { val: c.val, cost, weak: !!c.bias };
    });
    return best;
  }
  function plausible(t, v) {
    if (!v) return true;
    const lim = { retention: CFG.retentionMax, security: CFG.securityMax, emd: CFG.emdMax, advance: CFG.advanceMax, tds: CFG.tdsMax, cess: CFG.cessMax, interest: CFG.interestMax, variation: CFG.variationMax };
    if (lim[t.key] != null && v.n != null) return v.n >= 0 && v.n <= lim[t.key];
    if (t.key === 'gst') return CFG.gstRatesList.indexOf(v.n) >= 0;
    if (t.key === 'ld') return v.pct != null ? v.pct <= CFG.ldRateMax && (v.cap == null || v.cap <= CFG.ldCapMax) : true;
    if (t.key === 'payment') return v.days >= 1 && v.days <= CFG.paymentDaysMax;
    if (t.key === 'period') return v.days >= CFG.periodDaysMin && v.days <= CFG.periodDaysMax;
    if (t.key === 'dlp') return v.days >= CFG.dlpDaysMin && v.days <= CFG.dlpDaysMax;
    if (t.key === 'term') return v.days >= 1 && v.days <= CFG.noticeDaysMax;
    if (t.key === 'value') return v.n >= CFG.contractValueMin;
    return true;
  }
  function evalTopic(t, units) {
    const hits = [];
    units.forEach((u, i) => { if (t.kw.test(u.t) && !(t.not && t.not.test(u.t))) hits.push(i); });
    let best = null, bestBad = null; const seen = new Map();
    if (t.v) hits.slice(0, 80).forEach(i => {
      const c = pick(t, units, i); if (!c) return;
      if (!plausible(t, c.val)) { if (!bestBad || c.cost < bestBad.cost) bestBad = { val: c.val, cost: c.cost, i }; return; }
      if (!c.weak && !seen.has(c.val.t)) seen.set(c.val.t, c.val.t);
      if (!best || c.cost < best.cost) best = { val: c.val, cost: c.cost, i };
    });
    let implausible = false;
    if (!best && bestBad) { best = bestBad; implausible = true; }
    const src = best ? best.i : hits.length ? hits[0] : -1, u = src >= 0 ? units[src] : null;
    const alts = best ? Array.from(seen.keys()).filter(x => x !== best.val.t).slice(0, 4) : [];
    let conf = 'none';
    if (hits.length) conf = !t.v ? 'info' : !best ? 'nov' : implausible ? 'implausible' : alts.length ? 'verify' : best.cost <= 130 ? 'high' : 'med';
    return { key: t.key, cat: t.cat, label: t.label, v: t.v, hits: hits.length, val: best ? best.val : null, conf, alts,
      snip: u ? u.t.slice(0, 360) : '', page: u ? u.page : null, clause: u ? u.clause : '',
      all: hits.slice(0, 400).map(i => ({ t: units[i].t.slice(0, 460), page: units[i].page, clause: units[i].clause })),
      startRef: hits.some(i => /work order|letter of (?:acceptance|award|intent)|award/i.test(units[i].t)), what: t.what || '', check: t.check || '', explain: '' };
  }

  function makeSchedule(res) {
    const g = k => res.find(r => r.key === k), v = k => { const r = g(k); return r && r.val ? r.val : null; };
    const st = v('startDate'), wo = v('wodate'), en = v('endDate'), pd = v('period');
    let start = st && st.ms ? st.ms : null, startSrc = 'Commencement date';
    if (!start && wo && wo.ms && (g('startDate').startRef || g('period').hits)) { start = wo.ms; startSrc = 'Work order / agreement date'; }
    const periodDays = pd ? pd.days : null;
    let end = en && en.ms ? en.ms : null, endSrc = 'Completion date stated in the agreement';
    if (!end && start && periodDays) { end = start + periodDays * DAY; endSrc = 'Start date + completion period'; }
    const mismatch = (en && en.ms && start && periodDays) ? Math.abs((en.ms - start) / DAY - periodDays) : null;
    return { start, end, periodDays, startSrc, endSrc, mismatchDays: mismatch };
  }

  function summarise(res, S) {
    const g = k => res.find(r => r.key === k), v = k => { const r = g(k); return r && r.val ? r.val : null; }, L = [];
    const cv = v('value'), pd = v('period');
    L.push('Contract ' + (cv ? 'value is ' + cv.t : 'value was not found in the agreement') + (pd ? ', with the work to be completed in ' + pd.t : '') + (S.start ? ', starting ' + fmtDate(S.start) : '') + (S.end ? ', scheduled completion ' + fmtDate(S.end) + '.' : '.'));
    const ded = [['retention', 'Retention'], ['security', 'Security deposit'], ['advance', 'Mobilization advance'], ['gst', 'GST'], ['tds', 'TDS'], ['cess', 'Labour cess']].filter(x => v(x[0]) && v(x[0]).n != null).map(x => x[1] + ' ' + v(x[0]).t);
    if (ded.length) L.push('Deductions / charges applied on bills: ' + ded.join(', ') + '.');
    const ld = v('ld'); if (ld) L.push('Penalty for delay: ' + ld.t + (cv && ld.pct != null ? ' (≈ ₹' + fmtN(cv.n * ld.pct / 100) + ' per ' + (ld.per || CFG.ldDefaultPeriod) + ')' : '') + '.');
    const es = v('esc'); if (es) L.push(es.t === 'Not allowed' ? 'Price escalation is not allowed - rates are fixed.' : 'Price escalation is mentioned (' + es.t + ') - verify the clause.');
    const pay = v('payment'); if (pay) L.push('Payment is due within ' + pay.t + ' of the bill.');
    const dl = v('dlp'); if (dl) L.push('Defect liability period is ' + dl.t + ' - retention / security is released after it.');
    const vr = v('variation'); if (vr && vr.n != null) L.push('Quantity / value variation limit is ' + vr.t + '.');
    const ver = res.filter(r => r.conf === 'verify').map(r => r.label + ' (' + [r.val.t].concat(r.alts).join(' / ') + ')');
    if (ver.length) L.push('These terms had conflicting values - verify against the original PDF: ' + ver.join('; ') + '.');
    const miss = ['value', 'period', 'retention', 'security', 'ld', 'payment'].filter(k => !g(k).hits).map(k => g(k).label);
    if (miss.length) L.push('These important terms were not found in the text (they may be in a table or scanned page): ' + miss.join(', ') + '.');
    return L;
  }

  function analyze(input, cfg) {
    CFG = Object.assign({}, cfg || (root.AppSettings && root.AppSettings.all()));
    if (!CFG.gstRatesList) CFG.gstRatesList = String(CFG.gstRates).split(',').map(x => parseFloat(x)).filter(x => !isNaN(x));
    if (CFG.daysPerMonth == null) throw new Error('ContractCore.analyze needs settings (see settings.js)');
    const pages = Array.isArray(input) ? input : [String(input || '')];
    const units = buildUnits(pages);
    const res = TOPICS.map(t => evalTopic(t, units));
    const S = makeSchedule(res), g = k => res.find(r => r.key === k);
    res.forEach((r, i) => { const t = TOPICS[i]; r.explain = t.dyn ? t.dyn(r.val, g, S) : ''; });
    return { pages: pages.length, words: units.reduce((a, u) => a + u.t.split(/\s+/).length, 0), res, schedule: S, summary: summarise(res, S) };
  }

  const api = { analyze, findDates, fmtDate, fmtN, DAY, TOPICS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.ContractCore = api;
})(typeof window !== 'undefined' ? window : this);
