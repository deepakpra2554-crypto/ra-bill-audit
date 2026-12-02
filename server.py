"""
RA Bill Audit - Python backend
==============================
Parses WO/AO and RA bill files (Excel or PDF) into line items and runs
arithmetic cross-checks, so the numbers that reach the comparison screen
are as accurate as possible.

Run:   python server.py          (then open http://127.0.0.1:8000)
Needs: pip install -r requirements.txt
In local use files are processed on this machine; public deployments process uploads on the configured server.
"""
import io
import os
import re
import threading
import webbrowser
from decimal import Decimal, InvalidOperation

from flask import Flask, jsonify, request, send_from_directory

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
STATIC_FILES = {'index.html', 'style.css', 'app.js', 'pdf-parser.js', 'agreement.js', 'contract.js', 'contract-core.js', 'settings.js', 'settings-ui.js', 'validate.js', 'firebase-config.js'}

app = Flask(__name__, static_folder=None)
# All limits can be changed with environment variables (no values are fixed in the checks below)
def _env(name, default, cast=float):
    try:
        return cast(os.environ.get(name, default))
    except ValueError:
        return cast(default)


MAX_UPLOAD_MB = _env('RA_MAX_UPLOAD_MB', 50)                 # largest WO / RA file accepted
TOL_ARITH_PCT = _env('RA_TOL_ARITH_PCT', 0.5)                # Qty x Rate vs Amount tolerance (%)
TOL_ARITH_MIN = _env('RA_TOL_ARITH_MIN', 1.0)                # ...but never stricter than this many rupees
TOL_SUM_QTY = _env('RA_TOL_SUM_QTY', 0.01)                   # Prev + This vs Cumm quantity tolerance
TOL_SUM_AMT = _env('RA_TOL_SUM_AMT', 1.0)                    # Prev + This vs Cumm amount tolerance (rupees)
MAX_WARNINGS = _env('RA_MAX_WARNINGS', 100, int)             # warnings returned per file
app.config['MAX_CONTENT_LENGTH'] = int(MAX_UPLOAD_MB * 1024 * 1024)

NUM_FIELDS = ['boqQty', 'rate', 'boqAmt', 'prevQty', 'thisQty', 'cummQty', 'prevAmt', 'thisAmt', 'cummAmt']
POSITIONAL = {'si': 0, 'desc': 1, 'unit': 2, 'boqQty': 3, 'rate': 4, 'boqAmt': 5,
              'prevQty': 6, 'thisQty': 7, 'cummQty': 8, 'prevAmt': 9, 'thisAmt': 10, 'cummAmt': 11}

SI_NAMES = {'si no', 'si', 's no', 'sno', 'sl no', 'sr no', 'sl', 'item no', 'item'}
SI_RE = re.compile(r'^[A-Za-z]{0,3}[-.]?\d+(?:\.\d+)*[A-Za-z]?\.?$')
UNIT_RE = re.compile(r'^[A-Za-z][A-Za-z.\/²³0-9]{0,7}$')
TOTAL_WORDS = {'total', 'sub total', 'subtotal', 'grand total'}


class ParseError(Exception):
    pass


# ----------------------------------------------------------------- helpers
def clean(v):
    if v is None:
        return ''
    return re.sub(r'\s+', ' ', str(v).replace('\n', ' ')).strip()


def norm(v):
    return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]', ' ', clean(v).lower())).strip()


