/**
 * Components: cards, create/edit forms and the component actions (A.*).
 */
// Documents linked to a component, shown on its card.
const compDocs = (c) => {
  const L = (S.d?.documents || []).filter((x) => x.component_id == c.id);
  return L.length
    ? `<div class="facts" style="margin-top:6px"><span>Dokumente:</span>${L.map((x) => `<a class="dl" style="max-width:260px" href="/api/documents/${x.id}/download" title="${esc(x.name)}">📎 ${esc(x.name)}</a>`).join('')}</div>`
    : '';
};
// Component card (details, documents, tools, wear values, action buttons).
// fold = true: only type and title are visible; details and buttons (btns) sit behind an arrow (state in S.cx).
const compCard = (c, fold = false, btns = '') => {
  const open = fold && (S.cx || (S.cx = new Set())).has(c.id),
    title = `<b>${esc(c.category)}</b> — ${esc([c.manufacturer, c.model].filter(Boolean).join(' ')) || '<span class=mu>ohne Bezeichnung</span>'}${c.archived ? ' <span class=mu>(archiviert)</span>' : ''}`;
  return `<div class="hl${c.archived ? ' arch' : ''}">${fold ? `<div class="ctog" data-cid="${c.id}" role="button" tabindex="0" aria-expanded="${open}" style="display:flex;gap:8px;align-items:center;cursor:pointer"><span class="car" style="flex:none;width:1em">${open ? '▾' : '▸'}</span><span>${title}</span></div><div class="cbody" ${open ? '' : 'hidden'}>` : title}<div class="facts">${c.installed ? `<span>Eingebaut: ${fd(c.installed)}</span>` : ''}${c.removed ? `<span>Ausgebaut: ${fd(c.removed)}</span>` : ''}${c.weight ? `<span>Gewicht: ${nu(c.weight, 'g')}</span>` : ''}${c.price ? `<span>Preis: ${eur(c.price)}</span>` : ''}${c.km != null ? `<span>Laufleistung: ${nu(c.km, 'km')}</span>` : ''}${c.dealer ? `<span>Händler: ${esc(c.dealer)}</span>` : ''}${nextDue(c)}${Object.entries(
    c.props || {}
  )
    .map(([k, v]) => `<span>${esc(k)}: ${esc(v === 1 || v === '1' ? 'ja' : v)}</span>`)
    .join('')}</div>${compDocs(c)}${compTools(c)}${compWear(c)}${fold ? btns + '</div>' : ''}</div>`;
};
// Base fields of the component form; category properties are appended by compFields().
const CF = [
  ['manufacturer', 'Hersteller'],
  ['model', 'Modell'],
  ['kind', 'Typ'],
  ['part_no', 'Artikelnummer'],
  ['serial', 'Seriennummer'],
  ['price', 'Kaufpreis (€)', 'number'],
  ['purchase_date', 'Kaufdatum', 'date'],
  ['installed', 'Einbaudatum', 'date'],
  ['weight', 'Gewicht (g)', 'number'],
  ['km', 'Laufleistung (km)', 'number'],
  ['last_service', 'Letzte Wartung', 'date'],
  ['last_service_km', 'Laufleistung bei letzter Wartung (km)', 'number'],
  ['interval_value', 'Wartungsintervall (Wert)', 'number'],
  [
    'interval_unit',
    'Wartungsintervall (Einheit)',
    'select',
    ['Tage', 'Wochen', 'Monate', 'Jahre', 'Kilometer'],
  ],
  ['dealer', 'Händler'],
  ['url', 'Shop-Link'],
  ['color', 'Markierungsfarbe (Standard: Akzentfarbe)', 'color'],
  ['comment', 'Kommentar', 'area'],
];
// Full field list for a category.
const compFields = (cat) => [...CF, ...(PROPS[cat] || []).map(propField)];
// Form values -> API body (known columns plus props JSON).
const toBody = (o, extra = {}) => {
  const props = {},
    b = { ...extra };
  for (const [k, v] of Object.entries(o)) k.startsWith('p:') ? v && (props[k.slice(2)] = v) : (b[k] = v);
  b.props = props;
  if (b.color && b.color.toLowerCase() == acc().toLowerCase()) b.color = '';
  return b;
};
// Component -> form values (inverse of toBody).
const fromComp = (c) => ({
  ...c,
  color: c.color || acc(),
  ...Object.fromEntries(Object.entries(c.props || {}).map(([k, v]) => ['p:' + k, v])),
});
// Create a component.
async function addComp(bid) {
  const o = await form('Kategorie', [['category', 'Kategorie', 'select', catsFor(S.d.bike)]]);
  if (o) return editComp(bid, o.category);
}
// Edit a component (xy = position on the bike image).
async function editComp(bid, cat, c, xy = {}) {
  const o = await form((c ? 'Bearbeiten: ' : 'Neu: ') + cat, compFields(cat), fromComp(c || {}));
  if (!o) return;
  c
    ? await api('/components/' + c.id, 'PUT', toBody(o))
    : await api('/components', 'POST', toBody(o, { bike_id: bid, category: cat, ...xy }));
  route();
}
// Action buttons of a component card.
const cbtn = (c) =>
  `<div class="row l acts" style="margin-bottom:6px"><button class="s g" onclick="A.ed(${c.id})">Bearbeiten</button><button class="s g" onclick="A.sw(${c.id})">Tauschen</button><button class="s g" onclick="A.tl(${c.id})">Werkzeug zuordnen</button><button class="s g" onclick="A.pl(${c.id})">${activeViews().every((k) => c[VIEWS[k].px] == null) ? 'Auf Grafik setzen' : 'Markierung verschieben'}</button><button class="s g" onclick="A.ar(${c.id})">Archivieren</button><button class="s g" onclick="A.st(${c.id})">Ins Lager</button><button class="s d" onclick="A.rm(${c.id})">Löschen</button></div>`;
