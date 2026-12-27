# Grow or Die

เกม 3D สำหรับไลฟ์ TikTok กินให้เต็มหลอด รอดให้ครบ 5 วินาที แล้วรับ 1 Win คนดูส่งของขวัญมาแกล้งหรือช่วยได้

**เล่นเลย:** https://hatalu.github.io/grow-or-die/

## เชื่อม TikTok Live

เลือกทางใดทางหนึ่ง ทั้งสองทางใช้แค่ชื่อผู้ใช้ TikTok ไม่ต้องใช้รหัสผ่าน

**1. เล่นจากหน้าเว็บ**
1. สมัครฟรีที่ [eulerstream.com](https://www.eulerstream.com) แล้วสร้าง API Key
2. เริ่มไลฟ์ใน TikTok
3. เปิดเกม กด **ตั้งค่า** ใส่ชื่อหลัง @ กับคีย์ แล้วกด **เชื่อมต่อ**

คีย์เก็บไว้ในเบราว์เซอร์ของคุณ และส่งไปที่ Euler Stream เท่านั้น

**2. เล่นจากเครื่องตัวเอง (Windows) ไม่ต้องใช้คีย์**
1. ติดตั้ง [Node.js](https://nodejs.org) 20 ขึ้นไป
2. กด **Code > Download ZIP** แล้วแตกไฟล์
3. ดับเบิลคลิก `play.bat` และเปิดหน้าต่างดำค้างไว้
4. เริ่มไลฟ์ แล้วใส่ชื่อหลัง @ ในหน้าตั้งค่า

## หมายเหตุ

การเชื่อมต่อใช้ [TikTok-Live-Connector](https://github.com/zerodytrash/TikTok-Live-Connector) และ [Euler Stream](https://www.eulerstream.com) ซึ่งไม่ใช่ของทางการ TikTok รูปของขวัญเป็นของ TikTok และโหลดจากเซิร์ฟเวอร์ของ TikTok โดยตรง

ทดสอบโค้ด: `npm install` แล้ว `npm test`
