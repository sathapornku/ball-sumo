# BALL SUMO — วิธีเอาขึ้นเว็บ (Render)

ทำเหมือนเกมรถแข่ง แต่ให้สร้างเป็นเว็บใหม่แยกต่างหาก

## 1) อัปไฟล์ขึ้น GitHub
1. เข้า github.com แล้วกด **New repository** ตั้งชื่อ เช่น `ball-sumo`
2. กด **uploading an existing file**
3. แตกไฟล์ zip ก่อน แล้วลากไฟล์ทั้งหมดในโฟลเดอร์ `ball-sumo` ลงไป
   - `server.js`
   - `package.json`
   - โฟลเดอร์ `public` (ข้างในมี `index.html`)
4. กด **Commit changes**

## 2) สร้างเว็บบน Render
1. เข้า render.com → **New +** → **Web Service**
2. เลือก repository `ball-sumo`
3. ตั้งค่า:
   - Runtime: **Node**
   - Build Command: `npm install`
   - Start Command: `npm start`
   - Instance Type: **Free**
4. กด **Create Web Service** แล้วรอจนขึ้นว่า **Live**
5. จะได้ลิงก์ เช่น `https://ball-sumo-xxxx.onrender.com` ส่งให้เพื่อนเล่นได้เลย

## วิธีเล่น
- เปิดลิงก์ → ใส่ชื่อ → เลือกบอล → กด **PLAY** เพื่อเข้าห้องรอ
- ทุก 10 วินาทีจะเริ่มรอบใหม่ ทุกคนในห้องรอได้เล่นพร้อมกัน
- กด − / + เพื่อเลือกจำนวนบอท (0–7)
- เลือกทีม Red / Blue ในห้องรอ (ใช้ตอนสุ่มได้โหมด Team Battle บอทจะเข้าทีมที่คนน้อยกว่า)
- โหมดที่สุ่มได้: Normal, No Item, Juggernaut, Bomb Drop, Team Battle, Spin
- คนที่เข้ามาตอนกำลังแข่งจะดูคนอื่นแข่งก่อน แล้วได้เล่นรอบถัดไป
- มือถือ: แตะค้างตรงไหนของจอก็ได้เพื่อใช้จอยสติ๊ก, ปุ่ม DASH, ปุ่มไอเท็ม
- คอม: WASD หรือลูกศร, Space = Dash, E = ใช้ไอเท็ม

## หมายเหตุ
- Render แบบฟรีจะหลับถ้าไม่มีคนเล่นนานๆ คนแรกที่เข้าอาจต้องรอประมาณ 1 นาที
- ถ้าจะแก้เกม แก้ไฟล์ใน GitHub แล้ว Render จะอัปเดตเว็บให้เองอัตโนมัติ
