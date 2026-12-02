RA Bill Audit (+ Firebase agreement storage, free Spark plan)
Run: run.bat (Windows) or run.sh -> http://127.0.0.1:8000

PUBLIC DEPLOYMENT (Render)
The included render.yaml can be used to deploy this app as a public Render web service.
Render Free services may spin down while idle. When hosted, uploaded bill files are sent to
the Render backend for processing; saved agreement PDFs and metadata use the configured
Firestore project. Keep Firestore rules restricted to authorized users.

Agreement PDFs are stored in Firestore (no Storage / Blaze plan needed).
One-time setup:
1. Paste your Firebase config (apiKey etc.) in firebase-config.js.
2. Firebase console > Build > Firestore Database > Create database.
3. Firestore > Rules: paste the following and Publish (for local/private use only):
   rules_version = '2';
   service cloud.firestore { match /databases/{d}/documents { match /{doc=**} { allow read, write: if true; } } }
PDF limit: 15 MB per file.

CONTRACT ANALYSIS (left menu dropdown)
Everything about the agreement lives in this dropdown:
  Upload & analyze (+ Firebase save) | Dashboard | Contract terms | Terms explained | Validate RA bill | Key clauses | Saved agreements
- Upload a text-based agreement PDF (scanned PDFs have no text and cannot be read).
- Terms explained: for every term - what it means, its value in your agreement, and what to check in the RA bill.
- Extraction handles page + clause numbers, number words (five percent, four months), many date formats, and fractions such as 1/2%.
  If a term has conflicting values it is tagged "Verify" and the other values are listed.
- Terms are extracted automatically - always verify important values against the original PDF.

VALIDATE RA BILL
Checks the RA bill against the agreement: retention, security deposit, advance recovery, GST, TDS, labour cess, price escalation,
contract value, cumulative billing, variation limit, and time rules (start / completion date, delay, estimated LD, progress vs time).
Bill date used for the time rules: the Bill Date field if you edited it, otherwise a date written in the RA bill, otherwise the field default (today).
The top-bar "Agreement: ..." pill shows the result (click it for details).

COMPARISON RULES
Matching rule: first SI + description both equal, then description only (unused WO row first). Repeated descriptions (floors / blocks) are matched one by one.
Excel rule: only the "Abstract" sheet is read. In a WO / Amendment file, AMENDMENT-01 QUANTITY / AMOUNT is used if present, otherwise the AS PER BOQ value.
From the RA bill, BILLED QUANTITY (Part Rate, Prev. Bill, This Bill, Cumm.) and BILLED AMOUNT (Prev. Bill, This Bill, Cumm.) are read.
Comparison: WO / Amendment = BOQ side (Unit, Qty, Rate, Amount; amended values if present). Only BILLED values (Cumm Qty / Cumm Amount) are taken from the RA bill;
a blank billed value = 0. The RA bill's own BOQ columns are not used in the comparison. Billed rate = Cumm Amount / Cumm Qty.

ACCURACY SAFEGUARDS (agreement reading)
- Values are taken from the sentence nearest to the keyword; payment-stage tables / bullet lists are ignored for % terms.
- Implausible values (e.g. retention 80%, GST 7%) are flagged "Unusual value - verify" and never used for pass / fail.
- Terms with conflicting values are tagged "Verify" and any resulting Error is downgraded to a Warning.
- Time-limited clauses (e.g. "no escalation till 30 June 2026") are read as time-limited, not as a blanket ban.
- Percentages estimated from a bill amount only ever produce a Warning, never an Error.
- Regression tests: node tests/contract-core.test.js

SETTINGS (no fixed values in the code)
Open "Settings" in the left menu. Every tolerance, plausibility limit and default used by the audit is listed there
(warning / error tolerance, near-limit band, valid GST rates, highest plausible retention / security / advance %, days per month,
LD period default, validation tolerances, maximum agreement size, ...). Changes apply immediately, are saved in the browser,
and can be exported / imported as JSON (e.g. to share one rule-set with a team). "Reset to defaults" restores the shipped values.
Python server limits (upload size, arithmetic-check tolerances) can be changed with environment variables:
RA_MAX_UPLOAD_MB, RA_TOL_ARITH_PCT, RA_TOL_ARITH_MIN, RA_TOL_SUM_QTY, RA_TOL_SUM_AMT, RA_MAX_WARNINGS, PORT.
Everything about a contract (value, %, dates, periods) is read from the uploaded agreement - never assumed.
