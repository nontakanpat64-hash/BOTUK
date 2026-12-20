# Game Schedule Bot V3

Discord game-event schedule bot with a live web dashboard. This is a clean project and does not use Discord webhooks.

## Features
- Thai Discord slash commands: `/เปิดประเทศ`, `/ตาราง`, `/รอบถัดไป`, `/ตั้งค่ารอบ`, `/รีเซ็ต`
- Configurable event categories and intervals
- Five default schedule categories carried over as editable starting values
- Automatic Discord reminders 3 minutes before each event and at its start, including Airdrop
- Automatic schedule reset at 06:00 and 18:00 Thailand time
- Web dashboard at `/`, JSON API at `/api/state`, health endpoint at `/health`
- One aiohttp web server, started once, bound to `0.0.0.0:$PORT`

## Local run
1. Install Python 3.10+.
2. `pip install -r requirements.txt`
3. Run `python bot.py`. On the first local run, the program securely asks for your Bot Token (input is hidden) and saves it to `.env`. Later runs do not require entering it again.

## Render (แนะนำให้ Deploy ด้วย Blueprint)
1. Push ไฟล์และโฟลเดอร์ทั้งหมดใน ZIP ขึ้น GitHub ที่ระดับ root ของ repository
2. ใน Render เลือก **New > Blueprint** แล้วเลือก repository นี้ เพื่อให้ Render อ่าน `render.yaml`
3. ใช้แผน **Starter หรือสูงกว่า** เพื่อให้ Web Service ทำงานต่อเนื่องและรองรับ Persistent Disk (Free instance อาจ sleep และไม่มี Persistent Disk)
4. กรอก Environment Variables ที่ Render ขอ ได้แก่ `DISCORD_BOT_TOKEN`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_REDIRECT_URI` และ `ADMIN_PASSWORD`
5. ตั้ง `DISCORD_REDIRECT_URI` เป็น `https://ชื่อบริการของคุณ.onrender.com/auth/discord/callback` และเพิ่ม URL เดียวกันใน Discord Developer Portal > OAuth2 > Redirects
6. เชิญบอทเข้าเซิร์ฟเวอร์ด้วย scopes `bot` และ `applications.commands` พร้อมสิทธิ์ View Channel, Send Messages และ Embed Links; ให้บอทมีสิทธิ์ Mention Role หรือเปิด Mentionable ให้ Role `@UK`
7. เปิด `/health` ต้องได้ `status: ok` และตรวจ `bot_ready: true` หลังบอทเชื่อม Discord สำเร็จ

`render.yaml` จะสร้าง Persistent Disk ที่ `/var/data` และเก็บ `bot_state.json` รวมถึงไฟล์อัปโหลดไว้ที่นั่น เพื่อไม่ให้ข้อมูลหายเมื่อมีการ Deploy ใหม่

## Important
- Slash commands do not require Message Content Intent. This project intentionally does not enable it.
- Voice dependencies (PyNaCl / dave) are not needed because this bot has no voice features.
- No Discord webhook is used.
- The default schedule values are starting values based on the earlier schedule. Change them with `/ตั้งค่ารอบ`.
- Local JSON state is stored in `bot_state.json`. On Render's free ephemeral filesystem, state may be lost when the service is replaced/redeployed. Use a persistent disk or external database if durable state is required.
- Never commit `.env` or share your bot token. If a token has been exposed, reset it in the Discord Developer Portal.


## การแจ้งเตือนเวอร์ชันปรับธีม Unknown
- Discord Bot แจ้งเตือนก่อนกิจกรรมเริ่ม 2 นาที และแจ้งอีกครั้งเมื่อถึงเวลาเริ่ม
- Dashboard มีปุ่มเปิด/ปิดเสียงแจ้งเตือนในเบราว์เซอร์ ต้องกดเปิดเสียงอย่างน้อยหนึ่งครั้งหลังเปิดหน้าเว็บ
- หน้าเว็บใช้ธีมขาวดำ Gothic และหัวเรื่อง “กิจกรรมเมือง Private แก๊ง Unknown”
- เสียงบนหน้าเว็บทำงานขณะเปิดหน้า Dashboard อยู่เท่านั้น และขึ้นอยู่กับการอนุญาตเสียงของเบราว์เซอร์