// Look up a component in the current bike data.
const byId = (id) => S.d.components.find((c) => c.id == id);
// Component actions bound to buttons: ed edit, sw swap/replace, ar archive, rm delete, pl place on image, un unplace, st to stock, tl assign tools.
const A = {
  ed: (id) => {
    document.querySelector('dialog')?.close();
    const c = byId(id);
    editComp(c.bike_id, c.category, c);
  },
  // Swap: replace the part (old one is archived). Optionally start from the old part's data (1:1 swap).
  sw: async (id) => {
    document.querySelector('dialog')?.close();
    const c = byId(id),
      same = 'Daten der bisherigen Komponente übernehmen (1:1-Tausch)',
      mode = await form('Tauschen: ' + c.category, [
        ['mode', 'Wie soll die neue Komponente angelegt werden?', 'select', ['Neue Daten eingeben', same]],
      ]);
    if (!mode) return;
    // 1:1 swap: copy everything that describes the part itself; per-unit data (serial, price, dates, mileage) starts empty.
    const OWN = [
        'serial',
        'price',
        'purchase_date',
        'installed',
        'removed',
        'km',
        'last_service',
        'last_service_km',
      ],
      start = { ...fromComp(c), color: c.color || acc() };
    if (mode.mode == same) OWN.forEach((k) => delete start[k]);
    else Object.keys(start).forEach((k) => k != 'color' && delete start[k]);
    const o = await form(
      'Tauschen: ' + c.category + ' (alte Komponente wird archiviert)',
      compFields(c.category),
      start
    );
    if (o) {
      await api(`/components/${id}/replace`, 'POST', toBody(o));
      route();
    }
  },
  ar: async (id) => {
    document.querySelector('dialog')?.close();
    if (confirm(tr('Komponente archivieren? Sie bleibt in der Historie erhalten.'))) {
      await api(`/components/${id}/archive`, 'POST', {});
      route();
    }
  },
  rm: async (id) => {
    document.querySelector('dialog')?.close();
    const c = byId(id);
    if (
      await confirmDel(
        'Komponente endgültig löschen? Das kann nicht rückgängig gemacht werden. (Alternative: Archivieren)',
        c.category
      )
    ) {
      await api('/components/' + id, 'DELETE');
      route();
    }
  },
  // Place a component: with the optional views enabled the user first picks the view.
  pl: async (id, v) => {
    document.querySelector('dialog')?.close();
    const c = byId(id),
      ok = activeViews().filter((k) => viewAllows(k, c.category));
    if (!v && ok.length > 1) {
      const o = await form(
        'Ansicht wählen',
        [['v', 'Ansicht', 'select', ok.map((k) => VIEWS[k].label)]],
        { v: VIEWS.side.label },
        'Weiter'
      );
      if (!o) return;
      v = ok.find((k) => VIEWS[k].label == o.v);
    }
    S.place = id;
    S.placeV = v || ok[0] || 'side';
    location.hash = `#/bike/${S.d.bike.id}/uebersicht`;
    setTimeout(() => {
      route();
      toast('Tippe auf die Grafik, um die Markierung zu setzen');
    }, 300);
  },
  un: async (id, v = 'side') => {
    document.querySelector('dialog')?.close();
    await api('/components/' + id, 'PUT', { [VIEWS[v].px]: '', [VIEWS[v].py]: '' });
    route();
  },
};
A.st = async (id) => {
  document.querySelector('dialog')?.close();
  if (confirm(tr('Komponente ausbauen und ins Lager legen? Sie wird in der Historie archiviert.'))) {
    await api(`/components/${id}/to-stock`, 'POST');
    route();
  }
};
