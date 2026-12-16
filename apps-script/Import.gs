/**
 * นำเข้าข้อมูลเก่าจากไฟล์ AppSheet (Google Sheet เดิม) → โครงสร้างใหม่  (รันจากตัวแก้ไข Apps Script เท่านั้น)
 *
 * 1) Script Properties → เพิ่ม LEGACY_ID = ID ของไฟล์เดิม (ส่วนกลางของลิงก์ .../spreadsheets/d/<ID>/edit)
 * 2) รัน previewImport → ดูชีต "รายงานนำเข้า" (ยังไม่เขียนข้อมูลจริง)
 * 3) รัน runImport → เขียนข้อมูลจริง (ทำได้ครั้งเดียว ตอนฐานข้อมูลใหม่ยังไม่มีรายการ/ใบเบิก)
 *
 * หลักการ: ยอดคงเหลือเดิม = ยอดยกมา · ประวัติเบิก/รับเข้าเดิมนำมาใช้ทำสถิติ ไม่ตัดสต็อกซ้ำ
 * ชื่อชีต/หัวคอลัมน์ของไฟล์เดิม ตั้งใน APP.LEGACY (Code.gs)
 */

// ---------------------------------------------------------------- pure logic (ทดสอบใน tools/test_logic.js)
const MONTHS_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// วันที่จากชีตเดิม → 'yyyy-MM-dd' ('' ถ้าอ่านไม่ได้) · order = ลำดับของตัวเลขแบบ a/b/c: 'DMY' | 'MDY'
function parseLegacyDate_(v, order) {
  const ymd = (y, m, d) => {
    y = Number(y); m = Number(m); d = Number(d);
    if (y < 100) y += 2000;
    if (y > 2400) y -= 543;   // พ.ศ.
    const s = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    return isDate_(s) ? s : '';
  };
  if (v instanceof Date) return isNaN(v) ? '' : ymd(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v == null ? '' : v).trim();
  if (!s) return '';
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3})[A-Za-z]*[-\s/,]+(\d{2,4})$/);
  if (m && MONTHS_[m[2].toLowerCase()]) return ymd(m[3], MONTHS_[m[2].toLowerCase()], m[1]);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (m) return order === 'MDY' ? ymd(m[3], m[1], m[2]) : ymd(m[3], m[2], m[1]);
  return '';
}

function normSpace_(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

// "(ธ) ยาบรรเทาปวดลดไข้ (เม็ด)" → { code:'ธ', name:'ยาบรรเทาปวดลดไข้', unit:'เม็ด' }
// splitDetail (PPE): "หมวกนิรภัย-Visitor ป้อม 1" → name 'หมวกนิรภัย' + detail 'Visitor ป้อม 1'
function parseLegacyItemName_(raw, unitCol, splitDetail) {
  let s = normSpace_(raw), code = '', unit = normSpace_(unitCol), detail = '';
  let m = s.match(/^\(([^()]{1,4})\)\s*(.*)$/);
  if (m) { code = m[1].trim(); s = m[2].trim(); }
  m = s.match(/^(.*?)\s*\(([^()]{1,12})\)$/);
  if (m && (!unit || m[2].trim() === unit)) { s = m[1].trim(); unit = unit || m[2].trim(); }
  m = splitDetail ? s.match(/^(.+?)\s*-\s*(.+)$/) : null;
  if (m && !/^\d/.test(m[2])) { s = m[1].trim(); detail = m[2].trim(); }
  return { code: code, name: s, detail: detail, unit: unit };
}

// คีย์จับคู่ชื่อรายการเดิม (ไม่สนช่องว่างเกิน)
function legacyKey_(s) { return normSpace_(s).toLowerCase(); }

// จัดอาการพิมพ์อิสระเข้ากลุ่มสาเหตุด้วยคำค้น · คืน id หรือ ''
function matchReason_(text, reasons) {
  const s = normSpace_(text).toLowerCase().replace(/\s+/g, '');
  if (!s || /^\.+$/.test(s)) return '';
  for (let i = 0; i < reasons.length; i++) {
    const kws = String(reasons[i].keywords || '').split(',').map((k) => k.trim().toLowerCase().replace(/\s+/g, '')).filter(Boolean);
    if (kws.some((k) => s.indexOf(k) >= 0)) return reasons[i].id;
  }
  return '';
}

// ระยะห่างของข้อความ (ใช้หาชื่อที่น่าจะสะกดผิด)
function editDistance_(a, b) {
  a = String(a); b = String(b);
  if (Math.abs(a.length - b.length) > 2) return 99;
  const d = [];
  for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return d[a.length][b.length];
}

// คู่ชื่อที่ต่างกันแค่ 1–2 ตัวอักษร (ให้ผู้ดูแลตรวจ — ไม่รวมให้อัตโนมัติ)
function similarNames_(names) {
  const out = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) {
      const a = nameKey_(names[i]), b = nameKey_(names[j]);
      if (a !== b && a.length >= 5 && editDistance_(a, b) <= 2) out.push([names[i], names[j]]);
    }
  }
  return out;
}

