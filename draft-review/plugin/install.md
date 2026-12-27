# ติดตั้งแผงใน DaVinci Resolve Studio (macOS)

1. ในหน้าเว็บ กด “เชื่อมต่อ Resolve” แล้วโหลดตัวติดตั้ง ดับเบิลคลิกเพื่อติดตั้ง
2. ปิดแล้วเปิด Resolve ใหม่ เข้า Workspace > Workflow Integrations > Draft Review
3. กด “เชื่อมต่อ” ในแผง แล้วกด “อนุญาต” ในเบราว์เซอร์เมื่อรหัสตรงกัน
4. เปิดไทม์ไลน์ของคลิปที่ส่งตรวจ เลือกงานและ draft แล้วกดเริ่มซิงก์

ถอนการติดตั้ง: ลบโฟลเดอร์ `com.nongfook.draftreview` ใน `Workflow Integration Plugins`

## สำหรับคนดูแลระบบ

- สร้างตัวติดตั้ง: `SERVER=https://ที่อยู่เว็บ sh build-mac.sh` ก่อน deploy ทุกครั้งที่แผงเปลี่ยน
  (ไม่ใส่ `SERVER` จะเป็นเว็บทดสอบในเครื่อง) หรือติดตั้งตรงด้วย `sudo sh install.sh`
- ก่อนแจกคนอื่น ต้องเซ็นและ notarize ไฟล์ .pkg ด้วย Apple Developer ID ไม่อย่างนั้น macOS จะบล็อก
- ยังไม่มีตัวติดตั้ง Windows