## ระบบเสียงประกาศบน Dashboard

- เปิดหน้า Dashboard แล้วกด **เปิดเสียงแจ้งเตือน** เพื่ออนุญาตเสียงในเบราว์เซอร์
- ระบบพูดชื่อกิจกรรมถัดไปเป็นภาษาไทยทุก 3 นาที
- พูดเตือนก่อนเริ่มกิจกรรม 2 นาที และพูดอีกครั้งเมื่อถึงเวลาเริ่ม
- ใช้ปุ่ม **ทดสอบเสียงพูด** เพื่อตรวจสอบเสียงได้
- ต้องเปิดหน้า Dashboard ค้างไว้ และเบราว์เซอร์ต้องไม่ถูกปิดหรือพักแท็บ
- เสียงพูดใช้ความสามารถ Text-to-Speech ของเบราว์เซอร์ หากไม่มีเสียงภาษาไทยติดตั้ง อาจใช้เสียงสำรองของระบบ

กิจกรรมที่ผ่านมาในตารางจะแสดงแบบจาง ส่วนกิจกรรมถัดไปจะแสดงตัวหนาและพื้นสว่างเพื่อให้เห็นชัดเจน


## การจัดตารางแนวนอนและแก้ชื่อหมวด

- Dashboard เรียงการ์ดหมวดกิจกรรมเป็นแนวนอนจากซ้ายไปขวา สามารถเลื่อนในแนวนอนได้เมื่อมีหลายหมวด
- บนหน้าจอมือถือ การ์ดจะแสดงทีละส่วนและเลื่อนแนวนอนได้
- แก้ชื่อหมวดจาก “กล่องเทีย” เป็น “กล่องเทียร์” ในคำสั่งและหน้า Dashboard
- เมื่อเปิดระบบด้วยไฟล์สถานะเก่าที่มีชื่อ “กล่องเทีย” ระบบจะย้ายชื่อเป็น “กล่องเทียร์” โดยคงเวลารอบเดิมไว้


## ตั้งค่า Discord Token แบบไม่ต้องใช้คำสั่ง set (Windows)

- ติดตั้งแพ็กเกจด้วย `pip install -r requirements.txt`
- รัน `python bot.py` ได้เลย
- ครั้งแรกโปรแกรมจะถาม Bot Token แบบซ่อนตัวอักษรขณะพิมพ์ และบันทึกลงไฟล์ `.env` ให้อัตโนมัติ
- ครั้งถัดไปเพียงรัน `python bot.py` ไม่ต้องใช้คำสั่ง `set` และไม่ต้องป้อน Token ซ้ำ
- เก็บไฟล์ `.env` ไว้ในโฟลเดอร์โปรเจกต์ ห้ามส่งให้ผู้อื่นหรืออัปโหลดขึ้น GitHub


## แก้ไข Render: dashboard/assets ไม่พบ
- ต้องอัปโหลดทั้งโฟลเดอร์ `dashboard/` พร้อม `index.html` และ `assets/` ไปยัง GitHub
- เวอร์ชันนี้สร้าง `dashboard/assets/` ให้อัตโนมัติหากไม่มี เพื่อไม่ให้เว็บล้มตอนเริ่มระบบ
- หากไฟล์ภาพ `uk-mark.png` หรือ `unknown-art.jpg` ไม่ได้ถูก commit ขึ้น GitHub รูปโลโก้/ลายน้ำจะไม่แสดง แต่บอทและ Dashboard จะยังเริ่มทำงานได้


