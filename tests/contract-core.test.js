/* Regression tests for contract-core.js.  Run:  node tests/contract-core.test.js */
const C0 = require('../contract-core.js');
const CFGD = require('../settings.js').defaults();
const C = Object.assign({}, C0, { analyze: (p, cfg) => C0.analyze(p, Object.assign({}, CFGD, cfg || {})) });
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { if (cond) pass++; else { fail++; console.log('FAIL:', name, extra !== undefined ? '-> ' + JSON.stringify(extra) : ''); } };
const get = (R, k) => R.res.find(r => r.key === k);
const val = (R, k) => { const r = get(R, k); return r && r.val ? r.val : null; };

/* ---- A: clause-style agreement ---- */
const A = C.analyze([`AGREEMENT
This agreement is made on 12.01.2026 between the Owner and M/s ABC Constructions.
1.1 The contract value is Rs. 5,29,00,000/- (Rupees Five Crore Twenty Nine Lakh only) excluding GST.
2.1 The work shall be completed within 4 (Four) months from the date of commencement. The date of commencement shall be 01 February 2026.
2.2 Liquidated damages at 1/2 % of the contract value per week of delay, subject to a maximum of 5% of the contract value.
3.1 Payment shall be released within 30 (thirty) days of certification of the bill.
3.2 Retention money @ 5% shall be deducted from each running bill. Security deposit of 3% (three percent) of contract value shall be recovered.
3.3 GST at 18% shall be paid extra. TDS at 2% and Labour cess at 1% shall be deducted from every bill.
3.4 Mobilization advance up to 10% of contract value may be given.
4.1 No price escalation shall be admissible on any account during the contract period.
5.1 The defects liability period shall be 12 months from the date of completion.`]);
ok('A value', val(A, 'value') && val(A, 'value').n === 52900000, val(A, 'value'));
ok('A period', val(A, 'period') && val(A, 'period').days === 120, val(A, 'period'));
ok('A start', val(A, 'startDate') && C.fmtDate(val(A, 'startDate').ms) === '1 Feb 2026');
ok('A end derived', A.schedule.end && C.fmtDate(A.schedule.end) === '1 Jun 2026', A.schedule);
ok('A ld', val(A, 'ld') && val(A, 'ld').pct === 0.5 && val(A, 'ld').cap === 5 && val(A, 'ld').per === 'week', val(A, 'ld'));
ok('A retention 5', val(A, 'retention').n === 5);
ok('A security 3', val(A, 'security').n === 3);
ok('A gst 18', val(A, 'gst').n === 18);
ok('A tds 2', val(A, 'tds').n === 2);
ok('A cess 1', val(A, 'cess').n === 1);
ok('A advance 10', val(A, 'advance').n === 10);
ok('A payment 30d', val(A, 'payment').days === 30);
ok('A dlp 12m', val(A, 'dlp').days === 360);
ok('A esc not allowed', val(A, 'esc').t === 'Not allowed', val(A, 'esc'));

/* ---- B: table / milestone layout (taken from a real-world failure) ---- */
const B = C.analyze([`S.no Payment Stages % Amount Milestones • Completion of External MEP work • Testing & commissioning of MEP works • Completion of Glass films & roller blinds fix 10% 20% 30% 25% 15%
HVAC / MEP Machinery & Equipment: Regarding machinery/equipment advance, the Contractor shall submit the Proforma Invoice (PI), upon receipt of which the Client shall pay 100% advance against the PI.
The agreed "Contract Sum" towards Interior Fitout Works for the said Project for the awarded Scope of Work as per attached Annexure - A BOQ summary is Rs. 5,29,00,000/- (Rupees Five Crore Twenty Nine Lakh only) excluding GST.
Retention money shall be deducted at 5% from each RA bill.
GST as applicable @ 18% shall be charged extra.
There will be no escalation till 30th June 2026.
The Contractor shall complete the works within 120 days from the date of handing over of the site.`]);
ok('B retention not from milestone table', val(B, 'retention') && val(B, 'retention').n === 5 && !get(B, 'retention').alts.length, [val(B, 'retention'), get(B, 'retention').alts]);
ok('B mobilization advance not 100%', !val(B, 'advance') || val(B, 'advance').n !== 100, val(B, 'advance'));
ok('B machinery advance 100%', val(B, 'matadvance') && val(B, 'matadvance').n === 100, val(B, 'matadvance'));
ok('B contract value', val(B, 'value') && val(B, 'value').n === 52900000, val(B, 'value'));
ok('B gst 18', val(B, 'gst') && val(B, 'gst').n === 18, val(B, 'gst'));
ok('B esc is time-bounded', val(B, 'esc') && val(B, 'esc').bounded === true && /30 Jun 2026/.test(val(B, 'esc').t), val(B, 'esc'));
ok('B period 120d', val(B, 'period') && val(B, 'period').days === 120, val(B, 'period'));

