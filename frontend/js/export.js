/**
 * Backup (export/import of bikes as a ZIP) and the PDF handout of a bike.
 * - Settings page: dataExport() / dataImport()
 * - Bike page: bikePdf()
 */
// Error text of a failed fetch response (the API answers { detail } as JSON).
const errText = async (r) => {
  try {
    return (await r.json()).detail || 'Fehler ' + r.status;
  } catch (e) {
    return 'Fehler ' + r.status;
  }
};
// Start a browser download for a Blob.
const saveBlob = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(a.href);
    a.remove();
  }, 1000);
};
// Card for the settings page.
const dataCard = () =>
  `<div class="card" style="max-width:420px;margin-top:16px"><h3>Daten</h3><p class="mu" style="font-size:13px">Sichere deine Fahrräder in einer ZIP-Datei oder spiele eine Sicherung ein, z. B. in einer anderen BikeLog-Instanz.</p><div class="row l"><button id="bx">Exportieren …</button><button class="g" id="bi">Importieren …</button></div></div>`;

// Export dialog: everything, or selected bikes (with their components, maintenance, wear, documents and tools).
async function dataExport() {
  const bikes = await api('/bikes');
  if (!bikes.length) return toast('Noch kein Fahrrad vorhanden.');
  const o = await form(
    'Exportieren',
    [
      ['all', 'Alles (alle Fahrräder, Komponentenlager und Werkzeuglager)', 'check'],
      [
        'n',
        'Oder nur einzelne Fahrräder (inkl. Komponenten, Wartungen, Verschleiß, Dokumente und zugeordneter Werkzeuge):',
        'note',
      ],
      ...bikes.map((b) => ['b' + b.id, b.name + (b.archived ? ' (archiviert)' : ''), 'check']),
    ],
    { all: 1 },
    'Exportieren'
  );
  if (!o) return;
  const ids = bikes.filter((b) => o['b' + b.id]).map((b) => b.id);
  if (!o.all && !ids.length) return toast('Bitte mindestens ein Fahrrad auswählen.');
  // plain navigation: the server answers with a ZIP download
  location.href = '/api/export' + (o.all ? '' : '?bikes=' + ids.join(','));
}

// Import: choose a file, show a preview, choose add/replace, upload.
function dataImport() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.zip,application/zip';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    const fd = new FormData();
    fd.append('file', f);
    const pr = await fetch('/api/import/preview', { method: 'POST', body: fd });
    if (!pr.ok) return toast(await errText(pr));
    const s = await pr.json(),
      c = s.counts,
      list = s.bikes
        .map((b) => esc([b.name, b.manufacturer, b.model].filter(Boolean).join(' · ')))
        .join('<br>');
    const ADD = 'Zu den vorhandenen Daten hinzufügen',
      REP = 'Alle vorhandenen Daten ersetzen';
    const o = await form(
      'Importieren',
      [
        [
          'n',
          `<b>${esc(f.name)}</b><br>${s.created ? 'Erstellt: ' + esc(s.created.replace('T', ' ')) + '<br>' : ''}${list || '–'}<br><br>Fahrräder: ${c.bikes}<br>Komponenten: ${c.components}<br>Wartungen: ${c.maintenance}<br>Verschleißwerte: ${c.wear}<br>Dokumente: ${c.documents}<br>Werkzeuge: ${c.tools}<br>Lagerteile: ${c.stock}`,
          'note',
        ],
        ['mode', 'Wie soll importiert werden?', 'select', [ADD, REP]],
      ],
      {},
      'Importieren'
    );
    if (!o) return;
    const rep = o.mode == REP;
    if (
      rep &&
      !(await confirmDel(
        'Alle vorhandenen Fahrräder, Komponenten, Dokumente, das Komponentenlager und das Werkzeuglager werden unwiderruflich gelöscht und durch den Inhalt der Datei ersetzt.',
        'ERSETZEN'
      ))
    )
      return;
    const fd2 = new FormData();
    fd2.append('file', f);
    fd2.append('mode', rep ? 'replace' : 'add');
    const r = await fetch('/api/import', { method: 'POST', body: fd2 });
    if (!r.ok) return toast(await errText(r));
    toast('Import abgeschlossen.');
    location.hash = '#/';
    route();
  };
  inp.click();
}

