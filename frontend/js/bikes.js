/**
 * Bikes: SVG artwork per type, bike form, bike image upload and the start page (bike list).
 */
// Bike type (German, as stored) -> id used in the artwork file names /bikes/<view>_<id>_<colour>.svg.
// <view> = side | rear | cockpit, <colour> = white (light lines, shown in the dark theme) | black (shown in the light theme).
const BK = {
  'Mountainbike (Fully)': 'mtb_full',
  'Mountainbike (Hardtail)': 'mtb_hardtail',
  Mountainbike: 'mtb_hardtail',
  'E-MTB': 'mtb_full',
  Gravelbike: 'gravel',
  Rennrad: 'road',
  Citybike: 'city',
  BMX: 'bmx',
  Klapprad: 'folding',
  Fatbike: 'fat',
  Liegerad: 'recumbent',
  Kinderfahrrad: 'kids',
  Trekkingrad: 'trekking',
  'E-Bike': 'trekking',
  Tandem: 'tandem',
  Hollandrad: 'dutch',
  Lastenrad: 'cargo',
  Sonstige: 'trekking',
};
// Two stacked <img> of one drawing (CSS shows the white or the black one depending on the theme).
const artImgs = (file, style) =>
  ['white', 'black']
    .map((c) => `<img class="bk bk-${c}" src="/bikes/${file}_${c}.svg" alt="" draggable="false" style="${style}">`)
    .join('');
// Placeholder drawing (side view) for a bike type.
const svg = (t) =>
  artImgs(`side_${BK[t] || 'trekking'}`, 'width:100%;height:100%;object-fit:contain;pointer-events:none;display:block');
// True when the own photo of a bike also serves as the graphic for placing components.
const ownGfx = (b) => !!b.image && b.image_use == 'Vorschau und Platzierung';
// Graphic for placing components: own photo (if chosen) or the standard drawing of the bike type.
const gfxImg = (b) =>
  ownGfx(b)
    ? `<img src="/files/${esc(b.image)}" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;pointer-events:none;display:block">`
    : svg(b.type || '');
// Views for placing components: side view (all components), rear and cockpit (only suitable categories; mirrors the backend).
const VIEWS = {
  side: { label: 'Seitenansicht', img: 'image', px: 'x', py: 'y' },
  rear: {
    label: 'Heckansicht',
    img: 'image_rear',
    px: 'xr',
    py: 'yr',
    cats: 'Rahmen Dämpfer Laufrad Felgen Naben Reifen Schläuche Sattel Sattelstütze Pedale Kette Riemen Kassette Schaltwerk Bremsanlage Bremsscheiben Bremsbeläge Beleuchtung Motor Akku Sonstige'.split(
      ' '
    ),
  },
  cockpit: {
    label: 'Cockpit',
    img: 'image_cockpit',
    px: 'xc',
    py: 'yc',
    cats: 'Vorbau Lenker Griffe Steuersatz Schalthebel Bremsanlage Beleuchtung Display Zubehör Sonstige'.split(' '),
  },
};
// Drawing used for the rear / cockpit view per bike type id (see BK); other types: trekking rear drawing, cockpit placeholder.
const VIEWART = {
  rear: { road: 'road', gravel: 'road', mtb_full: 'mtb', mtb_hardtail: 'mtb', city: 'city', dutch: 'city', bmx: 'bmx', kids: 'kids', folding: 'folding', cargo: 'cargo', _: 'trekking' },
  cockpit: { road: 'road', gravel: 'road', cargo: 'cargo', _: 'default' },
};
// File name (without colour suffix) of the placeholder drawing of a view, e.g. "rear_city".
const viewFile = (b, v) => {
  const id = BK[b.type || ''] || 'trekking';
  return v == 'side' ? `side_${id}` : `${v}_${VIEWART[v][id] || VIEWART[v]._}`;
};
// Rear and cockpit views are optional (setting "bl_views").
const viewsOn = () => localStorage.getItem('bl_views') == '1';
const activeViews = () => (viewsOn() ? ['rear', 'side', 'cockpit'] : ['side']);
// Can a component of this category be placed in the view?
const viewAllows = (v, cat) => !VIEWS[v].cats || VIEWS[v].cats.includes(cat);
// Graphic of a view: own image (rear/cockpit) or placeholder drawing.
const viewImg = (b, v) =>
  v == 'side'
    ? gfxImg(b)
    : b[VIEWS[v].img]
      ? `<img src="/files/${esc(b[VIEWS[v].img])}" alt="" draggable="false" style="width:100%;height:100%;object-fit:contain;pointer-events:none;display:block">`
      : artImgs(viewFile(b, v), 'width:100%;height:100%;object-fit:contain;pointer-events:none;display:block');
// Image element for a bike (own photo or placeholder).
const img = (b) =>
  b.image
    ? `<img src="/files/${esc(b.image)}">`
    : `<div style="width:100%;height:100%;padding:6px;box-sizing:border-box">${svg(b.type || '')}</div>`;
