/**
 * Component stock (spare parts): list, form and actions.
 */
// Condition values of stock items.
const SC = ['Neu', 'Gut', 'Gebraucht', 'Verschlissen', 'Defekt'];
// Stock form fields for a category.
const stockFields = (cat) => [
  ['manufacturer', 'Hersteller'],
  ['model', 'Modell'],
  ['kind', 'Typ'],
  ['part_no', 'Artikelnummer'],
  ['serial', 'Seriennummer'],
  ['quantity', 'Menge (Stk.)', 'number'],
  ['condition', 'Zustand', 'select', SC],
  ['location', 'Lagerort'],
  ['price', 'Kaufpreis (€)', 'number'],
  ['purchase_date', 'Kaufdatum', 'date'],
  ['weight', 'Gewicht (g)', 'number'],
  ['url', 'Shop-Link'],
  ...(PROPS[cat] || []).map(propField),
  ['comment', 'Kommentar', 'area'],
];
// Create or edit a stock item.
async function editStock(cat, x) {
  const o = await form(
    (x ? 'Bearbeiten: ' : 'Neu: ') + cat,
    stockFields(cat),
    x ? fromComp(x) : { quantity: 1, condition: 'Neu' }
  );
  if (!o) return;
  x
    ? await api('/stock/' + x.id, 'PUT', toBody(o))
    : await api('/stock', 'POST', toBody(o, { category: cat }));
  route();
}
// Stock page.
async function stockView() {
  const [L, B] = await Promise.all([api('/stock'), api('/bikes')]);
  S.stock = L;
  S.bikes = B.filter((b) => !b.archived);
  const n = L.reduce((a, x) => a + (x.quantity || 0), 0),
    val = L.reduce((a, x) => a + (x.price || 0) * (x.quantity || 0), 0);
  $('#app').innerHTML =
    `<div class="row"><button class="g" onclick="location.hash='#/'">← Zurück</button><button id="as">+ Teil hinzufügen</button></div><h1 style="margin-top:16px">Komponentenlager</h1><div class="kvs">${kv('Teile im Lager', n || '')}${kv('Lagerwert', val ? eur(val) : '')}</div><label class="mu">Kategorie<select id="fc"><option value="">Alle Kategorien</option>${CATS.map((c) => `<option value="${c}">${c}</option>`).join('')}</select></label><div id="sl"></div>`;
  const draw = () => {
    const f = $('#fc').value,
      l = L.filter((x) => !f || x.category == f);
    $('#sl').innerHTML =
      l
        .map(
          (x) =>
            `<div class="hl"><b>${esc(x.category)}</b> — ${esc([x.manufacturer, x.model].filter(Boolean).join(' ')) || '<span class=mu>ohne Bezeichnung</span>'}<div class="facts"><span>Menge: ${x.quantity}</span>${x.location ? `<span>Lagerort: ${esc(x.location)}</span>` : ''}${x.condition ? `<span>Zustand: ${esc(tr(x.condition))}</span>` : ''}${x.price ? `<span>${eur(x.price)}</span>` : ''}${x.weight ? `<span>${nu(x.weight, 'g')}</span>` : ''}${x.purchase_date ? `<span>${fd(x.purchase_date)}</span>` : ''}${Object.entries(
              x.props || {}
            )
              .map(([k, v]) => `<span>${esc(k)}: ${esc(v)}</span>`)
              .join(
                ''
              )}</div>${x.comment ? `<div class="mu">${esc(x.comment)}</div>` : ''}<div class="row l" style="margin-top:6px"><button class="s" onclick="ST.inst(${x.id})">Einbauen</button><button class="s g" onclick="ST.ed(${x.id})">Bearbeiten</button><button class="s d" onclick="ST.rm(${x.id})">Löschen</button></div></div>`
        )
        .join('') || '<p class="mu">Das Lager ist leer.</p>';
  };
  $('#fc').onchange = draw;
  draw();
  $('#as').onclick = async () => {
    const o = await form('Kategorie', [['category', 'Kategorie', 'select', CATS]]);
    if (o) editStock(o.category);
  };
}
// Stock actions (install on a bike, edit, delete).
const ST = {
  ed: (id) => {
    const x = S.stock.find((x) => x.id == id);
    editStock(x.category, x);
  },
  rm: async (id) => {
    if (confirm(tr('Lagerteil löschen?'))) {
      await api('/stock/' + id, 'DELETE');
      route();
    }
  },
  inst: async (id) => {
    const x = S.stock.find((x) => x.id == id);
    if (!S.bikes.length) return toast('Noch kein Fahrrad vorhanden.');
    const o = await form(
      'Einbauen: ' + x.category,
      [
        ['bike', 'Fahrrad', 'select', S.bikes.map((b) => b.id + ' · ' + b.name)],
        ['installed', 'Einbaudatum', 'date'],
      ],
      { installed: new Date().toISOString().slice(0, 10) }
    );
    if (!o) return;
    await api(`/stock/${id}/install`, 'POST', { bike_id: parseInt(o.bike), installed: o.installed });
    location.hash = '#/bike/' + parseInt(o.bike) + '/komponenten';
  },
};
