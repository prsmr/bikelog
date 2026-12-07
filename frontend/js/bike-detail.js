/**
 * Bike detail page: header, tab navigation and dispatch to the TAB renderers.
 */
// Tab ids and labels; each id has a renderer TAB.<id>(data, current, bike) in the other files.
const TABS = [
  ['uebersicht', 'Übersicht'],
  ['komponenten', 'Komponenten'],
  ['wartungen', 'Wartungen'],
  ['verschleiss', 'Verschleiß'],
  ['dokumente', 'Dokumente'],
  ['historie', 'Historie'],
  ['statistiken', 'Statistiken'],
];
// Load a bike (details, components, due items) and render the requested tab.
async function bikeView(id, tab = 'uebersicht') {
  let d;
  try {
    d = await api('/bikes/' + id);
  } catch (e) {
    location.hash = '#/';
    return;
  }
  const b = d.bike,
    cur = d.components.filter((c) => !c.archived);
  S.d = d;
  try {
    await loadCL();
  } catch (e) {}
  const last = d.maintenance[0]?.date,
    lab = {
      green: '✓ Alles in Ordnung',
      yellow: 'Wartung bald fällig',
      red: '⚠ Wartung überfällig',
      arch: 'Archiviert',
    },
    st = b.archived ? 'arch' : d.status;
  $('#app').innerHTML =
    `<div class="row hd"><button class="g" onclick="location.hash='#/'">← Zurück</button><div class="row l acts"><button class="g" id="ed">Bearbeiten</button><button class="g" id="pdf">PDF-Export</button></div></div>
 <div class="bh"><div class="card bim">${img(b)}</div><div><h1>${esc(b.name)} ${b.ebike || b.type?.startsWith('E-') ? '⚡' : ''}</h1><span class="mu">${[b.manufacturer, b.model, b.type, b.ebike ? 'E-Bike' + (b.motor_type ? ' (' + b.motor_type + ')' : '') : ''].filter(Boolean).map(esc).join(' · ')}</span><br><span class="badge ${st}" style="position:static;display:inline-block;margin-top:8px">${lab[st]}</span></div></div>
 <div class="kvs">${kv('Kaufdatum', fd(b.purchase_date))}${kv('Farbe', colorHtml(b))}${kv('Händler', esc(b.dealer))}${kv('Garantiedauer', b.warranty_value ? b.warranty_value + ' ' + b.warranty_unit : '')}${b.warranty ? kv('Garantieende', warrHtml(b.warranty)) : ''}${kv(
   'Kaufbeleg',
   d.documents
     .filter((x) => x.category == 'Kaufbeleg')
     .map(
       (x) => `<a class="dl" href="/api/documents/${x.id}/download" title="${esc(x.name)}">${esc(x.name)}</a>`
     )
     .join('')
 )}${kv('Gesamtwert (Kaufpreis)', eur(b.price))}${kv('Gesamtwert (Anbauten)', eur(d.totals.parts_value))}${d.totals.parts_value ? kv('Gesamtwert (alles)', eur(d.totals.value_total)) : ''}${kv('Rahmennummer', esc(b.frame_no))}${kv('Rahmengröße', b.frame_size ? esc(b.frame_size) + ' cm' : '')}${kv('Laufradgröße', b.wheel_size ? esc(b.wheel_size) + ' Zoll' : '')}${kv('Gewicht', nu(b.weight, 'kg'))}${kv('Kilometerstand', nu(b.km, 'km'))}${kv('Betriebsstunden', nu(b.hours, 'h'))}${kv('Letzte Wartung', fd(last))}</div>${safeUrl(b.url) ? `<a href="${safeUrl(b.url)}" target="_blank" rel="noopener">Herstellerseite öffnen ↗</a>` : ''}
 <div class="tabs">${TABS.map(([k, l]) => `<a href="#/bike/${id}/${k}" class="${k == tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  $('#pdf').onclick = () => bikePdf(d, b);
  $('#ed').onclick = async () => {
    const o = await form(
      'Fahrrad bearbeiten',
      [
        ...BF.map((f) =>
          f[0] == 'type' && b.type && !TYPES.includes(b.type) ? [f[0], f[1], f[2], [...TYPES, b.type]] : f
        ),
        BF_IMG[0],
        // Own images for cockpit and rear view (only while those views are enabled).
        ...(viewsOn()
          ? [
              [
                'xv',
                '',
                'custom',
                (d, box) => {
                  box.innerHTML = ['cockpit', 'rear']
                    .map(
                      (v) =>
                        `<div style="margin-top:8px"><div class="mu" style="font-size:12px">Eigenes Bild ${VIEWS[v].label}</div><div class="row l" style="margin-top:4px"><input type="file" data-v="${v}" accept=".jpg,.jpeg,.png,.webp" style="width:auto;max-width:100%">${b[VIEWS[v].img] ? `<span class="mu" style="font-size:13px"><input type="checkbox" data-r="${v}" style="width:auto;margin-right:6px">Entfernen</span>` : ''}</div></div>`
                    )
                    .join('');
                  return () =>
                    Object.fromEntries(
                      ['rear', 'cockpit'].flatMap((v) => [
                        [v + '_file', box.querySelector(`[data-v=${v}]`).files[0]],
                        [v + '_remove', !!box.querySelector(`[data-r=${v}]`)?.checked],
                      ])
                    );
                },
              ],
            ]
          : []),
        BF_IMG[1],
        // Archive / restore and delete live in the edit dialog (they close it and start their own confirmation).
        [
          'act',
          '',
          'custom',
          (d, box) => {
            box.innerHTML = `<div class="row l" style="gap:8px;margin-top:6px"><button type="button" class="g" id="arc">${b.archived ? 'Wiederherstellen' : 'Archivieren'}</button><button type="button" class="d" id="del">Löschen</button></div>`;
            const go = (fn) => () => {
              d.close('x');
              setTimeout(fn, 0);
            };
            box.querySelector('#arc').onclick = go(archiveBike);
            box.querySelector('#del').onclick = go(deleteBike);
            return () => undefined;
          },
        ],
      ],
      { ...b, ...equip(b), image_use: b.image_use || 'Nur Vorschau' }
    );
    if (o) {
      await api('/bikes/' + id, 'PUT', bikeBody(o));
      await saveImg(id, o, b);
      route();
    }
  };
  // Archive (keeps all data, hides the bike from the overview) or restore the bike.
  const archiveBike = async () => {
    if (
      !b.archived &&
      !(await form(
        'Fahrrad archivieren',
        [
          [
            't',
            'Alle Daten bleiben erhalten. Das Fahrrad erscheint nicht mehr in Übersicht, Statistik und Wartungsampel und kann jederzeit wiederhergestellt werden.',
            'note',
          ],
        ],
        {},
        'Archivieren'
      ))
    )
      return;
    await api('/bikes/' + id + (b.archived ? '/restore' : '/archive'), 'POST');
    if (b.archived) route();
    else location.hash = '#/';
  };
  const deleteBike = async () => {
    if (
      await confirmDel(
        'Möchtest du dieses Fahrrad wirklich löschen? Dabei werden auch alle zugehörigen Komponenten, Wartungen und Dokumente gelöscht.',
        b.name
      )
    ) {
      await api('/bikes/' + id, 'DELETE');
      location.hash = '#/';
    }
  };
  (TAB[tab] || TAB.uebersicht)(d, cur, b);
}