// Preview markup used inside the bike form.
const bikeImgHtml = (v) =>
  `<div class="w bimg"><div class="mu" style="font-size:12px;margin-bottom:4px">${viewsOn() ? tr('Eigenes Bild Seitenansicht') : tr('Bild')}</div><div class="bpv"></div><div class="row l" style="margin-top:8px"><input type="file" name="image_file" accept=".jpg,.jpeg,.png,.webp" style="width:auto;max-width:100%">${v.image ? '<span class="mu" style="font-size:13px"><input type="checkbox" name="image_remove" style="width:auto;margin-right:6px">Eigenes Bild entfernen</span>' : ''}</div><div class="mu" style="font-size:12px;margin-top:4px">Ohne eigenes Bild wird das Standardbild des Fahrradtyps verwendet.</div></div>`;
// Bike form fields (motor_type is only shown while "E-Bike" is ticked).
const BF = [
  ['name', 'Name *'],
  ['manufacturer', 'Hersteller'],
  ['model', 'Modell'],
  ['type', 'Typ', 'select', TYPES],
  ['ebike', 'E-Bike', 'check'],
  ['motor_type', 'Motor', 'select', ['Mittelmotor', 'Nabenmotor'], { showIf: 'ebike' }],
  ['drive', 'Antrieb', 'select', ['Kettenantrieb', 'Riemenantrieb']],
  ['gearing', 'Schaltung', 'select', ['Kettenschaltung', 'Nabenschaltung']],
  [
    'brake',
    'Bremse',
    'select',
    [
      'Mechanische Felgenbremse',
      'Hydraulische Felgenbremse',
      'Mechanische Scheibenbremse',
      'Hydraulische Scheibenbremse',
    ],
  ],
  ['color_name', 'Farbe (Herstellerbezeichnung)'],
  ['color_hex', 'Farbe (Farbwahl)', 'color0'],
  ['purchase_date', 'Kaufdatum', 'date'],
  ['price', 'Kaufpreis (€)', 'number'],
  ['dealer', 'Händler'],
  ['warranty_value', 'Garantiedauer (Wert)', 'number'],
  ['warranty_unit', 'Garantiedauer (Einheit)', 'select', ['Monate', 'Jahre']],
  ['frame_no', 'Rahmennummer'],
  ['frame_size', 'Rahmengröße (cm)', 'number'],
  ['wheel_size', 'Laufradgröße (Zoll)', 'number'],
  ['weight', 'Gewicht (kg)', 'number'],
  ['km', 'Kilometerstand (km)', 'number'],
  ['hours', 'Betriebsstunden (h)', 'number'],
  ['url', 'Link zum Hersteller'],
];
// Own image of the side view and its use; placed at the end of the form, followed by the images of the optional views.
const BF_IMG = [
  ['image_file', 'Bild', 'bikeimg'],
  ['image_use', 'Eigenes Bild verwenden für', 'select', ['Nur Vorschau', 'Vorschau und Platzierung']],
];
// Convert form values into an API body; motor_type is only sent for e-bikes.
const bikeBody = (o) => {
  const { image_file, image_remove, xv, ...r } = o;
  return {
    ...r,
    image_use: o.image_use || 'Nur Vorschau',
    ebike: o.ebike ? 1 : 0,
    motor_type: o.ebike ? o.motor_type || 'Mittelmotor' : '',
  };
};
// Upload a bike photo.
async function uploadImg(id, f, view = 'side') {
  const fd = new FormData();
  fd.append('file', f);
  const r = await fetch(`/api/bikes/${id}/image?view=${view}`, { method: 'POST', body: fd });
  if (!r.ok) {
    toast(tr((await r.json().catch(() => ({}))).detail || 'Upload fehlgeschlagen'));
    return false;
  }
  return true;
}
// Apply the photo change chosen in the form (upload, keep or remove).
async function saveImg(id, o, old) {
  const f = o.image_file;
  if (f && f.size) await uploadImg(id, f);
  else if (o.image_remove && old && old.image) await api(`/bikes/${id}/image`, 'DELETE');
  // Own images for the rear and cockpit view (custom form field "xv").
  const xv = o.xv || {};
  for (const v of ['rear', 'cockpit']) {
    const f2 = xv[v + '_file'];
    if (f2 && f2.size) await uploadImg(id, f2, v);
    else if (xv[v + '_remove'] && old && old[VIEWS[v].img]) await api(`/bikes/${id}/image?view=${v}`, 'DELETE');
  }
}
// Start page: overview of all bikes with status and due maintenance.
async function home() {
  const [st, bl] = await Promise.all([api('/stats'), api('/bikes')]);
  const lab = {
    green: '✓ Alles in Ordnung',
    yellow: 'Wartung bald fällig',
    red: '⚠ Wartung überfällig',
    arch: 'Archiviert',
  };
  // Archived bikes are hidden unless the toggle is on; they get status 'arch' (grey badge, tinted card).
  bl.forEach((b) => b.archived && (b.status = 'arch'));
  const arc = bl.filter((b) => b.archived),
    shown = bl.filter((b) => !b.archived || S.showArchBikes);
  const V = localStorage.getItem('bl_view') || 'tiles',
    wd = (b) => {
      const w = b.warranty;
      return w
        ? `<span title="Garantieende" style="color:${w.state == 'expired' ? '#e33' : w.state == 'soon' ? '#d49a00' : 'inherit'}">🛡 ${fd(w.end)}</span>`
        : '';
    };
  const ic = (p) =>
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const vbar = `<div class="row l" style="justify-content:space-between;margin-bottom:10px">${arc.length ? `<button class="g" id="sab">${S.showArchBikes ? 'Archivierte Fahrräder ausblenden' : 'Archivierte Fahrräder anzeigen (' + arc.length + ')'}</button>` : '<span></span>'}<div class="row l"><button class="s ${V == 'tiles' ? '' : 'g'}" id="vt" title="Kachelansicht" aria-label="Kachelansicht">${ic('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>')}</button><button class="s ${V == 'list' ? '' : 'g'}" id="vl" title="Listenansicht" aria-label="Listenansicht">${ic('<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>')}</button></div></div>`;
  const listRow = (b) =>
    `<div class="card lrow${b.archived ? ' arch' : ''}" onclick="location.hash='#/bike/${b.id}'"><div class="th">${img(b)}</div><div style="flex:1;min-width:140px"><b>${esc(b.name)} ${b.ebike || b.type?.startsWith('E-') ? '⚡' : ''}</b><div class="mu" style="font-size:13px">${[b.manufacturer, b.model, b.type].filter(Boolean).map(esc).join(' · ')}</div></div><div class="facts" style="margin:0">${b.purchase_date ? `<span>📅 ${fd(b.purchase_date)}</span>` : ''}${b.km != null ? `<span>📍 ${nu(b.km, 'km')}</span>` : ''}${wd(b)}<span>⚙ ${b.component_count} ${b.component_count == 1 ? 'Komponente' : 'Komponenten'}</span></div><span class="badge ${b.status}" style="position:static;flex:none">${lab[b.status]}</span></div>`;
  $('#app').innerHTML =
    `<div class="row"><div><h1>Meine Fahrräder</h1><span class="mu">Deine Fahrräder im Überblick</span></div><div class="row l"><button class="g" id="stk">Komponentenlager</button><button class="g" id="wzl">Werkzeuglager</button><button id="new">+ Neues Fahrrad</button></div></div>
 <div class="grid stats"><div class="card"><b>${st.bikes}</b><span class="mu">Fahrräder</span></div>${st.km ? `<div class="card"><b>${nu(st.km, 'km')}</b><span class="mu">Gesamtleistung</span></div>` : ''}<div class="card"><b>${st.open}</b><span class="mu">Offene Wartungen</span></div>${[
   ['value', 'Gesamtwert (Kaufpreis)'],
   ['parts', 'Gesamtwert (Anbauten)'],
   ['total', 'Gesamtwert (alles)'],
 ]
   .map(([k, l]) => (st[k] ? `<div class="card"><b>${eur(st[k])}</b><span class="mu">${l}</span></div>` : ''))
   .join('')}</div>
 ${vbar}<div class="${V == 'list' ? '' : 'grid'}">${shown.map((b) => (V == 'list' ? listRow(b) : `<div class="card tile${b.archived ? ' arch' : ''}" onclick="location.hash='#/bike/${b.id}'"><div class="im">${img(b)}<span class="badge ${b.status}">${lab[b.status]}</span></div><div class="in"><h3>${esc(b.name)} ${b.ebike || b.type?.startsWith('E-') ? '⚡' : ''}</h3><span class="mu">${[b.manufacturer, b.model, b.type].filter(Boolean).map(esc).join(' · ')}</span><div class="facts">${b.purchase_date ? `<span>📅 ${fd(b.purchase_date)}</span>` : ''}${b.km != null ? `<span>📍 ${nu(b.km, 'km')}</span>` : ''}${wd(b)}<span>⚙ ${b.component_count} ${b.component_count == 1 ? 'Komponente' : 'Komponenten'}</span></div></div></div>`)).join('')}</div>`;
  const sab = $('#sab');
  if (sab)
    sab.onclick = () => {
      S.showArchBikes = !S.showArchBikes;
      home();
    };
  $('#vt').onclick = () => {
    setPref('bl_view', 'tiles');
    home();
  };
  $('#vl').onclick = () => {
    setPref('bl_view', 'list');
    home();
  };
  $('#stk').onclick = () => (location.hash = '#/stock');
  $('#wzl').onclick = () => (location.hash = '#/tools');
  $('#new').onclick = async () => {
    const o = await form('Neues Fahrrad', [...BF, ...BF_IMG], {
      type: 'Gravelbike',
      image_use: 'Nur Vorschau',
      ...equip({ type: 'Gravelbike' }),
    });
    if (!o) return;
    const r = await api('/bikes', 'POST', bikeBody(o));
    await saveImg(r.id, o);
    location.hash = '#/bike/' + r.id;
  };
}