def to_num(v):
    """Number from a cell, using Decimal so values like 1,80,000.50 stay exact."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = clean(v)
    if not s:
        return None
    neg = s.startswith('(') and s.endswith(')')
    s = re.sub(r'[,₹%\s()]|Rs\.?', '', s)
    if not s or s in ('-', '--', '.'):
        return None
    try:
        d = Decimal(s)
    except InvalidOperation:
        return None
    return float(-abs(d) if neg else d)


def is_num_cell(v):
    s = clean(v)
    return bool(s) and bool(re.fullmatch(r'\(?-?[\d,]+(?:\.\d+)?\)?', s.replace('₹', '').replace(' ', ''))) \
        and to_num(s) is not None


def new_item(si, desc, unit):
    item = {'si': si, 'desc': desc or si, 'unit': unit or '-', 'remarks': ''}
    for f in NUM_FIELDS:
        item[f] = None
    return item


# ----------------------------------------------------------- column mapping
def map_header(header):
    """Map logical fields to column indexes from header cell texts."""
    m = {}
    for c, cell in enumerate(header):
        t = norm(cell)
        if not t:
            continue
        has_amt = 'amount' in t or 'amt' in t.split()
        if t in SI_NAMES:
            m.setdefault('si', c)
        elif t in ('description', 'desc', 'item description', 'description of work', 'description of item', 'particulars'):
            m.setdefault('desc', c)
        elif t in ('unit', 'units', 'uom'):
            m.setdefault('unit', c)
        elif 'prev' in t or 'upto last' in t:
            m.setdefault('prevAmt' if has_amt else 'prevQty', c)
        elif 'this' in t or 'present' in t or 'current' in t:
            m.setdefault('thisAmt' if has_amt else 'thisQty', c)
        elif 'cumm' in t or 'cumul' in t or 'upto date' in t or 'to date' in t:
            m.setdefault('cummAmt' if has_amt else 'cummQty', c)
        elif t in ('quantity', 'qty', 'boq qty', 'boq quantity', 'wo qty'):
            m.setdefault('boqQty', c)
        elif t in ('rate', 'rate rs', 'unit rate', 'rate rs '):
            m.setdefault('rate', c)
        elif has_amt:
            m.setdefault('boqAmt', c)
    # positional fallback for anything not found
    used = set(m.values())
    for field, pos in POSITIONAL.items():
        if field not in m and pos < len(header) and pos not in used:
            m[field] = pos
            used.add(pos)
    return m


def find_header(rows, limit=30):
    """Index of the header row, or -1."""
    for i, row in enumerate(rows[:limit]):
        cells = [norm(c) for c in row]
        if any(c in SI_NAMES - {'item'} for c in cells):
            return i
    for i, row in enumerate(rows[:limit]):
        joined = ' '.join(norm(c) for c in row)
        if 'description' in joined and 'unit' in joined:
            return i
    return -1


def combine_header(rows, h):
    """Merge a two-line header (e.g. 'Prev. Bill' over 'Qty | Amount') into one list."""
    top = [clean(c) for c in rows[h]]
    if h + 1 < len(rows):
        sub = [clean(c) for c in rows[h + 1]]
        looks_like_sub = (
            any(sub) and not any(is_num_cell(c) for c in sub)
            and not SI_RE.match(sub[0] or 'x')
            and any(norm(c) in ('qty', 'quantity', 'amount', 'amt', 'rate', 'unit') for c in sub)
        )
        if looks_like_sub:
            merged, last = [], ''
            for c in range(max(len(top), len(sub))):
                t = top[c] if c < len(top) else ''
                s = sub[c] if c < len(sub) else ''
                if t:
                    last = t
                elif s:
                    t = last
                merged.append((t + ' ' + s).strip())
            return merged, h + 2
    return top, h + 1


# ------------------------------------------------------------ rows -> items
def rows_to_items(rows, mapping, strict_si=False):
    items = []
    last = None
    width = max((len(r) for r in rows), default=0)

    def cell(row, key):
        idx = mapping.get(key)
        return row[idx] if idx is not None and idx < len(row) else None

    for row in rows:
        row = list(row) + [None] * (width - len(row))
        si = clean(cell(row, 'si'))
        desc = clean(cell(row, 'desc'))
        nums = {f: to_num(cell(row, f)) for f in NUM_FIELDS}
        has_num = any(v is not None for v in nums.values())

        if not si:
            # wrapped description line of the previous item
            if last is not None and desc and not has_num:
                last['desc'] += ' ' + desc
            continue
        if si.lower() in TOTAL_WORDS:
            last = None
            continue
        if strict_si and not SI_RE.match(si):
            continue
        if not has_num:
            continue
        item = new_item(si.rstrip('.') if SI_RE.match(si) else si, desc, clean(cell(row, 'unit')))
        for f in NUM_FIELDS:
            item[f] = nums[f]
        items.append(item)
        last = item
    return items


def positional_item(cells):
    """Words-only fallback: SI, description..., unit, then trailing numbers."""
    if len(cells) < 2 or not SI_RE.match(cells[0]):
        return None
    end, nums = len(cells), []
    while end > 1 and is_num_cell(cells[end - 1]):
        nums.insert(0, to_num(cells[end - 1]))
        end -= 1
    if not nums:
        return None
    mid = cells[1:end]
    unit = ''
    if len(mid) > 1 and UNIT_RE.match(mid[-1]):
        unit = mid.pop()
    item = new_item(cells[0].rstrip('.'), ' '.join(mid).strip(), unit)
    for f, n in zip(NUM_FIELDS, nums):
        item[f] = n
    return item


# ------------------------------------------------------------------- Excel
def sheet_rows_xlsx(data):
    import openpyxl
    wb = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    names = wb.sheetnames
    name = next((n for n in names if 'abstract' in n.lower()), names[0] if names else None)
    if name is None:
        raise ParseError('Workbook has no sheets')
    return name, [list(r) for r in wb[name].iter_rows(values_only=True)]


def sheet_rows_xls(data):
    import xlrd
    wb = xlrd.open_workbook(file_contents=data)
    names = wb.sheet_names()
    name = next((n for n in names if 'abstract' in n.lower()), names[0] if names else None)
    if name is None:
        raise ParseError('Workbook has no sheets')
    sh = wb.sheet_by_name(name)
    return name, [sh.row_values(r) for r in range(sh.nrows)]


# ---- Reference rule (identical to the browser parseAbstract) -------------
REF_SI_HEADERS = {'SI No', 'S.No', 'SI NO', 'Sl No'}
REF_SKIP_SI = {'Total', 'TOTAL', 'Sub Total'}


def js_str(v):
    """String(v).trim() like JavaScript (1.0 -> '1')."""
    if v is None:
        return ''
    if isinstance(v, bool):
        return 'true' if v else 'false'
    if isinstance(v, float) and v.is_integer():
        return str(int(v))
    return str(v).strip()


def js_num(v):
    """Same as the browser parseNum: None when NaN."""
    if v is None or v == '' or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, str):
        t = re.sub(r'[,₹\s%]', '', v).strip()
        m = re.match(r'^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?', t)
        return float(m.group(0)) if m else None
    return None


def ref_parse_rows_legacy(rows):
    """Exact port of the browser parseAbstract (one header row, SI required, no description merging)."""
    if not rows or len(rows) < 5:
        return []
    hi = -1
    for i in range(min(len(rows), 30)):
        if any(js_str(c) in REF_SI_HEADERS for c in rows[i]):
            hi = i
            break
    if hi == -1:
        for i in range(min(len(rows), 30)):
            t = ' '.join(js_str(c) for c in rows[i]).lower()
            if 'description' in t and 'unit' in t:
                hi = i
                break
    if hi == -1:
        return []
    header = rows[hi]
    keys = ['si', 'desc', 'unit', 'boqQty', 'rate', 'boqAmt', 'prevQty', 'thisQty', 'cummQty', 'prevAmt', 'thisAmt', 'cummAmt']
    labels = {
        'si': ('si no', 's.no', 'sl no'), 'desc': ('description', 'desc', 'item'), 'unit': ('unit', 'units'),
        'boqQty': ('quantity', 'qty'), 'rate': ('rate', 'rate (rs.)'), 'boqAmt': ('amount', 'amount (rs.)'),
        'prevQty': ('prev. bill', 'prev bill', 'prev qty'), 'thisQty': ('this bill', 'this bill qty'),
        'cummQty': ('cumm.', 'cumulative', 'cumm qty'), 'prevAmt': ('prev. bill amount', 'prev bill amt'),
        'thisAmt': ('this bill amount', 'this bill amt'), 'cummAmt': ('cumm. amount', 'cumulative amount', 'cumm amt'),
        'remarks': ('remarks',)}
    m = {k: -1 for k in keys + ['remarks']}
    for c, cell in enumerate(header):
        val = js_str(cell).lower()
        for k, names in labels.items():   # same priority order as the if/else chain
            if val in names:
                m[k] = c
                break
    n = len(header)
    for pos, k in enumerate(keys):
        if m[k] == -1 and n > pos:
            m[k] = pos

    def g(row, k):
        i = m[k]
        return row[i] if 0 <= i < len(row) else None

    items = []
    for row in rows[hi + 1:]:
        if not row:
            continue
        si = js_str(g(row, 'si'))
        if not si or si in REF_SKIP_SI:
            continue
        desc = js_str(g(row, 'desc')) if m['desc'] != -1 else ''
        unit = js_str(g(row, 'unit')) if m['unit'] != -1 else ''
        nums = {k: js_num(g(row, k)) for k in keys[3:]}
        if all(v is None for v in nums.values()):
            continue
        item = {'si': si, 'desc': desc or si, 'unit': unit or '-',
                'remarks': js_str(g(row, 'remarks')) if m['remarks'] != -1 else ''}
        item.update(nums)
        items.append(item)
    return items



HV = re.compile(r'^(si\.? ?no\.?|s\.? ?no\.?|sl\.? ?no\.?|sr\.? ?no\.?|item no\.?|description( of (work|item))?|particulars|units?|uom|quantity|qty|rate( \(rs\.?\))?|amount( \(rs\.?\))?|amt|part rate|prev\.?( bill)?( amount| amt| qty)?|this( bill)?( amount| amt| qty)?|cumm?\.?( amount| amt| qty)?|cumulative( amount| qty)?|diff?erence|diffrence|remarks?|as per boq|boq|amendment[\w\- ]*|billed (quantity|qty|amount|amt)|bill (quantity|amount))$')
GV = re.compile(r'^(as per boq|boq|amendment[\w\- ]*|billed (quantity|qty|amount|amt)|bill (quantity|amount))$')


def hn(v):
    return re.sub(r':+$', '', re.sub(r'\s+', ' ', js_str(v).lower())).strip()


def all_vocab(r):
    c = [hn(x) for x in (r or []) if hn(x)]
    return len(c) > 0 and all(HV.match(x) for x in c)


def classify_col(sub, grp):
    if not sub:
        return None
    if re.match(r'^(si|s\.?|sl\.?|sr\.?|item) ?no\.?$', sub):
        return 'si'
    if re.match(r'^(description|particulars)', sub):
        return 'desc'
    if re.match(r'^remark', sub):
        return 'remarks'
    if re.match(r'^(unit|units|uom)$', sub):
        return 'unit'
    if 'diff' in sub:
        return None
    am = 'amend' in grp
    is_amt = ('bill' in grp and re.search(r'amount|amt', grp)) or re.search(r'amount|amt', sub)
    if 'part rate' in sub:
        return 'partRate'
    if sub.startswith('prev'):
        return 'prevAmt' if is_amt else 'prevQty'
    if sub.startswith('this'):
        return 'thisAmt' if is_amt else 'thisQty'
    if re.match(r'^(cumm|cumulative)', sub):
        return 'cummAmt' if is_amt else 'cummQty'
    if sub.startswith('rate'):
        return 'amRate' if am else 'rate'
    if re.match(r'^(quantity|qty)', sub):
        return 'amQty' if am else 'boqQty'
    if re.match(r'^(amount|amt)', sub):
        return 'amAmt' if am else 'boqAmt'
    return None


def block_parse_rows(rows):
    """Header-block parser (2-3 row headers, amendment-else-BOQ). Mirrors parseAbstractBlock in app.js."""
    if not rows or len(rows) < 5:
        return []
    seed = -1
    for i in range(min(len(rows), 40)):
        cells = [hn(x) for x in (rows[i] or []) if hn(x)]
        if cells and all(HV.match(c) for c in cells) and any(re.match(r'^(description|particulars)', c) for c in cells):
            seed = i
            break
    if seed == -1:
        return []
    top = bot = seed
    while top > 0 and seed - top < 3 and all_vocab(rows[top - 1]):
        top -= 1
    while bot + 1 < len(rows) and bot - seed < 3 and all_vocab(rows[bot + 1]):
        bot += 1
    width = max(len(rows[r] or []) for r in range(top, bot + 1))
    grp = [''] * width
    subs = [[] for _ in range(width)]
    for r in range(top, bot + 1):
        row = rows[r] or []
        cur = ''
        for c in range(width):
            t = hn(row[c]) if c < len(row) else ''
            if t:
                if GV.match(t):
                    cur = t
                    if not grp[c]:
                        grp[c] = t
                else:
                    cur = ''
                    subs[c].append(t)
            elif cur and not grp[c]:
                grp[c] = cur
    m = {}
    for c in range(width):
        k = classify_col(' '.join(subs[c]), grp[c])
        if k and k not in m:
            m[k] = c
    if 'desc' not in m:
        return []

    def g(row, k):
        i = m.get(k)
        return js_num(row[i]) if i is not None and i < len(row) else None

    items = []
    for r in range(bot + 1, len(rows)):
        row = rows[r]
        if not row:
            continue
        si = ''
        desc = js_str(row[m['desc']]) if m['desc'] < len(row) else ''
        unit_raw = js_str(row[m['unit']]) if 'unit' in m and m['unit'] < len(row) else ''
        if 'si' in m:
            si = js_str(row[m['si']]) if m['si'] < len(row) else ''
            if si in REF_SKIP_SI:
                continue
        # sub-total rows have no unit; lump-sum rows (unit LS) are real items even when SI is blank
        if re.match(r'^(grand |sub )?total\b', desc, re.I) and (not unit_raw or unit_raw == '-'):
            continue
        if not si:
            if not desc or not unit_raw:
                continue
            si = 'r%d' % (r + 1)
        q, rt, a = g(row, 'boqQty'), g(row, 'rate'), g(row, 'boqAmt')
        amq, ama, amr = g(row, 'amQty'), g(row, 'amAmt'), g(row, 'amRate')
        amended = False
        if amq is not None:
            q, amended = amq, True
        if amr is not None:
            rt, amended = amr, True
        if ama is not None:
            a, amended = ama, True
        vals = {'boqQty': q, 'rate': rt, 'boqAmt': a, 'prevQty': g(row, 'prevQty'), 'thisQty': g(row, 'thisQty'),
                'cummQty': g(row, 'cummQty'), 'prevAmt': g(row, 'prevAmt'), 'thisAmt': g(row, 'thisAmt'), 'cummAmt': g(row, 'cummAmt')}
        if all(v is None for v in vals.values()):
            continue
        for k in ('prevQty', 'thisQty', 'cummQty', 'prevAmt', 'thisAmt', 'cummAmt'):   # blank billed value -> 0
            if k in m and vals[k] is None:
                vals[k] = 0.0
        unit = unit_raw
        item = {'si': si, 'desc': desc or si, 'unit': unit or '-', 'partRate': g(row, 'partRate'), 'amended': amended,
                'remarks': js_str(row[m['remarks']]) if 'remarks' in m and m['remarks'] < len(row) else ''}
        item.update(vals)
        items.append(item)
    return items


def ref_parse_rows(rows):
    res = block_parse_rows(rows)
    return res if res else ref_parse_rows_legacy(rows)


def parse_excel(data, filename):
    name, rows = sheet_rows_xls(data) if filename.lower().endswith('.xls') else sheet_rows_xlsx(data)
    ref = ref_parse_rows(rows)           # same rule as the original page
    if ref:
        return ref, {'engine': 'python', 'source': 'excel', 'sheet': name, 'rule': 'reference'}
    h = find_header(rows)
    if h == -1:
        raise ParseError('Header row (SI No / Description / Unit) not found in sheet "%s"' % name)
    header, start = combine_header(rows, h)
    items = rows_to_items(rows[start:], map_header(header))
    if not items:
        raise ParseError('No valid line items detected in sheet "%s"' % name)
    return items, {'engine': 'python', 'source': 'excel', 'sheet': name}


# --------------------------------------------------------------------- PDF
def words_to_rows(page):
    words = page.extract_words(keep_blank_chars=False, use_text_flow=False)
    words.sort(key=lambda w: (round(w['top']), w['x0']))
    lines = []
    for w in words:
        if lines and abs(lines[-1][0] - w['top']) <= 3:
            lines[-1][1].append(w)
        else:
            lines.append([w['top'], [w]])
    rows = []
    for _, ws in lines:
        ws.sort(key=lambda w: w['x0'])
        cells, cur = [], None
        for w in ws:
            if cur and w['x0'] - cur['x1'] < 5:
                cur['text'] += ' ' + w['text']
                cur['x1'] = w['x1']
            else:
                cur = {'text': w['text'], 'x1': w['x1']}
                cells.append(cur)
        rows.append([c['text'] for c in cells])
    return rows


def parse_pdf(data):
    import pdfplumber
    items, total_chars, used_tables = [], 0, False
    mapping = None
    pages = 0
    with pdfplumber.open(io.BytesIO(data)) as pdf:
        pages = len(pdf.pages)
        for page in pdf.pages:
            total_chars += len(page.extract_text() or '')
            tables = page.extract_tables({'vertical_strategy': 'lines', 'horizontal_strategy': 'lines'})
            if not any(len(t) > 1 for t in tables):
                tables = page.extract_tables({'vertical_strategy': 'text', 'horizontal_strategy': 'text'})
            page_items = []
            for t in tables:
                rows = [[clean(c) for c in r] for r in t if any(clean(c) for c in r)]
                if len(rows) < 2:
                    continue
                h = find_header(rows, limit=4)
                if h != -1:
                    header, start = combine_header(rows, h)
                    mapping = map_header(header)
                    body = rows[start:]
                elif mapping is not None:
                    body = rows  # table continues from the previous page
                else:
                    continue
                page_items += rows_to_items(body, mapping, strict_si=True)
            if page_items:
                used_tables = True
                items += page_items
                continue
            # fallback: rebuild rows from word positions
            last = None
            for cells in words_to_rows(page):
                it = positional_item(cells)
                if it:
                    items.append(it)
                    last = it
                elif last and cells and not SI_RE.match(cells[0]) and not any(is_num_cell(c) for c in cells):
                    extra = ' '.join(cells)
                    if not re.match(r'^page\s+\d+', extra, re.I) and len(extra) < 200:
                        last['desc'] += ' ' + extra
    if total_chars < 20:
        raise ParseError('Scanned PDF (no text layer) - please upload the Excel abstract instead')
    if not items:
        raise ParseError('No line items found in the PDF - table layout not recognised')
    return items, {'engine': 'python', 'source': 'pdf', 'pages': pages,
                   'method': 'table' if used_tables else 'words'}


# ----------------------------------------------------------------- checks
def run_checks(items):
    """Arithmetic and consistency checks - returns human readable warnings."""
    out = []
    seen = {}
    for it in items:
        si = it['si']
        q, r, a = it['boqQty'], it['rate'], it['boqAmt']
        if None not in (q, r, a) and a:
            exp = q * r
            if abs(exp - a) > max(TOL_ARITH_MIN, TOL_ARITH_PCT / 100 * abs(a)):
                out.append('SI %s: Qty x Rate = %.2f but Amount is %.2f' % (si, exp, a))
        for pre, this, cum, label in (('prevQty', 'thisQty', 'cummQty', 'Qty'), ('prevAmt', 'thisAmt', 'cummAmt', 'Amount')):
            p, t, c = it[pre], it[this], it[cum]
            if None not in (p, t, c):
                tol = TOL_SUM_QTY if label == 'Qty' else TOL_SUM_AMT
                if abs((p + t) - c) > tol:
                    out.append('SI %s: Prev + This %s = %.2f but Cumm is %.2f' % (si, label, p + t, c))
        cr, cq, ca = it['rate'], it['cummQty'], it['cummAmt']
        if None not in (cr, cq, ca) and ca:
            if abs(cq * cr - ca) > max(TOL_ARITH_MIN, TOL_ARITH_PCT / 100 * abs(ca)):
                out.append('SI %s: Cumm Qty x Rate = %.2f but Cumm Amount is %.2f' % (si, cq * cr, ca))
        key = (norm(it['desc']) or ('s:' + si.lower()))
        if key in seen:
            out.append('SI %s: duplicate of SI %s (same description)' % (si, seen[key]))
        else:
            seen[key] = si
    return out


# ------------------------------------------------------------------ routes
@app.post('/api/parse')
def api_parse():
    f = request.files.get('file')
    if not f or not f.filename:
        return jsonify(error='No file received'), 400
    name = f.filename
    data = f.read()
    low = name.lower()
    try:
        if low.endswith('.pdf'):
            items, meta = parse_pdf(data)
        elif low.endswith(('.xlsx', '.xlsm', '.xls')):
            items, meta = parse_excel(data, name)
        else:
            return jsonify(error='Unsupported file type (use .xlsx, .xls or .pdf)'), 400
    except ParseError as e:
        return jsonify(error=str(e)), 422
    except Exception as e:  # corrupt / password protected files etc.
        return jsonify(error='Could not read file: %s' % e), 422
    warnings = run_checks(items)
    return jsonify(items=items, warnings=warnings[:MAX_WARNINGS], meta=meta)


@app.get('/api/health')
def api_health():
    return jsonify(ok=True)


@app.get('/')
def index():
    return send_from_directory(BASE_DIR, 'index.html')


@app.get('/<path:name>')
def static_files(name):
    if name not in STATIC_FILES:
        return ('Not found', 404)
    return send_from_directory(BASE_DIR, name)


if __name__ == '__main__':
    port = int(os.environ.get('PORT', '8000'))
    url = 'http://127.0.0.1:%d' % port
    print('RA Bill Audit running at', url)
    threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    app.run(host='127.0.0.1', port=port, debug=False)
