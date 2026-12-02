/* =========================================================
   pdf-parser.js
   Reads a text-based PDF (WO/AO abstract or RA bill) and returns
   line items in the same shape as the Excel parser in app.js.
   Exposed as: window.PDFAbstract.parse(file) -> Promise<items[]>
   Needs pdf.js (loaded in index.html). Scanned/image-only PDFs
   have no text layer, so they cannot be read (OCR is not included).
   ========================================================= */
(function() {
    'use strict';

    const WORKER_SRC = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

    // Column order of the Abstract sheet (same as the Excel layout)
    const NUM_FIELDS = ['boqQty', 'rate', 'boqAmt', 'prevQty', 'thisQty', 'cummQty', 'prevAmt', 'thisAmt', 'cummAmt'];

    const SI_RE = /^[A-Za-z]{0,3}[-.]?\d+(?:\.\d+)*[A-Za-z]?\.?$/;
    const NUM_RE = /^\(?-?[\d,]+(?:\.\d+)?\)?$/;
    const UNIT_RE = /^[A-Za-z][A-Za-z.\/²³0-9]{0,7}$/;

    function clean(v) { return (v === undefined || v === null) ? '' : String(v).trim(); }

    function toNum(s) {
        const t = clean(s).replace(/[,₹\s]/g, '');
        if (!t) return NaN;
        const neg = /^\(.*\)$/.test(t);
        const n = parseFloat(t.replace(/[()]/g, ''));
        return isNaN(n) ? NaN : (neg ? -Math.abs(n) : n);
    }

    function isNumCell(s) {
        const t = clean(s).replace(/[₹\s]/g, '');
        return t !== '' && NUM_RE.test(t) && !isNaN(toNum(t));
    }

    // Group pdf.js text items into visual rows, then into cells
    function pageToRows(textContent) {
        const items = textContent.items
            .filter(it => clean(it.str) !== '')
            .map(it => ({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width || 0 }));

        items.sort((a, b) => (b.y - a.y) || (a.x - b.x));

        const lines = [];
        items.forEach(it => {
            const last = lines[lines.length - 1];
            if (last && Math.abs(last.y - it.y) <= 3) last.items.push(it);
            else lines.push({ y: it.y, items: [it] });
        });

        return lines.map(line => {
            line.items.sort((a, b) => a.x - b.x);
            const cells = [];
            let cur = null;
            line.items.forEach(it => {
                if (cur && (it.x - cur.end) < 4) {
                    cur.text += (it.x - cur.end > 1 ? ' ' : '') + it.str;
                    cur.end = it.x + it.w;
                } else {
                    cur = { text: it.str, start: it.x, end: it.x + it.w };
                    cells.push(cur);
                }
            });
            return cells.map(c => c.text.trim()).filter(Boolean);
        }).filter(r => r.length > 0);
    }

    function rowToItem(cells) {
        if (cells.length < 2 || !SI_RE.test(cells[0])) return null;

        // trailing numeric cells
        let end = cells.length;
        const nums = [];
        while (end > 1 && isNumCell(cells[end - 1])) {
            nums.unshift(toNum(cells[end - 1]));
            end--;
        }
        if (nums.length === 0) return null;

        let mid = cells.slice(1, end);
        let unit = '';
        if (mid.length > 1 && UNIT_RE.test(mid[mid.length - 1])) unit = mid.pop();
        const desc = mid.join(' ').trim();

        const item = {
            si: cells[0].replace(/\.$/, ''),
            desc: desc || cells[0],
            unit: unit || '-',
            boqQty: null, rate: null, boqAmt: null, prevQty: null, thisQty: null,
            cummQty: null, prevAmt: null, thisAmt: null, cummAmt: null,
            remarks: ''
        };
        // map numbers in sheet order; if fewer than 9, fill from the start
        nums.slice(0, NUM_FIELDS.length).forEach((n, i) => { item[NUM_FIELDS[i]] = n; });
        return item;
    }

    function isContinuation(cells) {
        // description wrapped onto the next line: no SI, no numbers
        return cells.length > 0 && !SI_RE.test(cells[0]) && !cells.some(isNumCell);
    }

    async function parse(file) {
        if (!window.pdfjsLib) throw new Error('PDF reader not loaded (check internet connection)');
        window.pdfjsLib.GlobalWorkerOptions.workerSrc = WORKER_SRC;

        const buf = await file.arrayBuffer();
        const pdf = await window.pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;

        let totalChars = 0;
        const items = [];
        let lastItem = null;

        for (let p = 1; p <= pdf.numPages; p++) {
            const page = await pdf.getPage(p);
            const tc = await page.getTextContent();
            totalChars += tc.items.reduce((s, it) => s + clean(it.str).length, 0);

            pageToRows(tc).forEach(cells => {
                const item = rowToItem(cells);
                if (item) {
                    items.push(item);
                    lastItem = item;
                } else if (lastItem && isContinuation(cells)) {
                    const extra = cells.join(' ');
                    // ignore page headers/footers like "Page 2 of 5"
                    if (!/^page\s+\d+/i.test(extra) && extra.length < 200) lastItem.desc += ' ' + extra;
                }
            });
        }

        if (totalChars < 20) {
            throw new Error('Scanned PDF (no text found) — please upload the Excel abstract instead');
        }
        if (items.length === 0) {
            throw new Error('No line items found in PDF — table layout not recognised');
        }
        return items;
    }

    window.PDFAbstract = { parse };
})();
