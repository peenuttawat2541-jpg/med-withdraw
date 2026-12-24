/**
 * ระบบเบิกยาและเวชภัณฑ์ — Google Apps Script (ผูกกับ Google Sheet "ฐานข้อมูล-ยา")
 * สร้างจาก webapp-starter (สาย A+) · โครงสร้างชีต: ดู โครงสร้างข้อมูล.md
 *
 * ส่วนของไฟล์:  1) CONFIG  2) ตาราง (ชื่อชีต/คอลัมน์)  3) pure logic (ทดสอบด้วย tools/test_logic.js)
 *              4) ชีต/cache/lock  5) LINE  6) admin login/สิทธิ์  7) ฟังก์ชันหน้าเบิก (ไม่ต้อง login)
 *              8) ฟังก์ชัน admin  9) ตั้งเวลา/ติดตั้ง  10) web app (doGet/doPost)
 * ฟังก์ชันที่ลงท้าย _ = ภายใน (หน้าเว็บเรียกไม่ได้) · ตัวนำเข้าข้อมูลเก่าอยู่ใน Import.gs
 *
 * โปรเจกต์ PPE ใช้โค้ดชุดนี้ทุกบรรทัด ต่างกันแค่บล็อก CONFIG (APP)
 */

// ================================================================ 1) CONFIG — แก้เฉพาะบล็อกนี้
const APP = {
  NAME: 'ระบบเบิกยาและเวชภัณฑ์',
  SHORT: 'เบิกยา',
  PREFIX: 'MED',                       // รหัสขึ้นต้น เช่น MED-001, MED-2612-0042
  EMOJI: '💊',                         // ใช้ในข้อความ LINE เท่านั้น (หน้าเว็บใช้ไอคอน)
  ICON: 'cross',                       // ไอคอนประจำระบบ (ดู Icons.html): cross = ยา | shield = PPE · ใช้กับไอคอนแอปบนมือถือด้วย
  ITEM_NOUN: 'ยา/เวชภัณฑ์',
  ITEM_WORD: 'ยา',                     // ใช้ในฟอร์ม: "ชื่อยา", "เพิ่มรายการยา" · PPE: 'อุปกรณ์'
  UNITS: ['เม็ด', 'แผง', 'กล่อง', 'ตลับ', 'ขวด', 'อัน', 'ชิ้น', 'ซอง', 'หลอด'],   // หน่วยนับให้เลือกในฟอร์มรายการ
  // สีหลัก (ไอคอนแอป + แถบบน) · PPE ใช้สีส้ม
  THEME: { brand: '#0a64c8', hover: '#0852a5', soft: '#e9f2fd', line: '#bcd7f5' },   // โทนสว่าง สีฟ้า
  REASON_LABEL: 'อาการ / สาเหตุที่เบิก',
  REASON_REQUIRED: true,
  ASK_DEPT: false,                     // true = ให้เลือกหน่วยงานตอนเบิก (PPE)
  ASK_ACK: false,                      // true = บังคับติ๊กรับทราบ (PPE)
  ACK_LABEL: '',
  EXPIRY_WARN_DAYS: 60,                // แจ้งใกล้หมดอายุล่วงหน้า (วัน)
  MAX_LINES: 20,                       // เบิกได้สูงสุดกี่รายการต่อใบ
  // จุดเก็บ [ชื่อ, ชื่อย่อ (ต่อท้ายชื่อแท็บแบบตรวจ)] — ตัวแรก = ตู้หลัก: รับของเข้า + มี QR ให้พนักงานสแกนเบิก · ตู้อื่นเติมจากตู้หลักแล้วตรวจนับทุกเดือน
  LOC_NOUN: 'ตู้ยา',
  DEFAULT_LOCATIONS: [['ตู้ยาหลัก ห้อง ปน.', 'ห้อง ปน.'], ['ตู้ยาห้อง CCR', 'CCR'], ['ตู้ยาอาคารเยี่ยมชม', 'อาคารเยี่ยมชม'], ['ตู้ยา DPCU', 'DPCU'], ['ตู้ยา Jetty', 'Jetty']],
  // LINE: 'daily' = สรุปใบเบิกวันละครั้งตอน DAILY_HOUR:00 (ประหยัดโควตาข้อความ) | 'instant' = แจ้งทุกใบเบิกทันที
  LINE_MODE: 'daily',
  DAILY_HOUR: 17,
  // หัวกระดาษแบบตรวจประจำปี (ชีต "แบบตรวจ 2569") และใบสั่ง
  REPORT: {
    TITLE: 'อุปกรณ์และเวชภัณฑ์ที่จำเป็นแก่การปฐมพยาบาลลูกจ้างที่ได้รับอันตรายจากสารเคมีอันตราย',
    SUBTITLE: '(ประกาศกรมสวัสดิการและคุ้มครองแรงงาน พ.ศ.2548)',
    SITE: 'โรงแยกก๊าซธรรมชาติขนอม',
    ORDER_TITLE: 'ใบสั่งยาและเวชภัณฑ์',
  },
  // [ชื่อกลุ่ม, ไอคอน] — ไอคอนที่มี: pill droplet bandage test-tube thermometer cross package shield hard-hat hand glasses ear footprints
  DEFAULT_GROUPS: [['ใช้ภายใน', 'pill'], ['ใช้ภายนอก', 'droplet'], ['อุปกรณ์ปฐมพยาบาล', 'bandage'], ['ชุดตรวจ', 'test-tube'], ['อื่นๆ', 'package']],
  // [ชื่อสาเหตุ, คำค้นสำหรับจัดกลุ่มข้อมูลเก่า (คั่นด้วย ,), ต้องพิมพ์รายละเอียด]
  DEFAULT_REASONS: [
    ['ปวดหัว / มีไข้', 'ปวดหัว,ปวดศีรษะ,ศีรษะ,ไข้,ตัวร้อน,ไมเกรน,มึนหัว'],
    ['ปวดท้อง / ท้องเสีย / ท้องอืด', 'ปวดท้อง,ท้องเสีย,ท้องอืด,ท้องเฟ้อ,กระเพาะ,ถ่าย,ลำไส้,จุกเสียด'],
    ['ไอ / เจ็บคอ / หวัด', 'ไอ,เจ็บคอ,หวัด,น้ำมูก,คัดจมูก,เสมหะ'],
    ['ภูมิแพ้ / ผื่นคัน', 'แพ้,ผื่น,คัน,ลมพิษ,ผด'],
    ['ร้อนใน / แผลในปาก', 'ร้อนใน,แผลในปาก,ปากเปื่อย'],
    ['บาดแผล / ทำแผล', 'แผล,บาด,มีดบาด,ถลอก,เลือด,ทำแผล,พลาสเตอร์,ปลาสเตอร์'],
    ['ปวดกล้ามเนื้อ / ฟกช้ำ / เคล็ด', 'ปวดเมื่อย,กล้ามเนื้อ,ฟกช้ำ,เคล็ด,ขัดยอก,ปวดหลัง,ปวดขา,ปวดแขน,บวม'],
    ['ระคายเคืองตา', 'ตา,ล้างตา,ฝุ่นเข้าตา'],
    ['ตรวจ ATK', 'atk,โควิด,covid'],
    ['ตรวจสารเสพติด', 'สารเสพติด,ยาเสพติด,ฉี่ม่วง'],
    ['เติมตู้ยา / จุดปฐมพยาบาล', 'ตู้ยา,เติม,สำรอง,ประจำจุด,ประจำป้อม'],
    ['อื่นๆ', '', true],
  ],
  // ตัวนำเข้าข้อมูลเก่า (Import.gs) — ชื่อชีต/หัวคอลัมน์ของไฟล์ AppSheet เดิม
  LEGACY: {
    ITEMS: { sheet: 'รายการยา', name: 'รายการยา', stock: 'จำนวนทั่งหมด', unit: 'หน่วยนับ', min: 'จำนวนขั้นต่ำ', group: 'กลุ่มสินค้า', exp: 'วันหมดอายุ EXP.', image: 'รูปภาพ' },
    ISSUES: { sheet: 'Transaction เบิก', date: 'วันที่', name: 'ชื่อ - นามสกุล', reason: 'รายละเอียดของการบาดเจ็บหรืออาการป่วย', item: 'รายการยา', unit: 'หน่วยนับ', qty: 'จำนวนที่เบิก', dept: '', ack: '' },
    RECEIPTS: { sheet: 'Transaction ซื้อ', date: 'วันที่', item: 'รายการยา', unit: 'หน่วยนับ', qty: 'จำนวนที่ซื้อ', exp: 'วันหมดอายุ EXP.' },
    EMPLOYEES: { sheet: 'Config', col: 3, skipFirst: false },     // รายชื่ออยู่คอลัมน์ C ไม่มีหัวคอลัมน์
    DEPTS: null,                                                  // PPE: { sheet: 'Config', col: 2, skipFirst: true }
    CENTRAL_NAMES: ['ประจำตู้ยา'],                               // ไม่ใช่คน → ประเภท "จุดกลาง"
    GROUP_RENAME: {},                                             // PPE: { 'ศีษระ': 'ศีรษะ' }
    ITEM_DATE_ORDER: 'DMY',                                       // วันหมดอายุเดิมพิมพ์แบบ 31/3/25
    SPLIT_DETAIL: false,                                          // PPE: true = "หมวกนิรภัย-VIP" → ชื่อ + รุ่น
  },
};

const ROLES = { admin: 'ผู้ดูแลระบบ', viewer: 'ดู Dashboard อย่างเดียว' };
// action → role ที่ทำได้
const PERMS = {
  getAdminData: ['admin', 'viewer'],
  getDashData: ['admin', 'viewer'], getYearData: ['admin', 'viewer'],
  saveItem: ['admin'], deleteItem: ['admin'], uploadImage: ['admin'], saveMaster: ['admin'], bulkEmployees: ['admin'],
  receiveStock: ['admin'], adjustStock: ['admin'], cancelRequest: ['admin'],
  saveOrder: ['admin'], closeOrder: ['admin'], monthReport: ['admin'],
  saveLocItems: ['admin'], transferStock: ['admin'], countStock: ['admin'],
  listAdmins: ['admin'], saveAdmin: ['admin'],
  getSettings: ['admin'], setPublicUrl: ['admin'], rotateSiteCode: ['admin'], testLine: ['admin'], checkStock: ['admin'],
};
const CFG = {
  CACHE_TTL: 600, SESSION_TTL: 8 * 3600,
  MAX_FAIL: 5, MAX_FAIL_ALL: 20, LOCK_SEC: 600, FIRST_PIN: '123456',
  RATE_MAX: 15, RATE_SEC: 600,         // ส่งใบเบิกได้ ≤ 15 ครั้ง / 10 นาที / เครื่อง
  STATUS_OK: 'สำเร็จ', STATUS_CANCEL: 'ยกเลิก',
  CHANNEL_APP: 'แอป', CHANNEL_IMPORT: 'นำเข้า',
  EMP_TYPES: ['พนักงาน', 'ผู้รับเหมา', 'จุดกลาง'],
  // ประเภทความเคลื่อนไหวที่ไม่นับรวมในยอด (ประวัติจากระบบเก่า)
  MOVE_TYPES: ['ยอดยกมา', 'รับเข้า', 'เบิก', 'ปรับเพิ่ม', 'ปรับลด', 'คืนจากยกเลิก', 'ประวัติรับเข้า', 'โอนออก', 'โอนเข้า', 'ใช้จากตู้'],
  // โอนออก/โอนเข้า = เติมตู้ย่อยจากตู้หลัก (ยอดรวมไม่เปลี่ยน) · ใช้จากตู้ = ยอดที่หายไปจากการตรวจนับ (ไม่มีการสแกนเบิก)
  HISTORY_MOVE: 'ประวัติรับเข้า',
  ORDER_OPEN: 'รอรับของ', ORDER_PART: 'รับบางส่วน', ORDER_DONE: 'รับครบ', ORDER_CLOSED: 'ปิด (รับไม่ครบ)', ORDER_CANCEL: 'ยกเลิก',
  MONTHS: ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'],
  MON: ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'],
};

// ================================================================ 2) ตาราง: [key, หัวคอลัมน์ในชีต, ชนิด]  ชนิด: n ตัวเลข · b จริง/เท็จ · d วันที่ · t วันเวลา · (ว่าง) ข้อความ
const T = {
  items: { sheet: 'รายการ', cols: [
    ['id', 'รหัสรายการ'], ['code', 'รหัสตู้/ป้าย'], ['name', 'ชื่อรายการ'], ['detail', 'รายละเอียด/รุ่น'], ['groupId', 'รหัสกลุ่ม'],
    ['unit', 'หน่วยนับ'], ['stock', 'คงเหลือ', 'n'], ['min', 'จุดสั่งซื้อ (ขั้นต่ำ)', 'n'], ['reorder', 'จำนวนสั่งเติมแนะนำ', 'n'],
    ['maxPer', 'เบิกได้สูงสุดต่อครั้ง', 'n'], ['exp', 'วันหมดอายุใกล้สุด', 'd'], ['location', 'ตำแหน่งจัดเก็บ'], ['image', 'รูปภาพ'],
    ['sort', 'ลำดับแสดง', 'n'], ['active', 'ใช้งานอยู่', 'b'], ['note', 'หมายเหตุ'], ['createdAt', 'สร้างเมื่อ', 't'], ['updatedAt', 'แก้ไขล่าสุด', 't']] },
  groups: { sheet: 'กลุ่ม', cols: [['id', 'รหัสกลุ่ม'], ['name', 'ชื่อกลุ่ม'], ['icon', 'ไอคอน'], ['sort', 'ลำดับ', 'n'], ['active', 'ใช้งานอยู่', 'b']] },
  reasons: { sheet: 'สาเหตุ', cols: [['id', 'รหัสสาเหตุ'], ['name', 'ชื่อสาเหตุ'], ['keywords', 'คำค้นสำหรับแปลงข้อมูลเก่า'], ['needNote', 'ต้องระบุรายละเอียด', 'b'], ['sort', 'ลำดับ', 'n'], ['active', 'ใช้งานอยู่', 'b']] },
  requests: { sheet: 'ใบเบิก', cols: [
    ['id', 'เลขใบเบิก'], ['at', 'วันเวลาเบิก', 't'], ['empId', 'รหัสพนักงาน'], ['empName', 'ชื่อผู้เบิก'], ['deptId', 'รหัสหน่วยงาน'], ['deptName', 'ชื่อหน่วยงาน'],
    ['reasonId', 'รหัสสาเหตุ'], ['reasonName', 'ชื่อสาเหตุ'], ['note', 'รายละเอียดเพิ่มเติม'], ['ack', 'รับทราบการทบทวนการใช้/ดูแล PPE', 'b'],
    ['lineCount', 'จำนวนรายการ', 'n'], ['totalQty', 'จำนวนชิ้นรวม', 'n'], ['status', 'สถานะ'], ['cancelBy', 'ยกเลิกโดย'], ['cancelReason', 'เหตุผลยกเลิก'],
    ['cancelAt', 'ยกเลิกเมื่อ', 't'], ['channel', 'ช่องทาง'], ['device', 'รหัสเครื่อง'], ['lineSent', 'แจ้ง LINE แล้ว', 'b']] },
  lines: { sheet: 'รายการเบิก', cols: [
    ['id', 'รหัสบรรทัด'], ['reqId', 'เลขใบเบิก'], ['date', 'วันที่เบิก', 'd'], ['empId', 'รหัสพนักงาน'], ['deptId', 'รหัสหน่วยงาน'], ['reasonId', 'รหัสสาเหตุ'],
    ['itemId', 'รหัสรายการ'], ['itemName', 'ชื่อรายการ'], ['unit', 'หน่วยนับ'], ['qty', 'จำนวน', 'n'], ['status', 'สถานะ']] },
  receipts: { sheet: 'ใบรับเข้า', cols: [['id', 'เลขใบรับ'], ['date', 'วันที่รับ', 'd'], ['by', 'ผู้บันทึก'], ['supplier', 'ผู้ขาย/แหล่งที่มา'], ['docNo', 'เลขที่เอกสาร/PO'], ['note', 'หมายเหตุ'], ['createdAt', 'บันทึกเมื่อ', 't'], ['orderId', 'เลขใบสั่ง']] },
  orders: { sheet: 'ใบสั่ง', cols: [
    ['id', 'เลขใบสั่ง'], ['date', 'วันที่สั่ง', 'd'], ['by', 'ผู้สั่ง'], ['supplier', 'ผู้ขาย/ร้าน'], ['note', 'หมายเหตุ'], ['lineCount', 'จำนวนรายการ', 'n'],
    ['totalQty', 'จำนวนรวม', 'n'], ['status', 'สถานะ'], ['receivedAt', 'รับครบเมื่อ', 't'], ['closeBy', 'ปิดโดย'], ['closeReason', 'เหตุผลที่ปิด'], ['createdAt', 'บันทึกเมื่อ', 't']] },
  orderLines: { sheet: 'รายการสั่ง', cols: [
    ['id', 'รหัสบรรทัด'], ['orderId', 'เลขใบสั่ง'], ['itemId', 'รหัสรายการ'], ['itemName', 'ชื่อรายการ'], ['unit', 'หน่วยนับ'],
    ['stock', 'คงเหลือตอนสั่ง', 'n'], ['min', 'ขั้นต่ำ', 'n'], ['qty', 'จำนวนสั่ง', 'n'], ['received', 'รับแล้ว', 'n']] },
  moves: { sheet: 'ความเคลื่อนไหว', cols: [
    ['id', 'รหัส'], ['at', 'วันเวลา', 't'], ['itemId', 'รหัสรายการ'], ['type', 'ประเภท'], ['qty', 'จำนวน (+/-)', 'n'], ['before', 'คงเหลือก่อน', 'n'],
    ['after', 'คงเหลือหลัง', 'n'], ['ref', 'อ้างอิง'], ['exp', 'วันหมดอายุ (ล็อต)', 'd'], ['reason', 'เหตุผล'], ['by', 'ผู้ทำ'], ['loc', 'จุดเก็บ']] },
  // จุดเก็บ/ตู้ยา · ยอดของตู้หลัก = คงเหลือใน "รายการ" (ยอดรวม) − ผลรวมตู้ย่อยใน "สต็อกตามจุด" (ไม่เก็บซ้ำ จึงไม่มีวันไม่ตรงกัน)
  locations: { sheet: 'จุดเก็บ', cols: [['id', 'รหัสจุด'], ['name', 'ชื่อจุด'], ['short', 'ชื่อย่อ'], ['main', 'จุดหลัก', 'b'], ['sort', 'ลำดับ', 'n'], ['active', 'ใช้งานอยู่', 'b'], ['lastCount', 'นับล่าสุด', 't']] },
  locStock: { sheet: 'สต็อกตามจุด', cols: [['id', 'รหัส'], ['locId', 'รหัสจุด'], ['itemId', 'รหัสรายการ'], ['itemName', 'ชื่อรายการ'], ['stock', 'คงเหลือ', 'n'], ['par', 'ระดับเติม', 'n'],
    ['active', 'มีในจุดนี้', 'b'], ['updatedAt', 'แก้ไขล่าสุด', 't']] },
  employees: { sheet: 'พนักงาน', cols: [
    ['id', 'รหัสพนักงาน'], ['prefix', 'คำนำหน้า'], ['first', 'ชื่อ'], ['last', 'นามสกุล'], ['nick', 'ชื่อเล่น'], ['deptId', 'รหัสหน่วยงาน'],
    ['type', 'ประเภท'], ['active', 'ใช้งานอยู่', 'b'], ['source', 'ที่มา'], ['createdAt', 'สร้างเมื่อ', 't'], ['updatedAt', 'แก้ไขล่าสุด', 't']] },
  depts: { sheet: 'หน่วยงาน', cols: [['id', 'รหัสหน่วยงาน'], ['short', 'ชื่อย่อ'], ['full', 'ชื่อเต็ม'], ['sort', 'ลำดับแสดง', 'n'], ['active', 'ใช้งานอยู่', 'b']] },
  admins: { sheet: 'ผู้ดูแล', cols: [['id', 'รหัส'], ['name', 'ชื่อผู้ดูแล'], ['role', 'สิทธิ์'], ['salt', 'Salt'], ['hash', 'PIN (hash)'], ['mustChange', 'ต้องเปลี่ยน PIN', 'b'], ['active', 'ใช้งานอยู่', 'b'], ['lastLogin', 'เข้าล่าสุด', 't']] },
  log: { sheet: 'บันทึกระบบ', cols: [['at', 'เวลา', 't'], ['by', 'ผู้ทำ'], ['action', 'การกระทำ'], ['ref', 'รหัสที่เกี่ยวข้อง'], ['detail', 'รายละเอียด']] },
};

