/**
 * Maintenance log: entry form, checklist dialog (A/B items filtered by component), actions.
 */
// Warranty line for a component.
const warrHtml = (w) =>
  fd(w.end) +
  ` <span style="color:${w.state == 'expired' ? '#e33' : w.state == 'soon' ? '#d49a00' : 'inherit'}">${tr({ valid: 'Garantie gültig', soon: 'Garantie läuft bald ab', expired: 'Garantie abgelaufen' }[w.state])}</span>`;
// Kinds of maintenance entries; only "Service" has a checklist.
const MKINDS = ['Service', 'Reparatur', 'Reinigung', 'Sonstiges'];
// Maintenance form fields: kind first, then the components (several allowed), then the details.
// comps / cl are custom fields (see form()) built by M.comps and M.cl.
const MF = (comps, cl, docs) => [
  ['kind', 'Art', 'select', MKINDS],
  ['component_ids', 'Komponenten (optional)', 'custom', comps],
  ['date', 'Datum', 'date'],
  ['km', 'Kilometerstand (km)', 'number'],
  ['hours', 'Betriebsstunden (h)', 'number'],
  ['description', 'Notiz', 'area'],
  ['checklist', '', 'custom', cl],
  ['parts', 'Ersatzteile'],
  ['cost', 'Kosten (€)', 'number'],
  ['labor_h', 'Arbeitszeit (h)', 'number'],
  ['docs', 'Dokumente', 'custom', docs],
];
// Summary of checklist results (done / not done / n.a.).
const ckSum = (m) => {
  const e = Object.values(m.checklist || {});
  if (!e.length) return '';
  const n = (k) => e.filter((x) => x == k).length;
  return `<div class="mu" style="font-size:12px"><a href="#" onclick="M.cv(${m.id});return false">Checkliste: ${n('ok')} erledigt · ${n('no')} nicht erledigt · ${n('na')} nicht zutreffend</a></div>`;
};
// Checklist result states.
const CKL = [
  ['ok', 'Erledigt'],
  ['no', 'Nicht erledigt'],
  ['na', 'Nicht zutreffend'],
];
// Resolve a checklist item id to its text.
const ckName = (CLD, id) => {
  for (const g of CLD.rhythm) for (const i of g.items) if (i.id == id) return i.name;
  return id;
};
// Maintenance actions: cl checklist dialog, form create/edit, ed edit, rm delete.
const M = {
  // Documents of an entry (receipt, photo, ...): upload several files, remove attached ones.
  docs(d, box, v) {
    const old = (S.d.documents || []).filter((x) => v.id && x.maint_id == v.id),
      rm = new Set();
    box.innerHTML = `<div class="mu" style="font-size:12px;margin-bottom:4px">Dokumente (Beleg, Bild, …)</div>${old.map((x) => `<div class="row l" style="gap:8px;margin-bottom:4px"><a class="dl" style="max-width:260px" href="/api/documents/${x.id}/download" title="${esc(x.name)}">📎 ${esc(x.name)}</a><label style="display:flex;gap:4px;align-items:center;margin:0;font-size:13px"><input type="checkbox" data-rm="${x.id}" style="width:auto;margin:0"> entfernen</label></div>`).join('')}<input type="file" class="mfile" multiple accept=".pdf,.jpg,.jpeg,.png,.webp" style="width:auto;max-width:100%"><div class="mu" style="font-size:12px;margin-top:4px">PDF, JPG, PNG oder WEBP, je max. 20 MB. Mehrere Dateien möglich.</div>`;
    box
      .querySelectorAll('[data-rm]')
      .forEach((e) => (e.onchange = () => (e.checked ? rm.add(+e.dataset.rm) : rm.delete(+e.dataset.rm))));
    return () => ({ files: [...box.querySelector('.mfile').files], remove: [...rm] });
  },
  // Component chooser (checkboxes, several allowed). Returns a getter for the chosen ids.
  comps(d, box, cur, v, ctx) {
    const sel = new Set(v.component_ids || []);
    box.innerHTML = cur.length
      ? `<div class="mu" style="font-size:12px;margin-bottom:4px">Komponenten (optional)</div><div class="cmpbox" style="max-height:170px;overflow:auto;border:1px solid var(--bd,#ccc);border-radius:8px;padding:6px 10px;display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:2px 12px">${cur.map((c) => `<label style="display:flex;gap:6px;align-items:center;margin:0;font-size:14px"><input type="checkbox" data-c="${c.id}" ${sel.has(c.id) ? 'checked' : ''} style="width:auto;margin:0"> ${esc(c.category)}${c.model ? ' <span class="mu">' + esc(c.model) + '</span>' : ''}</label>`).join('')}</div>`
      : '<div class="mu" style="font-size:13px">Keine Komponenten angelegt.</div>';
    box.querySelectorAll('input[data-c]').forEach(
      (e) =>
        (e.onchange = () => {
          e.checked ? sel.add(+e.dataset.c) : sel.delete(+e.dataset.c);
          ctx.change();
        })
    );
    ctx.ids = () => cur.filter((c) => sel.has(c.id));
    return () => [...sel].filter((i) => cur.some((c) => c.id == i));
  },
  // Checklist: only for kind "Service"; one block per chosen component with its matching check points.
  cl(d, box, b, cur, v, ctx) {
    const st = { ...(v.checklist || {}) };
    let CLD = null,
      vis = null,
      changed = false;
    box.innerHTML = `<label style="display:flex;gap:8px;align-items:center;cursor:pointer"><input type="checkbox" class="clon" style="width:auto;margin:0"> <b>Checkliste anzeigen</b></label><div class="clbody" style="display:none;margin-top:8px"></div>`;
    box.style.display = 'none';
    const on = box.querySelector('.clon'),
      body = box.querySelector('.clbody'),
      kindSel = d.querySelector('[name=kind]');
    const row = (it) =>
      `<div class="ci" style="flex-wrap:wrap"><div style="flex:1;min-width:200px"><div>${esc(it.name)}</div>${it.how ? `<div class="mu" style="font-size:12px"><span>${esc(it.how)}</span>${it.limit && it.limit != '–' ? ' – <span>' + esc(it.limit) + '</span>' : ''}</div>` : ''}</div><div style="display:flex;gap:12px;flex-wrap:wrap">${CKL.map(([k, l]) => `<label style="display:flex;gap:4px;align-items:center;font-size:13px;white-space:nowrap;margin:0"><input type="checkbox" data-id="${it.id}" data-s="${k}" ${st[it.id] == k ? 'checked' : ''} style="width:auto;margin:0"> ${l}</label>`).join('')}</div></div>`;
    // Check points of one component.
    const items = (c) => {
      const act = insTags(b, cur, c),
        app = (it) => !(it.tags || []).length || it.tags.every((t) => act.has(t)),
        A = CLD.rhythm.filter((g) => ['monat', 'quartal', 'halbjahr', 'jahr'].includes(g.id));
      return [
        ...A.flatMap((g) => g.items.filter((it) => app(it) && (it.cats || []).includes(c.category))),
      ];
    };
    const draw = () => {
      const service = kindSel.value == 'Service',
        seen = new Set(),
        blocks = [];
      // Items shared by several components are shown once (under the first component).
      if (CLD && service)
        for (const c of ctx.ids()) {
          const its = items(c).filter((i) => !seen.has(i.id) && seen.add(i.id));
          if (its.length) blocks.push([c, its]);
        }
      vis = new Set(blocks.flatMap(([, l]) => l.map((i) => i.id)));
      box.style.display = blocks.length ? '' : 'none';
      if (!blocks.length || !on.checked) {
        body.style.display = 'none';
        return;
      }
      body.style.display = 'block';
      let h = `<div style="max-height:45vh;overflow:auto;padding-right:4px">`;
      for (const [c, its] of blocks)
        h +=
          (blocks.length > 1
            ? `<div class="mu" style="font-size:13px;margin:10px 0 2px">${esc(c.category)}${c.model ? ' · ' + esc(c.model) : ''}</div>`
            : '') + its.map(row).join('');
      const all = [...vis];
      h +=
        (all.length > 1
          ? `<button type="button" class="s g" data-allok="${all.join(',')}" style="margin:8px 0">Alle als erledigt markieren</button>`
          : '') + '</div>';
      body.innerHTML = h;
      body.querySelectorAll('input[data-id]').forEach(
        (e) =>
          (e.onchange = () => {
            const id = e.dataset.id;
            if (e.checked) {
              st[id] = e.dataset.s;
              body.querySelectorAll(`input[data-id="${id}"]`).forEach((o) => {
                if (o !== e) o.checked = false;
              });
            } else delete st[id];
          })
      );
      body.querySelectorAll('[data-allok]').forEach(
        (e) =>
          (e.onclick = () =>
            e.dataset.allok.split(',').forEach((id) => {
              st[id] = 'ok';
              body
                .querySelectorAll(`input[data-id="${id}"]`)
                .forEach((o) => (o.checked = o.dataset.s == 'ok'));
            }))
      );
    };
    on.onchange = draw;
    ctx.change = () => {
      changed = true;
      draw();
    };
    kindSel.addEventListener('change', ctx.change);
    if (Object.keys(st).length) on.checked = true;
    loadCL().then((x) => {
      CLD = x;
      draw();
    });
    // After kind or components were changed, entries that do not belong to the new selection are dropped.
    return () =>
      kindSel.value != 'Service'
        ? {}
        : Object.fromEntries(Object.entries(st).filter(([k]) => !(changed && vis && !vis.has(k))));
  },
  // PDF of the maintenance log: the given entry ids, or all entries when the list is empty.
  async pdf(ids) {
    const r = await fetch(`/api/bikes/${S.d.bike.id}/maintenance-pdf`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids, lang: LANG, numfmt: NF, datefmt: DFMT, currency: CSYM }),
    });
    if (!r.ok) return toast(tr(await errText(r)));
    const name = (r.headers.get('Content-Disposition') || '').match(/filename="([^"]+)"/);
    saveBlob(await r.blob(), name ? name[1] : 'wartungen.pdf');
  },
  async cv(id) {
    const m = S.d.maintenance.find((x) => x.id == id),
      CLD = await loadCL(),
      ent = Object.entries(m.checklist || {});
    modal(
      `<h3>Checkliste · ${fd(m.date)} · ${esc(m.kind || '')}</h3>${CKL.map(([k, l]) => {
        const L = ent.filter((e) => e[1] == k);
        return L.length
          ? `<h4 class="mu">${l} (${L.length})</h4><ul>${L.map((e) => `<li>${esc(ckName(CLD, e[0]))}</li>`).join('')}</ul>`
          : '';
      }).join('')}<button class="s g" onclick="this.closest('dialog').close()">Schließen</button>`
    );
  },
  async form(bid, m) {
    const cur = S.d.components.filter((c) => !c.archived),
      v = m
        ? {
            ...m,
            component_ids: m.component_ids?.length ? m.component_ids : m.component_id ? [m.component_id] : [],
          }
        : { date: new Date().toISOString().slice(0, 10), kind: 'Service' };
    // ctx connects the component chooser and the checklist (both are custom fields of the dialog).
    const ctx = { ids: () => [], change: () => {} };
    const o = await form(
      m ? 'Wartung bearbeiten' : 'Wartung eintragen',
      MF(
        (d, box) => M.comps(d, box, cur, v, ctx),
        (d, box) => M.cl(d, box, S.d.bike, cur, v, ctx),
        (d, box) => M.docs(d, box, v)
      ),
      v
    );
    if (!o) return;
    const { docs, ...body } = o;
    const r = m
      ? (await api('/maintenance/' + m.id, 'PUT', body), { id: m.id })
      : await api('/maintenance', 'POST', { ...body, bike_id: bid });
    for (const id of docs.remove) await api('/documents/' + id, 'DELETE');
    const bad = [];
    for (const f of docs.files) {
      const fd = new FormData();
      fd.append('file', f);
      fd.append('category', 'Wartungsbeleg');
      fd.append('maint_id', r.id);
      const u = await fetch(`/api/bikes/${bid}/documents`, { method: 'POST', body: fd });
      if (!u.ok) bad.push(f.name + ': ' + tr(await errText(u)));
    }
    if (bad.length) toast(bad.join(' · '));
    route();
  },
  ed: (id) =>
    M.form(
      S.d.bike.id,
      S.d.maintenance.find((m) => m.id == id)
    ),
  rm: async (id) => {
    if (confirm(tr('Wartungseintrag löschen?'))) {
      await api('/maintenance/' + id, 'DELETE');
      route();
    }
  },
};
