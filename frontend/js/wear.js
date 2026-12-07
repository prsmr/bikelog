/**
 * Wear tab: measurements per wear item (chain, pads, discs ...), charts, archived series.
 */
// Component label used in selects and entry lists, e.g. "Kette – Shimano".
// Label used in selects and entry lists.
const compLabel = (k) =>
  k
    ? k.category +
      ([k.manufacturer, k.model].filter(Boolean).length
        ? ' – ' + [k.manufacturer, k.model].filter(Boolean).join(' ')
        : '')
    : '';
// Extract the first number from a free-text measurement ("0,5 %", "1.200 km", "0.75") – used for the chart.
// Extract the first number from a measurement.
const wearNum = (v) => {
  const m = String(v ?? '')
    .trim()
    .match(/-?\d[\d.,]*/);
  if (!m) return null;
  let t = m[0];
  t = /^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t.replace(',', '.');
  const n = parseFloat(t);
  return isNaN(n) ? null : n;
};
// Small inline SVG line chart for one wear series, with dashed limit lines.
// Inline SVG line chart for one series.
function wearChart(rows, w) {
  const P = rows
    .map((x) => ({ t: new Date(x.date + 'T00:00:00').getTime(), v: wearNum(x.value), x }))
    .filter((p) => p.v != null)
    .sort((a, b) => a.t - b.t);
  if (P.length < 2)
    return '<p class="mu" style="margin:6px 0">Für den Graphen werden mindestens zwei Messwerte mit Zahl benötigt.</p>';
  const W = 520,
    H = 170,
    L = 46,
    R = 12,
    T = 12,
    B = 26,
    lim = w.limits || [],
    vs = [...P.map((p) => p.v), ...lim],
    lo = Math.min(...vs),
    hi = Math.max(...vs),
    pad = (hi - lo || 1) * 0.1,
    y0 = lo - pad,
    y1 = hi + pad,
    t0 = P[0].t,
    t1 = P[P.length - 1].t;
  const X = (t) => L + (t1 == t0 ? (W - L - R) / 2 : ((t - t0) / (t1 - t0)) * (W - L - R)),
    Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B),
    f = (n) => (+n.toFixed(2)).toLocaleString(LOC),
    u = w.unit ? ' ' + w.unit : '';
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-width:560px;height:auto;display:block" role="img" aria-label="${esc(w.name)}">
  ${lim.map((v) => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#e33" stroke-dasharray="5 4" opacity=".8"/><text x="${W - R}" y="${Y(v) - 3}" text-anchor="end" font-size="10" fill="#e33">${f(v)}${u}</text>`).join('')}
  <line x1="${L}" x2="${L}" y1="${T}" y2="${H - B}" stroke="var(--bd)"/><line x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}" stroke="var(--bd)"/>
  <text x="${L - 6}" y="${Y(hi) + 4}" text-anchor="end" font-size="10" fill="var(--mu)">${f(hi)}</text><text x="${L - 6}" y="${Y(lo) + 4}" text-anchor="end" font-size="10" fill="var(--mu)">${f(lo)}</text>
  <text x="${L}" y="${H - 8}" font-size="10" fill="var(--mu)">${fd(P[0].x.date)}</text><text x="${W - R}" y="${H - 8}" text-anchor="end" font-size="10" fill="var(--mu)">${fd(P[P.length - 1].x.date)}</text>
  <polyline points="${P.map((p) => X(p.t) + ',' + Y(p.v)).join(' ')}" fill="none" stroke="var(--ac)" stroke-width="2"/>
  ${P.map((p) => `<circle cx="${X(p.t)}" cy="${Y(p.v)}" r="4" fill="var(--ac)"><title>${fd(p.x.date)}${p.x.km != null ? ' · ' + nu(p.x.km, 'km') : ''}: ${esc(p.x.value)}</title></circle>`).join('')}</svg>`;
}
// Render the wear tab.
TAB.verschleiss = async (d, cur, b) => {
  const CLD = await loadCL(),
    today = new Date().toISOString().slice(0, 10),
    M = Object.fromEntries(d.wear_map.map((m) => [m.key, m.component_id])),
    byId = Object.fromEntries(d.components.map((c) => [c.id, c])),
    hid = new Set(b.profile?.wear_hidden || []),
    edit = !!S.wearEdit,
    graphs = (S.wearGraph ??= new Set()),
    act = d.wear.filter((x) => !x.archived),
    arch = d.wear.filter((x) => x.archived);
  // The battery only exists on e-bikes; hideable items (discs, sealant, suspension) can be hidden per bike.
  // Rear suspension only exists on full-suspension bikes (and similar types); existing entries stay visible.
  const rigidRear = [
      'Mountainbike',
      'Mountainbike (Hardtail)',
      'Gravelbike',
      'Rennrad',
      'Trekkingrad',
      'Citybike',
      'BMX',
      'Klapprad',
      'Hollandrad',
      'Kinderfahrrad',
    ].includes(b.type),
    avail = CLD.wear.filter(
      (w) =>
        !(w.ebike && !b.ebike) && !(w.key == 'federung_h' && rigidRear && !d.wear.some((x) => x.key == w.key))
    ),
    shown = avail.filter((w) => edit || !hid.has(w.key));
  // Eye icons for the edit mode (open = visible, struck through = hidden).
  const eye = (off) =>
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>${off ? '<path d="M3 3l18 18"/>' : ''}</svg>`;
  // Individual limit of a component (property named in w.lp), as a number or null.
  const indLimit = (w, cid) => {
      const p = byId[cid]?.props || {};
      for (const n of w.lp || []) if (p[n] != null && wearNum(p[n]) != null) return wearNum(p[n]);
      return null;
    },
    // Effective limits: the mapped component's own limit wins over the default.
    effLimits = (w, cid) => {
      const v = indLimit(w, cid);
      return v != null ? [v] : w.limits || [];
    },
    // A value is "bad" when it reaches the limit (min items: falls to or below it, others: reaches or exceeds it).
    isBad = (w, cid, val) => {
      const n = wearNum(val),
        lim = effLimits(w, cid);
      if (n == null || !lim.length) return false;
      return w.min ? n <= Math.max(...lim) : n >= Math.min(...lim);
    },
    // Maintenance state of a component (worst of its due items), or null.
    dueOf = (cid) => {
      const L = d.due.filter(
        (i) =>
          i.component_id == cid && !String(i.id).startsWith('w') && (i.state == 'red' || i.state == 'yellow')
      );
      return L.length ? (L.some((i) => i.state == 'red') ? 'red' : 'yellow') : null;
    },
    dueBadge = (cid) => {
      const s = cid ? dueOf(cid) : null;
      return s
        ? ` <a href="#/bike/${b.id}/wartungen" style="font-size:12px;white-space:nowrap;color:${s == 'red' ? '#e33' : '#d49a00'}">${s == 'red' ? '⚠ Wartung fällig' : 'Wartung bald fällig'}</a>`
        : '';
    };
  const sel = (w) => {
    // a component can only be assigned to one wear item: hide those already used by another item
    const used = new Set(
        Object.entries(M)
          .filter(([k, v]) => k != w.key && v)
          .map(([, v]) => +v)
      ),
      free = cur.filter((c) => !used.has(c.id)),
      sug = free.filter((c) => (w.cats || []).includes(c.category)),
      rest = free.filter((c) => !sug.includes(c)),
      o = (c) =>
        `<option value="${c.id}" ${M[w.key] == c.id ? 'selected' : ''}>${esc(compLabel(c))}</option>`,
      mapped =
        M[w.key] && byId[M[w.key]]?.archived
          ? `<option value="${M[w.key]}" selected>${esc(compLabel(byId[M[w.key]]))} (ausgebaut)</option>`
          : '';
    return `<select data-map="${w.key}" style="min-width:160px;max-width:260px"><option value="">— nicht zugeordnet —</option>${mapped}${sug.length ? `<optgroup label="Passend">${sug.map(o).join('')}</optgroup>` : ''}${rest.length ? `<optgroup label="Weitere Komponenten">${rest.map(o).join('')}</optgroup>` : ''}</select>`;
  };
  const entry = (x, w) => {
    const k = byId[x.component_id],
      bad = isBad(w, M[w.key] && !x.archived ? M[w.key] : x.component_id, x.value);
    return `<div style="font-size:13px">${fd(x.date)}${x.km != null ? ' · ' + nu(x.km, 'km') : ''}: <b${bad ? ' style="color:#e33" title="Grenze erreicht"' : ''}>${esc(x.value ?? x.note ?? '')}</b>${k && k.id != M[w.key] ? ` <span class="mu">(${esc(compLabel(k))})</span>` : ''} <button class="lk" data-wdel="${x.id}" title="Eintrag löschen">✕</button></div>`;
  };
  // Limit column: the component's own limit (if set) replaces the default text.
  const limCell = (w) => {
    const v = indLimit(w, M[w.key]);
    return v != null
      ? `${esc(nu(v, w.unit))} <span style="font-size:11px" title="Grenze aus der zugeordneten Komponente">(Komponente)</span>`
      : esc(w.limit);
  };
  const rows = shown
    .map((w) => {
      const L = act.filter((x) => x.key == w.key),
        lw = { ...w, limits: effLimits(w, M[w.key]) },
        g = graphs.has(w.key);
      const off = hid.has(w.key),
        eyeBtn = !edit
          ? ''
          : w.hideable
            ? `<button class="lk" data-whide="${w.key}" title="${off ? 'Einblenden' : 'Ausblenden'}" style="margin-right:6px;vertical-align:middle;${off ? 'opacity:.55' : ''}">${eye(off)}</button>`
            : '<span style="display:inline-block;width:24px"></span>';
      return `<tr${off ? ' style="opacity:.6"' : ''}><td>${eyeBtn}<b>${esc(w.name)}</b></td><td class="mu">${limCell(w)}</td><td>${sel(w)}${dueBadge(M[w.key])}</td><td>${L.map((x) => entry(x, w)).join('') || '<span class="mu">–</span>'}</td><td><div style="display:flex;gap:4px;flex-wrap:wrap"><button class="s g" data-wadd="${w.key}" title="Messwert eintragen">+</button><button class="s ${g ? '' : 'g'}" data-wgr="${w.key}">Graph</button>${L.length ? `<button class="s g" data-warc="${w.key}" title="Aktuellen Verlauf archivieren und neu beginnen">Archivieren</button>` : ''}</div></td></tr>${g ? `<tr><td colspan="5">${wearChart(L, lw)}</td></tr>` : ''}`;
    })
    .join('');
  const open = S.wearArch !== false; // archived series are expanded by default
  // Archived series: grouped by item and archive date.
  const groups = {};
  arch.forEach((x) => (groups[x.key + '|' + (x.archived_date || '')] ??= []).push(x));
  const archHtml = Object.entries(groups)
    .sort((a, b) => b[0].split('|')[1].localeCompare(a[0].split('|')[1]))
    .map(([k, L]) => {
      const w = CLD.wear.find((x) => x.key == L[0].key) || { name: L[0].key },
        g = graphs.has('a:' + k);
      return `<div class="hl"><div class="row"><div><b>${esc(w.name)}</b> <span class="mu">· archiviert am ${fd(L[0].archived_date)}${byId[L[0].component_id] ? ' · ' + esc(compLabel(byId[L[0].component_id])) : ''}</span></div><button class="s ${g ? '' : 'g'}" data-wgr="a:${esc(k)}">Graph</button></div>${L.map((x) => entry(x, w)).join('')}${g ? wearChart(L, { ...w, limits: effLimits(w, L[0].component_id) }) : ''}</div>`;
    })
    .join('');
  $('#tab').innerHTML =
    `<div class="card"><div class="row"><h3>Verschleißprotokoll</h3><button class="s ${edit ? '' : 'g'}" id="wedit">${edit ? 'Fertig' : 'Bearbeiten'}</button></div><div class="tw"><table><tr><th>Bauteil</th><th>Grenze</th><th>Komponente</th><th>Aktueller Verlauf</th><th></th></tr>${rows}</table></div></div>
 ${arch.length ? `<div class="card"><div class="row"><h3>Archivierte Verläufe (${Object.keys(groups).length})</h3><button class="s g" id="warch">${open ? 'Ausblenden' : 'Anzeigen'}</button></div>${open ? archHtml : ''}</div>` : ''}`;
  const t = $('#tab'),
    again = async () => {
      const y = scrollY;
      await route();
      scrollTo(0, y);
    },
    on = (s, f) => t.querySelectorAll(s).forEach(f);
  // Edit mode: shows hide/show eyes next to hideable items.
  $('#wedit').onclick = () => {
    S.wearEdit = !edit;
    again();
  };
  const wr = $('#warch');
  if (wr)
    wr.onclick = () => {
      S.wearArch = !open;
      again();
    };
  on(
    '[data-map]',
    (e) =>
      (e.onchange = async () => {
        await api(`/bikes/${b.id}/wear-map`, 'PUT', {
          key: e.dataset.map,
          component_id: e.value ? parseInt(e.value) : null,
        });
        again();
      })
  );
  on(
    '[data-wdel]',
    (e) =>
      (e.onclick = async () => {
        if (confirm(tr('Eintrag löschen?'))) {
          await api('/wear/' + e.dataset.wdel, 'DELETE');
          again();
        }
      })
  );
  on(
    '[data-wgr]',
    (e) =>
      (e.onclick = () => {
        const k = e.dataset.wgr;
        graphs.has(k) ? graphs.delete(k) : graphs.add(k);
        again();
      })
  );
  on(
    '[data-warc]',
    (e) =>
      (e.onclick = async () => {
        if (confirm(tr('Aktuellen Verlauf archivieren? Der nächste Messwert beginnt einen neuen Verlauf.'))) {
          await api(`/bikes/${b.id}/wear/archive`, 'POST', { key: e.dataset.warc });
          again();
        }
      })
  );
  on(
    '[data-whide]',
    (e) =>
      (e.onclick = async () => {
        const k = e.dataset.whide,
          h = new Set(hid);
        h.has(k) ? h.delete(k) : h.add(k);
        await api('/bikes/' + b.id, 'PUT', { profile: { ...(b.profile || {}), wear_hidden: [...h] } });
        again();
      })
  );
  on(
    '[data-wadd]',
    (e) =>
      (e.onclick = async () => {
        const w = CLD.wear.find((x) => x.key == e.dataset.wadd),
          o = await form(
            w.name,
            [
              ['date', 'Datum', 'date'],
              ['km', 'Kilometerstand (km)', 'number'],
              ['value', w.limit ? `Wert (Grenze: ${w.limit})` : 'Wert', 'text'],
            ],
            { date: today, km: b.km }
          );
        if (!o) return;
        if (o.value === '' || o.value == null) return toast('Bitte einen Wert eintragen');
        await api(`/bikes/${b.id}/wear`, 'POST', { ...o, key: w.key });
        again();
      })
  );
};
// Wear values shown on a component's detail card (latest entry per item, including archived series of removed parts).
// Wear summary shown on a component card.
const compWear = (c) => {
  const CLD = CL;
  if (!CLD || !S.d) return '';
  const seen = {},
    L = [];
  S.d.wear
    .filter((x) => x.component_id == c.id)
    .forEach((x) => {
      if (!seen[x.key]) {
        seen[x.key] = 1;
        L.push(x);
      }
    });
  return L.length
    ? `<div class="facts" style="margin-top:6px"><span>Verschleiß:</span>${L.map((x) => `<a href="#/bike/${S.d.bike.id}/verschleiss">${esc(CLD.wear.find((w) => w.key == x.key)?.name || x.key)}: ${esc(x.value ?? '')} (${fd(x.date)})</a>`).join('')}</div>`
    : '';
};