// Draw one view (artwork in dark lines on white) with numbered component markers; returns a PNG data URL.
// placed = [{ c: component, n: marker number }]. The canvas has the same aspect ratio as the view box on the page
// (rear view: portrait), so the stored relative marker positions fit.
async function viewMarkerPng(b, view, placed) {
  const W = view == 'rear' ? 868 : 2000,
    H = view == 'rear' ? 1400 : 1120;
  const load = (src) =>
    new Promise((ok, no) => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = no;
      i.src = src;
    });
  const own = view == 'side' ? (ownGfx(b) ? b.image : null) : b[VIEWS[view].img];
  let im, vw, vh, url;
  if (own) {
    // own photo / uploaded image as the placement graphic
    im = await load('/files/' + own);
    vw = im.naturalWidth;
    vh = im.naturalHeight;
  } else {
    let txt = await (await fetch(`/bikes/${viewFile(b, view)}_black.svg`)).text();
    const vb = txt.match(/viewBox="([\d.\s-]+)"/);
    [, , vw, vh] = vb ? vb[1].trim().split(/\s+/).map(Number) : [0, 0, 1000, 560];
    // give the SVG an intrinsic size so every browser rasterises it the same way
    if (!/<svg[^>]*\swidth=/.test(txt)) txt = txt.replace('<svg', `<svg width="${vw}" height="${vh}"`);
    url = URL.createObjectURL(new Blob([txt], { type: 'image/svg+xml' }));
    im = await load(url);
  }
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d'),
    k = Math.min(W / vw, H / vh) * 1; // same "contain" placement as on the page (box = whole canvas)
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);
  g.drawImage(im, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);
  if (url) URL.revokeObjectURL(url);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // marker size: same physical size on the page for all views (the rear and cockpit pictures are printed smaller)
  const m = view == 'rear' ? 1.35 : view == 'cockpit' ? 1.5 : 1;
  g.font = `bold ${42 * m}px system-ui, sans-serif`;
  placed.forEach(({ c, n }) => {
    const x = c[VIEWS[view].px] * W,
      y = c[VIEWS[view].py] * H;
    g.beginPath();
    g.arc(x, y, 38 * m, 0, 7);
    g.fillStyle = c.color || acc();
    g.fill();
    g.lineWidth = 5 * m;
    g.strokeStyle = '#fff';
    g.stroke();
    g.lineWidth = 6 * m;
    g.strokeStyle = 'rgba(0,0,0,.55)';
    g.strokeText(String(n), x, y + 2 * m);
    g.fillStyle = '#fff';
    g.fillText(String(n), x, y + 2 * m);
  });
  return cv.toDataURL('image/png');
}

// PDF handout of a bike: one picture per active view (side, plus rear and cockpit when enabled) with numbered
// points + component list (assembled by the server). A component keeps one number in every view it is placed in.
async function bikePdf(d, b) {
  const vs = activeViews().sort((p, q) => ['side', 'rear', 'cockpit'].indexOf(p) - ['side', 'rear', 'cockpit'].indexOf(q)),
    placed = d.components
      .filter((c) => !c.archived && vs.some((v) => c[VIEWS[v].px] != null))
      .sort((p, q) => p.id - q.id),
    nr = new Map(placed.map((c, i) => [c.id, i + 1])),
    btn = $('#pdf');
  btn.disabled = true;
  try {
    const images = [];
    for (const view of vs)
      images.push({
        view,
        image: await viewMarkerPng(
          b,
          view,
          placed.filter((c) => c[VIEWS[view].px] != null).map((c) => ({ c, n: nr.get(c.id) }))
        ),
      });
    const r = await fetch(`/api/bikes/${b.id}/export-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images,
        numbers: placed.map((c) => c.id),
        lang: LANG,
        numfmt: NF,
        datefmt: DFMT,
        currency: CSYM,
      }),
    });
    if (!r.ok) return toast(await errText(r));
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    saveBlob(await r.blob(), name ? name[1] : 'bikelog.pdf');
  } catch (e) {
    toast('PDF konnte nicht erstellt werden.');
  } finally {
    btn.disabled = false;
  }
}
