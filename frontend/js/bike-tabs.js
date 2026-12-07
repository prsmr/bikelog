/**
 * Bike tabs: overview, components, maintenance list, history, documents, statistics.
 * (Inspection and wear tabs live in inspection.js and wear.js.)
 */
// TAB.<id> renderers. Each returns HTML for the tab content.
const TAB = {
  uebersicht(d, cur, b) {
    const E = S.edit == b.id || !!S.place,
      vs = activeViews(),
      PV = S.placeV || 'side';
    const mkHtml = (v) =>
      cur
        .filter((c) => c[VIEWS[v].px] != null)
        .map(
          (c) =>
            `<div class="mk${isOd(d, c) ? ' od' : ''}" data-id="${c.id}" title="${esc(c.category)}${isOd(d, c) ? ' – Wartung überfällig' : ''}" style="left:${c[VIEWS[v].px] * 100}%;top:${c[VIEWS[v].py] * 100}%${c.color ? `;background:${c.color}` : ''}"></div>`
        )
        .join('');
    $('#tab').innerHTML =
      `<div class="card"><div class="gv${vs.length > 1 ? ' multi' : ''}">${vs
        .map(
          (v) =>
            `<div class="vw vw-${v}">${vs.length > 1 ? `<div class="mu vt">${VIEWS[v].label}</div>` : ''}<div class="gfx" data-v="${v}">${viewImg(b, v)}${mkHtml(v)}</div></div>`
        )
        .join(
          ''
        )}</div><div class="row" style="justify-content:center;gap:12px;margin-top:8px"><button class="g" id="medit">${E ? 'Bearbeiten beenden' : 'Markierungen bearbeiten'}</button></div><p class="mu" style="text-align:center">${E ? 'Markierungen ziehen zum Verschieben · antippen für Details · Rechtsklick (am Smartphone: lange drücken) auf eine freie Stelle, um eine Komponente zu platzieren' : 'Antippen für Details · Zum Platzieren und Verschieben „Markierungen bearbeiten“ wählen'}</p></div>`;
    $('#medit').onclick = () => {
      S.edit = E ? null : b.id;
      S.place = null;
      S.placeV = null;
      route();
    };
    const showC = (c, v) =>
      modal(
        (isOd(d, c) ? '<p style="color:#e33"><b>⚠ Wartung überfällig</b></p>' : '') +
          compCard(c) +
          cbtn(c) +
          `<button class="s g" onclick="A.un(${c.id},'${v}')">Markierung entfernen</button> <button class="s g" onclick="this.closest('dialog').close()">Schließen</button>`
      );
    document.querySelectorAll('#tab .gfx').forEach((g) => {
      const v = g.dataset.v,
        { px, py } = VIEWS[v],
        part = (xy) => ({ [px]: xy.x, [py]: xy.y });
      if (!E) g.classList.add('ro');
      if (S.place && PV == v) g.classList.add('pl');
      const pos = (e) => {
        const r = g.getBoundingClientRect();
        return {
          x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
          y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
        };
      };
      const gh = document.createElement('div');
      gh.className = 'ghost';
      gh.dataset.t = tr('Rechtsklick: Komponente setzen');
      g.append(gh);
      const place = async (xy) => {
        if (document.querySelector('dialog')) return;
        gh.style.display = 'none';
        const pm = document.createElement('div');
        pm.className = 'ghost fix';
        pm.style.cssText = `left:${xy.x * 100}%;top:${xy.y * 100}%`;
        g.append(pm);
        try {
          // One merged dropdown: existing unplaced components first, then "— neue Komponente —" with the categories.
          const un = cur.filter((c) => c[px] == null && viewAllows(v, c.category)),
            o = await form('Komponente hier platzieren', [
              [
                'ex',
                'Komponente',
                'select',
                [
                  ...(un.length
                    ? [
                        {
                          group: 'Bereits angelegt (noch nicht platziert)',
                          items: un.map((c) => c.id + ' · ' + c.category + (c.model ? ' ' + c.model : '')),
                        },
                      ]
                    : []),
                  { group: '— neue Komponente —', items: catsFor(b).filter((k) => viewAllows(v, k)) },
                ],
              ],
            ]);
          if (!o) return;
          const id = /^\d+ · /.test(o.ex) ? parseInt(o.ex) : 0;
          if (id) {
            await api('/components/' + id, 'PUT', part(xy));
            route();
          } else await editComp(b.id, o.ex, null, part(xy));
        } finally {
          pm.remove();
        }
      };
      g.addEventListener('pointermove', (e) => {
        if (!E || e.pointerType == 'touch') return;
        const on = !e.target.classList.contains('mk') && !document.querySelector('dialog');
        gh.style.display = on ? 'block' : 'none';
        if (on) {
          const q = pos(e);
          gh.style.left = q.x * 100 + '%';
          gh.style.top = q.y * 100 + '%';
        }
      });
      g.addEventListener('pointerleave', () => (gh.style.display = 'none'));
      g.onclick = async (e) => {
        if (S.place && PV == v && !e.target.classList.contains('mk')) {
          await api('/components/' + S.place, 'PUT', part(pos(e)));
          S.place = null;
          S.placeV = null;
          route();
        }
      };
      g.oncontextmenu = (e) => {
        if (!E) return;
        e.preventDefault();
        if (!e.target.classList.contains('mk')) place(pos(e));
      };
      let tm;
      g.onpointerdown = (e) => {
        if (E && e.pointerType == 'touch' && !e.target.classList.contains('mk')) {
          const xy = pos(e);
          tm = setTimeout(() => place(xy), 550);
        }
      };
      g.onpointerup = g.onpointermove = g.onpointercancel = () => clearTimeout(tm);
      g.querySelectorAll('.mk').forEach((m) => {
        let mv = false;
        if (!E) m.onclick = () => showC(byId(m.dataset.id), v);
        m.onpointerdown = (e) => {
          e.preventDefault();
          if (!E) return;
          m.setPointerCapture(e.pointerId);
          mv = false;
          const r = g.getBoundingClientRect();
          m.onpointermove = (ev) => {
            mv = true;
            m.style.left = Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100)) + '%';
            m.style.top = Math.min(100, Math.max(0, ((ev.clientY - r.top) / r.height) * 100)) + '%';
          };
          m.onpointerup = async () => {
            m.onpointermove = m.onpointerup = null;
            m.onclick = null;
            const c = byId(m.dataset.id);
            if (mv) await api('/components/' + c.id, 'PUT', { [px]: parseFloat(m.style.left) / 100, [py]: parseFloat(m.style.top) / 100 });
            else showC(c, v);
          };
        };
      });
    });
  },
  komponenten(d, cur, b) {
    const arch = d.components.filter((c) => c.archived),
      cats = [...new Set(d.components.map((c) => c.category))].sort((a, b) => a.localeCompare(b, 'de'));
    $('#tab').innerHTML =
      `<div class="row"><h3 id="cnh">Verbaute Komponenten (${cur.length})</h3><div class="row l">${arch.length ? `<button class="g" id="sa">${S.showArch ? 'Archivierte ausblenden' : 'Archivierte anzeigen (' + arch.length + ')'}</button>` : ''}<button id="ac">+ Komponente</button></div></div>` +
      `<div class="row l" style="margin:10px 0;gap:8px"><input id="cq" type="search" placeholder="Komponenten durchsuchen…" style="flex:1;min-width:180px" value="${esc(S.cq || '')}"><select id="cc" style="width:auto"><option value="">Alle Kategorien</option>${cats.map((k) => `<option ${S.cc == k ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></div><div id="cl"></div>`;
    // Filter by category and free text over the main fields of a component.
    const draw = () => {
      S.cq = $('#cq').value;
      S.cc = $('#cc').value;
      const q = S.cq.trim().toLowerCase(),
        hit = (c) =>
          (!S.cc || c.category == S.cc) &&
          (!q ||
            [
              c.category,
              c.manufacturer,
              c.model,
              c.kind,
              c.part_no,
              c.serial,
              c.comment,
              ...Object.values(c.props || {}),
            ]
              .join(' ')
              .toLowerCase()
              .includes(q)),
        L = cur.filter(hit),
        A2 = S.showArch ? arch.filter(hit) : [];
      $('#cnh').textContent = tr('Verbaute Komponenten (' + L.length + ')');
      $('#cl').innerHTML =
        (L.length > 1
          ? `<div style="margin:4px 0 8px"><button class="s g" id="cxa">${L.every((c) => (S.cx || new Set()).has(c.id)) ? 'Alle einklappen' : 'Alle ausklappen'}</button></div>`
          : '') +
        (L.map((c) => compCard(c, true, cbtn(c))).join('') ||
          `<p class=mu>${cur.length ? 'Keine Treffer.' : 'Noch keine Komponenten.'}</p>`) +
        (A2.length
          ? `<h3 style="margin-top:20px">Archivierte Komponenten (${A2.length})</h3>${A2.map((c) => compCard(c, true)).join('')}`
          : '');
      const xa = $('#cxa');
      if (xa)
        xa.onclick = () => {
          const X = (S.cx = S.cx || new Set()),
            all = L.every((c) => X.has(c.id));
          L.forEach((c) => (all ? X.delete(c.id) : X.add(c.id)));
          draw();
        };
    };
    ['cq', 'cc'].forEach((i) => ($('#' + i).oninput = draw));
    // Arrow: show/hide details and buttons of one component (state is kept in S.cx).
    const flip = (t) => {
      const id = +t.dataset.cid,
        X = (S.cx = S.cx || new Set()),
        o = !X.has(id);
      o ? X.add(id) : X.delete(id);
      t.setAttribute('aria-expanded', o);
      t.querySelector('.car').textContent = o ? '▾' : '▸';
      t.nextElementSibling.hidden = !o;
    };
    $('#cl').addEventListener('click', (e) => {
      const t = e.target.closest('.ctog');
      if (t) flip(t);
    });
    $('#cl').addEventListener('keydown', (e) => {
      const t = e.target.closest('.ctog');
      if (t && (e.key == 'Enter' || e.key == ' ')) {
        e.preventDefault();
        flip(t);
      }
    });
    draw();
    $('#ac').onclick = () => addComp(b.id);
    const sa = $('#sa');
    if (sa)
      sa.onclick = () => {
        S.showArch = !S.showArch;
        route();
      };
  },
  wartungen(d, cur, b) {
    const due = Object.fromEntries(d.due.map((i) => [i.id, i.state])),
      thisYear = String(new Date().getFullYear());
    // Sorting: date (newest first by default) or cost; years are collapsible when sorted by date.
    S.mSort = S.mSort || 'date-desc';
    S.mYears = S.mYears || {};
    // Selected entries for the PDF export (kept across redraws).
    const MSEL = (S.mSel = new Set([...(S.mSel || [])].filter((i) => d.maintenance.some((m) => m.id == i)))),
      mDocs = (m) => {
        const L = d.documents.filter((x) => x.maint_id == m.id);
        return L.length
          ? `<div class="facts" style="margin-top:4px">${L.map((x) => `<a class="dl" style="max-width:220px" href="/api/documents/${x.id}/download" title="${esc(x.name)}">📎 ${esc(x.name)}</a>`).join('')}</div>`
          : '';
      },
      mComps = (m) => {
        const ids = m.component_ids?.length ? m.component_ids : m.component_id ? [m.component_id] : [],
          n = ids.map((i) => d.components.find((c) => c.id == i)?.category).filter(Boolean);
        return n.length ? `<div class="mu" style="font-size:12px">${esc(n.join(', '))}</div>` : '';
      };
    const arrow = (k) => (S.mSort == k + '-desc' ? ' ▼' : S.mSort == k + '-asc' ? ' ▲' : ''),
      row = (m) =>
        `<tr><td><input type="checkbox" class="msel" data-id="${m.id}" ${MSEL.has(m.id) ? 'checked' : ''} style="width:auto;margin:0" aria-label="Auswählen"></td><td>${fd(m.date)}</td><td>${m.km != null ? nu(m.km, 'km') : ''}</td><td>${esc(m.kind)}${due[m.id] && due[m.id] != 'green' ? ` <span class="badge ${due[m.id]}" style="position:static">${due[m.id] == 'red' ? 'überfällig' : 'bald fällig'}</span>` : ''}</td><td>${mComps(m)}${esc(m.description)}${ckSum(m)}${mDocs(m)}</td><td>${m.cost != null ? eur(m.cost) : ''}</td><td><button class="s g" onclick="M.pdf([${m.id}])" title="Als PDF herunterladen">PDF</button> <button class="s g" onclick="M.ed(${m.id})">✎</button> <button class="s d" onclick="M.rm(${m.id})">✕</button></td></tr>`;
    const draw = () => {
      const [key, dir] = S.mSort.split('-'),
        k = dir == 'asc' ? 1 : -1,
        L = [...d.maintenance].sort((p, q) =>
          key == 'cost'
            ? // entries without cost always go last
              p.cost == null || q.cost == null
              ? (p.cost == null) - (q.cost == null)
              : k * (p.cost - q.cost) || q.date.localeCompare(p.date)
            : k * p.date.localeCompare(q.date) || k * (p.id - q.id)
        );
      let rows = '';
      if (key == 'cost') rows = L.map(row).join('');
      else {
        const years = [...new Set(L.map((m) => (m.date || '').slice(0, 4)))],
          // the current year is expanded by default (or the newest year if there is no entry this year)
          def = years.includes(thisYear) ? thisYear : [...years].sort().pop();
        for (const y of years) {
          const ms = L.filter((m) => (m.date || '').slice(0, 4) == y),
            open = S.mYears[y] ?? y == def,
            sum = ms.reduce((a, m) => a + (m.cost || 0), 0);
          rows += `<tr class="yr" data-y="${y}" style="cursor:pointer"><td colspan="7"><b>${open ? '▾' : '▸'} ${y || '–'}</b> <span class="mu">· ${ms.length} ${ms.length == 1 ? 'Wartung' : 'Wartungen'}${sum ? ' · ' + eur(sum) : ''}</span></td></tr>${open ? ms.map(row).join('') : ''}`;
        }
      }
      $('#tab').innerHTML =
        `<div class="card"><div class="row"><h3>Wartungsprotokoll</h3><div class="row l"><button class="g" id="mpdf"></button><button id="am">+ Wartung eintragen</button></div></div><div class="tw"><table><tr><th><input type="checkbox" id="msa" style="width:auto;margin:0" aria-label="Alle auswählen"></th><th><a href="#" data-s="date" style="color:inherit">Datum${arrow('date')}</a></th><th>km</th><th>Art</th><th>Notiz</th><th><a href="#" data-s="cost" style="color:inherit">Kosten (€)${arrow('cost')}</a></th><th></th></tr>${rows}</table></div></div>`;
      $('#am').onclick = () => M.form(b.id);
      // PDF export: the ticked entries, or all entries if none is ticked.
      const sync = () => {
        $('#mpdf').textContent = MSEL.size ? `Auswahl als PDF (${MSEL.size})` : 'Alle als PDF';
        const vis = [...document.querySelectorAll('.msel')];
        $('#msa').checked = vis.length > 0 && vis.every((e) => MSEL.has(+e.dataset.id));
      };
      document.querySelectorAll('.msel').forEach(
        (e) =>
          (e.onchange = () => {
            e.checked ? MSEL.add(+e.dataset.id) : MSEL.delete(+e.dataset.id);
            sync();
          })
      );
      $('#msa').onchange = (e) => {
        document.querySelectorAll('.msel').forEach((x) => {
          x.checked = e.target.checked;
          e.target.checked ? MSEL.add(+x.dataset.id) : MSEL.delete(+x.dataset.id);
        });
        sync();
      };
      $('#mpdf').onclick = () => M.pdf([...MSEL]);
      sync();
      document.querySelectorAll('#tab [data-s]').forEach(
        (a) =>
          (a.onclick = (e) => {
            e.preventDefault();
            const f = a.dataset.s;
            // first click: date newest first / cost highest first; second click reverses
            S.mSort = S.mSort == f + '-desc' ? f + '-asc' : f + '-desc';
            draw();
          })
      );
      document.querySelectorAll('#tab tr.yr').forEach(
        (r) =>
          (r.onclick = () => {
            const y = r.dataset.y,
              years = [...new Set(L.map((m) => (m.date || '').slice(0, 4)))],
              def = years.includes(thisYear) ? thisYear : [...years].sort().pop();
            S.mYears[y] = !(S.mYears[y] ?? y == def);
            draw();
          })
      );
    };
    draw();
  },
  historie(d) {
    const ev = [
      ...d.components.map((c) => ({ t: c.installed || '', h: compCard(c) })),
      ...d.maintenance.map((m) => ({
        t: m.date,
        h: `<div class="hl"><b>${esc(m.kind)}</b> · ${fd(m.date)}<div class="mu">${esc(m.description)}</div></div>`,
      })),
    ].sort((a, b) => b.t.localeCompare(a.t));
    $('#tab').innerHTML = ev.map((e) => e.h).join('') || '<p class=mu>Noch keine Einträge.</p>';
  },
  dokumente(d, cur, b) {
    const D = d.documents,
      cn = (id) => d.components.find((c) => c.id == id)?.category || '';
    $('#tab').innerHTML =
      `<div class="row"><h3>Dokumente</h3><button id="ud">+ Dokument hochladen</button></div><div class="row l" style="margin:10px 0;gap:8px"><input id="dq" type="search" placeholder="Dokumente durchsuchen…" style="flex:1;min-width:180px"><select id="dc" style="width:auto"><option value="">Alle Kategorien</option>${DOCCATS.map((k) => `<option>${k}</option>`).join('')}</select><select id="dk" style="width:auto"><option value="">Alle Komponenten</option>${[...new Set(D.filter((x) => x.component_id).map((x) => x.component_id))].map((i) => `<option value="${i}">${esc(cn(i))}</option>`).join('')}</select></div><div class="row l" id="dsel" style="margin-bottom:6px"><label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" id="dall" style="width:auto;margin:0"> Alle auswählen</label><button class="s g" id="dzip">ZIP herunterladen</button></div><div id="dl"></div>`;
    // Selected document ids (kept while filtering).
    const SEL = new Set();
    const draw = () => {
      const q = $('#dq').value.trim().toLowerCase(),
        cat = $('#dc').value,
        ck = $('#dk').value;
      const F = D.filter(
        (x) =>
          (!cat || x.category == cat) &&
          (!ck || x.component_id == ck) &&
          (!q || [x.name, x.category, cn(x.component_id), fd(x.created)].join(' ').toLowerCase().includes(q))
      );
      $('#dl').innerHTML =
        DOCCATS.map((k) => [k, F.filter((x) => x.category == k)])
          .filter((g) => g[1].length)
          .map(
            ([k, l]) =>
              `<h4 class="mu">${k}</h4>` +
              l
                .map(
                  (x) =>
                    `<div class="hl row" style="flex-wrap:nowrap"><input type="checkbox" class="dsel" data-id="${x.id}" ${SEL.has(x.id) ? 'checked' : ''} style="width:auto;margin:0 10px 0 0;flex:none" aria-label="Auswählen"><span style="min-width:0;flex:1"><span class="dl" style="display:block;max-width:100%" title="${esc(x.name)}">${esc(x.name)}</span><span class="mu">${(x.size / 1024).toFixed(0)} KB${x.component_id ? ' · ' + esc(cn(x.component_id)) : ''} · ${fd(x.created)}</span></span><span style="flex:none"><a class="btn" href="/api/documents/${x.id}/download">Download</a> <button class="s d" onclick="DOC.rm(${x.id})">Löschen</button></span></div>`
                )
                .join('')
          )
          .join('') || `<p class=mu>${D.length ? 'Keine Treffer.' : 'Noch keine Dokumente.'}</p>`;
    };
    ['dq', 'dc', 'dk'].forEach((i) => ($('#' + i).oninput = draw));
    // Selection: tick single documents or all shown ones; the ZIP holds the selection (or all documents if nothing is ticked).
    const shown = () => [...document.querySelectorAll('.dsel')].map((e) => +e.dataset.id),
      sync = () => {
        const s = shown();
        $('#dall').checked = s.length > 0 && s.every((i) => SEL.has(i));
        $('#dzip').textContent = SEL.size
          ? `Auswahl als ZIP herunterladen (${SEL.size})`
          : 'Alle als ZIP herunterladen';
        $('#dsel').style.display = D.length ? '' : 'none';
      };
    $('#dl').addEventListener('change', (e) => {
      if (e.target.classList.contains('dsel')) {
        e.target.checked ? SEL.add(+e.target.dataset.id) : SEL.delete(+e.target.dataset.id);
        sync();
      }
    });
    $('#dall').onchange = (e) => {
      shown().forEach((i) => (e.target.checked ? SEL.add(i) : SEL.delete(i)));
      document.querySelectorAll('.dsel').forEach((x) => (x.checked = e.target.checked));
      sync();
    };
    $('#dzip').onclick = () => {
      const a = document.createElement('a');
      a.href = `/api/bikes/${b.id}/documents/zip` + (SEL.size ? '?ids=' + [...SEL].join(',') : '');
      document.body.append(a);
      a.click();
      a.remove();
    };
    ['dq', 'dc', 'dk'].forEach((i) => $('#' + i).addEventListener('input', sync));
    draw();
    sync();
    $('#ud').onclick = () => DOC.up(b.id, cur);
  },
  statistiken(d, cur, b) {
    const t = d.totals,
      yr = (s) => (s || '').slice(0, 4),
      Y = {},
      add = (y, k, v) => {
        if (!y || !v) return;
        Y[y] ??= { w: 0, k: 0, a: 0 };
        Y[y][k] += v;
      };
    d.maintenance.forEach((m) => add(yr(m.date), 'w', m.cost));
    d.components.forEach((c) => add(yr(c.purchase_date || c.installed), 'k', c.price));
    add(yr(b.purchase_date), 'a', b.price);
    const ys = Object.keys(Y).sort(),
      chg = {};
    d.components
      .filter((c) => c.archived && c.removed)
      .forEach((c) => (chg[yr(c.removed)] = (chg[yr(c.removed)] || 0) + 1));
    const days = [...new Set(d.components.flatMap((c) => [c.installed, c.removed]).filter(Boolean))].sort(),
      wt = days.map((day) => [
        fd(day),
        d.components
          .filter((c) => c.weight && c.installed <= day && (!c.removed || c.removed > day))
          .reduce((s, c) => s + c.weight, 0) / 1000,
      ]);
    $('#tab').innerHTML =
      `<div class="kvs">${kv('Anschaffung', eur(t.purchase))}${kv('Komponenten', t.components ? eur(t.components) : '')}${kv('Wartung & Reparatur', t.maintenance ? eur(t.maintenance) : '')}${kv('Gesamtkosten', t.total ? eur(t.total) : '')}${kv('Kosten pro km', t.per_km ? eur(t.per_km) : '')}${kv('Berechnetes Gewicht', t.weight ? nu(t.weight / 1000, 'kg') : '')}${kv('Komponentenwechsel', Object.values(chg).reduce((a, b) => a + b, 0) || '')}${kv('Laufleistung', nu(b.km, 'km'))}</div>
  ${bars(
    'Wartungskosten pro Jahr',
    ys.map((y) => [y, Y[y].w]),
    '€'
  )}${bars(
    'Gesamtkosten pro Jahr',
    ys.map((y) => [y, Y[y].w + Y[y].k + Y[y].a]),
    '€'
  )}${bars('Komponentenwechsel pro Jahr', Object.entries(chg), '')}${bars('Gewichtsentwicklung nach Wechseln', wt, ' kg')}` ||
      '<p class=mu>Noch keine Daten.</p>';
  },
};
// Colour swatch markup.
const colorHtml = (b) =>
  (b.color_hex
    ? `<span style="display:inline-block;width:14px;height:14px;border-radius:50%;background:${esc(b.color_hex)};border:1px solid var(--bd);vertical-align:-2px;margin-right:6px"></span>`
    : '') + esc(b.color_name || '');
