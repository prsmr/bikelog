/**
 * Generic UI building blocks: bike types, component categories and their properties,
 * the form-dialog generator, modal handling.
 */
// Bike types (id, label); the id also selects the SVG artwork in bikes.js.
const TYPES = [
  'Mountainbike (Fully)',
  'Mountainbike (Hardtail)',
  'Gravelbike',
  'Rennrad',
  'Trekkingrad',
  'Citybike',
  'BMX',
  'Klapprad',
  'Tandem',
  'Hollandrad',
  'Fatbike',
  'Liegerad',
  'Kinderfahrrad',
  'Lastenrad',
  'Sonstige',
];
// Component categories offered in the component form.
const CATS =
  'Rahmen Gabel Dämpfer Laufrad Felgen Naben Reifen Schläuche Steuersatz Vorbau Lenker Griffe Sattel Sattelstütze Kurbel Kettenblatt Innenlager Pedale Kette Riemen Kassette Schaltwerk Umwerfer Schalthebel Bremsanlage Bremsscheiben Bremsbeläge Beleuchtung Display Motor Akku Zubehör Sonstige'.split(
    ' '
  );
// Category-specific extra properties (stored as JSON in component.props).
// Property definitions: a string is a free-text/number field; [label, options] is a dropdown (empty = not set).
// Material choice shared by frame parts.
const MATERIAL = ['Material', ['Aluminium', 'Stahl', 'Carbon']];
// Form field for a property definition (stored in component.props under its label).
// A definition { chk: label } is a checkbox (stored as 1).
const propField = (p) =>
  Array.isArray(p)
    ? ['p:' + p[0], p[0], 'select', ['', ...p[1]]]
    : p.chk
      ? ['p:' + p.chk, p.chk, 'check']
      : ['p:' + p, p];
// Equipment of a bike (drive, shifting, brake); old bikes without the choices get defaults from their type.
const equip = (b) => {
  const hol = (b.type || '') == 'Hollandrad';
  return {
    drive: b.drive || 'Kettenantrieb',
    gearing: b.gearing || (hol ? 'Nabenschaltung' : 'Kettenschaltung'),
    brake: b.brake || (hol ? 'Mechanische Felgenbremse' : 'Hydraulische Scheibenbremse'),
    ebike: !!b.ebike,
  };
};
// Component categories that the equipment of a bike rules out (the backend enforces the same rules).
const blockedCats = (b) => {
  const e = equip(b),
    x = [];
  if (e.brake.includes('Felgenbremse')) x.push('Bremsscheiben');
  if (e.drive == 'Riemenantrieb') x.push('Kette', 'Kettenblatt');
  else x.push('Riemen');
  if (e.gearing == 'Nabenschaltung') x.push('Kassette', 'Schaltwerk');
  if (!e.ebike) x.push('Akku', 'Motor');
  return x;
};
// Categories that can be created on a bike.
const catsFor = (b) => CATS.filter((c) => !blockedCats(b).includes(c));
const PROPS = {
  Rahmen: [MATERIAL],
  Laufrad: [MATERIAL],
  Felgen: [MATERIAL],
  Vorbau: [MATERIAL],
  Lenker: [MATERIAL],
  Sattelstütze: [MATERIAL],
  Naben: [['Achstyp', ['Schnellspanner', 'Steckachse', 'Vollachse']], 'Achsmaß (z. B. 12 × 142 mm)', ['Freilauf', ['Shimano HG', 'Shimano Micro Spline', 'SRAM XD/XDR', 'Campagnolo', 'Rollenfreilauf', 'Starrnabe / Singlespeed']]],
  Schaltwerk: [{ chk: 'Elektronisch' }],
  Bremsanlage: [
    'Bremstyp',
    'Hydraulisch/mechanisch',
    'Anzahl Kolben (Stk.)',
    'Bremsflüssigkeit (Mineralöl/DOT)',
    'Mindestdicke (mm)',
  ],
  Bremsscheiben: [
    'Durchmesser (mm)',
    'Aufnahme (Centerlock/6-Loch)',
    'Material',
    'Dicke (mm)',
    'Mindestdicke (mm)',
  ],
  Bremsbeläge: [
    'Mischung (organisch/gesintert/metallisch)',
    'Belagform',
    'Kompatible Bremse',
    'Mindestdicke (mm)',
  ],
  Gabel: [
    MATERIAL,
    'Federweg (mm)',
    'Standrohrdurchmesser (mm)',
    'Offset (mm)',
    'Federungssystem',
    'Luftdruck (bar)',
    'Letzter Service',
    'Service-Intervall (h)',
  ],
  Dämpfer: [
    'Hub (mm)',
    'Einbaulänge (mm)',
    'Luftdruck (bar)',
    'Letzter Service (TT.MM.JJJJ)',
    'Service-Intervall (h)',
  ],
  Akku: ['Kapazität (Wh)', 'Spannung (V)', 'Ladezyklen (Anzahl)', 'Akkuzustand (%)', 'Mindestkapazität (%)'],
  Motor: ['Leistung (W)', 'Drehmoment (Nm)', 'Firmware'],
  Kette: [
    ['Material', ['Aluminium', 'Stahl']],
    'Anzahl Gänge (Stk.)',
    'Kompatibilität',
    'Kettenschloss',
    'Verschleißmessung (%)',
    'Verschleißgrenze (%)',
  ],
  Riemen: ['Länge (mm)', 'Zähnezahl (Stk.)', 'Kompatibilität'],
  Kassette: ['Anzahl Gänge (Stk.)', 'Abstufung (Zähne, z. B. 11-42)', 'Verschleißgrenze (km)'],
  Reifen: ['Breite (mm)', 'Durchmesser (Zoll)', 'Druck (bar)', ['Tubeless', ['ja', 'nein']]],
};
// Options of a select field: plain strings, or { group, items } for an <optgroup>.
const selOpts = (list, cur) =>
  list
    .map((o) =>
      o.group
        ? `<optgroup label="${esc(o.group)}">${selOpts(o.items, cur)}</optgroup>`
        : `<option value="${esc(o)}" ${cur == o ? 'selected' : ''}>${esc(o)}</option>`
    )
    .join('');
