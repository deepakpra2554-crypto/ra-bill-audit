/* settings.js - single place for every adjustable rule / threshold.
   Nothing business-related is fixed inside the other scripts: they all read these values.
   Values are saved in the browser (localStorage) and can be exported / imported as JSON.
   Browser: window.AppSettings    Node (tests): require('./settings.js').defaults() */
(function (root) {
  'use strict';
  const G = {
    rec: 'Reconciliation (WO / AO vs RA bill)',
    ext: 'Agreement reading - plausibility limits',
    val: 'RA bill validation - tolerances',
    sto: 'Storage'
  };
  const N = (key, group, label, def, unit, help, extra) => Object.assign({ key, group, label, def, unit, help, type: 'number' }, extra || {});
  const SCHEMA = [
    N('tolWarn', G.rec, 'Warning tolerance', 1, '%', 'Billed qty / rate / amount above WO by more than this is flagged as a warning.', { min: 0, max: 100, step: 0.5 }),
    N('tolErr', G.rec, 'Error tolerance', 2, '%', 'Above this the item is flagged as an error (exceeds sanction).', { min: 0, max: 100, step: 0.5 }),
    N('nearLimit', G.rec, 'Near-limit band (BOQ vs cumulative)', 10, '%', 'Items whose cumulative billing is within this % of the BOQ are marked "Near".', { min: 0, max: 100, step: 1 }),

    N('retentionMax', G.ext, 'Retention - highest plausible', 15, '%', 'A retention % above this is shown as "Unusual value - verify" and not used for pass / fail.', { min: 0, max: 100 }),
    N('securityMax', G.ext, 'Security deposit - highest plausible', 15, '%', 'Same rule for security deposit / performance guarantee.', { min: 0, max: 100 }),
    N('emdMax', G.ext, 'EMD - highest plausible', 10, '%', 'Same rule for earnest money.', { min: 0, max: 100 }),
    N('advanceMax', G.ext, 'Mobilization advance - highest plausible', 30, '%', 'Same rule for mobilization advance (machinery / material advance is not limited).', { min: 0, max: 100 }),
    N('tdsMax', G.ext, 'TDS - highest plausible', 12, '%', 'Same rule for TDS.', { min: 0, max: 100 }),
    N('cessMax', G.ext, 'Labour cess - highest plausible', 2, '%', 'Same rule for labour cess.', { min: 0, max: 100 }),
    N('interestMax', G.ext, 'Interest - highest plausible', 36, '%', 'Same rule for interest rates.', { min: 0, max: 100 }),
    N('variationMax', G.ext, 'Variation limit - highest plausible', 50, '%', 'Same rule for quantity / value variation limits.', { min: 0, max: 100 }),
    { key: 'gstRates', group: G.ext, label: 'Valid GST rates', def: '0, 5, 12, 18, 28', unit: '%', type: 'list', help: 'Comma-separated. A GST rate outside this list is flagged as unusual.' },
    N('ldRateMax', G.ext, 'Delay damages - highest rate per period', 5, '%', 'LD rate above this is flagged as unusual.', { min: 0, max: 100 }),
    N('ldCapMax', G.ext, 'Delay damages - highest overall cap', 25, '%', 'LD cap above this is flagged as unusual.', { min: 0, max: 100 }),
    { key: 'ldDefaultPeriod', group: G.ext, label: 'LD period when the agreement does not state one', def: 'week', unit: '', type: 'select', options: ['day', 'week', 'month'], help: 'Used only to estimate LD when the clause gives a rate without "per day / week / month".' },
    N('paymentDaysMax', G.ext, 'Payment period - longest plausible', 180, 'days', 'Payment terms longer than this are flagged.', { min: 1 }),
    N('periodDaysMin', G.ext, 'Completion period - shortest plausible', 15, 'days', '', { min: 1 }),
    N('periodDaysMax', G.ext, 'Completion period - longest plausible', 1830, 'days', '', { min: 1 }),
    N('dlpDaysMin', G.ext, 'Defect liability - shortest plausible', 30, 'days', '', { min: 1 }),
    N('dlpDaysMax', G.ext, 'Defect liability - longest plausible', 1830, 'days', '', { min: 1 }),
    N('noticeDaysMax', G.ext, 'Termination notice - longest plausible', 180, 'days', '', { min: 1 }),
    N('contractValueMin', G.ext, 'Contract value - smallest plausible', 100000, '₹', 'Amounts below this are not accepted as the contract value.', { min: 0 }),
    N('minMoneyAmount', G.ext, 'Smallest amount treated as money', 1000, '₹', 'Smaller figures near "Rs." are ignored (page numbers, clause numbers, etc.).', { min: 0 }),
    N('daysPerMonth', G.ext, 'Days in a month', 30, 'days', 'Used to convert "months" in the agreement into days.', { min: 28, max: 31 }),
    N('daysPerYear', G.ext, 'Days in a year', 365, 'days', 'Used to convert "years" in the agreement into days.', { min: 360, max: 366 }),

    N('pctTolerance', G.val, 'Percentage match tolerance', 0.01, 'points', 'Bill % may differ from the agreement % by this much and still pass.', { min: 0, step: 0.01 }),
    N('estPctTolerance', G.val, 'Tolerance when % is estimated from an amount', 0.25, 'points', 'Wider tolerance used when the bill only shows an amount.', { min: 0, step: 0.05 }),
    N('contractValueTolerance', G.val, 'Contract value vs bill / WO total', 1, '%', 'A difference above this is flagged (fine if there is an amendment).', { min: 0, step: 0.5 }),
    N('ldAmountTolerance', G.val, 'LD amount tolerance', 5, '%', 'LD in the bill may differ from the estimate by this much.', { min: 0, step: 0.5 }),
    N('dateMismatchDays', G.val, 'Date inconsistency allowed', 10, 'days', 'Start + period vs stated completion date; a bigger gap is flagged.', { min: 0 }),
    N('progressLag', G.val, 'Progress behind time - flag at', 25, 'points', 'Flag when billed % is this many points behind time elapsed %.', { min: 0 }),
    N('fullBillingPct', G.val, 'Treat work as fully billed at', 99, '%', 'Used for "time elapsed but work unbilled" check.', { min: 0, max: 100 }),
    N('rateTolerance', G.val, 'Item rate tolerance vs agreement table', 0.5, '%', '', { min: 0, step: 0.1 }),
    N('qtyTolerance', G.val, 'Item quantity tolerance vs agreement table', 0.01, '%', '', { min: 0, step: 0.01 }),
    N('itemMathTolerance', G.val, 'Agreement item table: Qty × Rate = Amount tolerance', 1, '%', 'Rows that do not satisfy this are ignored when reading the agreement item table.', { min: 0, step: 0.5 }),
    N('minAgreementItems', G.val, 'Minimum items to treat the agreement table as found', 5, 'items', '', { min: 1 }),
    N('maxItemRows', G.val, 'Rows shown in item mismatch table', 300, 'rows', '', { min: 10 }),

    N('maxAgreementMB', G.sto, 'Largest agreement PDF accepted', 15, 'MB', 'Larger files are rejected before upload.', { min: 1, max: 50 })
  ];

  const defaults = () => { const o = {}; SCHEMA.forEach(f => { o[f.key] = f.def; }); return o; };
  function coerce(f, v) {
    if (f.type === 'number') { const n = parseFloat(v); if (isNaN(n)) return f.def; return Math.min(f.max != null ? f.max : Infinity, Math.max(f.min != null ? f.min : -Infinity, n)); }
    if (f.type === 'select') return f.options.indexOf(v) >= 0 ? v : f.def;
    return String(v == null ? f.def : v);
  }

  if (typeof module !== 'undefined' && module.exports) { module.exports = { SCHEMA, defaults }; return; }

  const KEY = 'raAudit.settings.v1';
  let cur = defaults();
  try { const saved = JSON.parse(localStorage.getItem(KEY) || '{}'); SCHEMA.forEach(f => { if (saved[f.key] !== undefined) cur[f.key] = coerce(f, saved[f.key]); }); } catch (e) { /* storage unavailable - use defaults */ }
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify(cur)); } catch (e) { /* ignore */ } };
  const fire = () => document.dispatchEvent(new Event('settings:changed'));
  root.AppSettings = {
    SCHEMA,
    all: () => Object.assign({}, cur, { gstRatesList: String(cur.gstRates).split(',').map(x => parseFloat(x)).filter(x => !isNaN(x)) }),
    get: k => cur[k],
    set(k, v, silent) { const f = SCHEMA.find(x => x.key === k); if (!f) return; cur[k] = coerce(f, v); persist(); if (!silent) fire(); },
    reset() { cur = defaults(); persist(); fire(); },
    exportJson: () => JSON.stringify(cur, null, 2),
    importJson(txt) { const o = JSON.parse(txt); SCHEMA.forEach(f => { if (o[f.key] !== undefined) cur[f.key] = coerce(f, o[f.key]); }); persist(); fire(); },
    defaults
  };
})(typeof window !== 'undefined' ? window : this);
