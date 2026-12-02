        (function() {
            'use strict';

            // DOM refs
            const woBox = document.getElementById('woBox');
            const raBox = document.getElementById('raBox');
            const woInput = document.getElementById('woInput');
            const raInput = document.getElementById('raInput');
            const woStatus = document.getElementById('woStatus');
            const raStatus = document.getElementById('raStatus');
            const headerStatus = document.getElementById('headerStatus');
            const reportBtn = document.getElementById('reportBtn');

            const dTotal = document.getElementById('dTotal');
            const dOk = document.getElementById('dOk');
            const dQtyExceed = document.getElementById('dQtyExceed');
            const dRateExceed = document.getElementById('dRateExceed');
            const dAmtExceed = document.getElementById('dAmtExceed');
            const dWoMissing = document.getElementById('dWoMissing');
            const dWoAmt = document.getElementById('dWoAmt');
            const dRaAmt = document.getElementById('dRaAmt');
            const dRemAmt = document.getElementById('dRemAmt');

            const compliancePanel = document.getElementById('compliancePanel');
            const settingsRow = document.getElementById('settingsRow');
            const tolWarnInput = document.getElementById('tolWarn');
            const tolErrInput = document.getElementById('tolErr');

            const errorSummary = document.getElementById('errorSummary');
            const errorSummaryBody = document.getElementById('errorSummaryBody');
            const copySummaryBtn = document.getElementById('copySummaryBtn');
            const copyEmailBtn = document.getElementById('copyEmailBtn');
            const downloadEmailBtn = document.getElementById('downloadEmailBtn');

            const sideNav = document.getElementById('sideNav');
            const cDisc = document.getElementById('cDisc');
            const toastEl = document.getElementById('toast');

            const toolbar = document.getElementById('toolbar');
            const tableWrap = document.getElementById('tableWrap');
            const tableBody = document.getElementById('tableBody');
            const tableHead = document.getElementById('tableHead');
            const emptyState = document.getElementById('emptyState');
            const searchInput = document.getElementById('searchInput');
            const rowCount = document.getElementById('rowCount');
            const resetBtn = document.getElementById('resetBtn');
            const exportBtn = document.getElementById('exportBtn');

            const reportSheet = document.getElementById('reportSheet');
            const printBtn = document.getElementById('printBtn');

            const mProject = document.getElementById('mProject');
            const mContractor = document.getElementById('mContractor');
            const mRaNo = document.getElementById('mRaNo');
            const mDate = document.getElementById('mDate');

            const pctSection = document.getElementById('pctSection');
            const pctTotal = document.getElementById('pctTotal');
            const pctQtyExceed = document.getElementById('pctQtyExceed');
            const pctAmtExceed = document.getElementById('pctAmtExceed');
            const pctNearCount = document.getElementById('pctNearCount');
            const pctSafeCount = document.getElementById('pctSafeCount');
            const pctTableBodyDash = document.getElementById('pctTableBodyDash');
            const pctFilterCount = document.getElementById('pctFilterCount');

            const downloadPctPdfBtn = document.getElementById('downloadPctPdfBtn');
            const downloadPctExcelBtn = document.getElementById('downloadPctExcelBtn');
            const printPctFilteredBtn = document.getElementById('printPctFilteredBtn');

            // PCT filter state
            let pctFilter = 'all';
            let pctAllRows = [];

            // State
            let woItems = [];
            let raItems = [];
            let matchedRows = [];
            window.RAApp = { ra: () => raItems, wo: () => woItems };
            let filteredRows = [];
            let currentView = 'dashboard';
            let errorViewActive = false;
            let TOL_WARN = window.AppSettings.get('tolWarn') / 100;
            let TOL_ERR = window.AppSettings.get('tolErr') / 100;
            tolWarnInput.value = window.AppSettings.get('tolWarn');
            tolErrInput.value = window.AppSettings.get('tolErr');

            function clean(v) { return (v === undefined || v === null) ? '' : String(v).trim(); }

            function parseNum(v) {
                if (v === undefined || v === null || v === '') return NaN;
                if (typeof v === 'number') return v;
                if (typeof v === 'string') {
                    const s = v.replace(/[,₹\s%]/g, '').trim();
                    const n = parseFloat(s);
                    return isNaN(n) ? NaN : n;
                }
                return NaN;
            }

            function isZeroOrEmpty(n) { return (n === null || n === undefined || isNaN(n) || n === 0); }

            function normalizeDesc(s) { return clean(s).toLowerCase().replace(/\s+/g, ' ').trim(); }

            function matchKey(item) {
                const d = normalizeDesc(item.desc);
                return d ? ('d:' + d) : ('s:' + clean(item.si).toLowerCase());
            }

            function countDuplicateKeys(items) {
                const seen = new Set();
                let dups = 0;
                items.forEach(it => { const k = matchKey(it); if (seen.has(k)) dups++;
                    else seen.add(k); });
                return dups;
            }

            const inrFormatter = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            const inrInt = new Intl.NumberFormat('en-IN');

            function fmt(n) {
                if (n === null || n === undefined || isNaN(n)) return '—';
                if (Number.isInteger(n)) return inrInt.format(n);
                return inrFormatter.format(n);
            }

            function fmtCurrency(n) {
                if (n === null || n === undefined || isNaN(n)) return '—';
                return '₹ ' + fmt(n);
            }

            function fmtDiff(n) {
                if (n === null || n === undefined || isNaN(n)) return '—';
                if (n > 0) return '+' + fmt(n);
                if (n < 0) return fmt(n);
                return '0';
            }

            function diffClass(n) {
                if (n === null || n === undefined || isNaN(n) || n === 0) return 'diff-neutral';
                return n > 0 ? 'diff-positive' : 'diff-negative';
            }

            // Diff colour (Qty / Rate / Amt): billed above WO = red, billed below WO = green, equal = grey
            function diffClassLE(n) {
                if (n === null || n === undefined || isNaN(n) || n === 0) return 'diff-neutral';
                return n > 0 ? 'diff-negative' : 'diff-positive';
            }

            function escapeHtml(s) {
                return clean(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            }

            function getAbstractSheet(workbook) {
                const names = workbook.SheetNames;
                let abstractName = names.find(n => n.toLowerCase().includes('abstract'));
                if (!abstractName) abstractName = names.find(n => /abstract/i.test(n));
                if (!abstractName && names.length > 0) abstractName = names[0];
                return abstractName ? workbook.Sheets[abstractName] : null;
            }


            // ---- Header-block parser: handles 2-3 row headers (AS PER BOQ / AMENDMENT-01 / BILLED QUANTITY ...) ----
            const HV = /^(si\.? ?no\.?|s\.? ?no\.?|sl\.? ?no\.?|sr\.? ?no\.?|item no\.?|description( of (work|item))?|particulars|units?|uom|quantity|qty|rate( \(rs\.?\))?|amount( \(rs\.?\))?|amt|part rate|prev\.?( bill)?( amount| amt| qty)?|this( bill)?( amount| amt| qty)?|cumm?\.?( amount| amt| qty)?|cumulative( amount| qty)?|diff?erence|diffrence|remarks?|as per boq|boq|amendment[\w\- ]*|billed (quantity|qty|amount|amt)|bill (quantity|amount))$/;
            const GV = /^(as per boq|boq|amendment[\w\- ]*|billed (quantity|qty|amount|amt)|bill (quantity|amount))$/;
            function hn(v) { return clean(v).toLowerCase().replace(/\s+/g, ' ').replace(/:+$/, '').trim(); }
            function allVocab(r) { const c = (r || []).map(hn).filter(Boolean); return c.length > 0 && c.every(x => HV.test(x)); }
            function classifyCol(sub, grp) {
                if (!sub) return null;
                if (/^(si|s\.?|sl\.?|sr\.?|item) ?no\.?$/.test(sub)) return 'si';
                if (/^(description|particulars)/.test(sub)) return 'desc';
                if (/^remark/.test(sub)) return 'remarks';
                if (/^(unit|units|uom)$/.test(sub)) return 'unit';
                if (/diff/.test(sub)) return null;
                const am = /amend/.test(grp), isAmt = (/bill/.test(grp) && /amount|amt/.test(grp)) || /amount|amt/.test(sub);
                if (/part rate/.test(sub)) return 'partRate';
                if (/^prev/.test(sub)) return isAmt ? 'prevAmt' : 'prevQty';
                if (/^this/.test(sub)) return isAmt ? 'thisAmt' : 'thisQty';
                if (/^cumm|^cumulative/.test(sub)) return isAmt ? 'cummAmt' : 'cummQty';
                if (/^rate/.test(sub)) return am ? 'amRate' : 'rate';
                if (/^(quantity|qty)/.test(sub)) return am ? 'amQty' : 'boqQty';
                if (/^(amount|amt)/.test(sub)) return am ? 'amAmt' : 'boqAmt';
                return null;
            }
            function parseAbstractBlock(rows) {
                if (!rows || rows.length < 5) return [];
                let seed = -1;
                for (let i = 0; i < Math.min(rows.length, 40); i++) {
                    const cells = (rows[i] || []).map(hn).filter(Boolean);
                    if (cells.length && cells.every(c => HV.test(c)) && cells.some(c => /^(description|particulars)/.test(c))) { seed = i; break; }
                }
                if (seed === -1) return [];
                let top = seed, bot = seed;
                while (top > 0 && seed - top < 3 && allVocab(rows[top - 1])) top--;
                while (bot + 1 < rows.length && bot - seed < 3 && allVocab(rows[bot + 1])) bot++;
                let width = 0;
                for (let r = top; r <= bot; r++) width = Math.max(width, (rows[r] || []).length);
                const grp = new Array(width).fill(''), subs = Array.from({ length: width }, () => []);
                for (let r = top; r <= bot; r++) {
                    const row = rows[r] || []; let cur = '';
                    for (let c = 0; c < width; c++) {
                        const t = hn(row[c]);
                        if (t) { if (GV.test(t)) { cur = t; if (!grp[c]) grp[c] = t; } else { cur = ''; subs[c].push(t); } }
                        else if (cur && !grp[c]) grp[c] = cur;
                    }
                }
                const map = {};
                for (let c = 0; c < width; c++) { const k = classifyCol(subs[c].join(' '), grp[c]); if (k && map[k] === undefined) map[k] = c; }
                if (map.desc === undefined) return [];
                const items = [];
                for (let r = bot + 1; r < rows.length; r++) {
                    const row = rows[r];
                    if (!row || row.length === 0) continue;
                    let si = '';
                    const desc = clean(row[map.desc]);
                    const unitRaw = map.unit !== undefined ? clean(row[map.unit]) : '';
                    if (map.si !== undefined) {
                        si = clean(row[map.si]);
                        if (si === 'Total' || si === 'TOTAL' || si === 'Sub Total') continue;
                    }
                    // sub-total rows have no unit; lump-sum rows (unit LS) are real items even when SI is blank
                    if (/^(grand |sub )?total\b/i.test(desc) && (!unitRaw || unitRaw === '-')) continue;
                    if (!si) { if (!desc || !unitRaw) continue; si = 'r' + (r + 1); }
                    const g = k => map[k] === undefined ? NaN : parseNum(row[map[k]]);
                    let boqQty = g('boqQty'), rate = g('rate'), boqAmt = g('boqAmt');
                    const amQ = g('amQty'), amA = g('amAmt'), amR = g('amRate');
                    let amended = false;
                    if (!isNaN(amQ)) { boqQty = amQ; amended = true; }
                    if (!isNaN(amR)) { rate = amR; amended = true; }
                    if (!isNaN(amA)) { boqAmt = amA; amended = true; }
                    let prevQty = g('prevQty'), thisQty = g('thisQty'), cummQty = g('cummQty');
                    let prevAmt = g('prevAmt'), thisAmt = g('thisAmt'), cummAmt = g('cummAmt');
                    const partRate = g('partRate');
                    if ([boqQty, rate, boqAmt, prevQty, thisQty, cummQty, prevAmt, thisAmt, cummAmt].every(isNaN)) continue;
                    const nn = v => isNaN(v) ? null : v;
                    const bz = (k, v) => (map[k] !== undefined && isNaN(v)) ? 0 : v;   // blank billed value -> 0
                    prevQty = bz('prevQty', prevQty); thisQty = bz('thisQty', thisQty); cummQty = bz('cummQty', cummQty);
                    prevAmt = bz('prevAmt', prevAmt); thisAmt = bz('thisAmt', thisAmt); cummAmt = bz('cummAmt', cummAmt);
                    items.push({
                        si, desc: desc || si, unit: unitRaw || '-',
                        boqQty: nn(boqQty), rate: nn(rate), boqAmt: nn(boqAmt), prevQty: nn(prevQty), thisQty: nn(thisQty),
                        cummQty: nn(cummQty), prevAmt: nn(prevAmt), thisAmt: nn(thisAmt), cummAmt: nn(cummAmt), partRate: nn(partRate),
                        amended, remarks: map.remarks !== undefined ? clean(row[map.remarks]) : ''
                    });
                }
                return items;
            }

            function parseAbstract(worksheet) {
                const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', range: 0 });   // range:0 keeps real Excel row numbers
                const res = parseAbstractBlock(rows);
                return res.length ? res : parseAbstractLegacy(worksheet);
            }

            function parseAbstractLegacy(worksheet) {
                const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
                if (!rows || rows.length < 5) return [];

                let headerIdx = -1;
                for (let i = 0; i < Math.min(rows.length, 30); i++) {
                    const row = rows[i];
                    if (!row) continue;
                    for (let c = 0; c < row.length; c++) {
                        const val = clean(row[c]);
                        if (val === 'SI No' || val === 'S.No' || val === 'SI NO' || val === 'Sl No') { headerIdx = i; break; }
                    }
                    if (headerIdx !== -1) break;
                }
                if (headerIdx === -1) {
                    for (let i = 0; i < Math.min(rows.length, 30); i++) {
                        const row = rows[i];
                        if (!row) continue;
                        const rowStr = row.join(' ').toLowerCase();
                        if (rowStr.includes('description') && rowStr.includes('unit')) { headerIdx = i; break; }
                    }
                }
                if (headerIdx === -1) return [];

                const header = rows[headerIdx];
                const map = { si: -1, desc: -1, unit: -1, boqQty: -1, rate: -1, boqAmt: -1, prevQty: -1, thisQty: -1,
                    cummQty: -1, prevAmt: -1, thisAmt: -1, cummAmt: -1, remarks: -1 };
                for (let c = 0; c < header.length; c++) {
                    const val = clean(header[c]).toLowerCase();
                    if (val === 'si no' || val === 's.no' || val === 'sl no') map.si = c;
                    else if (val === 'description' || val === 'desc' || val === 'item') map.desc = c;
                    else if (val === 'unit' || val === 'units') map.unit = c;
                    else if (val === 'quantity' || val === 'qty') map.boqQty = c;
                    else if (val === 'rate' || val === 'rate (rs.)') map.rate = c;
                    else if (val === 'amount' || val === 'amount (rs.)') map.boqAmt = c;
                    else if (val === 'prev. bill' || val === 'prev bill' || val === 'prev qty') map.prevQty = c;
                    else if (val === 'this bill' || val === 'this bill qty') map.thisQty = c;
                    else if (val === 'cumm.' || val === 'cumulative' || val === 'cumm qty') map.cummQty = c;
                    else if (val === 'prev. bill amount' || val === 'prev bill amt') map.prevAmt = c;
                    else if (val === 'this bill amount' || val === 'this bill amt') map.thisAmt = c;
                    else if (val === 'cumm. amount' || val === 'cumulative amount' || val === 'cumm amt') map.cummAmt = c;
                    else if (val === 'remarks') map.remarks = c;
                }
                if (map.si === -1 && header.length > 0) map.si = 0;
                if (map.desc === -1 && header.length > 1) map.desc = 1;
                if (map.unit === -1 && header.length > 2) map.unit = 2;
                if (map.boqQty === -1 && header.length > 3) map.boqQty = 3;
                if (map.rate === -1 && header.length > 4) map.rate = 4;
                if (map.boqAmt === -1 && header.length > 5) map.boqAmt = 5;
                if (map.prevQty === -1 && header.length > 6) map.prevQty = 6;
                if (map.thisQty === -1 && header.length > 7) map.thisQty = 7;
                if (map.cummQty === -1 && header.length > 8) map.cummQty = 8;
                if (map.prevAmt === -1 && header.length > 9) map.prevAmt = 9;
                if (map.thisAmt === -1 && header.length > 10) map.thisAmt = 10;
                if (map.cummAmt === -1 && header.length > 11) map.cummAmt = 11;

                const items = [];
                for (let r = headerIdx + 1; r < rows.length; r++) {
                    const row = rows[r];
                    if (!row || row.length === 0) continue;
                    const si = clean(row[map.si !== -1 ? map.si : 0]);
                    if (!si || si === '' || si === 'Total' || si === 'TOTAL' || si === 'Sub Total') continue;
                    const desc = map.desc !== -1 ? clean(row[map.desc]) : '';
                    const unit = map.unit !== -1 ? clean(row[map.unit]) : '';
                    const boqQty = parseNum(row[map.boqQty !== -1 ? map.boqQty : 3]);
                    const rate = parseNum(row[map.rate !== -1 ? map.rate : 4]);
                    const boqAmt = parseNum(row[map.boqAmt !== -1 ? map.boqAmt : 5]);
                    const prevQty = parseNum(row[map.prevQty !== -1 ? map.prevQty : 6]);
                    const thisQty = parseNum(row[map.thisQty !== -1 ? map.thisQty : 7]);
                    const cummQty = parseNum(row[map.cummQty !== -1 ? map.cummQty : 8]);
                    const prevAmt = parseNum(row[map.prevAmt !== -1 ? map.prevAmt : 9]);
                    const thisAmt = parseNum(row[map.thisAmt !== -1 ? map.thisAmt : 10]);
                    const cummAmt = parseNum(row[map.cummAmt !== -1 ? map.cummAmt : 11]);
                    const remarks = map.remarks !== -1 ? clean(row[map.remarks]) : '';
                    if (isNaN(boqQty) && isNaN(rate) && isNaN(boqAmt) && isNaN(prevQty) && isNaN(thisQty) &&
                        isNaN(cummQty) && isNaN(prevAmt) && isNaN(thisAmt) && isNaN(cummAmt)) continue;
                    items.push({
                        si,
                        desc: desc || si,
                        unit: unit || '-',
                        boqQty: isNaN(boqQty) ? null : boqQty,
                        rate: isNaN(rate) ? null : rate,
                        boqAmt: isNaN(boqAmt) ? null : boqAmt,
                        prevQty: isNaN(prevQty) ? null : prevQty,
                        thisQty: isNaN(thisQty) ? null : thisQty,
                        cummQty: isNaN(cummQty) ? null : cummQty,
                        prevAmt: isNaN(prevAmt) ? null : prevAmt,
                        thisAmt: isNaN(thisAmt) ? null : thisAmt,
                        cummAmt: isNaN(cummAmt) ? null : cummAmt,
                        remarks
                    });
                }
                return items;
            }

            function matchWOvsRA(wo, ra) {
                const result = [];
                if (ra.length === 0) return result;
                const isLS = u => /^l\.?\s?s\.?$/i.test(clean(u));
                // lump-sum item with only an amount in WO: treat as qty 1, rate = amount
                const woEff = w => {
                    if (!w) return w;
                    let q = w.boqQty, rt = w.rate;
                    if (isLS(w.unit) && isZeroOrEmpty(q) && !isZeroOrEmpty(w.boqAmt)) { q = 1; if (isZeroOrEmpty(rt)) rt = w.boqAmt; }
                    return (q === w.boqQty && rt === w.rate) ? w : Object.assign({}, w, { boqQty: q, rate: rt });
                };

                // Duplicate-safe matching: 1) same SI + same description, 2) same description (unused WO row first),
                // so repeated descriptions (floors/blocks) no longer collapse onto one WO row.
                const siKey = it => clean(it.si).toLowerCase();
                const used = new Set();
                const assigned = new Map();
                const byExact = new Map();
                const byDesc = new Map();
                wo.forEach(w => {
                    const e = siKey(w) + '|' + matchKey(w);
                    if (!byExact.has(e)) byExact.set(e, []);
                    byExact.get(e).push(w);
                    const d = matchKey(w);
                    if (!byDesc.has(d)) byDesc.set(d, []);
                    byDesc.get(d).push(w);
                });
                ra.forEach(r => {
                    const w = (byExact.get(siKey(r) + '|' + matchKey(r)) || []).find(x => !used.has(x));
                    if (w) { used.add(w); assigned.set(r, w); }
                });
                ra.forEach(r => {
                    if (assigned.has(r)) return;
                    const list = byDesc.get(matchKey(r)) || [];
                    const w = list.find(x => !used.has(x)) || list[0];
                    if (w) { used.add(w); assigned.set(r, w); }
                });

                ra.forEach(raItem => {
                    const woItem = woEff(assigned.get(raItem) || null);
                    const bQty = isZeroOrEmpty(raItem.cummQty) ? 0 : raItem.cummQty;      // billed (cumulative); blank -> 0
                    const bAmt = isZeroOrEmpty(raItem.cummAmt) ? 0 : raItem.cummAmt;
                    const bRate = (bQty > 0 && bAmt > 0) ? bAmt / bQty : 0;               // effective billed rate
                    let qtyStatus = 'ok',
                        rateStatus = 'ok',
                        amtStatus = 'ok';
                    let isQtyExceed = false,
                        isRateExceed = false,
                        isAmtExceed = false;
                    let woMissing = false;
                    let diffQty = null,
                        diffRate = null,
                        diffAmt = null;

                    function bothEmpty(v1, v2) { return isZeroOrEmpty(v1) && isZeroOrEmpty(v2); }

                    if (woItem) {
                        const woQty = woItem.boqQty,
                            raQty = bQty;
                        if (bothEmpty(woQty, raQty)) { qtyStatus = 'ok';
                            diffQty = 0; } else if (!isZeroOrEmpty(woQty) && !isZeroOrEmpty(raQty)) {
                            diffQty = raQty - woQty;
                            if (raQty > woQty * (1 + TOL_ERR)) { qtyStatus = 'error';
                                isQtyExceed = true; } else if (raQty > woQty * (1 + TOL_WARN)) { qtyStatus = 'warn'; }
                        } else if (!isZeroOrEmpty(woQty) && isZeroOrEmpty(raQty)) { diffQty = -woQty;
                            qtyStatus = 'ok'; } else if (isZeroOrEmpty(woQty) && !isZeroOrEmpty(raQty)) { diffQty = raQty;
                            qtyStatus = 'warn'; }

                        const woRate = woItem.rate,
                            raRate = bRate;
                        if (bothEmpty(woRate, raRate)) { rateStatus = 'ok';
                            diffRate = 0; } else if (!isZeroOrEmpty(woRate) && !isZeroOrEmpty(raRate)) {
                            diffRate = raRate - woRate;
                            if (raRate > woRate * (1 + TOL_ERR)) { rateStatus = 'error';
                                isRateExceed = true; } else if (raRate > woRate * (1 + TOL_WARN)) { rateStatus = 'warn'; }
                        } else if (!isZeroOrEmpty(woRate) && isZeroOrEmpty(raRate)) { diffRate = -woRate;
                            rateStatus = 'ok'; } else if (isZeroOrEmpty(woRate) && !isZeroOrEmpty(raRate)) { diffRate =
                                raRate;
                            rateStatus = 'warn'; }

                        const woAmt = woItem.boqAmt,
                            raAmt = bAmt;
                        if (bothEmpty(woAmt, raAmt)) { amtStatus = 'ok';
                            diffAmt = 0; } else if (!isZeroOrEmpty(woAmt) && !isZeroOrEmpty(raAmt)) {
                            diffAmt = raAmt - woAmt;
                            if (raAmt > woAmt * (1 + TOL_ERR)) { amtStatus = 'error';
                                isAmtExceed = true; } else if (raAmt > woAmt * (1 + TOL_WARN)) { amtStatus = 'warn'; }
                        } else if (!isZeroOrEmpty(woAmt) && isZeroOrEmpty(raAmt)) { diffAmt = -woAmt;
                            amtStatus = 'ok'; } else if (isZeroOrEmpty(woAmt) && !isZeroOrEmpty(raAmt)) { diffAmt = raAmt;
                            amtStatus = 'warn'; }
                    } else {
                        diffQty = bQty;
                        diffRate = bRate;
                        diffAmt = bAmt;
                        const hasValue = bQty > 0 || bAmt > 0;   // billed but not in WO/Amendment
                        woMissing = hasValue;
                        qtyStatus = hasValue ? 'error' : 'ok';
                        rateStatus = hasValue ? 'error' : 'ok';
                        amtStatus = hasValue ? 'error' : 'ok';
                        isQtyExceed = hasValue;
                        isRateExceed = hasValue;
                        isAmtExceed = hasValue;
                    }

                    let finalStatus = 'ok';
                    if (qtyStatus === 'error' || rateStatus === 'error' || amtStatus === 'error') finalStatus = 'error';
                    else if (qtyStatus === 'warn' || rateStatus === 'warn' || amtStatus === 'warn') finalStatus = 'warn';

                    result.push({
                        si: raItem.si,
                        desc: raItem.desc,
                        unit: (woItem && woItem.unit && woItem.unit !== '-') ? woItem.unit : raItem.unit,
                        woQty: woItem ? woItem.boqQty : null,
                        raBoqQty: bQty,
                        diffQty,
                        qtyStatus,
                        woRate: woItem ? woItem.rate : null,
                        raRate: bRate,
                        diffRate,
                        rateStatus,
                        woAmt: woItem ? woItem.boqAmt : null,
                        raBoqAmt: bAmt,
                        diffAmt,
                        amtStatus,
                        cummQty: raItem.cummQty,
                        finalStatus,
                        isQtyExceed,
                        isRateExceed,
                        isAmtExceed,
                        woMissing,
                        remarks: raItem.remarks
                    });
                });

                wo.forEach(woItem => {
                    if (!used.has(woItem)) {
                        if (!isZeroOrEmpty(woItem.boqQty) || !isZeroOrEmpty(woItem.rate) || !isZeroOrEmpty(woItem
                                .boqAmt)) {
                            result.push({
                                si: woItem.si,
                                desc: woItem.desc + ' ⚠️ (Missing in RA)',
                                unit: woItem.unit || '-',
                                woQty: woItem.boqQty,
                                raBoqQty: null,
                                diffQty: -woItem.boqQty,
                                qtyStatus: 'error',
                                woRate: woItem.rate,
                                raRate: null,
                                diffRate: -woItem.rate,
                                rateStatus: 'ok',
                                woAmt: woItem.boqAmt,
                                raBoqAmt: null,
                                diffAmt: -woItem.boqAmt,
                                amtStatus: 'ok',
                                cummQty: null,
                                finalStatus: 'warn',
                                isQtyExceed: false,
                                isRateExceed: false,
                                isAmtExceed: false,
                                woMissing: false,
                                remarks: 'Present in WO/AO, not billed in current RA'
                            });
                        }
                    }
                });
                return result;
            }

            function updateHeaderState() {
                const ready = woItems.length > 0 && raItems.length > 0;
                reportBtn.disabled = !ready;
                if (!ready) {
                    headerStatus.innerHTML = '<span class="dot inactive"></span> Awaiting files';
                }
            }

            function render() {
                updateHeaderState();

                if (!woItems.length || !raItems.length) {
                    matchedRows = [];
                    updatePctAnalysis();
                    tableBody.innerHTML = '';
                    tableHead.innerHTML = '';
                    toolbar.classList.add('hidden');
                    tableWrap.classList.add('hidden');
                    emptyState.classList.remove('hidden');
                    errorSummary.classList.add('hidden');
                    compliancePanel.classList.add('hidden');
                    settingsRow.classList.add('hidden');
                    setNavEnabled(false);
                    document.querySelectorAll('.dash-card .d-value').forEach(el => el.textContent = '0');
                    return;
                }

                setNavEnabled(true);
                compliancePanel.classList.remove('hidden');
                settingsRow.classList.remove('hidden');
                emptyState.classList.add('hidden');

                const rows = matchWOvsRA(woItems, raItems);
                matchedRows = rows;
                updatePctAnalysis();
                headerStatus.innerHTML = '<span class="dot"></span> ' + matchedRows.length + ' items compared';

                applyFilterAndRender();
                if (currentView === 'report') buildReport();
            }

            function applyFilterAndRender() {
                const query = searchInput.value.trim().toLowerCase();
                let data = matchedRows;
                if (query) {
                    data = data.filter(r => r.si.toLowerCase().includes(query) || r.desc.toLowerCase().includes(query));
                }
                if (errorViewActive) data = data.filter(r => r.finalStatus !== 'ok');
                filteredRows = data;
                renderTable(data);
                updateDashboard(matchedRows);
                updateComplianceMeter(matchedRows);
                updateErrorSummary(matchedRows);
                toolbar.classList.remove('hidden');
                tableWrap.classList.remove('hidden');
                rowCount.textContent = data.length + ' rows';
            }

            function renderTable(data) {
                const headHtml =
                    `<tr><th>SI</th><th>Description</th><th>Unit</th><th>WO Qty</th><th>RA Qty (Cumm)</th><th>Diff Qty</th><th>Qty</th><th>WO Rate</th><th>RA Rate (Billed)</th><th>Diff Rate</th><th>Rate</th><th>WO Amt</th><th>RA Amt (Cumm)</th><th>Diff Amt</th><th>Amt</th><th>Cumm</th><th>Final</th></tr>`;
                tableHead.innerHTML = headHtml;
                if (!data || data.length === 0) {
                    tableBody.innerHTML =
                        '<tr><td colspan="17" style="text-align:center;padding:40px;color:#94a3b8;">No matching items</td></tr>';
                    return;
                }
                let html = '';
                data.forEach(r => {
                    const qtyIcon = r.qtyStatus === 'ok' ? '✅' : (r.qtyStatus === 'warn' ? '⚠️' : '❌');
                    const rateIcon = r.rateStatus === 'ok' ? '✅' : (r.rateStatus === 'warn' ? '⚠️' : '❌');
                    const amtIcon = r.amtStatus === 'ok' ? '✅' : (r.amtStatus === 'warn' ? '⚠️' : '❌');
                    let finalBadge = '<span class="badge-status badge-ok">✅ OK</span>';
                    if (r.finalStatus === 'warn') finalBadge = '<span class="badge-status badge-warn">⚠️ Warn</span>';
                    if (r.finalStatus === 'error') finalBadge = '<span class="badge-status badge-error">❌ Error</span>';
                    html += `<tr><td class="si">${escapeHtml(r.si)}</td><td class="desc">${escapeHtml(r.desc)}</td><td class="unit">${escapeHtml(r.unit)}</td><td class="num">${r.woQty!==null?fmt(r.woQty):'—'}</td><td class="num">${r.raBoqQty!==null?fmt(r.raBoqQty):'—'}</td><td class="num ${diffClassLE(r.diffQty)}">${r.diffQty!==null?fmtDiff(r.diffQty):'—'}</td><td>${qtyIcon}</td><td class="num">${r.woRate!==null?fmt(r.woRate):'—'}</td><td class="num">${r.raRate!==null?fmt(r.raRate):'—'}</td><td class="num ${diffClassLE(r.diffRate)}">${r.diffRate!==null?fmtDiff(r.diffRate):'—'}</td><td>${rateIcon}</td><td class="num">${r.woAmt!==null?fmtCurrency(r.woAmt):'—'}</td><td class="num">${r.raBoqAmt!==null?fmtCurrency(r.raBoqAmt):'—'}</td><td class="num ${diffClassLE(r.diffAmt)}">${r.diffAmt!==null?fmtDiff(r.diffAmt):'—'}</td><td>${amtIcon}</td><td class="num">${r.cummQty!==null?fmt(r.cummQty):'—'}</td><td>${finalBadge}</td></tr>`;
                });
                tableBody.innerHTML = html;
            }

            function updateDashboard(data) {
                let total = data.length,
                    ok = 0,
                    qtyEx = 0,
                    rateEx = 0,
                    amtEx = 0,
                    woMiss = 0,
                    qtyErr = 0, rateErr = 0, amtErr = 0, amtExVal = 0,
                    totalDiffAmt = 0;
                data.forEach(r => {
                    if (r.finalStatus === 'ok') ok++;
                    // exceed = billed value above WO/AO (warning band + error band)
                    if (r.isQtyExceed || (r.qtyStatus !== 'ok' && r.diffQty > 0)) qtyEx++;
                    if (r.isRateExceed || (r.rateStatus !== 'ok' && r.diffRate > 0)) rateEx++;
                    if (r.isAmtExceed || (r.amtStatus !== 'ok' && r.diffAmt > 0)) { amtEx++; amtExVal += r.diffAmt; }
                    if (r.isQtyExceed) qtyErr++;
                    if (r.isRateExceed) rateErr++;
                    if (r.isAmtExceed) amtErr++;
                    if (r.woMissing) woMiss++;
                    if (r.diffAmt !== null && !isNaN(r.diffAmt)) totalDiffAmt += r.diffAmt;
                });
                dTotal.textContent = total;
                dOk.textContent = ok;
                dQtyExceed.textContent = qtyEx;
                dRateExceed.textContent = rateEx;
                dAmtExceed.textContent = amtEx;
                dWoMissing.textContent = woMiss;
                document.getElementById('dQtyExceedSub').textContent = qtyErr + ' above ' + (TOL_ERR * 100).toFixed(1) + '% limit';
                document.getElementById('dRateExceedSub').textContent = rateErr + ' above ' + (TOL_ERR * 100).toFixed(1) + '% limit';
                document.getElementById('dAmtExceedSub').textContent = amtEx ? 'Excess ' + fmtCurrency(amtExVal) + ' · ' + amtErr + ' above ' + (TOL_ERR * 100).toFixed(1) + '% limit' : 'No excess billed';
                const totalWoAmt = woItems.reduce((s, w) => s + (isNaN(w.boqAmt) || w.boqAmt === null ? 0 : w.boqAmt), 0);
                const totalRaAmt = data.reduce((s, r) => s + (isNaN(r.raBoqAmt) || r.raBoqAmt === null ? 0 : r.raBoqAmt), 0);
                dWoAmt.textContent = fmtCurrency(totalWoAmt);
                dRaAmt.textContent = fmtCurrency(totalRaAmt);
                const remAmt = totalWoAmt - totalRaAmt;
                dRemAmt.textContent = fmtCurrency(remAmt);
                dRemAmt.style.color = remAmt < 0 ? 'var(--danger)' : '';
            }

            function updateComplianceMeter(data) {
                const total = data.length || 1;
                let ok = 0,
                    warn = 0,
                    err = 0;
                data.forEach(r => { if (r.finalStatus === 'ok') ok++;
                    else if (r.finalStatus === 'warn') warn++;
                    else err++; });
                const pOk = (ok / total * 100),
                    pWarn = (warn / total * 100),
                    pErr = (err / total * 100);
                document.getElementById('meterOk').style.width = pOk + '%';
                document.getElementById('meterWarn').style.width = pWarn + '%';
                document.getElementById('meterErr').style.width = pErr + '%';
                document.getElementById('cpScore').textContent = pOk.toFixed(1) + '% clean · ' + warn + ' warnings · ' +
                    err + ' errors';
            }

            function updateErrorSummary(data) {
                const issues = data.filter(r => r.finalStatus !== 'ok');
                cDisc.textContent = issues.length;
                errorSummary.classList.remove('hidden');
                if (issues.length === 0) {
                    errorSummaryBody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--success);font-weight:600;">✅ No discrepancies found</td></tr>';
                    return;
                }
                let html = '';
                issues.forEach(r => {
                    const tags = buildIssueTags(r);
                    const reasons = buildIssueReasons(r);
                    const reasonHtml = reasons.map(t => escapeHtml(t)).join('<br>');
                    html +=
                        `<tr><td class="si">${escapeHtml(r.si)}</td><td>${escapeHtml(r.desc)}</td><td>${tags}</td><td style="font-size:12px;color:var(--text-secondary);line-height:1.5;">${reasonHtml}</td><td>${r.finalStatus==='error'?'❌ Error':'⚠️ Warning'}</td></tr>`;
                });
                errorSummaryBody.innerHTML = html;
            }

            function buildIssueTags(r) {
                const issueList = [];
                if (r.isQtyExceed) issueList.push({ text: 'Qty Exceed', cls: 'error' });
                else if (r.qtyStatus === 'warn') issueList.push({ text: 'Qty Warn', cls: 'warn' });
                if (r.isRateExceed) issueList.push({ text: 'Rate Exceed', cls: 'error' });
                else if (r.rateStatus === 'warn') issueList.push({ text: 'Rate Warn', cls: 'warn' });
                if (r.isAmtExceed) issueList.push({ text: 'Amount Exceed', cls: 'error' });
                else if (r.amtStatus === 'warn') issueList.push({ text: 'Amount Warn', cls: 'warn' });
                if (r.woMissing) issueList.push({ text: 'WO Missing', cls: 'error' });
                return issueList.map(i => `<span class="issue-tag ${i.cls}">${i.text}</span>`).join(' ');
            }

            function pctOver(base, val) {
                if (base === null || base === undefined || isNaN(base) || base === 0) return null;
                return ((val - base) / base) * 100;
            }

            function buildIssueReasons(r) {
                const reasons = [];
                const unit = r.unit && r.unit !== '-' ? r.unit : 'unit(s)';
                if (r.remarks === 'Present in WO/AO, not billed in current RA') {
                    reasons.push('Sanctioned in WO/AO (Qty ' + fmt(r.woQty) + ', Amt ' + fmtCurrency(r.woAmt) +
                        ') but not billed.');
                    return reasons;
                }
                if (r.woMissing) {
                    reasons.push('Item not in sanctioned WO/AO. Full billed quantity (' + fmt(r.raBoqQty) + ' ' + unit +
                        ') and amount (' + fmtCurrency(r.raBoqAmt) + ') unsanctioned.');
                } else {
                    if (r.qtyStatus === 'error') {
                        const p = pctOver(r.woQty, r.raBoqQty);
                        reasons.push('Billed quantity ' + fmt(r.raBoqQty) + ' ' + unit + ' exceeds WO/AO quantity ' + fmt(
                            r.woQty) + ' ' + unit + ' by ' + (p !== null ? p.toFixed(1) + '%' : '') + ' — above ' + (
                            TOL_ERR * 100).toFixed(1) + '% limit.');
                    } else if (r.qtyStatus === 'warn') {
                        if (isZeroOrEmpty(r.woQty) && !isZeroOrEmpty(r.raBoqQty)) {
                            reasons.push('Quantity ' + fmt(r.raBoqQty) + ' ' + unit +
                            ' billed but no quantity sanctioned.');
                        } else {
                            const p = pctOver(r.woQty, r.raBoqQty);
                            reasons.push('Billed quantity ' + fmt(r.raBoqQty) + ' ' + unit + ' is ' + (p !== null ? p
                                .toFixed(1) + '%' : '') + ' above WO/AO — inside warning band.');
                        }
                    }
                    if (r.rateStatus === 'error') {
                        const p = pctOver(r.woRate, r.raRate);
                        reasons.push('Billed rate ' + fmt(r.raRate) + ' exceeds WO/AO rate ' + fmt(r.woRate) + ' by ' + (p !==
                            null ? p.toFixed(1) + '%' : '') + ' — above ' + (TOL_ERR * 100).toFixed(1) + '% limit.');
                    } else if (r.rateStatus === 'warn') {
                        if (isZeroOrEmpty(r.woRate) && !isZeroOrEmpty(r.raRate)) {
                            reasons.push('Rate ' + fmt(r.raRate) + ' billed but no rate sanctioned.');
                        } else {
                            const p = pctOver(r.woRate, r.raRate);
                            reasons.push('Billed rate ' + fmt(r.raRate) + ' is ' + (p !== null ? p.toFixed(1) + '%' :
                                '') + ' above WO/AO — inside warning band.');
                        }
                    }
                    if (r.amtStatus === 'error') {
                        const p = pctOver(r.woAmt, r.raBoqAmt);
                        reasons.push('Billed amount ' + fmtCurrency(r.raBoqAmt) + ' exceeds WO/AO amount ' + fmtCurrency(r
                            .woAmt) + ' by ' + (p !== null ? p.toFixed(1) + '%' : '') + ' — above ' + (TOL_ERR * 100)
                            .toFixed(1) + '% limit.');
                    } else if (r.amtStatus === 'warn') {
                        if (isZeroOrEmpty(r.woAmt) && !isZeroOrEmpty(r.raBoqAmt)) {
                            reasons.push('Amount ' + fmtCurrency(r.raBoqAmt) + ' billed but no amount sanctioned.');
                        } else {
                            const p = pctOver(r.woAmt, r.raBoqAmt);
                            reasons.push('Billed amount ' + fmtCurrency(r.raBoqAmt) + ' is ' + (p !== null ? p.toFixed(1) +
                                '%' : '') + ' above WO/AO — inside warning band.');
                        }
                    }
                }
                if (reasons.length === 0) reasons.push('Flagged for review.');
                return reasons;
            }

            function issueTextList(r) {
                const list = [];
                if (r.isQtyExceed) list.push('Qty Exceed');
                else if (r.qtyStatus === 'warn') list.push('Qty Warn');
                if (r.isRateExceed) list.push('Rate Exceed');
                else if (r.rateStatus === 'warn') list.push('Rate Warn');
                if (r.isAmtExceed) list.push('Amount Exceed');
                else if (r.amtStatus === 'warn') list.push('Amount Warn');
                if (r.woMissing) list.push('WO Missing');
                return list;
            }

            function copyPlainTextToClipboard(text, successMsg) {
                navigator.clipboard.writeText(text).then(() => alert(successMsg))
                    .catch(() => {
                        const ta = document.createElement('textarea');
                        ta.value = text;
                        document.body.appendChild(ta);
                        ta.select();
                        document.execCommand('copy');
                        document.body.removeChild(ta);
                        alert(successMsg);
                    });
            }

            copySummaryBtn.addEventListener('click', function() {
                const issues = matchedRows.filter(r => r.finalStatus !== 'ok');
                if (issues.length === 0) { alert('No issues to copy.'); return; }
                let text = 'Sr No\tDescription\tIssue Type\tReason\tStatus\n';
                issues.forEach(r => {
                    const reason = buildIssueReasons(r).join(' | ');
                    text += r.si + '\t' + r.desc + '\t' + issueTextList(r).join(', ') + '\t' + reason + '\t' + r
                        .finalStatus + '\n';
                });
                copyPlainTextToClipboard(text, 'Copied!');
            });

            function buildEmailSummaryHtml() {
                const issues = matchedRows.filter(r => r.finalStatus !== 'ok');
                const project = mProject.value.trim() || '—';
                const contractor = mContractor.value.trim() || '—';
                const raNo = mRaNo.value.trim() || '—';
                const billDate = mDate.value ? new Date(mDate.value).toLocaleDateString('en-IN', { dateStyle: 'medium' }) :
                    '—';
                const genDate = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

                let rows = '';
                if (issues.length === 0) {
                    rows =
                        '<tr><td colspan="5" style="padding:12px;text-align:center;color:#64748b;font-style:italic;border:1px solid #E2E6ED;">No discrepancies found.</td></tr>';
                } else {
                    issues.forEach(r => {
                        const reasonHtml = buildIssueReasons(r).map(t => escapeHtml(t)).join('<br>');
                        const statusColor = r.finalStatus === 'error' ? '#DC3545' : '#E8A317';
                        const statusBg = r.finalStatus === 'error' ? '#FDE8EA' : '#FEF7E6';
                        const statusText = r.finalStatus === 'error' ? 'Error' : 'Warning';
                        rows +=
                            `<tr><td style="padding:8px 10px;border:1px solid #E2E6ED;font-family:monospace;font-size:12px;">${escapeHtml(r.si)}</td><td style="padding:8px 10px;border:1px solid #E2E6ED;font-size:12px;">${escapeHtml(r.desc)}</td><td style="padding:8px 10px;border:1px solid #E2E6ED;font-size:12px;color:#45516B;">${escapeHtml(issueTextList(r).join(', '))}</td><td style="padding:8px 10px;border:1px solid #E2E6ED;font-size:12px;color:#45516B;line-height:1.5;">${reasonHtml}</td><td style="padding:8px 10px;border:1px solid #E2E6ED;text-align:center;"><span style="background:${statusBg};color:${statusColor};padding:2px 10px;border-radius:20px;font-size:11px;font-weight:700;">${statusText}</span></td></tr>`;
                    });
                }
                return `<div style="font-family:Arial,Helvetica,sans-serif;color:#0B1A33;max-width:900px;"><h2 style="font-size:17px;margin:0 0 4px;">RA Bill — Discrepancy Summary</h2><div style="font-size:12px;color:#45516B;margin-bottom:10px;">Generated ${genDate}</div><table style="border-collapse:collapse;font-size:12px;margin-bottom:14px;"><tr><td style="padding:2px 10px 2px 0;font-weight:700;">Project:</td><td style="padding:2px 0;">${escapeHtml(project)}</td><td style="padding:2px 10px 2px 20px;font-weight:700;">RA Bill No.:</td><td style="padding:2px 0;">${escapeHtml(raNo)}</td></tr><tr><td style="padding:2px 10px 2px 0;font-weight:700;">Contractor:</td><td style="padding:2px 0;">${escapeHtml(contractor)}</td><td style="padding:2px 10px 2px 20px;font-weight:700;">Bill Date:</td><td style="padding:2px 0;">${escapeHtml(billDate)}</td></tr></table><table style="border-collapse:collapse;width:100%;"><thead><tr style="background:#F8FAFC;"><th style="padding:8px 10px;border:1px solid #E2E6ED;text-align:left;font-size:10.5px;text-transform:uppercase;">SI</th><th style="padding:8px 10px;border:1px solid #E2E6ED;text-align:left;font-size:10.5px;text-transform:uppercase;">Description</th><th style="padding:8px 10px;border:1px solid #E2E6ED;text-align:left;font-size:10.5px;text-transform:uppercase;">Issue Type</th><th style="padding:8px 10px;border:1px solid #E2E6ED;text-align:left;font-size:10.5px;text-transform:uppercase;">Reason</th><th style="padding:8px 10px;border:1px solid #E2E6ED;text-align:center;font-size:10.5px;text-transform:uppercase;">Status</th></tr></thead><tbody>${rows}</tbody></table><div style="font-size:10.5px;color:#8A93A6;margin-top:12px;">Generated by Abstract Comparator.</div></div>`;
            }

            copyEmailBtn.addEventListener('click', function() {
                const issues = matchedRows.filter(r => r.finalStatus !== 'ok');
                if (issues.length === 0) { alert('No issues.'); return; }
                const html = buildEmailSummaryHtml();
                const plain = 'SI\tDescription\tIssue Type\tReason\tStatus\n' + issues.map(r => r.si + '\t' + r.desc +
                    '\t' + issueTextList(r).join(', ') + '\t' + buildIssueReasons(r).join(' | ') + '\t' + r
                    .finalStatus).join('\n');
                if (navigator.clipboard && window.ClipboardItem) {
                    const item = new ClipboardItem({
                        'text/html': new Blob([html], { type: 'text/html' }),
                        'text/plain': new Blob([plain], { type: 'text/plain' })
                    });
                    navigator.clipboard.write([item]).then(() => { alert('Copied with formatting!'); })
                        .catch(() => { copyPlainTextToClipboard(plain, 'Copied as plain text.'); });
                } else {
                    copyPlainTextToClipboard(plain, 'Copied as plain text.');
                }
            });

            downloadEmailBtn.addEventListener('click', function() {
                const html = buildEmailSummaryHtml();
                const full =
                    '<!DOCTYPE html><html><head><meta charset="UTF-8"><title>RA Bill Discrepancy Summary</title></head><body>' +
                    html + '</body></html>';
                const blob = new Blob([full], { type: 'text/html' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = 'RA_Summary.html';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(link.href);
            });

            // View switching (sidebar)
            const TITLES = {
                upload: ['New analysis', 'Upload WO/AO and RA bill (Excel or PDF) to begin'],
                overview: ['Overview', 'Reconciliation health and key numbers'],
                compare: ['Comparison table', 'Item-wise WO/AO vs RA bill'],
                boq: ['BOQ vs Cumulative', 'Cumulative quantity and amount against BOQ'],
                disc: ['Discrepancies', 'Items flagged outside tolerance'],
                report: ['Report', 'Printable audit report'],
                settings: ['Settings', 'Rules and tolerances used by the audit']
            };

            function setNavEnabled(on) {
                sideNav.querySelectorAll('button').forEach(b => {
                    if (b.dataset.v !== 'upload' && b.dataset.v !== 'settings') b.disabled = !on;
                });
            }

            function setView(v) {
                currentView = v;
                document.querySelectorAll('.view').forEach(s => s.classList.toggle('on', s.id === 'v-' + v));
                sideNav.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
                document.getElementById('pageTitle').textContent = TITLES[v][0];
                document.getElementById('pageSub').textContent = TITLES[v][1];
                if (v === 'report') buildReport();
                window.scrollTo(0, 0);
            }

            function toast(text) {
                toastEl.textContent = text;
                toastEl.classList.add('show');
                setTimeout(() => toastEl.classList.remove('show'), 2600);
            }

            sideNav.querySelectorAll('button').forEach(btn => {
                btn.addEventListener('click', function() { if (!this.disabled) setView(this.dataset.v); });
            });

            // tolerances live in Settings (settings.js); the Overview boxes are just another way to edit them
            tolWarnInput.addEventListener('input', () => { if (!isNaN(parseFloat(tolWarnInput.value))) window.AppSettings.set('tolWarn', tolWarnInput.value); });
            tolErrInput.addEventListener('input', () => { if (!isNaN(parseFloat(tolErrInput.value))) window.AppSettings.set('tolErr', tolErrInput.value); });
            document.addEventListener('settings:changed', () => {
                TOL_WARN = window.AppSettings.get('tolWarn') / 100;
                TOL_ERR = window.AppSettings.get('tolErr') / 100;
                if (document.activeElement !== tolWarnInput) tolWarnInput.value = window.AppSettings.get('tolWarn');
                if (document.activeElement !== tolErrInput) tolErrInput.value = window.AppSettings.get('tolErr');
                try { render(); } catch (e) { /* nothing loaded yet */ }
            });

            const errorViewBtn = document.createElement('button');
            errorViewBtn.className = 'btn';
            errorViewBtn.id = 'errorViewBtn';
            errorViewBtn.textContent = '⚠️ Error View';
            errorViewBtn.addEventListener('click', function() {
                errorViewActive = !errorViewActive;
                this.textContent = errorViewActive ? '📋 Show All' : '⚠️ Error View';
                this.classList.toggle('toggle-on');
                applyFilterAndRender();
            });
            resetBtn.parentNode.insertBefore(errorViewBtn, resetBtn.nextSibling);

            exportBtn.addEventListener('click', function() {
                if (!filteredRows || filteredRows.length === 0) { alert('No data.'); return; }
                const headers = ['SI', 'Description', 'Unit', 'WO Qty', 'RA Qty', 'Diff Qty', 'Qty Status',
                    'WO Rate', 'RA Rate', 'Diff Rate', 'Rate Status', 'WO Amt', 'RA Amt', 'Diff Amt',
                    'Amt Status', 'Cumm Qty', 'Final Status', 'Reason'
                ];
                const rowData = filteredRows.map(r => [r.si, r.desc, r.unit, r.woQty ?? '', r.raBoqQty ?? '',
                    r.diffQty ?? '', r.qtyStatus, r.woRate ?? '', r.raRate ?? '', r.diffRate ?? '',
                    r.rateStatus, r.woAmt ?? '', r.raBoqAmt ?? '', r.diffAmt ?? '', r.amtStatus, r
                    .cummQty ?? '', r.finalStatus, r.finalStatus !== 'ok' ? buildIssueReasons(r).join(
                        ' | ') : ''
                ]);
                let csv = headers.join(',') + '\n';
                rowData.forEach(row => {
                    csv += row.map(v => {
                        if (typeof v === 'string' && (v.includes(',') || v.includes('"') || v.includes(
                            '\n'))) return '"' + v.replace(/"/g, '""') + '"';
                        return v;
                    }).join(',') + '\n';
                });
                const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = 'RA_Report.csv';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(link.href);
            });

            reportBtn.addEventListener('click', () => {
                setView('report');
            });
            printBtn.addEventListener('click', () => window.print());

            // BOQ vs Cumulative
            const nearLimit = () => window.AppSettings.get('nearLimit');

            function computePctRows() {
                return matchedRows.filter(m => !m.woMissing && m.woQty !== undefined && m.remarks !== 'Present in WO/AO, not billed in current RA').map(item => {
                    const boqQty = item.woQty;          // from WO / Amendment
                    const cummQty = item.raBoqQty;      // RA billed cumulative (blank = 0)
                    const boqAmt = item.woAmt;
                    const cummAmt = item.raBoqAmt;

                    let qtyStatus = 'na',
                        pctQty = null;
                    if (!isZeroOrEmpty(boqQty) && !isZeroOrEmpty(cummQty)) {
                        if (cummQty > boqQty) {
                            qtyStatus = 'exceed';
                            pctQty = ((cummQty - boqQty) / boqQty) * 100;
                        } else {
                            pctQty = ((boqQty - cummQty) / boqQty) * 100;
                            qtyStatus = pctQty < nearLimit() ? 'near' : 'ok';
                        }
                    } else if (!isZeroOrEmpty(boqQty) && isZeroOrEmpty(cummQty)) {
                        pctQty = 100;
                        qtyStatus = 'ok';
                    }

                    let amtStatus = 'na',
                        pctAmt = null;
                    if (!isZeroOrEmpty(boqAmt) && !isZeroOrEmpty(cummAmt)) {
                        if (cummAmt > boqAmt) {
                            amtStatus = 'exceed';
                            pctAmt = ((cummAmt - boqAmt) / boqAmt) * 100;
                        } else {
                            pctAmt = ((boqAmt - cummAmt) / boqAmt) * 100;
                            amtStatus = pctAmt < nearLimit() ? 'near' : 'ok';
                        }
                    } else if (!isZeroOrEmpty(boqAmt) && isZeroOrEmpty(cummAmt)) {
                        pctAmt = 100;
                        amtStatus = 'ok';
                    }

                    let overallStatus = 'ok';
                    if (qtyStatus === 'exceed' || amtStatus === 'exceed') overallStatus = 'exceed';
                    else if (qtyStatus === 'near' || amtStatus === 'near') overallStatus = 'near';

                    return { si: item.si, desc: item.desc, unit: item.unit, boqQty, cummQty, boqAmt, cummAmt,
                        qtyStatus, amtStatus, overallStatus, pctQty, pctAmt };
                });
            }

            function pctStatusBadge(status) {
                if (status === 'exceed') return '<span class="pct-badge-exceed">🚫 Exceed</span>';
                if (status === 'near') return '<span class="pct-badge-near">⚠️ Near</span>';
                if (status === 'ok') return '<span class="pct-badge-ok">✅ OK</span>';
                return '<span class="pct-badge-na">—</span>';
            }

            function pctValueCell(pct, status) {
                if (status === 'exceed') return '<span class="pct-exceed-text">+' + pct.toFixed(1) + '%</span>';
                if (status === 'near') return '<span class="pct-near-text">' + pct.toFixed(1) + '%</span>';
                if (status === 'ok') return '<span class="pct-less">' + pct.toFixed(1) + '%</span>';
                return '—';
            }

            function pctRowClass(status) {
                if (status === 'exceed') return 'pct-row-exceed';
                if (status === 'near') return 'pct-row-near';
                return '';
            }

            function getFilteredPctRows() {
                let filtered = pctAllRows;
                if (pctFilter === 'exceed') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'exceed');
                } else if (pctFilter === 'near') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'near');
                } else if (pctFilter === 'ok') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'ok');
                } else if (pctFilter === 'mismatch') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'exceed' || r.overallStatus === 'near');
                }
                return filtered;
            }

            function renderPctTableBody(rows, targetEl) {
                const withData = rows.filter(r => r.qtyStatus !== 'na' || r.amtStatus !== 'na');
                if (withData.length === 0) {
                    targetEl.innerHTML =
                        '<tr><td colspan="11" style="text-align:center;padding:24px;color:#94a3b8;">No data available.</td></tr>';
                    return;
                }
                let html = '';
                withData.forEach(r => {
                    html += '<tr class="' + pctRowClass(r.overallStatus) + '">' +
                        '<td class="si">' + escapeHtml(r.si) + '</td>' +
                        '<td class="desc">' + escapeHtml(r.desc) + '</td>' +
                        '<td class="unit">' + escapeHtml(r.unit) + '</td>' +
                        '<td class="num">' + fmt(r.boqQty) + '</td>' +
                        '<td class="num">' + fmt(r.cummQty) + '</td>' +
                        '<td class="num">' + (r.pctQty !== null ? pctValueCell(r.pctQty, r.qtyStatus) : '—') +
                        '</td>' +
                        '<td>' + pctStatusBadge(r.qtyStatus) + '</td>' +
                        '<td class="num">' + (r.boqAmt !== null ? fmtCurrency(r.boqAmt) : '—') + '</td>' +
                        '<td class="num">' + (r.cummAmt !== null ? fmtCurrency(r.cummAmt) : '—') + '</td>' +
                        '<td class="num">' + (r.pctAmt !== null ? pctValueCell(r.pctAmt, r.amtStatus) : '—') +
                        '</td>' +
                        '<td>' + pctStatusBadge(r.amtStatus) + '</td>' +
                        '</tr>';
                });
                targetEl.innerHTML = html;
                pctAllRows = withData;
                applyPctFilter();
            }

            function applyPctFilter() {
                let filtered = pctAllRows;
                if (pctFilter === 'exceed') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'exceed');
                } else if (pctFilter === 'near') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'near');
                } else if (pctFilter === 'ok') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'ok');
                } else if (pctFilter === 'mismatch') {
                    filtered = pctAllRows.filter(r => r.overallStatus === 'exceed' || r.overallStatus === 'near');
                }
                if (filtered.length === 0) {
                    pctTableBodyDash.innerHTML =
                        '<tr><td colspan="11" style="text-align:center;padding:24px;color:#94a3b8;">No items match the filter.</td></tr>';
                } else {
                    let html = '';
                    filtered.forEach(r => {
                        html += '<tr class="' + pctRowClass(r.overallStatus) + '">' +
                            '<td class="si">' + escapeHtml(r.si) + '</td>' +
                            '<td class="desc">' + escapeHtml(r.desc) + '</td>' +
                            '<td class="unit">' + escapeHtml(r.unit) + '</td>' +
                            '<td class="num">' + fmt(r.boqQty) + '</td>' +
                            '<td class="num">' + fmt(r.cummQty) + '</td>' +
                            '<td class="num">' + (r.pctQty !== null ? pctValueCell(r.pctQty, r.qtyStatus) :
                                '—') + '</td>' +
                            '<td>' + pctStatusBadge(r.qtyStatus) + '</td>' +
                            '<td class="num">' + (r.boqAmt !== null ? fmtCurrency(r.boqAmt) : '—') +
                            '</td>' +
                            '<td class="num">' + (r.cummAmt !== null ? fmtCurrency(r.cummAmt) : '—') +
                            '</td>' +
                            '<td class="num">' + (r.pctAmt !== null ? pctValueCell(r.pctAmt, r
                                .amtStatus) : '—') + '</td>' +
                            '<td>' + pctStatusBadge(r.amtStatus) + '</td>' +
                            '</tr>';
                    });
                    pctTableBodyDash.innerHTML = html;
                }
                pctFilterCount.textContent = filtered.length + ' items';
            }

            function updatePctAnalysis() {
                if (!matchedRows.length) {
                    pctSection.classList.add('hidden');
                    return;
                }
                const rows = computePctRows();
                const withData = rows.filter(r => r.qtyStatus !== 'na' || r.amtStatus !== 'na');
                const qtyExceed = withData.filter(r => r.qtyStatus === 'exceed').length;
                const amtExceed = withData.filter(r => r.amtStatus === 'exceed').length;
                const nearCount = withData.filter(r => r.overallStatus === 'near').length;
                const safeCount = withData.filter(r => r.overallStatus === 'ok').length;

                pctSection.classList.remove('hidden');

                pctTotal.textContent = withData.length;
                pctQtyExceed.textContent = qtyExceed;
                pctAmtExceed.textContent = amtExceed;
                pctNearCount.textContent = nearCount;
                pctSafeCount.textContent = safeCount;

                pctAllRows = withData;
                renderPctTableBody(rows, pctTableBodyDash);
                applyPctFilter();
            }

            function getPctRowsData() {
                const rows = computePctRows();
                return rows.filter(r => r.qtyStatus !== 'na' || r.amtStatus !== 'na');
            }

            // PCT Filter buttons
            document.querySelectorAll('.pct-filter-bar .filter-btn').forEach(btn => {
                btn.addEventListener('click', function() {
                    document.querySelectorAll('.pct-filter-bar .filter-btn').forEach(b => b.classList.remove(
                        'active', 'active-all'));
                    this.classList.add('active');
                    pctFilter = this.dataset.filter;
                    applyPctFilter();
                });
            });

            document.getElementById('pctClearFilter').addEventListener('click', function() {
                document.querySelectorAll('.pct-filter-bar .filter-btn').forEach(b => b.classList.remove(
                'active', 'active-all'));
                document.querySelector('.pct-filter-bar .filter-btn[data-filter="all"]').classList.add('active',
                    'active-all');
                pctFilter = 'all';
                applyPctFilter();
            });

            // Print filtered PCT data
            printPctFilteredBtn.addEventListener('click', function() {
                const filtered = getFilteredPctRows();
                if (filtered.length === 0) { alert('No data matches the current filter.'); return; }

                const project = mProject.value.trim() || '—';
                const contractor = mContractor.value.trim() || '—';
                const raNo = mRaNo.value.trim() || '—';
                const billDate = mDate.value ? new Date(mDate.value).toLocaleDateString('en-IN', { dateStyle: 'medium' }) :
                    '—';
                const genDate = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

                let tableRows = '';
                filtered.forEach(r => {
                    const qtyCell = r.pctQty !== null ?
                        (r.qtyStatus === 'exceed' ? `+${r.pctQty.toFixed(1)}%` :
                            r.qtyStatus === 'near' ? `${r.pctQty.toFixed(1)}%` :
                            `${r.pctQty.toFixed(1)}%`) :
                        '—';
                    const amtCell = r.pctAmt !== null ?
                        (r.amtStatus === 'exceed' ? `+${r.pctAmt.toFixed(1)}%` :
                            r.amtStatus === 'near' ? `${r.pctAmt.toFixed(1)}%` :
                            `${r.pctAmt.toFixed(1)}%`) :
                        '—';
                    const qtyBadge = r.qtyStatus === 'exceed' ? '🚫 Exceed' :
                        r.qtyStatus === 'near' ? '⚠️ Near' :
                        r.qtyStatus === 'ok' ? '✅ OK' : '—';
                    const amtBadge = r.amtStatus === 'exceed' ? '🚫 Exceed' :
                        r.amtStatus === 'near' ? '⚠️ Near' :
                        r.amtStatus === 'ok' ? '✅ OK' : '—';
                    tableRows += `<tr>
                                <td style="border:1px solid #ccc;padding:6px 8px;font-family:monospace;">${escapeHtml(r.si)}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;">${escapeHtml(r.desc)}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:center;">${escapeHtml(r.unit)}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${fmt(r.boqQty)}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${fmt(r.cummQty)}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${qtyCell}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:center;">${qtyBadge}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${r.boqAmt!==null?fmtCurrency(r.boqAmt):'—'}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${r.cummAmt!==null?fmtCurrency(r.cummAmt):'—'}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:right;">${amtCell}</td>
                                <td style="border:1px solid #ccc;padding:6px 8px;text-align:center;">${amtBadge}</td>
                            </tr>`;
                });

                const filterLabel = pctFilter === 'all' ? 'All' :
                    pctFilter === 'exceed' ? '🚫 Exceed' :
                    pctFilter === 'near' ? '⚠️ Near' :
                    pctFilter === 'ok' ? '✅ OK' :
                    pctFilter === 'mismatch' ? '🔁 Mismatch' : 'All';

                const printWindow = window.open('', '_blank', 'width=1200,height=800');
                if (!printWindow) { alert('Please allow popups to print.'); return; }

                printWindow.document.write(`
                        <html>
                        <head>
                            <title>BOQ vs Cumulative - Filtered Report</title>
                            <style>
                                body { font-family: 'Inter', Arial, sans-serif; padding: 30px; color: #0B1A33; }
                                h2 { font-size: 20px; margin-bottom: 4px; }
                                .sub { font-size: 13px; color: #45516B; margin-bottom: 6px; }
                                .filter-info { font-size: 13px; color: #2E7D8A; font-weight: 600; margin-bottom: 18px; }
                                .meta-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px 20px; margin-bottom: 18px; font-size: 13px; }
                                .meta-grid .label { font-weight: 600; color: #45516B; }
                                table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
                                th { background: #F2F7FC; padding: 8px 10px; border: 1px solid #B0C4D4; text-align: left; font-weight: 700; font-size: 10px; text-transform: uppercase; color: #3E5A6E; }
                                td { padding: 6px 8px; border: 1px solid #B0C4D4; }
                                .num { text-align: right; font-family: monospace; }
                                .footer { margin-top: 28px; font-size: 11px; color: #7A93A8; text-align: center; border-top: 1px solid #DCE7F0; padding-top: 14px; }
                                .badge-print { display: inline-block; padding: 2px 10px; border-radius: 20px; font-size: 10px; font-weight: 700; }
                                .badge-exceed { background: #FDE8EA; color: #A12D3A; }
                                .badge-near { background: #FDF2E0; color: #A8721E; }
                                .badge-ok { background: #E1F3EB; color: #166B44; }
                                .pct-exceed { color: #C73A4A; font-weight: 700; }
                                .pct-near { color: #D48C2C; font-weight: 700; }
                                .pct-ok { color: #1E8B5C; font-weight: 600; }
                                @media print { body { padding: 15px; } .no-print { display: none; } }
                            </style>
                        </head>
                        <body>
                            <h2>BOQ vs Cumulative Analysis</h2>
                            <div class="sub">Generated: ${genDate}</div>
                            <div class="filter-info">Filter: ${filterLabel} · ${filtered.length} items</div>
                            <div class="meta-grid">
                                <div><span class="label">Project:</span> ${escapeHtml(project)}</div>
                                <div><span class="label">Contractor:</span> ${escapeHtml(contractor)}</div>
                                <div><span class="label">RA Bill No.:</span> ${escapeHtml(raNo)}</div>
                                <div><span class="label">Bill Date:</span> ${escapeHtml(billDate)}</div>
                            </div>
                            <table>
                                <thead><tr>
                                    <th>SI</th><th>Description</th><th>Unit</th><th>BOQ Qty</th><th>Cumm Qty</th>
                                    <th>Qty %</th><th>Qty Status</th><th>BOQ Amt</th><th>Cumm Amt</th>
                                    <th>Amt %</th><th>Amt Status</th>
                                </tr></thead>
                                <tbody>${tableRows}</tbody>
                            </table>
                            <div class="footer">Generated by Abstract Comparator &bull; All data stays in your browser</div>
                            <div class="no-print" style="margin-top:20px;text-align:center;">
                                <button onclick="window.print()" style="padding:8px 24px;background:#2E7D8A;color:#fff;border:none;border-radius:40px;font-weight:600;cursor:pointer;">🖨 Print / Save PDF</button>
                                <button onclick="window.close()" style="padding:8px 24px;background:#F0F5FA;border:1px solid #DCE7F0;border-radius:40px;font-weight:600;cursor:pointer;margin-left:12px;">Close</button>
                            </div>
                            <script>
                                // Auto-print after a small delay
                                setTimeout(function() { window.print(); }, 500);
                            <\/script>
                        </body>
                        </html>
                    `);
                printWindow.document.close();
            });

            downloadPctPdfBtn.addEventListener('click', function() {
                const data = getPctRowsData();
                if (data.length === 0) { alert('No data to export.'); return; }
                let tableHtml = `
                      <html><head><meta charset="UTF-8"><title>BOQ vs Cumulative Analysis</title>
                      <style>body{font-family:'Inter',Arial,sans-serif;padding:30px;background:#fff;color:#0B1A33;}
                      h2{font-size:18px;margin-bottom:6px;}.sub{font-size:13px;color:#45516B;margin-bottom:18px;}
                      table{width:100%;border-collapse:collapse;font-size:12px;}
                      th{background:#F8FAFC;padding:8px 10px;text-align:left;border:1px solid #E2E6ED;font-weight:700;text-transform:uppercase;font-size:10px;color:#45516B;}
                      td{padding:6px 10px;border:1px solid #E2E6ED;}
                      .num{text-align:right;font-family:monospace;}.center{text-align:center;}
                      .badge{display:inline-block;padding:2px 10px;border-radius:20px;font-size:10px;font-weight:700;}
                      .badge-exceed{background:#FDE8EA;color:#8F1123;}.badge-near{background:#FEF7E6;color:#8A5A15;}
                      .badge-ok{background:#E6F7ED;color:#0B6E3E;}.badge-na{background:#F0F4FF;color:#8A93A6;}
                      .pct-exceed{color:#DC3545;font-weight:700;}.pct-near{color:#E8A317;font-weight:700;}
                      .pct-ok{color:#0F9D58;font-weight:600;}
                      .footer{margin-top:30px;font-size:11px;color:#8A93A6;text-align:center;border-top:1px solid #E2E6ED;padding-top:14px;}
                      </style></head><body>
                      <h2>BOQ vs Cumulative Analysis</h2>
                      <div class="sub">Generated: ${new Date().toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})}</div>
                      <table><thead><tr><th>SI</th><th>Description</th><th>Unit</th><th>BOQ Qty</th><th>Cumm Qty</th><th>Qty %</th><th>Qty Status</th><th>BOQ Amt</th><th>Cumm Amt</th><th>Amt %</th><th>Amt Status</th></tr></thead><tbody>
                      `;
                data.forEach(r => {
                    const qtyCell = r.pctQty !== null ?
                        (r.qtyStatus === 'exceed' ? `<span class="pct-exceed">+${r.pctQty.toFixed(1)}%</span>` :
                            r.qtyStatus === 'near' ? `<span class="pct-near">${r.pctQty.toFixed(1)}%</span>` :
                            `<span class="pct-ok">${r.pctQty.toFixed(1)}%</span>`) :
                        '—';
                    const amtCell = r.pctAmt !== null ?
                        (r.amtStatus === 'exceed' ? `<span class="pct-exceed">+${r.pctAmt.toFixed(1)}%</span>` :
                            r.amtStatus === 'near' ? `<span class="pct-near">${r.pctAmt.toFixed(1)}%</span>` :
                            `<span class="pct-ok">${r.pctAmt.toFixed(1)}%</span>`) :
                        '—';
                    const qtyBadge = r.qtyStatus === 'exceed' ?
                        '<span class="badge badge-exceed">🚫 Exceed</span>' :
                        r.qtyStatus === 'near' ? '<span class="badge badge-near">⚠️ Near</span>' :
                        r.qtyStatus === 'ok' ? '<span class="badge badge-ok">✅ OK</span>' :
                        '<span class="badge badge-na">—</span>';
                    const amtBadge = r.amtStatus === 'exceed' ?
                        '<span class="badge badge-exceed">🚫 Exceed</span>' :
                        r.amtStatus === 'near' ? '<span class="badge badge-near">⚠️ Near</span>' :
                        r.amtStatus === 'ok' ? '<span class="badge badge-ok">✅ OK</span>' :
                        '<span class="badge badge-na">—</span>';
                    tableHtml += `<tr><td>${escapeHtml(r.si)}</td><td>${escapeHtml(r.desc)}</td><td class="center">${escapeHtml(r.unit)}</td><td class="num">${fmt(r.boqQty)}</td><td class="num">${fmt(r.cummQty)}</td><td class="num">${qtyCell}</td><td class="center">${qtyBadge}</td><td class="num">${r.boqAmt!==null?fmtCurrency(r.boqAmt):'—'}</td><td class="num">${r.cummAmt!==null?fmtCurrency(r.cummAmt):'—'}</td><td class="num">${amtCell}</td><td class="center">${amtBadge}</td></tr>`;
                });
                tableHtml +=
                    `</tbody></table><div class="footer">Generated by Abstract Comparator &bull; All data stays in your browser</div></body></html>`;
                const win = window.open('', '_blank');
                if (!win) { alert('Please allow popups to download PDF.'); return; }
                win.document.write(tableHtml);
                win.document.close();
                win.print();
            });

            downloadPctExcelBtn.addEventListener('click', function() {
                const data = getPctRowsData();
                if (data.length === 0) { alert('No data to export.'); return; }
                const rows = data.map(r => ({
                    'SI': r.si,
                    'Description': r.desc,
                    'Unit': r.unit,
                    'BOQ Qty': r.boqQty !== null ? r.boqQty : '',
                    'Cumm Qty': r.cummQty !== null ? r.cummQty : '',
                    'Qty %': r.pctQty !== null ? r.pctQty.toFixed(1) + '%' : '',
                    'Qty Status': r.qtyStatus === 'exceed' ? 'Exceed' : r.qtyStatus === 'near' ? 'Near' : r
                        .qtyStatus === 'ok' ? 'OK' : 'N/A',
                    'BOQ Amt': r.boqAmt !== null ? r.boqAmt : '',
                    'Cumm Amt': r.cummAmt !== null ? r.cummAmt : '',
                    'Amt %': r.pctAmt !== null ? r.pctAmt.toFixed(1) + '%' : '',
                    'Amt Status': r.amtStatus === 'exceed' ? 'Exceed' : r.amtStatus === 'near' ? 'Near' : r
                        .amtStatus === 'ok' ? 'OK' : 'N/A'
                }));
                const ws = XLSX.utils.json_to_sheet(rows);
                const wb = XLSX.utils.book_new();
                XLSX.utils.book_append_sheet(wb, ws, 'BOQ_vs_Cumm');
                const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
                const blob = new Blob([wbout], { type: 'application/octet-stream' });
                const link = document.createElement('a');
                link.href = URL.createObjectURL(blob);
                link.download = 'BOQ_vs_Cumulative.xlsx';
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                URL.revokeObjectURL(link.href);
            });

            function buildPctChangeSection() {
                const pctRows = computePctRows();
                const withData = pctRows.filter(r => r.qtyStatus !== 'na' || r.amtStatus !== 'na');
                let bodyHtml = '';
                if (withData.length === 0) {
                    bodyHtml = '<tr><td colspan="11" style="padding:6px 8px;text-align:center;color:#94a3b8;border:1px solid var(--border-dark);">No data available.</td></tr>';
                } else {
                    withData.forEach(r => {
                        bodyHtml += '<tr><td style="font-family:var(--mono);padding:4px 6px;border:1px solid var(--border-dark);">' + escapeHtml(r.si) +
                            '</td><td style="padding:4px 6px;border:1px solid var(--border-dark);">' + escapeHtml(r.desc) + '</td><td style="text-align:center;padding:4px 6px;border:1px solid var(--border-dark);">' +
                            escapeHtml(r.unit) + '</td><td style="text-align:right;font-family:var(--mono);padding:4px 6px;border:1px solid var(--border-dark);">' +
                            fmt(r.boqQty) + '</td><td style="text-align:right;font-family:var(--mono);padding:4px 6px;border:1px solid var(--border-dark);">' +
                            fmt(r.cummQty) + '</td><td style="text-align:right;padding:4px 6px;border:1px solid var(--border-dark);">' + (r.pctQty !== null ?
                                pctValueCell(r.pctQty, r.qtyStatus) : '—') +
                            '</td><td style="text-align:center;padding:4px 6px;border:1px solid var(--border-dark);">' + pctStatusBadge(r.qtyStatus) +
                            '</td><td style="text-align:right;font-family:var(--mono);padding:4px 6px;border:1px solid var(--border-dark);">' + (r.boqAmt !==
                                null ? fmtCurrency(r.boqAmt) : '—') +
                            '</td><td style="text-align:right;font-family:var(--mono);padding:4px 6px;border:1px solid var(--border-dark);">' + (r.cummAmt !==
                                null ? fmtCurrency(r.cummAmt) : '—') +
                            '</td><td style="text-align:right;padding:4px 6px;border:1px solid var(--border-dark);">' + (r.pctAmt !== null ? pctValueCell(r
                                .pctAmt, r.amtStatus) : '—') +
                            '</td><td style="text-align:center;padding:4px 6px;border:1px solid var(--border-dark);">' + pctStatusBadge(r.amtStatus) +
                            '</td></tr>';
                    });
                }
                return '<div class="report-col-right"><div class="report-section-title">BOQ vs Cumulative Analysis</div><p style="font-size:11px;color:var(--text-muted);margin-bottom:8px;line-height:1.4;">BOQ vs Cumulative comparison showing <strong>Quantity</strong> and <strong>Amount</strong>. Cumulative Amount should NOT exceed BOQ Amount. Items exceeding BOQ or within 10% of limit are flagged.</p><table class="report-table"><thead><tr><th style="width:6%;padding:4px 6px;border:1px solid var(--border-dark);">SI</th><th style="width:18%;padding:4px 6px;border:1px solid var(--border-dark);">Description</th><th style="width:5%;padding:4px 6px;border:1px solid var(--border-dark);">Unit</th><th style="width:10%;padding:4px 6px;border:1px solid var(--border-dark);">BOQ Qty</th><th style="width:10%;padding:4px 6px;border:1px solid var(--border-dark);">Cumm Qty</th><th style="width:12%;padding:4px 6px;border:1px solid var(--border-dark);">Qty %</th><th style="width:7%;padding:4px 6px;border:1px solid var(--border-dark);">Qty</th><th style="width:10%;padding:4px 6px;border:1px solid var(--border-dark);">BOQ Amt</th><th style="width:10%;padding:4px 6px;border:1px solid var(--border-dark);">Cumm Amt</th><th style="width:12%;padding:4px 6px;border:1px solid var(--border-dark);">Amt %</th><th style="width:7%;padding:4px 6px;border:1px solid var(--border-dark);">Amt</th></tr></thead><tbody>' +
                    bodyHtml + '</tbody></table></div>';
            }

            function buildReport() {
                const rows = matchedRows;
                const total = rows.length || 0;
                let ok = 0,
                    warn = 0,
                    err = 0,
                    totalDiff = 0;
                rows.forEach(r => {
                    if (r.finalStatus === 'ok') ok++;
                    else if (r.finalStatus === 'warn') warn++;
                    else err++;
                    if (r.diffAmt !== null && !isNaN(r.diffAmt)) totalDiff += r.diffAmt;
                });
                const issues = rows.filter(r => r.finalStatus !== 'ok');
                const genDate = new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
                const project = mProject.value.trim() || '—';
                const contractor = mContractor.value.trim() || '—';
                const raNo = mRaNo.value.trim() || '—';
                const billDate = mDate.value ? new Date(mDate.value).toLocaleDateString('en-IN', { dateStyle: 'medium' }) :
                    '—';

                let issueRowsHtml = '';
                if (issues.length === 0) {
                    issueRowsHtml = '<tr><td colspan="4" style="padding:6px 8px;border:1px solid var(--border-dark);text-align:center;color:#94a3b8;">No discrepancies found.</td></tr>';
                } else {
                    issues.forEach(r => {
                        const reasonHtml = buildIssueReasons(r).map(t => escapeHtml(t)).join('<br>');
                        issueRowsHtml += '<tr><td style="padding:4px 6px;border:1px solid var(--border-dark);">' + escapeHtml(r.si) + '</td><td style="padding:4px 6px;border:1px solid var(--border-dark);">' + escapeHtml(r.desc) +
                            '</td><td style="padding:4px 6px;border:1px solid var(--border-dark);">' + reasonHtml + '</td><td style="padding:4px 6px;border:1px solid var(--border-dark);">' + (r.finalStatus === 'error' ?
                                'Error' : 'Warning') + '</td></tr>';
                    });
                }

                reportSheet.innerHTML = `
                      <div class="report-letterhead"><div><h2>RA Bill Reconciliation Report</h2><div class="rl-sub">Work Order / AO vs Current RA Bill</div></div><div class="rl-right">Generated: ${genDate}</div></div>
                      <div class="report-meta-grid"><div class="rm-item"><div class="rm-label">Project</div><div class="rm-val">${escapeHtml(project)}</div></div><div class="rm-item"><div class="rm-label">Contractor</div><div class="rm-val">${escapeHtml(contractor)}</div></div><div class="rm-item"><div class="rm-label">RA Bill No.</div><div class="rm-val">${escapeHtml(raNo)}</div></div><div class="rm-item"><div class="rm-label">Bill Date</div><div class="rm-val">${billDate}</div></div></div>
                      <div class="report-kpi-strip"><div class="rk"><div class="rk-label">Items</div><div class="rk-val">${total}</div></div><div class="rk"><div class="rk-label">OK</div><div class="rk-val" style="color:var(--success)">${ok}</div></div><div class="rk"><div class="rk-label">Warnings</div><div class="rk-val" style="color:var(--warning)">${warn}</div></div><div class="rk"><div class="rk-label">Errors</div><div class="rk-val" style="color:var(--danger)">${err}</div></div><div class="rk"><div class="rk-label">Tolerance</div><div class="rk-val" style="font-size:13px">${(TOL_WARN*100).toFixed(1)}% / ${(TOL_ERR*100).toFixed(1)}%</div></div><div class="rk"><div class="rk-label">Net Diff</div><div class="rk-val" style="font-size:14px;color:${totalDiff>0?'var(--success)':totalDiff<0?'var(--danger)':'var(--text-primary)'}">${fmtCurrency(totalDiff)}</div></div></div>
                      <div class="report-two-col"><div class="report-col-left"><div class="report-section-title">Flagged Items (${issues.length})</div><table class="report-table"><thead><tr><th style="width:8%;padding:4px 6px;border:1px solid var(--border-dark);">SI</th><th style="width:32%;padding:4px 6px;border:1px solid var(--border-dark);">Description</th><th style="width:42%;padding:4px 6px;border:1px solid var(--border-dark);">Reason</th><th style="width:18%;padding:4px 6px;border:1px solid var(--border-dark);">Status</th></tr></thead><tbody>${issueRowsHtml}</tbody></table></div>${buildPctChangeSection()}</div>
                      <div class="report-section-title">Certification</div><p style="font-size:11px;color:var(--text-secondary);max-width:720px;margin-bottom:4px;">This report reconciles the billed quantities, rates and amounts in the current RA bill against the sanctioned Work Order / Amendment. Items outside the configured tolerance are listed above.</p>
                      <div class="report-signoff"><div class="sig-block"><div class="sig-role">Prepared by</div>Site Engineer / QS</div><div class="sig-block"><div class="sig-role">Checked by</div>Executive Engineer</div><div class="sig-block"><div class="sig-role">Approved by</div>Competent Authority</div></div>
                      <div class="report-footer-note">Generated by Abstract Comparator. Verify against original records.</div>
                    `;
            }

            // File upload
            function applyParsed(parsed, file, type, info) {
                info = info || { engine: 'browser', warnings: [] };
                const isPdf = /\.pdf$/i.test(file.name);
                const dupCount = countDuplicateKeys(parsed);
                const dupNote = dupCount > 0 ? ' — ⚠️ ' + dupCount + ' duplicates' : '';
                const engineNote = info.engine === 'python' ?
                    ' — 🐍 Python' :
                    (isPdf ? ' — browser parser, please verify values' : '');
                const warns = info.warnings || [];
                let warnHtml = '';
                if (warns.length) {
                    warnHtml = '<details style="margin-top:8px;text-align:left;" onclick="event.stopPropagation()">' +
                        '<summary style="cursor:pointer;color:#92400e;">⚠️ ' + warns.length +
                        ' arithmetic check' + (warns.length > 1 ? 's' : '') + ' failed in this file</summary>' +
                        '<ul style="margin:6px 0 0 18px;padding:0;font-weight:400;">' +
                        warns.slice(0, 30).map(w => '<li>' + escapeHtml(w) + '</li>').join('') +
                        (warns.length > 30 ? '<li>…and ' + (warns.length - 30) + ' more</li>' : '') +
                        '</ul></details>';
                }
                const html = '<span class="status-icon">✅</span> ' + escapeHtml(file.name) +
                    ' (' + parsed.length + ' items)' + engineNote + dupNote + (parsed.filter(p => p.amended).length ? ' — ✏️ ' + parsed.filter(p => p.amended).length + ' amended values used' : '') + warnHtml;
                if (type === 'wo') {
                    woItems = parsed;
                    woStatus.innerHTML = html;
                    woStatus.className = 'card-status loaded';
                } else {
                    raItems = parsed;
                    raStatus.innerHTML = html;
                    raStatus.className = 'card-status loaded';
                }
                render();
                document.dispatchEvent(new CustomEvent('abstract:loaded', { detail: { type: type, file: file } }));
                if (woItems.length && raItems.length) {
                    toast('Both files loaded — ' + matchedRows.length + ' items compared' +
                        (warns.length ? ' · ' + warns.length + ' file check(s) failed' : ''));
                    setView('overview');
                } else if (warns.length) {
                    toast(warns.length + ' arithmetic check(s) failed in ' + file.name);
                }
            }

            function showFileError(err, type) {
                const statusEl = type === 'wo' ? woStatus : raStatus;
                statusEl.innerHTML = '<span class="status-icon">❌</span> ' + escapeHtml(err.message);
                statusEl.className = 'card-status error';
            }

            // Python backend (accurate). Returns null when it is not reachable.
            async function parseViaBackend(file) {
                if (location.protocol !== 'http:' && location.protocol !== 'https:') return null;
                const fd = new FormData();
                fd.append('file', file);
                let res;
                try { res = await fetch('/api/parse', { method: 'POST', body: fd }); } catch (e) { return null; }
                if (res.status === 404 || res.status === 405) return null; // plain static server, no backend
                let data;
                try { data = await res.json(); } catch (e) { return null; }
                if (!res.ok) throw new Error(data.error || ('Server error ' + res.status));
                return data;
            }

            // Fallback parsers that run inside the browser
            function parseInBrowser(file) {
                if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
                    return window.PDFAbstract.parse(file);
                }
                return new Promise((resolve, reject) => {
                    const reader = new FileReader();
                    reader.onerror = () => reject(new Error('Could not read file'));
                    reader.onload = function(e) {
                        try {
                            const workbook = XLSX.read(new Uint8Array(e.target.result), { type: 'array' });
                            const worksheet = getAbstractSheet(workbook);
                            if (!worksheet) throw new Error('No Abstract sheet found');
                            const parsed = parseAbstract(worksheet);
                            if (parsed.length === 0) throw new Error('No valid line items detected');
                            resolve(parsed);
                        } catch (err) { reject(err); }
                    };
                    reader.readAsArrayBuffer(file);
                });
            }

            function handleFile(file, type) {
                if (!file) return;
                const statusEl = type === 'wo' ? woStatus : raStatus;
                statusEl.innerHTML = '<span class="status-icon">⏳</span> Reading file…';
                statusEl.className = 'card-status';
                parseViaBackend(file)
                    .then(res => {
                        if (res) return applyParsed(res.items, file, type, { engine: 'python', warnings: res.warnings });
                        return parseInBrowser(file).then(parsed =>
                            applyParsed(parsed, file, type, { engine: 'browser', warnings: [] }));
                    })
                    .catch(err => showFileError(err, type));
            }

            function setupUpload(box, input, status, type) {
                box.addEventListener('click', () => input.click());
                box.addEventListener('dragover', (e) => { e.preventDefault();
                    box.classList.add('dragover'); });
                box.addEventListener('dragleave', () => box.classList.remove('dragover'));
                box.addEventListener('drop', (e) => {
                    e.preventDefault();
                    box.classList.remove('dragover');
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                        input.files = e.dataTransfer.files;
                        handleFile(e.dataTransfer.files[0], type);
                    }
                });
                input.addEventListener('change', () => {
                    if (input.files && input.files.length > 0) handleFile(input.files[0], type);
                    input.value = '';
                });
            }

            setupUpload(woBox, woInput, woStatus, 'wo');
            setupUpload(raBox, raInput, raStatus, 'ra');

            searchInput.addEventListener('input', applyFilterAndRender);
            resetBtn.addEventListener('click', () => { searchInput.value = ''; applyFilterAndRender(); });

            mDate.valueAsDate = new Date();
            render();
        })();
