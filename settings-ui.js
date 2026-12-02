/* settings-ui.js - builds the Settings page from AppSettings.SCHEMA */
(function () {
  'use strict';
  const S = window.AppSettings, $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function build() {
    const groups = []; S.SCHEMA.forEach(f => { let g = groups.find(x => x.name === f.group); if (!g) groups.push(g = { name: f.group, items: [] }); g.items.push(f); });
    $('stForm').innerHTML = groups.map(g => `<div class="card"><div class="card-h"><h2>${esc(g.name)}</h2></div><div class="card-b st-grid">${g.items.map(f => {
      const v = S.get(f.key), id = 'st_' + f.key;
      const inp = f.type === 'select' ? `<select id="${id}" data-k="${f.key}">${f.options.map(o => `<option${o === v ? ' selected' : ''}>${o}</option>`).join('')}</select>`
        : `<input id="${id}" data-k="${f.key}" type="${f.type === 'list' ? 'text' : 'number'}" value="${esc(v)}"${f.min != null ? ' min="' + f.min + '"' : ''}${f.max != null ? ' max="' + f.max + '"' : ''}${f.step ? ' step="' + f.step + '"' : ''}>`;
      return `<div class="st-row"><label for="${id}"><b>${esc(f.label)}</b>${f.help ? '<span class="muted">' + esc(f.help) + '</span>' : ''}</label><div class="st-in">${inp}<span class="muted">${esc(f.unit)}</span></div></div>`;
    }).join('')}</div></div>`).join('');
  }
  $('stForm').addEventListener('change', e => { const k = e.target.dataset.k; if (k) S.set(k, e.target.value); });
  $('stReset').onclick = () => { if (confirm('Reset all settings to their defaults?')) { S.reset(); build(); } };
  $('stExport').onclick = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([S.exportJson()], { type: 'application/json' })); a.download = 'ra-audit-settings.json'; a.click(); };
  $('stImport').onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => { try { S.importJson(t); build(); } catch (x) { alert('Invalid settings file'); } }); e.target.value = ''; };
  document.addEventListener('settings:changed', () => { /* keep fields in sync when changed elsewhere (e.g. Overview tolerances) */
    document.querySelectorAll('#stForm [data-k]').forEach(el => { if (el !== document.activeElement) el.value = S.get(el.dataset.k); });
  });
  build();
})();