/* ---- C: wording variants ---- */
const Cc = C.analyze([`The tendered amount is Rupees 5.29 Crore only. The time allowed for completion of the work is one hundred and twenty days.
Security deposit shall be five per cent of the contract value. Retention at ten percent (10%) shall be made from every bill.
The work shall commence on 3rd March, 2026 and be completed on or before 30/06/2026.
A delay compensation of Rs. 25,000 per day shall be levied, not exceeding 10% of the contract value.
Payment shall be made within thirty days of submission of the running account bill.`]);
ok('C value crore', val(Cc, 'value') && val(Cc, 'value').n === 52900000, val(Cc, 'value'));
ok('C period words', val(Cc, 'period') && val(Cc, 'period').days === 120, val(Cc, 'period'));
ok('C security words', val(Cc, 'security') && val(Cc, 'security').n === 5, val(Cc, 'security'));
ok('C retention 10', val(Cc, 'retention') && val(Cc, 'retention').n === 10, val(Cc, 'retention'));
ok('C start date', val(Cc, 'startDate') && C.fmtDate(val(Cc, 'startDate').ms) === '3 Mar 2026', val(Cc, 'startDate'));
ok('C end date', val(Cc, 'endDate') && C.fmtDate(val(Cc, 'endDate').ms) === '30 Jun 2026', val(Cc, 'endDate'));
ok('C ld amount per day', val(Cc, 'ld') && val(Cc, 'ld').amt === 25000 && val(Cc, 'ld').per === 'day', val(Cc, 'ld'));
ok('C payment 30d', val(Cc, 'payment') && val(Cc, 'payment').days === 30, val(Cc, 'payment'));

/* ---- D: must NOT invent values ---- */
const D = C.analyze([`The contractor shall maintain good quality of work. Disputes shall be referred to arbitration. The Owner may terminate the contract for default.`]);
['value', 'retention', 'security', 'ld', 'gst', 'tds', 'period', 'payment'].forEach(k => ok('D no invented ' + k, !val(D, k), val(D, k)));
const E = C.analyze([`Retention of 80% shall apply. GST shall be charged at 7%. Security deposit 90%.`]);
ok('E implausible retention flagged', get(E, 'retention').conf === 'implausible', get(E, 'retention').conf);
ok('E implausible gst flagged', get(E, 'gst').conf === 'implausible', get(E, 'gst').conf);
ok('E implausible security flagged', get(E, 'security').conf === 'implausible', get(E, 'security').conf);

/* ---- F: conflicting values are flagged ---- */
const F = C.analyze([`Retention money shall be 5% of each bill.
In case of extra items retention money shall be 10% of the bill.`]);
ok('F conflict flagged verify', get(F, 'retention').conf === 'verify' && get(F, 'retention').alts.length === 1, [get(F, 'retention').conf, get(F, 'retention').alts]);

/* ---- G: limits come from settings, not from code ---- */
const G1 = C.analyze([`Retention of 20% shall apply.`]);
ok('G 20% unusual with default limit 15', get(G1, 'retention').conf === 'implausible', get(G1, 'retention').conf);
const G2 = C.analyze([`Retention of 20% shall apply.`], { retentionMax: 25 });
ok('G 20% accepted when limit raised to 25', get(G2, 'retention').conf !== 'implausible', get(G2, 'retention').conf);
const G3 = C.analyze([`GST at 7% shall apply.`], { gstRates: '0, 7', gstRatesList: [0, 7] });
ok('G custom GST list accepted', get(G3, 'gst').conf !== 'implausible', get(G3, 'gst').conf);
const G4 = C.analyze([`The work shall be completed within 4 months.`], { daysPerMonth: 31 });
ok('G days per month from settings', val(G4, 'period').days === 124, val(G4, 'period'));

console.log(fail ? `\n${fail} FAILED, ${pass} passed` : `All ${pass} tests passed`);
process.exit(fail ? 1 : 0);