// form(title, fields, values): builds a dialog from field definitions
// [key, label, type, options, extra] and resolves with the entered values (or null when cancelled).
// A field of type 'note' only shows its label text (no input); `ok` is the label of the submit button.
function form(title, fields, v = {}, ok = 'Speichern') {
  return new Promise((res) => {
    const d = document.createElement('dialog');
    // small dialogs (one or two fields) are narrow and single-column
    if (fields.length <= 2) d.classList.add('sm');
    d.innerHTML = `<form method="dialog"><h3>${title}</h3><div class="fg">${fields.map((f) => (f[2] == 'bikeimg' ? bikeImgHtml(v) : f[2] == 'custom' ? `<div class="w" data-cu="${f[0]}"></div>` : `<label class="${f[2] == 'area' || f[2] == 'info' || f[2] == 'note' ? 'w' : ''}"${f[2] == 'select' && f[4]?.showIf ? ` data-showif="${f[4].showIf}"` : ''}>${f[1]}${f[2] == 'select' ? `<select name="${f[0]}">${selOpts(f[3], v[f[0]])}</select>` : f[2] == 'area' ? `<textarea name="${f[0]}">${esc(v[f[0]])}</textarea>` : f[2] == 'note' ? '' : f[2] == 'info' ? '<input name="' + f[0] + '">' : f[2] == 'check' ? `<input type="checkbox" name="${f[0]}" value="1" ${v[f[0]] ? 'checked' : ''} style="width:auto;display:block;margin-top:10px;transform:scale(1.4);transform-origin:left">` : f[2] == 'color0' ? `<input name="${f[0]}" type="color" value="${esc(v[f[0]] || '#808080')}"><span style="display:block;margin-top:4px"><input type="checkbox" name="${f[0]}__on" ${v[f[0]] ? 'checked' : ''} style="width:auto;margin-right:6px">Farbe festlegen</span>` : `<input name="${f[0]}" type="${f[2] == 'date' || f[2] == 'number' ? 'text' : f[2] || 'text'}" step="any" ${f[2] == 'date' ? `placeholder="${DH()}" pattern="${DPAT}" inputmode="numeric" data-date="1"` : ''} ${f[2] == 'number' ? 'inputmode="decimal" data-num="1"' : ''} value="${esc(f[2] == 'date' ? fd(v[f[0]]) : f[2] == 'number' ? fmtNum(v[f[0]]) : v[f[0]])}">`}</label>`)).join('')}</div><div class="row"><button value="ok">${ok}</button><button value="x" class="g" formnovalidate>Abbrechen</button></div></form>`;
    document.body.append(d);
    d.showModal();
    // fields with showIf are only visible while the referenced checkbox is ticked (e.g. motor type for e-bikes)
    d.querySelectorAll('[data-showif]').forEach((l) => {
      const cb = d.querySelector(`[name=${l.dataset.showif}]`),
        u = () => (l.style.display = cb.checked ? '' : 'none');
      cb.addEventListener('change', u);
      u();
    });
    // Custom fields: f[3](dialog, box) builds the field and returns a getter for its value.
    d._cu = {};
    for (const f of fields)
      if (f[2] == 'custom') d._cu[f[0]] = f[3](d, d.querySelector(`[data-cu="${f[0]}"]`));
    const bi = d.querySelector('.bimg');
    if (bi) {
      const pv = bi.querySelector('.bpv'),
        fi = bi.querySelector('[name=image_file]'),
        rm = bi.querySelector('[name=image_remove]'),
        ts = d.querySelector('[name=type]');
      let url = '';
      const upd = () => {
        const f = fi.files && fi.files[0];
        if (url) {
          URL.revokeObjectURL(url);
          url = '';
        }
        pv.innerHTML = f
          ? `<img class="cu" src="${(url = URL.createObjectURL(f))}">`
          : v.image && !(rm && rm.checked)
            ? `<img class="cu" src="/files/${esc(v.image)}">`
            : ''; // the standard drawing is not shown
      };
      fi.addEventListener('change', upd);
      if (rm) rm.addEventListener('change', upd);
      if (ts) ts.addEventListener('change', upd);
      upd();
    }
    d.querySelectorAll('[data-date]').forEach((el) =>
      el.addEventListener('input', (e) => {
        if (el.selectionStart != el.value.length) return;
        const v = maskDate(el.value, e);
        if (v !== el.value) el.value = v;
      })
    );
    d.querySelectorAll('[data-num]').forEach((el) =>
      el.addEventListener('input', (e) => {
        if (el.selectionStart != el.value.length) return;
        const v = maskNum(el.value, e);
        if (v !== el.value) el.value = v;
      })
    );
    d.querySelector('form').addEventListener('submit', (ev) => {
      if (ev.submitter?.value == 'ok')
        for (const f of fields)
          if (f[2] == 'number') {
            const el = ev.target.elements[f[0]];
            if (el.value && parseNum(el.value) === null) {
              ev.preventDefault();
              el.setCustomValidity(tr('Ungültige Zahl'));
              el.reportValidity();
              el.oninput = () => el.setCustomValidity('');
            }
          }
    });
    d.querySelector('form').addEventListener('submit', (ev) => {
      if (ev.submitter?.value != 'ok') return;
      for (const f of fields)
        if (f[2] == 'date') {
          const el = ev.target.elements[f[0]];
          if (el.value && !parseD(el.value)) {
            ev.preventDefault();
            el.setCustomValidity(tr('Ungültiges Datum') + '');
            el.reportValidity();
            el.oninput = () => el.setCustomValidity('');
          }
        }
    });
    d.onclose = () => {
      const o = d.returnValue == 'ok' ? Object.fromEntries(new FormData(d.querySelector('form'))) : null;
      if (o) for (const k in d._cu) o[k] = d._cu[k]();
      if (o)
        for (const f of fields) {
          if (f[2] == 'date' && o[f[0]]) o[f[0]] = parseD(o[f[0]]);
          if (f[2] == 'number') o[f[0]] = parseNum(o[f[0]]) ?? '';
          if (f[2] == 'check') o[f[0]] = o[f[0]] ? 1 : 0;
          if (f[2] == 'color0') {
            if (!o[f[0] + '__on']) o[f[0]] = '';
            delete o[f[0] + '__on'];
          }
        }
      d.remove();
      res(o);
    };
  });
}
// Open an HTML string as a modal dialog; returns the dialog element.
function modal(html) {
  const d = document.createElement('dialog');
  d.innerHTML = html;
  document.body.append(d);
  d.showModal();
  d.onclose = () => d.remove();
  return d;
}
// Confirmation dialog for destructive actions.
const confirmDel = (msg, name) =>
  form('Löschen bestätigen', [['t', `${msg}<br><br>Zur Bestätigung „${esc(name)}“ eintippen:`, 'info']]).then(
    (o) => o && o.t === name
  );