## Render deploy layout (สำคัญ)
- แตก ZIP นี้แล้วให้อัปโหลด "ไฟล์และโฟลเดอร์ภายใน ZIP" ขึ้น GitHub ที่ระดับ root ของ repository โดยตรง
- ต้องเห็น `bot.py`, `requirements.txt`, `render.yaml` และโฟลเดอร์ `dashboard/` อยู่ระดับเดียวกัน
- ใน Render ให้ตั้ง Root Directory เป็นค่าว่าง (หรือ `.`), Build Command เป็น `pip install -r requirements.txt` และ Start Command เป็น `python bot.py`
- เพิ่ม `DISCORD_BOT_TOKEN` ใน Render Environment Variables เอง ห้ามอัปโหลด `.env` ขึ้น GitHub


## UNKNOWN Country Timer - maintenance update
- Dashboard shows Discord connection status separately from web availability.
- Temporary Discord Gateway disconnects no longer erase the saved event schedule.
- HTTP 429 login cooldown is saved in bot_state.json and honored after a process restart.
- Keep the service running during a Discord 429 cooldown. Do not repeatedly restart it.
- Dashboard Thai speech uses a Thai voice only; if no Thai voice is installed, it reports that clearly instead of speaking English.
- Browser speech does not require PyNaCl or Discord voice dependencies.

## IMPORTANT TOKEN SECURITY
- Never upload .env to GitHub or share it in a ZIP.
- The project archive supplied for this repair contained a populated .env file. Treat that token as compromised: reset/regenerate the bot token in Discord Developer Portal immediately, then update DISCORD_BOT_TOKEN in your hosting environment.
- This ZIP intentionally excludes .env. Use .env.example locally or set DISCORD_BOT_TOKEN in your hosting provider's environment settings.
- If HTTP 429 appears, respect Discord's Retry-After cooldown. This code cannot remove a rate limit imposed by Discord; Discord clears it after the specified wait.


Dashboard update (2026-12-18): the opening page is now the live Activity Schedule, replacing the former Home page. The monochrome UNKNOWN theme is retained. Schedule cards expose a Check-in action only during the 30-minute attendance window.

## Dashboard modules and admin access
- The dashboard includes Schedule, Check-in, Lineup, Leave, Payments/Items, Resources, Gang Warehouse, Reports, and Settings.
- Lineup, Leave, Payments/Items, Resources, Gang Warehouse, and Settings support persistent create, edit, and delete records stored in `bot_state.json`.
- Only authenticated admins can add, edit, or delete members and module records. Member attendance selection remains available from the public dashboard.
- Set the environment variable `ADMIN_PASSWORD` to a long, unique password before deployment. There is intentionally no default admin password.
- Set `COOKIE_SECURE=1` when serving over HTTPS. Admin login uses an HttpOnly, SameSite=Strict session cookie; sessions expire after 12 hours and are cleared when the process restarts.
- Image attachments accept JPG, PNG, WEBP, or GIF up to 5 MB and are stored in `dashboard/uploads/`. Module record changes remain admin-only. Event evidence can be attached while the event's 30-minute check-in window is open.
- Attendance records are validated server-side against the actual generated event schedule and 30-minute window.
- Reports summarize recorded attendance and can be exported as CSV.
- Set `DISCORD_BOT_TOKEN` and `ADMIN_PASSWORD` in Render Environment Variables. Do not commit `.env`.
- JSON state and uploaded images are local files. On Render, attach a persistent disk and mount it to this project directory if data and images must survive redeploys. For multi-instance or higher-volume use, move state and uploads to a database/object-storage service.
- Public attendance currently lets a user choose a member from the roster; it does not verify the member's Discord identity. Add Discord OAuth/member authentication before using it where identity assurance is required.

============================================================
1GOODVINZ GANG - EVENT LINKED MODULES (UPDATED)
============================================================

