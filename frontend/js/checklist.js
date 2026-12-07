/**
 * Checklist data shared by the maintenance dialog and the wear tab.
 * Data comes from /checklist.json (edit it directly; format described in the README).
 */
// Cached checklist definition.
let CL = null;
// Fetch the checklist once.
const loadCL = async () => CL || (CL = await (await fetch('/checklist.json')).json());
// Active tags for a bike and the chosen component c (cur = installed components of the bike).
// Items without tags always apply; items with tags apply when all their tags are active.
const insTags = (b, cur = [], c = null) => {
  const e = equip(b),
    t = new Set(),
    pr = (c && c.props) || {},
    cat = c ? c.category : '';
  t.add(e.drive == 'Riemenantrieb' ? 'RIEMEN' : 'KETTE');
  t.add(e.gearing == 'Nabenschaltung' ? 'NABENSCHALTUNG' : 'KETTENSCHALTUNG');
  t.add(e.brake.includes('Felgen') ? 'FELGENBREMSE' : 'SCHEIBENBREMSE');
  if (e.brake.startsWith('Hydraulische')) ['HYDRAULIK', 'MINERALOEL'].forEach((x) => t.add(x));
  if ((b.type || '').startsWith('Mountainbike')) t.add('FEDERUNG');
  if (e.ebike) {
    t.add('E-BIKE');
    t.add(b.motor_type == 'Nabenmotor' ? 'HECKMOTOR' : 'MITTELMOTOR');
  }
  // Material / tubeless come from the chosen component itself.
  if (pr.Material == 'Carbon') t.add('CARBON');
  else if (c) t.add('OHNE_CARBON');
  // Hub: axle type decides which axle check is shown (unset: generic axle check).
  if (cat == 'Naben')
    t.add({ Steckachse: 'STECKACHSE', Schnellspanner: 'SCHNELLSPANNER', Vollachse: 'VOLLACHSE' }[pr.Achstyp] || 'ACHSE_OFFEN');
  if (pr.Tubeless == 'ja') t.add('TUBELESS');
  // Shifting parts: "Züge und Hüllen" only without electronic shifting; brake: only with a mechanical brake.
  const elec = cur.some((x) => x.category == 'Schaltwerk' && x.props && x.props.Elektronisch);
  if (elec) t.add('ELEKTRONISCH');
  if (cat == 'Bremsanlage' ? e.brake.startsWith('Mechanische') : !elec) t.add('MECHANISCH');
  return t;
};
