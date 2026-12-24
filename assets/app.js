function aggregate_(D, f) {
  f = f || {};
  const OK = 'สำเร็จ';
  const reqs = {};
  D.reqs.forEach((r) => {
    if (r.status !== OK) return;
    if (f.from && r.date < f.from) return;
    if (f.to && r.date > f.to) return;
    if (f.empId && r.empId !== f.empId) return;
    if (f.reasonId && r.reasonId !== f.reasonId) return;
    if (f.deptId && r.deptId !== f.deptId) return;
    reqs[r.id] = { r: r, qty: 0, hit: false };
  });
  const itemAgg = {};
  D.lines.forEach((l) => {
    const x = reqs[l.reqId];
    if (!x || (f.itemId && l.itemId !== f.itemId)) return;
    x.qty += l.qty; x.hit = true;
    const it = D.items[l.itemId] || { name: l.itemId, unit: '' };
    const a = itemAgg[l.itemId] || (itemAgg[l.itemId] = { id: l.itemId, name: it.name, unit: it.unit, qty: 0, requests: 0 });
    a.qty += l.qty; a.requests++;
  });
  const list = Object.keys(reqs).map((k) => reqs[k]).filter((x) => x.hit);
  const top = (arr, k1, k2, n) => arr.sort((a, b) => (b[k1] - a[k1]) || (b[k2] - a[k2]) || String(a.name).localeCompare(String(b.name))).slice(0, n);
  const bump = (m, id, name, qty) => { const a = m[id] || (m[id] = { id: id, name: name, requests: 0, qty: 0 }); a.requests++; a.qty += qty; };

  const emp = {}, rsn = {}, dep = {}, buckets = {}, rsnItems = {};
  let qty = 0;
  const gran = f.gran || 'month';
  const keyOf = (d) => (gran === 'day' ? d : gran === 'year' ? d.slice(0, 4) : d.slice(0, 7));
  list.forEach((x) => {
    const r = x.r;
    qty += x.qty;
    if (!D.central || !D.central[r.empId]) bump(emp, r.empId, r.empName, x.qty);
    bump(rsn, r.reasonId || '-', r.reasonName || 'ไม่ระบุ', x.qty);
    bump(dep, r.deptId || '-', r.deptName || 'ไม่ระบุ', x.qty);
    const k = keyOf(r.date);
    const b = buckets[k] || (buckets[k] = { key: k, requests: 0, qty: 0 });
    b.requests++; b.qty += x.qty;
  });
  // ยาที่ใช้ต่อสาเหตุ
  const inList = {};
  list.forEach((x) => { inList[x.r.id] = x.r; });
  D.lines.forEach((l) => {
    const r = inList[l.reqId];
    if (!r || (f.itemId && l.itemId !== f.itemId)) return;
    const rk = r.reasonId || '-';
    const m = rsnItems[rk] || (rsnItems[rk] = {});
    m[l.itemId] = (m[l.itemId] || 0) + l.qty;
  });

  // แกนเวลา: เติมช่วงที่ไม่มีข้อมูลเป็น 0
  const dates = list.map((x) => x.r.date).sort();
  const from = f.from || dates[0] || '', to = f.to || dates[dates.length - 1] || '';
  const series = [];
  if (from && to) {
    let cur = keyOf(from);
    const end = keyOf(to);
    let guard = 0;
    while (cur <= end && guard++ < 4000) {
      series.push(buckets[cur] || { key: cur, requests: 0, qty: 0 });
      if (gran === 'day') { const d = new Date(cur + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); cur = d.toISOString().slice(0, 10); }
      else if (gran === 'year') cur = String(Number(cur) + 1);
      else { let y = Number(cur.slice(0, 4)), m = Number(cur.slice(5, 7)) + 1; if (m > 12) { m = 1; y++; } cur = y + '-' + String(m).padStart(2, '0'); }
    }
  }
  const people = {};
  list.forEach((x) => { people[x.r.empId] = 1; });
  const values = (m) => Object.keys(m).map((k) => m[k]);
  const topReasons = top(values(rsn), 'requests', 'qty', 12);
  return {
    kpi: { requests: list.length, qty: qty, people: Object.keys(people).length, kinds: Object.keys(itemAgg).length },
    series: series,
    topEmp: top(values(emp), 'requests', 'qty', 10),
    topItems: top(values(itemAgg), 'qty', 'requests', 10),
    topReasons: topReasons,
    depts: top(values(dep), 'requests', 'qty', 15),
    reasonItems: topReasons.slice(0, 6).map((r) => ({
      id: r.id, name: r.name, requests: r.requests,
      items: Object.keys(rsnItems[r.id] || {}).map((id) => ({ id: id, name: (D.items[id] || { name: id }).name, unit: (D.items[id] || { unit: '' }).unit, qty: rsnItems[r.id][id] }))
        .sort((a, b) => b.qty - a.qty).slice(0, 3),
    })),
    from: from, to: to, gran: gran,
  };
}
function insights_(D, f, opt) {
  f = f || {}; opt = opt || {};
  const OK = 'สำเร็จ', DAY = 86400000;
  const dn = (s) => Date.parse(s + 'T00:00:00Z');
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  const addMonths = (s, k) => {
    let y = Number(s.slice(0, 4)), m = Number(s.slice(5, 7)) + k;
    while (m < 1) { m += 12; y--; }
    while (m > 12) { m -= 12; y++; }
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y + '-' + pad(m) + '-' + pad(Math.min(Number(s.slice(8, 10)), last));
  };
  // ช่วงก่อนหน้า: เริ่มต้นเดือน → เดือนก่อน (วันเดียวกัน) · เริ่มต้นปี → ปีก่อน · อื่น ๆ → ช่วงยาวเท่ากันก่อนหน้า
  let prev = null;
  if (f.from && f.to) {
    let pf, pt, label;
    const sameMonth = f.from.slice(0, 7) === f.to.slice(0, 7);
    if (f.from.slice(5) === '01-01' && f.from.slice(0, 4) === f.to.slice(0, 4) && f.from !== f.to) { pf = addMonths(f.from, -12); pt = addMonths(f.to, -12); label = 'ปีก่อน'; }
    else if (f.from.slice(8) === '01' && sameMonth && f.from !== f.to) { pf = addMonths(f.from, -1); pt = addMonths(f.to, -1); label = 'เดือนก่อน'; }
    else { const len = Math.round((dn(f.to) - dn(f.from)) / DAY) + 1; pf = iso(dn(f.from) - len * DAY); pt = iso(dn(f.from) - DAY); label = len === 1 ? 'วันก่อน' : len + ' วันก่อนหน้า'; }
    prev = aggregate_(D, Object.assign({}, f, { from: pf, to: pt }));
    prev.label = label;
  }
  // ใบเบิกที่ผ่านตัวกรอง (ไม่ดูช่วงวัน) และมีรายการตรงตัวกรองรายการ
  const hasItem = {};
  if (f.itemId) D.lines.forEach((l) => { if (l.itemId === f.itemId) hasItem[l.reqId] = 1; });
  const pass = (r) => r.status === OK && (!f.empId || r.empId === f.empId) && (!f.reasonId || r.reasonId === f.reasonId) &&
    (!f.deptId || r.deptId === f.deptId) && (!f.itemId || hasItem[r.id]);
  const inRange = (r) => (!f.from || r.date >= f.from) && (!f.to || r.date <= f.to);
  const byDate = {}, weekday = [0, 0, 0, 0, 0, 0, 0], hour = [], empR = {}, inSel = {};
  for (let h = 0; h < 24; h++) hour.push(0);
  D.reqs.forEach((r) => {
    if (!pass(r)) return;
    byDate[r.date] = (byDate[r.date] || 0) + 1;
    if (!inRange(r)) return;
    inSel[r.id] = r;
    weekday[(new Date(dn(r.date)).getUTCDay() + 6) % 7]++;
    const hm = String(r.at || '').slice(11, 16);
    if (hm && hm !== '00:00' && r.channel !== 'นำเข้า') hour[Number(hm.slice(0, 2))]++;
    if (!D.central || !D.central[r.empId]) {
      const m = empR[r.empId] || (empR[r.empId] = {});
      const k = r.reasonName || 'ไม่ระบุ';
      m[k] = (m[k] || 0) + 1;
    }
  });
  const empMain = {};
  Object.keys(empR).forEach((id) => { const m = empR[id]; empMain[id] = Object.keys(m).sort((a, b) => m[b] - m[a])[0]; });
  // อาการ → รายการ (นับเป็นจำนวนครั้งที่เบิก เพราะหน่วยของแต่ละรายการต่างกัน)
  const pair = {}, rTot = {}, iTot = {};
  D.lines.forEach((l) => {
    const r = inSel[l.reqId];
    if (!r || (f.itemId && l.itemId !== f.itemId)) return;
    const rk = r.reasonId || '-', k = rk + '\u0001' + l.itemId;
    pair[k] = (pair[k] || 0) + 1;
    rTot[rk] = rTot[rk] || { id: rk, name: r.reasonName || 'ไม่ระบุ', n: 0 }; rTot[rk].n++;
    iTot[l.itemId] = iTot[l.itemId] || { id: l.itemId, name: (D.items[l.itemId] || { name: l.itemId }).name, n: 0 }; iTot[l.itemId].n++;
  });
  const topN = (m, n) => {
    const all = Object.keys(m).map((k) => m[k]).sort((a, b) => b.n - a.n || String(a.name).localeCompare(String(b.name)));
    const keep = all.slice(0, n), rest = all.slice(n);
    if (rest.length) keep.push({ id: '*', name: 'อื่นๆ', n: rest.reduce((s, x) => s + x.n, 0) });
    return keep;
  };
  const reasons = topN(rTot, 5), items = topN(iTot, 6);
  const rIdx = {}, iIdx = {};
  reasons.forEach((x, i) => { if (x.id !== '*') rIdx[x.id] = i; });
  items.forEach((x, i) => { if (x.id !== '*') iIdx[x.id] = i; });
  const lk = {};
  Object.keys(pair).forEach((k) => {
    const [rk, ik] = k.split('\u0001');
    const a = rk in rIdx ? rIdx[rk] : reasons.length - 1, b = ik in iIdx ? iIdx[ik] : items.length - 1;
    lk[a + ',' + b] = (lk[a + ',' + b] || 0) + pair[k];
  });
  const links = Object.keys(lk).map((k) => ({ r: Number(k.split(',')[0]), i: Number(k.split(',')[1]), n: lk[k] })).sort((x, y) => x.r - y.r || x.i - y.i);
  // สต็อกจะหมดในกี่วัน: อัตราการใช้เฉลี่ย N วันล่าสุด (ทุกใบเบิกสำเร็จ ไม่ดูตัวกรอง)
  const days = opt.days || 30, today = opt.today || iso(Date.now()), since = iso(dn(today) - (days - 1) * DAY);
  const recent = {}, used = {};
  D.reqs.forEach((r) => { if (r.status === OK && r.date >= since && r.date <= today) recent[r.id] = 1; });
  D.lines.forEach((l) => { if (recent[l.reqId]) used[l.itemId] = (used[l.itemId] || 0) + l.qty; });
  const stock = opt.stock || {};
  const runway = Object.keys(stock).map((id) => {
    const it = D.items[id] || { name: id, unit: '' }, u = used[id] || 0, rate = u / days, st = Number(stock[id]) || 0;
    return { id: id, name: it.name, unit: it.unit, stock: st, used: u, rate: rate, days: st <= 0 ? 0 : rate > 0 ? Math.floor(st / rate) : null };
  }).sort((a, b) => (a.days == null) - (b.days == null) || (a.days - b.days) || b.used - a.used);
  return { prev: prev, flows: { reasons: reasons, items: items, links: links }, byDate: byDate, weekday: weekday, hour: hour, empMain: empMain, runway: runway, today: today };
}
function locSummary_(D, f, locs) {
  f = f || {};
  const L = (locs || []).map((l) => ({ id: l.id, name: l.name, short: l.short || l.name, main: !!l.main, scan: 0, counted: 0, refill: 0, received: 0, by: {} }));
  if (!L.length) return [];
  const main = L.filter((l) => l.main)[0] || L[0], byId = {};
  L.forEach((l) => { byId[l.id] = l; });
  const inRange = (d) => (!f.from || d >= f.from) && (!f.to || d <= f.to);
  const add = (l, id, q) => { l.by[id] = (l.by[id] || 0) + q; };
  const ok = {};
  D.reqs.forEach((r) => {
    if (r.status !== 'สำเร็จ' || !inRange(r.date)) return;
    if ((f.empId && r.empId !== f.empId) || (f.reasonId && r.reasonId !== f.reasonId) || (f.deptId && r.deptId !== f.deptId)) return;
    ok[r.id] = true;
  });
  D.lines.forEach((x) => { if (ok[x.reqId] && (!f.itemId || x.itemId === f.itemId)) { main.scan += x.qty; add(main, x.itemId, x.qty); } });
  (D.moves || []).forEach((m) => {
    if (!inRange(m.date) || (f.itemId && m.itemId !== f.itemId)) return;
    const l = byId[m.loc] || main;
    if (m.type === 'ใช้จากตู้') { l.counted -= m.qty; add(l, m.itemId, -m.qty); }
    else if (m.type === 'โอนเข้า') l.refill += m.qty;
    else if (m.type === 'รับเข้า') l.received += m.qty;
  });
  const total = L.reduce((s, l) => s + l.scan + l.counted, 0);
  return L.map((l) => {
    const items = Object.keys(l.by).filter((id) => l.by[id] > 0).map((id) => {
      const it = D.items[id] || { name: id, unit: '' };
      return { id: id, name: it.name, unit: it.unit, qty: l.by[id] };
    }).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'th'));
    const used = l.scan + l.counted;
    return { id: l.id, name: l.name, short: l.short, main: l.main, scan: l.scan, counted: l.counted, used: used, refill: l.refill, received: l.received,
      share: total ? used / total : 0, top: items.slice(0, 3), items: items };
  });
}
function expandDash_(d) {
  return {
    moves: (d.moves || []).map((a) => ({ date: a[0], itemId: a[1], type: a[2], qty: a[3], loc: a[4] })),
    reqs: d.reqs.map((a) => ({ id: a[0], date: a[1].slice(0, 10), at: a[1], empId: a[2], empName: a[3], deptId: a[4], deptName: a[5], reasonId: a[6], reasonName: a[7], note: a[8], status: a[9], channel: a[10], lineCount: a[11], totalQty: a[12], cancelReason: a[13] })),
    lines: d.lines.map((a) => ({ reqId: a[0], itemId: a[1], qty: a[2] })),
    items: d.items, central: d.central,
  };
}
;
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = (s) => ({
    get: (k) => { try { return s.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { v == null ? s.removeItem(k) : s.setItem(k, v); } catch (e) {} },
  });
  const LS = store(window.localStorage), SS = store(window.sessionStorage);
  const nf = (n) => Number(n || 0).toLocaleString('th-TH');
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const fmtD = (s) => { if (!s) return ''; const d = new Date(String(s).slice(0, 10) + 'T00:00:00'); return isNaN(d) ? s : d.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }); };
  const fmtDT = (s) => s ? fmtD(s) + (String(s).slice(11, 16) && String(s).slice(11, 16) !== '00:00' ? ' ' + String(s).slice(11, 16) : '') : '';
  const isoDay = (d) => d.toLocaleDateString('sv-SE');
  const daysTo = (s) => Math.round((new Date(s + 'T00:00:00') - new Date(isoDay(new Date()) + 'T00:00:00')) / 86400000);

  // ---------- ไอคอน (Icons.html)
  const ic = (name, cls) => '<svg class="ic' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#i-' + name + '"/></svg>';
  const hasIcon = (n) => !!(n && document.getElementById('i-' + n));
  // ชื่อไอคอนที่ใช้กับกลุ่ม (ชีต "กลุ่ม" คอลัมน์ ไอคอน) — รองรับอีโมจิเดิมด้วย
  const ICONS = [['pill', 'ยาเม็ด / แคปซูล'], ['droplet', 'ยาน้ำ / ยาทา'], ['bandage', 'ปฐมพยาบาล / ทำแผล'], ['test-tube', 'ชุดตรวจ'], ['thermometer', 'วัดไข้'], ['cross', 'เวชภัณฑ์ทั่วไป'],
    ['package', 'อื่นๆ'], ['shield', 'ป้องกัน'], ['hard-hat', 'ศีรษะ'], ['hand', 'มือ'], ['glasses', 'ตา'], ['ear', 'หู'], ['footprints', 'เท้า'], ['layers', 'ชุด / เสื้อผ้า']];
  const EMOJI_ICON = { '💊': 'pill', '🧴': 'droplet', '🩹': 'bandage', '🧪': 'test-tube', '📦': 'package', '🌡️': 'thermometer' };
  let APP_ICON = 'cross';
  const iconOf = (n) => (hasIcon(n) ? n : hasIcon(EMOJI_ICON[n]) ? EMOJI_ICON[n] : APP_ICON);
  const LOGO_SVG = (function () {
    const s = document.getElementById('logo');
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="230" height="300" viewBox="' + s.getAttribute('viewBox') + '">' + s.innerHTML + '</svg>');
  })();

  // ---------- เรียกเซิร์ฟเวอร์: ใน Apps Script ใช้ google.script.run · บน GitHub Pages POST ไปที่ URL /exec (config.js)
  // POST แบบ text/plain = "simple request" ไม่มี CORS preflight (Apps Script ตอบ OPTIONS ไม่ได้)
  const IN_GAS = !!(window.google && google.script && google.script.run);
  const API_URL = (window.APP_CONFIG && window.APP_CONFIG.API_URL) || '/api';
  const API_TIMEOUT = 45000;   // Apps Script ตื่นครั้งแรกอาจใช้ 5–15 วินาที · งานเขียนรอคิวล็อกได้ถึง 20 วินาที
  const cleanErr = (m) => String(m == null ? 'เกิดข้อผิดพลาด' : m).replace(/^(\w*Error:\s*)+/, '');
  function api(name, ...args) {
    if (IN_GAS) {
      return new Promise((resolve, reject) => {
        google.script.run.withSuccessHandler(resolve).withFailureHandler((e) => reject(new Error(cleanErr(e && e.message ? e.message : e))))[name](...args);
      });
    }
    const ctl = window.AbortController ? new AbortController() : null;
    const timer = ctl && setTimeout(() => ctl.abort(), API_TIMEOUT);
    return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: name, args: args }), redirect: 'follow', cache: 'no-store', signal: ctl ? ctl.signal : undefined })
      .then((r) => r.json().catch(() => { throw new Error('เซิร์ฟเวอร์ตอบผิดรูปแบบ (HTTP ' + r.status + ') กรุณาลองใหม่ ถ้ายังไม่ได้แจ้งผู้ดูแลระบบ'); }))
      .then((j) => { if (!j.ok) throw new Error(cleanErr(j.message || j.error)); return j.data; },
        (e) => {
          if (e && e.name === 'AbortError') throw new Error('เซิร์ฟเวอร์ตอบช้าเกินไป กรุณาลองใหม่อีกครั้ง');
          throw new Error(/fetch|network|load failed/i.test(e && e.message) ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจสัญญาณอินเทอร์เน็ตแล้วลองใหม่' : cleanErr(e && e.message));
        })
      .finally(() => { if (timer) clearTimeout(timer); });
  }
  // หน้าจอแจ้งโหลดไม่สำเร็จ + ปุ่มลองใหม่ (ใช้ตอนเปิดหน้าเบิก/หน้าผู้ดูแล)
  function failView(msg, retry) {
    $('vBoot').innerHTML = '<div class="gate"><div class="gate-box"><div class="panel pad" style="text-align:center">' + ic('alert', 'sm') + '<p>' + esc(msg) + '</p><button type="button" class="btn primary" id="btnRetry">' + ic('refresh', 'sm') + 'ลองใหม่</button></div></div></div>';
    show('vBoot');
    $('btnRetry').addEventListener('click', () => { $('vBoot').innerHTML = '<div class="gate"><div class="gate-box" style="text-align:center"><p>กำลังโหลด…</p></div></div>'; retry(); });
  }
  function toast(msg, ms) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = document.createElement('div');
    t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.remove(), ms || 2800);
  }
  const busy = (b, on) => { if (b) b.disabled = on; };
  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector('script[src="' + src + '"]')) return res();
      const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('โหลดไลบรารีไม่สำเร็จ ตรวจอินเทอร์เน็ต'));
      document.head.appendChild(s);
    });
  }
  const LIB = {
    chart: 'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
    h2c: 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
    pdf: 'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    qr: 'https://cdn.jsdelivr.net/npm/qrcode-generator@1.4.4/qrcode.min.js',
  };
  function show(id) {
    ['vBoot', 'vJoin', 'vStaff', 'vDone', 'vPin', 'vAdmin'].forEach((v) => { $(v).hidden = v !== id; });
    window.scrollTo(0, 0);
  }
  function setAppName(n) { document.title = n; document.querySelectorAll('.app-name').forEach((el) => { el.textContent = n; }); }
  document.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => b.closest('dialog').close()));

  let DEVICE = LS.get('dev');
  if (!DEVICE) { DEVICE = uid().replace(/[^\w-]/g, ''); LS.set('dev', DEVICE); }
  let SITE = LS.get('site') || '';
  // QR = https://…/#join=ABC123 → จำรหัสไว้ในเครื่อง แล้วลบออกจากแถบที่อยู่
  function readJoin() {
    const hm = location.hash.match(/join=([A-Za-z0-9]{6})/);
    if (!hm) return false;
    const code = hm[1].toUpperCase(), changed = code !== SITE;
    SITE = code; LS.set('site', SITE);
    history.replaceState(null, '', location.pathname + location.search);
    return changed;
  }

  // ================================================================ หน้าเบิก
  let CAT = null, CAT_AT = 0, GROUP = '', CART = {}, EMP = LS.get('emp') || '', REASON = '';
  const empOf = (id) => (CAT ? CAT.employees.filter((e) => e.id === id)[0] : null);
  const itemOf = (id) => (CAT ? CAT.items.filter((i) => i.id === id)[0] : null);
  const groupIcon = (gid) => { const g = CAT && CAT.groups.filter((x) => x.id === gid)[0]; return iconOf(g && g.icon); };

  function loadCatalog(quiet) {
    return api('getCatalog', SITE).then((c) => {
      CAT = c; CAT_AT = Date.now(); APP_ICON = hasIcon(c.app.icon) ? c.app.icon : 'cross';
      Object.keys(CART).forEach((id) => { const it = itemOf(id); if (!it || it.stock <= 0) delete CART[id]; else CART[id] = Math.min(CART[id], maxOf(it)); });
      if (EMP && !empOf(EMP)) EMP = '';
      renderStaff();
      if (!quiet) show('vStaff');
    }).catch((e) => {
      if (/รหัสจุดเบิก/.test(e.message)) { LS.set('site', null); SITE = ''; showJoin(e.message); return; }
      if (quiet) return;
      failView(e.message, () => loadCatalog());
    });
  }
  function showJoin(msg) { show('vJoin'); $('joinErr').textContent = msg || ''; setTimeout(() => $('joinCode').focus(), 50); }
  $('fJoin').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const code = $('joinCode').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { $('joinErr').textContent = 'รหัสมี 6 ตัว (ตัวอักษรภาษาอังกฤษหรือตัวเลข)'; return; }
    SITE = code; LS.set('site', code); show('vBoot'); loadCatalog();
  });

  const maxOf = (it) => Math.max(0, Math.min(Number(it.stock) || 0, it.maxPer > 0 ? it.maxPer : 9999));
  const initials = (name) => { const n = String(name || '').replace(/^(นางสาว|นาง|นาย|น\.ส\.)/, '').trim(); return n.slice(0, 1) || '?'; };
  // ปุ่มจำนวน: − [3 เม็ด] +  (แสดงหน่วยติดกับตัวเลขให้รู้ว่าเบิกเป็นหน่วยอะไร)
  const stepper = (qn, unit) => '<div class="step"><button type="button" data-d="-1" aria-label="ลด">' + ic('minus') + '</button><label class="qty"><input inputmode="numeric" value="' + qn + '" aria-label="จำนวน (' + esc(unit) + ')">' +
    '<span class="u">' + esc(unit) + '</span></label><button type="button" data-d="1" aria-label="เพิ่ม">' + ic('plus') + '</button></div>';

  function renderStaff() {
    const a = CAT.app;
    setAppName(a.name);
    const e = empOf(EMP);
    $('btnWho').className = 'who' + (e ? '' : ' none');
    $('btnWho').innerHTML = '<span class="avatar">' + (e ? esc(initials(e.name)) : ic('user')) + '</span><span class="t"><span>ผู้เบิก</span><b>' +
      (e ? esc(e.name) : 'แตะเพื่อเลือกชื่อของคุณ') + '</b></span><span class="chg">' + (e ? 'เปลี่ยน' : 'เลือก') + ic('chevron-right', 'sm') + '</span>';
    $('deptWrap').hidden = !a.askDept;
    if (a.askDept) {
      const cur = $('deptSel').value || LS.get('dept') || (e && e.deptId) || '';
      $('deptSel').innerHTML = '<option value="">เลือกหน่วยงาน</option>' + CAT.depts.map((d) => '<option value="' + esc(d.id) + '">' + esc(d.name + (d.full ? ' (' + d.full + ')' : '')) + '</option>').join('');
      $('deptSel').value = cur;
    }
    const used = {};
    CAT.items.forEach((i) => { used[i.groupId] = 1; });
    $('groupChips').innerHTML = '<button class="chip' + (!GROUP ? ' on' : '') + '" data-g="">ทั้งหมด</button>' +
      CAT.groups.filter((g) => used[g.id]).map((g) => '<button class="chip' + (GROUP === g.id ? ' on' : '') + '" data-g="' + esc(g.id) + '">' + ic(iconOf(g.icon), 'sm') + esc(g.name) + '</button>').join('');
    renderItems(); renderCart();
  }
  function renderItems() {
    const q = $('q').value.trim().toLowerCase();
    const list = CAT.items.filter((i) => (!GROUP || i.groupId === GROUP) && (!q || (i.name + ' ' + i.detail + ' ' + i.code).toLowerCase().indexOf(q) >= 0));
    $('items').classList.toggle('none', !list.length);
    if (!list.length) { $('items').innerHTML = '<div class="empty">' + ic('search') + (CAT.items.length ? 'ไม่พบรายการที่ค้นหา' : 'ยังไม่มีรายการให้เบิก') + '</div>'; return; }
    $('items').innerHTML = list.map((i) => {
      const qn = CART[i.id] || 0, out = !(i.stock > 0), low = i.min !== '' && i.stock <= i.min;
      return '<div class="it' + (qn ? ' sel' : '') + (out ? ' out' : '') + '" data-id="' + esc(i.id) + '">' +
        '<div class="thumb">' + (i.image ? '<img src="' + esc(i.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer">' : ic(groupIcon(i.groupId))) + '</div>' +
        '<div class="nm"><b>' + esc(i.name) + '</b><div class="meta">' + (i.code ? '<span class="code">' + esc(i.code) + '</span>' : '') + (i.detail ? '<span>' + esc(i.detail) + '</span>' : '') +
        (out ? '<span class="zero">หมด</span>' : '<span' + (low ? ' class="low"' : '') + '>เหลือ ' + nf(i.stock) + ' ' + esc(i.unit) + '</span>') +
        (i.maxPer > 0 && !out ? '<span>สูงสุด ' + i.maxPer + ' ต่อครั้ง</span>' : '') + '</div></div>' +
        (out ? '' : qn ? stepper(qn, i.unit) : '<button type="button" class="add" data-d="1" aria-label="เลือก ' + esc(i.name) + '">' + ic('plus') + '</button>') + '</div>';
    }).join('') + (list.length % 2 ? '<div class="it fill" aria-hidden="true"></div>' : '');
  }
  function setQty(id, n) {
    const it = itemOf(id);
    if (!it) return;
    const max = maxOf(it);
    n = Math.max(0, Math.min(Math.floor(Number(n) || 0), max));
    if (n > 0 && n === max && (CART[id] || 0) >= max) toast(it.maxPer > 0 && it.maxPer <= it.stock ? 'เบิกได้ไม่เกิน ' + it.maxPer + ' ' + it.unit + ' ต่อครั้ง' : 'เหลือแค่ ' + it.stock + ' ' + it.unit);
    if (n) CART[id] = n; else delete CART[id];
    if (Object.keys(CART).length > CAT.app.maxLines) { delete CART[id]; toast('เบิกได้ไม่เกิน ' + CAT.app.maxLines + ' รายการต่อครั้ง'); }
    renderItems(); renderCart();
  }
  function bindQty(el) {
    el.addEventListener('click', (ev) => {
      const b = ev.target.closest('button[data-d]'); if (!b) return;
      const id = b.closest('[data-id]').dataset.id;
      setQty(id, (CART[id] || 0) + Number(b.dataset.d));
    });
    el.addEventListener('change', (ev) => {
      if (ev.target.tagName !== 'INPUT') return;
      setQty(ev.target.closest('[data-id]').dataset.id, ev.target.value);
    });
  }
  bindQty($('items')); bindQty($('slipLines'));
  $('q').addEventListener('input', renderItems);
  $('groupChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (!b) return; GROUP = b.dataset.g; renderStaff(); });
  $('deptSel').addEventListener('change', () => LS.set('dept', $('deptSel').value));

  function renderCart() {
    const ids = Object.keys(CART), n = ids.length, e = empOf(EMP);
    ['cartCount', 'slipCount'].forEach((k) => { $(k).textContent = n; $(k).classList.toggle('zero', !n); });
    $('cartN').textContent = n ? 'เลือกแล้ว ' + n + ' รายการ' : 'ยังไม่ได้เลือกรายการ';
    $('cartQ').textContent = n ? ids.map((k) => itemOf(k).name + ' ' + CART[k] + ' ' + itemOf(k).unit).join(', ') : 'แตะ + ที่รายการที่ต้องการ';
    $('btnNext').disabled = $('btnNext2').disabled = !n;
    $('slipWho').textContent = e ? e.name : 'ยังไม่ได้เลือกผู้เบิก';
    $('slipLines').innerHTML = n ? ids.map((k) => { const it = itemOf(k); return '<li data-id="' + esc(k) + '"><div class="n"><b>' + esc(it.name) + '</b><span>เหลือ ' + nf(it.stock) + ' ' + esc(it.unit) + '</span></div>' + stepper(CART[k], it.unit) + '</li>'; }).join('')
      : '<li class="empty">' + ic('pill') + 'เลือกรายการจากด้านซ้าย</li>';
  }

  // เลือกชื่อ: เลือกหน่วยงานก่อน → รายชื่อในหน่วยงานนั้น · พิมพ์ค้นหา = ค้นทุกหน่วยงาน
  // PICK_D: null = หน้ารายการหน่วยงาน · '' = ไม่ระบุหน่วยงาน · รหัสหน่วยงาน
  let PICK_D = null;
  const NO_DEPT = '';
  const sortName = (n) => String(n || '').replace(/^(นางสาว|นาง|นาย|น\.ส\.)\s*/, '');
  function pickGroups() {
    const known = {}, cnt = {};
    CAT.depts.forEach((d) => { known[d.id] = true; });
    CAT.employees.forEach((e) => { const k = known[e.deptId] ? e.deptId : NO_DEPT; cnt[k] = (cnt[k] || 0) + 1; });
    const g = CAT.depts.filter((d) => cnt[d.id]).map((d) => ({ id: d.id, name: d.name, full: d.full, n: cnt[d.id] }));
    if (cnt[NO_DEPT]) g.push({ id: NO_DEPT, name: 'ไม่ระบุหน่วยงาน', n: cnt[NO_DEPT] });
    return { list: g, known: known };
  }
  function openPick() {
    $('pq').value = '';
    const e = empOf(EMP), G = pickGroups();
    PICK_D = e ? (G.known[e.deptId] ? e.deptId : NO_DEPT) : null;
    if (G.list.length < 2) PICK_D = null;
    renderPick(); $('dPick').showModal();
    if (PICK_D === null && G.list.length < 2) setTimeout(() => $('pq').focus(), 50);
  }
  function empBtn(e, dn) {
    return '<button type="button" data-e="' + esc(e.id) + '"' + (e.id === EMP ? ' class="on"' : '') + '><span class="avatar">' + esc(initials(e.name)) + '</span><span class="grow"><b>' + esc(e.name) + '</b>' +
      '<span class="muted" style="display:block">' + esc([e.nick, dn, e.type !== 'พนักงาน' ? e.type : ''].filter(Boolean).join(', ')) + '</span></span>' + (e.id === EMP ? ic('check') : '') + '</button>';
  }
  function renderPick() {
    const q = $('pq').value.trim().toLowerCase().replace(/\s+/g, '');
    const G = pickGroups(), dn = {};
    CAT.depts.forEach((d) => { dn[d.id] = d.name; });
    const byName = (a, b) => sortName(a.name).localeCompare(sortName(b.name), 'th');
    const none = '<div class="empty">' + ic('user') + 'ไม่พบชื่อ แจ้งผู้ดูแลให้เพิ่มชื่อของคุณ</div>';
    if (q || G.list.length < 2) {   // ค้นหา หรือไม่มีหน่วยงานให้แบ่ง → รายชื่อทั้งหมด
      const list = CAT.employees.filter((e) => !q || (e.name + (e.nick || '')).toLowerCase().replace(/\s+/g, '').indexOf(q) >= 0).sort(byName);
      $('pickList').innerHTML = list.slice(0, 200).map((e) => empBtn(e, dn[e.deptId])).join('') || none;
      return;
    }
    if (PICK_D === null) {
      $('pickList').innerHTML = '<p class="pick-cap">เลือกหน่วยงานของคุณ</p><div class="dept-grid">' + G.list.map((d) =>
        '<button type="button" data-d="' + esc(d.id) + '"' + (empOf(EMP) && ((G.known[empOf(EMP).deptId] ? empOf(EMP).deptId : NO_DEPT) === d.id) ? ' class="on"' : '') + '><b>' + esc(d.name) + '</b><span class="n">' + d.n + ' คน</span></button>').join('') + '</div>';
      return;
    }
    const cur = G.list.filter((d) => d.id === PICK_D)[0] || { name: 'ไม่ระบุหน่วยงาน', n: 0 };
    const list = CAT.employees.filter((e) => (G.known[e.deptId] ? e.deptId : NO_DEPT) === PICK_D).sort(byName);
    $('pickList').innerHTML = '<div class="pick-head"><button type="button" class="btn ghost" data-back>' + ic('chevron-left', 'sm') + 'หน่วยงาน</button><b class="grow">' + esc(cur.name) + '</b><span class="muted">' + list.length + ' คน</span></div>' +
      (list.map((e) => empBtn(e, '')).join('') || none);
  }
  $('btnWho').addEventListener('click', openPick);
  $('pq').addEventListener('input', () => { renderPick(); $('dPick').querySelector('.bd').scrollTop = 0; });
  $('pickList').addEventListener('click', (ev) => {
    const dd = ev.target.closest('[data-d]');
    if (dd) { PICK_D = dd.dataset.d; renderPick(); $('pickList').scrollTop = 0; $('dPick').querySelector('.bd').scrollTop = 0; return; }
    if (ev.target.closest('[data-back]')) { PICK_D = null; renderPick(); return; }
    const b = ev.target.closest('[data-e]'); if (!b) return;
    EMP = b.dataset.e; LS.set('emp', EMP);
    const e = empOf(EMP);
    if (CAT.app.askDept && e && e.deptId) { $('deptSel').value = e.deptId; LS.set('dept', e.deptId); }
    $('dPick').close(); renderStaff();
  });

  // ยืนยัน + ส่ง
  let CLIENT_ID = '';
  function openConfirm() {
    if (!EMP) { toast('กรุณาเลือกชื่อผู้เบิกก่อน'); openPick(); return; }
    if (CAT.app.askDept && !$('deptSel').value) { toast('กรุณาเลือกหน่วยงาน'); $('deptSel').focus(); return; }
    const a = CAT.app, e = empOf(EMP);
    const dept = a.askDept ? CAT.depts.filter((d) => d.id === $('deptSel').value)[0] : null;
    $('cAv').textContent = initials(e.name);
    $('cWho').textContent = e.name + (dept ? ' (' + dept.name + ')' : '');
    $('cList').innerHTML = Object.keys(CART).map((k) => { const it = itemOf(k); return '<li><div class="n"><b>' + esc(it.name) + '</b>' + (it.detail ? '<span>' + esc(it.detail) + '</span>' : '') + '</div><span class="q">' + CART[k] + ' ' + esc(it.unit) + '</span></li>'; }).join('');
    $('cReasonLbl').textContent = a.reasonLabel + (a.reasonRequired ? ' *' : '');
    $('cReasonWrap').hidden = !CAT.reasons.length;
    $('cReasons').innerHTML = '<option value="">เลือก' + esc(a.reasonLabel.split('/')[0].trim()) + '</option>' +
      CAT.reasons.map((r) => '<option value="' + esc(r.id) + '"' + (REASON === r.id ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('');
    $('cReasons').required = !!a.reasonRequired && CAT.reasons.length > 0;
    $('cAckWrap').hidden = !a.askAck; $('cAckLbl').textContent = a.ackLabel; $('cAck').checked = false;
    $('cErr').textContent = '';
    updNoteLbl();
    CLIENT_ID = uid();
    $('dConfirm').showModal();
  }
  $('btnNext').addEventListener('click', openConfirm);
  $('btnNext2').addEventListener('click', openConfirm);
  function updNoteLbl() {
    const r = CAT.reasons.filter((x) => x.id === REASON)[0];
    $('cNoteLbl').textContent = r && r.needNote ? 'ระบุรายละเอียด *' : 'รายละเอียดเพิ่มเติม (ถ้ามี)';
  }
  // ข้อความเตือนภาษาไทยเมื่อยังไม่เลือก (แทนข้อความภาษาอังกฤษของเบราว์เซอร์)
  $('cReasons').addEventListener('invalid', () => $('cReasons').setCustomValidity('กรุณาเลือก' + CAT.app.reasonLabel.split('/')[0].trim()));
  $('cReasons').addEventListener('change', () => {
    $('cReasons').setCustomValidity('');
    REASON = $('cReasons').value;
    updNoteLbl();
    const r = CAT.reasons.filter((x) => x.id === REASON)[0];
    if (r && r.needNote) $('cNote').focus();
  });
  $('fConfirm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const btn = $('btnSubmit'), lbl = btn.querySelector('span');
    busy(btn, true); $('cErr').textContent = ''; lbl.textContent = 'กำลังส่ง…';
    const input = { empId: EMP, deptId: $('deptSel').value, reasonId: REASON, note: $('cNote').value, ack: $('cAck').checked,
      lines: Object.keys(CART).map((k) => ({ itemId: k, qty: CART[k] })), device: DEVICE, clientId: CLIENT_ID };
    api('submitRequest', SITE, input).then((r) => {
      $('dConfirm').close();
      CART = {}; REASON = ''; $('cNote').value = '';
      $('doneId').textContent = r.id;
      $('doneWho').textContent = r.empName;
      $('doneAt').textContent = fmtDT(r.at);
      $('doneList').innerHTML = r.lines.map((l) => '<li><div class="n"><b>' + esc(l.name) + '</b></div><span class="q"><b>' + l.qty + '</b> ' + esc(l.unit) + '</span></li>').join('');
      $('doneLine').innerHTML = r.lineSent === 'daily' ? ic('message', 'sm') + 'บันทึกแล้ว ผู้ดูแลจะได้รับสรุปทาง LINE ตอนเย็น' : r.lineSent ? ic('message', 'sm') + 'แจ้งผู้ดูแลทาง LINE แล้ว' : ic('clock', 'sm') + 'บันทึกแล้ว ระบบจะส่งแจ้งเตือน LINE ให้อีกครั้ง';
      show('vDone');
      loadCatalog(true);
    }).catch((e) => {
      $('cErr').textContent = e.message;
      if (/ของไม่พอ|ปิดใช้งาน/.test(e.message)) loadCatalog(true);
    }).finally(() => { busy(btn, false); lbl.textContent = 'ยืนยันเบิก'; });
  });
  $('btnAgain').addEventListener('click', () => { show('vStaff'); renderStaff(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && CAT && !$('vStaff').hidden && Date.now() - CAT_AT > 120000) loadCatalog(true);
  });

  // ติดตั้งเป็นแอป (PWA)
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; $('btnInstall').hidden = false; });
  $('btnInstall').addEventListener('click', () => { if (!installEvt) return; installEvt.prompt(); installEvt.userChoice.finally(() => { installEvt = null; $('btnInstall').hidden = true; }); });
  const standalone = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  if (!IN_GAS && !standalone && /iphone|ipad|ipod/i.test(navigator.userAgent) && !LS.get('iosTip')) $('iosTip').hidden = false;
  $('iosTipX').addEventListener('click', () => { $('iosTip').hidden = true; LS.set('iosTip', '1'); });
  if (!IN_GAS && 'serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  // ================================================================ ผู้ดูแล: PIN
  let TOKEN = SS.get('atk'), PIN = '', AD = null, DASH = null, DX = null;
  function openAdmin() {
    if (TOKEN) { show('vBoot'); loadAdmin(); return; }
    PIN = ''; drawPin(); $('pinErr').textContent = ''; show('vPin');
  }
  function drawPin() { $('dots').innerHTML = [0, 1, 2, 3, 4, 5].map((i) => '<i' + (i < PIN.length ? ' class="on"' : '') + '></i>').join(''); }
  $('keypad').innerHTML = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'B'].map((k) =>
    k === 'C' ? '<button type="button" class="fn" data-k="C">ล้าง</button>' : k === 'B' ? '<button type="button" class="fn" data-k="B" aria-label="ลบ">' + ic('backspace') + '</button>'
      : '<button type="button" data-k="' + k + '">' + k + '</button>').join('');
  function pinKey(k) {
    if (k === 'C') PIN = ''; else if (k === 'B') PIN = PIN.slice(0, -1); else if (PIN.length < 6) PIN += k;
    drawPin();
    if (PIN.length === 6) {
      const p = PIN; PIN = '';
      $('pinErr').textContent = 'กำลังตรวจสอบ…';
      api('adminLogin', p, DEVICE).then((r) => {
        TOKEN = r.token; SS.set('atk', TOKEN); $('pinErr').textContent = '';
        if (r.me.mustChangePin) { show('vAdmin'); openChangePin(true, p); } else { show('vBoot'); loadAdmin(); }
      }).catch((e) => { $('pinErr').textContent = e.message; drawPin(); });
    }
  }
  $('keypad').addEventListener('click', (ev) => { const b = ev.target.closest('[data-k]'); if (b) pinKey(b.dataset.k); });
  document.addEventListener('keydown', (ev) => { if (!$('vPin').hidden && /^[0-9]$|^Backspace$/.test(ev.key)) pinKey(ev.key === 'Backspace' ? 'B' : ev.key); });
  function onAuthErr(e) {
    if (/SESSION/.test(e.message)) { TOKEN = null; SS.set('atk', null); toast('หมดเวลาใช้งาน กรุณาใส่ PIN ใหม่'); openAdmin(); return true; }
    if (/เปลี่ยน PIN/.test(e.message)) { openChangePin(true); return true; }
    return false;
  }
  $('btnLogout').addEventListener('click', () => { api('adminLogout', TOKEN).catch(() => {}); TOKEN = null; SS.set('atk', null); AD = null; DASH = null; location.hash = ''; route(); });

  // ================================================================ ผู้ดูแล: ข้อมูล
  let TAB = 'dash';
  function loadAdmin() {
    return Promise.all([api('getAdminData', TOKEN), api('getDashData', TOKEN)]).then(([a, d]) => {
      AD = a; DASH = d; DX = expandDash_(d); YD = null; APP_ICON = hasIcon(a.app.icon) ? a.app.icon : 'cross';
      show('vAdmin'); renderAdminShell(); renderTab();
    }).catch((e) => { if (!onAuthErr(e)) failView(e.message, () => loadAdmin()); });
  }
  function reloadDash() { return api('getDashData', TOKEN).then((d) => { DASH = d; DX = expandDash_(d); }); }
  function setAD(a) { AD = a; YD = null; renderTab(); }
  function renderAdminShell() {
    setAppName(AD.app.name);
    document.querySelectorAll('.add-item-l').forEach((e) => { e.textContent = 'เพิ่มรายการ' + itemWord(); });
    $('aWho').textContent = AD.me.name === AD.me.roleName ? AD.me.name : AD.me.name + ' (' + AD.me.roleName + ')';
    document.querySelectorAll('[data-need]').forEach((el) => { el.hidden = !AD.can[el.dataset.need]; });
    $('hFlow').textContent = AD.app.reasonLabel.split('/')[0].trim() + ' → ' + AD.app.itemNoun + 'ที่ใช้';
  }
  $('aTabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tab]'); if (!b) return; TAB = b.dataset.tab; renderTab(); window.scrollTo(0, 0); });
  $('btnReload').addEventListener('click', () => loadAdmin().then(() => toast('โหลดข้อมูลใหม่แล้ว')));
  function renderTab() {
    document.querySelectorAll('#aTabs button').forEach((b) => { b.classList.toggle('on', b.dataset.tab === TAB); b.setAttribute('aria-current', b.dataset.tab === TAB ? 'page' : 'false'); });
    $('tDash').hidden = TAB !== 'dash'; $('tYear').hidden = TAB !== 'year'; $('tStock').hidden = TAB !== 'stock'; $('tReqs').hidden = TAB !== 'reqs'; $('tMaster').hidden = TAB !== 'master'; $('tSet').hidden = TAB !== 'set';
    ({ dash: renderDash, year: renderYear, stock: renderStock, reqs: renderReqs, master: renderMaster, set: renderSet })[TAB]();
  }
  const groupName = (id) => { const g = AD.groups.filter((x) => x.id === id)[0]; return g ? g.name : ''; };
  const deptName = (id) => { const d = AD.depts.filter((x) => x.id === id)[0]; return d ? d.short : ''; };

  // ---------- Dashboard
  const F = { preset: 'month', from: '', to: '', gran: 'day', empId: '', itemId: '', reasonId: '', deptId: '' };
  const PRESETS = [['today', 'วันนี้'], ['7d', '7 วัน'], ['month', 'เดือนนี้'], ['year', 'ปีนี้'], ['all', 'ทั้งหมด'], ['custom', 'กำหนดเอง']];
  function presetRange(p) {
    const now = new Date(), t = isoDay(now);
    if (p === 'today') return [t, t, 'day'];
    if (p === '7d') return [isoDay(new Date(now - 6 * 86400000)), t, 'day'];
    if (p === 'month') return [t.slice(0, 8) + '01', t, 'day'];
    if (p === 'year') return [t.slice(0, 5) + '01-01', t, 'month'];
    if (p === 'all') return ['', '', 'month'];
    return [F.from, F.to, F.gran];
  }
  $('preset').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-p]'); if (!b) return;
    F.preset = b.dataset.p;
    if (F.preset === 'custom') { if (!F.from) { const r = presetRange('month'); F.from = r[0]; F.to = r[1]; } }
    else { const r = presetRange(F.preset); F.from = r[0]; F.to = r[1]; F.gran = r[2]; }
    renderDash();
  });
  $('gran').addEventListener('click', (ev) => { const b = ev.target.closest('[data-g]'); if (!b) return; F.gran = b.dataset.g; renderDash(); });
  ['dFrom', 'dTo'].forEach((id) => $(id).addEventListener('change', () => { F.from = $('dFrom').value; F.to = $('dTo').value; renderDash(); }));
  $('fEmp').addEventListener('change', () => { F.empId = $('fEmp').value; renderDash(); });
  $('fItem').addEventListener('change', () => { F.itemId = $('fItem').value; renderDash(); });
  $('fChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-x]'); if (!b) return; F[b.dataset.x] = ''; renderDash(); });
  (function () { const r = presetRange('month'); F.from = r[0]; F.to = r[1]; F.gran = r[2]; })();

  let CHARTS = {};
  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  const rangeText = () => (F.preset === 'all' ? 'ข้อมูลทั้งหมด' : F.from === F.to ? fmtD(F.from) : fmtD(F.from) + ' ถึง ' + fmtD(F.to));
  function filterLabel() {
    const parts = [rangeText()];
    if (F.empId) parts.push('พนักงาน: ' + (AD.employees.filter((e) => e.id === F.empId)[0] || {}).name);
    if (F.itemId) parts.push('รายการ: ' + (DASH.items[F.itemId] || {}).name);
    if (F.reasonId) parts.push('สาเหตุ: ' + ((DX.reqs.filter((x) => x.reasonId === F.reasonId)[0] || {}).reasonName || ''));
    if (F.deptId) parts.push('หน่วยงาน: ' + (deptName(F.deptId) || 'ไม่ระบุ'));
    return parts.join(', ');
  }
  function renderDash() {
    if (!DX) return;
    $('preset').innerHTML = PRESETS.map((p) => '<button class="' + (F.preset === p[0] ? 'on' : '') + '" data-p="' + p[0] + '">' + p[1] + '</button>').join('');
    $('gran').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.g === F.gran));
    $('customRange').hidden = F.preset !== 'custom';
    $('dFrom').value = F.from; $('dTo').value = F.to;
    const emps = AD.employees.slice().sort((a, b) => a.name.localeCompare(b.name, 'th'));
    $('fEmp').innerHTML = '<option value="">พนักงานทุกคน</option>' + emps.map((e) => '<option value="' + esc(e.id) + '"' + (e.id === F.empId ? ' selected' : '') + '>' + esc(e.name) + '</option>').join('');
    $('fItem').innerHTML = '<option value="">ทุกรายการ</option>' + AD.items.map((i) => '<option value="' + esc(i.id) + '"' + (i.id === F.itemId ? ' selected' : '') + '>' + esc(i.name + (i.detail ? ' ' + i.detail : '')) + '</option>').join('');
    $('fChips').innerHTML = [['reasonId', 'สาเหตุ'], ['deptId', 'หน่วยงาน'], ['empId', 'พนักงาน'], ['itemId', 'รายการ']].filter((x) => F[x[0]]).map((x) => {
      const label = x[0] === 'reasonId' ? (DX.reqs.filter((r) => r.reasonId === F.reasonId)[0] || {}).reasonName : x[0] === 'deptId' ? deptName(F.deptId) || 'ไม่ระบุ'
        : x[0] === 'empId' ? (AD.employees.filter((e) => e.id === F.empId)[0] || {}).name : (DASH.items[F.itemId] || {}).name;
      return '<span class="fchip">' + x[1] + ': ' + esc(label) + '<button data-x="' + x[0] + '" aria-label="ล้างตัวกรอง ' + x[1] + '">' + ic('x', 'sm') + '</button></span>';
    }).join('');

    const flt = { from: F.from, to: F.to, gran: F.gran, empId: F.empId, itemId: F.itemId, reasonId: F.reasonId === '-' ? '' : F.reasonId, deptId: F.deptId === '-' ? '' : F.deptId };
    const A = aggregate_(DX, flt);
    const stock = {};
    AD.items.forEach((i) => { if (i.active) stock[i.id] = i.stock; });
    const X = insights_(DX, flt, { today: isoDay(new Date()), stock: stock, days: 30 });
    LAST = { A: A, X: X };
    $('dashRange').textContent = filterLabel();
    $('trendNote').textContent = A.from ? fmtD(A.from) + ' ถึง ' + fmtD(A.to) : '';
    $('dashPrintHead').innerHTML = '<img class="brandmark" src="' + LOGO_SVG + '" alt=""><div><h2>' + esc(AD.app.name) + ': สรุปการเบิก</h2><span class="muted">' + esc(filterLabel()) + ' (พิมพ์เมื่อ ' + esc(new Date().toLocaleString('th-TH')) + ')</span></div>';
    $('dashUpdated').textContent = 'ข้อมูล ณ ' + DASH.updated;
    renderBrief(A, X); renderKpis(A, X); renderRunway(X); renderRanks(A, X); renderLocSum(flt);
    drawFlow(X);
    $('deptCard').hidden = !A.depts.some((d) => d.id !== '-');
    loadScript(LIB.chart).then(() => drawCharts(A, X)).catch((e) => toast(e.message));
  }
  let LAST = null, TM = 'requests';
  const reasonWord = () => AD.app.reasonLabel.split('/')[0].trim();
  const pctChange = (a, b) => (b ? Math.round((a - b) / b * 100) : null);
  const PRESET_WORD = { today: 'วันนี้', '7d': '7 วันที่ผ่านมา', month: 'เดือนนี้', year: 'ปีนี้', all: 'ตั้งแต่เริ่มเก็บข้อมูล', custom: 'ช่วงที่เลือก' };
  const PALETTE = ['#0a64c8', '#00aeef', '#2b3f86', '#6fa8e8', '#0b8f9a', '#9aa6bf'];
  const FONT = "'IBM Plex Sans Thai', sans-serif";
  $('trendMetric').addEventListener('click', (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; TM = b.dataset.m; renderDash(); });

  // ประโยคสรุปอัตโนมัติ
  function renderBrief(A, X) {
    const n = A.kpi.requests, when = PRESET_WORD[F.preset] || 'ช่วงที่เลือก';
    const parts = [];
    if (!n) parts.push(when + 'ยังไม่มีการเบิก' + (F.empId || F.itemId || F.reasonId || F.deptId ? 'ตามตัวกรองที่เลือก' : ''));
    else {
      let s = when + 'เบิก <b>' + nf(n) + ' ครั้ง</b> รวม ' + nf(A.kpi.qty) + ' หน่วย จาก ' + nf(A.kpi.people) + ' คน';
      if (X.prev) {
        const p = pctChange(n, X.prev.kpi.requests);
        s += p == null ? '' : p === 0 ? ' เท่ากับ' + X.prev.label : (p > 0 ? ' เพิ่มขึ้น ' : ' ลดลง ') + '<b>' + Math.abs(p) + '%</b> จาก' + X.prev.label;
      }
      parts.push(s);
      const r0 = A.topReasons[0];
      if (r0 && r0.id !== '-' && !F.reasonId) {
        const ri = X.flows.reasons.findIndex((r) => r.id === r0.id);
        const best = X.flows.links.filter((l) => l.r === ri && X.flows.items[l.i].id !== '*').sort((a, b) => b.n - a.n)[0];
        parts.push(reasonWord() + 'ที่พบมากที่สุดคือ <b>' + esc(r0.name) + '</b> (' + Math.round(r0.requests / n * 100) + '%)' + (best && !F.itemId ? ' ส่วนใหญ่ใช้ <b>' + esc(X.flows.items[best.i].name) + '</b>' : ''));
      }
    }
    const soon = X.runway.filter((r) => r.days != null && r.days <= 7);
    parts.push(soon.length ? 'มี <b class="bad">' + soon.length + ' รายการ</b> ที่หมดแล้วหรือคาดว่าจะหมดภายใน 7 วัน' : 'สต็อกทุกรายการพอใช้เกิน 7 วัน');
    $('brief').innerHTML = '<span class="brief-ic">' + ic('lightbulb') + '</span><p>' + parts.join(' · ') + '</p>';
  }

  // ตัวเลขหลัก + เทียบช่วงก่อน + เส้นแนวโน้มเล็ก
  function spark(vals) {
    if (vals.length < 2) return '';
    const m = Math.max.apply(null, vals) || 1, pts = vals.map((v, i) => (i * 100 / (vals.length - 1)).toFixed(1) + ',' + (27 - v / m * 23).toFixed(1));
    return '<svg class="spark" viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,28 ' + pts.join(' ') + ' 100,28" fill="#0a64c8" fill-opacity="0.08"/><polyline points="' + pts.join(' ') + '" fill="none" stroke="#0a64c8" stroke-width="1.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/></svg>';
  }
  function renderKpis(A, X) {
    const P = X.prev ? X.prev.kpi : null, k = A.kpi;
    const per = k.people ? k.requests / k.people : 0, pPer = P && P.people ? P.requests / P.people : 0;
    const staff = AD.employees.filter((e) => e.active && e.type !== 'จุดกลาง').length;
    const dl = (cur, prev) => {
      if (!P) return '';
      const p = pctChange(cur, prev);
      return p == null ? '' : '<span class="dl ' + (p > 0 ? 'up' : p < 0 ? 'dn' : '') + '">' + (p > 0 ? '+' : p < 0 ? '−' : '') + Math.abs(p) + '%</span> จาก' + X.prev.label;
    };
    const tiles = [
      ['ใบเบิก', nf(k.requests), dl(k.requests, P && P.requests) || 'ครั้ง', spark(A.series.map((s) => s.requests))],
      ['จำนวนที่เบิก', nf(k.qty), dl(k.qty, P && P.qty) || 'หน่วย', spark(A.series.map((s) => s.qty))],
      ['ผู้เบิก', nf(k.people) + (staff ? '<em>/ ' + nf(staff) + ' คน</em>' : ''), staff ? Math.round(Math.min(k.people, staff) / staff * 100) + '% ของพนักงาน' : 'คน', ''],
      ['เฉลี่ยต่อคน', per.toFixed(1), dl(Math.round(per * 10), Math.round(pPer * 10)) || 'ครั้ง/คน', ''],
    ];
    $('kpis').innerHTML = tiles.map((t) => '<div class="kpi"><span>' + t[0] + '</span><b>' + t[1] + '</b><small>' + t[2] + '</small>' + t[3] + '</div>').join('');
  }

  // สรุปแยกตามตู้ยา (ใช้ไป = สแกนเบิกที่ตู้หลัก + ใช้จากตู้ที่ได้จากการตรวจนับ)
  let LOCSUM = [];
  function renderLocSum(flt) {
    const L = (AD.locations || []).filter((l) => l.active !== false);
    $('locCard').hidden = L.length < 2;
    if (L.length < 2) return;
    LOCSUM = locSummary_(DX, flt, L);
    const max = Math.max.apply(null, LOCSUM.map((l) => l.used)) || 1, total = LOCSUM.reduce((s, l) => s + l.used, 0);
    const need = (id) => (AD.locStock || []).filter((r) => r.locId === id && r.active !== false && r.par !== '' && r.stock < r.par).length;
    const lastOf = (id) => (L.filter((l) => l.id === id)[0] || {}).lastCount;
    const unitOf = (rows) => { const u = rows.map((r) => r.unit).filter((x, i, a) => x && a.indexOf(x) === i); return u.length === 1 ? ' ' + esc(u[0]) : ' หน่วย'; };
    $('locSum').innerHTML = LOCSUM.map((l) => {
      const lc = lastOf(l.id), age = lc ? Math.floor((Date.now() - new Date(String(lc).replace(' ', 'T'))) / 864e5) : null, n = need(l.id);
      const how = l.main ? (l.counted ? 'สแกน ' + nf(l.scan) + ' + นับ ' + nf(l.counted) : 'สแกนเบิก') : 'จากการตรวจนับ';
      const inn = l.main ? ['รับเข้า', l.received] : ['เติมเข้า', l.refill];
      return '<div class="ls-row" role="button" tabindex="0" data-ls="' + esc(l.id) + '" aria-label="ดูรายการที่ใช้จาก ' + esc(l.name) + '">' +
        '<div class="ls-n"><b>' + esc(l.short) + (l.main ? ' <span class="tag info">ตู้หลัก</span>' : '') + '</b><span>' + esc(l.name) + '</span></div>' +
        '<div class="ls-use"><div class="ls-q"><b>' + nf(l.used) + '</b><small>ใช้ไป' + unitOf(l.items) + ' · ' + how + (total ? ' · ' + Math.round(l.share * 100) + '%' : '') + '</small></div>' +
        '<div class="meter"><i style="width:' + (l.used ? Math.max(3, l.used / max * 100) : 0) + '%"></i></div></div>' +
        '<div class="ls-in"><span>' + inn[0] + '</span><b>' + nf(inn[1]) + '</b></div>' +
        '<div class="ls-top">' + (l.top.length ? l.top.map((t) => esc(t.name) + ' <b>' + nf(t.qty) + '</b>').join('<br>') : '<span class="muted">' + (l.main ? 'ไม่มีการเบิก' : lc ? 'ไม่มียาที่ใช้ไป' : 'ยังไม่ได้ตรวจนับ') + '</span>') + '</div>' +
        '<div class="ls-st">' + (lc ? '<span class="tag ' + (age > 35 ? 'bad' : '') + '">นับ ' + fmtD(String(lc).slice(0, 10)) + '</span>' : (l.main ? '' : '<span class="tag warn">ยังไม่เคยนับ</span>')) +
        (n ? '<span class="tag warn">ต้องเติม ' + n + '</span>' : '') + '</div></div>';
    }).join('') + '<div class="ls-tot"><span>รวมทุกตู้</span><b>' + nf(total) + '</b><small>หน่วย</small></div>';
    $('locNote').innerHTML = 'ตู้ย่อยไม่มีการสแกน ยอด "ใช้ไป" มาจากการตรวจนับ (ยอดในระบบ − ยอดที่นับได้) จึงเข้าวันที่นับ' +
      (F.empId || F.reasonId || F.deptId ? ' · <b>ตัวกรองพนักงาน/อาการ/หน่วยงานมีผลเฉพาะการสแกนเบิกที่ตู้หลัก</b>' : '');
  }
  function openLocSum(id) {
    const l = LOCSUM.filter((x) => x.id === id)[0]; if (!l) return;
    const info = '<p class="muted" style="margin:0 0 8px">' + esc(rangeText()) + ' · ใช้ไปรวม ' + nf(l.used) + ' หน่วย' + (l.main ? ' (สแกนเบิก ' + nf(l.scan) + (l.counted ? ', ตรวจนับ ' + nf(l.counted) : '') + ')' : '') +
      (l.main ? (l.received ? ' · รับเข้า ' + nf(l.received) : '') : (l.refill ? ' · เติมเข้า ' + nf(l.refill) : '')) + '</p>' +
      (l.items.length ? '<ul class="lines">' + l.items.map((t) => '<li><div class="n"><b>' + esc(t.name) + '</b></div><span class="q">' + nf(t.qty) + ' ' + esc(t.unit) + '</span></li>').join('') + '</ul>'
        : '<p class="empty">ไม่มียาที่ใช้ไปในช่วงนี้</p>');
    openForm(l.name, [['', info, 'info']], null, () => Promise.resolve());
    $('formSave').textContent = 'ตกลง';
  }
  $('locSum').addEventListener('click', (ev) => { const r = ev.target.closest('[data-ls]'); if (r) openLocSum(r.dataset.ls); });
  $('locSum').addEventListener('keydown', (ev) => { const r = ev.target.closest('[data-ls]'); if (r && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); openLocSum(r.dataset.ls); } });

  // สต็อกจะหมดในกี่วัน + ใกล้หมดอายุ
  function renderRunway(X) {
    const byId = {};
    AD.items.forEach((i) => { byId[i.id] = i; });
    const w = AD.app.expiryWarnDays, sub = subSum(), many = locs().length > 1;
    const rows = X.runway.filter((r) => r.days != null).slice(0, 6);
    X.runway.filter((r) => r.days == null && byId[r.id] && isLowItem(byId[r.id], sub)).forEach((r) => rows.push(r));
    const dayTxt = (d) => (d === 0 ? 'หมดแล้ว' : d > 365 ? 'เกิน 1 ปี' : nf(d) + ' วัน');
    const lvl = (d) => (d == null ? 'warn' : d <= 7 ? 'bad' : d <= 21 ? 'warn' : 'ok');
    const exp = AD.items.filter((i) => i.active && i.exp && i.stock > 0 && daysTo(i.exp) <= w).sort((a, b) => a.exp.localeCompare(b.exp));
    $('runway').innerHTML = (rows.length ? rows.map((r) => {
      const it = byId[r.id], low = !!it && isLowItem(it, sub);
      return '<div class="rw"><div class="rw-n"><b>' + esc(r.name) + '</b><span>เหลือ ' + nf(r.stock) + ' ' + esc(r.unit) + (!r.rate ? ', 30 วันไม่มีการเบิก' : r.rate < 0.1 ? ', ใช้ ' + nf(r.used) + ' ' + esc(r.unit) + ' ใน 30 วัน' : ', ใช้ราว ' + (r.rate >= 1 ? nf(Math.round(r.rate)) : r.rate.toFixed(1)) + ' ' + esc(r.unit) + '/วัน') +
        (low ? ' <span class="tag warn">' + (many ? 'ตู้หลักเหลือ ' + nf(mainStock(it, sub)) + ' ' : '') + 'ต่ำกว่าขั้นต่ำ</span>' : '') + '</span></div><div class="meter"><i class="' + lvl(r.days) + '" style="width:' + (r.days == null ? 100 : Math.max(4, Math.min(100, r.days / 60 * 100))) + '%"></i></div>' +
        '<b class="rw-d ' + lvl(r.days) + '">' + (r.days == null ? '-' : dayTxt(r.days)) + '</b></div>';
    }).join('') : '<div class="empty">' + ic('shield-check') + 'ยังไม่มีการใช้ใน 30 วันล่าสุด</div>') +
      (exp.length ? '<div class="sub-hd">' + ic('clock', 'sm') + 'ใกล้หมดอายุ</div>' + exp.map((i) => { const d = daysTo(i.exp); return '<div class="rw"><div class="rw-n"><b>' + esc(i.name) + '</b><span>หมดอายุ ' + fmtD(i.exp) + (i.expQty && i.expQty < i.stock ? ' (' + nf(i.expQty) + ' ' + esc(i.unit) + ')' : '') + '</span></div><span class="tag ' + (d < 0 ? 'bad' : 'warn') + '">' + (d < 0 ? 'หมดอายุแล้ว' : 'อีก ' + d + ' วัน') + '</span></div>'; }).join('') : '');
  }

  // อันดับผู้เบิก / รายการ
  function renderRanks(A, X) {
    const total = A.kpi.requests || 1;
    const emp = A.topEmp.slice(0, 8), em = emp.length ? emp[0].requests : 1;
    $('rankEmp').innerHTML = emp.length ? emp.map((e, i) => '<button type="button" class="rk' + (F.empId === e.id ? ' on' : '') + '" data-emp="' + esc(e.id) + '"><span class="rk-i">' + (i + 1) + '</span><span class="avatar">' + esc(initials(e.name)) + '</span>' +
      '<span class="rk-n"><b>' + esc(e.name) + '</b><span>' + (X.empMain[e.id] ? 'ส่วนใหญ่ ' + esc(X.empMain[e.id]) : '') + '</span><span class="meter"><i style="width:' + Math.round(e.requests / em * 100) + '%"></i></span></span><span class="rk-v"><b>' + nf(e.requests) + '</b> ครั้ง</span></button>').join('')
      : '<div class="empty">' + ic('users') + 'ไม่มีข้อมูลในช่วงนี้</div>';
    const its = A.topItems.slice().sort((a, b) => b.requests - a.requests || b.qty - a.qty).slice(0, 8), im = its.length ? Math.max.apply(null, its.map((x) => x.requests)) : 1;
    $('rankItem').innerHTML = its.length ? its.map((t, i) => '<button type="button" class="rk' + (F.itemId === t.id ? ' on' : '') + '" data-item="' + esc(t.id) + '"><span class="rk-i">' + (i + 1) + '</span>' +
      '<span class="rk-n"><b>' + esc(t.name) + '</b><span>' + nf(t.requests) + ' ครั้ง, ' + Math.round(t.requests / total * 100) + '% ของใบเบิก</span><span class="meter"><i style="width:' + Math.round(t.requests / im * 100) + '%"></i></span></span><span class="rk-v"><b>' + nf(t.qty) + '</b> ' + esc(t.unit) + '</span></button>').join('')
      : '<div class="empty">' + ic('pill') + 'ไม่มีข้อมูลในช่วงนี้</div>';
  }
  $('rankEmp').addEventListener('click', (ev) => { const b = ev.target.closest('[data-emp]'); if (!b) return; F.empId = F.empId === b.dataset.emp ? '' : b.dataset.emp; renderDash(); });
  $('rankItem').addEventListener('click', (ev) => { const b = ev.target.closest('[data-item]'); if (!b) return; F.itemId = F.itemId === b.dataset.item ? '' : b.dataset.item; renderDash(); });

  // อาการ → รายการ (แถบไหล) วาดเป็น SVG ตามความกว้างจริง ตัวอักษรจึงไม่เล็กลงบนมือถือ
  const svgText = (x, y, txt, o) => '<text x="' + x + '" y="' + y + '" font-family="' + FONT + '" font-size="' + ((o && o.size) || 12) + '" fill="' + ((o && o.fill) || '#5b6784') + '"' + (o && o.anchor ? ' text-anchor="' + o.anchor + '"' : '') + (o && o.weight ? ' font-weight="' + o.weight + '"' : '') + '>' + esc(txt) + '</text>';
  const clip = (s, n) => (String(s).length > n ? String(s).slice(0, n - 1) + '…' : String(s));
  function drawFlow(X) {
    const fl = X.flows, box = $('flow');
    if (!fl.links.length) { box.innerHTML = '<div class="empty">' + ic('split') + 'ไม่มีข้อมูลในช่วงนี้</div>'; return; }
    const W = Math.max(300, box.clientWidth || 560), narrow = W < 480;
    const LW = narrow ? 104 : 210, RW = narrow ? 112 : 220, x1 = LW, x2 = W - RW, nodeW = 8, gap = 10;
    const total = fl.reasons.reduce((s, r) => s + r.n, 0), rows = Math.max(fl.reasons.length, fl.items.length);
    // ทุกโหนดได้ช่องอย่างน้อย MIN px เพื่อไม่ให้ชื่อทับกัน · ความหนาแถบยังเป็นสัดส่วนจริง
    const MIN = 30, k = Math.max(1.2, (Math.max(220, rows * 44) - gap * (rows - 1)) / total);
    const span = (arr) => arr.reduce((s, x) => s + Math.max(MIN, x.n * k), 0) + gap * (arr.length - 1);
    const H = Math.ceil(Math.max(span(fl.reasons), span(fl.items))) + 4;
    const place = (arr) => { let y = (H - span(arr)) / 2; return arr.map((x) => { const h = Math.max(2, x.n * k), slot = Math.max(MIN, x.n * k); const o = { y: y + (slot - h) / 2, h: h, u: 0 }; y += slot + gap; return o; }); };
    const PL = place(fl.reasons), PR = place(fl.items), mid = (x1 + nodeW + x2) / 2;
    const colOf = (i) => (fl.reasons[i].id === '*' ? '#9aa6bf' : PALETTE[i % 5]);
    let out = '';
    fl.links.forEach((l) => {
      const h = l.n * k, a = PL[l.r].y + PL[l.r].u, b = PR[l.i].y + PR[l.i].u;
      PL[l.r].u += h; PR[l.i].u += h;
      out += '<path d="M' + (x1 + nodeW) + ',' + a + 'C' + mid + ',' + a + ' ' + mid + ',' + b + ' ' + x2 + ',' + b + 'L' + x2 + ',' + (b + h) + 'C' + mid + ',' + (b + h) + ' ' + mid + ',' + (a + h) + ' ' + (x1 + nodeW) + ',' + (a + h) + 'Z" fill="' + colOf(l.r) + '" fill-opacity="0.22"><title>' +
        esc(fl.reasons[l.r].name + ' → ' + fl.items[l.i].name + ': ' + l.n + ' ครั้ง') + '</title></path>';
    });
    const chars = narrow ? 11 : 26;
    fl.reasons.forEach((r, i) => {
      const p = PL[i], cy = p.y + p.h / 2;
      out += '<g class="fnode" data-fr="' + esc(r.id) + '"><rect x="' + x1 + '" y="' + p.y + '" width="' + nodeW + '" height="' + p.h + '" rx="2" fill="' + colOf(i) + '"/>' +
        svgText(x1 - 8, cy - 1, clip(r.name, chars), { anchor: 'end', fill: '#16224a', weight: 500 }) + svgText(x1 - 8, cy + 13, r.n + ' ครั้ง', { anchor: 'end', size: 11 }) + '<title>' + esc(r.name) + '</title></g>';
    });
    fl.items.forEach((t, i) => {
      const p = PR[i], cy = p.y + p.h / 2;
      out += '<g class="fnode" data-fi="' + esc(t.id) + '"><rect x="' + x2 + '" y="' + p.y + '" width="' + nodeW + '" height="' + p.h + '" rx="2" fill="#5b6784"/>' +
        svgText(x2 + nodeW + 8, cy - 1, clip(t.name, chars), { fill: '#16224a', weight: 500 }) + svgText(x2 + nodeW + 8, cy + 13, t.n + ' ครั้ง', { size: 11 }) + '<title>' + esc(t.name) + '</title></g>';
    });
    box.innerHTML = '<svg width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="ความเชื่อมโยงระหว่าง' + esc(reasonWord()) + 'กับรายการที่เบิก">' + out + '</svg>';
  }
  $('flow').addEventListener('click', (ev) => {
    const r = ev.target.closest('[data-fr]'), t = ev.target.closest('[data-fi]');
    if (r && r.dataset.fr !== '*') { F.reasonId = F.reasonId === r.dataset.fr ? '' : r.dataset.fr; renderDash(); }
    if (t && t.dataset.fi !== '*') { F.itemId = F.itemId === t.dataset.fi ? '' : t.dataset.fi; renderDash(); }
  });

  let RZ = 0, RW_ = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === RW_) return;
    RW_ = window.innerWidth; clearTimeout(RZ);
    RZ = setTimeout(() => { if (LAST && !$('vAdmin').hidden && TAB === 'dash') drawFlow(LAST.X); }, 200);
  });

  function drawCharts(A, X) {
    Object.keys(CHARTS).forEach((k) => CHARTS[k].destroy());
    CHARTS = {};
    const C = window.Chart;
    C.defaults.font.family = css('--font') || 'sans-serif';
    C.defaults.font.size = 12;
    C.defaults.color = css('--text-2');
    C.defaults.borderColor = css('--line-2');
    const brand = '#0a64c8', tip = { backgroundColor: css('--navy'), padding: 10, cornerRadius: 8, titleFont: { weight: '600' } };
    const labelOf = (k) => (F.gran === 'day' ? new Date(k + 'T00:00:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' }) : F.gran === 'month' ? new Date(k + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' }) : String(Number(k) + 543));
    const unit = TM === 'qty' ? 'หน่วย' : 'ครั้ง';
    $('trendMetric').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === TM));
    const cur = A.series.map((s) => s[TM]);
    const ps = X.prev ? X.prev.series.slice(0, cur.length) : [];
    const peak = cur.indexOf(Math.max.apply(null, cur.concat([0])));
    $('trendLegend').innerHTML = '<span><i class="ln"></i>ช่วงนี้</span>' + (X.prev ? '<span><i class="ln dash"></i>' + esc(X.prev.label) + '</span>' : '') +
      (cur.length && cur[peak] ? '<span class="pk">สูงสุด <b>' + nf(cur[peak]) + ' ' + unit + '</b> (' + esc(labelOf(A.series[peak].key)) + ')</span>' : '');
    const ds = [{ label: 'ช่วงนี้', data: cur, borderColor: brand, backgroundColor: 'rgba(10,100,200,0.10)', fill: 'origin', borderWidth: 2, cubicInterpolationMode: 'monotone',
      pointRadius: cur.map((v, i) => (i === peak && v ? 5 : cur.length > 31 ? 0 : 2.5)), pointBackgroundColor: brand, pointBorderColor: '#fff', pointBorderWidth: cur.map((v, i) => (i === peak ? 2 : 0)) }];
    if (X.prev) ds.push({ label: X.prev.label, data: ps.map((s) => s[TM]), borderColor: '#9aa6bf', borderDash: [5, 4], borderWidth: 1.5, pointRadius: 0, cubicInterpolationMode: 'monotone', fill: false });
    CHARTS.trend = new C($('cTrend'), {
      type: 'line',
      data: { labels: A.series.map((s) => labelOf(s.key)), datasets: ds },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
        scales: { y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: '#eef2f7' }, border: { display: false } }, x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 12 } } },
        plugins: { legend: { display: false }, tooltip: Object.assign({ callbacks: {
          label: (it) => (it.datasetIndex === 1 && ps[it.dataIndex] ? X.prev.label + ' (' + labelOf(ps[it.dataIndex].key) + ')' : 'ช่วงนี้') + ': ' + nf(it.raw) + ' ' + unit } }, tip) } },
    });
    // หน่วยงาน: วงแหวน + คำอธิบายด้านข้าง
    if (!$('deptCard').hidden) {
      let rows = A.depts.slice();
      if (rows.length > 6) { const rest = rows.slice(5); rows = rows.slice(0, 5).concat([{ id: '*', name: 'อื่นๆ', requests: rest.reduce((s, r) => s + r.requests, 0) }]); }
      const tot = rows.reduce((s, r) => s + r.requests, 0) || 1;
      const col = (r, i) => (r.id === '*' || r.id === '-' ? '#c8d0de' : PALETTE[i % 5]);
      $('deptTotal').innerHTML = '<b>' + nf(tot) + '</b><span>ครั้ง</span>';
      $('deptLegend').innerHTML = rows.map((r, i) => '<button type="button" data-dept="' + esc(r.id) + '"' + (F.deptId === r.id ? ' class="on"' : '') + '><i style="background:' + col(r, i) + '"></i><span>' + esc(r.name) + '</span><b>' + Math.round(r.requests / tot * 100) + '%</b></button>').join('');
      CHARTS.dept = new C($('cDept'), {
        type: 'doughnut',
        data: { labels: rows.map((r) => r.name), datasets: [{ data: rows.map((r) => r.requests), backgroundColor: rows.map(col), borderColor: '#fff', borderWidth: 2, hoverOffset: 4 }] },
        options: { maintainAspectRatio: false, cutout: '70%', plugins: { legend: { display: false }, tooltip: Object.assign({ callbacks: { label: (it) => it.label + ': ' + nf(it.raw) + ' ครั้ง' } }, tip) },
          onClick: (e, els) => { if (!els.length) return; const r = rows[els[0].index]; if (r.id === '*') return; F.deptId = F.deptId === r.id ? '' : r.id; renderDash(); } },
      });
    }
  }
  $('deptLegend').addEventListener('click', (ev) => { const b = ev.target.closest('[data-dept]'); if (!b || b.dataset.dept === '*') return; F.deptId = F.deptId === b.dataset.dept ? '' : b.dataset.dept; renderDash(); });

  // ---------- Export (html2canvas วาด <svg><use> ไม่ได้ → สลับไอคอนเป็นรูป SVG ชั่วคราวระหว่างถ่าย แล้วสลับคืน)
  function iconsToImages(root) {
    const swaps = [];
    root.querySelectorAll('svg').forEach((svg) => {
      const u = svg.querySelector('use'), sym = u && document.getElementById((u.getAttribute('href') || '').slice(1));
      if (!sym) return;
      const cs = getComputedStyle(svg), w = parseFloat(cs.width) || 20, h = parseFloat(cs.height) || 20;
      const paint = svg.classList.contains('ic') ? ' fill="none" stroke="' + cs.color + '" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"' : '';
      const img = new Image(w, h);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="' + sym.getAttribute('viewBox') + '" width="' + w + '" height="' + h + '"' + paint + '>' + sym.innerHTML + '</svg>');
      img.style.cssText = 'width:' + w + 'px;height:' + h + 'px;flex:none;vertical-align:middle';
      svg.replaceWith(img);
      swaps.push([img, svg]);
    });
    return () => swaps.forEach(([img, svg]) => img.replaceWith(svg));
  }
  function snap(el, opts) {
    return loadScript(LIB.h2c).then(() => {
      const ph = el.querySelector('.print-only');
      if (ph) ph.style.display = 'flex';
      const restore = iconsToImages(el);
      const done = () => { restore(); if (ph) ph.style.display = ''; };
      return window.html2canvas(el, Object.assign({ scale: 2, backgroundColor: css('--bg') || '#fff', useCORS: true }, opts || {}))
        .then((cv) => { done(); return cv; }, (e) => { done(); throw e; });
    });
  }
  const fileStamp = () => AD.app.prefix + '-dashboard-' + isoDay(new Date());
  function download(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  $('expPng').addEventListener('click', (ev) => {
    const b = ev.currentTarget; busy(b, true);
    snap($('dashBody')).then((cv) => download(cv.toDataURL('image/png'), fileStamp() + '.png')).catch((e) => toast(e.message)).finally(() => busy(b, false));
  });
  $('expPdf').addEventListener('click', (ev) => {
    const b = ev.currentTarget; busy(b, true);
    Promise.all([snap($('dashBody')), loadScript(LIB.pdf)]).then(([cv]) => {
      const pdf = new window.jspdf.jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      const W = 190, H = 277, pageH = Math.floor(cv.width * (H / W));
      for (let y = 0, page = 0; y < cv.height; y += pageH, page++) {
        const part = document.createElement('canvas');
        part.width = cv.width; part.height = Math.min(pageH, cv.height - y);
        part.getContext('2d').drawImage(cv, 0, y, cv.width, part.height, 0, 0, cv.width, part.height);
        if (page) pdf.addPage();
        pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, W, W * part.height / cv.width);
      }
      pdf.save(fileStamp() + '.pdf');
    }).catch((e) => toast(e.message)).finally(() => busy(b, false));
  });
  $('expCsv').addEventListener('click', () => {
    const inReq = {};
    DX.reqs.forEach((r) => {
      if (r.status !== 'สำเร็จ' || (F.from && r.date < F.from) || (F.to && r.date > F.to) || (F.empId && r.empId !== F.empId) ||
        (F.reasonId && r.reasonId !== F.reasonId) || (F.deptId && r.deptId !== F.deptId)) return;
      inReq[r.id] = r;
    });
    const q = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"';
    const rows = [['วันที่', 'เวลา', 'เลขใบเบิก', 'ผู้เบิก', 'หน่วยงาน', 'สาเหตุ', 'รายละเอียด', 'รหัสรายการ', 'รายการ', 'จำนวน', 'หน่วย', 'ช่องทาง']];
    DX.lines.forEach((l) => {
      const r = inReq[l.reqId];
      if (!r || (F.itemId && l.itemId !== F.itemId)) return;
      const it = DASH.items[l.itemId] || {};
      rows.push([r.date, r.at.slice(11, 16), r.id, r.empName, r.deptName, r.reasonName, r.note, l.itemId, it.name, l.qty, it.unit, r.channel]);
    });
    const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    download(url, AD.app.prefix + '-เบิก-' + isoDay(new Date()) + '.csv');
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('ส่งออก ' + (rows.length - 1) + ' บรรทัดแล้ว');
  });

  // ---------- สรุปรายปี (getYearData → ตาราง รายการ × ม.ค.–ธ.ค. · เปลี่ยนประเภท/ค้นหาไม่เรียกเซิร์ฟเวอร์)
  const MON = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const YTYPES = [['out', 'เบิก (สแกน)'], ['in', 'รับเข้า'], ['xfer', 'เติมตู้ย่อย'], ['used', 'ใช้จากตู้ (ตรวจนับ)'], ['adj', 'ปรับยอด'], ['close', 'คงเหลือสิ้นเดือน']];
  let YD = null, YY = '', YT = 'out';
  $('yType').innerHTML = YTYPES.map((t) => '<option value="' + t[0] + '">' + esc(t[1]) + '</option>').join('');
  $('yType').addEventListener('change', () => { YT = $('yType').value; drawYear(); });
  $('yq').addEventListener('input', () => drawYear());
  $('yYear').addEventListener('change', () => { YY = $('yYear').value; YD = null; renderYear(); });
  function renderYear() {
    if (YD && YD.year === (YY || YD.year)) { drawYear(); return; }
    $('yRows').innerHTML = '<tr><td class="muted" colspan="15">กำลังโหลด…</td></tr>'; $('yFoot').innerHTML = '';
    const ask = YY;
    api('getYearData', TOKEN, ask).then((d) => {
      if (ask !== YY) return;
      YD = d; YY = d.year;
      $('yYear').innerHTML = d.years.map((y) => '<option value="' + y + '"' + (y === d.year ? ' selected' : '') + '>พ.ศ. ' + (Number(y) + 543) + '</option>').join('');
      drawYear();
    }).catch((e) => { if (!onAuthErr(e)) $('yRows').innerHTML = '<tr><td colspan="15">' + esc(e.message) + '</td></tr>'; });
  }
  // ค่าในตาราง: [แถว {name, unit, min, low, v:[12 ค่า หรือ null], total}] ตามประเภท/คำค้นที่เลือก
  function yearTable() {
    const q = $('yq').value.trim().toLowerCase(), isBal = YT === 'close';
    return YD.rows.filter((r) => !q || (r.name + ' ' + r.id).toLowerCase().indexOf(q) >= 0).map((r) => {
      const v = r.m.map((c) => (c ? c[YT] : null));
      let last = null;
      v.forEach((x) => { if (x != null) last = x; });
      return { name: r.name, unit: r.unit, min: r.min, v: v, total: isBal ? last : v.reduce((s, x) => s + (x || 0), 0) };
    }).filter((r) => isBal || r.v.some((x) => x));
  }
  function drawYear() {
    if (!YD) return;
    YT = $('yType').value || 'out';   // เบราว์เซอร์อาจคืนค่าดรอปดาวน์เดิมหลังรีเฟรช
    const isBal = YT === 'close', rows = yearTable(), tName = YTYPES.filter((t) => t[0] === YT)[0][1];
    const low = (r, x) => isBal && x != null && r.min !== '' && x <= Number(r.min);
    const cell = (x, bad) => x == null ? '<td class="n yr-na"></td>' : '<td class="n' + (bad ? ' yr-low' : '') + '">' + (x ? nf(x) : '–') + '</td>';
    $('yHead').innerHTML = '<tr><th class="yr-n">#</th><th class="yr-name">รายการ</th>' + MON.map((m) => '<th class="n">' + m + '</th>').join('') + '<th class="n yr-tot">' + (isBal ? 'ล่าสุด' : 'รวมทั้งปี') + '</th></tr>';
    $('yRows').innerHTML = rows.length ? rows.map((r, i) => '<tr><td class="yr-n muted">' + (i + 1) + '</td><td class="yr-name">' + esc(r.name) + (r.unit ? ' <small class="muted">(' + esc(r.unit) + ')</small>' : '') + '</td>' +
      r.v.map((x) => cell(x, low(r, x))).join('') + '<td class="n yr-tot' + (low(r, r.total) ? ' yr-low' : '') + '">' + (r.total == null ? '' : r.total ? nf(r.total) : '–') + '</td></tr>').join('')
      : '<tr><td class="muted" colspan="15">ไม่มีความเคลื่อนไหวประเภท "' + esc(tName) + '" ในปีนี้</td></tr>';
    if (!isBal && rows.length) {
      const sum = MON.map((_, k) => rows.reduce((s, r) => s + (r.v[k] || 0), 0)), any = MON.map((_, k) => rows.some((r) => r.v[k] != null));
      $('yFoot').innerHTML = '<tr><td class="yr-n"></td><td class="yr-name">รวมทุกรายการ</td>' + sum.map((x, k) => cell(any[k] ? x : null)).join('') + '<td class="n yr-tot">' + nf(sum.reduce((a, b) => a + b, 0)) + '</td></tr>';
    } else $('yFoot').innerHTML = '';
    // จอแคบ: เลื่อนไปเดือนล่าสุดให้เห็นก่อน (คอลัมน์ชื่อค้างไว้)
    const wrap = $('yBody').querySelector('.yr-wrap'), lastTh = $('yHead').querySelectorAll('th')[Math.max(1, (YD.last || 1) + 1)];
    requestAnimationFrame(() => {
      if (wrap.scrollWidth <= wrap.clientWidth || !lastTh) return;
      const a = wrap.getBoundingClientRect(), b = lastTh.getBoundingClientRect();
      wrap.scrollLeft = Math.max(0, wrap.scrollLeft + b.right + b.width - a.right);
    });
    const by = Number(YD.year) + 543;
    $('yNote').textContent = (isBal ? 'คงเหลือรวมทุกตู้ ณ สิ้นเดือน · ตัวแดง = ต่ำกว่าขั้นต่ำ' : 'หน่วยตามรายการ') + ' · เดือนที่ยังไม่ถึงเว้นว่าง · ข้อมูล ณ ' + fmtDT(YD.updated);
    $('yPrintHead').innerHTML = '<img class="brandmark" src="' + LOGO_SVG + '" alt=""><div><h2>' + esc(AD.app.name) + ': สรุปรายปี พ.ศ. ' + by + '</h2><span class="muted">' + esc(tName) + ' (พิมพ์เมื่อ ' + esc(new Date().toLocaleString('th-TH')) + ')</span></div>';
  }
  const yStamp = () => AD.app.prefix + '-สรุปปี' + (Number(YD.year) + 543) + '-' + YT;
  // ถ่ายรูปทั้งตาราง (ไม่ตัดตามความกว้างจอ)
  function snapYear() {
    const w = $('yBody').querySelector('.yr-wrap'), t = w.querySelector('table');
    $('yBody').classList.add('yr-shot');
    return snap($('yBody'), { width: Math.max($('yBody').scrollWidth, t.scrollWidth + 24), windowWidth: Math.max(window.innerWidth, t.scrollWidth + 80) })
      .finally(() => $('yBody').classList.remove('yr-shot'));
  }
  $('yPng').addEventListener('click', (ev) => {
    if (!YD) return;
    const b = ev.currentTarget; busy(b, true);
    snapYear().then((cv) => download(cv.toDataURL('image/png'), yStamp() + '.png')).catch((e) => toast(e.message)).finally(() => busy(b, false));
  });
  $('yPdf').addEventListener('click', (ev) => {
    if (!YD) return;
    const b = ev.currentTarget; busy(b, true);
    Promise.all([snapYear(), loadScript(LIB.pdf)]).then(([cv]) => {
      const pdf = new window.jspdf.jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' });
      const W = 277, H = 190, pageH = Math.floor(cv.width * (H / W));
      for (let y = 0, page = 0; y < cv.height; y += pageH, page++) {
        const part = document.createElement('canvas');
        part.width = cv.width; part.height = Math.min(pageH, cv.height - y);
        part.getContext('2d').drawImage(cv, 0, y, cv.width, part.height, 0, 0, cv.width, part.height);
        if (page) pdf.addPage();
        pdf.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', 10, 10, W, W * part.height / cv.width);
      }
      pdf.save(yStamp() + '.pdf');
    }).catch((e) => toast(e.message)).finally(() => busy(b, false));
  });
  $('yCsv').addEventListener('click', () => {
    if (!YD) return;
    const q = (s) => '"' + String(s == null ? '' : s).replace(/"/g, '""') + '"', isBal = YT === 'close';
    const rows = [['รายการ', 'หน่วย'].concat(MON, [isBal ? 'ล่าสุด' : 'รวมทั้งปี'])].concat(yearTable().map((r) => [r.name, r.unit].concat(r.v.map((x) => (x == null ? '' : x)), [r.total == null ? '' : r.total])));
    const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    download(url, yStamp() + '.csv');
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  });

  // ---------- สต็อก
  let SFILTER = 'all';
  const STOCK_CHIPS = [['all', 'ใช้งานอยู่'], ['low', 'ต่ำกว่าขั้นต่ำ'], ['exp', 'ใกล้หมดอายุ'], ['off', 'ปิดใช้งาน']];
  $('stockChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-s]'); if (!b) return; SFILTER = b.dataset.s; renderStock(); });
  $('sq').addEventListener('input', () => renderStock());
  // ---------- ตู้ยา (จุดเก็บ) · ตู้หลัก = ยอดรวม − ผลรวมตู้ย่อย
  let LOC = 'all';
  const locs = () => (AD.locations || []).filter((l) => l.active !== false);
  const locOf = (id) => locs().filter((l) => l.id === id)[0];
  const subSum = () => { const o = {}; (AD.locStock || []).forEach((r) => { o[r.itemId] = (o[r.itemId] || 0) + (Number(r.stock) || 0); }); return o; };
  const locRows = (id) => (AD.locStock || []).filter((r) => r.locId === id && (r.active !== false || r.stock > 0));
  const mainStock = (i, sub) => i.stock - ((sub || subSum())[i.id] || 0);
  // จุดสั่งซื้อยึดยอดตู้หลัก (ตู้ย่อยใช้ "ระดับเติม" ของตัวเอง) · วนหลายรายการให้ส่ง sub มาด้วย
  const isLowItem = (i, sub) => i.min !== '' && i.min != null && mainStock(i, sub) <= i.min;
  const ago = (t) => { if (!t) return 'ยังไม่เคยนับ'; const d = Math.floor((Date.now() - new Date(String(t).replace(' ', 'T'))) / 864e5); return 'นับล่าสุด ' + fmtD(String(t).slice(0, 10)) + (d > 0 ? ' (' + d + ' วันก่อน)' : ' (วันนี้)'); };
  $('locSeg').addEventListener('click', (ev) => { const b = ev.target.closest('[data-loc]'); if (!b) return; LOC = b.dataset.loc; renderStock(); });
  function renderLocBar() {
    const L = locs();
    $('locBar').hidden = L.length < 2;
    if (L.length < 2) { LOC = 'all'; return; }
    if (LOC !== 'all' && !locOf(LOC)) LOC = 'all';
    const need = (l) => (l.main ? 0 : locRows(l.id).filter((r) => r.active !== false && r.par !== '' && r.stock < r.par).length);
    $('locSeg').innerHTML = [['all', 'ทุกตู้', 0]].concat(L.map((l) => [l.id, l.short || l.name, need(l)]))
      .map((x) => '<button type="button" role="tab" aria-selected="' + (LOC === x[0]) + '" class="' + (LOC === x[0] ? 'on' : '') + '" data-loc="' + esc(x[0]) + '">' + esc(x[1]) + (x[2] ? '<span class="dot" title="ต้องเติม ' + x[2] + ' รายการ">' + x[2] + '</span>' : '') + '</button>').join('');
    const l = locOf(LOC);
    $('locInfo').innerHTML = !l ? 'ยอดรวมทุกตู้ · ใบเบิกจากการสแกนตัดจาก' + esc(L[0].name)
      : '<b>' + esc(l.name) + '</b> · ' + (l.main ? 'รับของเข้า + สแกนเบิก · ' : locRows(l.id).filter((r) => r.active !== false).length + ' รายการ · ') + '<span class="' + (l.lastCount && (Date.now() - new Date(String(l.lastCount).replace(' ', 'T'))) / 864e5 <= 35 ? '' : 'warn-t') + '">' + ago(l.lastCount) + '</span>';
    $('btnLocItems').hidden = !l || l.main || !AD.can.saveLocItems;
    $('btnLocFill').hidden = !l || l.main || !AD.can.transferStock;
    $('btnLocCount').hidden = !l || !AD.can.countStock;
  }
  function renderStock() {
    renderOrders();
    renderLocBar();
    const w = AD.app.expiryWarnDays, q = $('sq').value.trim().toLowerCase(), sub = subSum(), l = locOf(LOC);
    if (l && !l.main) return renderSubStock(l, q);
    $('stockChips').hidden = false;
    const many = locs().length > 1;
    $('stockHead').innerHTML = '<tr><th>รายการ</th><th class="hide-sm">กลุ่ม</th><th class="n">' + (l ? 'ในตู้หลัก' : 'คงเหลือ' + (many ? 'รวม' : '')) + '</th><th class="n">ขั้นต่ำ</th><th>หมดอายุ</th><th></th></tr>';
    const qty = (i) => (l ? mainStock(i, sub) : i.stock);
    const isLow = (i) => isLowItem(i, sub), isExp = (i) => i.exp && i.stock > 0 && daysTo(i.exp) <= w;
    const cnt = { all: AD.items.filter((i) => i.active).length, low: AD.items.filter((i) => i.active && isLow(i)).length, exp: AD.items.filter((i) => i.active && isExp(i)).length, off: AD.items.filter((i) => !i.active).length };
    $('stockChips').innerHTML = STOCK_CHIPS.map((c) => '<button class="' + (SFILTER === c[0] ? 'on' : '') + '" data-s="' + c[0] + '">' + c[1] + ' ' + cnt[c[0]] + '</button>').join('');
    const list = AD.items.filter((i) => (SFILTER === 'off' ? !i.active : i.active) && (SFILTER !== 'low' || isLow(i)) && (SFILTER !== 'exp' || isExp(i)) &&
      (!q || (i.name + ' ' + i.detail + ' ' + i.code + ' ' + i.id).toLowerCase().indexOf(q) >= 0));
    $('stockRows').innerHTML = list.map((i) => {
      const n = qty(i), m = mainStock(i, sub), pct = i.min > 0 ? Math.max(0, Math.min(100, Math.round(m / (i.min * 3) * 100))) : 100;   // แถบ = ตู้หลักเทียบจุดสั่งซื้อ
      const cls = m <= 0 ? 'bad' : isLow(i) ? 'warn' : '';
      const d = i.exp ? daysTo(i.exp) : null, inSub = sub[i.id] || 0;
      return '<tr><td><b>' + esc(i.name) + '</b>' + (i.detail ? ' <span class="muted">' + esc(i.detail) + '</span>' : '') + '<div class="muted">' + esc(i.id) + (i.code ? ', ป้าย ' + esc(i.code) : '') + '</div></td>' +
        '<td class="hide-sm">' + esc(groupName(i.groupId)) + '</td><td class="n"><b>' + nf(n) + '</b> ' + esc(i.unit) + '<div class="lvl"><i class="' + cls + '" style="width:' + pct + '%"></i></div>' +
        (!l && inSub ? '<div class="muted split-n"><span' + (isLow(i) ? ' class="low"' : '') + '>ตู้หลัก ' + nf(m) + '</span> · ตู้อื่น ' + nf(inSub) + '</div>' : '') + '</td>' +
        '<td class="n">' + (i.min === '' ? '-' : nf(i.min)) + '</td><td>' + (i.exp ? '<span class="tag ' + (d < 0 ? 'bad' : d <= w ? 'warn' : '') + '">' + fmtD(i.exp) + '</span>' + lotNote(i) : '-') + '</td>' +
        '<td class="actions">' + (AD.can.adjustStock ? '<button class="btn ghost icon sm" data-adj="' + esc(i.id) + '" title="ปรับยอดตู้หลัก" aria-label="ปรับยอด ' + esc(i.name) + '">' + ic('sliders') + '</button>' : '') +
        (AD.can.saveItem ? '<button class="btn ghost icon sm" data-edit="' + esc(i.id) + '" title="แก้ไข" aria-label="แก้ไข ' + esc(i.name) + '">' + ic('pencil') + '</button>' : '') + '</td></tr>';
    }).join('') || '<tr><td colspan="6" class="empty">ไม่มีรายการ</td></tr>';
  }
  // ใต้วันหมดอายุ: จำนวนของล็อตที่หมดอายุก่อน + จำนวนล็อตอื่น
  function lotNote(i) {
    const n = (i.lots || []).filter((l) => l.qty > 0).length;
    return n > 1 ? '<div class="muted lot-n">' + nf(i.expQty) + ' ' + esc(i.unit) + ' · อีก ' + (n - 1) + ' ล็อต</div>' : '';
  }
  // ตู้ย่อย: คงเหลือในตู้เทียบระดับเติม
  function renderSubStock(l, q) {
    $('stockChips').hidden = true;
    $('stockHead').innerHTML = '<tr><th>รายการ</th><th class="n">ในตู้</th><th class="n hide-sm">ระดับเติม</th><th>สถานะ</th></tr>';
    const byId = {}; AD.items.forEach((i) => { byId[i.id] = i; });
    const rows = locRows(l.id).filter((r) => !q || (r.itemName + ' ' + r.itemId).toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => ((b.par !== '' && b.stock < b.par) - (a.par !== '' && a.stock < a.par)) || a.itemName.localeCompare(b.itemName, 'th'));
    $('stockRows').innerHTML = rows.map((r) => {
      const it = byId[r.itemId] || { unit: '' }, low = r.par !== '' && r.stock < r.par, pct = r.par > 0 ? Math.min(100, Math.round(r.stock / r.par * 100)) : 100;
      return '<tr><td><b>' + esc(r.itemName) + '</b><div class="muted">' + esc(r.itemId) + (r.active === false ? ', เอาออกจากตู้แล้ว' : '') + '</div></td>' +
        '<td class="n"><b>' + nf(r.stock) + '</b> ' + esc(it.unit) + '<div class="lvl"><i class="' + (r.stock <= 0 ? 'bad' : low ? 'warn' : '') + '" style="width:' + pct + '%"></i></div>' + (r.par === '' ? '' : '<div class="muted split-n show-sm">ระดับเติม ' + nf(r.par) + '</div>') + '</td>' +
        '<td class="n hide-sm">' + (r.par === '' ? '-' : nf(r.par)) + '</td><td>' + (r.stock <= 0 ? '<span class="tag bad">หมด</span>' : low ? '<span class="tag warn">เติม ' + nf(r.par - r.stock) + '</span>' : '<span class="tag ok">พอ</span>') + '</td></tr>';
    }).join('') || '<tr><td colspan="4" class="empty">ยังไม่ได้ตั้งค่ายาในตู้นี้ กด "ตั้งค่ายาในตู้" เพื่อเลือกรายการและระดับเติม</td></tr>';
  }

  // หน้าต่างตู้ยา: mode = items (ตั้งค่ายาในตู้) | fill (เติมตู้) | count (ตรวจนับ)
  let LC = null;
  function openLoc(mode) {
    const l = locOf(LOC); if (!l) return;
    const byId = {}; AD.items.forEach((i) => { byId[i.id] = i; });
    const sub = subSum(), mine = {};
    locRows(l.id).forEach((r) => { mine[r.itemId] = r; });
    let rows;
    if (mode === 'items') rows = AD.items.filter((i) => i.active || (mine[i.id] && mine[i.id].stock > 0)).map((i) => { const r = mine[i.id]; const on = !!(r && r.active !== false); return { id: i.id, it: i, on: on, val: on ? (r.par === '' ? '' : r.par) : '', ph: i.min === '' ? '' : String(i.min), stock: r ? r.stock : 0 }; });
    else if (mode === 'fill') rows = locRows(l.id).filter((r) => r.active !== false && byId[r.itemId]).map((r) => { const m = Math.max(0, mainStock(byId[r.itemId], sub)), s = r.par === '' ? 0 : Math.max(0, Math.min(r.par - r.stock, m)); return { id: r.itemId, it: byId[r.itemId], r: r, main: m, on: s > 0, val: s || '' }; });
    else rows = (l.main ? AD.items.filter((i) => i.active || mainStock(i, sub) > 0).map((i) => ({ id: i.id, it: i, exp: mainStock(i, sub) }))
      : locRows(l.id).filter((r) => byId[r.itemId]).map((r) => ({ id: r.itemId, it: byId[r.itemId], exp: r.stock }))).map((x) => Object.assign(x, { val: '' }));
    LC = { mode: mode, l: l, rows: rows };
    $('lcTitle').textContent = (mode === 'items' ? 'ตั้งค่ายาใน' : mode === 'fill' ? 'เติม' : 'ตรวจนับ ') + l.name;
    $('lcHint').textContent = mode === 'items' ? 'ติ๊กยาที่วางไว้ในตู้นี้ และใส่ระดับเติม (จำนวนที่ควรมีในตู้) ระบบใช้บอกว่าต้องเติมเท่าไร และเป็นขั้นต่ำในแบบตรวจของตู้นี้'
      : mode === 'fill' ? 'ระบบใส่จำนวนที่ต้องเติมให้ถึงระดับเติมไว้แล้ว (ไม่เกินที่มีในตู้หลัก) แก้ได้ ยอดย้ายจากตู้หลักไปตู้นี้ ยอดรวมไม่เปลี่ยน'
      : 'ใส่จำนวนที่นับได้จริงของแต่ละรายการ ช่องที่เว้นว่าง = ไม่ได้นับ (ยอดเดิม) · นับได้น้อยกว่าในระบบ = ถูกใช้จากตู้ ระบบตัดสต็อกให้';
    $('lcNoteWrap').hidden = mode !== 'fill'; $('lcNote').value = ''; $('lcq').value = ''; $('lcErr').textContent = '';
    $('lcSave').innerHTML = ic('check', 'sm') + (mode === 'items' ? 'บันทึก' : mode === 'fill' ? 'เติมตู้' : 'บันทึกผลนับ');
    renderLoc();
    $('dLoc').showModal();
  }
  function lcRowHtml(x) {
    const m = LC.mode, i = x.it, u = esc(i.unit), name = '<b>' + esc(i.name) + (i.detail ? ' ' + esc(i.detail) : '') + '</b>';
    if (m === 'count') {
      const v = x.val === '' ? null : Number(x.val), d = v == null ? null : v - x.exp;
      return '<div class="ord-row lc-cnt' + (v != null ? ' on' : '') + '" data-lc="' + esc(x.id) + '"><div class="ord-n">' + name + '<span>ในระบบ ' + nf(x.exp) + ' ' + u + '</span>' +
        (d == null ? '' : d < 0 ? '<span class="tag warn">ใช้ไป ' + nf(-d) + '</span>' : d > 0 ? '<span class="tag info">เกิน ' + nf(d) + '</span>' : '<span class="tag ok">ตรง</span>') + '</div>' +
        '<label class="qty ord-q"><input type="number" min="0" step="1" inputmode="numeric" value="' + (x.val === '' ? '' : x.val) + '" placeholder="นับได้" aria-label="ยอดที่นับได้ ' + esc(i.name) + '"><span class="u">' + u + '</span></label></div>';
    }
    const info = m === 'items' ? (x.stock > 0 ? 'ในตู้ ' + nf(x.stock) + ' ' + u : 'หน่วย ' + u)
      : 'ในตู้ ' + nf(x.r.stock) + (x.r.par === '' ? '' : ' / ระดับเติม ' + nf(x.r.par)) + ' · ตู้หลักมี ' + nf(x.main);
    return '<div class="ord-row' + (x.on ? ' on' : '') + '" data-lc="' + esc(x.id) + '"><label class="ord-chk"><input type="checkbox"' + (x.on ? ' checked' : '') + ' aria-label="เลือก ' + esc(i.name) + '"></label>' +
      '<div class="ord-n">' + name + '<span>' + info + '</span></div>' +
      '<label class="qty ord-q"><input type="number" min="' + (m === 'items' ? 0 : 1) + '" step="1" inputmode="numeric" value="' + x.val + '" placeholder="' + (m === 'items' ? (x.ph ? x.ph : 'ระดับ') : '0') + '" aria-label="' + (m === 'items' ? 'ระดับเติม ' : 'จำนวนเติม ') + esc(i.name) + '"><span class="u">' + u + '</span></label></div>';
  }
  function lcSum() {
    if (LC.mode === 'count') {
      const done = LC.rows.filter((x) => x.val !== ''), used = done.reduce((s, x) => s + Math.max(0, x.exp - Number(x.val)), 0);
      return done.length ? 'นับแล้ว ' + done.length + '/' + LC.rows.length + ' รายการ' + (used ? ' · ใช้ไปรวม ' + nf(used) + ' หน่วย' : '') : '';
    }
    const n = LC.rows.filter((x) => x.on).length;
    return n ? (LC.mode === 'items' ? 'อยู่ในตู้ ' : 'เติม ') + n + ' รายการ' : '';
  }
  function renderLoc() {
    const q = $('lcq').value.trim().toLowerCase();
    $('lcList').innerHTML = LC.rows.filter((x) => !q || (x.it.name + ' ' + x.it.detail + ' ' + x.id).toLowerCase().indexOf(q) >= 0).map(lcRowHtml).join('') ||
      '<p class="empty">' + (LC.mode === 'items' ? 'ไม่มีรายการ' : 'ยังไม่มียาในตู้นี้ ตั้งค่ายาในตู้ก่อน') + '</p>';
    $('lcSum').textContent = lcSum();
  }
  $('lcq').addEventListener('input', renderLoc);
  $('lcList').addEventListener('input', (ev) => {
    const el = ev.target.closest('[data-lc]'); if (!el || ev.target.type !== 'number') return;
    const x = LC.rows.filter((r) => r.id === el.dataset.lc)[0], v = ev.target.value;
    x.val = v === '' ? '' : Math.max(0, Math.floor(Number(v)) || 0);
    if (LC.mode === 'count') { const n = document.createElement('div'); n.innerHTML = lcRowHtml(x); const tag = n.querySelector('.ord-n').innerHTML; el.querySelector('.ord-n').innerHTML = tag; el.classList.toggle('on', x.val !== ''); }
    else { x.on = LC.mode === 'items' ? (x.on || v !== '') : Number(x.val) > 0; el.classList.toggle('on', x.on); el.querySelector('input[type=checkbox]').checked = x.on; }
    $('lcSum').textContent = lcSum();
  });
  $('lcList').addEventListener('change', (ev) => {
    if (ev.target.type !== 'checkbox') return;
    const el = ev.target.closest('[data-lc]'), x = LC.rows.filter((r) => r.id === el.dataset.lc)[0], inp = el.querySelector('input[type=number]');
    x.on = ev.target.checked;
    if (LC.mode === 'fill') { if (x.on && !(Number(x.val) > 0)) { x.val = Math.max(1, x.r.par === '' ? 1 : Math.min(x.r.par - x.r.stock, x.main)) || 1; inp.value = x.val; } if (!x.on) { x.val = ''; inp.value = ''; } }
    if (LC.mode === 'items' && x.on && x.val === '' && x.ph) { x.val = Number(x.ph); inp.value = x.val; }
    el.classList.toggle('on', x.on);
    $('lcSum').textContent = lcSum();
  });
  $('fLoc').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const L = LC, btn = $('lcSave');
    let call;
    if (L.mode === 'items') {
      const off = L.rows.filter((x) => !x.on && x.stock > 0);
      if (off.length) { $('lcErr').textContent = off[0].it.name + ' ยังเหลือ ' + off[0].stock + ' ในตู้ ตรวจนับเป็น 0 ก่อนเอาออก'; return; }
      call = api('saveLocItems', TOKEN, L.l.id, L.rows.filter((x) => x.on).map((x) => ({ itemId: x.id, par: x.val }))).then((d) => { setAD(d); return 'บันทึกยาใน' + L.l.name + 'แล้ว'; });
    } else if (L.mode === 'fill') {
      const lines = L.rows.filter((x) => x.on && Number(x.val) > 0).map((x) => ({ itemId: x.id, qty: Number(x.val) }));
      if (!lines.length) { $('lcErr').textContent = 'เลือกรายการที่จะเติมอย่างน้อย 1 รายการ'; return; }
      call = api('transferStock', TOKEN, { locId: L.l.id, note: $('lcNote').value, lines: lines }).then((r) => { setAD(r.data); return 'เติม' + L.l.name + ' ' + lines.length + ' รายการแล้ว (' + r.id + ')'; });
    } else {
      const lines = L.rows.filter((x) => x.val !== '').map((x) => ({ itemId: x.id, count: x.val }));
      if (!lines.length) { $('lcErr').textContent = 'ใส่ยอดที่นับได้อย่างน้อย 1 รายการ'; return; }
      if (lines.length < L.rows.length && !confirm('นับ ' + lines.length + ' จาก ' + L.rows.length + ' รายการ รายการที่ไม่ได้นับจะคงยอดเดิม บันทึกเลยไหม?')) return;
      call = api('countStock', TOKEN, { locId: L.l.id, lines: lines }).then((r) => {
        setAD(r.data);
        return 'บันทึกผลนับ' + L.l.name + ' ' + r.counted + ' รายการ' + (r.used ? ' · ใช้ไป ' + nf(r.used) + ' หน่วย ตัดสต็อกแล้ว' : '') + (r.more ? ' · นับได้เกิน ' + nf(r.more) : '') + (!r.changed ? ' · ยอดตรงทุกรายการ' : '');
      });
    }
    busy(btn, true); $('lcErr').textContent = '';
    call.then((msg) => { $('dLoc').close(); toast(msg, 5000); }).catch((e) => { if (!onAuthErr(e)) $('lcErr').textContent = e.message; }).finally(() => busy(btn, false));
  });
  $('btnLocItems').addEventListener('click', () => openLoc('items'));
  $('btnLocFill').addEventListener('click', () => openLoc('fill'));
  $('btnLocCount').addEventListener('click', () => openLoc('count'));
  $('stockRows').addEventListener('click', (ev) => {
    const e = ev.target.closest('[data-edit]'), a = ev.target.closest('[data-adj]');
    if (e) openItem(AD.items.filter((i) => i.id === e.dataset.edit)[0]);
    if (a) openAdjust(AD.items.filter((i) => i.id === a.dataset.adj)[0]);
  });
  $('btnNewItem').addEventListener('click', () => openItem(null));
  $('btnCheck').addEventListener('click', () => {
    api('checkStock', TOKEN, false).then((diffs) => {
      if (!diffs.length) { toast('ยอดคงเหลือตรงกับประวัติทุกรายการ'); return; }
      if (confirm('ยอดไม่ตรง ' + diffs.length + ' รายการ:\n' + diffs.map((d) => d.name + ': ในชีต ' + d.stock + ', ตามประวัติ ' + d.ledger).join('\n') + '\n\nแก้ยอดในชีตให้ตรงตามประวัติไหม?')) {
        return api('checkStock', TOKEN, true).then(() => loadAdmin()).then(() => toast('แก้ยอดแล้ว'));
      }
    }).catch((e) => { if (!onAuthErr(e)) toast(e.message); });
  });

  // ฟอร์มทั่วไป: fields = [[key, label, type, required, options, 'wide']]
  let FORM = null;
  function openForm(title, fields, rec, onSave, extra) {
    FORM = { fields, onSave };
    $('formTitle').textContent = title;
    $('formBody').innerHTML = '<div class="grid2">' + fields.map((f) => {
      const [key, label, type, req, opts] = f;
      const v = rec && rec[key] != null ? rec[key] : (type === 'bool' ? true : '');
      const at = 'name="' + key + '"' + (req ? ' required' : '');
      const wide = type === 'textarea' || type === 'info' || f[5] === 'wide' ? ' style="grid-column:1/-1"' : '';
      if (type === 'bool') return '<label class="chk"' + wide + '><input type="checkbox" ' + at + (v ? ' checked' : '') + '><span>' + esc(label) + '</span></label>';
      if (type === 'select') return '<label class="f"' + wide + '><span>' + esc(label) + (req ? ' *' : '') + '</span><select ' + at + '>' + opts.map((o) => { const ov = Array.isArray(o) ? o[0] : o, ol = Array.isArray(o) ? o[1] : o; return '<option value="' + esc(ov) + '"' + (String(ov) === String(v) ? ' selected' : '') + '>' + esc(ol) + '</option>'; }).join('') + '</select></label>';
      if (type === 'textarea') return '<label class="f"' + wide + '><span>' + esc(label) + (req ? ' *' : '') + '</span><textarea ' + at + '>' + esc(v) + '</textarea></label>';
      if (type === 'info') return '<div class="muted"' + wide.replace('"grid-column', '"margin-top:12px;grid-column') + '>' + label + '</div>';
      if (type === 'image') return '<div class="f img-f"' + wide + '><span>' + esc(label) + '</span><div class="img-up"><div class="thumb">' + (v ? '<img src="' + esc(v) + '" alt="" referrerpolicy="no-referrer">' : ic('image')) + '</div>' +
        '<input type="hidden" ' + at + ' value="' + esc(v) + '"><label class="btn sm"><input type="file" accept="image/*" hidden data-img>' + ic('upload', 'sm') + '<span>' + (v ? 'เปลี่ยนรูป' : 'อัปโหลดรูป') + '</span></label>' +
        '<button type="button" class="btn ghost sm" data-img-rm' + (v ? '' : ' hidden') + '>ลบรูป</button><span class="muted img-st"></span></div></div>';
      return '<label class="f"' + wide + '><span>' + esc(label) + (req ? ' *' : '') + '</span><input ' + at + ' type="' + (type === 'int' ? 'number" min="0" step="1" inputmode="numeric' : type === 'date' ? 'date' : type === 'url' ? 'url' : 'text') + '" value="' + esc(v) + '"></label>';
    }).join('') + '</div>';
    $('formErr').textContent = '';
    $('formSave').textContent = 'บันทึก';
    $('formExtra').hidden = !extra;
    if (extra) { $('formExtra').textContent = extra[0]; $('formExtra').onclick = extra[1]; }
    $('dForm').showModal();
    const first = $('formBody').querySelector('input:not([type=checkbox]),select,textarea'); if (first) first.focus();
  }
  $('fForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const f = ev.target, data = {};
    FORM.fields.forEach((fd) => { if (fd[2] === 'info') return; const el = f.elements[fd[0]]; data[fd[0]] = fd[2] === 'bool' ? el.checked : el.value; });
    busy($('formSave'), true); $('formErr').textContent = '';
    new Promise((res) => res(FORM.onSave(data))).then((m) => { $('dForm').close(); toast(typeof m === 'string' ? m : 'บันทึกแล้ว', typeof m === 'string' ? 5000 : 0); })
      .catch((e) => { if (!onAuthErr(e)) $('formErr').textContent = e.message; }).finally(() => busy($('formSave'), false));
  });

  const itemWord = () => (AD.app && AD.app.itemWord) || '';
  // หน่วยนับ: รายการจาก APP.UNITS + หน่วยเดิมของรายการ (ถ้าไม่อยู่ในรายการ) · ไม่มี APP.UNITS = พิมพ์เอง
  // หน่วยที่เพิ่มเองไม่มีตารางเก็บ: ดึงจากหน่วยที่รายการต่าง ๆ ใช้อยู่ · เลือก UNIT_NEW = พิมพ์หน่วยใหม่
  const UNIT_NEW = '__new__', unitKey = (u) => String(u || '').replace(/\s+/g, ' ').trim().toLowerCase();
  function unitList() {
    const base = (AD.app && AD.app.units) || [], seen = {}, out = [];
    const add = (u) => { const k = unitKey(u); if (k && !seen[k]) { seen[k] = true; out.push(u); } };
    base.forEach(add);
    AD.items.map((i) => i.unit).filter(Boolean).sort((a, b) => a.localeCompare(b, 'th')).forEach(add);
    return out;
  }
  function unitField(it) {
    if (!((AD.app && AD.app.units) || []).length) return ['unit', 'หน่วยนับ', 'text', 1];
    const units = unitList();
    const cur = it && it.unit && units.indexOf(it.unit) < 0 ? [it.unit] : [];
    return ['unit', 'หน่วยนับ', 'select', 1, [['', 'เลือกหน่วยนับ']].concat(cur.concat(units).map((u) => [u, u]), [[UNIT_NEW, '+ เพิ่มหน่วยใหม่…']])];
  }
  // หน่วยที่จะบันทึก: พิมพ์ซ้ำกับที่มีอยู่ → ใช้หน่วยเดิม
  function pickUnit(v) {
    if (v !== UNIT_NEW) return v;
    const el = $('formBody').querySelector('[data-unit-new]'), t = el ? el.value.replace(/\s+/g, ' ').trim() : '';
    if (!t) throw new Error('กรุณาพิมพ์ชื่อหน่วยใหม่');
    return unitList().filter((u) => unitKey(u) === unitKey(t))[0] || t;
  }
  $('formBody').addEventListener('change', (ev) => {
    const sel = ev.target;
    if (sel.tagName !== 'SELECT' || sel.name !== 'unit') return;
    const old = sel.parentElement.querySelector('[data-unit-new]');
    if (sel.value !== UNIT_NEW) { if (old) old.remove(); return; }
    if (old) return;
    sel.insertAdjacentHTML('afterend', '<input data-unit-new type="text" maxlength="20" required placeholder="พิมพ์หน่วยใหม่ เช่น ม้วน" aria-label="หน่วยใหม่" style="margin-top:8px">');
    sel.nextElementSibling.focus();
  });
  // ล็อตคงเหลือ (คำนวณแบบหมดอายุก่อนใช้ก่อน)
  function lotsHtml(it) {
    const lots = (it.lots || []).filter((l) => l.qty > 0);
    if (!lots.length) return '';
    return 'ล็อตคงเหลือ (หมดอายุก่อน ใช้ก่อน)<div class="lots">' + lots.map((l) => '<span class="tag' + (l.exp && daysTo(l.exp) < 0 ? ' bad' : l.exp && daysTo(l.exp) <= AD.app.expiryWarnDays ? ' warn' : '') + '">' +
      (l.exp ? 'หมดอายุ ' + fmtD(l.exp) : 'ไม่ระบุวันหมดอายุ') + ' · ' + nf(l.qty) + ' ' + esc(it.unit) + (l.date ? ' · รับ ' + fmtD(l.date) : l.base ? ' · ยอดเดิม' : '') + '</span>').join('') + '</div>';
  }
  function openItem(it) {
    const w = itemWord();
    const fields = [['name', 'ชื่อ' + (w || 'รายการ'), 'text', 1], ['detail', 'รายละเอียด', 'text'], ['groupId', 'กลุ่ม', 'select', 1, AD.groups.filter((g) => g.active || (it && g.id === it.groupId)).map((g) => [g.id, g.name])],
      unitField(it), ['code', 'รหัสตู้ / ป้าย', 'text'],
      ['min', 'จุดสั่งซื้อ (' + (locs().length > 1 ? 'ตู้หลัก' : '') + 'ต่ำกว่านี้แจ้งเตือน)', 'int'], ['reorder', 'จำนวนสั่งเติมแนะนำ', 'int'], ['maxPer', 'เบิกได้สูงสุดต่อครั้ง (ว่าง = ไม่จำกัด)', 'int'], ['exp', it ? 'วันหมดอายุของยอดเดิม' : 'วันหมดอายุของยอดยกมา', 'date'],
      ['image', 'รูปภาพ', 'image', 0, null, 'wide'], ['sort', 'ลำดับแสดง', 'int'], ['note', 'หมายเหตุ', 'text'], ['active', 'ใช้งานอยู่ (แสดงในหน้าเบิก)', 'bool']];
    if (!it) fields.splice(4, 0, ['opening', 'ยอดยกมา (จำนวนที่มีตอนนี้)', 'int']);
    else {
      fields.push(['', 'คงเหลือ <b>' + nf(it.stock) + ' ' + esc(it.unit) + '</b> แก้ยอดได้ที่ปุ่ม "ปรับยอด" หรือ "รับของเข้า" เท่านั้น', 'info']);
      const lh = lotsHtml(it);
      if (lh) fields.push(['', lh + '<div class="muted">ล็อตใหม่เกิดจาก "รับของเข้า" พร้อมวันหมดอายุ · ช่อง "วันหมดอายุของยอดเดิม" ใช้กับยอดที่มีก่อนรับเข้าผ่านระบบ</div>', 'info']);
    }
    const rec = it ? Object.assign({}, it, { exp: it.baseExp != null ? it.baseExp : it.exp }) : null;
    openForm(it ? 'แก้ไข ' + it.name : 'เพิ่มรายการ' + w, fields, rec, (d) => { if (it) d.id = it.id; d.unit = pickUnit(d.unit); return api('saveItem', TOKEN, d).then(setAD); },
      it && AD.can.deleteItem ? ['ลบ' + (w ? 'รายการ' + w : 'รายการ'), () => removeItem(it)] : null);
  }
  // ถามเซิร์ฟเวอร์ก่อนว่าจะเป็นการลบถาวรหรือซ่อน แล้วให้ผู้ใช้ยืนยัน
  function removeItem(it) {
    const btns = [$('formExtra'), $('formSave')], lock = (on) => btns.forEach((b) => { b.disabled = on; });
    lock(true); $('formErr').textContent = '';
    api('deleteItem', TOKEN, it.id, { preview: true }).then((p) => {
      const ask = p.mode === 'delete'
        ? 'ลบ "' + p.name + '" ถาวร?\n\nคงเหลือ ' + nf(p.stock) + ' ' + p.unit + ' · ยังไม่เคยมีการเบิกหรือรับเข้า\nลบแล้วกู้คืนไม่ได้'
        : 'ซ่อน "' + p.name + '" ออกจากหน้าเบิกและสต็อก?\n\nคงเหลือ 0 ' + p.unit + ' · มีประวัติการใช้งาน จึงเก็บประวัติไว้ในรายงาน\nเปิดกลับมาใช้ได้ที่ตัวกรอง "' + STOCK_CHIPS.filter((c) => c[0] === 'off')[0][1] + '"';
      if (!confirm(ask)) return;
      return api('deleteItem', TOKEN, it.id, { mode: p.mode }).then((r) => {
        $('dForm').close(); setAD(r.data);
        toast((r.mode === 'delete' ? 'ลบ ' : 'ซ่อน ') + p.name + ' แล้ว');
      });
    }).catch((e) => { if (!onAuthErr(e)) $('formErr').textContent = e.message; }).finally(() => lock(false));
  }
  // อัปโหลดรูป: ย่อในเครื่อง (ด้านยาวสุด 640px JPEG) แล้วส่งขึ้น Google Drive
  function shrinkImage(file) {
    return new Promise((res, rej) => {
      const url = URL.createObjectURL(file), img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        let size = 640, q = 0.82, out = '';
        for (let k = 0; k < 5; k++) {
          const r = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.naturalWidth * r)); c.height = Math.max(1, Math.round(img.naturalHeight * r));
          const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          out = c.toDataURL('image/jpeg', q);
          if (out.length <= 180000) return res(out);
          size = Math.round(size * 0.8); q = Math.max(0.6, q - 0.08);
        }
        rej(new Error('รูปใหญ่เกินไป ลองใช้รูปอื่น'));
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('เปิดไฟล์รูปนี้ไม่ได้')); };
      img.src = url;
    });
  }
  $('formBody').addEventListener('change', (ev) => {
    const inp = ev.target.closest('[data-img]');
    if (!inp || !inp.files || !inp.files[0]) return;
    const box = inp.closest('.img-up'), st = box.querySelector('.img-st'), hid = box.querySelector('input[type=hidden]');
    st.textContent = 'กำลังอัปโหลด…'; $('formSave').disabled = true;
    shrinkImage(inp.files[0]).then((data) => api('uploadImage', TOKEN, { data: data })).then((r) => {
      hid.value = r.url;
      box.querySelector('.thumb').innerHTML = '<img src="' + esc(r.url) + '" alt="" referrerpolicy="no-referrer">';
      box.querySelector('[data-img-rm]').hidden = false;
      inp.nextElementSibling.nextElementSibling.textContent = 'เปลี่ยนรูป';
      st.textContent = 'อัปโหลดแล้ว กด "บันทึก" เพื่อใช้รูปนี้';
    }).catch((e) => { if (!onAuthErr(e)) st.textContent = e.message; }).finally(() => { inp.value = ''; $('formSave').disabled = false; });
  });
  $('formBody').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-img-rm]');
    if (!b) return;
    const box = b.closest('.img-up');
    box.querySelector('input[type=hidden]').value = '';
    box.querySelector('.thumb').innerHTML = ic('image');
    box.querySelector('.img-st').textContent = '';
    b.hidden = true;
  });
  // ปรับยอดตู้หลักเท่านั้น (ตู้ย่อยใช้ "ตรวจนับ") · ยอดที่ส่งไป = ยอดในตู้หลัก
  function openAdjust(it) {
    const inSub = subSum()[it.id] || 0, main = it.stock - inSub, u = esc(it.unit);
    const info = inSub ? 'ยอดใน<b>ตู้หลัก</b>ตอนนี้ <b>' + nf(main) + ' ' + u + '</b> (รวมทุกตู้ ' + nf(it.stock) + ', อยู่ในตู้อื่น ' + nf(inSub) + ') ใส่ยอดที่นับได้จริงใน<b>ตู้หลัก</b> · ตู้อื่นใช้ปุ่ม "ตรวจนับ" ของตู้นั้น'
      : 'ยอดในระบบตอนนี้ <b>' + nf(main) + ' ' + u + '</b> ใส่ยอดที่นับได้จริง';
    openForm('ปรับยอด' + (inSub ? 'ตู้หลัก ' : ' ') + it.name, [['', info, 'info'], ['count', (inSub ? 'ยอดที่นับได้จริงในตู้หลัก (' : 'ยอดที่นับได้จริง (') + it.unit + ')', 'int', 1],
      ['reason', 'เหตุผล', 'select', 1, ['นับสต็อกจริงไม่ตรง', 'ของเสีย/ชำรุด', 'หมดอายุ ทิ้ง', 'ยืม/คืนจากหน่วยงานอื่น', 'บันทึกผิด แก้ไข', 'อื่นๆ']], ['note', 'รายละเอียดเพิ่มเติม', 'text']],
    { count: main }, (d) => api('adjustStock', TOKEN, { itemId: it.id, count: d.count, reason: d.reason + (d.note ? ' — ' + d.note : '') }).then(setAD));
  }

  // รับเข้า
  function rvLine(l) {
    l = l || {};
    return '<div class="rline"><input class="in" list="itemList" placeholder="พิมพ์ชื่อรายการ" value="' + esc(l.name || '') + '" aria-label="รายการ"' + (l.fixed ? ' readonly' : '') + '><input class="in" type="number" min="1" step="1" inputmode="numeric" placeholder="จำนวน" value="' + esc(l.qty || '') + '" aria-label="จำนวน">' +
      '<input class="in exp-d" type="date" title="วันหมดอายุ" aria-label="วันหมดอายุ" value="' + esc(l.exp || '') + '"><button type="button" class="btn ghost icon" data-rm aria-label="ลบบรรทัด">' + ic('x') + '</button></div>';
  }
  const itemLabel = (i) => i.name + (i.detail ? ' ' + i.detail : '') + ' [' + i.id + ']';
  let RV_ORDER = null;   // รับของตามใบสั่ง
  function openRecv(order) {
    RV_ORDER = order || null;
    $('itemList').innerHTML = AD.items.filter((i) => i.active).map((i) => '<option value="' + esc(itemLabel(i)) + '">').join('');
    $('rvDate').value = isoDay(new Date()); $('rvNote').value = '';
    $('rvTitle').textContent = order ? 'รับเข้าตามใบสั่ง ' + order.id : 'รับของเข้า';
    $('rvHint').hidden = !order;
    $('rvAdd').hidden = !!order;
    if (order) {
      const left = order.lines.filter((l) => l.qty - (l.received || 0) > 0);
      $('rvHint').textContent = 'ตรวจของที่ได้รับกับใบสั่ง ระบบใส่จำนวนที่ยังค้างรับไว้ให้ ถ้าของมาไม่ครบให้แก้จำนวน หรือกดกากบาทเอาบรรทัดที่ยังไม่มาออก แล้วรับส่วนที่เหลือภายหลัง';
      $('rvLines').innerHTML = left.map((l) => { const it = AD.items.filter((i) => i.id === l.itemId)[0]; return rvLine({ name: it ? itemLabel(it) : l.itemName + ' [' + l.itemId + ']', qty: l.qty - (l.received || 0), fixed: true }); }).join('');
    } else $('rvLines').innerHTML = rvLine() + rvLine() + rvLine();
    $('rvErr').textContent = '';
    $('dRecv').showModal();
  }
  $('btnRecv').addEventListener('click', () => openRecv(null));
  $('rvAdd').addEventListener('click', () => $('rvLines').insertAdjacentHTML('beforeend', rvLine()));
  $('rvLines').addEventListener('click', (ev) => { const b = ev.target.closest('[data-rm]'); if (b) b.parentElement.remove(); });
  $('fRecv').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const lines = [];
    let bad = '';
    $('rvLines').querySelectorAll('.rline').forEach((row) => {
      const [n, q, e] = row.querySelectorAll('input');
      if (!n.value.trim() && !q.value) return;
      const m = n.value.match(/\[([^\]]+)\]\s*$/);
      const it = m ? AD.items.filter((i) => i.id === m[1])[0] : AD.items.filter((i) => i.name === n.value.trim())[0];
      if (!it) { bad = 'ไม่พบรายการ "' + n.value + '" เลือกจากรายการที่ขึ้นให้เลือก'; return; }
      lines.push({ itemId: it.id, qty: q.value, exp: e.value });
    });
    if (bad) { $('rvErr').textContent = bad; return; }
    busy($('rvSave'), true);
    if (!lines.length) { $('rvErr').textContent = 'กรุณาใส่รายการที่รับเข้าอย่างน้อย 1 รายการ'; return; }
    api('receiveStock', TOKEN, { date: $('rvDate').value, note: $('rvNote').value, orderId: RV_ORDER ? RV_ORDER.id : '', lines: lines })
      .then((r) => {
        $('dRecv').close(); setAD(r.data);
        toast('บันทึกรับเข้า ' + r.id + ' แล้ว' + (r.orderStatus ? ' ใบสั่ง' + (r.orderStatus === 'รับครบ' ? 'รับครบแล้ว' : 'ยังค้างรับบางรายการ') : ''), 4000);
        if (RV_ORDER) reloadDash();
      })
      .catch((e) => { if (!onAuthErr(e)) $('rvErr').textContent = e.message; }).finally(() => busy($('rvSave'), false));
  });

  // ---------- ใบสั่ง
  const OPEN_ST = ['รอรับของ', 'รับบางส่วน'];
  const ordOpen = (o) => OPEN_ST.indexOf(o.status) >= 0;
  const ordTag = (st) => '<span class="tag ' + ({ 'รอรับของ': 'info', 'รับบางส่วน': 'warn', 'รับครบ': 'ok' }[st] || '') + '">' + esc(st) + '</span>';
  let ORD_ALL = false;
  function renderOrders() {
    const list = AD.orders || [], open = list.filter(ordOpen);
    $('ordPanel').hidden = !list.length;
    if (!list.length) return;
    $('ordSum').textContent = open.length ? 'รอรับของ ' + open.length + ' ใบ' : 'ไม่มีใบที่รอรับของ';
    const show = ORD_ALL ? list : open.concat(list.filter((o) => !ordOpen(o)).slice(0, Math.max(0, 3 - open.length)));
    $('ordMore').hidden = show.length >= list.length && !ORD_ALL;
    $('ordMore').textContent = ORD_ALL ? 'ย่อ' : 'ดูทั้งหมด ' + list.length + ' ใบ';
    $('ordRows').innerHTML = show.map((o) => {
      const names = o.lines.map((l) => l.itemName);
      return '<tr class="click" data-o="' + esc(o.id) + '"><td style="white-space:nowrap"><b>' + esc(o.id) + '</b><div class="muted show-sm">' + fmtD(o.date) + '</div></td><td class="hide-sm">' + fmtD(o.date) + '</td>' +
        '<td>' + esc(names.slice(0, 3).join(', ')) + (names.length > 3 ? ' และอีก ' + (names.length - 3) + ' รายการ' : '') + '</td><td>' + ordTag(o.status) + '</td></tr>';
    }).join('');
  }
  $('ordMore').addEventListener('click', () => { ORD_ALL = !ORD_ALL; renderOrders(); });
  $('ordRows').addEventListener('click', (ev) => { const tr = ev.target.closest('[data-o]'); if (tr) openOrderView(tr.dataset.o); });

  // สร้างใบสั่ง: ติ๊กรายการที่ต่ำกว่าขั้นต่ำไว้ให้ · จำนวนแนะนำ = "จำนวนสั่งเติมแนะนำ" หรือเติมตู้หลักให้ถึง 2 เท่าของขั้นต่ำ
  const suggestQty = (i, sub) => (i.reorder > 0 ? i.reorder : Math.max(1, (Number(i.min) || 0) * 2 - Math.max(0, mainStock(i, sub))));
  let OSEL = {}, OFILTER = 'all';
  function renderOrderList() {
    const q = $('oq').value.trim().toLowerCase();
    const sub = subSum(), many = locs().length > 1;
    const items = AD.items.filter((i) => i.active).sort((a, b) => (isLowItem(b, sub) - isLowItem(a, sub)));
    const nSel = Object.keys(OSEL).length;
    $('oChips').innerHTML = [['all', 'ทั้งหมด'], ['low', 'ต่ำกว่าขั้นต่ำ'], ['sel', 'ที่เลือก ' + nSel]].map((c) => '<button type="button" class="' + (OFILTER === c[0] ? 'on' : '') + '" data-of="' + c[0] + '">' + c[1] + '</button>').join('');
    const list = items.filter((i) => (OFILTER !== 'low' || isLowItem(i, sub)) && (OFILTER !== 'sel' || OSEL[i.id]) && (!q || (i.name + ' ' + i.detail + ' ' + i.id).toLowerCase().indexOf(q) >= 0));
    $('oList').innerHTML = list.map((i) => {
      const on = !!OSEL[i.id], m = mainStock(i, sub), inSub = sub[i.id] || 0;
      return '<div class="ord-row' + (on ? ' on' : '') + '" data-oi="' + esc(i.id) + '"><label class="ord-chk"><input type="checkbox"' + (on ? ' checked' : '') + ' aria-label="เลือก ' + esc(i.name) + '"></label>' +
        '<div class="ord-n"><b>' + esc(i.name) + (i.detail ? ' ' + esc(i.detail) : '') + '</b><span>' + (many ? 'ตู้หลักเหลือ ' : 'คงเหลือ ') + nf(m) + ' ' + esc(i.unit) + (inSub ? ' (ตู้อื่น ' + nf(inSub) + ')' : '') + (i.min !== '' ? ', ขั้นต่ำ ' + nf(i.min) : '') + '</span>' +
        (isLowItem(i, sub) ? '<span class="tag ' + (m <= 0 ? 'bad' : 'warn') + '">' + (m <= 0 ? (many ? 'ตู้หลักหมด' : 'หมด') : 'ต่ำกว่าขั้นต่ำ') + '</span>' : '') + '</div>' +
        '<label class="qty ord-q"><input type="number" min="1" step="1" inputmode="numeric" value="' + (on ? OSEL[i.id] : '') + '" placeholder="' + suggestQty(i, sub) + '" aria-label="จำนวนสั่ง ' + esc(i.name) + '"><span class="u">' + esc(i.unit) + '</span></label></div>';
    }).join('') || '<p class="empty">ไม่มีรายการ</p>';
    $('oCount').textContent = nSel ? 'เลือก ' + nSel + ' รายการ' : '';
  }
  $('btnOrder').addEventListener('click', () => {
    OSEL = {}; OFILTER = 'all';
    const sub = subSum();
    AD.items.filter((i) => i.active && isLowItem(i, sub)).forEach((i) => { OSEL[i.id] = suggestQty(i, sub); });
    $('oq').value = ''; $('oSup').value = ''; $('oNote').value = ''; $('oErr').textContent = '';
    renderOrderList();
    $('dOrder').showModal();
  });
  $('oq').addEventListener('input', renderOrderList);
  $('oChips').addEventListener('click', (ev) => { const b = ev.target.closest('[data-of]'); if (!b) return; OFILTER = b.dataset.of; renderOrderList(); });
  $('oList').addEventListener('change', (ev) => {
    const row = ev.target.closest('[data-oi]'); if (!row) return;
    const id = row.dataset.oi, it = AD.items.filter((i) => i.id === id)[0], q = row.querySelector('input[type=number]');
    if (ev.target.type === 'checkbox') {
      if (ev.target.checked) { OSEL[id] = Number(q.value) > 0 ? Number(q.value) : suggestQty(it); q.value = OSEL[id]; } else { delete OSEL[id]; q.value = ''; }
    } else if (Number(q.value) > 0) { OSEL[id] = Math.floor(Number(q.value)); } else delete OSEL[id];
    row.classList.toggle('on', !!OSEL[id]); row.querySelector('input[type=checkbox]').checked = !!OSEL[id];
    const nSel = Object.keys(OSEL).length;
    $('oCount').textContent = nSel ? 'เลือก ' + nSel + ' รายการ' : '';
    const chip = $('oChips').querySelector('[data-of=sel]'); if (chip) chip.textContent = 'ที่เลือก ' + nSel;
  });
  $('fOrder').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const lines = Object.keys(OSEL).map((id) => ({ itemId: id, qty: OSEL[id] }));
    if (!lines.length) { $('oErr').textContent = 'กรุณาเลือกรายการที่ต้องการสั่งอย่างน้อย 1 รายการ'; return; }
    busy($('oSave'), true); $('oErr').textContent = '';
    api('saveOrder', TOKEN, { supplier: $('oSup').value, note: $('oNote').value, lines: lines })
      .then((r) => { $('dOrder').close(); setAD(r.data); openOrderView(r.id); toast('สร้างใบสั่ง ' + r.id + ' แล้ว บันทึกรูปหรือแชร์เข้า LINE ได้เลย', 4500); })
      .catch((e) => { if (!onAuthErr(e)) $('oErr').textContent = e.message; }).finally(() => busy($('oSave'), false));
  });

  // เอกสารใบสั่ง (ใช้ทั้งในหน้าจอและตอนบันทึกเป็นรูป)
  function poHtml(o) {
    const got = o.lines.some((l) => l.received > 0) || !ordOpen(o);
    return '<article class="po">' +
      '<header class="po-hd"><img class="brandmark" src="' + LOGO_SVG + '" alt=""><div class="po-t"><h2>' + esc(AD.app.orderTitle || 'ใบสั่ง' + AD.app.itemNoun) + '</h2><span>' + esc(AD.app.site || AD.app.name) + '</span></div>' +
      '<div class="po-no"><span>เลขที่</span><b>' + esc(o.id) + '</b><span>วันที่ ' + esc(fmtD(o.date)) + '</span></div></header>' +
      '<div class="po-meta"><div><span>ผู้สั่ง</span><b>' + esc(o.by) + '</b></div>' + (o.supplier ? '<div><span>ผู้ขาย / ร้าน</span><b>' + esc(o.supplier) + '</b></div>' : '') +
      '<div><span>สถานะ</span>' + ordTag(o.status) + '</div></div>' +
      '<table class="po-t"><thead><tr><th class="c-no">ลำดับ</th><th>รายการ</th><th class="n c-min">คงเหลือ / ขั้นต่ำ</th><th class="n">จำนวนสั่ง</th>' + (got ? '<th class="n">รับแล้ว</th>' : '') + '</tr></thead><tbody>' +
      o.lines.map((l, i) => '<tr><td class="c-no">' + (i + 1) + '</td><td><b>' + esc(l.itemName) + '</b></td><td class="n c-min">' + nf(l.stock) + (l.min !== '' ? ' / ' + nf(l.min) : '') + '</td>' +
        '<td class="n po-q"><b>' + nf(l.qty) + '</b> ' + esc(l.unit) + '</td>' + (got ? '<td class="n">' + nf(l.received) + '</td>' : '') + '</tr>').join('') +
      '</tbody></table>' +
      '<div class="po-sum"><span>รวม ' + o.lines.length + ' รายการ</span>' + (o.note ? '<span>หมายเหตุ: ' + esc(o.note) + '</span>' : '') + (o.closeReason ? '<span>เหตุผลที่ปิด: ' + esc(o.closeReason) + '</span>' : '') + '</div>' +
      '<footer class="po-sign"><div><i></i><span>ผู้สั่ง (' + esc(o.by) + ')</span></div><div><i></i><span>ผู้ตรวจรับ</span></div></footer></article>';
  }
  let OV = null, OV_FILE = null;
  const canShareFiles = (() => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] })); } catch (e) { return false; } })();
  // วาดใบสั่งความกว้างคงที่ (เหมือนกันทุกเครื่อง) ไว้ด้านหลังหน้าต่าง แล้วถ่ายเป็นรูป
  function poBlob(o) {
    const box = document.createElement('div');
    box.className = 'po-export'; box.innerHTML = poHtml(o);
    document.body.appendChild(box);
    return snap(box.firstChild, { backgroundColor: '#ffffff' })
      .then((cv) => new Promise((res) => cv.toBlob(res, 'image/png')))
      .finally(() => box.remove());
  }
  function openOrderView(id) {
    const o = (AD.orders || []).filter((x) => x.id === id)[0];
    if (!o) return;
    OV = o; OV_FILE = null;
    $('ovTitle').textContent = 'ใบสั่ง ' + o.id;
    $('ovDoc').innerHTML = poHtml(o);
    $('ovRecv').hidden = !(ordOpen(o) && AD.can.receiveStock);
    $('ovClose').hidden = !(ordOpen(o) && AD.can.closeOrder);
    $('ovShare').hidden = !canShareFiles;
    if (!$('dOrdView').open) $('dOrdView').showModal();
    // เตรียมรูปไว้ก่อน → กดแชร์แล้วเปิดเมนูแชร์ได้ทันที (เบราว์เซอร์ยอมให้แชร์เฉพาะตอนเพิ่งกดปุ่ม)
    if (canShareFiles) OV_FILE = poBlob(o).then((b) => new File([b], o.id + '.png', { type: 'image/png' }));
  }
  $('ovPng').addEventListener('click', (ev) => {
    const b = ev.currentTarget; busy(b, true);
    (OV_FILE || poBlob(OV).then((bl) => new File([bl], OV.id + '.png', { type: 'image/png' }))).then((f) => {
      const url = URL.createObjectURL(f); download(url, OV.id + '.png'); setTimeout(() => URL.revokeObjectURL(url), 5000);
    }).catch((e) => toast(e.message)).finally(() => busy(b, false));
  });
  $('ovShare').addEventListener('click', (ev) => {
    const b = ev.currentTarget; busy(b, true);
    OV_FILE.then((f) => navigator.share({ files: [f], title: (AD.app.orderTitle || 'ใบสั่ง') + ' ' + OV.id }))
      .catch((e) => { if (e && e.name !== 'AbortError') toast('แชร์ไม่สำเร็จ ใช้ปุ่ม "บันทึกรูป" แล้วส่งรูปใน LINE แทน'); })
      .finally(() => busy(b, false));
  });
  $('ovRecv').addEventListener('click', () => { const o = OV; $('dOrdView').close(); openRecv(o); });
  $('ovClose').addEventListener('click', () => {
    const o = OV;
    $('dOrdView').close();
    openForm('ปิดใบสั่ง ' + o.id, [['', (o.status === 'รับบางส่วน' ? 'รายการที่ยังไม่ได้รับจะไม่รอรับอีก' : 'ใบสั่งนี้ยังไม่ได้รับของ ปิดแล้วจะเป็นสถานะ "ยกเลิก"') + ' ยอดสต็อกไม่เปลี่ยน', 'info'],
      ['reason', 'เหตุผลที่ปิด', 'select', 1, ['ร้านไม่มีของ / ยกเลิกการสั่ง', 'ได้รับของไม่ครบ ไม่รอแล้ว', 'สร้างใบสั่งผิด', 'อื่นๆ']], ['note', 'รายละเอียดเพิ่มเติม', 'text']],
    null, (d) => api('closeOrder', TOKEN, o.id, d.reason + (d.note ? ': ' + d.note : '')).then((a) => { setAD(a); return 'ปิดใบสั่ง ' + o.id + ' แล้ว'; }));
    $('formSave').textContent = 'ปิดใบสั่ง';
  });

  // สรุปรายเดือน → เขียนชีตใน Google Sheet (ระบบทำเองทุกสิ้นเดือน ปุ่มนี้ไว้สร้างใหม่/ย้อนหลัง)
  $('btnMonth').addEventListener('click', () => {
    const opts = [], d = new Date();
    for (let i = 0; i < 12; i++) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      opts.push([x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'), x.toLocaleDateString('th-TH', { month: 'long', year: 'numeric' })]);
    }
    openForm('สรุปรับเข้า–เบิกออกรายเดือน', [['', 'ระบบสร้างสรุปให้เองทุกวันสุดท้ายของเดือน เวลาประมาณ 23:30 น. และส่งสรุปสั้น ๆ เข้ากลุ่ม LINE ปุ่มนี้ใช้สร้างใหม่หรือสร้างย้อนหลัง', 'info'],
      ['ym', 'เดือน', 'select', 1, opts, 'wide'],
      ['', 'ผลลัพธ์อยู่ใน Google Sheet ของระบบ 2 แท็บ: <b>สรุป ปปปป-ดด</b> (ยกมา รับเข้า เบิกออก ปรับยอด คงเหลือ) และ <b>แบบตรวจ ปปปป</b> (คงเหลือสิ้นเดือน ม.ค.–ธ.ค. แบบเดียวกับไฟล์ Excel เดิม)', 'info']],
    { ym: opts[0][0] }, (v) => api('monthReport', TOKEN, v.ym).then((r) => 'สร้างแท็บ "' + r.sheet + '" และ "' + r.yearSheet + '" ใน Google Sheet แล้ว'));
    $('formSave').textContent = 'สร้างสรุป';
  });

  // ---------- ใบเบิก
  $('rq').addEventListener('input', () => renderReqs());
  $('rStatus').addEventListener('change', () => renderReqs());
  function renderReqs() {
    const q = $('rq').value.trim().toLowerCase(), st = $('rStatus').value;
    const byReq = {};
    DX.lines.forEach((l) => { (byReq[l.reqId] = byReq[l.reqId] || []).push(l); });
    const txt = (r) => (byReq[r.id] || []).map((l) => (DASH.items[l.itemId] || {}).name + ' ×' + l.qty).join(', ');
    const list = DX.reqs.slice().reverse().filter((r) => (!st || r.status === st) && (!q || (r.id + ' ' + r.empName + ' ' + r.reasonName + ' ' + r.note + ' ' + txt(r)).toLowerCase().indexOf(q) >= 0));
    $('reqRows').innerHTML = list.slice(0, 300).map((r) => '<tr class="click" data-r="' + esc(r.id) + '"><td style="white-space:nowrap">' + fmtDT(r.at) + '</td><td style="white-space:nowrap"><b>' + esc(r.id) + '</b>' + (r.channel === 'นำเข้า' ? '<div><span class="tag">ข้อมูลเก่า</span></div>' : '') + '</td>' +
      '<td>' + esc(r.empName) + (r.deptName ? '<div class="muted">' + esc(r.deptName) + '</div>' : '') + '</td><td class="hide-sm">' + esc(r.reasonName) + (r.note ? '<div class="muted">' + esc(r.note) + '</div>' : '') + '</td>' +
      '<td>' + esc(txt(r)) + '</td><td><span class="tag ' + (r.status === 'สำเร็จ' ? 'ok' : 'bad') + '">' + esc(r.status) + '</span></td></tr>').join('') || '<tr><td colspan="6" class="empty">ไม่มีใบเบิก</td></tr>';
    $('reqMore').textContent = list.length > 300 ? 'แสดง 300 จาก ' + nf(list.length) + ' ใบ ใช้ช่องค้นหาเพื่อกรอง หรือส่งออก Excel จากหน้าภาพรวม' : 'ทั้งหมด ' + nf(list.length) + ' ใบ';
  }
  $('reqRows').addEventListener('click', (ev) => {
    const tr = ev.target.closest('[data-r]'); if (!tr) return;
    const r = DX.reqs.filter((x) => x.id === tr.dataset.r)[0];
    const lines = DX.lines.filter((l) => l.reqId === r.id);
    const info = '<ul class="lines">' + lines.map((l) => { const it = DASH.items[l.itemId] || {}; return '<li><div class="n"><b>' + esc(it.name) + '</b></div><span class="q">' + l.qty + ' ' + esc(it.unit) + '</span></li>'; }).join('') + '</ul>' +
      '<p>' + esc(fmtDT(r.at)) + ', ' + esc(r.empName) + (r.deptName ? ' (' + esc(r.deptName) + ')' : '') + '<br>' + esc(r.reasonName) + (r.note ? ': ' + esc(r.note) : '') +
      '<br>ช่องทาง: ' + esc(r.channel) + (r.status !== 'สำเร็จ' ? '<br><b style="color:var(--bad)">ยกเลิกแล้ว: ' + esc(r.cancelReason) + '</b>' : '') + '</p>';
    const canCancel = AD.can.cancelRequest && r.status === 'สำเร็จ';
    openForm('ใบเบิก ' + r.id, [['', info, 'info']].concat(canCancel ? [['reason', 'ยกเลิกใบนี้? ใส่เหตุผล (คืนสต็อกอัตโนมัติ' + (r.channel === 'นำเข้า' ? ' ยกเว้นข้อมูลเก่าที่ไม่คืนสต็อก' : '') + ')', 'text', 0, null, 'wide']] : []), null,
      (d) => {
        if (!canCancel || !d.reason) return Promise.resolve();
        if (!confirm('ยืนยันยกเลิกใบเบิก ' + r.id + ' ?')) throw new Error('ยังไม่ได้ยกเลิก');
        return api('cancelRequest', TOKEN, r.id, d.reason).then(() => Promise.all([reloadDash(), api('getAdminData', TOKEN).then((a) => { AD = a; })])).then(renderTab);
      });
    $('formSave').textContent = canCancel ? 'ยกเลิกใบเบิก' : 'ตกลง';
  });

  // ---------- ข้อมูลหลัก
  let MT = 'employees';
  const status = (x) => (x.active ? '<span class="tag ok">ใช้งาน</span>' : '<span class="tag">ปิด</span>');
  const MSPEC = {
    employees: { title: 'พนักงาน', head: ['ชื่อ', 'หน่วยงาน', 'ประเภท', 'สถานะ'], row: (e) => ['<b>' + esc(e.name) + '</b>' + (e.nick ? ' <span class="muted">(' + esc(e.nick) + ')</span>' : '') + '<div class="muted">' + esc(e.id) + (e.source === 'นำเข้า' ? ', นำเข้า' : '') + '</div>', esc(deptName(e.deptId)), esc(e.type), status(e)],
      text: (e) => e.name + ' ' + e.nick + ' ' + e.id + ' ' + deptName(e.deptId),
      fields: () => [['prefix', 'คำนำหน้า', 'select', 0, ['', 'นาย', 'นาง', 'นางสาว', 'ว่าที่ร้อยตรี', 'Mr.', 'Ms.']], ['first', 'ชื่อ', 'text', 1], ['last', 'นามสกุล', 'text'], ['nick', 'ชื่อเล่น', 'text'],
        ['deptId', 'หน่วยงานประจำ', 'select', 0, [['', 'ไม่ระบุ']].concat(AD.depts.map((d) => [d.id, d.short]))], ['type', 'ประเภท', 'select', 1, AD.app.empTypes], ['active', 'ใช้งานอยู่ (แสดงในรายชื่อหน้าเบิก)', 'bool']],
      note: 'ประเภท "จุดกลาง" เช่น ประจำตู้ยา เบิกได้แต่ไม่นับในอันดับพนักงาน · พนักงานลาออกให้ปิด "ใช้งานอยู่" ประวัติยังอยู่ครบ' },
    reasons: { title: 'สาเหตุ', head: ['ชื่อสาเหตุ', 'ต้องระบุรายละเอียด', 'ลำดับ', 'สถานะ'], row: (r) => ['<b>' + esc(r.name) + '</b><div class="muted">' + esc(r.keywords) + '</div>', r.needNote ? ic('check', 'sm') : '', r.sort, status(r)],
      text: (r) => r.name + ' ' + r.keywords, note: 'คำค้นใช้จัดกลุ่มข้อความสาเหตุจากระบบเก่า',
      fields: () => [['name', 'ชื่อสาเหตุ', 'text', 1], ['sort', 'ลำดับ', 'int'], ['keywords', 'คำค้นสำหรับจัดกลุ่มข้อมูลเก่า (คั่นด้วย ,)', 'text', 0, null, 'wide'], ['needNote', 'บังคับพิมพ์รายละเอียด (เช่น อื่นๆ)', 'bool'], ['active', 'ใช้งานอยู่', 'bool']] },
    groups: { title: 'กลุ่ม', head: ['ชื่อกลุ่ม', 'ไอคอน', 'ลำดับ', 'สถานะ'], row: (g) => ['<b>' + esc(g.name) + '</b>', '<span class="thumb" style="width:34px;height:34px">' + ic(iconOf(g.icon)) + '</span>', g.sort, status(g)],
      text: (g) => g.name, note: 'ไอคอนของกลุ่มแสดงที่รายการในหน้าเบิก',
      fields: () => [['name', 'ชื่อกลุ่ม', 'text', 1], ['icon', 'ไอคอน', 'select', 0, ICONS], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
    locations: { title: 'ตู้ยา', head: ['ชื่อ', 'ชื่อย่อ', 'ลำดับ', 'สถานะ'], row: (l) => ['<b>' + esc(l.name) + '</b>' + (l.main ? ' <span class="tag info">ตู้หลัก</span>' : '') + '<div class="muted">' + esc(l.id) + '</div>', esc(l.short), l.sort, status(l)],
      text: (l) => l.name + ' ' + l.short, note: 'ตู้หลักรับของเข้าและมี QR ให้สแกนเบิก · ตู้อื่นเติมจากตู้หลักแล้วตรวจนับทุกเดือน · ชื่อย่อใช้ต่อท้ายชื่อแท็บแบบตรวจ · ปิดตู้ได้เมื่อไม่มีของเหลือ',
      fields: () => [['name', 'ชื่อตู้', 'text', 1], ['short', 'ชื่อย่อ', 'text', 1], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
    depts: { title: 'หน่วยงาน', head: ['ชื่อย่อ', 'ชื่อเต็ม', 'ลำดับ', 'สถานะ'], row: (d) => ['<b>' + esc(d.short) + '</b>', esc(d.full), d.sort, status(d)],
      text: (d) => d.short + ' ' + d.full, note: 'ชื่อย่อใช้ตอนวางรายชื่อจาก Excel',
      fields: () => [['short', 'ชื่อย่อ', 'text', 1], ['full', 'ชื่อเต็ม', 'text'], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
  };
  $('mTabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-m]'); if (!b) return; MT = b.dataset.m; $('mq').value = ''; renderMaster(); });
  $('mq').addEventListener('input', () => renderMaster());
  function renderMaster() {
    const s = MSPEC[MT], q = $('mq').value.trim().toLowerCase();
    $('mTabs').innerHTML = Object.keys(MSPEC).map((k) => '<button class="' + (k === MT ? 'on' : '') + '" data-m="' + k + '">' + MSPEC[k].title + ' ' + AD[k].length + '</button>').join('');
    $('btnPaste').hidden = MT !== 'employees';
    $('mAddLbl').textContent = 'เพิ่ม' + s.title;
    $('mHead').innerHTML = '<tr>' + s.head.map((h) => '<th>' + h + '</th>').join('') + '</tr>';
    const list = AD[MT].filter((x) => !q || s.text(x).toLowerCase().indexOf(q) >= 0)
      .sort((a, b) => (b.active - a.active) || (MT === 'employees' ? a.name.localeCompare(b.name, 'th') : (a.sort || 0) - (b.sort || 0)));
    $('mRows').innerHTML = list.map((x) => '<tr class="click" data-id="' + esc(x.id) + '">' + s.row(x).map((c) => '<td>' + c + '</td>').join('') + '</tr>').join('') || '<tr><td colspan="4" class="empty">ไม่มีข้อมูล</td></tr>';
    $('mNote').textContent = s.note || '';
  }
  function openMaster(rec) {
    const s = MSPEC[MT], table = MT;
    openForm((rec ? 'แก้ไข' : 'เพิ่ม') + s.title, s.fields(), rec ? Object.assign({}, rec, table === 'groups' ? { icon: iconOf(rec.icon) } : {}) : (MT === 'employees' ? { type: 'พนักงาน', active: true } : null),
      (d) => { if (rec) d.id = rec.id; return api('saveMaster', TOKEN, table, d).then(setAD); });
  }
  $('mRows').addEventListener('click', (ev) => { const tr = ev.target.closest('[data-id]'); if (tr) openMaster(AD[MT].filter((x) => x.id === tr.dataset.id)[0]); });
  $('btnMAdd').addEventListener('click', () => openMaster(null));
  $('btnPaste').addEventListener('click', () => {
    openForm('วางรายชื่อพนักงาน', [['', 'คัดลอกจาก Excel / Google Sheet / ไฟล์ CSV 2 คอลัมน์: <b>ชื่อ-นามสกุล</b> และ <b>หน่วยงาน</b> แล้ววางด้านล่าง 1 บรรทัดต่อ 1 คน (มีแถวหัวตารางได้)<br>ชื่อที่มีอยู่แล้วจะอัปเดตหน่วยงาน · หน่วยงานที่ยังไม่มีจะสร้างให้ · กดถัดไปเพื่อตรวจก่อนบันทึก', 'info'], ['text', 'รายชื่อ', 'textarea', 1]], null,
      (d) => api('bulkEmployees', TOKEN, d.text, { preview: true }).then((p) => { setTimeout(() => openBulkReview(d.text, p), 0); return 'ตรวจรายชื่อแล้ว'; }));
    $('formSave').textContent = 'ถัดไป';
  });
  // ขั้นที่ 2: สรุปสิ่งที่จะเปลี่ยน แล้วค่อยบันทึก
  function openBulkReview(text, p) {
    const line = (n, label, cls) => '<li><b class="' + (cls || '') + '">' + nf(n) + '</b> ' + label + '</li>';
    const names = (arr) => '<div class="muted" style="font-size:var(--fs-sm);max-height:140px;overflow:auto;margin-top:4px">' + arr.map(esc).join(', ') + '</div>';
    const info = '<ul class="bulk-sum">' + line(p.added, 'คน เพิ่มใหม่') + line(p.moved, 'คน ย้าย/ใส่หน่วยงาน') + (p.revived ? line(p.revived, 'คน เปิดใช้งานอีกครั้ง') : '') + line(p.same, 'คน ไม่เปลี่ยน') + '</ul>' +
      (p.newDepts.length ? '<p>หน่วยงานใหม่ ' + p.newDepts.length + ': <b>' + p.newDepts.map(esc).join(', ') + '</b></p>' : '') +
      (p.dup.length ? '<p>ชื่อซ้ำในรายชื่อ (ใช้บรรทัดแรก) ' + p.dup.length + ' คน' + names(p.dup) + '</p>' : '') +
      (p.missing.length ? '<p>ใช้งานอยู่ในระบบแต่<b>ไม่อยู่ในรายชื่อนี้ ' + p.missing.length + ' คน</b>' + names(p.missing) + '</p>' : '');
    const fields = [['', info, 'info']];
    if (p.missing.length) fields.push(['off', 'ปิดใช้งาน ' + p.missing.length + ' คนที่ไม่อยู่ในรายชื่อ (ไม่ลบประวัติการเบิก เปิดกลับได้)', 'bool', 0, null, 'wide']);
    openForm('ตรวจก่อนบันทึก', fields, { off: false }, (d) => api('bulkEmployees', TOKEN, text, { deactivateMissing: !!d.off }).then((r) => {
      setAD(r.data);
      return 'บันทึกแล้ว: เพิ่ม ' + r.added + ' · ย้ายหน่วยงาน ' + r.moved + (r.revived ? ' · เปิดใช้งาน ' + r.revived : '') + (r.deactivated ? ' · ปิดใช้งาน ' + r.deactivated : '') + ' คน';
    }));
  }

  // ---------- ตั้งค่า
  let SET = null;
  function renderSet() {
    api('getSettings', TOKEN).then((s) => { SET = s; drawSet(); }).catch((e) => { if (!onAuthErr(e)) toast(e.message); });
    api('listAdmins', TOKEN).then((list) => {
      $('admRows').innerHTML = list.map((a) => '<tr class="click" data-a="' + esc(a.id) + '"><td><b>' + esc(a.name) + '</b>' + (a.id === AD.me.id ? ' <span class="tag info">คุณ</span>' : '') + '</td><td>' + esc(AD.app.roles[a.role] || a.role) + '</td><td>' +
        status(a) + (a.mustChangePin ? ' <span class="tag warn">รอเปลี่ยน PIN</span>' : '') + '</td><td class="hide-sm">' + esc(fmtDT(a.lastLogin)) + '</td></tr>').join('');
      $('admRows').onclick = (ev) => { const tr = ev.target.closest('[data-a]'); if (tr) openAdm(list.filter((a) => a.id === tr.dataset.a)[0]); };
    }).catch(() => {});
  }
  const joinUrl = () => {
    const base = SET.publicUrl || (IN_GAS ? '' : (location.origin + location.pathname).replace(/\/(index\.html)?$/, ''));
    return base ? base + '/#join=' + SET.siteCode : '';
  };
  const state = (ok, html) => '<div class="state ' + (ok ? 'ok' : 'warn') + '">' + ic(ok ? 'check' : 'alert', 'sm') + '<span>' + html + '</span></div>';
  function drawSet() {
    $('pubUrl').value = SET.publicUrl;
    $('lineState').innerHTML = SET.lineReady ? state(true, 'ตั้งค่า LINE แล้ว') + (SET.triggers.indexOf('cronRetryLine') >= 0 ? (AD.app.lineMode === 'daily' && SET.triggers.indexOf('cronDaily') < 0 ? state(false, 'ยังไม่มีตัวตั้งเวลาสรุปรายวัน รัน installTriggers อีกครั้ง') : state(true, AD.app.lineMode === 'daily' ? 'LINE แบบสรุปวันละครั้ง ' + AD.app.dailyHour + ':00 น. (ประหยัดโควตา) และสรุปสต็อกวันจันทร์' : 'ตัวตั้งเวลา (ส่งซ้ำ และสรุปวันจันทร์) ทำงานอยู่')) : state(false, 'ยังไม่ได้รัน installTriggers (ดู ติดตั้ง.md)'))
      : state(false, 'ยังไม่ได้ตั้ง <b>LINE_TOKEN</b> และ <b>LINE_GROUP_ID</b> ใน Script Properties (ดู ติดตั้ง.md)');
    const url = joinUrl();
    if (!url) { $('qrWrap').innerHTML = state(false, 'ใส่ลิงก์หน้าเบิกด้านบนก่อน แล้วระบบจะสร้าง QR ให้'); return; }
    loadScript(LIB.qr).then(() => {
      const qr = window.qrcode(0, 'M'); qr.addData(url); qr.make();
      $('qrWrap').innerHTML = '<div class="poster printable" id="poster"><img class="brandmark" src="' + LOGO_SVG + '" alt=""><h2>' + esc(AD.app.name) + '</h2><p>สแกนเพื่อเบิก' + esc(AD.app.itemNoun) + '</p>' +
        '<img class="qr" alt="QR Code" src="' + qr.createDataURL(8, 2) + '"><p>หรือเปิด ' + esc(url.split('/#')[0].replace(/^https?:\/\//, '')) + ' แล้วพิมพ์รหัส</p><div class="sc">' + esc(SET.siteCode) + '</div>' +
        '<p class="hint">ติดตั้งเป็นแอปได้: Android กด "ติดตั้งแอป" ส่วน iPhone กด แชร์ แล้วเลือก เพิ่มไปยังหน้าจอโฮม</p></div>';
    }).catch((e) => { $('qrWrap').textContent = e.message; });
  }
  $('btnPubUrl').addEventListener('click', () => api('setPublicUrl', TOKEN, $('pubUrl').value).then((s) => { SET = s; drawSet(); toast('บันทึกแล้ว'); }).catch((e) => { if (!onAuthErr(e)) toast(e.message); }));
  $('btnRotate').addEventListener('click', () => {
    if (!confirm('เปลี่ยนรหัสจุดเบิก?\nQR และรหัสเดิมจะใช้ไม่ได้ทันที ต้องพิมพ์ป้ายใหม่และให้พนักงานสแกนใหม่')) return;
    api('rotateSiteCode', TOKEN).then((s) => { SET = s; drawSet(); toast('เปลี่ยนรหัสแล้ว: ' + s.siteCode); }).catch((e) => { if (!onAuthErr(e)) toast(e.message); });
  });
  $('btnPrintQr').addEventListener('click', () => { if ($('poster')) window.print(); });
  $('btnPngQr').addEventListener('click', () => {
    if (!$('poster')) return;
    snap($('poster'), { backgroundColor: '#ffffff' }).then((cv) => download(cv.toDataURL('image/png'), AD.app.prefix + '-QR-' + SET.siteCode + '.png')).catch((e) => toast(e.message));
  });
  $('btnTestLine').addEventListener('click', (ev) => {
    const b = ev.currentTarget; busy(b, true);
    api('testLine', TOKEN).then(() => toast('ส่งข้อความทดสอบแล้ว ดูในกลุ่ม LINE')).catch((e) => { if (!onAuthErr(e)) toast(e.message, 5000); }).finally(() => busy(b, false));
  });
  function openAdm(a) {
    openForm(a ? 'แก้ไขผู้ดูแล' : 'เพิ่มผู้ดูแล', [['name', 'ชื่อ', 'text', 1], ['role', 'สิทธิ์', 'select', 1, Object.keys(AD.app.roles).map((k) => [k, AD.app.roles[k]])],
      ['pin', a ? 'ตั้ง PIN ชั่วคราวใหม่ (6 หลัก) เว้นว่างถ้าไม่เปลี่ยน' : 'PIN ชั่วคราว (6 หลัก) ผู้ดูแลต้องเปลี่ยนตอนเข้าครั้งแรก', 'text', !a], ['active', 'ใช้งานอยู่', 'bool']],
    a || { role: 'viewer', active: true }, (d) => { if (a) d.id = a.id; return api('saveAdmin', TOKEN, d).then(() => renderSet()); });
  }
  $('btnAddAdm').addEventListener('click', () => openAdm(null));
  $('btnMyPin').addEventListener('click', () => openChangePin(false));
  function openChangePin(forced, oldPin) {
    openForm(forced ? 'ตั้ง PIN ใหม่ก่อนใช้งาน' : 'เปลี่ยน PIN', [['', forced ? 'PIN นี้เป็น PIN ชั่วคราว กรุณาตั้ง PIN ใหม่ของคุณเอง (ตัวเลข 6 หลัก ห้ามบอกผู้อื่น)' : 'ตัวเลข 6 หลัก ห้ามซ้ำกับผู้ดูแลคนอื่น', 'info'],
      ['old', 'PIN เดิม', 'text', 1], ['pin', 'PIN ใหม่ (6 หลัก)', 'text', 1], ['again', 'ยืนยัน PIN ใหม่', 'text', 1]], { old: oldPin || '' },
    (d) => {
      if (d.pin !== d.again) throw new Error('PIN ใหม่ทั้งสองช่องไม่ตรงกัน');
      return api('changePin', TOKEN, d.old, d.pin).then(() => { if (forced) { show('vBoot'); return loadAdmin(); } });
    });
    $('formBody').querySelectorAll('input[name=old],input[name=pin],input[name=again]').forEach((i) => { i.type = 'password'; i.inputMode = 'numeric'; i.autocomplete = 'off'; });
    if (forced) {
      // ต้องตั้ง PIN ใหม่ก่อน ปิดหน้าต่างไม่ได้ (ไม่อยากตั้งตอนนี้ให้กด "ออกจากระบบ")
      const closers = $('fForm').querySelectorAll('[data-close]'), block = (ev) => ev.preventDefault();
      closers.forEach((c) => { c.hidden = true; });
      $('dForm').addEventListener('cancel', block);
      $('dForm').addEventListener('close', () => { closers.forEach((c) => { c.hidden = false; }); $('dForm').removeEventListener('cancel', block); }, { once: true });
    }
  }

  // ================================================================ เริ่มต้น
  function route() {
    if (readJoin()) CAT = null;
    if (/^#admin/.test(location.hash)) { openAdmin(); return; }
    if (!SITE) { showJoin(); return; }
    if (CAT) { show('vStaff'); renderStaff(); return; }
    show('vBoot'); loadCatalog();
  }
  window.addEventListener('hashchange', route);
  // ลิงก์ #… ในหน้า: เปลี่ยน hash ในหน้านี้เอง (ใน Apps Script มี <base target="_top"> ซึ่งจะพาไปหน้า Google แทน)
  document.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[href^="#"]');
    if (!a) return;
    ev.preventDefault();
    const h = a.getAttribute('href');
    if (location.hash === h || (h === '#' && !location.hash)) route(); else location.hash = h;
  });
  route();
})();
