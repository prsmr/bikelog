/**
 * Tool stock: tool list and detail pages, receipts, assignment of tools to components.
 */
// Only allow http(s) links.
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? esc(u) : '');
// Tool form fields.
const TF = [
  ['name', 'Name *'],
  ['manufacturer', 'Hersteller'],
  ['model', 'Modell / Typ'],
  ['url', 'Link zum Onlineshop'],
  ['price', 'Kaufpreis (€)', 'number'],
  ['purchase_date', 'Kaufdatum', 'date'],
  ['receipt', 'Kaufbeleg (PDF, JPG, PNG, WEBP; max. 20 MB)', 'file'],
  ['note', 'Notiz', 'area'],
];
// Form values -> API body.
const toolBody = (o) => {
  const { receipt, ...r } = o;
  return r;
};
// Upload a purchase receipt.
async function upReceipt(id, f) {
  if (!f || !f.size) return;
  const fd = new FormData();
  fd.append('file', f);
  const r = await fetch(`/api/tools/${id}/receipt`, { method: 'POST', body: fd });
  if (!r.ok) toast((await r.json().catch(() => ({}))).detail || 'Upload fehlgeschlagen');
}
// Multi-select dialog grouped by category (used for assignments).
function pick(title, groups, sel, empty) {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    d.innerHTML = `<form method="dialog"><h3>${title}</h3><div style="max-height:55vh;overflow:auto">${groups.map((g) => `<h4 class="mu" style="margin:10px 0 4px">${esc(g.title)}</h4>${g.items.map((i) => `<label style="display:flex;gap:8px;align-items:center;margin:4px 0"><input type="checkbox" value="${i.id}" ${sel.has(i.id) ? 'checked' : ''} style="width:auto;margin:0"> ${esc(i.label)}</label>`).join('')}`).join('') || `<p class="mu">${empty}</p>`}</div><div class="row"><button value="ok">Speichern</button><button value="x" class="g">Abbrechen</button></div></form>`;
    document.body.append(d);
    d.showModal();
    d.onclose = () => {
      const o =
        d.returnValue == 'ok'
          ? new Set([...d.querySelectorAll('input:checked')].map((e) => parseInt(e.value)))
          : null;
      d.remove();
      res(o);
    };
  });
}
// Manufacturer and model on one line.
const toolLine = (t) => [t.manufacturer, t.model].filter(Boolean).map(esc).join(' · ');
// Tool list page.
async function toolsView() {
  const L = await api('/tools');
  S.tools = L;
  S.tf ??= 'active';
  S.tq ??= '';
  $('#app').innerHTML =
    `<div class="row"><button class="g" onclick="location.hash='#/'">← Zurück</button><button id="nt">+ Werkzeug hinzufügen</button></div><h1 style="margin-top:16px">Werkzeuglager</h1><div class="kvs">${kv('Werkzeuge', L.filter((t) => !t.archived).length || '')}${kv('Archiviert', L.filter((t) => t.archived).length || '')}${kv('Gesamtwert', L.filter((t) => !t.archived && t.price).reduce((a, t) => a + t.price, 0) ? eur(L.filter((t) => !t.archived && t.price).reduce((a, t) => a + t.price, 0)) : '')}</div>
 <div class="row l" style="gap:8px;margin:10px 0"><input id="tq" type="search" placeholder="Werkzeuge durchsuchen…" value="${esc(S.tq)}" style="flex:1;min-width:180px"><select id="tfs" style="width:auto"><option value="active">Aktiv</option><option value="archived">Archiviert</option><option value="all">Alle</option></select></div><div id="tl"></div>`;
  $('#tfs').value = S.tf;
  const draw = () => {
    S.tq = $('#tq').value;
    S.tf = $('#tfs').value;
    const q = S.tq.trim().toLowerCase();
    const l = L.filter(
      (t) =>
        (S.tf == 'all' || (S.tf == 'archived') == !!t.archived) &&
        (!q ||
          [
            t.name,
            t.manufacturer,
            t.model,
            t.note,
            ...t.components.map((c) => c.category + ' ' + c.bike_name),
          ]
            .join(' ')
            .toLowerCase()
            .includes(q))
    );
    $('#tl').innerHTML =
      l
        .map(
          (t) =>
            `<div class="card" style="cursor:pointer;margin-bottom:10px;${t.archived ? 'opacity:.7' : ''}" onclick="location.hash='#/tool/${t.id}'"><div class="row" style="flex-wrap:nowrap"><div style="min-width:0"><b>${esc(t.name)}</b>${t.archived ? ' <span class="mu">(archiviert)</span>' : ''}<div class="mu" style="font-size:13px">${toolLine(t)}</div></div><div class="facts" style="margin:0;flex:none">${t.price ? `<span>${eur(t.price)}</span>` : ''}${t.purchase_date ? `<span>${fd(t.purchase_date)}</span>` : ''}<span>⚙ ${t.components.length} ${t.components.length == 1 ? 'Komponente' : 'Komponenten'}</span></div></div></div>`
        )
        .join('') || `<p class="mu">${L.length ? 'Keine Treffer.' : 'Das Werkzeuglager ist leer.'}</p>`;
  };
  $('#tq').oninput = draw;
  $('#tfs').onchange = draw;
  draw();
  $('#nt').onclick = async () => {
    const o = await form('Werkzeug hinzufügen', TF, {});
    if (!o) return;
    const r = await api('/tools', 'POST', toolBody(o));
    await upReceipt(r.id, o.receipt);
    location.hash = '#/tool/' + r.id;
  };
}
// Tool detail page.
async function toolView(id) {
  let t;
  try {
    t = await api('/tools/' + id);
  } catch (e) {
    location.hash = '#/tools';
    return;
  }
  const comps = t.components,
    url = safeUrl(t.url);
  $('#app').innerHTML =
    `<div class="row"><button class="g" onclick="location.hash='#/tools'">← Zurück</button><div class="row l"><button class="g" id="te">Bearbeiten</button>${t.archived ? '<button class="g" id="tr">Wiederherstellen</button>' : '<button class="g" id="ta">Archivieren</button>'}<button class="d" id="td">Löschen</button></div></div>
 <h1 style="margin-top:16px">${esc(t.name)} ${t.archived ? '<span class="badge" style="position:static;background:#888;display:inline-block;vertical-align:middle">archiviert</span>' : ''}</h1><span class="mu">${toolLine(t)}</span>
 ${t.archived ? `<p class="mu">Archiviert am ${fd(t.archived_date)}${t.archive_reason ? ' – Grund: ' + esc(t.archive_reason) : ''}</p>` : ''}
 <div class="kvs">${kv('Hersteller', esc(t.manufacturer))}${kv('Modell / Typ', esc(t.model))}${kv('Kaufpreis', t.price != null ? eur(t.price) : '')}${kv('Kaufdatum', fd(t.purchase_date))}${kv('Angelegt', fd(t.created))}${kv('Kaufbeleg', t.receipt ? `<a class="dl" href="/api/tools/${t.id}/receipt" title="${esc(t.receipt_name)}">${esc(t.receipt_name)}</a>` : '')}</div>
 ${url ? `<p><a href="${url}" target="_blank" rel="noopener noreferrer">Zum Onlineshop ↗</a></p>` : ''}${t.note ? `<div class="card"><small class="mu">Notiz</small><div style="white-space:pre-wrap">${esc(t.note)}</div></div>` : ''}
 <div class="row l" style="margin:10px 0"><button class="s g" id="tru">${t.receipt ? 'Kaufbeleg ersetzen' : 'Kaufbeleg hochladen'}</button>${t.receipt ? '<button class="s g" id="trd">Kaufbeleg entfernen</button>' : ''}</div>
 <div class="card"><div class="row"><h3>Zugeordnete Komponenten (${comps.length})</h3><button class="s" id="tc">Komponenten zuordnen</button></div>${comps.map((k) => `<div class="hl"><a href="#/bike/${k.bike_id}/komponenten"><b>${esc(k.bike_name)}</b> · ${esc(k.category)}${[k.manufacturer, k.model].filter(Boolean).length ? ' – ' + esc([k.manufacturer, k.model].filter(Boolean).join(' ')) : ''}</a>${k.archived ? ' <span class="mu">(ausgebaut)</span>' : ''}</div>`).join('') || '<p class="mu">Noch keiner Komponente zugeordnet.</p>'}</div>`;
  $('#te').onclick = async () => {
    const o = await form('Werkzeug bearbeiten', TF, { ...t });
    if (!o) return;
    await api('/tools/' + id, 'PUT', toolBody(o));
    await upReceipt(id, o.receipt);
    route();
  };
  const ta = $('#ta');
  if (ta)
    ta.onclick = async () => {
      const o = await form('Werkzeug archivieren', [['reason', 'Grund (z. B. Defekt)']], {});
      if (!o) return;
      await api(`/tools/${id}/archive`, 'POST', { reason: o.reason });
      route();
    };
  const tr_ = $('#tr');
  if (tr_)
    tr_.onclick = async () => {
      await api(`/tools/${id}/restore`, 'POST');
      route();
    };
  $('#td').onclick = async () => {
    if (
      confirm(
        tr(
          'Werkzeug endgültig löschen? Zuordnungen und Kaufbeleg werden ebenfalls gelöscht. Zum Aufbewahren besser archivieren.'
        )
      )
    ) {
      await api('/tools/' + id, 'DELETE');
      location.hash = '#/tools';
    }
  };
  $('#tru').onclick = () => {
    const i = document.createElement('input');
    i.type = 'file';
    i.accept = '.pdf,.jpg,.jpeg,.png,.webp';
    i.onchange = async () => {
      await upReceipt(id, i.files[0]);
      route();
    };
    i.click();
  };
  const trd = $('#trd');
  if (trd)
    trd.onclick = async () => {
      if (confirm(tr('Kaufbeleg entfernen?'))) {
        await api(`/tools/${id}/receipt`, 'DELETE');
        route();
      }
    };
  $('#tc').onclick = async () => {
    const all = await api('/components/current'),
      sel = new Set(comps.map((k) => k.id)),
      by = {};
    all.forEach((k) =>
      (by[k.bike_name] ??= []).push({
        id: k.id,
        label:
          k.category +
          ([k.manufacturer, k.model].filter(Boolean).length
            ? ' – ' + [k.manufacturer, k.model].filter(Boolean).join(' ')
            : ''),
      })
    );
    const gr = Object.entries(by).map(([title, items]) => ({ title, items })),
      keep = comps.filter((k) => k.archived).map((k) => k.id);
    const r = await pick('Komponenten zuordnen', gr, sel, 'Noch keine Komponenten vorhanden.');
    if (!r) return;
    await api(`/tools/${id}/components`, 'PUT', { component_ids: [...r, ...keep] });
    route();
  };
}
// Assign tools to a component.
A.tl = async (id) => {
  document.querySelector('dialog')?.close();
  const T = await api('/tools'),
    links = S.d.tool_links.filter((l) => l.component_id == id),
    sel = new Set(links.map((l) => l.tool_id));
  const items = T.filter((t) => !t.archived || sel.has(t.id)).map((t) => ({
    id: t.id,
    label:
      t.name +
      (t.archived ? ' (archiviert)' : '') +
      ([t.manufacturer, t.model].filter(Boolean).length
        ? ' – ' + [t.manufacturer, t.model].filter(Boolean).join(' ')
        : ''),
  }));
  const r = await pick(
    'Werkzeuge zuordnen',
    items.length ? [{ title: S.d.components.find((c) => c.id == id)?.category || '', items }] : [],
    sel,
    'Noch keine Werkzeuge im Werkzeuglager.'
  );
  if (!r) return;
  await api(`/components/${id}/tools`, 'PUT', { tool_ids: [...r] });
  route();
};
// Tools assigned to a component (card/detail).
const compTools = (c) => {
  const L = (S.d?.tool_links || []).filter((l) => l.component_id == c.id);
  return L.length
    ? `<div class="facts" style="margin-top:6px"><span>Werkzeug:</span>${L.map((l) => `<a href="#/tool/${l.tool_id}">🔧 ${esc(l.name)}${l.archived ? ' (archiviert)' : ''}</a>`).join('')}</div>`
    : '';
};