The schedule generated by /เปิดประเทศ is now the source of event IDs used by
Lineup and Leave. Each event ID is stored as: <category>|<unix timestamp>.
The dashboard refreshes the live schedule every 5 seconds and structured module
data every 15 seconds.

LINEUP
- Admin creates a lineup and selects an event directly from the live schedule.
- Admin assigns current members as starters or reserves and can attach an image.
- Admin can edit or delete saved lineups.
- Lineups remain associated with the exact scheduled event round.

LEAVE
- A member can submit a leave request by selecting their member entry, one or
  more scheduled events, a date range, and a reason.
- Admin can approve, reject, or delete leave requests.

PAYMENTS / GOODS
- Admin creates a payment/goods room with type, amount/item, due date, linked
  event, and instructions.
- A member submits an amount/note and an image proof.
- Admin reviews the proof and marks it received or rejected.

WAREHOUSE
- Admin creates and edits inventory items, including category, unit, details,
  and optional image.
- Admin records stock-in and stock-out movements. Stock cannot be reduced below
  zero. Each movement is retained in the movement history.

ACCESS CONTROL
- Create/edit/delete and approval actions are protected by server-side admin
  session checks. Hiding admin controls in the browser is not the only control.
- Member leave requests and payment proofs are intentionally available without
  admin login. At this version, the member is selected from the roster; this is
  not identity verification. Before opening the dashboard to the public, add
  Discord OAuth/member identity verification so one member cannot submit on
  behalf of another.
- Attendance behavior is retained from the existing checker.

PERSISTENCE / DEPLOYMENT
- State is stored in bot_state.json. Uploaded images are stored under
  dashboard/uploads. Use persistent disk storage for both when deploying.
- Back up bot_state.json and dashboard/uploads before replacing the app.
- Set ADMIN_PASSWORD in the hosting Environment (or local .env). Never commit
  the real .env file. For HTTPS deployments set COOKIE_SECURE=1; for localhost
  use COOKIE_SECURE=0.
- The Discord bot must be connected and /เปิดประเทศ must have been run for
  event-linked forms to show the current event schedule.

VALIDATION PERFORMED
- Python source compiled successfully with py_compile.
- Dashboard JavaScript passed Node syntax validation.
- Live Discord, browser, and deployment integration tests were not run in this
  environment. Install requirements.txt and test on a staging server first.


============================================================
REAL-TIME DASHBOARD SYNC
============================================================
- Schedule, member roster, attendance, and report summary refresh every 2 seconds.
- Lineup, leave, payment/goods, and warehouse data refresh every 3 seconds.
- Other module records refresh every 4 seconds.
- Updates are automatic across browsers without manual reload. This is near-real-time
  polling (not a persistent WebSocket push connection); normal network/server delay applies.
- Browser requests bypass HTTP cache and overlapping refreshes are prevented.

============================================================
DISCORD LOGIN REQUIRED (NEW)
============================================================
- Every dashboard API (except OAuth bootstrap, member binding, and health) now
  requires an authenticated Discord OAuth2 session.
- Users must log in with Discord before using the dashboard, then bind their
  Discord account to one roster member. Each roster member can be linked to
  only one Discord account, and each Discord account can link only one member.
- Attendance, leave requests, payment submissions, and warehouse movements
  use the member ID linked to the logged-in Discord account; a client cannot
  choose another member ID to submit on behalf of someone else.
- Only an admin session can view or revoke member-account bindings. To change
  a binding, an admin first revokes it; the user can then bind the correct name.
- Configure DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, DISCORD_REDIRECT_URI,
  ADMIN_PASSWORD, DISCORD_BOT_TOKEN, and COOKIE_SECURE in the environment.
- Add the exact DISCORD_REDIRECT_URI value under Discord Developer Portal >
  OAuth2 > Redirects. Enable the `identify` scope (the app requests it).
- For localhost use COOKIE_SECURE=0 and a localhost redirect URI. For HTTPS,
  including Cloudflare Tunnel, use COOKIE_SECURE=1 and the public HTTPS callback
  URL. If a Quick Tunnel URL changes, update both the environment variable and
  Discord OAuth2 Redirects to match the new URL.
