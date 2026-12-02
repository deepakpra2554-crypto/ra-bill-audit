/* agreement.js - Contract agreement PDFs stored in Firestore (free Spark plan, no Storage/Blaze needed).
   Each PDF is split into ~700 KB base64 chunks (Firestore doc limit is 1 MiB). */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const say = m => { const t = $('toast'); if (!t) return; t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 4500); };
  const stat = (m, bad) => ['agStatus', 'agStatus2'].forEach(id => { const e = $(id); if (e) { e.textContent = m; e.className = 'ag-status ' + (bad ? 'bad' : 'good'); } });
  const ERR = {
    'permission-denied': 'Allow read/write in Firestore Rules (Rules tab > Publish)',
    'unavailable': 'Could not connect to Firestore (check internet / has the Firestore database been created?)',
    'not-found': 'Firestore Database not created - click Create database in the console',
    'resource-exhausted': 'Free quota exhausted (try again tomorrow)'
  };
  const errText = e => ERR[e.code] || (e.code || e.message || 'unknown error');
  const CH = 700000; /* chunk size: Firestore documents are limited to 1 MiB */
  const maxBytes = () => window.AppSettings.get('maxAgreementMB') * 1048576;
  let db, ok = false, list = [], sel = null, token = 0;
  const cache = {};

  try {
    if (!window.firebase || /^PASTE/.test(firebaseConfig.apiKey)) throw new Error('config');
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore(); ok = true; stat('Firebase connected ✓');
  } catch (e) {
    stat(window.firebase ? 'Firebase: paste your apiKey in firebase-config.js' : 'Firebase SDK did not load (check your internet connection)', true);
  }

  const chunks = fileId => db.collection('agreement_files').doc(fileId).collection('chunks');
  function toB64(buf) {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function blobUrl(h) {
    if (cache[h.fileId]) return cache[h.fileId];
    const s = await chunks(h.fileId).orderBy('i').get();
    if (!s.size) throw new Error('PDF data not found');
    const bin = atob(s.docs.map(d => d.data().data).join(''));
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return (cache[h.fileId] = URL.createObjectURL(new Blob([u], { type: 'application/pdf' })));
  }
  async function delChunks(fileId) {
    const s = await chunks(fileId).get();
    for (let i = 0; i < s.docs.length; i += 400) {
      const b = db.batch(); s.docs.slice(i, i + 400).forEach(d => b.delete(d.ref)); await b.commit();
    }
  }

  async function load() {
    if (ok) {
      try {
        const s = await db.collection('agreements').orderBy('updatedAt', 'desc').get();
        list = s.docs.map(d => Object.assign({ id: d.id }, d.data()));
      } catch (e) { say('Could not load agreements: ' + errText(e)); }
    }
    if (!list.find(a => a.id === sel)) sel = list.length ? list[0].id : null;
    render();
  }

  async function save(file, id) {
    if (!ok) return say('First paste your apiKey in firebase-config.js');
    if (!/\.pdf$/i.test(file.name)) return say('Only PDF files are allowed');
    if (file.size > maxBytes()) return say('File is larger than ' + window.AppSettings.get('maxAgreementMB') + ' MB - please upload a smaller PDF');
    const bar = $('agBar'), prog = p => { bar.parentElement.style.display = 'block'; bar.style.width = p + '%'; };
    let fileId = null;
    try {
      say('Saving ' + file.name + ' …'); prog(2);
      const ex = list.find(a => a.id === id), ver = ex ? ex.version + 1 : 1, now = Date.now();
      const base = id || db.collection('agreements').doc().id;
      fileId = base + '_v' + ver;
      const b64 = toB64(await file.arrayBuffer()), n = Math.ceil(b64.length / CH);
      for (let i = 0; i < n; i++) {
        await chunks(fileId).doc(String(i).padStart(4, '0')).set({ i, data: b64.slice(i * CH, (i + 1) * CH) });
        prog(5 + 90 * (i + 1) / n);
      }
      const entry = { version: ver, name: file.name, size: file.size, at: now, fileId, chunks: n };
      if (ex) await db.collection('agreements').doc(id).update({ name: file.name, size: file.size, version: ver, updatedAt: now, fileId, history: ex.history.concat(entry) });
      else await db.collection('agreements').doc(base).set({ name: file.name, size: file.size, version: 1, createdAt: now, updatedAt: now, fileId, history: [entry] });
      sel = base;
      say(ex ? 'Agreement updated (v' + ver + ') ✓' : 'Agreement saved ✓ - see it under Contract Analysis > Saved agreements');
      await load();
    } catch (e) {
      console.error(e); say('Upload failed: ' + errText(e));
      if (fileId) { try { await delChunks(fileId); } catch (x) {} }
    }
    bar.parentElement.style.display = 'none'; bar.style.width = '0';
  }

  async function remove(id) {
    const a = list.find(x => x.id === id);
    if (!a || !confirm('Delete "' + a.name + '" and all its versions?')) return;
    try {
      for (const h of a.history) await delChunks(h.fileId);
      await db.collection('agreements').doc(id).delete(); say('Deleted');
    } catch (e) { say('Delete failed: ' + errText(e)); }
    load();
  }

  function render() {
    if (window.AgreementStore && window.AgreementStore.onChange) window.AgreementStore.onChange();
    $('agCount').textContent = list.length; $('agSide').textContent = list.length;
    $('agHint').textContent = list.length ? list.length + ' agreement(s) saved - see them under Contract Analysis > Saved agreements' : '';
    $('agList').innerHTML = list.length ? list.map(g => `
      <div class="ag-item ${g.id === sel ? 'sel' : ''}"><div class="ag-row"><div><b>${esc(g.name)}</b> <span class="ag-ver">v${g.version}</span>
        <div class="muted">${(g.size / 1048576).toFixed(2)} MB · updated ${new Date(g.updatedAt).toLocaleString()}</div></div>
        <div class="ag-acts"><button class="btn" data-view="${g.id}">View</button><button class="btn" data-tab="${g.id}:${g.history.length - 1}">Open in tab</button>
          <label class="btn">Update PDF<input type="file" accept=".pdf" hidden data-upd="${g.id}"></label>
          <button class="btn" data-del="${g.id}">Delete</button></div></div>
        <details><summary>Version history (${g.history.length})</summary>${g.history.map((h, k) => ({ h, k })).reverse().map(x =>
          `<div>v${x.h.version} · <a href="#" data-tab="${g.id}:${x.k}">${esc(x.h.name)}</a> · ${new Date(x.h.at).toLocaleString()}</div>`).join('')}</details></div>`).join('')
      : '<div class="muted ag-empty">No agreement saved yet. Upload a PDF from Contract Analysis > Upload & analyze.</div>';
    const g = list.find(a => a.id === sel), v = $('agViewer'), fr = $('agFrame');
    v.classList.toggle('hidden', !g);
    if (!g) { fr.removeAttribute('src'); fr.dataset.f = ''; return; }
    $('agViewTitle').textContent = g.name + ' (v' + g.version + ')';
    if (fr.dataset.f !== g.fileId) {
      fr.dataset.f = g.fileId; const my = ++token; $('agViewTitle').textContent += ' - loading…';
      blobUrl(g.history[g.history.length - 1]).then(u => { if (my === token) { fr.src = u; $('agViewTitle').textContent = g.name + ' (v' + g.version + ')'; } })
        .catch(e => { fr.dataset.f = ''; say('PDF load failed: ' + errText(e)); });
    }
  }

  $('agList').addEventListener('click', async e => {
    const el = e.target.closest('[data-view],[data-del],[data-tab]'); if (!el) return;
    e.preventDefault();
    if (el.dataset.del) remove(el.dataset.del);
    if (el.dataset.view) { sel = el.dataset.view; render(); $('agViewer').scrollIntoView({ behavior: 'smooth' }); }
    if (el.dataset.tab) {
      const [id, k] = el.dataset.tab.split(':'), g = list.find(a => a.id === id); if (!g) return;
      const w = window.open('', '_blank');
      try { const u = await blobUrl(g.history[+k]); if (w) w.location = u; else say('Popup blocked - please allow popups'); }
      catch (x) { if (w) w.close(); say('PDF load failed: ' + errText(x)); }
    }
  });
  $('agList').addEventListener('change', e => { const id = e.target.dataset.upd; if (id && e.target.files[0]) save(e.target.files[0], id); e.target.value = ''; });
  $('agInput').addEventListener('change', e => { if (e.target.files[0]) save(e.target.files[0], null); e.target.value = ''; });
  const dz = $('agDrop');
  dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', e => { e.preventDefault(); dz.classList.remove('dragover'); if (e.dataTransfer.files[0]) save(e.dataTransfer.files[0], null); });
  window.AgreementStore = { list: () => list, save: f => save(f, null),
    buffer: async g => (await fetch(await blobUrl(g.history[g.history.length - 1]))).arrayBuffer() };
  load();
})();