// Next due item of a component (for the card badge).
const nextDue = (c) => {
  if (c.archived) return '';
  const du = S.d?.due.find((i) => i.id === 'c' + c.id),
    col = du?.state == 'red' ? '#e33' : du?.state == 'yellow' ? '#d49a00' : 'inherit';
  return (
    (c.interval_value ? `<span>Wartungsintervall: ${c.interval_value} ${c.interval_unit}</span>` : '') +
    (du
      ? `<span style="color:${col}">${du.state == 'red' ? '⚠ ' : ''}Nächste Wartung: ${du.due_date ? fd(du.due_date) : nu(du.due_km, 'km')}</span>`
      : '')
  );
};
// Current accent colour.
const acc = () => localStorage.getItem('bl_accent') || '#2f80ff';
// True when a component has an overdue item.
const isOd = (d, c) => d.due.some((i) => i.state == 'red' && i.component_id && i.component_id == c.id);
// Document categories for filtering.
const DOCCATS = [
  'Kaufbeleg',
  'Bedienungsanleitung',
  'Garantieunterlagen',
  'Rechnung',
  'Wartungsbeleg',
  'Sonstiges',
];
// Simple horizontal bar chart used on the statistics tab.
const bars = (title, data, u) => {
  data = data.filter((x) => x[1]);
  if (!data.length) return '';
  const mx = Math.max(...data.map((x) => x[1]));
  return `<div class="card" style="margin-bottom:14px"><h3>${title}</h3>${data.map(([l, v]) => `<div class="row l" style="flex-wrap:nowrap;margin:6px 0"><span class="mu" style="width:80px;flex:none;font-size:13px">${l}</span><div style="flex:1;background:var(--bg);border-radius:6px"><div style="width:${Math.max(3, (v / mx) * 100)}%;background:var(--ac);height:18px;border-radius:6px"></div></div><b style="width:90px;flex:none;text-align:right;font-size:13px">${u == '€' ? eur(v) : (+v.toFixed(2)).toLocaleString(LOC) + u}</b></div>`).join('')}</div>`;
};
