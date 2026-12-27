# ผลทดลองกับ DaVinci Resolve (ขั้น 1)

2026-12-28 · Resolve Studio 21.2.2.9 · macOS 26.7.3

ทดลองผ่าน Scripting API (Python) ไม่ใช่จากในปลั๊กอิน ใช้โปรเจกต์
`ZZ_draft-review_spike` (25 fps) และ `ZZ_draft-review_spike_2997` (29.97 DF)

| เรื่อง | ผลที่เห็น |
|---|---|
| `frameId` 0 เมื่อ start TC = 01:00:00:00 | คือต้นไทม์ไลน์ (`GetStartFrame()` = 90000, Marker อยู่ key 0) |
| Marker ตัวที่สองในเฟรมเดียวกัน | `AddMarker` คืน `False` |
| `AddMarker` ที่เฟรมสุดท้าย / เท่าความยาว / เลยไป 50 เฟรม | คืน `True` ทั้งหมด |
| `GetMarkers()` | คืน `color`, `duration`, `note`, `name`, `customData` ตรงตามที่เขียน (ไทย, ขึ้นบรรทัด, `<script>`) |
| `SetCurrentTimecode` (หน้า Edit) | เลื่อน playhead ได้ ทั้ง 25 fps และ 29.97 drop-frame |
| drop-frame | เฟรม 1799 = `01:00:59;29`, 1800 = `01:01:00;02` ตรงกับ `frameToTimecode` |
| ripple delete คลิปแรก (999 เฟรม) ด้วย `DeleteClips(..., True)` | **Marker หลังจุดตัดเลื่อนตามภาพ**: 1500→501, 1799→800, 2500→1501 ส่วนตัวที่ 500 (อยู่ในช่วงที่ลบ) อยู่ที่เดิม |

## การตัดสินใจ: ให้ Marker ตามภาพ (2026-12-28)

`planMarkers` จับคู่ Marker เดิมด้วย id คอมเมนต์ใน `customData` ไม่ใช่เลขเฟรม Marker ที่วางแล้ว
อยู่ตรงที่ Resolve เลื่อนไป อัปเดตแค่ข้อความกับสี ลองกับ Marker ที่อ่านจาก Resolve หลัง ripple แล้ว
ไม่มีการลบหรือใส่ใหม่

ข้อจำกัด: คอมเมนต์ใหม่หลังตัดต่อใช้เลขเฟรมของคลิป จึงอาจคลาด (แผงต้องแสดงคำเตือนความยาวไม่ตรง);
Marker ที่เจ้าของลบเองจะถูกใส่กลับที่เฟรมของคลิป

## จากในแผงจริง (JavaScript API, 2026-12-28)

ลองกับไทม์ไลน์ 24 fps ใน Resolve Studio 21.2.2 และเทียบกับ Python API

- `GetMarkers()` คืนเลขเฟรม **น้อยกว่าจริง 1** (Marker ที่ 1081 อ่านได้ 1080) แต่ `AddMarker` และ
  `DeleteMarkerAtFrame` ใช้เลขจริง Python API ไม่เป็น ผลคือพอแก้คอมเมนต์จะลบตัวเก่าไม่โดนและได้ Marker ซ้ำ
- `lib/markers.js` วัดค่าคลาดเองด้วย Marker ชั่วคราว ไม่ได้บวก 1 ตายตัว
- รุ่น 0.1.1 ลองในแผงจริงแล้ว: ใส่ 5 อัน ติ๊กแก้แล้ว/เอาออก ตอบกลับ เพิ่มระหว่างซิงก์ และกดให้ playhead ไป ตรงเฟรมทุกอัน ไม่มีตัวซ้ำ
- `WorkflowIntegration.Initialize` ค้างถ้าไม่ได้เปิดจากเมนูใน Resolve จึงทดสอบนอกแผงไม่ได้
- หน้าต่างแผงไปอยู่หลัง Resolve ได้ และกดเมนูซ้ำไม่ดึงกลับมา (`Failed to bring plugin to front`)
  รุ่น 0.1.2 จึงตั้ง `alwaysOnTop` หน้าต่างแผงอยู่ชั้น 3 ส่วนหน้าต่างหลักของ Resolve อยู่ชั้น 0

## ยังไม่ได้ทดลอง

- ripple จากการตัดด้วยมือใน UI
- เรียก API จากในปลั๊กอิน: ตาม README ของ Blackmagic มีทั้งแบบ `GetResolve()` (คืนค่าทันที)
  และ `GetResolvePromise()` (คืน promise) โค้ด `syncOnce` ใช้ `await` จึงรับได้ทั้งสองแบบ
- การติดตั้งปลั๊กอิน: โฟลเดอร์ `Workflow Integration Plugins` เป็นของ root ต้องใช้ `sudo`