- Discord OAuth sessions are held in memory and expire after seven days; a
  process restart signs users out. No Discord OAuth access token is sent to the
  browser or stored in bot_state.json.
- Copy .env.example to .env and fill values locally. Never upload .env to GitHub
  or share it. If a Client Secret or Bot Token was shown publicly, regenerate it.


## Login name registration and full system reset (2026-12-18)
- After Discord OAuth login, every member must enter their own display name before accessing the dashboard. The server validates the name and binds it to that Discord account; the same account cannot register twice and duplicate names are rejected.
- Admins can use Settings > Reset All to erase members, Discord bindings, attendance, active schedule, module records, warehouse history, and uploaded images. The reset preserves source code, environment configuration, configured schedule intervals, and the Discord notification channel.
- The supplied project state has been initialized clean: member and activity data and uploaded user images are cleared.

## ตั้งค่าห้องแจ้งเตือนและ Role @UK (จำเป็น)
1. เข้าสู่ระบบ Dashboard ด้วยบัญชีแอดมิน
2. ไปที่ **ตั้งค่า > ตั้งค่าแจ้งเตือน Discord**
3. ใส่ Discord Channel ID ของห้องเป้าหมาย และ Role ID ของ Role `@UK` แล้วกดบันทึก
4. เปิด Developer Mode ใน Discord เพื่อ Copy ID ได้จากเมนูคลิกขวาที่ห้องและ Role
5. ให้บอทมีสิทธิ์ View Channel และ Send Messages; เปิด **Mentionable** ให้ Role `@UK` หรือให้บอทมีสิทธิ์ Mention @everyone, @here, and All Roles

ระบบจะไม่ส่งการแจ้งเตือนหากยังไม่ได้ตั้ง Channel ID และ Role ID ที่ถูกต้อง เพื่อป้องกันการส่งผิดห้องหรือส่งข้อความที่ไม่ได้แท็ก Role จริง ทุกข้อความใช้ Role Mention ของ Discord (`<@&ROLE_ID>`) และจำกัด Allowed Mentions ให้แท็กเฉพาะ Role ที่ตั้งไว้


## Render Free configuration (December 2026)
- This free configuration does not attach a Persistent Disk.
- STATE_PATH uses /tmp/bot_state.json and UPLOADS_DIR uses /tmp/unknown-discord-uploads.
- The application also falls back to /tmp automatically if a configured data path is not writable.
- IMPORTANT: Render Free uses ephemeral storage. Schedule state and uploaded files can be lost after restart, redeploy, or instance replacement.
- Render Free web services can spin down after inactivity. A Discord Gateway bot may disconnect while the service is asleep, so this plan cannot guarantee uninterrupted 24/7 Discord reminders.


## Gang Delivery module
The former check-in page is repurposed as Gang Delivery. Each loop requires a pasted image, at least one attending member, and one or more goods with positive integer quantities (ปูน, น้ำมัน, อคิลิค, ซ่อมไฟ, เงินแดง). Weekly reports summarize loops, member participation, and per-good totals. CSV export is available to admins.


V11: เพิ่มปุ่มสรุปยอดตอนนี้ (ทดลอง) ในหน้ารายงานสำหรับแอดมิน กดดูยอดปัจจุบันได้ตลอดเวลาโดยไม่ปิดรอบสัปดาห์ การตัดยอดอัตโนมัติวันอาทิตย์ 18:00 น. ยังคงเดิม

## V12 – Fix weekly price save
- Weekly price saving now uses one administrator-only bulk API request for the selected week.
- The server validates the prices and recalculates all matching delivery loops using tagged attendees.
- The dashboard shows a saving state and clear success/error feedback, then fetches a fresh report snapshot.
- Blank price fields keep their existing saved prices; zero remains a valid explicit price.