// แถวเบิกเดิม (1 แถว = 1 รายการ) → ใบเบิก: วันเดียวกัน + คนเดียวกัน + อาการเดียวกัน (+หน่วยงานเดียวกัน) = 1 ใบ
function groupLegacyIssues_(rows) {
  const map = {}, out = [];
  rows.forEach((r) => {
    const k = [r.date, nameKey_(r.name), normSpace_(r.reason), normSpace_(r.dept)].join('|');
    if (!map[k]) { map[k] = { date: r.date, name: r.name, reason: normSpace_(r.reason), dept: normSpace_(r.dept), ack: r.ack, lines: [] }; out.push(map[k]); }
    map[k].lines.push({ item: r.item, unit: r.unit, qty: r.qty });
  });
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// ---------------------------------------------------------------- อ่านไฟล์เดิม
function legacyRows_(ss, spec) {
  const sh = ss.getSheetByName(spec.sheet);
  if (!sh) throw new Error('ไม่พบชีต "' + spec.sheet + '" ในไฟล์เดิม');
  const v = sh.getDataRange().getValues();
  const head = v[0].map((h) => normSpace_(h));
  const col = {};
  Object.keys(spec).forEach((k) => {
    if (k === 'sheet' || !spec[k]) return;
    const i = head.indexOf(normSpace_(spec[k]));
    if (i < 0) throw new Error('ไม่พบคอลัมน์ "' + spec[k] + '" ในชีต ' + spec.sheet);
    col[k] = i;
  });
  return v.slice(1).map((r) => { const o = {}; Object.keys(col).forEach((k) => { o[k] = r[col[k]]; }); return o; });
}

function legacyColumn_(ss, spec) {
  if (!spec) return [];
  const sh = ss.getSheetByName(spec.sheet);
  if (!sh) throw new Error('ไม่พบชีต "' + spec.sheet + '" ในไฟล์เดิม');
  const v = sh.getRange(1, spec.col, Math.max(1, sh.getLastRow()), 1).getValues().map((r) => normSpace_(r[0]));
  return (spec.skipFirst ? v.slice(1) : v).filter(Boolean);
}

// ---------------------------------------------------------------- แปลงทั้งหมด (ยังไม่เขียน) → { data, report }
function buildImport_(ss, now) {
  const L = APP.LEGACY, rep = [], warn = (sec, msg) => rep.push([sec, msg]);
  const today = now.slice(0, 10);

  // กลุ่ม (ค่าเริ่มต้นจาก setup + กลุ่มในไฟล์เดิม)
  const groups = readTable_('groups').map(strip_);
  const groupId = (name) => {
    name = normSpace_(L.GROUP_RENAME[normSpace_(name)] || name) || 'อื่นๆ';
    let g = groups.filter((x) => x.name === name)[0];
    if (!g) { g = { id: nextSeq_(APP.PREFIX + '-G', groups.map((x) => x.id), 2), name: name, icon: '', sort: groups.length + 1, active: true, _new: true }; groups.push(g); }
    return g.id;
  };

  // รายการ
  const items = [], byKey = {};
  legacyRows_(ss, L.ITEMS).forEach((r) => {
    if (!normSpace_(r.name)) return;
    const p = parseLegacyItemName_(r.name, r.unit, L.SPLIT_DETAIL);
    const exp = L.ITEMS.exp ? parseLegacyDate_(r.exp, L.ITEM_DATE_ORDER) : '';
    if (L.ITEMS.exp && normSpace_(r.exp) && !exp && !(r.exp instanceof Date)) warn('รายการ', 'อ่านวันหมดอายุไม่ได้: ' + p.name + ' = "' + r.exp + '"');
    const it = { id: nextSeq_(APP.PREFIX + '-', items.map((x) => x.id), 3), code: p.code, name: p.name, detail: p.detail, groupId: groupId(r.group), unit: p.unit,
      stock: Math.max(0, num_(r.stock)), min: normSpace_(r.min) === '' ? '' : num_(r.min), reorder: '', maxPer: '', exp: exp, location: '', image: '',
      sort: items.length + 1, active: true, note: r.image ? 'รูปเดิม: ' + normSpace_(r.image) : '', createdAt: now, updatedAt: now };
    if (num_(r.stock) < 0) warn('รายการ', p.name + ' ยอดเดิมติดลบ (' + r.stock + ') → ตั้งเป็น 0');
    items.push(it);
    byKey[legacyKey_(r.name)] = it;
  });
  const itemFor = (raw, unit, where) => {
    const k = legacyKey_(raw);
    if (byKey[k]) return byKey[k];
    const p = parseLegacyItemName_(raw, unit, L.SPLIT_DETAIL);
    const it = { id: nextSeq_(APP.PREFIX + '-', items.map((x) => x.id), 3), code: p.code, name: p.name, detail: p.detail, groupId: groupId('อื่นๆ'), unit: p.unit,
      stock: 0, min: '', reorder: '', maxPer: '', exp: '', location: '', image: '', sort: items.length + 1, active: false,
      note: 'สร้างจากประวัติ' + where + ' (ไม่มีในรายการเดิม)', createdAt: now, updatedAt: now };
    items.push(it); byKey[k] = it;
    warn('รายการ', 'ไม่พบ "' + normSpace_(raw) + '" ในรายการเดิม → สร้างเป็นรายการปิดใช้งาน ' + it.id);
    return it;
  };

  // หน่วยงาน
  const depts = readTable_('depts').map(strip_);
  const deptFor = (name) => {
    name = normSpace_(name);
    if (!name) return null;
    let d = depts.filter((x) => x.short === name)[0];
    if (!d) { d = { id: nextSeq_('DEP-', depts.map((x) => x.id), 2), short: name, full: '', sort: depts.length + 1, active: true, _new: true }; depts.push(d); }
    return d;
  };
  legacyColumn_(ss, L.DEPTS).forEach(deptFor);

  // พนักงาน (Config + ชื่อในประวัติ) รวมชื่อที่เป็นคนเดียวกันด้วย nameKey_
  const emps = readTable_('employees').map(strip_), byName = {};
  emps.forEach((e) => { byName[nameKey_(fullName_(e))] = e; });
  const central = (L.CENTRAL_NAMES || []).map(nameKey_);
  const empFor = (raw) => {
    const k = nameKey_(raw);
    if (!k) return null;
    if (byName[k]) return byName[k];
    const n = splitThaiName_(raw);
    const e = { id: nextSeq_('EMP-', emps.map((x) => x.id), 4), prefix: n.prefix, first: n.first, last: n.last, nick: '', deptId: '',
      type: central.indexOf(k) >= 0 ? 'จุดกลาง' : 'พนักงาน', active: true, source: 'นำเข้า', createdAt: now, updatedAt: now, _deptCount: {} };
    emps.push(e); byName[k] = e;
    return e;
  };
  legacyColumn_(ss, L.EMPLOYEES).forEach(empFor);

  // สาเหตุ
  const reasons = readTable_('reasons');
  const other = reasons.filter((r) => r.needNote)[0] || reasons[reasons.length - 1];
  let legacyReason = null;
  const unmatched = {};

  // ใบเบิก
  const issueRows = [];
  let badDate = 0, badQty = 0;
  legacyRows_(ss, L.ISSUES).forEach((r) => {
    if (!normSpace_(r.item) && !normSpace_(r.name)) return;
    const date = parseLegacyDate_(r.date, 'MDY');
    const qty = num_(r.qty);
    if (!date) { badDate++; warn('ใบเบิก', 'ข้ามแถว วันที่อ่านไม่ได้: "' + r.date + '" ' + normSpace_(r.name) + ' / ' + normSpace_(r.item)); return; }
    if (!(qty > 0)) { badQty++; warn('ใบเบิก', 'ข้ามแถว จำนวนไม่ถูกต้อง: ' + date + ' ' + normSpace_(r.name) + ' / ' + normSpace_(r.item) + ' = ' + r.qty); return; }
    issueRows.push({ date: date, name: normSpace_(r.name) || 'ไม่ระบุชื่อ', reason: r.reason, dept: r.dept, ack: r.ack, item: r.item, unit: r.unit, qty: qty });
  });
  const requests = [], lines = [], seqByMonth = {};
  groupLegacyIssues_(issueRows).forEach((g) => {
    const e = empFor(g.name);
    const d = deptFor(g.dept);
    if (d && e) e._deptCount[d.id] = (e._deptCount[d.id] || 0) + 1;
    let rid = matchReason_(g.reason, reasons), rname = '';
    if (rid) rname = reasons.filter((x) => x.id === rid)[0].name;
    else if (!g.reason || /^\.+$/.test(g.reason)) {
      if (APP.REASON_REQUIRED || !L.ISSUES.reason) {
        if (!legacyReason) legacyReason = reasons.filter((x) => x.name === 'ไม่ระบุ (ข้อมูลเก่า)')[0] || { id: nextSeq_(APP.PREFIX + '-R', reasons.map((x) => x.id), 2), name: 'ไม่ระบุ (ข้อมูลเก่า)', keywords: '', needNote: false, sort: 99, active: false, _new: true };
        rid = legacyReason.id; rname = legacyReason.name;
      }
    } else { rid = other.id; rname = other.name; unmatched[g.reason] = (unmatched[g.reason] || 0) + 1; }
    const yymm = g.date.slice(2, 4) + g.date.slice(5, 7);
    seqByMonth[yymm] = (seqByMonth[yymm] || 0) + 1;
    const id = APP.PREFIX + '-' + yymm + '-' + String(seqByMonth[yymm]).padStart(4, '0');
    const ls = g.lines.map((l, i) => {
      const it = itemFor(l.item, l.unit, 'เบิก');
      return { id: id + '-' + (i + 1), reqId: id, date: g.date, empId: e.id, deptId: d ? d.id : '', reasonId: rid, itemId: it.id, itemName: it.name, unit: it.unit, qty: l.qty, status: CFG.STATUS_OK };
    });
    requests.push({ id: id, at: g.date + ' 00:00:00', empId: e.id, empName: fullName_(e), deptId: d ? d.id : '', deptName: d ? d.short : '', reasonId: rid, reasonName: rname,
      note: g.reason && rid !== (legacyReason && legacyReason.id) ? g.reason : '', ack: L.ISSUES.ack ? /รับทราบ|true|ใช่/i.test(String(g.ack)) : '',
      lineCount: ls.length, totalQty: ls.reduce((s, x) => s + x.qty, 0), status: CFG.STATUS_OK, channel: CFG.CHANNEL_IMPORT, device: '', lineSent: true });
    Array.prototype.push.apply(lines, ls);
  });
  // หน่วยงานประจำ = หน่วยงานที่คนนั้นเบิกบ่อยที่สุด
  emps.forEach((e) => {
    if (!e._deptCount || e.deptId) return;
    const best = Object.keys(e._deptCount).sort((a, b) => e._deptCount[b] - e._deptCount[a])[0];
    if (best) e.deptId = best;
  });

  // รับเข้า (ประวัติ) — 1 วัน = 1 ใบรับ
  const receipts = [], moves = [], rcSeq = {};
  let mv = 0;
  const mvId = () => APP.PREFIX + '-MV-' + String(++mv).padStart(6, '0');
  if (L.RECEIPTS) {
    const byDate = {};
    legacyRows_(ss, L.RECEIPTS).forEach((r) => {
      if (!normSpace_(r.item)) return;
      const date = parseLegacyDate_(r.date, 'MDY'), qty = num_(r.qty);
      if (!date || !(qty > 0)) { warn('รับเข้า', 'ข้ามแถว: "' + r.date + '" ' + normSpace_(r.item) + ' = ' + r.qty); return; }
      (byDate[date] = byDate[date] || []).push({ item: r.item, unit: r.unit, qty: qty, exp: L.RECEIPTS.exp ? parseLegacyDate_(r.exp, L.ITEM_DATE_ORDER) : '' });
    });
    Object.keys(byDate).sort().forEach((date) => {
      const yymm = date.slice(2, 4) + date.slice(5, 7);
      rcSeq[yymm] = (rcSeq[yymm] || 0) + 1;
      const id = APP.PREFIX + '-RC-' + yymm + '-' + String(rcSeq[yymm]).padStart(3, '0');
      receipts.push({ id: id, date: date, by: 'นำเข้า', supplier: '', docNo: '', note: 'ประวัติจากระบบเดิม', createdAt: now });
      byDate[date].forEach((l) => {
        const it = itemFor(l.item, l.unit, 'รับเข้า');
        moves.push({ id: mvId(), at: date + ' 00:00:00', itemId: it.id, type: CFG.HISTORY_MOVE, qty: l.qty, before: '', after: '', ref: id, exp: l.exp, reason: '', by: 'นำเข้า' });
      });
    });
  }
  // ยอดยกมา
  items.forEach((it) => {
    if (it.stock > 0) moves.push({ id: mvId(), at: now, itemId: it.id, type: 'ยอดยกมา', qty: it.stock, before: 0, after: it.stock, ref: 'นำเข้าระบบเดิม', exp: it.exp, reason: '', by: 'นำเข้า' });
  });

  // รายงาน
  const realEmps = emps.filter((e) => e.type !== 'จุดกลาง');
  similarNames_(realEmps.map(fullName_)).forEach((p) => warn('พนักงาน', 'ชื่อคล้ายกัน ตรวจว่าเป็นคนเดียวกันไหม: "' + p[0] + '" กับ "' + p[1] + '" (แก้ชื่อในชีต พนักงาน แล้วปิดใช้งานอีกชื่อ)'));
  Object.keys(unmatched).sort((a, b) => unmatched[b] - unmatched[a]).forEach((t) => warn('สาเหตุ', 'จัดเป็น "' + other.name + '": "' + t + '" (' + unmatched[t] + ' ใบ) — เพิ่มคำค้นในชีต สาเหตุ แล้วนำเข้าใหม่ได้'));
  const summary = [
    ['สรุป', 'รายการ ' + items.length + ' (ปิดใช้งาน ' + items.filter((i) => !i.active).length + ') · ยอดยกมา ' + items.filter((i) => i.stock > 0).length + ' รายการ'],
    ['สรุป', 'ใบเบิก ' + requests.length + ' ใบ จาก ' + issueRows.length + ' แถวเดิม (ข้าม ' + (badDate + badQty) + ' แถว) · ' + (requests.length ? requests[0].at.slice(0, 10) + ' ถึง ' + requests[requests.length - 1].at.slice(0, 10) : '-')],
    ['สรุป', 'พนักงาน ' + emps.length + ' คน (จุดกลาง ' + (emps.length - realEmps.length) + ') · หน่วยงาน ' + depts.length + ' · กลุ่ม ' + groups.length],
    ['สรุป', 'ใบรับเข้า (ประวัติ) ' + receipts.length + ' ใบ · ความเคลื่อนไหว ' + moves.length + ' แถว'],
    ['สรุป', 'สาเหตุที่จัดกลุ่มได้ ' + requests.filter((r) => r.reasonId && r.reasonId !== other.id && (!legacyReason || r.reasonId !== legacyReason.id)).length + ' ใบ · เป็น "' + other.name + '" ' + requests.filter((r) => r.reasonId === other.id).length + ' ใบ'],
  ];
  const clean = (o) => { const x = Object.assign({}, o); delete x._new; delete x._deptCount; return x; };
  return {
    data: {
      groups: groups.filter((g) => g._new).map(clean), depts: depts.filter((d) => d._new).map(clean),
      reasons: legacyReason && legacyReason._new ? [clean(legacyReason)] : [],
      items: items, employees: emps.filter((e) => e.source === 'นำเข้า').map(clean),
      requests: requests, lines: lines, receipts: receipts, moves: moves,
    },
    report: summary.concat(rep),
    today: today,
  };
}

function writeReport_(rows, title) {
  const sh = ss_().getSheetByName('รายงานนำเข้า') || ss_().insertSheet('รายงานนำเข้า');
  sh.clear();
  const out = [[title, ''], ['หมวด', 'รายละเอียด']].concat(rows.length ? rows : [['-', 'ไม่มีปัญหา']]);
  sh.getRange(1, 1, out.length, 2).setValues(out.map((r) => [safeCell_(r[0]), safeCell_(r[1])]));
  sh.getRange(2, 1, 1, 2).setFontWeight('bold');
  sh.setColumnWidth(2, 900);
}

function legacySs_() {
  const id = prop_('LEGACY_ID');
  if (!id) throw new Error('ยังไม่ได้ตั้ง LEGACY_ID ใน Script Properties (ID ของไฟล์ Google Sheet เดิม)');
  return SpreadsheetApp.openById(id);
}

// ดูผลก่อนนำเข้าจริง → ชีต "รายงานนำเข้า"
function previewImport() {
  ownerOnly_();
  Object.keys(T).forEach((k) => tsheet_(k));
  const r = buildImport_(legacySs_(), now_());
  writeReport_(r.report, 'ตัวอย่างการนำเข้า (ยังไม่ได้เขียนข้อมูล) ' + now_());
  return r.report.slice(0, 5).map((x) => x[1]).join('\n');
}

// นำเข้าจริง — ทำได้ครั้งเดียว ตอนยังไม่มีรายการและใบเบิก
function runImport() {
  ownerOnly_();
  return withLock_(() => {
    if (readTable_('items').length || readTable_('requests').length) throw new Error('ฐานข้อมูลใหม่มีรายการ/ใบเบิกอยู่แล้ว — นำเข้าซ้ำไม่ได้ (ลบแถวข้อมูลในชีต รายการ, ใบเบิก, รายการเบิก, ใบรับเข้า, ความเคลื่อนไหว, สต็อกตามจุด, ใบสั่ง, รายการสั่ง ก่อนถ้าต้องการเริ่มใหม่)');
    const now = now_();
    const r = buildImport_(legacySs_(), now);
    ['groups', 'depts', 'reasons', 'items', 'employees', 'requests', 'lines', 'receipts', 'moves'].forEach((k) => appendRows_(k, r.data[k]));
    // ล้างตัวนับเลขที่ให้หาเลขล่าสุดจากชีตใหม่
    const p = PropertiesService.getScriptProperties();
    Object.keys(p.getProperties()).forEach((k) => { if (k.indexOf('seq_') === 0) p.deleteProperty(k); });
    log_('นำเข้า', 'นำเข้าข้อมูลระบบเดิม', '', { items: r.data.items.length, requests: r.data.requests.length });
    writeReport_(r.report, 'นำเข้าเสร็จแล้ว ' + now);
    clearCaches_();
    return r.report.slice(0, 5).map((x) => x[1]).join('\n');
  });
}