// ข้อมูลหลักที่แก้จากหน้า admin ได้ (saveMaster)
const MASTER = {
  groups: { idPrefix: () => APP.PREFIX + '-G', width: 2, unique: 'name', fields: [['name', 'ชื่อกลุ่ม', 'text', true], ['icon', 'ไอคอน', 'text'], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
  reasons: { idPrefix: () => APP.PREFIX + '-R', width: 2, unique: 'name', fields: [['name', 'ชื่อสาเหตุ', 'text', true], ['keywords', 'คำค้น', 'text'], ['needNote', 'ต้องระบุรายละเอียด', 'bool'], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
  locations: { idPrefix: () => APP.PREFIX + '-L', width: 2, unique: 'name', fields: [['name', 'ชื่อจุด', 'text', true], ['short', 'ชื่อย่อ', 'text', true], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
  depts: { idPrefix: () => 'DEP-', width: 2, unique: 'short', fields: [['short', 'ชื่อย่อ', 'text', true], ['full', 'ชื่อเต็ม', 'text'], ['sort', 'ลำดับ', 'int'], ['active', 'ใช้งานอยู่', 'bool']] },
  employees: { idPrefix: () => 'EMP-', width: 4, unique: 'fullName', fields: [['prefix', 'คำนำหน้า', 'text'], ['first', 'ชื่อ', 'text', true], ['last', 'นามสกุล', 'text'], ['nick', 'ชื่อเล่น', 'text'], ['deptId', 'หน่วยงาน', 'dept'], ['type', 'ประเภท', 'emptype', true], ['active', 'ใช้งานอยู่', 'bool']] },
};

// ================================================================ 3) pure logic (ห้ามเรียก SpreadsheetApp/Utilities/CacheService ในส่วนนี้)
function headers_(key) { return T[key].cols.map((c) => c[1]); }

function can_(role, action) { return (PERMS[action] || []).indexOf(role) >= 0; }

// ข้อความที่ขึ้นต้น = + - @ จะกลายเป็นสูตรในชีต → ใส่ ' นำหน้า
function safeCell_(s) {
  s = String(s == null ? '' : s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

function isTrue_(v) { return v === true || String(v).toUpperCase() === 'TRUE'; }
function num_(v) { const n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
// ตัด zero-width space/joiner และ BOM ที่ติดมาจากการคัดลอก (\s ไม่นับตัวพวกนี้ → ชื่อค้นไม่เจอ/เทียบไม่ตรง)
function cleanText_(s, max) { return String(s == null ? '' : s).replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').replace(/\s+/g, ' ').trim().slice(0, max || 200); }

// แถวในชีต → object ตามหัวคอลัมน์ (สลับคอลัมน์ในชีตได้) · fmt แปลงค่า Date จากชีตเป็นข้อความ
function tableFromValues_(t, values, fmt) {
  if (!values || values.length < 2) return [];
  const head = values[0].map((h) => String(h).trim());
  const at = t.cols.map((c) => head.indexOf(c[1]));
  const out = [];
  for (let r = 1; r < values.length; r++) {
    const row = values[r];
    const id = row[at[0]];
    if (id === '' || id == null) continue;
    const o = { _row: r + 1 };
    t.cols.forEach((c, i) => {
      let v = at[i] < 0 ? '' : row[at[i]];
      if (v instanceof Date) v = fmt ? fmt(v, c[2]) : v.toISOString();
      if (c[2] === 'n') v = v === '' || v == null ? '' : num_(v);
      else if (c[2] === 'b') v = v === '' || v == null ? (c[0] === 'active' ? true : false) : isTrue_(v);
      else v = v == null ? '' : String(v);
      o[c[0]] = v;
    });
    out.push(o);
  }
  return out;
}

// object → แถวตามหัวคอลัมน์ที่มีในชีตจริง · prev = ค่าเดิมของแถว (คงค่าคอลัมน์ที่ผู้ใช้เพิ่มเองในชีต)
function objToRow_(t, o, head, prev) {
  const def = {};
  t.cols.forEach((c) => { def[c[1]] = c; });
  return head.map((h, i) => {
    const c = def[h];
    if (!c) return prev ? prev[i] : '';
    const v = o[c[0]];
    if (v === '' || v == null) return '';
    if (c[2] === 'n') return num_(v);
    if (c[2] === 'b') return !!v;
    if (c[2] === 'd' || c[2] === 't') return "'" + v;   // เก็บเป็นข้อความ กัน Sheets แปลงเป็น Date แล้ว timezone เพี้ยน
    return safeCell_(v);
  });
}

// ลำดับถัดไป เช่น ('MED-', ['MED-001','MED-007'], 3) → 'MED-008'
function nextSeq_(prefix, ids, width) {
  let n = 0;
  (ids || []).forEach((id) => {
    id = String(id);
    if (id.indexOf(prefix) === 0) { const k = Number(id.slice(prefix.length)); if (isFinite(k)) n = Math.max(n, k); }
  });
  return prefix + String(n + 1).padStart(width, '0');
}

function fullName_(e) { return [e.prefix ? e.prefix + e.first : e.first, e.last].filter(Boolean).join(' ').trim(); }

function validPin_(pin) { return /^[0-9]{6}$/.test(String(pin || '')); }

function isDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

function daysBetween_(a, b) { return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000); }

// ตรวจใบเบิกจากหน้าเว็บ → ค่าที่พร้อมบันทึก (throw ข้อความไทย) · ctx = { items, employees, reasons, depts } จากชีตล่าสุด
function validateRequest_(input, ctx, app) {
  input = input || {};
  const find = (list, id) => (list || []).filter((x) => x.id === String(id || '') && x.active !== false)[0] || null;
  const emp = find(ctx.employees, input.empId);
  if (!emp) throw new Error('กรุณาเลือกชื่อผู้เบิก');
  let dept = null;
  if (app.ASK_DEPT) {
    dept = find(ctx.depts, input.deptId);
    if (!dept) throw new Error('กรุณาเลือกหน่วยงาน');
  } else if (emp.deptId) {
    dept = (ctx.depts || []).filter((d) => d.id === emp.deptId)[0] || null;
  }
  const reason = input.reasonId ? find(ctx.reasons, input.reasonId) : null;
  if (input.reasonId && !reason) throw new Error('สาเหตุที่เลือกไม่มีในระบบแล้ว กรุณาเลือกใหม่');
  if (app.REASON_REQUIRED && !reason) throw new Error('กรุณาเลือก' + app.REASON_LABEL);
  const note = cleanText_(input.note, 300);
  if (reason && reason.needNote && !note) throw new Error('กรุณาระบุรายละเอียดของ "' + reason.name + '"');
  if (app.ASK_ACK && input.ack !== true) throw new Error('กรุณาติ๊กยืนยันการรับทราบก่อนส่ง');

  const lines = Array.isArray(input.lines) ? input.lines : [];
  const merged = {}, order = [];
  lines.forEach((l) => {
    const id = String((l && l.itemId) || '');
    const q = Number(l && l.qty);
    if (!id) return;
    if (!(q > 0) || Math.floor(q) !== q || q > 9999) throw new Error('จำนวนที่เบิกต้องเป็นจำนวนเต็มมากกว่า 0');
    if (!merged[id]) { merged[id] = 0; order.push(id); }
    merged[id] += q;
  });
  if (!order.length) throw new Error('กรุณาเลือกรายการที่ต้องการเบิกอย่างน้อย 1 รายการ');
  if (order.length > app.MAX_LINES) throw new Error('เบิกได้ไม่เกิน ' + app.MAX_LINES + ' รายการต่อครั้ง');
  const out = order.map((id) => {
    const item = find(ctx.items, id);
    if (!item) throw new Error('มีรายการที่ถูกปิดใช้งานแล้ว กรุณาโหลดหน้าใหม่');
    if (item.maxPer !== '' && item.maxPer > 0 && merged[id] > item.maxPer) throw new Error(item.name + ' เบิกได้ไม่เกิน ' + item.maxPer + ' ' + item.unit + ' ต่อครั้ง');
    return { item: item, qty: merged[id] };
  });
  return { emp: emp, dept: dept, reason: reason, note: note, ack: app.ASK_ACK ? true : '', lines: out };
}

// คำนวณการตัดสต็อก (ทั้งใบหรือไม่ตัดเลย) → { changes:[{item, qty, before, after}], low:[...ที่เพิ่งต่ำกว่าจุดสั่งซื้อ] }
// sub = ยอดในตู้ย่อยต่อรายการ (subStock_) → จุดสั่งซื้อเทียบกับยอดตู้หลัก · null = มีจุดเก็บเดียว
function planIssue_(lines, sub) {
  const short = [];
  const changes = lines.map((l) => {
    const before = num_(l.item.stock), after = before - l.qty;
    if (after < 0) short.push(l.item.name + ' เหลือ ' + before + ' ' + l.item.unit + ' (ขอ ' + l.qty + ')');
    return { item: l.item, qty: l.qty, before: before, after: after };
  });
  if (short.length) throw new Error('ของไม่พอ: ' + short.join(', ') + ' — กรุณาแก้จำนวนแล้วส่งใหม่');
  return { changes: changes, low: changes.map((c) => ({ item: c.item, before: mainOf_(c.item, sub, c.before), after: mainOf_(c.item, sub, c.after), inMain: !!sub })).filter((c) => crossedMin_(c.item, c.before, c.after)) };
}

// จุดสั่งซื้อยึดยอดตู้หลัก = ยอดรวม − ตู้ย่อย (ตู้ย่อยเติมจากตู้หลัก มี "ระดับเติม" ของตัวเอง)
function mainOf_(item, sub, stock) { return num_(stock === undefined ? item.stock : stock) - ((sub && sub[item.id]) || 0); }
// รายการที่ตู้หลักถึง/ต่ำกว่าจุดสั่งซื้อ → สำเนาที่ stock = ยอดตู้หลัก
function lowItems_(items, sub) {
  return (items || []).filter((i) => i.active !== false && i.min !== '' && i.min != null && mainOf_(i, sub) <= num_(i.min))
    .map((i) => Object.assign({}, i, { stock: mainOf_(i, sub), inMain: !!sub }));
}
function leftTxt_(x, app) { return (x.inMain ? ' ' + app.LOC_NOUN + 'หลักเหลือ ' : ' เหลือ '); }

// แจ้งเตือนเฉพาะตอน "ข้าม" จุดสั่งซื้อ (ไม่แจ้งซ้ำทุกครั้งที่เบิก)
function crossedMin_(item, before, after) {
  if (item.min === '' || item.min == null) return false;
  const m = num_(item.min);
  return before > m && after <= m;
}

// ล็อตคงเหลือ (FEFO = หมดอายุก่อน ใช้ก่อน) คำนวณจากยอดรวม ไม่ต้องบันทึกล็อตตอนเบิก
// ล็อตที่มี = ยอดก่อนรับเข้าผ่านระบบครั้งแรก ("ยอดเดิม" ใช้วันหมดอายุในหน้ารายการ) + การรับเข้าแต่ละครั้ง
// ยอดคงเหลือ = ล็อตที่หมดอายุช้าที่สุด ไล่ลงมาจนครบ (ล็อตไม่ระบุวันหมดอายุถือว่าใช้ไปก่อน)
// receipts = ความเคลื่อนไหว "รับเข้า" ของรายการนี้ เรียงตามเวลา [{at, qty, before, exp}] → [{exp, qty, date, base}] เรียงหมดอายุก่อน→หลัง (ไม่ระบุไว้ท้าย)
function lotsOf_(stock, baseExp, receipts) {
  let left = Math.max(0, num_(stock));
  const rc = receipts || [];
  const base = rc.length ? Math.max(0, num_(rc[0].before)) : left;
  const src = base > 0 ? [{ exp: baseExp || '', qty: base, date: '', base: true }] : [];
  rc.forEach((r) => { if (num_(r.qty) > 0) src.push({ exp: r.exp || '', qty: num_(r.qty), date: String(r.at || '').slice(0, 10), base: false }); });
  src.sort((a, b) => ((a.exp ? 0 : 1) - (b.exp ? 0 : 1)) || (a.exp < b.exp ? 1 : a.exp > b.exp ? -1 : 0) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const keep = [];
  src.forEach((l) => { if (left <= 0) return; const q = Math.min(l.qty, left); left -= q; keep.push(Object.assign({}, l, { qty: q })); });
  if (left > 0) keep.push({ exp: baseExp || '', qty: left, date: '', base: true });   // ยอดเพิ่มจากปรับยอด/ยกเลิกใบเบิก
  const by = {};
  keep.forEach((l) => { const k = l.exp || '-'; if (by[k]) { by[k].qty += l.qty; if (l.date > by[k].date) by[k].date = l.date; by[k].base = by[k].base && l.base; } else by[k] = Object.assign({}, l); });
  return Object.keys(by).map((k) => by[k]).sort((a, b) => ((a.exp ? 0 : 1) - (b.exp ? 0 : 1)) || (a.exp < b.exp ? -1 : a.exp > b.exp ? 1 : 0));
}

// ใส่ล็อตให้รายการ: lots + exp = วันหมดอายุใกล้สุดของล็อตที่ยังเหลือ + expQty · baseExp = ค่าที่บันทึกในชีต (วันหมดอายุของยอดเดิม)
function withLots_(items, moves) {
  const rc = {};
  (moves || []).forEach((m) => { if (m.type === 'รับเข้า') (rc[m.itemId] = rc[m.itemId] || []).push(m); });
  return items.map((i) => {
    const lots = lotsOf_(i.stock, i.exp, (rc[i.id] || []).slice().sort((a, b) => (String(a.at) < String(b.at) ? -1 : String(a.at) > String(b.at) ? 1 : 0)));
    const first = lots.filter((l) => l.exp)[0];
    return Object.assign({}, i, { baseExp: i.exp || '', lots: lots, exp: first ? first.exp : '', expQty: first ? first.qty : '' });
  });
}

function formatRequestMsg_(req, lines, low, app) {
  const out = [app.EMOJI + ' ' + app.SHORT + ' ' + req.id, '👤 ' + req.empName + (req.deptName ? ' (' + req.deptName + ')' : '')];
  if (req.reasonName || req.note) out.push('📝 ' + [req.reasonName, req.note].filter(Boolean).join(' — '));
  lines.forEach((l) => { out.push('• ' + l.itemName + ' ' + l.qty + ' ' + l.unit + (l.after != null ? ' (เหลือ ' + l.after + ')' : '')); });
  out.push('🕒 ' + String(req.at).slice(0, 16));
  if (low && low.length) {
    out.push('', '⚠️ ถึงจุดสั่งซื้อแล้ว:');
    low.forEach((c) => { out.push('• ' + c.item.name + leftTxt_(c, app) + c.after + ' ' + c.item.unit + ' (ขั้นต่ำ ' + c.item.min + ')'); });
  }
  return out.join('\n');
}

// สรุปประจำสัปดาห์: ของที่ต่ำกว่าจุดสั่งซื้อ + ใกล้หมดอายุ/หมดอายุแล้ว (เฉพาะที่ยังมีของ) · today = 'yyyy-MM-dd'
function stockAlerts_(items, today, warnDays, sub) {
  const act = (items || []).filter((i) => i.active !== false);
  const low = lowItems_(act, sub);
  const exp = act.filter((i) => i.exp && num_(i.stock) > 0 && daysBetween_(today, i.exp) <= warnDays)
    .map((i) => ({ item: i, days: daysBetween_(today, i.exp) }))
    .sort((a, b) => a.days - b.days);
  return { low: low, exp: exp };
}

function formatWeeklyMsg_(alerts, app) {
  if (!alerts.low.length && !alerts.exp.length) return '';
  const out = [app.EMOJI + ' สรุปสต็อก' + app.ITEM_NOUN + ' ประจำสัปดาห์'];
  if (alerts.low.length) {
    out.push('', '🔻 ต่ำกว่าจุดสั่งซื้อ (' + alerts.low.length + ')');
    alerts.low.forEach((i) => { out.push('• ' + i.name + leftTxt_(i, app) + i.stock + ' ' + i.unit + ' (ขั้นต่ำ ' + i.min + ')'); });
  }
  if (alerts.exp.length) {
    out.push('', '⏰ ใกล้หมดอายุ / หมดอายุ (' + alerts.exp.length + ')');
    alerts.exp.forEach((x) => { out.push('• ' + x.item.name + ' ' + x.item.exp + (x.item.expQty ? ' ' + x.item.expQty + ' ' + x.item.unit : '') + (x.days < 0 ? ' (หมดอายุแล้ว)' : ' (อีก ' + x.days + ' วัน)')); });
  }
  return out.join('\n');
}

// ยอดคงเหลือที่ควรเป็นจากสมุดความเคลื่อนไหว (ไม่นับประวัติจากระบบเก่า)
function ledgerBalance_(moves) {
  const bal = {};
  (moves || []).forEach((m) => {
    if (m.type === CFG.HISTORY_MOVE) return;
    bal[m.itemId] = (bal[m.itemId] || 0) + num_(m.qty);
  });
  return bal;
}

// ---- ใบสั่ง
// ตรวจรายการในใบสั่ง (รวมรายการซ้ำ) → บรรทัดพร้อมบันทึก · items = ชีต "รายการ"
function planOrder_(lines, items, sub) {
  const merged = {}, order = [];
  (Array.isArray(lines) ? lines : []).forEach((l) => {
    const id = String((l && l.itemId) || '');
    if (!id) return;
    const q = Number(l.qty);
    if (!(q > 0) || Math.floor(q) !== q || q > 99999) throw new Error('จำนวนสั่งต้องเป็นจำนวนเต็มมากกว่า 0');
    if (!Object.prototype.hasOwnProperty.call(merged, id)) { merged[id] = 0; order.push(id); }
    merged[id] += q;
  });
  if (!order.length) throw new Error('กรุณาเลือกรายการที่ต้องการสั่งอย่างน้อย 1 รายการ');
  if (order.length > 100) throw new Error('ใบสั่งหนึ่งใบสั่งได้ไม่เกิน 100 รายการ');
  return order.map((id) => {
    const it = (items || []).filter((i) => i.id === id)[0];
    if (!it) throw new Error('ไม่พบรายการ ' + id);
    return { itemId: id, itemName: it.name + (it.detail ? ' ' + it.detail : ''), unit: it.unit, stock: mainOf_(it, sub), min: it.min === '' ? '' : num_(it.min), qty: merged[id], received: 0 };
  });
}

// สถานะใบสั่งจากยอดที่รับแล้ว
function orderStatus_(lines) {
  if (!lines.some((l) => num_(l.received) > 0)) return CFG.ORDER_OPEN;
  return lines.every((l) => num_(l.received) >= num_(l.qty)) ? CFG.ORDER_DONE : CFG.ORDER_PART;
}
function orderOpen_(o) { return o.status === CFG.ORDER_OPEN || o.status === CFG.ORDER_PART; }

// ---- จุดเก็บ / ตู้ยา
// ผลรวมยอดในตู้ย่อยต่อรายการ (ตู้หลัก = ยอดรวม − ค่านี้)
function subStock_(rows) {
  const out = {};
  (rows || []).forEach((r) => { out[r.itemId] = (out[r.itemId] || 0) + num_(r.stock); });
  return out;
}
// ใบเบิกตัดจากตู้หลักเท่านั้น → ของในตู้หลักต้องพอ · lines = [{item, qty}]
function checkMain_(lines, sub) {
  const short = [];
  lines.forEach((l) => {
    const main = num_(l.item.stock) - (sub[l.item.id] || 0);
    if (l.qty > main) short.push(l.item.name + ' ในตู้หลักเหลือ ' + Math.max(0, main) + ' ' + l.item.unit + ' (ขอ ' + l.qty + ')');
  });
  if (short.length) throw new Error('ของไม่พอ: ' + short.join(', ') + ' — กรุณาแก้จำนวนแล้วส่งใหม่');
}
// เติมตู้: [{itemId, qty}] → [{itemId, qty}] รวมรายการซ้ำ · ต้องอยู่ในตู้ปลายทาง และตู้หลักต้องมีพอ
function planTransfer_(lines, items, rows, locId) {
  const merged = {}, order = [];
  (Array.isArray(lines) ? lines : []).forEach((l) => {
    const id = String((l && l.itemId) || '');
    if (!id || (l.qty === '' || l.qty == null)) return;
    const q = Number(l.qty);
    if (!(q >= 0) || Math.floor(q) !== q) throw new Error('จำนวนต้องเป็นจำนวนเต็มไม่ติดลบ');
    if (!q) return;
    if (!Object.prototype.hasOwnProperty.call(merged, id)) { merged[id] = 0; order.push(id); }
    merged[id] += q;
  });
  if (!order.length) throw new Error('กรุณาใส่จำนวนที่เติมอย่างน้อย 1 รายการ');
  const sub = subStock_(rows);
  return order.map((id) => {
    const it = (items || []).filter((i) => i.id === id)[0];
    if (!it) throw new Error('ไม่พบรายการ ' + id);
    const row = (rows || []).filter((r) => r.locId === locId && r.itemId === id && r.active !== false)[0];
    if (!row) throw new Error(it.name + ' ยังไม่ได้ตั้งให้อยู่ในตู้นี้ (ตั้งค่ายาในตู้ก่อน)');
    const main = num_(it.stock) - (sub[id] || 0);
    if (merged[id] > main) throw new Error(it.name + ' ในตู้หลักมีแค่ ' + Math.max(0, main) + ' ' + it.unit);
    return { item: it, row: row, qty: merged[id], mainBefore: main };
  });
}
// ตรวจนับ: expected = {itemId: ยอดในระบบ} · lines = [{itemId, count}] (ช่องว่าง = ไม่ได้นับ) → [{itemId, expected, count, diff}]
function planCount_(expected, lines) {
  const out = [], seen = {};
  (Array.isArray(lines) ? lines : []).forEach((l) => {
    const id = String((l && l.itemId) || '');
    if (!id || seen[id] || l.count === '' || l.count == null) return;
    if (!Object.prototype.hasOwnProperty.call(expected, id)) throw new Error('มีรายการที่ไม่อยู่ในจุดนี้');
    const c = Number(l.count);
    if (!(c >= 0) || Math.floor(c) !== c) throw new Error('ยอดที่นับได้ต้องเป็นจำนวนเต็มไม่ติดลบ');
    seen[id] = true;
    out.push({ itemId: id, expected: expected[id], count: c, diff: c - expected[id] });
  });
  if (!out.length) throw new Error('กรุณาใส่ยอดที่นับได้อย่างน้อย 1 รายการ');
  return out;
}

// LINE สรุปการเบิกรายวัน · reqs = ใบเบิกที่ยังไม่ได้แจ้ง (เก่า → ใหม่) · lines = บรรทัดของใบเหล่านั้น · low = รายการที่ต่ำกว่าขั้นต่ำ
function formatDailyMsg_(reqs, lines, low, today, app) {
  const by = {};
  lines.forEach((l) => { (by[l.reqId] = by[l.reqId] || []).push(l); });
  const qty = lines.reduce((s, l) => s + num_(l.qty), 0);
  const d = today.split('-');
  const out = [app.EMOJI + ' สรุปการเบิก' + app.ITEM_NOUN + ' ' + Number(d[2]) + ' ' + CFG.MON[Number(d[1]) - 1] + ' ' + String(Number(d[0]) + 543).slice(2) + ' (' + reqs.length + ' ครั้ง ' + qty + ' หน่วย)'];
  reqs.forEach((r) => {
    const t = String(r.at).slice(0, 10) === today ? String(r.at).slice(11, 16) : String(r.at).slice(8, 10) + '/' + String(r.at).slice(5, 7) + ' ' + String(r.at).slice(11, 16);
    out.push('• ' + t + ' ' + r.empName + (r.reasonName ? ' (' + r.reasonName + ')' : '') + ': ' + (by[r.id] || []).map((l) => l.itemName + ' ' + l.qty + ' ' + l.unit).join(', '));
  });
  if (low.length) {
    out.push('', '⚠️ ต่ำกว่าขั้นต่ำ:');
    low.forEach((i) => { out.push('• ' + i.name + leftTxt_(i, app) + i.stock + ' ' + i.unit + ' (ขั้นต่ำ ' + i.min + ')'); });
  }
  return out.join('\n');
}

// ---- สรุปรายเดือน (คำนวณจากสมุดความเคลื่อนไหว ไม่ต้องกรอกซ้ำ)
// ym = 'yyyy-MM' → [{id, name, unit, min, open, in, out, used, adj, close, low, xfer, byLoc}]
// ยกมา + รับเข้า − เบิก (สแกน) − ใช้จากตู้ (นับ) + ปรับยอด = คงเหลือรวม · xfer = เติมไปตู้ย่อยในเดือนนี้ (ย้ายภายใน ไม่กระทบยอดรวม)
// "ยอดยกมา" ของรายการที่เพิ่มกลางเดือนนับเป็นยกมา · "เบิก" หักใบที่ยกเลิก (คืนสต็อก) แล้ว
// locs = [{id, main}] → byLoc = คงเหลือสิ้นเดือนแยกจุด (ตู้ย่อยจากความเคลื่อนไหวที่ระบุจุด, ตู้หลัก = รวม − ตู้ย่อย)
function monthSummary_(items, moves, ym, locs) {
  const rows = {}, list = [], subs = (locs || []).filter((l) => !l.main);
  (items || []).forEach((i) => {
    const r = { id: i.id, name: i.name + (i.detail ? ' ' + i.detail : ''), unit: i.unit, min: i.min === '' || i.min == null ? '' : num_(i.min), active: i.active !== false,
      open: 0, in: 0, out: 0, used: 0, adj: 0, xfer: 0, loc: {} };
    rows[i.id] = r; list.push(r);
  });
  (moves || []).forEach((m) => {
    if (m.type === CFG.HISTORY_MOVE) return;
    const r = rows[m.itemId], d = String(m.at).slice(0, 7), q = num_(m.qty);
    if (!r || d > ym) return;
    if (m.loc) r.loc[m.loc] = (r.loc[m.loc] || 0) + q;
    if (m.type === 'โอนออก' || m.type === 'โอนเข้า') { if (d === ym && m.type === 'โอนเข้า') r.xfer += q; return; }
    if (d < ym || m.type === 'ยอดยกมา') r.open += q;
    else if (m.type === 'รับเข้า') r.in += q;
    else if (m.type === 'เบิก' || m.type === 'คืนจากยกเลิก') r.out -= q;
    else if (m.type === 'ใช้จากตู้') r.used -= q;
    else r.adj += q;
  });
  return list.filter((r) => r.active || r.open || r.in || r.out || r.used || r.adj || r.xfer).map((r) => {
    const close = r.open + r.in - r.out - r.used + r.adj, byLoc = {};
    let inSubs = 0;
    subs.forEach((l) => { byLoc[l.id] = r.loc[l.id] || 0; inSubs += byLoc[l.id]; });
    (locs || []).filter((l) => l.main).forEach((l) => { byLoc[l.id] = close - inSubs; });
    return { id: r.id, name: r.name, unit: r.unit, min: r.min, open: r.open, in: r.in, out: r.out, used: r.used, adj: r.adj, close: close, xfer: r.xfer, byLoc: byLoc,
      low: r.min !== '' && close - inSubs <= r.min };   // จุดสั่งซื้อเทียบกับตู้หลัก
  });
}

// แบบตรวจประจำปี: คงเหลือสิ้นเดือน ม.ค.–ธ.ค. ของปี year (ค.ศ.) · lastMonth = เดือนล่าสุดที่ให้แสดง (1–12)
// เดือนก่อนที่รายการนั้นมีความเคลื่อนไหวครั้งแรก และเดือนที่ยังไม่ถึง เว้นว่าง → [{id, name, unit, min, months:[12 ค่า หรือ '']}]
// onlyLoc = นับเฉพาะความเคลื่อนไหวของจุดนั้น (ใช้กับตู้ย่อย)
function yearGrid_(items, moves, year, lastMonth, onlyLoc) {
  const y = String(year), rows = {}, list = [];
  let first = 13;
  (items || []).forEach((i) => { const r = { id: i.id, name: i.name + (i.detail ? ' ' + i.detail : ''), unit: i.unit, min: i.min === '' || i.min == null ? '' : num_(i.min), active: i.active !== false, before: 0, by: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], used: false, first: 13 }; rows[i.id] = r; list.push(r); });
  (moves || []).forEach((m) => {
    if (m.type === CFG.HISTORY_MOVE || (onlyLoc && m.loc !== onlyLoc)) return;
    const r = rows[m.itemId], at = String(m.at);
    if (!r || at.slice(0, 4) > y) return;
    if (at.slice(0, 4) < y) { r.before += num_(m.qty); r.first = 1; first = 1; return; }
    const k = Number(at.slice(5, 7)) - 1;
    r.by[k] += num_(m.qty); r.used = true;
    r.first = Math.min(r.first, k + 1); first = Math.min(first, k + 1);
  });
  return list.filter((r) => r.active || r.used || r.before).map((r) => {
    let bal = r.before;
    const from = r.first < 13 ? r.first : first;   // รายการที่ไม่เคยเคลื่อนไหว แสดง 0 ตั้งแต่เดือนแรกที่ระบบมีข้อมูล
    const months = r.by.map((q, k) => { bal += q; return k + 1 >= from && k + 1 <= lastMonth ? bal : ''; });
    return { id: r.id, name: r.name, unit: r.unit, min: r.min, months: months };
  });
}

// สรุปรายปีบนหน้าเว็บ: ความเคลื่อนไหวทีละเดือน ม.ค.–ธ.ค. (สูตรเดียวกับ monthSummary_ ตัวเลขจึงตรงกับแท็บ "สรุป ปปปป-ดด")
// → [{id, name, unit, min, m:[12 × {in, out, used, adj, xfer, close} หรือ null]}] · null = เดือนที่ยังไม่ถึง / ก่อนรายการนั้นมีข้อมูลครั้งแรก
function yearMoves_(items, moves, year, lastMonth) {
  const y = String(year), first = {}, rows = {}, list = [];
  (moves || []).forEach((m) => {
    if (m.type === CFG.HISTORY_MOVE) return;
    const d = String(m.at).slice(0, 7);
    if (!first[m.itemId] || d < first[m.itemId]) first[m.itemId] = d;
  });
  for (let k = 1; k <= Math.min(12, lastMonth); k++) {
    const ym = y + '-' + String(k).padStart(2, '0');
    monthSummary_(items, moves, ym, []).forEach((r) => {
      if (!rows[r.id]) { rows[r.id] = { id: r.id, name: r.name, unit: r.unit, min: r.min, m: new Array(12).fill(null) }; list.push(rows[r.id]); }
      if (!first[r.id] || first[r.id] > ym) return;
      rows[r.id].m[k - 1] = { in: r.in, out: r.out, used: r.used, adj: r.adj, xfer: r.xfer, close: r.close };
    });
  }
  return list;
}

// ข้อความ LINE สรุปเดือน · st = { reqs, outQty, receipts, inQty, low:[ชื่อ] }
function formatMonthMsg_(ym, st, sheetName, app) {
  const out = ['📊 สรุป' + app.ITEM_NOUN + ' เดือน' + CFG.MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + (Number(ym.slice(0, 4)) + 543),
    '• เบิก ' + st.reqs + ' ครั้ง รวม ' + st.outQty + ' หน่วย', '• รับเข้า ' + st.receipts + ' ใบ รวม ' + st.inQty + ' หน่วย'];
  if (st.usedQty) out.push('• ใช้จาก' + app.LOC_NOUN + ' (จากการตรวจนับ) ' + st.usedQty + ' หน่วย');
  if (st.low.length) out.push('• ต่ำกว่าขั้นต่ำ ' + st.low.length + ' รายการ: ' + st.low.slice(0, 10).join(', ') + (st.low.length > 10 ? ' …' : ''));
  out.push('', 'รายละเอียดอยู่ในชีต "' + sheetName + '"');
  return out.join('\n');
}

// แยกชื่อไทย → คำนำหน้า/ชื่อ/นามสกุล (ใช้ทั้งนำเข้าและวางรายชื่อ)
function splitThaiName_(full) {
  let s = cleanText_(full, 120);
  const map = [['นางสาว', 'นางสาว'], ['น.ส.', 'นางสาว'], ['นส.', 'นางสาว'], ['ว่าที่ร้อยตรี', 'ว่าที่ร้อยตรี'], ['ว่าที่ ร.ต.', 'ว่าที่ร้อยตรี'],
    ['นาย', 'นาย'], ['นาง', 'นาง'], ['Mr.', 'Mr.'], ['Mrs.', 'Mrs.'], ['Ms.', 'Ms.'], ['Miss', 'Miss']];
  let prefix = '';
  for (let i = 0; i < map.length; i++) {
    if (s.indexOf(map[i][0]) === 0) { prefix = map[i][1]; s = s.slice(map[i][0].length).trim(); break; }
  }
  const parts = s.split(' ');
  return { prefix: prefix, first: parts[0] || '', last: parts.slice(1).join(' ') };
}

// คีย์เทียบชื่อ (ไม่สนคำนำหน้า/ช่องว่าง) เช่น "น.ส.ก ข" = "นางสาวก  ข"
function nameKey_(full) {
  const n = splitThaiName_(full);
  return (n.first + n.last).replace(/\s+/g, '').toLowerCase();
}

// ---------- Dashboard (หน้าเว็บใช้ตัวเดียวกันผ่าน sharedClientCode_)
// D = { reqs:[{id,date,empId,empName,deptId,deptName,reasonId,reasonName,status}], lines:[{reqId,itemId,qty}], items:{id:{name,unit}}, central:{empId:true} }
// f = { from, to, gran:'day'|'month'|'year', empId, itemId, reasonId, deptId }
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

// วิเคราะห์เพิ่มสำหรับหน้าภาพรวม (ใช้คู่กับ aggregate_ ตัวกรอง f ชุดเดียวกัน)
// opt = { today:'YYYY-MM-DD', stock:{itemId:คงเหลือ}, days:30 }
// คืน { prev (aggregate_ ช่วงก่อนหน้า + label), flows (อาการ→รายการ นับครั้ง), byDate, weekday[จ..อา], hour[0..23],
//       empMain {empId: อาการที่เบิกบ่อยสุด}, runway [{id,name,unit,stock,used,rate,days}] }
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

// สรุปแยกตามตู้ในช่วงที่เลือก · locs = [{id,name,short,main}] (ตู้หลักก่อน)
// ตู้หลัก: ใช้ = สแกนเบิก (ใบเบิกสำเร็จในช่วง ตามตัวกรอง) + ใช้จากตู้ที่นับได้ · รับเข้า = รับของเข้า
// ตู้ย่อย: ใช้ = "ใช้จากตู้" จากการตรวจนับ · เติมเข้า = "โอนเข้า" · ตัวกรองพนักงาน/อาการ/หน่วยงาน ใช้กับการสแกนเบิกเท่านั้น
// → [{id,name,short,main,scan,counted,used,refill,received,share,top:[{id,name,unit,qty}],items:[...ทั้งหมด]}]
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

// ข้อมูล Dashboard แบบย่อ (array) → object ที่ aggregate_ ใช้
function expandDash_(d) {
  return {
    moves: (d.moves || []).map((a) => ({ date: a[0], itemId: a[1], type: a[2], qty: a[3], loc: a[4] })),
    reqs: d.reqs.map((a) => ({ id: a[0], date: a[1].slice(0, 10), at: a[1], empId: a[2], empName: a[3], deptId: a[4], deptName: a[5], reasonId: a[6], reasonName: a[7], note: a[8], status: a[9], channel: a[10], lineCount: a[11], totalQty: a[12], cancelReason: a[13] })),
    lines: d.lines.map((a) => ({ reqId: a[0], itemId: a[1], qty: a[2] })),
    items: d.items, central: d.central,
  };
}

// ================================================================ 4) ชีต / cache / lock
// การอ่านชีตคือส่วนที่ช้าที่สุด → ใน 1 คำขออ่านแต่ละแท็บครั้งเดียว (ล้างเฉพาะแท็บที่เขียน) · มีเทสต์จำกัดจำนวนครั้งที่อ่าน
let MEMO_ = {};   // ข้อมูลที่อ่านแล้วในการเรียกครั้งนี้ (เขียนแท็บไหน ล้างเฉพาะแท็บนั้น)
let HEAD_ = {};   // key → { sh, head } ชีต + หัวคอลัมน์ที่ตรวจแล้วในการเรียกครั้งนี้
function resetMemo_() { MEMO_ = {}; HEAD_ = {}; }

function ss_() { return SpreadsheetApp.getActiveSpreadsheet(); }

// หาชีต ถ้าไม่มีสร้างพร้อมหัวคอลัมน์ · ชีตเดิมที่ขาดคอลัมน์ใหม่ → เติมหัวคอลัมน์ต่อท้าย
function sheet_(name, headers) {
  const ss = ss_();
  const sh = ss.getSheetByName(name) || ss.insertSheet(name);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return sh;
  }
  const have = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
  const missing = headers.filter((h) => have.indexOf(h) < 0);
  if (missing.length) {
    const start = sh.getLastColumn() + 1;
    if (sh.getMaxColumns() < start + missing.length - 1) sh.insertColumnsAfter(sh.getMaxColumns(), missing.length);
    sh.getRange(1, start, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
  return sh;
}
function tsheet_(key) { return sheet_(T[key].sheet, headers_(key)); }

function tz_() { return Session.getScriptTimeZone() || 'Asia/Bangkok'; }
function now_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm:ss'); }
function today_() { return Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd'); }
function fmtCell_(v, type) { return Utilities.formatDate(v, tz_(), type === 'd' ? 'yyyy-MM-dd' : 'yyyy-MM-dd HH:mm:ss'); }

const hasCols_ = (key, head) => headers_(key).every((h) => head.indexOf(h) >= 0);

function readTable_(key) {
  if (MEMO_[key]) return MEMO_[key];
  let sh = ss_().getSheetByName(T[key].sheet), values = sh ? sh.getDataRange().getValues() : null;
  if (!values || !hasCols_(key, values[0].map(String))) {   // ยังไม่มีชีต/ขาดคอลัมน์ → สร้างให้ครบแล้วอ่านใหม่
    sh = tsheet_(key);
    values = sh.getDataRange().getValues();
  }
  HEAD_[key] = { sh: sh, head: values[0].map(String) };
  MEMO_[key] = tableFromValues_(T[key], values, fmtCell_);
  return MEMO_[key];
}

// ชีต + หัวคอลัมน์สำหรับเขียน (อ่านหัวตารางครั้งเดียวต่อคำขอ)
function target_(key) {
  if (HEAD_[key]) return HEAD_[key];
  let sh = ss_().getSheetByName(T[key].sheet), head = sh && sh.getLastColumn() > 0 ? head_(sh) : null;
  if (!head || !hasCols_(key, head)) { sh = tsheet_(key); head = head_(sh); }
  return (HEAD_[key] = { sh: sh, head: head });
}

function head_(sh) { return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String); }

function appendRows_(key, objs) {
  if (!objs.length) return;
  const { sh, head } = target_(key);
  const start = sh.getLastRow() + 1;
  sh.getRange(start, 1, objs.length, head.length).setValues(objs.map((o) => objToRow_(T[key], o, head)));
  objs.forEach((o, i) => { o._row = start + i; });
  delete MEMO_[key];
}

function updateRows_(key, objs) {
  if (!objs.length) return;
  const { sh, head } = target_(key);
  if (objs.some((o) => !o._row)) throw new Error('ไม่พบแถวที่จะแก้ไข');
  // อ่านค่าเดิม (คอลัมน์ที่ผู้ใช้เพิ่มเอง) ครั้งเดียวทั้งช่วง แล้วเขียนเฉพาะแถวที่แก้
  const rows = objs.map((o) => o._row), top = rows.reduce((m, r) => Math.min(m, r)), end = rows.reduce((m, r) => Math.max(m, r));
  const prev = sh.getRange(top, 1, end - top + 1, head.length).getValues();
  objs.forEach((o) => { sh.getRange(o._row, 1, 1, head.length).setValues([objToRow_(T[key], o, head, prev[o._row - top])]); });
  delete MEMO_[key];
}

// เขียนช่องเดียว (แถวใบเบิกไม่เคยถูกลบ เพราะยกเลิก = เปลี่ยนสถานะ)
function setCell_(key, row, field, value) {
  const { sh, head } = target_(key), label = T[key].cols.filter((c) => c[0] === field)[0][1];
  sh.getRange(row, head.indexOf(label) + 1).setValue(value);
  delete MEMO_[key];
}

// เลขลำดับต่อเนื่องเก็บใน Script Properties (เร็วกว่าอ่านทั้งชีต) · ไม่มีค่า → หาเลขล่าสุดจากชีต
// count = จองหลายเลขในครั้งเดียว → คืนเลขแรก
function counter_(name, scan, count) {
  const p = PropertiesService.getScriptProperties(), k = 'seq_' + name;
  const raw = p.getProperty(k);
  const n = (raw == null || raw === '' ? scan() : Number(raw)) + 1;
  p.setProperty(k, String(n + (count || 1) - 1));
  return n;
}
function maxSeq_(ids, prefix) {
  let n = 0;
  ids.forEach((id) => { id = String(id); if (id.indexOf(prefix) === 0) { const k = Number(id.slice(prefix.length)); if (isFinite(k)) n = Math.max(n, k); } });
  return n;
}
function nextRequestId_(yymm) {
  const pre = APP.PREFIX + '-' + yymm + '-';
  return pre + String(counter_('req_' + yymm, () => maxSeq_(readTable_('requests').map((r) => r.id), pre))).padStart(4, '0');
}
function nextMoveIds_(n) {
  const pre = APP.PREFIX + '-MV-', out = [];
  if (!n) return out;
  const first = counter_('mv', () => maxSeq_(readTable_('moves').map((m) => m.id), pre), n);
  for (let i = 0; i < n; i++) out.push(pre + String(first + i).padStart(6, '0'));
  return out;
}

// CacheService เก็บได้ ≤ 100KB ต่อคีย์ → แบ่งเป็นก้อน ~90KB
function cachePut_(key, str, ttl) {
  const size = 30000, n = Math.ceil(str.length / size) || 1, o = {};   // ขีดจำกัด 100KB นับเป็นไบต์ ตัวอักษรไทย = 3 ไบต์
  for (let i = 0; i < n; i++) o[key + '_' + i] = str.substr(i * size, size);
  o[key + '_n'] = String(n);
  try { CacheService.getScriptCache().putAll(o, ttl || CFG.CACHE_TTL); } catch (e) { /* ใหญ่เกิน cache ก็อ่านจากชีตแทน */ }
}
function cacheGet_(key) {
  const c = CacheService.getScriptCache(), n = Number(c.get(key + '_n'));
  if (!n) return null;
  const keys = [];
  for (let i = 0; i < n; i++) keys.push(key + '_' + i);
  const g = c.getAll(keys);
  let out = '';
  for (let i = 0; i < n; i++) { const p = g[key + '_' + i]; if (p == null) return null; out += p; }
  return out;
}
// ลบแค่ตัวนับ (_n) ก็อ่าน cache ไม่ได้แล้ว ส่วนที่เหลือหมดอายุเอง
function cacheClear_(keys) { CacheService.getScriptCache().removeAll(keys.map((k) => k + '_n')); }

// หลังบันทึก: ให้ชีตเขียนเสร็จก่อน แล้วล้าง cache ที่คำนวณจากข้อมูล · ข้อมูลล็อต (rcpt_v1) ไม่ล้าง เพราะเปลี่ยนเฉพาะตอนรับเข้า (addReceipts_)
function saved_() {
  SpreadsheetApp.flush();
  const keys = ['cat_v1', 'dash_v2'], y = Number(today_().slice(0, 4));
  for (let i = 0; i < 6; i++) keys.push('year_v1_' + (y - i));   // สรุปรายปี: ย้อนหลัง 6 ปี (นำเข้า/ข้อมูลทดสอบเขียนย้อนหลังได้)
  cacheClear_(keys);
}
// ล้างทุกอย่าง: ใช้กับงานที่เขียนชีตเองโดยตรง (นำเข้า/รีเซ็ต/ข้อมูลทดสอบ)
function clearCaches_() {
  saved_();
  cacheClear_(['rcpt_v1']);
  CacheService.getScriptCache().put('rcpt_gen', Utilities.getUuid(), 21600);
  resetMemo_();
}

function log_(by, action, ref, detail) {
  appendRows_('log', [{ at: now_(), by: by, action: action, ref: ref || '', detail: detail ? JSON.stringify(detail).slice(0, 1000) : '' }]);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw new Error('ระบบกำลังบันทึกรายการอื่นอยู่ กรุณาลองใหม่อีกครั้ง');
  // flush ก่อนปล่อยคิว: คนถัดไปต้องเห็นยอดล่าสุด
  try { resetMemo_(); return fn(); } finally { try { SpreadsheetApp.flush(); } finally { lock.releaseLock(); } }
}

// จุดเก็บที่ใช้งานอยู่ (จุดหลักก่อน) · ยังไม่มีชีต/ยังไม่ setup → มีแค่จุดหลักเสมือน (id ว่าง)
function locs_() {
  const all = readTable_('locations').filter((l) => l.active !== false).sort((a, b) => (b.main - a.main) || bySort_(a, b));
  return all.length ? all : [{ id: '', name: APP.LOC_NOUN + 'หลัก', short: 'หลัก', main: true }];
}
// ยอดตู้ย่อยสำหรับเทียบจุดสั่งซื้อ · มีจุดเก็บเดียว → null
function reorderSub_() { return locs_().length > 1 ? subStock_(readTable_('locStock')) : null; }
function mainLoc_() { return locs_().filter((l) => l.main)[0] || locs_()[0]; }

function prop_(k) { return PropertiesService.getScriptProperties().getProperty(k); }
function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, String(v)); }

// ความเคลื่อนไหว "รับเข้า" ทั้งหมด (ใช้คำนวณล็อต) · cache 1 ชม. และเติมเองเมื่อรับเข้า → ไม่ต้องอ่านแท็บ "ความเคลื่อนไหว" ทุกครั้งที่บันทึก
// rcpt_gen เปลี่ยนทุกครั้งที่รับเข้า: ถ้าเปลี่ยนระหว่างที่กำลังอ่านชีต = ข้อมูลที่อ่านมาเก่าแล้ว ไม่เก็บลง cache
function receiptMoves_() {
  const hit = cacheGet_('rcpt_v1');
  if (hit) return JSON.parse(hit).map((m) => ({ itemId: m[0], at: m[1], qty: m[2], before: m[3], exp: m[4], type: 'รับเข้า' }));
  const c = CacheService.getScriptCache(), gen = c.get('rcpt_gen');
  const rows = readTable_('moves').filter((m) => m.type === 'รับเข้า');
  if (c.get('rcpt_gen') === gen) cachePut_('rcpt_v1', JSON.stringify(rows.map(rcptRow_)), 3600);
  if (c.get('rcpt_gen') !== gen) cacheClear_(['rcpt_v1']);   // มีคนรับเข้าพอดีระหว่างเก็บ → ทิ้ง ให้ครั้งหน้าอ่านใหม่
  return rows;
}
function rcptRow_(m) { return [m.itemId, m.at, num_(m.qty), num_(m.before), m.exp || '']; }
// เรียกใน withLock_ หลังเขียนความเคลื่อนไหวรับเข้า
function addReceipts_(moves) {
  SpreadsheetApp.flush();
  const hit = cacheGet_('rcpt_v1');
  cacheClear_(['rcpt_v1']);
  CacheService.getScriptCache().put('rcpt_gen', Utilities.getUuid(), 21600);
  if (hit) cachePut_('rcpt_v1', JSON.stringify(JSON.parse(hit).concat(moves.map(rcptRow_))), 3600);
}

// ฟังก์ชันที่ตั้งใจให้รันจากตัวแก้ไข Apps Script เท่านั้น (กันคนนอกเรียกผ่านหน้าเว็บ)

function ownerOnly_() {
  const a = Session.getActiveUser().getEmail(), e = Session.getEffectiveUser().getEmail();
  if (!a || a !== e) throw new Error('ฟังก์ชันนี้รันได้จากตัวแก้ไข Apps Script เท่านั้น');
}

// ================================================================ 5) LINE Messaging API (token/group อยู่ใน Script Properties เท่านั้น)
function lineReady_() { return !!(prop_('LINE_TOKEN') && prop_('LINE_GROUP_ID')); }

function sendLine_(text) {
  const token = prop_('LINE_TOKEN'), to = prop_('LINE_GROUP_ID');
  if (!token || !to || !text) return false;
  try {
    const r = UrlFetchApp.fetch('https://api.line.me/v2/bot/message/push', {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ to: to, messages: [{ type: 'text', text: String(text).slice(0, 4900) }] }),
    });
    return r.getResponseCode() === 200;
  } catch (e) {
    return false;
  }
}

function requestMsgFromSheet_(req) {
  const lines = readTable_('lines').filter((l) => l.reqId === req.id);
  return formatRequestMsg_(req, lines, [], APP);
}

// ================================================================ 6) admin login / สิทธิ์ (PIN 6 หลัก ไม่ต้องใส่ชื่อ)
// PIN hash = HMAC-SHA256(salt + pin, PEPPER) · PEPPER อยู่ใน Script Properties → ชีตหลุดอย่างเดียวเดา PIN ไม่ได้
function pepper_() {
  let v = prop_('PEPPER');
  if (!v) { v = Utilities.getUuid() + Utilities.getUuid(); setProp_('PEPPER', v); }
  return v;
}
function hashPin_(salt, pin) {
  return Utilities.computeHmacSha256Signature(salt + String(pin), pepper_())
    .map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function pinMatch_(a, pin) { return !!(a.hash && hashPin_(a.salt, pin) === a.hash); }

const me_ = (a) => ({ id: a.id, name: a.name, role: a.role, roleName: ROLES[a.role] || a.role, mustChangePin: !!a.mustChange });

function auth_(token, action) {
  const id = token && CacheService.getScriptCache().get('s_' + token);
  const a = id && readTable_('admins').filter((x) => x.id === id)[0];
  if (!a || !a.active) throw new Error('SESSION หมดอายุ กรุณาใส่ PIN ใหม่');
  if (a.mustChange && action) throw new Error('กรุณาเปลี่ยน PIN ก่อนใช้งาน');
  if (action && !can_(a.role, action)) throw new Error('ไม่มีสิทธิ์ทำรายการนี้');
  return a;
}

function adminLogin(pin, device) {
  pin = String(pin || '');
  device = String(device || '').replace(/[^\w-]/g, '').slice(0, 64) || 'x';
  const c = CacheService.getScriptCache(), dk = 'fail_' + device, gk = 'fail_all';
  if (Number(c.get(dk)) >= CFG.MAX_FAIL || Number(c.get(gk)) >= CFG.MAX_FAIL_ALL) throw new Error('ใส่ PIN ผิดหลายครั้ง กรุณารอ ' + CFG.LOCK_SEC / 60 + ' นาทีแล้วลองใหม่');
  const a = /^[0-9]{4,6}$/.test(pin) ? readTable_('admins').filter((x) => x.active && pinMatch_(x, pin))[0] : null;
  if (!a) {
    c.put(dk, String((Number(c.get(dk)) || 0) + 1), CFG.LOCK_SEC);
    c.put(gk, String((Number(c.get(gk)) || 0) + 1), CFG.LOCK_SEC);
    throw new Error('PIN ไม่ถูกต้อง');
  }
  c.remove(dk);
  const token = Utilities.getUuid() + Utilities.getUuid();
  c.put('s_' + token, a.id, CFG.SESSION_TTL);
  a.lastLogin = now_();
  withLock_(() => updateRows_('admins', [a]));
  return { token: token, me: me_(a) };
}

function adminLogout(token) {
  if (token) CacheService.getScriptCache().remove('s_' + token);
  return true;
}

function changePin(token, oldPin, newPin) {
  const a = auth_(token);
  if (!pinMatch_(a, oldPin)) throw new Error('PIN เดิมไม่ถูกต้อง');
  if (!validPin_(newPin)) throw new Error('PIN ใหม่ต้องเป็นตัวเลข 6 หลัก');
  if (String(newPin) === String(oldPin)) throw new Error('PIN ใหม่ต้องไม่ซ้ำ PIN เดิม');
  return withLock_(() => {
    const all = readTable_('admins');
    if (all.some((x) => x.id !== a.id && x.active && pinMatch_(x, newPin))) throw new Error('PIN นี้ใช้ไม่ได้ กรุณาเลือก PIN อื่น');
    const cur = all.filter((x) => x.id === a.id)[0];
    cur.salt = Utilities.getUuid(); cur.hash = hashPin_(cur.salt, newPin); cur.mustChange = false;
    updateRows_('admins', [cur]);
    log_(cur.name, 'เปลี่ยน PIN', cur.id, null);
    return { me: me_(cur) };
  });
}

// ================================================================ 7) หน้าเบิก (ไม่ต้อง login แต่ต้องมีรหัสจุดเบิกจาก QR)
function checkSite_(site) {
  const want = prop_('SITE_CODE');
  if (!want || String(site || '').trim().toUpperCase() !== want) throw new Error('รหัสจุดเบิกไม่ถูกต้อง กรุณาสแกน QR Code ที่จุดเบิกอีกครั้ง');
}

function clientApp_() {
  return { name: APP.NAME, short: APP.SHORT, prefix: APP.PREFIX, icon: APP.ICON, itemNoun: APP.ITEM_NOUN, reasonLabel: APP.REASON_LABEL,
    reasonRequired: APP.REASON_REQUIRED, askDept: APP.ASK_DEPT, askAck: APP.ASK_ACK, ackLabel: APP.ACK_LABEL, maxLines: APP.MAX_LINES,
    expiryWarnDays: APP.EXPIRY_WARN_DAYS, roles: ROLES, empTypes: CFG.EMP_TYPES, site: APP.REPORT.SITE, orderTitle: APP.REPORT.ORDER_TITLE,
    locNoun: APP.LOC_NOUN, lineMode: APP.LINE_MODE, dailyHour: APP.DAILY_HOUR,
    itemWord: APP.ITEM_WORD || '', units: APP.UNITS || [] };
}

// ลำดับว่าง = ไว้ท้ายสุด
const sortKey_ = (o) => (o.sort === '' || o.sort == null ? 1e9 : num_(o.sort));
const bySort_ = (a, b) => (sortKey_(a) - sortKey_(b)) || String(a.name || a.short || a.id).localeCompare(String(b.name || b.short || b.id), 'th');

function catalog_() {
  const hit = cacheGet_('cat_v1');
  if (hit) return JSON.parse(hit);
  const sub = subStock_(readTable_('locStock'));
  const out = {
    app: clientApp_(),
    // หน้าเบิกเห็นเฉพาะของในตู้หลัก (ตู้ย่อยไม่มีการสแกนเบิก)
    items: withLots_(readTable_('items').filter((i) => i.active), receiptMoves_()).sort(bySort_)
      .map((i) => ({ id: i.id, code: i.code, name: i.name, detail: i.detail, groupId: i.groupId, unit: i.unit, stock: num_(i.stock) - (sub[i.id] || 0), min: i.min, maxPer: i.maxPer, exp: i.exp, image: i.image })),
    groups: readTable_('groups').filter((g) => g.active).sort(bySort_).map((g) => ({ id: g.id, name: g.name, icon: g.icon })),
    reasons: readTable_('reasons').filter((r) => r.active).sort(bySort_).map((r) => ({ id: r.id, name: r.name, needNote: r.needNote })),
    employees: readTable_('employees').filter((e) => e.active)
      .map((e) => ({ id: e.id, name: fullName_(e), nick: e.nick, deptId: e.deptId, type: e.type }))
      .sort((a, b) => (a.type === 'จุดกลาง') - (b.type === 'จุดกลาง') || nameKey_(a.name).localeCompare(nameKey_(b.name), 'th')),
    depts: readTable_('depts').filter((d) => d.active).sort(bySort_).map((d) => ({ id: d.id, name: d.short, full: d.full })),
    updated: now_(),
  };
  cachePut_('cat_v1', JSON.stringify(out));
  return out;
}

function getCatalog(site) {
  checkSite_(site);
  return catalog_();
}

function submitRequest(site, input) {
  checkSite_(site);
  input = input || {};
  const c = CacheService.getScriptCache();
  const cid = String(input.clientId || '').replace(/[^\w-]/g, '').slice(0, 64);
  if (cid) { const prev = c.get('sub_' + cid); if (prev) return JSON.parse(prev); }   // กดส่งซ้ำ/เน็ตหลุดแล้วส่งใหม่ → ได้ผลเดิม ไม่ตัดซ้ำ
  const device = String(input.device || '').replace(/[^\w-]/g, '').slice(0, 64);
  const rk = 'rate_' + (device || 'x');
  if (Number(c.get(rk)) >= CFG.RATE_MAX) throw new Error('ส่งใบเบิกถี่เกินไป กรุณารอสักครู่แล้วลองใหม่');

  const res = withLock_(() => {
    const ctx = { items: readTable_('items'), employees: readTable_('employees'), reasons: readTable_('reasons'), depts: readTable_('depts') };
    const v = validateRequest_(input, ctx, APP);
    checkMain_(v.lines, subStock_(readTable_('locStock')));
    const plan = planIssue_(v.lines, reorderSub_());
    const mloc = mainLoc_().id;
    const at = now_(), date = at.slice(0, 10);
    const id = nextRequestId_(date.slice(2, 4) + date.slice(5, 7));
    const req = {
      id: id, at: at, empId: v.emp.id, empName: fullName_(v.emp), deptId: v.dept ? v.dept.id : '', deptName: v.dept ? v.dept.short : '',
      reasonId: v.reason ? v.reason.id : '', reasonName: v.reason ? v.reason.name : '', note: v.note, ack: v.ack,
      lineCount: plan.changes.length, totalQty: plan.changes.reduce((s, x) => s + x.qty, 0), status: CFG.STATUS_OK,
      channel: CFG.CHANNEL_APP, device: device, lineSent: false,
    };
    const lines = plan.changes.map((x, i) => ({ id: id + '-' + (i + 1), reqId: id, date: date, empId: req.empId, deptId: req.deptId, reasonId: req.reasonId,
      itemId: x.item.id, itemName: x.item.name, unit: x.item.unit, qty: x.qty, status: CFG.STATUS_OK, after: x.after }));
    const mvIds = nextMoveIds_(plan.changes.length);
    const moves = plan.changes.map((x, i) => ({ id: mvIds[i], at: at, itemId: x.item.id, type: 'เบิก', qty: -x.qty, before: x.before, after: x.after, ref: id, by: CFG.CHANNEL_APP, loc: mloc }));
    appendRows_('requests', [req]);
    appendRows_('lines', lines);
    appendRows_('moves', moves);
    plan.changes.forEach((x) => { x.item.stock = x.after; x.item.updatedAt = at; });
    updateRows_('items', plan.changes.map((x) => x.item));
    saved_();
    return { req: req, lines: lines, low: plan.low };
  });
  c.put(rk, String((Number(c.get(rk)) || 0) + 1), CFG.RATE_SEC);

  // โหมดสรุปรายวัน: ไม่ส่งตอนนี้ — cronDaily รวมส่งข้อความเดียวตอน DAILY_HOUR:00
  const sent = APP.LINE_MODE === 'instant' ? sendLine_(formatRequestMsg_(res.req, res.lines, res.low, APP)) : 'daily';
  if (sent === true) setCell_('requests', res.req._row, 'lineSent', true);
  const out = { id: res.req.id, at: res.req.at, empName: res.req.empName, lines: res.lines.map((l) => ({ name: l.itemName, qty: l.qty, unit: l.unit })), lineSent: sent };
  if (cid) c.put('sub_' + cid, JSON.stringify(out), 900);
  return out;
}

// ================================================================ 8) admin
function getAdminData(token) { return adminData_(auth_(token, 'getAdminData')); }
// ข้อมูลทั้งหน้าผู้ดูแล · ฟังก์ชันบันทึกเรียกหลังปล่อยคิวแล้ว (a = ผู้ดูแลที่ผ่าน auth_) แท็บที่ไม่ได้แก้ใช้ข้อมูลที่อ่านไว้
function adminData_(a) {
  return {
    me: me_(a), app: clientApp_(),
    can: Object.keys(PERMS).reduce((o, k) => { o[k] = can_(a.role, k); return o; }, {}),
    items: withLots_(readTable_('items'), receiptMoves_()).sort(bySort_).map(strip_),
    groups: readTable_('groups').slice().sort(bySort_).map(strip_),
    reasons: readTable_('reasons').slice().sort(bySort_).map(strip_),
    depts: readTable_('depts').slice().sort(bySort_).map(strip_),
    employees: readTable_('employees').map((e) => Object.assign(strip_(e), { name: fullName_(e) })),
    orders: ordersView_(),
    locations: readTable_('locations').slice().sort((x, y) => (y.main - x.main) || bySort_(x, y)).map(strip_),
    locStock: readTable_('locStock').map(strip_),
    today: today_(), updated: now_(),
  };
}
function strip_(o) { const x = Object.assign({}, o); delete x._row; return x; }

// ใบสั่งที่ยังไม่ปิดทั้งหมด + ใบที่ปิดแล้ว 30 ใบล่าสุด (ใหม่สุดก่อน) พร้อมรายการ
function ordersView_() {
  const all = readTable_('orders').slice().reverse();
  const show = all.filter(orderOpen_).concat(all.filter((o) => !orderOpen_(o)).slice(0, 30));
  const want = {};
  show.forEach((o) => { want[o.id] = []; });
  readTable_('orderLines').forEach((l) => { if (want[l.orderId]) want[l.orderId].push(strip_(l)); });
  return show.map((o) => Object.assign(strip_(o), { lines: want[o.id] }));
}

function getDashData(token) {
  auth_(token, 'getDashData');
  const hit = cacheGet_('dash_v2');
  if (hit) return JSON.parse(hit);
  const items = {};
  readTable_('items').forEach((i) => { items[i.id] = { name: i.name, unit: i.unit, groupId: i.groupId }; });
  const central = {};
  readTable_('employees').forEach((e) => { if (e.type === 'จุดกลาง') central[e.id] = true; });
  const out = {
    reqs: readTable_('requests').map((r) => [r.id, r.at, r.empId, r.empName, r.deptId, r.deptName, r.reasonId, r.reasonName, r.note, r.status, r.channel, r.lineCount, r.totalQty, r.cancelReason]),
    lines: readTable_('lines').map((l) => [l.reqId, l.itemId, num_(l.qty)]),
    // เฉพาะความเคลื่อนไหวที่ใช้สรุปแยกตู้ [วันที่, รายการ, ประเภท, จำนวน, จุดเก็บ]
    moves: readTable_('moves').filter((m) => m.type === 'ใช้จากตู้' || m.type === 'โอนเข้า' || m.type === 'รับเข้า')
      .map((m) => [String(m.at).slice(0, 10), m.itemId, m.type, num_(m.qty), m.loc || '']),
    items: items, central: central, updated: now_(),
  };
  cachePut_('dash_v2', JSON.stringify(out));
  return out;
}

// สรุปรายปี (แท็บ "สรุปรายปี") · year = ค.ศ. ว่าง = ปีนี้ → {years:[ค.ศ. ใหม่→เก่า], year, rows}
function getYearData(token, year) {
  auth_(token, 'getYearData');
  const cur = today_(), y = /^\d{4}$/.test(String(year || '')) ? String(year) : cur.slice(0, 4);
  const key = 'year_v1_' + y, hit = cacheGet_(key);
  if (hit) return JSON.parse(hit);
  const moves = readTable_('moves'), ys = {};
  ys[cur.slice(0, 4)] = true;
  moves.forEach((m) => { if (m.type !== CFG.HISTORY_MOVE && /^\d{4}/.test(String(m.at))) ys[String(m.at).slice(0, 4)] = true; });
  const last = y < cur.slice(0, 4) ? 12 : y > cur.slice(0, 4) ? 0 : Number(cur.slice(5, 7));
  const out = { years: Object.keys(ys).sort().reverse(), year: y, last: last,
    rows: yearMoves_(readTable_('items').slice().sort(bySort_), moves, y, last), updated: now_() };
  cachePut_(key, JSON.stringify(out));
  return out;
}

// ตรวจค่าจากฟอร์มตามสเปก [key, label, type, required]
function readFields_(input, fields, ctx) {
  const out = {};
  fields.forEach((f) => {
    const [key, label, type, req] = f;
    let v = input[key];
    if (type === 'bool') { out[key] = v === true || v === 'true' || v === 'on'; return; }
    v = cleanText_(v, type === 'text' && key === 'keywords' ? 500 : 200);
    if (v === '') { if (req) throw new Error('กรุณากรอก ' + label); out[key] = ''; return; }
    if (type === 'int' || type === 'num') {
      const n = Number(v.replace(/,/g, ''));
      if (!isFinite(n) || n < 0 || (type === 'int' && Math.floor(n) !== n)) throw new Error(label + ' ต้องเป็นตัวเลข ' + (type === 'int' ? 'จำนวนเต็ม' : '') + 'ไม่ติดลบ');
      out[key] = n;
    } else if (type === 'date') {
      if (!isDate_(v)) throw new Error(label + ' ต้องเป็นวันที่');
      out[key] = v;
    } else if (type === 'dept') {
      if (!ctx.depts.some((d) => d.id === v)) throw new Error('ไม่พบหน่วยงานที่เลือก');
      out[key] = v;
    } else if (type === 'group') {
      if (!ctx.groups.some((g) => g.id === v)) throw new Error('ไม่พบกลุ่มที่เลือก');
      out[key] = v;
    } else if (type === 'emptype') {
      if (CFG.EMP_TYPES.indexOf(v) < 0) throw new Error(label + ' ต้องเลือกจากรายการ');
      out[key] = v;
    } else if (type === 'url') {
      if (!/^https:\/\/[^\s"'<>]+$/.test(v)) throw new Error(label + ' ต้องเป็นลิงก์ https://');
      out[key] = v;
    } else out[key] = v;
  });
  return out;
}

const ITEM_FIELDS = [['code', 'รหัสตู้/ป้าย', 'text'], ['name', 'ชื่อรายการ', 'text', true], ['detail', 'รายละเอียด/รุ่น', 'text'], ['groupId', 'กลุ่ม', 'group', true],
  ['unit', 'หน่วยนับ', 'text', true], ['min', 'จุดสั่งซื้อ', 'int'], ['reorder', 'จำนวนสั่งเติมแนะนำ', 'int'], ['maxPer', 'เบิกได้สูงสุดต่อครั้ง', 'int'],
  ['exp', 'วันหมดอายุยอดเดิม', 'date'], ['location', 'ตำแหน่งจัดเก็บ', 'text'], ['image', 'รูปภาพ', 'url'], ['sort', 'ลำดับแสดง', 'int'], ['active', 'ใช้งานอยู่', 'bool'], ['note', 'หมายเหตุ', 'text']];

// เพิ่ม/แก้รายการ (ยอดคงเหลือแก้ที่นี่ไม่ได้ — ใช้รับเข้า/ปรับสต็อก) · รายการใหม่ใส่ opening = ยอดยกมาได้
function saveItem(token, input) {
  const a = auth_(token, 'saveItem');
  input = input || {};
  withLock_(() => {
    const items = readTable_('items');
    const v = readFields_(input, ITEM_FIELDS, { groups: readTable_('groups') });
    const id = String(input.id || '');
    const dup = items.filter((i) => i.id !== id && i.name === v.name && i.detail === v.detail)[0];
    if (dup) throw new Error('มีรายการชื่อนี้แล้ว (' + dup.id + ')');
    const at = now_();
    if (id) {
      const cur = items.filter((i) => i.id === id)[0];
      if (!cur) throw new Error('ไม่พบรายการ ' + id);
      Object.assign(cur, v, { updatedAt: at });
      updateRows_('items', [cur]);
      log_(a.name, 'แก้รายการ', id, v);
    } else {
      const opening = input.opening === '' || input.opening == null ? 0 : Number(input.opening);
      if (!(opening >= 0) || Math.floor(opening) !== opening) throw new Error('ยอดยกมาต้องเป็นจำนวนเต็มไม่ติดลบ');
      const rec = Object.assign({ id: nextSeq_(APP.PREFIX + '-', items.map((i) => i.id), 3), stock: opening, createdAt: at, updatedAt: at }, v);
      if (input.active === undefined) rec.active = true;
      appendRows_('items', [rec]);
      if (opening > 0) appendRows_('moves', [{ id: nextMoveIds_(1)[0], at: at, itemId: rec.id, type: 'ยอดยกมา', qty: opening, before: 0, after: opening, ref: '', by: a.name }]);
      log_(a.name, 'เพิ่มรายการ', rec.id, v);
    }
    saved_();
  });
  return adminData_(a);
}

// อัปโหลดรูปรายการขึ้น Google Drive (โฟลเดอร์ของบัญชีเจ้าของสคริปต์) แชร์แบบ "ทุกคนที่มีลิงก์ดูได้" → คืนลิงก์รูปย่อ
// input = { data: 'data:image/jpeg;base64,…' } หน้าเว็บย่อรูปก่อนส่ง (≤ ~140 KB)
function uploadImage(token, input) {
  const a = auth_(token, 'uploadImage');
  const m = String((input || {}).data || '').match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) throw new Error('ไฟล์รูปไม่ถูกต้อง');
  const bytes = Utilities.base64Decode(m[2]);
  if (bytes.length > 160000) throw new Error('รูปใหญ่เกินไป');
  const file = imageFolder_().createFile(Utilities.newBlob(bytes, 'image/' + m[1], 'item-' + now_().replace(/\D/g, '') + '.' + (m[1] === 'jpeg' ? 'jpg' : m[1])));
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {
    file.setTrashed(true);
    throw new Error('แชร์รูปแบบ "ทุกคนที่มีลิงก์" ไม่ได้ (บัญชี Google นี้อาจถูกองค์กรจำกัดการแชร์)');
  }
  log_(a.name, 'อัปโหลดรูป', file.getId(), '');
  return { url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w600' };
}
function imageFolder_() {
  const p = PropertiesService.getScriptProperties(), id = p.getProperty('IMAGE_FOLDER_ID');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) { /* โฟลเดอร์ถูกลบ → สร้างใหม่ */ } }
  const f = DriveApp.createFolder('รูป' + (APP.ITEM_WORD || 'รายการ') + ' — ' + APP.NAME);
  p.setProperty('IMAGE_FOLDER_ID', f.getId());
  return f;
}
// รันครั้งเดียวจากตัวแก้ไข เพื่อให้สิทธิ์ Google Drive และสร้างโฟลเดอร์รูป
function setupImageFolder() {
  ownerOnly_();
  const url = imageFolder_().getUrl();
  Logger.log('โฟลเดอร์รูป: ' + url);
  return url;
}

// ลบรายการ: ยังไม่เคยใช้ (มีแค่ยอดยกมา) → ลบแถวจริง · มีประวัติแล้ว → ซ่อน (active=false) เพราะรายงานย้อนหลังอ้างรหัสนี้
// และถ้าลบแถวจริง รหัสจะถูกออกซ้ำให้รายการใหม่ (nextSeq_)
// opts.preview → { mode, name, unit, stock } ให้หน้าเว็บถามยืนยันก่อน · ลบจริงต้องส่ง opts.mode ที่ผู้ใช้ยืนยันแล้ว
function deleteItem(token, itemId, opts) {
  const a = auth_(token, 'deleteItem');
  const id = String(itemId || '');
  opts = opts || {};
  const plan = () => {
    const it = readTable_('items').filter((i) => i.id === id)[0];
    if (!it) throw new Error('ไม่พบรายการ ' + id);
    const open = {}, used = readTable_('orderLines').filter((l) => l.itemId === id);
    readTable_('orders').filter(orderOpen_).forEach((o) => { open[o.id] = true; });
    const po = used.filter((l) => open[l.orderId])[0];
    if (po) throw new Error(it.name + ' อยู่ในใบสั่ง ' + po.orderId + ' ที่ยังไม่ปิด รับของหรือปิดใบสั่งก่อนลบ');
    const history = used.length > 0 || readTable_('moves').some((m) => m.itemId === id && m.type !== 'ยอดยกมา') || readTable_('lines').some((l) => l.itemId === id);
    if (history && num_(it.stock) !== 0) throw new Error(it.name + ' ยังเหลือ ' + num_(it.stock) + ' ' + it.unit + ' ปรับยอดหรือตรวจนับทุกตู้ให้เป็น 0 ก่อนลบ');
    if (history && it.active === false) throw new Error(it.name + ' ถูกซ่อนอยู่แล้ว และมีประวัติการใช้งาน จึงลบถาวรไม่ได้');
    return { it: it, mode: history ? 'hide' : 'delete' };
  };
  if (opts.preview) { const p = plan(); return { mode: p.mode, name: p.it.name, unit: p.it.unit, stock: num_(p.it.stock) }; }
  const mode = withLock_(() => {
    const p = plan(), it = p.it, at = now_();
    if (opts.mode !== p.mode) throw new Error('ข้อมูลของรายการนี้เพิ่งเปลี่ยน กรุณากดลบใหม่อีกครั้ง');
    if (p.mode === 'delete') {   // ลบตัวรายการท้ายสุด: ถ้าสะดุดกลางทาง รหัสยังไม่ว่างให้ออกซ้ำ
      deleteWhere_('moves', (m) => m.itemId === id);
      deleteWhere_('locStock', (r) => r.itemId === id);
      deleteWhere_('items', (i) => i.id === id);
    } else {
      updateRows_('locStock', readTable_('locStock').filter((r) => r.itemId === id && r.active !== false).map((r) => Object.assign(r, { active: false, updatedAt: at })));
      updateRows_('items', [Object.assign(it, { active: false, updatedAt: at })]);
    }
    log_(a.name, p.mode === 'delete' ? 'ลบรายการถาวร' : 'ซ่อนรายการ', id, { name: it.name, detail: it.detail, unit: it.unit, stock: num_(it.stock) });
    saved_();
    return p.mode;
  });
  return { mode: mode, data: adminData_(a) };
}

function saveMaster(token, table, input) {
  const a = auth_(token, 'saveMaster');
  const spec = MASTER[table];
  if (!spec) throw new Error('ไม่รู้จักตาราง');
  input = input || {};
  withLock_(() => {
    const rows = readTable_(table);
    const v = readFields_(input, spec.fields, { depts: readTable_('depts') });
    const id = String(input.id || '');
    const keyOf = (o) => (spec.unique === 'fullName' ? nameKey_(fullName_(o)) : String(o[spec.unique]).toLowerCase());
    const dup = rows.filter((r) => r.id !== id && keyOf(r) === keyOf(v))[0];
    if (dup) throw new Error('มีข้อมูลนี้แล้ว (' + dup.id + ')');
    const at = now_();
    if (id) {
      const cur = rows.filter((r) => r.id === id)[0];
      if (!cur) throw new Error('ไม่พบข้อมูล ' + id);
      if (table === 'locations' && cur.active !== false && v.active === false) {
        if (cur.main) throw new Error('ปิดตู้หลักไม่ได้');
        const left = readTable_('locStock').filter((r) => r.locId === id && num_(r.stock) > 0);
        if (left.length) throw new Error('ยังมียาเหลือในตู้นี้ ' + left.length + ' รายการ ตรวจนับเป็น 0 ก่อนปิดตู้');
      }
      Object.assign(cur, v, table === 'employees' ? { updatedAt: at } : {});
      updateRows_(table, [cur]);
      log_(a.name, 'แก้' + T[table].sheet, id, v);
    } else {
      const rec = Object.assign({ id: nextSeq_(spec.idPrefix(), rows.map((r) => r.id), spec.width) }, v);
      if (table === 'employees') Object.assign(rec, { source: 'admin', createdAt: at, updatedAt: at });
      if (input.active === undefined) rec.active = true;
      if (table === 'locations') rec.main = false;
      appendRows_(table, [rec]);
      log_(a.name, 'เพิ่ม' + T[table].sheet, rec.id, v);
    }
    saved_();
  });
  return adminData_(a);
}

// วางรายชื่อจาก Excel/ชีต: 1 บรรทัด = "ชื่อ นามสกุล" [แท็บหรือ , ] "หน่วยงาน (ชื่อย่อ)"
function parseEmployeeLines_(text) {
  const rows = String(text || '').split(/\r?\n/).map((l) => l.split(/\t|,/).map((x) => cleanText_(x, 120)))
    .filter((p) => p[0]).map((p) => ({ name: p[0], dept: p[1] || '' }));
  // แถวหัวตารางจาก Excel/CSV เช่น "ชื่อ นามสกุล, หน่วยงาน" → ไม่ใช่พนักงาน
  if (rows.length && /^(ชื่อ|name)/i.test(rows[0].name) && (!rows[0].dept || /หน่วย|แผนก|ฝ่าย|สังกัด|dep/i.test(rows[0].dept))) rows.shift();
  return rows;
}

// หน่วยงานจากไฟล์: "ปตท.(คท.วบ.)" / "ปตท. (คท.วบ.)" → ชื่อย่อ "คท.วบ." ชื่อเต็ม "ปตท. (คท.วบ.)" · "BSA" → ชื่อย่อ "BSA"
function parseDept_(raw) {
  const full = cleanText_(raw, 80).replace(/\s*\(\s*/, ' (').replace(/\s*\)\s*$/, ')');
  if (!full) return null;
  const m = full.match(/^(.*\S)\s\(([^()]+)\)$/);
  return m ? { short: m[2].trim(), full: full } : { short: full, full: '' };
}
const deptKey_ = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();

// วางรายชื่อ (ชื่อ, หน่วยงาน) · opts.preview = ตรวจอย่างเดียวไม่บันทึก · opts.deactivateMissing = ปิดใช้งานพนักงานที่ไม่อยู่ในรายชื่อ
// ชื่อที่มีอยู่แล้ว → อัปเดตหน่วยงาน (และเปิดใช้งานถ้าเคยปิด) · หน่วยงานที่ยังไม่มี → สร้างให้
function bulkEmployees(token, text, opts) {
  const a = auth_(token, 'bulkEmployees');
  opts = opts || {};
  const rows = parseEmployeeLines_(text);
  if (!rows.length) throw new Error('ไม่พบรายชื่อ');
  if (rows.length > 500) throw new Error('วางได้ครั้งละไม่เกิน 500 ชื่อ');
  const plan = () => {
    const emps = readTable_('employees'), depts = readTable_('depts');
    const byKey = {};
    emps.forEach((e) => { const k = nameKey_(fullName_(e)); if (k && !byKey[k]) byKey[k] = e; });
    const at = now_(), seen = {}, newDepts = [], add = [], moved = [], revived = [], same = [], dup = [];
    let ids = emps.map((e) => e.id), dids = depts.map((d) => d.id);
    const findDept = (p) => depts.concat(newDepts).filter((d) => deptKey_(d.short) === deptKey_(p.short) || (p.full && (deptKey_(d.full) === deptKey_(p.full) || deptKey_(d.short) === deptKey_(p.full))))[0];
    rows.forEach((r) => {
      const k = nameKey_(r.name);
      if (!k) return;
      if (seen[k]) { dup.push(r.name); return; }
      seen[k] = true;
      const p = parseDept_(r.dept);
      let d = p ? findDept(p) : null;
      if (p && !d) {
        d = { id: nextSeq_('DEP-', dids, 2), short: safeCell_(p.short), full: safeCell_(p.full), sort: depts.length + newDepts.length + 1, active: true };
        dids = dids.concat([d.id]);
        newDepts.push(d);
      }
      const e = byKey[k];
      if (!e) {
        const n = splitThaiName_(r.name), id = nextSeq_('EMP-', ids, 4);
        ids = ids.concat([id]);
        add.push({ id: id, prefix: n.prefix, first: safeCell_(n.first), last: safeCell_(n.last), nick: '', deptId: d ? d.id : '', type: 'พนักงาน', active: true, source: 'admin', createdAt: at, updatedAt: at });
      } else if (d && e.deptId !== d.id) {
        moved.push(Object.assign(e, { deptId: d.id, active: true, updatedAt: at }));
      } else if (e.active === false) {
        revived.push(Object.assign(e, { active: true, updatedAt: at }));
      } else same.push(e);
    });
    // คนที่ใช้งานอยู่แต่ไม่อยู่ในรายชื่อ (ไม่นับ "จุดกลาง" เช่น ประจำตู้ยา)
    const missing = emps.filter((e) => e.active !== false && e.type === 'พนักงาน' && !seen[nameKey_(fullName_(e))]);
    return { add, moved, revived, same, dup, newDepts, missing, at };
  };
  const sum = (x) => ({ added: x.add.length, moved: x.moved.length, revived: x.revived.length, same: x.same.length, dup: x.dup,
    newDepts: x.newDepts.map((d) => d.short), missing: x.missing.map((e) => fullName_(e)).sort((p, q) => p.localeCompare(q, 'th')) });
  if (opts.preview) return Object.assign({ preview: true }, sum(plan()));
  const out = withLock_(() => {
    const x = plan(), off = opts.deactivateMissing ? x.missing.map((e) => Object.assign(e, { active: false, updatedAt: x.at })) : [];
    appendRows_('depts', x.newDepts);
    appendRows_('employees', x.add);
    updateRows_('employees', x.moved.concat(x.revived, off));
    log_(a.name, 'วางรายชื่อพนักงาน', '', { added: x.add.length, moved: x.moved.length, revived: x.revived.length, deactivated: off.length, newDepts: x.newDepts.length });
    saved_();
    return Object.assign(sum(x), { deactivated: off.length });
  });
  return Object.assign(out, { data: adminData_(a) });
}

// รับของเข้า: input = { date, supplier, docNo, note, orderId?, lines:[{itemId, qty, exp}] }
// มี orderId = รับของตามใบสั่ง → บันทึกยอดรับในใบสั่ง และเปลี่ยนสถานะเป็นรับบางส่วน/รับครบ
function receiveStock(token, input) {
  const a = auth_(token, 'receiveStock');
  input = input || {};
  const date = String(input.date || '');
  if (!isDate_(date)) throw new Error('กรุณาใส่วันที่รับ');
  const lines = (Array.isArray(input.lines) ? input.lines : []).filter((l) => l && l.itemId);
  if (!lines.length) throw new Error('กรุณาเพิ่มรายการที่รับเข้าอย่างน้อย 1 รายการ');
  const out = withLock_(() => {
    const items = readTable_('items');
    const at = now_();
    const orderId = String(input.orderId || '');
    const order = orderId ? readTable_('orders').filter((o) => o.id === orderId)[0] : null;
    if (orderId && !order) throw new Error('ไม่พบใบสั่ง ' + orderId);
    if (order && !orderOpen_(order)) throw new Error('ใบสั่ง ' + orderId + ' ' + order.status + ' แล้ว รับเข้าเพิ่มไม่ได้');
    const oLines = order ? readTable_('orderLines').filter((l) => l.orderId === orderId) : [];
    const yymm = date.slice(2, 4) + date.slice(5, 7);
    const pre = APP.PREFIX + '-RC-' + yymm + '-';
    const rcId = pre + String(counter_('rc_' + yymm, () => maxSeq_(readTable_('receipts').map((r) => r.id), pre))).padStart(3, '0');
    const touched = {}, moves = [];
    lines.forEach((l) => {
      const q = Number(l.qty);
      if (!(q > 0) || Math.floor(q) !== q) throw new Error('จำนวนรับเข้าต้องเป็นจำนวนเต็มมากกว่า 0');
      if (l.exp && !isDate_(l.exp)) throw new Error('วันหมดอายุไม่ถูกต้อง');
      const it = items.filter((i) => i.id === String(l.itemId))[0];
      if (!it) throw new Error('ไม่พบรายการ ' + l.itemId);
      if (order) {
        const ol = oLines.filter((x) => x.itemId === it.id)[0];
        if (!ol) throw new Error(it.name + ' ไม่อยู่ในใบสั่ง ' + orderId);
        ol.received = num_(ol.received) + q;
      }
      const before = num_(it.stock);
      it.stock = before + q; it.updatedAt = at;
      touched[it.id] = it;
      moves.push({ at: at, itemId: it.id, type: 'รับเข้า', qty: q, before: before, after: it.stock, ref: rcId, exp: l.exp || '', by: a.name, loc: mainLoc_().id });
    });
    const ids = nextMoveIds_(moves.length);
    moves.forEach((m, i) => { m.id = ids[i]; });
    appendRows_('receipts', [{ id: rcId, date: date, by: a.name, supplier: cleanText_(input.supplier, 100) || (order ? order.supplier : ''), docNo: cleanText_(input.docNo, 60), note: cleanText_(input.note, 300), createdAt: at, orderId: orderId }]);
    appendRows_('moves', moves);
    updateRows_('items', Object.keys(touched).map((k) => touched[k]));
    if (order) {
      updateRows_('orderLines', oLines);
      order.status = orderStatus_(oLines);
      if (order.status === CFG.ORDER_DONE) order.receivedAt = at;
      updateRows_('orders', [order]);
    }
    log_(a.name, 'รับเข้า', rcId, { lines: lines.length, orderId: orderId });
    addReceipts_(moves);
    saved_();
    return { id: rcId, orderStatus: order ? order.status : '' };
  });
  return Object.assign(out, { data: adminData_(a) });
}

// สร้างใบสั่ง: input = { supplier, note, lines:[{itemId, qty}] } → ใบสั่งสถานะ "รอรับของ"
function saveOrder(token, input) {
  const a = auth_(token, 'saveOrder');
  input = input || {};
  const out = withLock_(() => {
    const lines = planOrder_(input.lines, readTable_('items'), reorderSub_());
    const date = today_(), at = now_(), yymm = date.slice(2, 4) + date.slice(5, 7);
    const pre = APP.PREFIX + '-PO-' + yymm + '-';
    const id = pre + String(counter_('po_' + yymm, () => maxSeq_(readTable_('orders').map((o) => o.id), pre))).padStart(3, '0');
    lines.forEach((l, i) => { l.id = id + '-' + (i + 1); l.orderId = id; });
    const order = { id: id, date: date, by: a.name, supplier: cleanText_(input.supplier, 100), note: cleanText_(input.note, 300), lineCount: lines.length,
      totalQty: lines.reduce((s, l) => s + l.qty, 0), status: CFG.ORDER_OPEN, createdAt: at };
    appendRows_('orders', [order]);
    appendRows_('orderLines', lines);
    log_(a.name, 'สร้างใบสั่ง', id, { lines: lines.length });
    saved_();
    return { id: id };
  });
  return Object.assign(out, { data: adminData_(a) });
}

// ปิดใบสั่งที่ไม่ได้รับของ (หรือรับไม่ครบและไม่รอแล้ว) · ไม่แตะสต็อก
function closeOrder(token, orderId, reason) {
  const a = auth_(token, 'closeOrder');
  reason = cleanText_(reason, 200);
  if (!reason) throw new Error('กรุณาระบุเหตุผลที่ปิดใบสั่ง');
  withLock_(() => {
    const o = readTable_('orders').filter((x) => x.id === String(orderId || ''))[0];
    if (!o) throw new Error('ไม่พบใบสั่ง ' + orderId);
    if (!orderOpen_(o)) throw new Error('ใบสั่งนี้' + o.status + 'แล้ว');
    Object.assign(o, { status: o.status === CFG.ORDER_PART ? CFG.ORDER_CLOSED : CFG.ORDER_CANCEL, closeBy: a.name, closeReason: reason });
    updateRows_('orders', [o]);
    log_(a.name, 'ปิดใบสั่ง', o.id, { status: o.status, reason: reason });
    saved_();
  });
  return adminData_(a);
}

// ปรับยอดตู้หลัก: input = { itemId, count (ยอดในตู้หลักที่นับได้จริง), reason } · ตู้ย่อยใช้ countStock
function adjustStock(token, input) {
  const a = auth_(token, 'adjustStock');
  input = input || {};
  const count = Number(input.count);
  if (!(count >= 0) || Math.floor(count) !== count) throw new Error('ยอดที่นับได้ต้องเป็นจำนวนเต็มไม่ติดลบ');
  const reason = cleanText_(input.reason, 200);
  if (!reason) throw new Error('กรุณาระบุเหตุผลการปรับสต็อก');
  withLock_(() => {
    const it = readTable_('items').filter((i) => i.id === String(input.itemId || ''))[0];
    if (!it) throw new Error('ไม่พบรายการ');
    const sub = subStock_(readTable_('locStock'))[it.id] || 0;
    const before = num_(it.stock) - sub, diff = count - before;
    if (!diff) throw new Error('ยอดเท่าเดิม ไม่ต้องปรับ');
    const at = now_();
    appendRows_('moves', [{ id: nextMoveIds_(1)[0], at: at, itemId: it.id, type: diff > 0 ? 'ปรับเพิ่ม' : 'ปรับลด', qty: diff, before: before, after: count, ref: '', reason: reason, by: a.name, loc: mainLoc_().id }]);
    it.stock = num_(it.stock) + diff; it.updatedAt = at;
    updateRows_('items', [it]);
    log_(a.name, 'ปรับสต็อก (ตู้หลัก)', it.id, { before: before, after: count, reason: reason });
    saved_();
  });
  return adminData_(a);
}

// ยกเลิกใบเบิก → คืนสต็อก (ใบที่นำเข้าจากระบบเก่าไม่เคยตัดสต็อก จึงไม่คืน)
function cancelRequest(token, reqId, reason) {
  const a = auth_(token, 'cancelRequest');
  reason = cleanText_(reason, 200);
  if (!reason) throw new Error('กรุณาระบุเหตุผลการยกเลิก');
  return withLock_(() => {
    const req = readTable_('requests').filter((r) => r.id === String(reqId || ''))[0];
    if (!req) throw new Error('ไม่พบใบเบิก ' + reqId);
    if (req.status !== CFG.STATUS_OK) throw new Error('ใบเบิกนี้ถูกยกเลิกไปแล้ว');
    const at = now_();
    const lines = readTable_('lines').filter((l) => l.reqId === req.id);
    if (req.channel !== CFG.CHANNEL_IMPORT) {
      const items = readTable_('items'), touched = {}, moves = [];
      lines.forEach((l) => {
        const it = items.filter((i) => i.id === l.itemId)[0];
        if (!it) return;
        const before = num_(it.stock);
        it.stock = before + num_(l.qty); it.updatedAt = at;
        touched[it.id] = it;
        moves.push({ at: at, itemId: it.id, type: 'คืนจากยกเลิก', qty: num_(l.qty), before: before, after: it.stock, ref: req.id, reason: reason, by: a.name, loc: mainLoc_().id });
      });
      const ids = nextMoveIds_(moves.length);
      moves.forEach((m, i) => { m.id = ids[i]; });
      appendRows_('moves', moves);
      updateRows_('items', Object.keys(touched).map((k) => touched[k]));
    }
    Object.assign(req, { status: CFG.STATUS_CANCEL, cancelBy: a.name, cancelReason: reason, cancelAt: at });
    updateRows_('requests', [req]);
    lines.forEach((l) => { l.status = CFG.STATUS_CANCEL; });
    updateRows_('lines', lines);
    log_(a.name, 'ยกเลิกใบเบิก', req.id, { reason: reason });
    saved_();
    return true;
  });
}

function listAdmins(token) {
  auth_(token, 'listAdmins');
  return readTable_('admins').map((x) => ({ id: x.id, name: x.name, role: x.role, active: x.active, mustChangePin: x.mustChange, lastLogin: x.lastLogin }));
}

// เพิ่ม/แก้ผู้ดูแล · ใส่ pin = ตั้ง PIN ชั่วคราว (ผู้ดูแลคนนั้นต้องเปลี่ยนตอนเข้าครั้งแรก)
function saveAdmin(token, input) {
  const me = auth_(token, 'saveAdmin');
  input = input || {};
  const name = cleanText_(input.name, 80);
  if (!name) throw new Error('กรุณาใส่ชื่อผู้ดูแล');
  if (!ROLES[input.role]) throw new Error('สิทธิ์ไม่ถูกต้อง');
  const pin = String(input.pin || '');
  if (pin && !validPin_(pin)) throw new Error('PIN ต้องเป็นตัวเลข 6 หลัก');
  return withLock_(() => {
    const all = readTable_('admins');
    const id = String(input.id || '');
    const cur = id ? all.filter((x) => x.id === id)[0] : null;
    if (id && !cur) throw new Error('ไม่พบผู้ดูแล');
    if (!cur && !pin) throw new Error('ผู้ดูแลใหม่ต้องตั้ง PIN ชั่วคราว');
    if (pin && all.some((x) => x.id !== id && x.active && pinMatch_(x, pin))) throw new Error('PIN นี้ใช้ไม่ได้ กรุณาเลือก PIN อื่น');
    const active = input.active !== false;
    const others = all.filter((x) => x.id !== id && x.role === 'admin' && x.active).length;
    if (cur && cur.role === 'admin' && cur.active && (input.role !== 'admin' || !active) && !others) throw new Error('ต้องมีผู้ดูแลระบบที่ใช้งานอยู่อย่างน้อย 1 คน');
    const rec = cur || { id: nextSeq_('ADM-', all.map((x) => x.id), 2) };
    Object.assign(rec, { name: name, role: input.role, active: active });
    if (pin) { rec.salt = Utilities.getUuid(); rec.hash = hashPin_(rec.salt, pin); rec.mustChange = true; }
    if (cur) updateRows_('admins', [rec]); else appendRows_('admins', [rec]);
    log_(me.name, cur ? 'แก้ผู้ดูแล' : 'เพิ่มผู้ดูแล', rec.id, { role: rec.role, active: active, resetPin: !!pin });
    return listAdmins(token);
  });
}

function settings_() {
  return { siteCode: prop_('SITE_CODE') || '', publicUrl: prop_('PUBLIC_URL') || '', lineReady: lineReady_(),
    triggers: ScriptApp.getProjectTriggers().map((t) => t.getHandlerFunction()) };
}
function getSettings(token) { auth_(token, 'getSettings'); return settings_(); }

function setPublicUrl(token, url) {
  const a = auth_(token, 'setPublicUrl');
  url = String(url || '').trim().replace(/\/+$/, '');
  if (url && !/^https:\/\/[a-z0-9.-]+(\/[^\s"'<>]*)?$/i.test(url)) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://');
  setProp_('PUBLIC_URL', url);
  log_(a.name, 'ตั้งลิงก์หน้าเบิก', '', { url: url });
  return settings_();
}

function newSiteCode_() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const u = Utilities.getUuid().replace(/-/g, '');
  for (let i = 0; i < 6; i++) s += abc[parseInt(u.substr(i * 2, 2), 16) % abc.length];
  return s;
}

// เปลี่ยนรหัสจุดเบิก → QR เดิมใช้ไม่ได้ ต้องพิมพ์ QR ใหม่ และทุกเครื่องต้องสแกนใหม่
function rotateSiteCode(token) {
  const a = auth_(token, 'rotateSiteCode');
  setProp_('SITE_CODE', newSiteCode_());
  log_(a.name, 'เปลี่ยนรหัสจุดเบิก', '', null);
  return settings_();
}

function testLine(token) {
  const a = auth_(token, 'testLine');
  if (!lineReady_()) throw new Error('ยังไม่ได้ตั้ง LINE_TOKEN / LINE_GROUP_ID ใน Script Properties');
  if (!sendLine_(APP.EMOJI + ' ทดสอบแจ้งเตือนจาก ' + APP.NAME + ' โดย ' + a.name)) throw new Error('ส่ง LINE ไม่สำเร็จ ตรวจ token และว่าบอทอยู่ในกลุ่มแล้ว');
  return true;
}

// เทียบยอดในชีต "รายการ" กับสมุดความเคลื่อนไหว · fix = true → แก้ยอดให้ตรงสมุด
function checkStock(token, fix) {
  const a = auth_(token, 'checkStock');
  return withLock_(() => {
    const bal = ledgerBalance_(readTable_('moves'));
    const items = readTable_('items');
    const diffs = items.filter((i) => num_(i.stock) !== (bal[i.id] || 0)).map((i) => ({ id: i.id, name: i.name, stock: num_(i.stock), ledger: bal[i.id] || 0 }));
    // ตู้ย่อย: ยอดใน "สต็อกตามจุด" ต้องเท่ากับผลรวมความเคลื่อนไหวที่ระบุจุดนั้น
    const lbal = {}, rows = readTable_('locStock'), lname = {};
    readTable_('moves').forEach((m) => { if (m.loc && m.type !== CFG.HISTORY_MOVE) lbal[m.loc + '|' + m.itemId] = (lbal[m.loc + '|' + m.itemId] || 0) + num_(m.qty); });
    readTable_('locations').forEach((l) => { lname[l.id] = l.short || l.name; });
    const ldiffs = rows.filter((r) => num_(r.stock) !== (lbal[r.locId + '|' + r.itemId] || 0))
      .map((r) => ({ id: r.itemId, loc: r.locId, name: '[' + (lname[r.locId] || r.locId) + '] ' + r.itemName, stock: num_(r.stock), ledger: lbal[r.locId + '|' + r.itemId] || 0, row: r }));
    if (fix && (diffs.length || ldiffs.length)) {
      const at = now_();
      diffs.forEach((d) => { const it = items.filter((i) => i.id === d.id)[0]; it.stock = d.ledger; it.updatedAt = at; });
      updateRows_('items', items.filter((i) => diffs.some((d) => d.id === i.id)));
      ldiffs.forEach((d) => { d.row.stock = d.ledger; d.row.updatedAt = at; });
      updateRows_('locStock', ldiffs.map((d) => d.row));
      log_(a.name, 'แก้ยอดตามสมุดความเคลื่อนไหว', '', diffs.concat(ldiffs.map((d) => ({ id: d.id, loc: d.loc, stock: d.stock, ledger: d.ledger }))));
      clearCaches_();
    }
    return diffs.concat(ldiffs.map((d) => ({ id: d.id, loc: d.loc, name: d.name, stock: d.stock, ledger: d.ledger })));
  });
}

// ---- ตู้ยา: ตั้งค่ายาในตู้ / เติมตู้ / ตรวจนับ
function subLoc_(locId) {
  const l = readTable_('locations').filter((x) => x.id === String(locId || '') && x.active !== false)[0];
  if (!l) throw new Error('ไม่พบ' + APP.LOC_NOUN + 'ที่เลือก');
  return l;
}

// ตั้งว่ายาอะไรอยู่ในตู้ย่อย + ระดับเติม: rows = [{itemId, par}] (รายการที่ไม่ส่งมา = เอาออกจากตู้ ต้องไม่มีของเหลือ)
function saveLocItems(token, locId, rows) {
  const a = auth_(token, 'saveLocItems');
  withLock_(() => {
    const loc = subLoc_(locId);
    if (loc.main) throw new Error(APP.LOC_NOUN + 'หลักมีทุกรายการอยู่แล้ว ขั้นต่ำตั้งที่หน้าแก้ไขรายการ');
    const items = readTable_('items'), all = readTable_('locStock'), cur = all.filter((r) => r.locId === loc.id), at = now_();
    const want = {};
    (Array.isArray(rows) ? rows : []).forEach((r) => {
      const id = String((r && r.itemId) || '');
      if (!id) return;
      if (!items.some((i) => i.id === id)) throw new Error('ไม่พบรายการ ' + id);
      const par = r.par === '' || r.par == null ? '' : Number(r.par);
      if (par !== '' && (!(par >= 0) || Math.floor(par) !== par)) throw new Error('ระดับเติมต้องเป็นจำนวนเต็มไม่ติดลบ');
      want[id] = par;
    });
    const upd = [], add = [];
    cur.forEach((r) => {
      if (Object.prototype.hasOwnProperty.call(want, r.itemId)) { r.par = want[r.itemId]; r.active = true; r.updatedAt = at; upd.push(r); delete want[r.itemId]; }
      else if (r.active !== false) {
        if (num_(r.stock) > 0) throw new Error(r.itemName + ' ยังเหลือ ' + r.stock + ' ใน' + loc.name + ' ตรวจนับเป็น 0 ก่อนเอาออกจากตู้');
        r.active = false; r.updatedAt = at; upd.push(r);
      }
    });
    Object.keys(want).forEach((id) => {
      const it = items.filter((i) => i.id === id)[0];
      add.push({ id: loc.id + ':' + id, locId: loc.id, itemId: id, itemName: it.name + (it.detail ? ' ' + it.detail : ''), stock: 0, par: want[id], active: true, updatedAt: at });
    });
    updateRows_('locStock', upd);
    appendRows_('locStock', add);
    log_(a.name, 'ตั้งค่ายาในตู้', loc.id, { items: upd.filter((r) => r.active).length + add.length });
    saved_();
  });
  return adminData_(a);
}

// เติมตู้ย่อยจากตู้หลัก: input = { locId, note, lines:[{itemId, qty}] } → ความเคลื่อนไหว โอนออก (ตู้หลัก) + โอนเข้า (ตู้ย่อย) ยอดรวมเท่าเดิม
function transferStock(token, input) {
  const a = auth_(token, 'transferStock');
  input = input || {};
  const out = withLock_(() => {
    const loc = subLoc_(input.locId);
    if (loc.main) throw new Error('เลือก' + APP.LOC_NOUN + 'ที่ต้องการเติม');
    const rows = readTable_('locStock');
    const plan = planTransfer_(input.lines, readTable_('items'), rows, loc.id);
    const at = now_(), yymm = at.slice(2, 4) + at.slice(5, 7), pre = APP.PREFIX + '-TF-' + yymm + '-';
    const id = pre + String(counter_('tf_' + yymm, () => maxSeq_(readTable_('moves').map((m) => m.ref), pre))).padStart(3, '0');
    const note = cleanText_(input.note, 200), mloc = mainLoc_().id, moves = [];
    plan.forEach((p) => {
      const before = num_(p.row.stock);
      moves.push({ at: at, itemId: p.item.id, type: 'โอนออก', qty: -p.qty, before: p.mainBefore, after: p.mainBefore - p.qty, ref: id, reason: note, by: a.name, loc: mloc });
      moves.push({ at: at, itemId: p.item.id, type: 'โอนเข้า', qty: p.qty, before: before, after: before + p.qty, ref: id, reason: note, by: a.name, loc: loc.id });
      p.row.stock = before + p.qty; p.row.updatedAt = at;
    });
    const ids = nextMoveIds_(moves.length);
    moves.forEach((m, i) => { m.id = ids[i]; });
    appendRows_('moves', moves);
    updateRows_('locStock', plan.map((p) => p.row));
    log_(a.name, 'เติมตู้', id, { loc: loc.id, lines: plan.length });
    saved_();
    return { id: id };
  });
  return Object.assign(out, { data: adminData_(a) });
}

// ตรวจนับ: input = { locId, lines:[{itemId, count}] } → นับได้น้อยกว่าระบบ = "ใช้จากตู้" · มากกว่า = "ปรับเพิ่ม"
function countStock(token, input) {
  const a = auth_(token, 'countStock');
  input = input || {};
  const out = withLock_(() => {
    const loc = subLoc_(input.locId), items = readTable_('items'), rows = readTable_('locStock'), expected = {};
    const sub = subStock_(rows);
    const mine = loc.main ? [] : rows.filter((r) => r.locId === loc.id && (r.active !== false || num_(r.stock) > 0));
    if (loc.main) items.filter((i) => i.active || num_(i.stock) > 0).forEach((i) => { expected[i.id] = num_(i.stock) - (sub[i.id] || 0); });
    else mine.forEach((r) => { expected[r.itemId] = num_(r.stock); });
    const plan = planCount_(expected, input.lines);
    const at = now_(), yymm = at.slice(2, 4) + at.slice(5, 7), pre = APP.PREFIX + '-CT-' + yymm + '-';
    const id = pre + String(counter_('ct_' + yymm, () => maxSeq_(readTable_('moves').map((m) => m.ref), pre))).padStart(3, '0');
    const moves = [], touched = [], trows = [];
    plan.filter((p) => p.diff).forEach((p) => {
      const it = items.filter((i) => i.id === p.itemId)[0];
      moves.push({ at: at, itemId: p.itemId, type: p.diff < 0 ? 'ใช้จากตู้' : 'ปรับเพิ่ม', qty: p.diff, before: p.expected, after: p.count, ref: id,
        reason: p.diff < 0 ? 'ตรวจนับ' : 'ตรวจนับได้มากกว่าในระบบ', by: a.name, loc: loc.id });
      it.stock = num_(it.stock) + p.diff; it.updatedAt = at; touched.push(it);
      if (!loc.main) { const r = mine.filter((x) => x.itemId === p.itemId)[0]; r.stock = p.count; r.updatedAt = at; trows.push(r); }
    });
    if (moves.length) {
      const ids = nextMoveIds_(moves.length);
      moves.forEach((m, i) => { m.id = ids[i]; });
      appendRows_('moves', moves);
      updateRows_('items', touched);
      updateRows_('locStock', trows);
    }
    loc.lastCount = at;
    updateRows_('locations', [loc]);
    const used = plan.reduce((s, p) => s + (p.diff < 0 ? -p.diff : 0), 0), more = plan.reduce((s, p) => s + (p.diff > 0 ? p.diff : 0), 0);
    log_(a.name, 'ตรวจนับ', id, { loc: loc.id, counted: plan.length, changed: moves.length, used: used, more: more });
    saved_();
    return { id: moves.length ? id : '', counted: plan.length, changed: moves.length, used: used, more: more };
  });
  return Object.assign(out, { data: adminData_(a) });
}

// ---- สรุปรายเดือน → ชีต "สรุป 2569-12" + "แบบตรวจ 2569" (เขียนใหม่ทั้งชีตทุกครั้ง แถว "ผู้ตรวจ" ที่กรอกไว้ไม่หาย)
function monthSheetName_(ym) { return 'สรุป ' + (Number(ym.slice(0, 4)) + 543) + '-' + ym.slice(5, 7); }
function yearSheetName_(y, loc, many) { return 'แบบตรวจ ' + (Number(y) + 543) + (many ? ' ' + (loc.short || loc.name) : ''); }

// เขียนตาราง (ทุกแถวกว้างเท่ากัน) ลงชีตที่ล้างแล้ว
function putGrid_(name, rows) {
  const ss = ss_(), sh = ss.getSheetByName(name) || ss.insertSheet(name);
  const w = rows.reduce((m, r) => Math.max(m, r.length), 1);
  sh.clear();
  sh.getRange(1, 1, rows.length, w).setValues(rows.map((r) => r.concat(new Array(w - r.length).fill(''))));
  return sh;
}

function monthStats_(ym, rows) {
  const reqs = readTable_('requests').filter((r) => String(r.at).slice(0, 7) === ym && r.status === CFG.STATUS_OK && r.channel !== CFG.CHANNEL_IMPORT).length;
  const receipts = readTable_('receipts').filter((r) => String(r.date).slice(0, 7) === ym).length;
  return { reqs: reqs, receipts: receipts, outQty: rows.reduce((s, r) => s + r.out, 0), inQty: rows.reduce((s, r) => s + r.in, 0), usedQty: rows.reduce((s, r) => s + r.used, 0),
    low: rows.filter((r) => r.low).map((r) => r.name) };
}

function writeMonthReport_(ym) {
  const items = readTable_('items').slice().sort(bySort_), moves = readTable_('moves');
  const locs = locs_().filter((l) => l.id), many = locs.length > 1, subs = locs.filter((l) => !l.main);
  const by = Number(ym.slice(0, 4)) + 543, m = Number(ym.slice(5, 7));
  // 1) ชีตสรุปเดือน (ยอดรวมทุกจุด + คงเหลือแยกจุด)
  const rows = monthSummary_(items, moves, ym, locs), st = monthStats_(ym, rows);
  const name = monthSheetName_(ym);
  const head = ['ลำดับ', 'รายการ', 'หน่วย', 'ขั้นต่ำ', 'ยกมา', 'รับเข้า', 'เบิก (สแกน)', 'ใช้จาก' + APP.LOC_NOUN + ' (นับ)', 'ปรับยอด', 'คงเหลือรวม']
    .concat(many ? locs.map((l) => 'คงเหลือ ' + (l.short || l.name)) : []).concat(subs.length ? ['เติมตู้ย่อย (ย้ายภายใน)'] : []).concat(['หมายเหตุ']);
  const grid = [['สรุปรับเข้า–เบิกออก ' + APP.ITEM_NOUN + ' ประจำเดือน' + CFG.MONTHS[m - 1] + ' ' + by], [APP.REPORT.SITE + ' · สร้างโดยระบบเมื่อ ' + now_()], head]
    .concat(rows.map((r, i) => [i + 1, r.name, r.unit, r.min, r.open, r.in, r.out, r.used, r.adj, r.close]
      .concat(many ? locs.map((l) => r.byLoc[l.id]) : []).concat(subs.length ? [r.xfer] : []).concat([r.low ? (many ? APP.LOC_NOUN + 'หลัก' : '') + 'ต่ำกว่าขั้นต่ำ' : ''])))
    .concat([[''], ['เบิก ' + st.reqs + ' ครั้ง · ใช้จาก' + APP.LOC_NOUN + ' (นับ) ' + st.usedQty + ' หน่วย · รับเข้า ' + st.receipts + ' ใบ · ต่ำกว่าขั้นต่ำ ' + st.low.length + ' รายการ'],
      ['ยกมา + รับเข้า − เบิก − ใช้จาก' + APP.LOC_NOUN + ' + ปรับยอด = คงเหลือรวม · "ใช้จาก' + APP.LOC_NOUN + '" มาจากการตรวจนับ (ยอดในระบบ − ยอดที่นับได้)']]);
  const sh = putGrid_(name, grid), W = head.length;
  sh.getRange(1, 1, 1, W).merge().setFontWeight('bold').setFontSize(14);
  sh.getRange(3, 1, 1, W).setFontWeight('bold').setBackground('#e9f2fd').setHorizontalAlignment('center').setWrap(true);
  if (rows.length) {
    sh.getRange(3, 1, rows.length + 1, W).setBorder(true, true, true, true, true, true, '#bcd7f5', SpreadsheetApp.BorderStyle.SOLID);
    sh.getRange(4, 4, rows.length, W - 4).setNumberFormat('#,##0');
    sh.getRange(4, 10, rows.length, 1).setFontWeight('bold');
    sh.getRange(4, many ? 11 : 10, rows.length, 1).setFontColors(rows.map((r) => [r.low ? '#d1242b' : '#16224a']));   // ช่องตู้หลัก (จุดแรก)
    sh.getRange(4, W, rows.length, 1).setFontColors(rows.map(() => ['#d1242b']));
  }
  sh.setColumnWidth(1, 52); sh.setColumnWidth(2, 300); sh.setFrozenRows(3);

  // 2) แบบตรวจประจำปีแยกจุด (คงเหลือสิ้นเดือน) — คอลัมน์เหมือนไฟล์ Excel เดิม · ตู้ย่อย: ขั้นต่ำ = ระดับเติม
  const y = ym.slice(0, 4), cur = today_(), last = y < cur.slice(0, 4) ? 12 : Number(cur.slice(5, 7));
  const lrows = readTable_('locStock');
  const total = yearGrid_(items, moves, y, last);
  const subGrids = {};
  subs.forEach((l) => {
    const mine = {};
    lrows.filter((r) => r.locId === l.id).forEach((r) => { mine[r.itemId] = r; });
    const its = items.filter((i) => mine[i.itemId] || mine[i.id]).map((i) => Object.assign({}, i, { active: mine[i.id].active !== false, min: mine[i.id].par }));
    subGrids[l.id] = yearGrid_(its, moves, y, last, l.id);
  });
  const yearSheets = locs.length ? locs : [{ id: '', name: '', short: '', main: true }];
  const names = yearSheets.map((loc) => {
    let yr;
    if (loc.main) {
      // ตู้หลัก = ยอดรวม − ตู้ย่อย (เดือนที่ว่างคงว่าง)
      yr = total.map((r) => {
        const months = r.months.map((v, k) => (v === '' ? '' : subs.reduce((x, l) => { const g = subGrids[l.id].filter((z) => z.id === r.id)[0]; return x - (g && g.months[k] !== '' ? g.months[k] : 0); }, v)));
        return Object.assign({}, r, { months: months });
      });
    } else yr = subGrids[loc.id];
    const yName = yearSheetName_(y, loc, many), ys = ss_().getSheetByName(yName);
    let signer = null;
    if (ys && ys.getLastRow() > 0) ys.getDataRange().getValues().forEach((r) => { if (String(r[0]).trim() === 'ผู้ตรวจ') signer = r.slice(3, 15); });
    const yg = [[APP.REPORT.TITLE + '\n' + APP.REPORT.SUBTITLE], [APP.REPORT.SITE + (loc.name ? ' · ' + loc.name : '') + ' พ.ศ. ' + by], ['ลำดับ', 'รายการ', loc.main ? 'ขั้นต่ำ' : 'ระดับเติม'].concat(CFG.MON)]
      .concat(yr.map((r, i) => [i + 1, r.name + (r.unit ? ' (' + r.unit + ')' : ''), r.min === '' ? '-' : r.min].concat(r.months)))
      .concat([['ผู้ตรวจ', '', ''].concat(signer || new Array(12).fill(''))]);
    const ysh = putGrid_(yName, yg);
    ysh.getRange(1, 1, 1, 15).merge().setFontWeight('bold').setWrap(true).setHorizontalAlignment('center');
    ysh.getRange(2, 1, 1, 15).merge().setFontWeight('bold').setHorizontalAlignment('center');
    ysh.getRange(3, 1, 1, 15).setFontWeight('bold').setBackground('#e9f2fd').setHorizontalAlignment('center');
    ysh.getRange(3, 1, yr.length + 2, 15).setBorder(true, true, true, true, true, true, '#9aa6bf', SpreadsheetApp.BorderStyle.SOLID);
    if (yr.length) ysh.getRange(4, 4, yr.length, 12).setHorizontalAlignment('center')
      .setFontColors(yr.map((r) => r.months.map((v) => (v !== '' && r.min !== '' && v <= r.min ? '#d1242b' : '#16224a'))));
    ysh.setColumnWidth(1, 52); ysh.setColumnWidth(2, 320); ysh.setFrozenRows(3);
    return yName;
  });
  return { sheet: name, yearSheet: names[0], yearSheets: names, stats: st, rows: rows.length };
}

// สร้าง/สร้างใหม่ สรุปเดือน ym ('yyyy-MM') จากหน้าผู้ดูแล
function monthReport(token, ym) {
  const a = auth_(token, 'monthReport');
  ym = String(ym || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(ym)) throw new Error('เดือนไม่ถูกต้อง');
  if (ym > today_().slice(0, 7)) throw new Error('ยังไม่ถึงเดือนนี้');
  return withLock_(() => {
    const r = writeMonthReport_(ym);
    log_(a.name, 'สร้างสรุปเดือน', ym, { sheet: r.sheet });
    return r;
  });
}

// ================================================================ 9) ตั้งเวลา / ติดตั้ง (รันจากตัวแก้ไข Apps Script)
// รันครั้งแรก: สร้างชีตทั้งหมด + ค่าเริ่มต้น + ผู้ดูแล PIN 123456 (เข้าครั้งแรกระบบบังคับเปลี่ยน) + รหัสจุดเบิก
function setup() {
  ownerOnly_();
  Object.keys(T).forEach((k) => tsheet_(k));
  pepper_();
  if (!prop_('SITE_CODE')) setProp_('SITE_CODE', newSiteCode_());
  withLock_(() => {
    if (!readTable_('groups').length) appendRows_('groups', APP.DEFAULT_GROUPS.map((g, i) => ({ id: APP.PREFIX + '-G' + String(i + 1).padStart(2, '0'), name: g[0], icon: g[1] || '', sort: i + 1, active: true })));
    if (!readTable_('reasons').length) appendRows_('reasons', APP.DEFAULT_REASONS.map((r, i) => ({ id: APP.PREFIX + '-R' + String(i + 1).padStart(2, '0'), name: r[0], keywords: r[1] || '', needNote: !!r[2], sort: i + 1, active: true })));
    if (!readTable_('locations').length) appendRows_('locations', APP.DEFAULT_LOCATIONS.map((l, i) => ({ id: APP.PREFIX + '-L' + String(i + 1).padStart(2, '0'), name: l[0], short: l[1] || l[0], main: i === 0, sort: i + 1, active: true })));
    if (!readTable_('admins').length) {
      const salt = Utilities.getUuid();
      appendRows_('admins', [{ id: 'ADM-01', name: 'ผู้ดูแลระบบ', role: 'admin', salt: salt, hash: hashPin_(salt, CFG.FIRST_PIN), mustChange: true, active: true }]);
      Logger.log('สร้างผู้ดูแลระบบ PIN ' + CFG.FIRST_PIN + ' แล้ว — เข้าครั้งแรกระบบจะให้เปลี่ยน PIN');
    }
  });
  clearCaches_();
  Logger.log('รหัสจุดเบิก (ใส่ใน QR): ' + prop_('SITE_CODE'));
  return 'ok';
}

// ล้างข้อมูลทั้งหมดเพื่อเริ่มใช้งานจริง (รันจากตัวแก้ไข Apps Script เท่านั้น · ไม่อยู่ใน API_ หน้าเว็บเรียกไม่ได้)
// ลบ: รายการยา · สต็อกตามจุด · ใบเบิก/รายการเบิก · ใบรับเข้า · ใบสั่ง/รายการสั่ง · ความเคลื่อนไหว · พนักงาน · หน่วยงาน · บันทึกระบบ
//      + แท็บ "สรุป …" / "แบบตรวจ …" / "รายงานนำเข้า" · เลขลำดับ seq_* · cache
// คงไว้: ผู้ดูแล (PIN) · กลุ่ม · สาเหตุ · ตู้ยา (ล้างวันที่นับล่าสุด) · รหัสจุดเบิก · LINE · ตัวตั้งเวลา
// กันกดพลาด: รันครั้งแรก = แสดงจำนวนที่จะลบเท่านั้น · รันอีกครั้งภายใน 10 นาที = ลบจริง · ย้อนกลับได้ทางเดียว: ไฟล์ → ประวัติเวอร์ชัน
const RESET_TABLES_ = ['items', 'locStock', 'requests', 'lines', 'receipts', 'orders', 'orderLines', 'moves', 'employees', 'depts', 'log'];
const isReportTab_ = (n) => /^(สรุป \d{4}-\d{2}|แบบตรวจ \d{4}( .+)?|รายงานนำเข้า)$/.test(n);
function resetAllData() {
  ownerOnly_();
  const p = PropertiesService.getScriptProperties();
  const counts = RESET_TABLES_.map((k) => T[k].sheet + ' ' + Math.max(0, tsheet_(k).getLastRow() - 1) + ' แถว');
  const tabs = ss_().getSheets().map((sh) => sh.getName()).filter(isReportTab_);
  const armed = Number(p.getProperty('RESET_ARMED') || 0);
  if (!armed || Date.now() - armed > 10 * 60 * 1000) {
    p.setProperty('RESET_ARMED', String(Date.now()));
    const msg = 'ยังไม่ได้ลบ — จะลบ: ' + counts.join(' · ') + (tabs.length ? ' · แท็บ: ' + tabs.join(', ') : '') +
      '\nถ้าแน่ใจ ให้รัน resetAllData อีกครั้งภายใน 10 นาที (ลบแล้วย้อนกลับได้ทางเดียว: ไฟล์ → ประวัติเวอร์ชัน)';
    Logger.log(msg);
    return msg;
  }
  p.deleteProperty('RESET_ARMED');
  const msg = withLock_(() => {
    RESET_TABLES_.forEach((k) => {
      const sh = tsheet_(k), last = sh.getLastRow();
      if (last > 1) sh.deleteRows(2, last - 1);
    });
    tabs.forEach((n) => { const sh = ss_().getSheetByName(n); if (sh) ss_().deleteSheet(sh); });
    resetMemo_();
    const L = readTable_('locations');
    if (L.length) updateRows_('locations', L.map((l) => Object.assign(l, { lastCount: '' })));
    Object.keys(p.getProperties()).forEach((k) => { if (k.indexOf('seq_') === 0) p.deleteProperty(k); });
    log_('เจ้าของระบบ', 'รีเซ็ตระบบ', '', { cleared: counts, tabs: tabs.length });
    clearCaches_();
    return 'รีเซ็ตแล้ว — ลบ: ' + counts.join(' · ') + (tabs.length ? ' · แท็บ ' + tabs.length + ' แท็บ' : '') + '\nต่อไป: วางรายชื่อพนักงาน → เพิ่มรายการยา (ใส่ยอดยกมา) → ตั้งค่ายาในตู้ย่อย';
  });
  Logger.log(msg);
  return msg;
}

// ---- ข้อมูลทดสอบสำหรับพรีเซนต์ (รันจากตัวแก้ไข Apps Script เท่านั้น · ไม่อยู่ใน API_)
// seedDemo: ใส่ยาทดสอบ + ใบเบิก/รับเข้า/เติมตู้/ตรวจนับ ย้อนหลัง 30 วัน · ผู้เบิก = พนักงานจริงที่ใช้งานอยู่ · ไม่ส่ง LINE
// clearDemo: ลบเฉพาะแถวที่รหัสขึ้นต้น DEMO- (รัน 2 ครั้งภายใน 10 นาที) · พนักงาน/หน่วยงาน/ยาจริงไม่ถูกแตะ
const DEMO_ = 'DEMO-';
const isDemo_ = (v) => String(v || '').indexOf(DEMO_) === 0;
function demoActive_() { return readTable_('items').some((i) => isDemo_(i.id)); }

function seedDemo() {
  ownerOnly_();
  const msg = withLock_(() => {
    if (demoActive_()) throw new Error('มีข้อมูลทดสอบอยู่แล้ว — รัน clearDemo ก่อนถ้าต้องการใส่ใหม่');
    const emps = readTable_('employees').filter((e) => e.active !== false && e.type !== 'จุดกลาง');
    if (!emps.length) throw new Error('ยังไม่มีพนักงาน — วางรายชื่อพนักงานก่อน');
    const groups = readTable_('groups').slice().sort(bySort_);
    const reasons = readTable_('reasons');
    const locs = readTable_('locations').slice().sort(bySort_);
    const mloc = mainLoc_(), subs = locs.filter((l) => !l.main && l.active !== false);
    const prevCount = JSON.stringify(locs.map((l) => [l.id, l.lastCount || '']));
    const deptOf = {};
    readTable_('depts').forEach((d) => { deptOf[d.id] = d; });
    const tz = tz_(), DAY = 86400000, nowS = now_();
    const dayS = (k) => Utilities.formatDate(new Date(Date.now() - (29 - k) * DAY), tz, 'yyyy-MM-dd');
    const plus = (n) => Utilities.formatDate(new Date(Date.now() + n * DAY), tz, 'yyyy-MM-dd');
    let seed = 20261216;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const pick = (a) => a[Math.floor(rnd() * a.length)];
    const pad = (n, w) => String(n).padStart(w, '0');

    // [ชื่อ, หน่วย, กลุ่ม(ลำดับ), ยอดยกมา, ขั้นต่ำ, สั่งเติม, เบิกสูงสุด/ครั้ง, หมดอายุอีกกี่วัน]
    const spec = [
      ['ยาพาราเซตามอล 500 มก.', 'เม็ด', 0, 600, 100, 500, 10, 400], ['ยาแก้แพ้ คลอร์เฟนิรามีน', 'เม็ด', 0, 300, 50, 200, 10, 300],
      ['ยาลดกรดในกระเพาะอาหาร', 'เม็ด', 0, 200, 40, 200, 10, 250], ['ยาแก้ท้องเสีย', 'เม็ด', 0, 150, 30, 100, 10, 200],
      ['ผงเกลือแร่ ORS', 'ซอง', 0, 80, 20, 50, 5, 40], ['ยาธาตุน้ำแดง', 'ขวด', 0, 24, 6, 12, 1, 365],
      ['ยาแก้ไอน้ำดำ', 'ขวด', 0, 14, 6, 12, 1, 300], ['ยาอมแก้เจ็บคอ', 'เม็ด', 0, 200, 40, 100, 6, 280],
      ['ยาป้ายแผลในปาก', 'หลอด', 1, 20, 5, 10, 1, 330], ['ครีมแก้ผดผื่นคัน', 'หลอด', 1, 20, 5, 10, 1, 20],
      ['ยานวดคลายกล้ามเนื้อ', 'หลอด', 1, 24, 5, 10, 1, 360], ['น้ำยาล้างตา', 'ขวด', 1, 15, 4, 10, 1, 240],
      ['แอลกอฮอล์ 70%', 'ขวด', 1, 20, 5, 10, 1, 500], ['พลาสเตอร์ปิดแผล', 'ชิ้น', 2, 500, 100, 300, 10, ''],
      ['ชุดทำแผล', 'ชุด', 2, 18, 10, 20, 2, ''], ['ผ้าก๊อซ', 'ห่อ', 2, 60, 15, 30, 2, ''],
      ['ชุดตรวจ ATK', 'ชุด', 3, 100, 20, 50, 2, 180], ['ชุดตรวจสารเสพติด', 'ชุด', 3, 40, 10, 20, 1, 150],
      ['หน้ากากอนามัย', 'ชิ้น', 4, 1000, 200, 500, 10, ''],
    ];
    const keepLow = { 6: true, 14: true };   // ไม่รับเข้ารอบ 2 → การ์ดเตือนสต็อกต่ำมีข้อมูล
    const at0 = dayS(0) + ' 08:00:00';
    const items = spec.map((s, i) => ({
      id: DEMO_ + 'I' + pad(i + 1, 2), code: 'T' + (i + 1), name: s[0], detail: '', groupId: (groups[s[2]] || groups[0] || {}).id || '', unit: s[1],
      stock: s[3], min: s[4], reorder: s[5], maxPer: s[6], exp: s[7] === '' ? '' : plus(s[7]), location: '', image: '',
      sort: 900 + i, active: true, note: 'ข้อมูลทดสอบ', createdAt: at0, updatedAt: at0,
    }));
    const moves = [], reqs = [], lines = [], receipts = [], locRows = [];
    let mv = 0;
    const move = (at, it, type, qty, before, after, ref, loc, extra) => moves.push(Object.assign({ id: DEMO_ + 'MV-' + pad(++mv, 6), at: at, itemId: it.id, type: type, qty: qty, before: before, after: after, ref: ref, by: 'ข้อมูลทดสอบ', loc: loc }, extra || {}));
    items.forEach((it) => move(at0, it, 'ยอดยกมา', it.stock, 0, it.stock, '', ''));

    // ตู้ย่อย: ยาที่มีในตู้ + ระดับเติม
    const subSets = [[0, 1, 3, 13, 12, 4], [0, 13, 4, 18, 7], [0, 1, 6, 13, 10], [0, 13, 14, 12, 4, 18]];
    const sub = {};   // locId|itemIdx → แถว
    subs.forEach((l, k) => subSets[k % subSets.length].forEach((ix) => {
      const it = items[ix], par = it.unit === 'เม็ด' || it.unit === 'ชิ้น' ? 20 : 3;
      const r = { id: l.id + ':' + it.id, locId: l.id, itemId: it.id, itemName: it.name, stock: 0, par: par, active: true, updatedAt: at0 };
      locRows.push(r); sub[l.id + '|' + ix] = r;
    }));
    const subSum = (ix) => locRows.filter((r) => r.itemId === items[ix].id).reduce((s, r) => s + r.stock, 0);
    const mainOf = (ix) => items[ix].stock - subSum(ix);
    let tf = 0, ct = 0, rc = 0;
    const refill = (at) => subs.forEach((l) => {
      const ref = DEMO_ + 'TF-' + pad(++tf, 2);
      locRows.filter((r) => r.locId === l.id).forEach((r) => {
        const ix = items.findIndex((i) => i.id === r.itemId), q = Math.min(r.par - r.stock, mainOf(ix));
        if (q <= 0) return;
        const mb = mainOf(ix);
        move(at, items[ix], 'โอนออก', -q, mb, mb - q, ref, mloc.id);
        move(at, items[ix], 'โอนเข้า', q, r.stock, r.stock + q, ref, l.id);
        r.stock += q; r.updatedAt = at;
      });
    });
    const count = (at) => subs.forEach((l) => {
      const ref = DEMO_ + 'CT-' + pad(++ct, 2);
      locRows.filter((r) => r.locId === l.id).forEach((r) => {
        const used = Math.floor(r.stock * (0.2 + rnd() * 0.6));
        if (!used) return;
        const it = items.find((i) => i.id === r.itemId);
        move(at, it, 'ใช้จากตู้', -used, r.stock, r.stock - used, ref, l.id, { reason: 'ตรวจนับ' });
        r.stock -= used; it.stock -= used; r.updatedAt = at;
      });
      l.lastCount = at;
    });
    const receive = (k, at, skip) => {
      const want = items.map((it, ix) => ix).filter((ix) => !skip[ix] && mainOf(ix) < items[ix].min * 2);
      if (!want.length) return;
      const ref = DEMO_ + 'RC-' + pad(++rc, 2);
      receipts.push({ id: ref, date: dayS(k), by: 'ข้อมูลทดสอบ', supplier: 'ร้านยาทดสอบ', docNo: 'TEST-' + rc, note: 'ข้อมูลทดสอบ', createdAt: at, orderId: '' });
      want.forEach((ix) => { const it = items[ix], b = it.stock; it.stock += it.reorder; move(at, it, 'รับเข้า', it.reorder, b, it.stock, ref, mloc.id); });
    };
    refill(dayS(0) + ' 09:00:00');

    // อาการ → ยา (ตามชื่ออาการตั้งต้นของระบบ) + น้ำหนัก
    const R = {}; reasons.forEach((r) => { R[r.name] = r; });
    const rmap = [
      [0, [0], 20], [1, [3, 2, 4, 5], 12], [2, [6, 7, 0], 14], [3, [1, 9], 8], [4, [8], 4], [5, [13, 14, 12, 15], 12],
      [6, [10, 0], 9], [7, [11], 3], [8, [16], 5], [9, [17], 2], [11, [18], 3],
    ].map((x) => ({ reason: R[APP.DEFAULT_REASONS[x[0]][0]], items: x[1], w: x[2] })).filter((x) => x.reason && x.reason.active !== false);
    if (!rmap.length) throw new Error('ไม่พบอาการ/สาเหตุตั้งต้นของระบบ');
    const wsum = rmap.reduce((s, x) => s + x.w, 0);
    const pickReason = () => { let v = rnd() * wsum; for (let i = 0; i < rmap.length; i++) { v -= rmap[i].w; if (v <= 0) return rmap[i]; } return rmap[0]; };
    const hours = [7, 8, 8, 8, 9, 9, 10, 10, 11, 12, 13, 13, 13, 14, 14, 15, 15, 16, 16, 17, 17, 17, 18];
    const yymmSeq = {};
    for (let k = 0; k < 30; k++) {
      const d = dayS(k), wd = new Date(d + 'T12:00:00Z').getUTCDay();
      if (k === 10) receive(k, d + ' 10:30:00', {});
      if (k === 14) { count(d + ' 15:00:00'); refill(d + ' 15:30:00'); }
      if (k === 22) receive(k, d + ' 10:30:00', keepLow);
      if (k === 28) count(d + ' 15:00:00');
      const n = wd === 0 || wd === 6 ? 2 + Math.floor(rnd() * 3) : 5 + Math.floor(rnd() * 4);
      const times = [];
      for (let j = 0; j < n; j++) times.push(pad(pick(hours), 2) + ':' + pad(Math.floor(rnd() * 60), 2) + ':' + pad(Math.floor(rnd() * 60), 2));
      times.sort().forEach((t) => {
        const at = d + ' ' + t;
        if (at > nowS) return;
        const emp = emps[Math.floor(Math.pow(rnd(), 1.7) * emps.length)];
        const rs = pickReason(), ls = [];
        rs.items.slice(0, 1 + Math.floor(rnd() * Math.min(2, rs.items.length))).forEach((ix) => {
          const it = items[ix], q = Math.max(1, Math.min(it.maxPer || 1, it.unit === 'เม็ด' ? pick([2, 4, 6, 10]) : it.unit === 'ชิ้น' ? pick([1, 2, 5]) : 1));
          if (mainOf(ix) >= q && !ls.some((x) => x.ix === ix)) ls.push({ ix: ix, q: q });
        });
        if (!ls.length) return;
        const yymm = d.slice(2, 4) + d.slice(5, 7);
        yymmSeq[yymm] = (yymmSeq[yymm] || 0) + 1;
        const id = DEMO_ + yymm + '-' + pad(yymmSeq[yymm], 4), dp = deptOf[emp.deptId];
        reqs.push({ id: id, at: at, empId: emp.id, empName: fullName_(emp), deptId: dp ? dp.id : '', deptName: dp ? dp.short : '',
          reasonId: rs.reason.id, reasonName: rs.reason.name, note: rs.reason.needNote ? 'ขอหน้ากากอนามัย' : '', ack: false,
          lineCount: ls.length, totalQty: ls.reduce((s, x) => s + x.q, 0), status: CFG.STATUS_OK, channel: CFG.CHANNEL_APP, device: 'DEMO', lineSent: true });
        ls.forEach((x, i) => {
          const it = items[x.ix], b = it.stock;
          it.stock -= x.q;
          lines.push({ id: id + '-' + (i + 1), reqId: id, date: d, empId: emp.id, deptId: dp ? dp.id : '', reasonId: rs.reason.id, itemId: it.id, itemName: it.name, unit: it.unit, qty: x.q, status: CFG.STATUS_OK });
          move(at, it, 'เบิก', -x.q, b, it.stock, id, mloc.id);
        });
      });
    }
    moves.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
    const p = PropertiesService.getScriptProperties();
    p.setProperty('DEMO_LASTCOUNT', prevCount);
    appendRows_('items', items);
    appendRows_('locStock', locRows);
    appendRows_('receipts', receipts);
    appendRows_('requests', reqs);
    appendRows_('lines', lines);
    appendRows_('moves', moves);
    updateRows_('locations', subs);
    log_('เจ้าของระบบ', 'ใส่ข้อมูลทดสอบ', 'DEMO', { items: items.length, requests: reqs.length, moves: moves.length });
    clearCaches_();
    return 'ใส่ข้อมูลทดสอบแล้ว (' + dayS(0) + ' ถึง ' + dayS(29) + '): ยา ' + items.length + ' รายการ · ใบเบิก ' + reqs.length + ' ใบ · รายการเบิก ' + lines.length +
      ' · รับเข้า ' + receipts.length + ' ครั้ง · ความเคลื่อนไหว ' + moves.length + ' แถว · ผู้เบิก ' + Object.keys(reqs.reduce((o, r) => { o[r.empId] = 1; return o; }, {})).length + ' คน' +
      '\nไม่ส่ง LINE · ลบด้วย clearDemo ก่อนใช้งานจริง (ก่อน 31 ของเดือน ระบบจะงดสรุปเดือนอัตโนมัติถ้ายังมีข้อมูลทดสอบ)';
  });
  Logger.log(msg);
  return msg;
}

// ลบแถวที่ตรงเงื่อนไข (จากล่างขึ้นบน รวมแถวติดกันเป็นช่วงเดียว)
function deleteWhere_(key, pred) {
  const rows = readTable_(key).filter(pred).map((r) => r._row).sort((a, b) => b - a);
  const sh = tsheet_(key);
  let i = 0;
  while (i < rows.length) {
    let j = i;
    while (j + 1 < rows.length && rows[j + 1] === rows[j] - 1) j++;
    sh.deleteRows(rows[j], rows[i] - rows[j] + 1);
    i = j + 1;
  }
  delete MEMO_[key];
  return rows.length;
}

function clearDemo() {
  ownerOnly_();
  const p = PropertiesService.getScriptProperties();
  const plan = {
    items: (r) => isDemo_(r.id), locStock: (r) => isDemo_(r.itemId), receipts: (r) => isDemo_(r.id), requests: (r) => isDemo_(r.id),
    lines: (r) => isDemo_(r.reqId) || isDemo_(r.itemId), moves: (r) => isDemo_(r.id) || isDemo_(r.itemId) || isDemo_(r.ref),
  };
  const counts = Object.keys(plan).map((k) => T[k].sheet + ' ' + readTable_(k).filter(plan[k]).length + ' แถว');
  const armed = Number(p.getProperty('DEMO_ARMED') || 0);
  if (!armed || Date.now() - armed > 10 * 60 * 1000) {
    p.setProperty('DEMO_ARMED', String(Date.now()));
    const m = 'ยังไม่ได้ลบ — จะลบข้อมูลทดสอบ: ' + counts.join(' · ') + '\nพนักงาน/หน่วยงาน/ยาจริงไม่ถูกแตะ · ถ้าแน่ใจ ให้รัน clearDemo อีกครั้งภายใน 10 นาที';
    Logger.log(m);
    return m;
  }
  p.deleteProperty('DEMO_ARMED');
  const m = withLock_(() => {
    const n = Object.keys(plan).map((k) => T[k].sheet + ' ' + deleteWhere_(k, plan[k]) + ' แถว');
    const prev = JSON.parse(p.getProperty('DEMO_LASTCOUNT') || '[]'), want = {};
    prev.forEach((x) => { want[x[0]] = x[1]; });
    const L = readTable_('locations').filter((l) => Object.prototype.hasOwnProperty.call(want, l.id));
    L.forEach((l) => { l.lastCount = want[l.id]; });
    if (L.length) updateRows_('locations', L);
    p.deleteProperty('DEMO_LASTCOUNT');
    const tabs = ss_().getSheets().map((sh) => sh.getName()).filter(isReportTab_);
    tabs.forEach((t) => ss_().deleteSheet(ss_().getSheetByName(t)));
    log_('เจ้าของระบบ', 'ลบข้อมูลทดสอบ', 'DEMO', { rows: n, tabs: tabs.length });
    clearCaches_();
    return 'ลบข้อมูลทดสอบแล้ว — ' + n.join(' · ') + (tabs.length ? ' · แท็บรายงาน ' + tabs.length + ' แท็บ (สร้างใหม่ได้จากหน้าผู้ดูแล)' : '');
  });
  Logger.log(m);
  return m;
}

// ติดตั้งตัวตั้งเวลา: ส่ง LINE ที่ค้างทุก 10 นาที (โหมดแจ้งทันที) + สรุปการเบิกรายวัน (โหมดรายวัน) + สรุปสต็อกทุกวันจันทร์ 08:00 + สรุปเดือนทุกคืน ~23:30 (ทำงานเฉพาะวันสุดท้ายของเดือน)
function installTriggers() {
  ownerOnly_();
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (['cronRetryLine', 'cronWeekly', 'cronMonthEnd', 'cronDaily'].indexOf(t.getHandlerFunction()) >= 0) ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('cronRetryLine').timeBased().everyMinutes(10).create();
  ScriptApp.newTrigger('cronWeekly').timeBased().onWeekDay(ScriptApp.WeekDay.MONDAY).atHour(8).create();
  ScriptApp.newTrigger('cronMonthEnd').timeBased().everyDays(1).atHour(23).nearMinute(30).create();
  ScriptApp.newTrigger('cronDaily').timeBased().everyDays(1).atHour(APP.DAILY_HOUR).nearMinute(0).create();
  return 'ok';
}

// รับเฉพาะการเรียกจากตัวตั้งเวลาจริง (กันคนนอกเรียกผ่าน google.script.run)
function fromTrigger_(e) {
  return !!(e && e.triggerUid && ScriptApp.getProjectTriggers().some((t) => t.getUniqueId() === String(e.triggerUid)));
}

function cronRetryLine(e) {
  if (!fromTrigger_(e) || !lineReady_() || APP.LINE_MODE !== 'instant') return 0;
  const since = Utilities.formatDate(new Date(Date.now() - 86400000), tz_(), 'yyyy-MM-dd HH:mm:ss');
  const pending = readTable_('requests').filter((r) => !r.lineSent && r.channel === CFG.CHANNEL_APP && r.status === CFG.STATUS_OK && r.at >= since).slice(0, 5);
  let n = 0;
  pending.forEach((r) => {
    if (sendLine_(requestMsgFromSheet_(r) + '\n(ส่งซ้ำ — ครั้งแรกส่งไม่สำเร็จ)')) {
      markLineSent_([r.id]);
      n++;
    }
  });
  return n;
}

function cronWeekly(e) {
  if (!fromTrigger_(e)) return '';
  const msg = formatWeeklyMsg_(stockAlerts_(withLots_(readTable_('items').filter((i) => !isDemo_(i.id)), receiptMoves_()), today_(), APP.EXPIRY_WARN_DAYS, reorderSub_()), APP);   // ไม่แจ้งยาทดสอบ
  if (msg) sendLine_(msg);
  return msg;
}

// ทำเครื่องหมาย "ส่ง LINE แล้ว" ทีละช่อง (อ่านแถวใหม่ในล็อก) — ไม่เขียนทั้งแถวทับ จึงไม่ลบการยกเลิกที่เกิดระหว่างส่ง LINE
function markLineSent_(ids) {
  const want = {};
  ids.forEach((id) => { want[id] = true; });
  withLock_(() => { readTable_('requests').forEach((r) => { if (want[r.id] && !r.lineSent) setCell_('requests', r._row, 'lineSent', true); }); });
}

// โหมดสรุปรายวัน: รวมใบเบิกที่ยังไม่ได้แจ้ง (ย้อนหลังไม่เกิน 3 วัน) เป็นข้อความเดียว · ไม่มีใบเบิก = ไม่ส่ง
function cronDaily(e) {
  if (!fromTrigger_(e) || APP.LINE_MODE !== 'daily' || !lineReady_()) return '';
  const since = Utilities.formatDate(new Date(Date.now() - 3 * 86400000), tz_(), 'yyyy-MM-dd HH:mm:ss');
  const reqs = readTable_('requests').filter((r) => !r.lineSent && r.channel === CFG.CHANNEL_APP && r.status === CFG.STATUS_OK && r.at >= since);
  if (!reqs.length) return '';
  const ids = {};
  reqs.forEach((r) => { ids[r.id] = true; });
  const lines = readTable_('lines').filter((l) => ids[l.reqId]);
  const used = {};
  lines.forEach((l) => { used[l.itemId] = true; });
  const low = lowItems_(readTable_('items').filter((i) => used[i.id]), reorderSub_());
  const msg = formatDailyMsg_(reqs, lines, low, today_(), APP);
  if (!sendLine_(msg)) return '';
  markLineSent_(reqs.map((r) => r.id));
  return msg;
}

// วันสุดท้ายของเดือน → สร้างสรุปเดือน + ส่งสรุปสั้น ๆ เข้ากลุ่ม LINE
function cronMonthEnd(e) {
  if (!fromTrigger_(e)) return '';
  const tomorrow = Utilities.formatDate(new Date(Date.now() + 86400000), tz_(), 'yyyy-MM-dd');
  if (tomorrow.slice(8) !== '01') return '';
  const ym = today_().slice(0, 7);
  if (demoActive_()) { log_('ระบบ', 'งดสรุปเดือนอัตโนมัติ (ยังมีข้อมูลทดสอบ)', ym, {}); return ''; }
  const r = withLock_(() => writeMonthReport_(ym));
  log_('ระบบ', 'สร้างสรุปเดือน (อัตโนมัติ)', ym, { sheet: r.sheet });
  const msg = formatMonthMsg_(ym, r.stats, r.sheet, APP);
  if (lineReady_()) sendLine_(msg);
  return msg;
}

// ================================================================ 10) web app
// เปิด URL /exec ตรง ๆ → หน้าเว็บเดียวกับ GitHub Pages (ใช้ google.script.run) — ทางสำรอง
function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle(APP.NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function include_(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

// สีหลักของโปรเจกต์ (APP.THEME) → CSS
function themeCss_() {
  const t = APP.THEME;
  return '<style>:root{--brand:' + t.brand + ';--brand-hover:' + t.hover + ';--brand-soft:' + t.soft + ';--brand-line:' + t.line + '}</style>\n' +
    '<meta name="theme-color" content="' + t.brand + '">';
}

// โค้ดที่หน้าเว็บใช้ร่วมกับเซิร์ฟเวอร์
function sharedClientCode_() {
  return [aggregate_, insights_, locSummary_, expandDash_].map((f) => f.toString()).join('\n');
}

// ฟังก์ชันที่เรียกผ่าน doPost ได้ (args ตามลำดับพารามิเตอร์)
const API_ = {
  getCatalog: getCatalog, submitRequest: submitRequest,
  adminLogin: adminLogin, adminLogout: adminLogout, changePin: changePin,
  getAdminData: getAdminData, getDashData: getDashData, getYearData: getYearData, saveItem: saveItem, deleteItem: deleteItem, uploadImage: uploadImage, saveMaster: saveMaster, bulkEmployees: bulkEmployees,
  receiveStock: receiveStock, adjustStock: adjustStock, cancelRequest: cancelRequest, listAdmins: listAdmins, saveAdmin: saveAdmin,
  getSettings: getSettings, setPublicUrl: setPublicUrl, rotateSiteCode: rotateSiteCode, testLine: testLine, checkStock: checkStock,
  saveOrder: saveOrder, closeOrder: closeOrder, monthReport: monthReport,
  saveLocItems: saveLocItems, transferStock: transferStock, countStock: countStock,
};

// API สำหรับหน้าเว็บบน GitHub Pages: POST text/plain (ไม่มี CORS preflight) body = {action, args}
// ตอบ {ok, data, message} · URL /exec เปิดเผยในหน้าเว็บ จึงไม่มี key ลับ — ทุก action ตรวจรหัสจุดเบิก (checkSite_) หรือ token ผู้ดูแล (auth_) เอง
// ทุกการอ่าน/เขียนใช้ POST (ไม่ใช้ doGet) เพื่อไม่ให้ token อยู่ใน URL · ห้าม log body (มี PIN/token)
function doPost(e) {
  return ContentService.createTextOutput(JSON.stringify(handlePost_(e && e.postData ? e.postData.contents : '')))
    .setMimeType(ContentService.MimeType.JSON);
}

function handlePost_(text) {
  try {
    text = String(text || '');
    if (!text || text.length > 200000) throw new Error('คำขอไม่ถูกต้อง');
    let req;
    try { req = JSON.parse(text); } catch (err) { throw new Error('คำขอไม่ถูกต้อง'); }
    if (!req || typeof req.action !== 'string') throw new Error('คำขอไม่ถูกต้อง');
    const fn = Object.prototype.hasOwnProperty.call(API_, req.action) ? API_[req.action] : null;
    if (!fn) throw new Error('ไม่รู้จัก action');
    resetMemo_();
    return { ok: true, data: fn.apply(null, Array.isArray(req.args) ? req.args : []), message: '' };
  } catch (err) {
    return { ok: false, data: null, message: String(err && err.message ? err.message : err) };
  }
}
