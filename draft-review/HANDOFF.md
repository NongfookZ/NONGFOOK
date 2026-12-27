# ส่งต่องาน: ระบบรีวิว draft cut ↔ DaVinci Resolve

แยกจาก Paddy และเว็บเดิม อ่านก่อนทำ:
- แบบ: `../docs/superpowers/specs/2026-12-27-draft-review-design.md`
- แผน: `../docs/superpowers/plans/2026-12-27-draft-review.md` (superpowers:executing-plans)

## เสร็จแล้ว (ขั้น 2–7)
API, หน้าเจ้าของงาน, หน้าลูกค้า, ตัวคำนวณ Marker (`plugin/lib/`) และแก้ข้อ Important จากการรีวิวแล้ว
ทดสอบด้วย `npm test` (ใช้ `npx npm@11 install` เพราะ npm 10.9 ติดตั้งไม่ได้)

## เหลือ
1. **ขั้น 1 ทดลองกับ Resolve Studio บน Mac** ตามแผน บันทึกใน `plugin/FINDINGS.md`
   ตรวจเพิ่ม: `AddMarker` ที่เฟรมสุดท้ายและเลยเฟรมสุดท้าย, `GetMarkers()` คืน name/note/customData
   ตรงตามที่เขียนไหม (ถ้าไม่ตรง Marker จะถูกลบใส่ใหม่ทุกรอบ), ripple แล้ว Marker เลื่อนไหม
   (ถ้าเลื่อน ตัวซิงก์ตอนนี้จะดึงกลับตำแหน่งเดิม ต้องตัดสินใจ)
2. **ขั้น 8 แผง** ส่ง `lengthFrames` ให้ `syncOnce` และแสดงค่า `failed`; `api.js` ต้อง reject เมื่อไม่ใช่ 2xx
3. **ขั้น 9 ขึ้นระบบ** ใช้บัญชี Cloudflare ของเจ้าของ ใส่ `database_id` จริง และตั้งรหัสผ่านยาวๆ
   หรือ rate limit หน้า login

## ข้อเล็กน้อยที่ยังไม่แก้
- หน้าลูกค้า: ข้อความเว้นวรรคล้วนขึ้นว่าเชื่อมต่อไม่ได้; polling สำเร็จล้างข้อความ error อื่น;
  ข้อความที่พิมพ์ระหว่างกำลังส่งถูกล้าง
- หน้าเจ้าของ: สร้างงานหรือปิดลิงก์ระหว่างอัปทำให้แถบความคืบหน้าหาย; error บางอันเป็นภาษาอังกฤษ
- `@cloudflare/vitest-pool-workers` เปลี่ยนชื่อเป็น `@cloudflare/vitest-plugin`

## การตัดสินใจที่ต่างจากแผน
- `frames.js` อยู่ที่ `public/shared/` และมีสำเนาใน `plugin/lib/` (มีเทสต์เทียบ)
- เพิ่ม `isH264` เพื่อกันไฟล์ HEVC ที่ Mac เล่นได้แต่มือถือลูกค้าอาจเล่นไม่ได้
