# ระบบเบิกยาและเวชภัณฑ์

หน้าเว็บสำหรับเบิกยาและเวชภัณฑ์ (ติดตั้งเป็นแอปบนมือถือได้) · ข้อมูลทั้งหมดอยู่ใน Google Sheet ผ่าน Google Apps Script

- หน้าเว็บ: https://peenuttawat2541-jpg.github.io/med-withdraw/
- พนักงาน: สแกน QR Code ที่ตู้ยาหลัก (มีรหัสจุดเบิก) → เลือกชื่อ → เลือกรายการ → ยืนยันเบิก
- ผู้ดูแล: เปิด https://peenuttawat2541-jpg.github.io/med-withdraw/#admin แล้วใส่ PIN

> **repo นี้สร้างอัตโนมัติ** จากโปรเจกต์ต้นฉบับด้วย `node tools/build.js --site <โฟลเดอร์นี้>` — ห้ามแก้ไฟล์ที่นี่ด้วยมือ
> ไม่มีข้อมูลพนักงาน/รหัสผ่าน/token ใน repo นี้ · ทุกคำสั่งตรวจรหัสจุดเบิกหรือ token ผู้ดูแลที่ฝั่ง Apps Script

## ไฟล์
| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | หน้าเว็บ |
| `assets/` | CSS, JavaScript, ไอคอน, โลโก้ (ต่อท้าย `?v=` เพื่อให้มือถือโหลดเวอร์ชันใหม่) |
| `config.js` | `API_URL` = URL /exec ของ Apps Script (ที่เดียว) |
| `manifest.webmanifest`, `sw.js` | ติดตั้งเป็นแอป / เปิดหน้าเว็บได้ตอนเน็ตไม่ดี |
| `apps-script/` | สำเนาโค้ด Apps Script ไว้อ้างอิง (ตัวจริงอยู่ในโปรเจกต์ Apps Script ที่ผูกกับ Sheet) |

## วิธีอัปเดต
- **แก้หน้าเว็บ**: แก้ในโปรเจกต์ต้นฉบับ → `node tools/build.js --site <โฟลเดอร์ repo นี้>` → ในโฟลเดอร์นี้ `git add -A`, `git commit -m "..."`, `git push` → หน้าเว็บอัปเดตในไม่กี่นาที
- **แก้ Code.gs**: วางโค้ดใหม่ใน Apps Script → Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy (URL /exec เดิม ไม่ต้องแก้ config.js)

## วิธีย้อนกลับ (rollback)
- **หน้าเว็บ**: `git revert <commit>` แล้ว `git push`
- **Apps Script**: Deploy → Manage deployments → ✏️ Edit → Version: เลือกเวอร์ชันก่อนหน้า → Deploy
