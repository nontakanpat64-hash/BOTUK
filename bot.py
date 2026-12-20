import os
import json
import asyncio
import logging
import getpass
import uuid
import secrets
import hashlib
from datetime import datetime, date, time, timedelta
from zoneinfo import ZoneInfo

import discord
from discord import app_commands
from discord.ext import commands, tasks
from aiohttp import web
from dotenv import load_dotenv

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
load_dotenv(os.path.join(BASE_DIR, ".env"))

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
log = logging.getLogger("game-schedule-bot")

TZ = ZoneInfo("Asia/Bangkok")
TOKEN = os.getenv("DISCORD_BOT_TOKEN")
HOST = "0.0.0.0"
PORT = int(os.getenv("PORT", "10000"))
STATE_PATH = os.getenv("STATE_PATH", os.path.join(BASE_DIR, "bot_state.json"))
UPLOADS_DIR = os.getenv("UPLOADS_DIR", os.path.join(BASE_DIR, "dashboard", "uploads"))

# Render Free instances do not provide a persistent disk at /var/data.
# If configured paths are unavailable, fall back to writable temporary storage
# so the bot can still start. Files in /tmp may be lost after restart/redeploy.
try:
    os.makedirs(os.path.dirname(os.path.abspath(STATE_PATH)), exist_ok=True)
    os.makedirs(UPLOADS_DIR, exist_ok=True)
except OSError as exc:
    log.warning(
        "Configured data path is unavailable (%s). Falling back to /tmp; "
        "data and uploaded files may be lost when the instance restarts.",
        exc,
    )
    STATE_PATH = "/tmp/bot_state.json"
    UPLOADS_DIR = "/tmp/unknown-discord-uploads"
    os.makedirs(os.path.dirname(STATE_PATH), exist_ok=True)
    os.makedirs(UPLOADS_DIR, exist_ok=True)

DEFAULT_SCHEDULES = {
    "กล่องพิเศษ": {"first": 67, "interval": 67},
    "จุดขายสารสกัด": {"first": 30, "interval": 60},
    "กล่องลูป": {"first": 60, "interval": 120},
    "กล่องเทียร์": {"first": 30, "interval": 51},
    "กล่อง All": {"first": 50, "interval": 71},
}

def delivery_week_key(value):
    """Weekly delivery period: Sunday 18:00 through next Sunday 17:59 (Bangkok)."""
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            value = datetime.now(TZ)
    if value.tzinfo is None:
        value = value.replace(tzinfo=TZ)
    value = value.astimezone(TZ)
    days_since_sunday = (value.weekday() + 1) % 7
    start = value.replace(hour=18, minute=0, second=0, microsecond=0) - timedelta(days=days_since_sunday)
    if value < start:
        start -= timedelta(days=7)
    end = start + timedelta(days=7)
    return f"{start:%Y-%m-%d %H:%M} – {end:%Y-%m-%d %H:%M}"


def load_state():
    try:
        with open(STATE_PATH, "r", encoding="utf-8") as f:
            data = json.load(f)
        schedules = data.get("schedules", DEFAULT_SCHEDULES)
        # Recalculate historical week labels using the Sunday 18:00 Bangkok cutoff.
        for delivery in data.get("gang_deliveries", []):
            delivery["week"] = delivery_week_key(delivery.get("created_at"))
            delivery["player_count"] = len(delivery.get("member_ids", [])) or 1
        # Migrate the former misspelling without losing the saved schedule.
        if "กล่องเทีย" in schedules:
            schedules.setdefault("กล่องเทียร์", schedules["กล่องเทีย"])
            schedules.pop("กล่องเทีย", None)
        return {
            "start_time": data.get("start_time"),
            "start_date": data.get("start_date"),
            "channel_id": data.get("channel_id"),
            "notification_channel_id": data.get("notification_channel_id"),
            "mention_role_id": data.get("mention_role_id"),
            "last_reset_key": data.get("last_reset_key"),
            "notified": data.get("notified", []),
            "discord_retry_until": float(data.get("discord_retry_until", 0) or 0),
            "schedules": schedules,
            "members": data.get("members", []),
            "member_bindings": data.get("member_bindings", {}),
            "attendance": data.get("attendance", {}),
            "gang_deliveries": data.get("gang_deliveries", []),
            "records": data.get("records", {}),
            "event_photos": data.get("event_photos", {}),
            "lineups": data.get("lineups", []),
            "leave_requests": data.get("leave_requests", []),
            "payment_rooms": data.get("payment_rooms", []),
            "payment_submissions": data.get("payment_submissions", []),
            "warehouse_items": data.get("warehouse_items", []),
            "warehouse_moves": data.get("warehouse_moves", []),
        }
    except (OSError, json.JSONDecodeError, TypeError):
        return {
            "start_time": None, "start_date": None, "channel_id": None,
            "notification_channel_id": None, "mention_role_id": None,
            "last_reset_key": None, "notified": [], "discord_retry_until": 0,
            "schedules": DEFAULT_SCHEDULES.copy(),
            "members": [], "member_bindings": {}, "attendance": {}, "gang_deliveries": [], "records": {}, "event_photos": {},
            "lineups": [], "leave_requests": [], "payment_rooms": [],
            "payment_submissions": [], "warehouse_items": [], "warehouse_moves": [],
        }

state = load_state()

def save_state():
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(state, f, ensure_ascii=False, indent=2)
    os.replace(tmp, STATE_PATH)


def reset_system_data():
    """Wipe operational data while retaining bot configuration and schedule settings."""
    schedules = state.get("schedules", DEFAULT_SCHEDULES.copy())
    channel_id = state.get("channel_id")
    notification_channel_id = state.get("notification_channel_id")
    mention_role_id = state.get("mention_role_id")
    retry_until = float(state.get("discord_retry_until", 0) or 0)
    state.clear()
    state.update({
        "start_time": None, "start_date": None, "channel_id": channel_id,
        "notification_channel_id": notification_channel_id, "mention_role_id": mention_role_id,
        "last_reset_key": None, "notified": [], "discord_retry_until": retry_until,
        "schedules": schedules,
        "members": [], "member_bindings": {}, "attendance": {}, "records": {},
        "event_photos": {}, "lineups": [], "leave_requests": [],
        "payment_rooms": [], "payment_submissions": [],
        "warehouse_items": [], "warehouse_moves": [], "gang_deliveries": [],
    })
    uploads = UPLOADS_DIR
    os.makedirs(uploads, exist_ok=True)
    for filename in os.listdir(uploads):
        if filename == ".gitkeep":
            continue
        target = os.path.join(uploads, filename)
        if os.path.isfile(target) or os.path.islink(target):
            os.remove(target)
    save_state()


def clear_active_schedule(reason: str):
    """Clear the active event schedule when Discord is unavailable."""
    had_schedule = bool(state.get("start_time") or state.get("start_date") or state.get("notified"))
    state["start_time"] = None
    state["start_date"] = None
    state["notified"] = []
    save_state()
    if had_schedule:
        log.warning("Active schedule cleared: %s", reason)

def parse_hhmm(value: str):
    try:
        return datetime.strptime(value.strip(), "%H:%M").time()
    except (ValueError, AttributeError):
        return None

def start_datetime():
    if not state["start_time"] or not state["start_date"]:
        return None
    t = parse_hhmm(state["start_time"])
    try:
        d = date.fromisoformat(state["start_date"])
    except (ValueError, TypeError):
        return None
    return datetime.combine(d, t, tzinfo=TZ) if t else None

def next_reset_after(moment):
    candidates = []
    for offset in range(3):
        d = moment.date() + timedelta(days=offset)
        for hour in (6, 18):
            candidate = datetime.combine(d, time(hour=hour), tzinfo=TZ)
            if candidate > moment:
                candidates.append(candidate)
    return min(candidates) if candidates else None

def make_schedule():
    start = start_datetime()
    reset_at = next_reset_after(start) if start else None
    now = datetime.now(TZ)
    result = {}
    for name, cfg in state["schedules"].items():
        events = []
        i = 0
        while start and i < 1000:
            event = start + timedelta(minutes=int(cfg["first"]) + i * int(cfg["interval"]))
            if event >= reset_at:
                break
            events.append(event)
            i += 1
        result[name] = events
    # Airdrop has fixed daily Thailand-time sessions, independent of /เปิดประเทศ.
    airdrop_events = []
    for day_offset in range(-1, 3):
        d = now.date() + timedelta(days=day_offset)
        for hour in (1, 13, 21):
            event = datetime.combine(d, time(hour=hour), tzinfo=TZ)
            if event >= now - timedelta(minutes=10):
                airdrop_events.append(event)
    result["Airdrop"] = sorted(airdrop_events)
    return result, reset_at

def dashboard_data():
    now = datetime.now(TZ)
    bot_online = bot.is_ready()

    # Never serve a saved/old schedule while Discord is offline.
    if not bot_online:
        airdrop_events, _ = make_schedule()
        airdrop = airdrop_events.get("Airdrop", [])
        return {
            "ok": True,
            "bot_online": False,
            "status": "offline",
            "message": "BOT OFFLINE - ตาราง Airdrop ยังคงแสดงตามเวลาประเทศไทย",
            "now": now.isoformat(),
            "now_timestamp": int(now.timestamp()),
            "start_time": None,
            "start_date": None,
            "reset_at": None,
            "reset_label": None,
            "categories": [{
                "name": "Airdrop", "first": 0, "interval": 0, "count": len(airdrop),
                "events": [{"round": i, "time": e.strftime("%H:%M"),
                            "timestamp": int(e.timestamp()), "event_id": f"Airdrop|{int(e.timestamp())}"}
                           for i, e in enumerate(airdrop, 1)],
                "upcoming": next(({"time": e.strftime("%H:%M"), "timestamp": int(e.timestamp())}
                                  for e in airdrop if e >= now), None),
            }],
        }

    schedule, reset_at = make_schedule()
    groups = []
    for name, events in schedule.items():
        upcoming = next((e for e in events if e >= now), None)
        groups.append({
            "name": name,
            "first": state["schedules"].get(name, {}).get("first", 0),
            "interval": state["schedules"].get(name, {}).get("interval", 0),
            "count": len(events),
            "events": [{"round": i, "time": e.strftime("%H:%M"), "timestamp": int(e.timestamp()), "event_id": f"{name}|{int(e.timestamp())}"}
                       for i, e in enumerate(events, 1)],
            "upcoming": {"time": upcoming.strftime("%H:%M"), "timestamp": int(upcoming.timestamp())}
                        if upcoming else None,
        })
    return {
        "ok": True,
        "bot_online": True,
        "status": "online",
        "message": "",
        "now": now.isoformat(),
        "now_timestamp": int(now.timestamp()),
        "start_time": state["start_time"],
        "start_date": state["start_date"],
        "reset_at": reset_at.isoformat() if reset_at else None,
        "reset_label": reset_at.strftime("%H:%M · %d/%m") if reset_at else None,
        "categories": groups,
    }

ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "").strip()
ADMIN_SESSIONS = set()
MODULES = {"lineup", "leave", "payments", "resources", "warehouse", "settings"}

def is_admin(request):
    token = request.cookies.get("unknown_admin")
    return bool(token and token in ADMIN_SESSIONS)

def require_admin(request):
    if not is_admin(request):
        raise web.HTTPUnauthorized(text="กรุณาเข้าสู่ระบบแอดมินก่อน")

async def admin_login(request):
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    if not ADMIN_PASSWORD:
        raise web.HTTPServiceUnavailable(text="ยังไม่ได้ตั้งค่า ADMIN_PASSWORD ใน Environment")
    supplied = str(payload.get("password", ""))
    if not secrets.compare_digest(supplied, ADMIN_PASSWORD):
        raise web.HTTPUnauthorized(text="รหัสผ่านไม่ถูกต้อง")
    token = secrets.token_urlsafe(32)
    ADMIN_SESSIONS.add(token)
    response = web.json_response({"ok": True, "admin": True})
    response.set_cookie("unknown_admin", token, httponly=True, secure=os.getenv("COOKIE_SECURE", "0") == "1",
                        samesite="Strict", max_age=43200, path="/")
    return response

async def admin_logout(request):
    token = request.cookies.get("unknown_admin")
    if token:
        ADMIN_SESSIONS.discard(token)
    response = web.json_response({"ok": True})
    response.del_cookie("unknown_admin", path="/")
    return response

async def admin_me(request):
    return web.json_response({"admin": is_admin(request)})

async def records_api(request):
    module = request.match_info["module"]
    if module not in MODULES:
        raise web.HTTPNotFound(text="ไม่พบหมวดหมู่")
    records = state.setdefault("records", {}).setdefault(module, [])
    if request.method == "GET":
        return web.json_response({"records": records})
    require_admin(request)
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    if request.method == "POST":
        if not str(payload.get("image_url", "")).startswith("/uploads/"):
            raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพทุกครั้งก่อนบันทึก")
        title = str(payload.get("title", "")).strip()[:120]
        if not title:
            raise web.HTTPBadRequest(text="กรุณาระบุหัวข้อ")
        record = {"id": uuid.uuid4().hex, "title": title,
                  "details": str(payload.get("details", ""))[:5000],
                  "date": str(payload.get("date", ""))[:30],
                  "status": str(payload.get("status", "ปกติ"))[:40],
                  "amount": str(payload.get("amount", ""))[:40],
                  "image_url": str(payload.get("image_url", ""))[:300],
                  "updated_at": datetime.now(TZ).isoformat()}
        records.append(record)
        save_state()
        return web.json_response({"ok": True, "record": record}, status=201)
    record_id = str(payload.get("id", ""))
    record = next((r for r in records if r.get("id") == record_id), None)
    if request.method == "PUT":
        if not str(payload.get("image_url", "")).startswith("/uploads/"):
            raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพใหม่ทุกครั้งก่อนบันทึก")
        if not record:
            raise web.HTTPNotFound(text="ไม่พบรายการ")
        for key, limit in (("title",120),("details",5000),("date",30),("status",40),("amount",40),("image_url",300)):
            if key in payload:
                record[key] = str(payload[key])[:limit]
        record["updated_at"] = datetime.now(TZ).isoformat()
        save_state()
        return web.json_response({"ok": True, "record": record})
    if not record:
        raise web.HTTPNotFound(text="ไม่พบรายการ")
    records.remove(record)
    save_state()
    return web.json_response({"ok": True})

async def upload_image(request):
    reader = await request.multipart()
    field = await reader.next()
    if field is None or field.name != "image":
        raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพ")
    content_type = (field.headers.get("Content-Type") or "").lower()
    extensions = {"image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif"}
    if content_type not in extensions:
        raise web.HTTPBadRequest(text="รองรับเฉพาะ JPG, PNG, WEBP และ GIF")
    data = await field.read(decode=False)
    if not data or len(data) > 5 * 1024 * 1024:
        raise web.HTTPRequestEntityTooLarge(max_size=5*1024*1024, actual_size=len(data))
    filename = secrets.token_hex(16) + extensions[content_type]
    folder = UPLOADS_DIR
    os.makedirs(folder, exist_ok=True)
    with open(os.path.join(folder, filename), "wb") as f:
        f.write(data)
    return web.json_response({"ok": True, "url": "/uploads/" + filename})

async def dashboard_home(request):
    return web.FileResponse(os.path.join(BASE_DIR, "dashboard", "index.html"))

def close_expired_attendance(now=None):
    """Automatically mark members who did not sign within 10 minutes after start."""
    now = now or datetime.now(TZ)
    now_ts = int(now.timestamp())
    schedule, _ = make_schedule()
    changed = False
    attendance = state.setdefault("attendance", {})
    members = state.get("members", [])
    for event_name, events in schedule.items():
        for event in events:
            event_ts = int(event.timestamp())
            if now_ts <= event_ts + 600:
                continue
            event_id = f"{event_name}|{event_ts}"
            records = attendance.setdefault(event_id, {})
            for member in members:
                member_id = member.get("id")
                if member_id and member_id not in records:
                    records[member_id] = {
                        "status": "ขาด", "member_name": member.get("name", "สมาชิก"),
                        "photo_url": "", "updated_at": now.isoformat(), "auto": True,
                    }
                    changed = True
    if changed:
        save_state()

# Discord OAuth2 identity sessions (separate from the Discord bot token).
DISCORD_CLIENT_ID = os.getenv("DISCORD_CLIENT_ID", "").strip()
DISCORD_CLIENT_SECRET = os.getenv("DISCORD_CLIENT_SECRET", "").strip()
DISCORD_REDIRECT_URI = os.getenv("DISCORD_REDIRECT_URI", "").strip()
DISCORD_SESSIONS = {}
OAUTH_STATES = {}
SESSION_COOKIE = "unknown_discord_session"


def discord_user(request):
    token = request.cookies.get(SESSION_COOKIE, "")
    session = DISCORD_SESSIONS.get(token)
    if not session or session.get("expires", 0) < datetime.now().timestamp():
        if token:
            DISCORD_SESSIONS.pop(token, None)
        return None
    return session


def linked_member_id(discord_id):
    return state.setdefault("member_bindings", {}).get(str(discord_id))


@web.middleware
async def discord_auth_middleware(request, handler):
    path = request.path
    public_paths = {
        "/health", "/auth/discord/login", "/auth/discord/callback",
        "/api/auth/me", "/api/member/bind",
    }
    if path.startswith("/assets/") or path.startswith("/uploads/") or path in public_paths or path == "/":
        return await handler(request)
    if path.startswith("/api/"):
        user = discord_user(request)
        if not user:
            raise web.HTTPUnauthorized(text="กรุณาเข้าสู่ระบบด้วย Discord ก่อนใช้งาน")
        request["discord_user"] = user
        if not linked_member_id(user["id"]) and not is_admin(request) and path not in {"/api/members", "/api/admin/login"}:
            raise web.HTTPForbidden(text="กรุณาผูกบัญชี Discord กับชื่อสมาชิกก่อนใช้งาน")
    return await handler(request)


async def discord_oauth_login(request):
    if not (DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET and DISCORD_REDIRECT_URI):
        raise web.HTTPServiceUnavailable(text="กรุณาตั้งค่า DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET และ DISCORD_REDIRECT_URI")
    state_key = secrets.token_urlsafe(32)
    OAUTH_STATES[state_key] = datetime.now().timestamp() + 600
    from urllib.parse import urlencode
    params = urlencode({
        "client_id": DISCORD_CLIENT_ID,
        "redirect_uri": DISCORD_REDIRECT_URI,
        "response_type": "code",
        "scope": "identify",
        "state": state_key,
    })
    response = web.HTTPFound("https://discord.com/oauth2/authorize?" + params)
    response.set_cookie("unknown_oauth_state", state_key, httponly=True,
                        secure=os.getenv("COOKIE_SECURE", "0") == "1", samesite="Lax", max_age=600, path="/")
    raise response


async def discord_oauth_callback(request):
    code = request.query.get("code", "")
    state_key = request.query.get("state", "")
    expected = request.cookies.get("unknown_oauth_state", "")
    expires = OAUTH_STATES.pop(state_key, 0)
    if not code or not expected or not secrets.compare_digest(state_key, expected) or expires < datetime.now().timestamp():
        raise web.HTTPBadRequest(text="การยืนยัน OAuth ไม่ถูกต้องหรือหมดอายุ กรุณาลองใหม่")
    if not (DISCORD_CLIENT_ID and DISCORD_CLIENT_SECRET and DISCORD_REDIRECT_URI):
        raise web.HTTPServiceUnavailable(text="ยังไม่ได้ตั้งค่า Discord OAuth2 ใน Environment")
    import aiohttp
    timeout = aiohttp.ClientTimeout(total=20)
    async with aiohttp.ClientSession(timeout=timeout) as session:
        async with session.post("https://discord.com/api/oauth2/token", data={
            "client_id": DISCORD_CLIENT_ID,
            "client_secret": DISCORD_CLIENT_SECRET,
            "grant_type": "authorization_code",
            "code": code,
            "redirect_uri": DISCORD_REDIRECT_URI,
        }, headers={"Content-Type": "application/x-www-form-urlencoded"}) as resp:
            token_data = await resp.json(content_type=None)
            if resp.status != 200 or not token_data.get("access_token"):
                log.warning("Discord OAuth token exchange failed: HTTP %s", resp.status)
                raise web.HTTPBadGateway(text="เข้าสู่ระบบ Discord ไม่สำเร็จ กรุณาตรวจสอบ Redirect URI และ Client Secret")
        async with session.get("https://discord.com/api/users/@me", headers={
            "Authorization": "Bearer " + token_data["access_token"]
        }) as resp:
            profile = await resp.json(content_type=None)
            if resp.status != 200 or not profile.get("id"):
                raise web.HTTPBadGateway(text="ไม่สามารถอ่านบัญชี Discord ได้")
    session_token = secrets.token_urlsafe(40)
    DISCORD_SESSIONS[session_token] = {
        "id": str(profile["id"]),
        "username": str(profile.get("global_name") or profile.get("username") or "Discord User")[:100],
        "avatar": profile.get("avatar"),
        "expires": datetime.now().timestamp() + 60 * 60 * 24 * 7,
    }
    response = web.HTTPFound("/")
    response.set_cookie(SESSION_COOKIE, session_token, httponly=True,
                        secure=os.getenv("COOKIE_SECURE", "0") == "1", samesite="Lax", max_age=604800, path="/")
    response.del_cookie("unknown_oauth_state", path="/")
    raise response


async def discord_oauth_logout(request):
    token = request.cookies.get(SESSION_COOKIE, "")
    DISCORD_SESSIONS.pop(token, None)
    response = web.json_response({"ok": True})
    response.del_cookie(SESSION_COOKIE, path="/")
    response.del_cookie("unknown_admin", path="/")
    return response


async def auth_me(request):
    user = discord_user(request)
    if not user:
        return web.json_response({"authenticated": False, "needs_binding": False})
    member_id = linked_member_id(user["id"])
    member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
    if member_id and not member:
        state["member_bindings"].pop(user["id"], None)
        save_state()
        member_id = None
    return web.json_response({
        "authenticated": True, "discord": {"id": user["id"], "username": user["username"], "avatar": user.get("avatar")},
        "member": member, "needs_binding": not bool(member), "admin": is_admin(request),
    })


async def bind_member(request):
    user = discord_user(request)
    if not user:
        raise web.HTTPUnauthorized(text="กรุณาเข้าสู่ระบบด้วย Discord ก่อน")
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    name = str(payload.get("name", "")).strip()
    if not name or len(name) > 60:
        raise web.HTTPBadRequest(text="กรุณากรอกชื่อตัวเอง 1-60 ตัวอักษร")
    bindings = state.setdefault("member_bindings", {})
    if user["id"] in bindings:
        raise web.HTTPConflict(text="บัญชี Discord นี้ลงทะเบียนชื่อไว้แล้ว")
    if any(str(m.get("name", "")).casefold() == name.casefold() for m in state.get("members", [])):
        raise web.HTTPConflict(text="ชื่อนี้มีผู้ใช้แล้ว กรุณาใช้ชื่ออื่น")
    member = {"id": uuid.uuid4().hex, "name": name,
              "created_at": datetime.now(TZ).isoformat()}
    state.setdefault("members", []).append(member)
    bindings[user["id"]] = member["id"]
    save_state()
    return web.json_response({"ok": True, "member": member}, status=201)


async def system_reset_api(request):
    require_admin(request)
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    if str(payload.get("confirmation", "")) != "RESET ALL":
        raise web.HTTPBadRequest(text="กรุณายืนยันด้วยคำว่า RESET ALL")
    reset_system_data()
    # The administrator can remain signed in; every member must authenticate and register again.
    DISCORD_SESSIONS.clear()
    return web.json_response({"ok": True, "message": "รีเซ็ตข้อมูลระบบทั้งหมดแล้ว"})


async def member_bindings_api(request):
    require_admin(request)
    if request.method == "GET":
        rows = []
        for discord_id, member_id in state.setdefault("member_bindings", {}).items():
            member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
            rows.append({"discord_id": discord_id, "member_id": member_id, "member_name": member.get("name") if member else "(ไม่พบสมาชิก)"})
        return web.json_response({"bindings": rows})
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    discord_id = str(payload.get("discord_id", ""))
    if discord_id not in state.setdefault("member_bindings", {}):
        raise web.HTTPNotFound(text="ไม่พบการผูกบัญชี")
    state["member_bindings"].pop(discord_id, None)
    save_state()
    return web.json_response({"ok": True})


async def discord_settings_api(request):
    if request.method == "GET":
        require_admin(request)
        return web.json_response({
            "notification_channel_id": str(state.get("notification_channel_id") or ""),
            "mention_role_id": str(state.get("mention_role_id") or ""),
        })
    require_admin(request)
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    channel_id = clean_text(payload.get("notification_channel_id"), 30)
    role_id = clean_text(payload.get("mention_role_id"), 30)
    for value, label in ((channel_id, "Channel ID"), (role_id, "Role ID")):
        if value and not value.isdigit():
            raise web.HTTPBadRequest(text=f"{label} ต้องเป็นตัวเลข Discord ID")
    state["notification_channel_id"] = channel_id or None
    state["mention_role_id"] = role_id or None
    save_state()
    return web.json_response({"ok": True})

async def dashboard_api(request):
    close_expired_attendance()
    data = dashboard_data()
    data["members"] = [{**m, "discord_bound": m.get("id") in state.setdefault("member_bindings", {}).values()} for m in state.get("members", [])]
    data["attendance"] = state.get("attendance", {})
    data["gang_deliveries"] = state.get("gang_deliveries", [])
    data["admin"] = is_admin(request)
    user = request.get("discord_user") or discord_user(request)
    data["current_member_id"] = linked_member_id(user["id"]) if user else None
    data["current_discord"] = {"id": user["id"], "username": user["username"]} if user else None
    return web.json_response(data)

async def members_api(request):
    if request.method == "GET":
        return web.json_response({"members": [{**m, "discord_bound": m.get("id") in state.setdefault("member_bindings", {}).values()} for m in state.get("members", [])]})
    require_admin(request)
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="Invalid JSON")
    if request.method == "POST":
        name = str(payload.get("name", "")).strip()
        if not name or len(name) > 60:
            raise web.HTTPBadRequest(text="กรุณาระบุชื่อสมาชิก 1-60 ตัวอักษร")
        if any(m.get("name", "").casefold() == name.casefold() for m in state["members"]):
            raise web.HTTPConflict(text="มีสมาชิกชื่อนี้แล้ว")
        member = {"id": uuid.uuid4().hex, "name": name, "created_at": datetime.now(TZ).isoformat()}
        state["members"].append(member)
        save_state()
        return web.json_response({"ok": True, "member": member}, status=201)
    member_id = payload.get("id")
    if request.method == "PATCH":
        member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
        name = str(payload.get("name", "")).strip()
        if not member:
            raise web.HTTPNotFound(text="ไม่พบสมาชิก")
        if not name or len(name) > 60:
            raise web.HTTPBadRequest(text="กรุณาระบุชื่อสมาชิก 1-60 ตัวอักษร")
        if any(m.get("id") != member_id and str(m.get("name", "")).casefold() == name.casefold() for m in state.get("members", [])):
            raise web.HTTPConflict(text="มีสมาชิกชื่อนี้แล้ว")
        member["name"] = name
        # Keep historical records consistent with the admin's corrected member name.
        for records in state.setdefault("attendance", {}).values():
            if member_id in records: records[member_id]["member_name"] = name
        for key in ("leave_requests", "payment_submissions", "warehouse_moves"):
            for row in state.setdefault(key, []):
                if row.get("member_id") == member_id: row["member_name"] = name
        save_state()
        return web.json_response({"ok": True, "member": member})
    before = len(state["members"])
    state["members"] = [m for m in state["members"] if m.get("id") != member_id]
    state["member_bindings"] = {did: mid for did, mid in state.setdefault("member_bindings", {}).items() if mid != member_id}
    if len(state["members"]) == before:
        raise web.HTTPNotFound(text="ไม่พบสมาชิก")
    save_state()
    return web.json_response({"ok": True})

async def attendance_api(request):
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="Invalid JSON")
    event_id = str(payload.get("event_id", ""))[:200]
    user = request.get("discord_user") or discord_user(request)
    member_id = linked_member_id(user["id"]) if user else None
    status = payload.get("status")
    allowed = {"มา", "ลา", "ขาด"}
    member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
    if not event_id or not member or status not in allowed:
        raise web.HTTPBadRequest(text="ข้อมูลเช็คชื่อไม่ถูกต้อง")
    try:
        event_name, event_ts_text = event_id.rsplit("|", 1)
        event_ts = int(event_ts_text)
    except (ValueError, TypeError):
        raise web.HTTPBadRequest(text="รหัสกิจกรรมไม่ถูกต้อง")
    now_ts = int(datetime.now(TZ).timestamp())
    scheduled = any(name == event_name and int(event.timestamp()) == event_ts
                    for name, events in make_schedule()[0].items() for event in events)
    if not scheduled or not (0 <= now_ts - event_ts <= 600):
        raise web.HTTPForbidden(text="เช็คชื่อได้ตั้งแต่เวลาเริ่มกิจกรรมจนถึง 10 นาทีหลังเริ่มเท่านั้น")
    if status == "ขาด":
        raise web.HTTPForbidden(text="ระบบจะบันทึกสถานะขาดให้อัตโนมัติเมื่อหมดเวลา")
    record = state.setdefault("attendance", {}).setdefault(event_id, {})
    record[member_id] = {"status": status, "member_name": member["name"],
                         "photo_url": str(payload.get("photo_url", ""))[:300],
                         "updated_at": datetime.now(TZ).isoformat()}
    save_state()
    return web.json_response({"ok": True, "attendance": record})

async def gang_delivery_api(request):
    """Save one delivery loop with mandatory pasted photo, goods quantities and attendees."""
    if request.method != "POST":
        raise web.HTTPMethodNotAllowed(request.method, ["POST"])
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    user = request.get("discord_user") or discord_user(request)
    submitter_id = linked_member_id(user["id"]) if user else None
    submitter = next((m for m in state.get("members", []) if m.get("id") == submitter_id), None)
    if not submitter:
        raise web.HTTPForbidden(text="กรุณาผูกบัญชี Discord กับสมาชิกก่อนส่งรายการ")
    title = clean_text(payload.get("title"), 120)
    details = clean_text(payload.get("details"), 1000)
    photo_url = clean_text(payload.get("photo_url"), 300)
    member_ids = payload.get("member_ids")
    goods = payload.get("goods")
    allowed_goods = {"ปูน", "น้ำมัน", "อคิลิค", "ซ่อมไฟ", "เงินแดง", "แท่งสแตนเลส"}
    if not title:
        raise web.HTTPBadRequest(text="กรุณากรอกชื่อกิจกรรม / ลูป")
    if not photo_url.startswith("/uploads/"):
        raise web.HTTPBadRequest(text="ต้องแนบรูปหลักฐานด้วย Ctrl+V ก่อนบันทึก")
    valid_ids = {m.get("id") for m in state.get("members", [])}
    if not isinstance(member_ids, list) or not member_ids or len(set(member_ids)) != len(member_ids) or any(mid not in valid_ids for mid in member_ids):
        raise web.HTTPBadRequest(text="กรุณาติ๊กสมาชิกที่มาในลูปอย่างน้อย 1 คน")
    if not isinstance(goods, list) or not goods:
        raise web.HTTPBadRequest(text="กรุณาเลือกของที่ส่งอย่างน้อย 1 รายการ")
    clean_goods, seen = [], set()
    for item in goods:
        if not isinstance(item, dict):
            raise web.HTTPBadRequest(text="ข้อมูลรายการของไม่ถูกต้อง")
        name = clean_text(item.get("name"), 40)
        try:
            quantity = int(item.get("quantity"))
        except (TypeError, ValueError):
            quantity = 0
        if name not in allowed_goods or name in seen or quantity < 1 or quantity > 1000000:
            raise web.HTTPBadRequest(text="กรุณาตรวจสอบชนิดของและจำนวน (จำนวนต้องมากกว่า 0)")
        seen.add(name)
        # Prices are entered later by an administrator in the weekly report.
        clean_goods.append({"name": name, "quantity": quantity, "unit_price": 0,
                            "total_price": 0})
    player_count = len(member_ids)
    if player_count < 1 or player_count > 1000:
        raise web.HTTPBadRequest(text="จำนวนสมาชิกที่ถูกแท็กต้องอยู่ระหว่าง 1 ถึง 1000 คน")
    gang_percent = 50.0
    gross_total = sum(item["total_price"] for item in clean_goods)
    gang_amount = round(gross_total * gang_percent / 100, 2)
    player_pool = round(gross_total - gang_amount, 2)
    per_player = round(player_pool / player_count, 2)
    now = datetime.now(TZ)
    members_by_id = {m["id"]: m["name"] for m in state.get("members", [])}
    row = {
        "id": uuid.uuid4().hex, "title": title, "details": details,
        "goods": clean_goods, "gross_total": gross_total,
        "player_count": player_count, "gang_percent": gang_percent,
        "gang_amount": gang_amount, "player_pool": player_pool,
        "per_player": per_player, "photo_url": photo_url,
        "member_ids": member_ids, "member_names": [members_by_id[mid] for mid in member_ids],
        "submitter_id": submitter_id, "submitter_name": submitter["name"],
        "created_at": now.isoformat(), "week": delivery_week_key(now),
    }
    state.setdefault("gang_deliveries", []).append(row)
    save_state()
    return web.json_response({"ok": True, "item": row}, status=201)


async def gang_delivery_accounting_api(request):
    """Allow administrators only to set per-loop prices and split settings."""
    require_admin(request)
    delivery_id = request.match_info.get("delivery_id", "")
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    row = next((r for r in state.get("gang_deliveries", []) if r.get("id") == delivery_id), None)
    if not row:
        raise web.HTTPNotFound(text="ไม่พบรายการส่งของ")
    goods_payload = payload.get("goods")
    if not isinstance(goods_payload, list) or len(goods_payload) != len(row.get("goods", [])):
        raise web.HTTPBadRequest(text="รายการของไม่ตรงกับข้อมูลเดิม")
    prices = {str(g.get("name")): g for g in goods_payload if isinstance(g, dict)}
    clean_goods = []
    for old in row.get("goods", []):
        item = prices.get(str(old.get("name")))
        if not item:
            raise web.HTTPBadRequest(text="ข้อมูลราคาของไม่ครบ")
        try:
            unit_price = int(item.get("unit_price"))
        except (TypeError, ValueError):
            unit_price = -1
        if unit_price < 0 or unit_price > 1000000000:
            raise web.HTTPBadRequest(text=f"กรุณาตรวจสอบราคาของ {old.get('name')}")
        quantity = int(old.get("quantity", 0))
        clean_goods.append({"name": old.get("name"), "quantity": quantity,
                            "unit_price": unit_price, "total_price": quantity * unit_price})
    # Headcount is always derived from the members tagged on this delivery.
    player_count = len(row.get("member_ids", []))
    if player_count < 1:
        raise web.HTTPBadRequest(text="รายการนี้ไม่มีสมาชิกที่ถูกแท็ก จึงคำนวณส่วนแบ่งไม่ได้")
    gang_percent = 50.0
    gross_total = sum(g["total_price"] for g in clean_goods)
    gang_amount = round(gross_total * gang_percent / 100, 2)
    player_pool = round(gross_total - gang_amount, 2)
    row.update({"goods": clean_goods, "gross_total": gross_total,
                "player_count": player_count, "gang_percent": gang_percent,
                "gang_amount": gang_amount, "player_pool": player_pool,
                "per_player": round(player_pool / player_count, 2),
                "accounting_updated_at": datetime.now(TZ).isoformat()})
    save_state()
    return web.json_response({"ok": True, "item": row})


async def gang_delivery_weekly_accounting_api(request):
    """Atomically apply administrator-entered prices to every delivery in one week."""
    require_admin(request)
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    week = str(payload.get("week", ""))
    prices_payload = payload.get("prices", {})
    if not week or not isinstance(prices_payload, dict):
        raise web.HTTPBadRequest(text="กรุณาระบุสัปดาห์และราคาสินค้า")
    prices = {}
    allowed = {"ปูน", "น้ำมัน", "อคิลิค", "ซ่อมไฟ", "เงินแดง", "แท่งสแตนเลส"}
    for name, raw in prices_payload.items():
        if name not in allowed or raw in (None, ""):
            continue
        try:
            price = int(raw)
        except (TypeError, ValueError):
            raise web.HTTPBadRequest(text=f"ราคาของ {name} ต้องเป็นจำนวนเต็ม")
        if price < 0 or price > 1000000000:
            raise web.HTTPBadRequest(text=f"กรุณาตรวจสอบราคาของ {name}")
        prices[name] = price
    if not prices:
        raise web.HTTPBadRequest(text="กรุณากรอกราคาอย่างน้อย 1 ชนิด")

    rows = [r for r in state.get("gang_deliveries", []) if r.get("week") == week]
    updated = 0
    for row in rows:
        clean_goods = []
        changed = False
        for old in row.get("goods", []):
            name = str(old.get("name", ""))
            quantity = int(old.get("quantity", 0))
            unit_price = prices.get(name, int(old.get("unit_price", 0) or 0))
            if name in prices:
                changed = True
            clean_goods.append({"name": name, "quantity": quantity,
                                "unit_price": unit_price,
                                "total_price": quantity * unit_price})
        if not changed:
            continue
        player_count = len(row.get("member_ids", []))
        if player_count < 1:
            continue
        gang_percent = float(row.get("gang_percent", 50) or 50)
        gross_total = sum(g["total_price"] for g in clean_goods)
        gang_amount = round(gross_total * gang_percent / 100, 2)
        player_pool = round(gross_total - gang_amount, 2)
        row.update({"goods": clean_goods, "gross_total": gross_total,
                    "player_count": player_count, "gang_percent": gang_percent,
                    "gang_amount": gang_amount, "player_pool": player_pool,
                    "per_player": round(player_pool / player_count, 2),
                    "accounting_updated_at": datetime.now(TZ).isoformat()})
        updated += 1
    if not updated:
        raise web.HTTPBadRequest(text="ไม่พบรอบส่งของในสัปดาห์นี้ที่ตรงกับราคาที่กรอก")
    save_state()
    return web.json_response({"ok": True, "updated": updated, "week": week})


async def event_photo_api(request):
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    event_id = str(payload.get("event_id", ""))[:200]
    photo_url = str(payload.get("photo_url", ""))[:300]
    if not event_id or not photo_url.startswith("/uploads/"):
        raise web.HTTPBadRequest(text="ข้อมูลรูปกิจกรรมไม่ถูกต้อง")
    try:
        event_name, event_ts_text = event_id.rsplit("|", 1)
        event_ts = int(event_ts_text)
    except (ValueError, TypeError):
        raise web.HTTPBadRequest(text="รหัสกิจกรรมไม่ถูกต้อง")
    now_ts = int(datetime.now(TZ).timestamp())
    scheduled = any(name == event_name and int(event.timestamp()) == event_ts
                    for name, events in make_schedule()[0].items() for event in events)
    if not scheduled or not (0 <= now_ts - event_ts <= 600):
        raise web.HTTPForbidden(text="แนบรูปได้ตั้งแต่เวลาเริ่มกิจกรรมจนถึง 10 นาทีหลังเริ่มเท่านั้น")
    state.setdefault("event_photos", {})[event_id] = photo_url
    save_state()
    return web.json_response({"ok": True, "photo_url": photo_url})


def current_event_exists(event_id):
    try:
        event_name, ts = str(event_id).rsplit("|", 1)
        ts = int(ts)
    except (ValueError, TypeError):
        return False
    return any(name == event_name and int(ev.timestamp()) == ts
               for name, events in make_schedule()[0].items() for ev in events)

def clean_text(value, limit=500):
    return str(value or "").strip()[:limit]

async def modules_api(request):
    """Structured, event-linked modules used by the 1GoodVinz dashboard."""
    kind = request.match_info["kind"]
    allowed = {"lineups", "leaves", "payment-rooms", "payment-submissions", "warehouse-items", "warehouse-moves"}
    if kind not in allowed:
        raise web.HTTPNotFound(text="ไม่พบหมวดหมู่")
    key = {
        "lineups": "lineups", "leaves": "leave_requests",
        "payment-rooms": "payment_rooms", "payment-submissions": "payment_submissions",
        "warehouse-items": "warehouse_items", "warehouse-moves": "warehouse_moves",
    }[kind]
    rows = state.setdefault(key, [])
    if request.method == "GET":
        if kind in {"leaves", "payment-submissions"} and not is_admin(request):
            user = request.get("discord_user") or discord_user(request)
            own_id = linked_member_id(user["id"]) if user else None
            rows = [row for row in rows if row.get("member_id") == own_id]
        return web.json_response({"items": rows})
    try:
        payload = await request.json()
    except (json.JSONDecodeError, ValueError):
        raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")

    # Leave and payment proof are member-submittable; approval/administration remains admin-only.
    if kind == "leaves" and request.method == "POST":
        user = request.get("discord_user") or discord_user(request)
        member_id = linked_member_id(user["id"]) if user else None
        member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
        # Leave requests are date-based and are no longer tied to specific activities.
        if not member:
            raise web.HTTPBadRequest(text="กรุณาเลือกสมาชิก")
        row = {"id": uuid.uuid4().hex, "member_id": member_id, "member_name": member["name"],
               "event_ids": [],
               "start_date": clean_text(payload.get("start_date"), 20), "end_date": clean_text(payload.get("end_date"), 20),
               "reason": clean_text(payload.get("reason"), 1000), "status": "รอตรวจสอบ",
               "created_at": datetime.now(TZ).isoformat()}
        rows.append(row); save_state()
        return web.json_response({"ok": True, "item": row}, status=201)

    if kind == "payment-submissions" and request.method == "POST":
        user = request.get("discord_user") or discord_user(request)
        member_id = linked_member_id(user["id"]) if user else None
        member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
        room_id = clean_text(payload.get("room_id"), 80)
        room = next((r for r in state.get("payment_rooms", []) if r.get("id") == room_id), None)
        image_url = clean_text(payload.get("image_url"), 300)
        if not member or not room or not image_url.startswith("/uploads/"):
            raise web.HTTPBadRequest(text="กรุณาเลือกสมาชิก/รายการ และแนบหลักฐาน")
        row = {"id": uuid.uuid4().hex, "room_id": room_id, "member_id": member_id,
               "member_name": member["name"], "amount": clean_text(payload.get("amount"), 60),
               "note": clean_text(payload.get("note"), 500), "image_url": image_url,
               "status": "รอตรวจรับ", "created_at": datetime.now(TZ).isoformat()}
        state["payment_submissions"].append(row); save_state()
        return web.json_response({"ok": True, "item": row}, status=201)

    require_admin(request)
    if request.method == "POST":
        now = datetime.now(TZ).isoformat()
        if kind == "lineups":
            if not clean_text(payload.get("image_url"), 300).startswith("/uploads/"):
                raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพทุกครั้งก่อนบันทึกไลน์อัพ")
            house = clean_text(payload.get("house"), 2)
            if house:
                member_ids = payload.get("member_ids", [])
                valid_ids = {m.get("id") for m in state.get("members", [])}
                occupied = {mid for x in state.get("lineups", []) for mid in x.get("member_ids", [])}
                if house not in {"1","2","3","4","5","6"} or not isinstance(member_ids, list) or len(member_ids) > 5 or len(set(member_ids)) != len(member_ids) or any(x not in valid_ids for x in member_ids):
                    raise web.HTTPBadRequest(text="ข้อมูลบ้านไม่ถูกต้อง: เลือกบ้าน 1-6 และสมาชิกไม่เกิน 5 คน")
                existing = next((x for x in rows if str(x.get("house","")) == house), None)
                if existing: raise web.HTTPConflict(text="บ้านนี้มีข้อมูลแล้ว กรุณาแก้ไขข้อมูลเดิม")
                other_house_members = {mid for x in rows for mid in x.get("member_ids", [])}
                if any(mid in other_house_members for mid in member_ids): raise web.HTTPBadRequest(text="สมาชิกบางคนอยู่ในบ้านอื่นแล้ว")
                row = {"id": uuid.uuid4().hex, "house": house, "member_ids": member_ids,
                       "title": clean_text(payload.get("title"), 120),
                       "image_url": clean_text(payload.get("image_url"), 300), "updated_at": now}
            else:
                event_id = clean_text(payload.get("event_id"), 200)
                if not current_event_exists(event_id): raise web.HTTPBadRequest(text="กิจกรรมไม่อยู่ในตารางปัจจุบัน")
                starters = payload.get("starters", []); reserves = payload.get("reserves", [])
                valid_ids = {m.get("id") for m in state.get("members", [])}
                if not isinstance(starters, list) or not isinstance(reserves, list) or any(x not in valid_ids for x in starters + reserves) or set(starters) & set(reserves):
                    raise web.HTTPBadRequest(text="รายชื่อไลน์อัพไม่ถูกต้อง")
                row = {"id": uuid.uuid4().hex, "event_id": event_id, "title": clean_text(payload.get("title"), 120),
                       "starters": starters[:60], "reserves": reserves[:60], "positions": payload.get("positions", {}) if isinstance(payload.get("positions", {}), dict) else {},
                       "image_url": clean_text(payload.get("image_url"), 300), "updated_at": now}
        elif kind == "payment-rooms":
            title = clean_text(payload.get("title"), 120)
            if not title: raise web.HTTPBadRequest(text="กรุณาระบุชื่อรายการ")
            row = {"id": uuid.uuid4().hex, "title": title, "type": clean_text(payload.get("type"), 30) or "ส่งเงิน",
                   "amount": clean_text(payload.get("amount"), 80), "due_date": clean_text(payload.get("due_date"), 30),
                   "event_id": clean_text(payload.get("event_id"), 200), "details": clean_text(payload.get("details"), 1000),
                   "created_at": now}
        elif kind == "warehouse-items":
            if not clean_text(payload.get("image_url"), 300).startswith("/uploads/"):
                raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพทุกครั้งก่อนบันทึกคลัง")
            title = clean_text(payload.get("title"), 120)
            try: quantity = max(0, int(payload.get("quantity", 0)))
            except (TypeError, ValueError): raise web.HTTPBadRequest(text="จำนวนเริ่มต้นไม่ถูกต้อง")
            if not title: raise web.HTTPBadRequest(text="กรุณาระบุชื่อสิ่งของ")
            row = {"id": uuid.uuid4().hex, "title": title, "category": clean_text(payload.get("category"), 60),
                   "quantity": quantity, "unit": clean_text(payload.get("unit"), 30) or "ชิ้น",
                   "details": clean_text(payload.get("details"), 1000), "image_url": clean_text(payload.get("image_url"), 300),
                   "created_at": now, "updated_at": now}
        else:
            raise web.HTTPMethodNotAllowed(request.method, ["GET", "POST", "PATCH", "DELETE"])
        rows.append(row); save_state()
        return web.json_response({"ok": True, "item": row}, status=201)

    if request.method in ("PATCH", "DELETE"):
        item_id = clean_text(payload.get("id"), 80)
        row = next((r for r in rows if r.get("id") == item_id), None)
        if not row: raise web.HTTPNotFound(text="ไม่พบรายการ")
        if request.method == "DELETE":
            rows.remove(row); save_state(); return web.json_response({"ok": True})
        if kind == "leaves":
            status = clean_text(payload.get("status"), 40)
            if status not in ("อนุมัติ", "ไม่อนุมัติ", "ยกเลิก"): raise web.HTTPBadRequest(text="สถานะไม่ถูกต้อง")
            row["status"] = status
        elif kind == "payment-submissions":
            status = clean_text(payload.get("status"), 40)
            if status not in ("รับแล้ว", "รอตรวจรับ", "ปฏิเสธ"): raise web.HTTPBadRequest(text="สถานะไม่ถูกต้อง")
            row["status"] = status
        elif kind == "warehouse-items":
            if "quantity" in payload or "title" in payload or "category" in payload:
                if not clean_text(payload.get("image_url"), 300).startswith("/uploads/"):
                    raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพใหม่ทุกครั้งก่อนบันทึกคลัง")
            for field, limit in (("title",120),("category",60),("unit",30),("details",1000),("image_url",300)):
                if field in payload: row[field] = clean_text(payload[field], limit)
            if "quantity" in payload:
                try: new_qty = int(payload["quantity"])
                except (TypeError, ValueError): raise web.HTTPBadRequest(text="จำนวนไม่ถูกต้อง")
                old_qty = int(row.get("quantity", 0)); delta = new_qty - old_qty
                if new_qty < 0: raise web.HTTPBadRequest(text="จำนวนต้องไม่ติดลบ")
                if delta:
                    state.setdefault("warehouse_moves", []).append({"id": uuid.uuid4().hex, "item_id": row["id"], "item_title": row["title"],
                        "direction": "เข้า" if delta > 0 else "ออก", "quantity": abs(delta), "note": "ปรับยอดโดยแอดมิน", "created_at": datetime.now(TZ).isoformat()})
                    row["quantity"] = new_qty
        elif kind == "lineups":
            if not clean_text(payload.get("image_url"), 300).startswith("/uploads/"):
                raise web.HTTPBadRequest(text="กรุณาแนบรูปภาพใหม่ทุกครั้งก่อนบันทึกไลน์อัพ")
            if "house" in payload or "member_ids" in payload:
                house = clean_text(payload.get("house", row.get("house","")), 2)
                member_ids = payload.get("member_ids", row.get("member_ids", []))
                valid_ids = {m.get("id") for m in state.get("members", [])}
                if house not in {"1","2","3","4","5","6"} or not isinstance(member_ids, list) or len(member_ids) > 5 or len(set(member_ids)) != len(member_ids) or any(x not in valid_ids for x in member_ids):
                    raise web.HTTPBadRequest(text="ข้อมูลบ้านไม่ถูกต้อง: เลือกบ้าน 1-6 และสมาชิกไม่เกิน 5 คน")
                other_house_members = {mid for x in rows if x is not row for mid in x.get("member_ids", [])}
                if any(mid in other_house_members for mid in member_ids): raise web.HTTPBadRequest(text="สมาชิกบางคนอยู่ในบ้านอื่นแล้ว")
                conflict = next((x for x in rows if x is not row and str(x.get("house","")) == house), None)
                if conflict: raise web.HTTPConflict(text="บ้านนี้มีข้อมูลอยู่แล้ว")
                row["house"], row["member_ids"] = house, member_ids
            if "title" in payload: row["title"] = clean_text(payload["title"],120)
            if "image_url" in payload: row["image_url"] = clean_text(payload["image_url"],300)
            if "event_id" in payload:
                if not current_event_exists(payload["event_id"]): raise web.HTTPBadRequest(text="กิจกรรมไม่อยู่ในตารางปัจจุบัน")
                row["event_id"] = clean_text(payload["event_id"],200)
            if "starters" in payload or "reserves" in payload:
                starters = payload.get("starters", row.get("starters", [])); reserves = payload.get("reserves", row.get("reserves", []))
                valid_ids = {m.get("id") for m in state.get("members", [])}
                if not isinstance(starters, list) or not isinstance(reserves, list) or any(x not in valid_ids for x in starters + reserves) or set(starters) & set(reserves):
                    raise web.HTTPBadRequest(text="รายชื่อไลน์อัพไม่ถูกต้อง")
                row["starters"], row["reserves"] = starters[:60], reserves[:60]
            if "positions" in payload:
                positions = payload.get("positions")
                if not isinstance(positions, dict) or any(k not in {m.get("id") for m in state.get("members", [])} for k in positions):
                    raise web.HTTPBadRequest(text="ข้อมูลตำแหน่งไม่ถูกต้อง")
                row["positions"] = {clean_text(k,80): clean_text(v,60) for k,v in positions.items()}
        elif kind == "payment-rooms":
            for field, limit in (("title",120),("type",30),("amount",80),("due_date",30),("event_id",200),("details",1000)):
                if field in payload: row[field] = clean_text(payload[field], limit)
        row["updated_at"] = datetime.now(TZ).isoformat(); save_state()
        return web.json_response({"ok": True, "item": row})

    raise web.HTTPMethodNotAllowed(request.method, ["GET", "POST", "PATCH", "DELETE"])

async def warehouse_move_api(request):
    try: payload = await request.json()
    except (json.JSONDecodeError, ValueError): raise web.HTTPBadRequest(text="ข้อมูลไม่ถูกต้อง")
    item = next((x for x in state.setdefault("warehouse_items", []) if x.get("id") == payload.get("item_id")), None)
    try: qty = int(payload.get("quantity", 0))
    except (TypeError, ValueError): qty = 0
    direction = payload.get("direction")
    user = request.get("discord_user") or discord_user(request)
    member_id = linked_member_id(user["id"]) if user else None
    member = next((m for m in state.get("members", []) if m.get("id") == member_id), None)
    if not item or not member or qty <= 0 or direction not in ("เข้า", "ออก"):
        raise web.HTTPBadRequest(text="บัญชี Discord หรือข้อมูลรายการ/ประเภท/จำนวนไม่ถูกต้อง")
    if direction == "ออก" and qty > int(item.get("quantity", 0)):
        raise web.HTTPConflict(text="จำนวนคงเหลือไม่เพียงพอ")
    item["quantity"] = int(item.get("quantity", 0)) + (qty if direction == "เข้า" else -qty)
    item["updated_at"] = datetime.now(TZ).isoformat()
    move = {"id": uuid.uuid4().hex, "item_id": item["id"], "item_title": item["title"],
            "direction": direction, "quantity": qty, "member_id": member_id,
            "member_name": member["name"], "note": clean_text(payload.get("note"),500),
            "created_at": datetime.now(TZ).isoformat()}
    state.setdefault("warehouse_moves", []).append(move); save_state()
    return web.json_response({"ok": True, "item": item, "movement": move})


async def health(request):
    return web.json_response({"status": "ok", "bot_ready": bot.is_ready()})

async def start_web():
    # Ensure the static directory exists on Render even if an upload/deploy
    # omitted an otherwise-empty directory. The bundled image files remain
    # served when present; a missing image must not prevent the bot starting.
    dashboard_dir = os.path.join(BASE_DIR, "dashboard")
    assets_dir = os.path.join(dashboard_dir, "assets")
    os.makedirs(assets_dir, exist_ok=True)
    index_path = os.path.join(dashboard_dir, "index.html")
    if not os.path.isfile(index_path):
        raise FileNotFoundError(
            f"Dashboard file not found: {index_path}. "
            "Deploy the complete dashboard/ folder alongside bot.py."
        )

    app = web.Application(middlewares=[discord_auth_middleware])
    app.router.add_get("/", dashboard_home)
    app.router.add_get("/auth/discord/login", discord_oauth_login)
    app.router.add_get("/auth/discord/callback", discord_oauth_callback)
    app.router.add_post("/auth/discord/logout", discord_oauth_logout)
    app.router.add_get("/api/auth/me", auth_me)
    app.router.add_post("/api/member/bind", bind_member)
    app.router.add_route("*", "/api/admin/member-bindings", member_bindings_api)
    app.router.add_post("/api/admin/system-reset", system_reset_api)
    app.router.add_get("/api/state", dashboard_api)
    app.router.add_route("*", "/api/admin/discord-settings", discord_settings_api)
    app.router.add_post("/api/admin/login", admin_login)
    app.router.add_post("/api/admin/logout", admin_logout)
    app.router.add_get("/api/admin/me", admin_me)
    app.router.add_route("*", "/api/records/{module}", records_api)
    app.router.add_route("*", "/api/modules/{kind}", modules_api)
    app.router.add_post("/api/warehouse/move", warehouse_move_api)
    app.router.add_post("/api/upload", upload_image)
    app.router.add_post("/api/event-photo", event_photo_api)
    app.router.add_route("*", "/api/members", members_api)
    app.router.add_post("/api/attendance", attendance_api)
    app.router.add_post("/api/gang-delivery", gang_delivery_api)
    app.router.add_post("/api/gang-delivery/{delivery_id}/accounting", gang_delivery_accounting_api)
    app.router.add_post("/api/gang-delivery/accounting/weekly", gang_delivery_weekly_accounting_api)
    app.router.add_static("/assets/", assets_dir, show_index=False)
    uploads_dir = UPLOADS_DIR
    os.makedirs(uploads_dir, exist_ok=True)
    app.router.add_static("/uploads/", uploads_dir, show_index=False)
    app.router.add_get("/health", health)
    runner = web.AppRunner(app, access_log=log)
    await runner.setup()
    site = web.TCPSite(runner, HOST, PORT)
    await site.start()
    log.info("Dashboard listening on %s:%s", HOST, PORT)
    return runner

intents = discord.Intents.default()

def get_retry_after(exc: discord.HTTPException):
    """Read Discord's retry delay from discord.py, response headers, or JSON body."""
    direct = getattr(exc, "retry_after", None)
    if direct is not None:
        try:
            return max(0.0, float(direct))
        except (TypeError, ValueError):
            pass
    response = getattr(exc, "response", None)
    headers = getattr(response, "headers", {}) if response else {}

    for header in ("Retry-After", "retry-after", "X-RateLimit-Reset-After"):
        value = headers.get(header) if headers else None
        if value:
            try:
                return max(0.0, float(value))
            except (TypeError, ValueError):
                pass

    body = getattr(exc, "text", None)
    if body:
        try:
            payload = json.loads(body)
            value = payload.get("retry_after")
            if value is not None:
                return max(0.0, float(value))
        except (json.JSONDecodeError, TypeError, ValueError, AttributeError):
            pass

    return None


class GameScheduleBot(commands.Bot):
    async def setup_hook(self):
        # Slash-command sync is separate from Gateway login. Retry 429s politely.
        delay = 30
        for attempt in range(1, 6):
            try:
                synced = await self.tree.sync()
                log.info("Synced %d application commands", len(synced))
                break
            except discord.HTTPException as exc:
                if exc.status == 429 and attempt < 5:
                    retry_after = get_retry_after(exc)
                    wait_seconds = max(delay, retry_after or 0.0)
                    log.warning(
                        "Slash-command sync was rate limited; retrying in %.1f seconds "
                        "(attempt %d/5).",
                        wait_seconds, attempt,
                    )
                    await asyncio.sleep(wait_seconds)
                    delay = min(delay * 2, 900)
                    continue
                log.exception("Failed to sync application commands")
                break

        if not reminder_loop.is_running():
            reminder_loop.start()
        if not reset_loop.is_running():
            reset_loop.start()
        if not attendance_deadline_loop.is_running():
            attendance_deadline_loop.start()

    async def close(self):
        for loop in (reminder_loop, reset_loop, attendance_deadline_loop):
            if loop.is_running():
                loop.cancel()
        runner = getattr(self, "web_runner", None)
        if runner:
            await runner.cleanup()
        await super().close()

bot = GameScheduleBot(command_prefix="!", intents=intents)

def schedule_embed():
    groups, reset_at = make_schedule()
    embed = discord.Embed(
        title="✠ กิจกรรมเมือง Private แก๊ง Unknown",
        description=(
            f"🟢 เวลาเริ่ม: **{state['start_time']} น.** · วันที่ {state['start_date']}\n"
            f"♻️ รีเซ็ตรอบถัดไป: **{reset_at.strftime('%H:%M')} น.**"
            if reset_at else "ยังไม่ได้ตั้งเวลาเริ่ม ใช้คำสั่ง `/เปิดประเทศ` ก่อน"
        ),
        color=0x111111,
        timestamp=datetime.now(TZ),
    )
    for name, events in groups.items():
        lines = [f"**{event:%H:%M} น.**" for event in events]
        embed.add_field(name=f"✦ {name}", value="\n".join(lines) or "ไม่มีรอบในช่วงนี้", inline=False)
    embed.set_footer(text="เวลาไทย (Asia/Bangkok) · Game Schedule Bot V3")
    return embed

@bot.event
async def on_ready():
    if state.get("discord_retry_until"):
        state["discord_retry_until"] = 0
        save_state()
    log.info("Discord connected as %s (ID: %s)", bot.user, bot.user.id)


@bot.event
async def on_disconnect():
    # A transient Gateway disconnect must not erase the current schedule.
    log.warning("Discord Gateway disconnected; preserving the active schedule.")

@bot.tree.command(name="เปิดประเทศ", description="ตั้งเวลาเริ่มกิจกรรมและสร้างตาราง")
@app_commands.describe(เวลา="รูปแบบ 24 ชั่วโมง เช่น 18:49")
async def open_schedule(interaction: discord.Interaction, เวลา: str):
    if not getattr(interaction.user.guild_permissions, "administrator", False):
        await interaction.response.send_message("คำสั่งนี้ใช้ได้เฉพาะแอดมินเซิร์ฟเวอร์ Discord", ephemeral=True)
        return
    parsed = parse_hhmm(เวลา)
    if parsed is None:
        await interaction.response.send_message("รูปแบบเวลาไม่ถูกต้อง ใช้ HH:MM เช่น `18:49`", ephemeral=True)
        return
    now = datetime.now(TZ)
    state["start_time"] = parsed.strftime("%H:%M")
    state["start_date"] = now.date().isoformat()
    state["channel_id"] = interaction.channel_id
    state["notified"] = []
    save_state()
    await interaction.response.send_message("ตั้งเวลาเรียบร้อยแล้ว!", embed=schedule_embed())

@bot.tree.command(name="ตาราง", description="แสดงตารางกิจกรรมทั้งหมด")
async def show_schedule(interaction: discord.Interaction):
    if not start_datetime():
        await interaction.response.send_message("ยังไม่มีตาราง ใช้ `/เปิดประเทศ` ก่อน", ephemeral=True)
        return
    await interaction.response.send_message(embed=schedule_embed())

@bot.tree.command(name="รอบถัดไป", description="แสดงกิจกรรม 5 รอบถัดไป")
async def next_events(interaction: discord.Interaction):
    groups, _ = make_schedule()
    now = datetime.now(TZ)
    upcoming = sorted(
        [(event, name, idx) for name, events in groups.items()
         for idx, event in enumerate(events, 1) if event >= now],
        key=lambda x: x[0],
    )[:5]
    if not upcoming:
        await interaction.response.send_message("ไม่มีรอบที่เหลือในตารางนี้", ephemeral=True)
        return
    embed = discord.Embed(title="⏭️ 5 กิจกรรมถัดไป", color=0x36B37E)
    embed.description = "\n".join(f"**{event:%H:%M} น.** · {name}" for event, name, idx in upcoming)
    await interaction.response.send_message(embed=embed)

CATEGORY_CHOICES = [
    app_commands.Choice(name=name, value=name) for name in DEFAULT_SCHEDULES
]

@bot.tree.command(name="ตั้งค่ารอบ", description="แก้เวลารอบแรกและระยะห่างของหมวดกิจกรรม")
@app_commands.describe(หมวด="เลือกหมวดกิจกรรม", รอบแรก="นาทีหลังเวลาเริ่ม", ระยะห่าง="นาทีระหว่างแต่ละรอบ")
@app_commands.choices(หมวด=CATEGORY_CHOICES)
async def set_schedule(interaction: discord.Interaction, หมวด: app_commands.Choice[str],
                       รอบแรก: app_commands.Range[int, 1, 1440],
                       ระยะห่าง: app_commands.Range[int, 1, 1440]):
    if not getattr(interaction.user.guild_permissions, "administrator", False):
        await interaction.response.send_message("คำสั่งนี้ใช้ได้เฉพาะแอดมินเซิร์ฟเวอร์ Discord", ephemeral=True)
        return
    state["schedules"][หมวด.value] = {"first": รอบแรก, "interval": ระยะห่าง}
    save_state()
    await interaction.response.send_message(
        f"อัปเดต **{หมวด.value}** แล้ว: รอบแรก {รอบแรก} นาที และห่างรอบละ {ระยะห่าง} นาที",
        ephemeral=True,
    )

@bot.tree.command(name="รีเซ็ต", description="ล้างตารางกิจกรรมปัจจุบัน")
async def reset_schedule(interaction: discord.Interaction):
    if not getattr(interaction.user.guild_permissions, "administrator", False):
        await interaction.response.send_message("คำสั่งนี้ใช้ได้เฉพาะแอดมินเซิร์ฟเวอร์ Discord", ephemeral=True)
        return
    state["start_time"] = None
    state["start_date"] = None
    state["notified"] = []
    save_state()
    await interaction.response.send_message("ล้างตารางปัจจุบันเรียบร้อยแล้ว", ephemeral=True)

@tasks.loop(seconds=5)
async def reminder_loop():
    """Send durable 3-minute and start notices for every scheduled event."""
    # Notifications must use the administrator-selected destination and the
    # configured real UK role. Do not silently fall back to an old command channel.
    target_channel_id = state.get("notification_channel_id")
    role_id = state.get("mention_role_id")
    if not target_channel_id or not role_id:
        return

    try:
        channel = bot.get_channel(int(target_channel_id))
        if channel is None:
            channel = await bot.fetch_channel(int(target_channel_id))
    except (ValueError, discord.NotFound, discord.Forbidden, discord.HTTPException):
        log.exception("Cannot access configured Discord reminder channel ID %r", target_channel_id)
        return

    guild = getattr(channel, "guild", None)
    if guild is None:
        log.error("Configured reminder destination is not a guild channel")
        return
    try:
        role = guild.get_role(int(role_id))
    except (TypeError, ValueError):
        role = None
    if role is None:
        log.error("Configured @UK role ID %r was not found in the destination server", role_id)
        return
    bot_member = getattr(guild, "me", None)
    if bot_member is not None:
        permissions = channel.permissions_for(bot_member)
        if not role.mentionable and not permissions.mention_everyone:
            log.error("Cannot ping configured role: enable Mentionable for @UK or grant the bot Mention Everyone permission")
            return

    groups, _ = make_schedule()
    now = datetime.now(TZ)

    # Keep the persisted idempotency ledger bounded without dropping current events.
    cutoff = now - timedelta(days=7)
    kept = []
    for key in state.get("notified", []):
        try:
            event_ts = int(key.split(":")[-2])
            if datetime.fromtimestamp(event_ts, TZ) >= cutoff:
                kept.append(key)
        except (ValueError, IndexError, TypeError):
            kept.append(key)
    if len(kept) != len(state.get("notified", [])):
        state["notified"] = kept
        save_state()

    for name, events in groups.items():
        for event in events:
            seconds = (event - now).total_seconds()
            event_key = f"{name}:{int(event.timestamp())}"
            mention = f"<@&{role.id}> "
            allowed_mentions = discord.AllowedMentions(roles=[role])

            # Send once during the 3-minute lead window. A 5-second polling loop
            # means this window also safely covers normal scheduler jitter/restarts.
            pre_key = f"{event_key}:3m"
            if 0 < seconds <= 180 and pre_key not in state["notified"]:
                try:
                    await channel.send(
                        f"{mention}⏳ อีก 3 นาทีจะเริ่มกิจกรรม **{name}** เวลา **{event:%H:%M} น.**",
                        allowed_mentions=allowed_mentions,
                    )
                    state["notified"].append(pre_key)
                    save_state()  # Persist immediately after each successful send.
                    log.info("Sent 3-minute reminder: %s at %s", name, event.isoformat())
                except (discord.Forbidden, discord.HTTPException):
                    log.exception("Failed to send 3-minute reminder for %s", name)

            # Allow a small recovery window if the 5-second loop or host was delayed.
            # This avoids silently missing the start notice after a brief reconnect.
            start_key = f"{event_key}:start"
            if -30 <= seconds <= 0 and start_key not in state["notified"]:
                try:
                    await channel.send(
                        f"{mention}🔔 ถึงเวลาเริ่มกิจกรรม **{name}** แล้ว! เข้าร่วมกิจกรรมได้เลย!\n📢 อย่าลืมไปลงชื่อบนเว็บไซต์ด้วยน้า ❤️\n🌐 ลงชื่อที่นี่: https://botuk.onrender.com/",
                        allowed_mentions=allowed_mentions,
                    )
                    state["notified"].append(start_key)
                    save_state()
                    log.info("Sent start notice: %s at %s", name, event.isoformat())
                except (discord.Forbidden, discord.HTTPException):
                    log.exception("Failed to send start notice for %s", name)

@reminder_loop.before_loop
async def before_reminders():
    await bot.wait_until_ready()

@tasks.loop(seconds=20)
async def reset_loop():
    now = datetime.now(TZ)
    if now.hour not in (6, 18) or now.minute != 0:
        return
    reset_key = now.strftime("%Y-%m-%d-%H")
    if state.get("last_reset_key") == reset_key:
        return
    state["last_reset_key"] = reset_key
    state["start_time"] = None
    state["start_date"] = None
    state["notified"] = []
    save_state()
    channel_id = state.get("channel_id")
    if channel_id:
        channel = bot.get_channel(int(channel_id))
        if channel is None:
            try:
                channel = await bot.fetch_channel(int(channel_id))
            except (discord.NotFound, discord.Forbidden, discord.HTTPException):
                channel = None
        if channel:
            try:
                await channel.send(f"♻️ ถึงเวลารีเซ็ตกิจกรรมอัตโนมัติ {now:%H:%M} น. แล้ว ใช้ `/เปิดประเทศ` เมื่อต้องการเริ่มรอบใหม่")
            except (discord.Forbidden, discord.HTTPException):
                log.exception("Failed to send reset notice")

@reset_loop.before_loop
async def before_reset():
    await bot.wait_until_ready()

@tasks.loop(seconds=15)
async def attendance_deadline_loop():
    # Runs independently of dashboard visitors so missed check-ins are recorded on time.
    close_expired_attendance()

@attendance_deadline_loop.before_loop
async def before_attendance_deadline():
    await bot.wait_until_ready()

def get_or_create_token():
    """Load the bot token from .env, or securely ask once on first local run."""
    token = os.getenv("DISCORD_BOT_TOKEN", "").strip()
    if token:
        return token

    if not os.isatty(0):
        raise RuntimeError(
            "ไม่พบ DISCORD_BOT_TOKEN: ไปที่ Pterodactyl > Startup/Variables แล้วเพิ่ม DISCORD_BOT_TOKEN"
        )

    print("\nยังไม่ได้ตั้งค่า Discord Bot Token")
    print("คัดลอก Bot Token จาก Discord Developer Portal แล้ววางด้านล่าง")
    print("(ตัวอักษรจะไม่แสดงขณะพิมพ์ และจะบันทึกไว้ในไฟล์ .env)\n")
    token = getpass.getpass("Discord Bot Token: ").strip()
    if not token:
        raise RuntimeError("ไม่ได้ป้อน Discord Bot Token")

    env_path = os.path.join(BASE_DIR, ".env")
    with open(env_path, "w", encoding="utf-8") as env_file:
        env_file.write("DISCORD_BOT_TOKEN=" + token.replace("\n", "") + "\n")
    try:
        os.chmod(env_path, 0o600)
    except OSError:
        pass
    print("บันทึก Token ลงไฟล์ .env แล้ว\n")
    return token


async def run_with_login_backoff(token: str):
    """
    Start the dashboard once, then connect the Discord bot.
    Respect Discord's Retry-After and persist the cooldown so a host restart
    cannot accidentally restart the login retry loop too early.
    """
    bot.web_runner = await start_web()
    delay = 60

    try:
        while True:
            retry_until = float(state.get("discord_retry_until", 0) or 0)
            remaining = retry_until - datetime.now().timestamp()
            if remaining > 0:
                log.warning(
                    "Discord login is cooling down; waiting another %.1f seconds. "
                    "Dashboard remains online. Do not restart the service.",
                    remaining,
                )
                await asyncio.sleep(remaining)

            try:
                log.info("Connecting to Discord...")
                await bot.start(token, reconnect=True)
                log.info("Discord client stopped normally.")
                return
            except discord.HTTPException as exc:
                if exc.status != 429:
                    raise

                retry_after = get_retry_after(exc)
                wait_seconds = max(delay, retry_after or 0.0)
                state["discord_retry_until"] = datetime.now().timestamp() + wait_seconds
                save_state()
                log.error(
                    "Discord returned HTTP 429 during login. "
                    "Dashboard remains online; retrying in %.1f seconds. "
                    "The cooldown is saved across restarts. Do not restart the service.",
                    wait_seconds,
                )
                await asyncio.sleep(wait_seconds)
                state["discord_retry_until"] = 0
                save_state()
                delay = min(delay * 2, 3600)
    finally:
        runner = getattr(bot, "web_runner", None)
        if runner:
            await runner.cleanup()
            bot.web_runner = None


if __name__ == "__main__":
    TOKEN = get_or_create_token()
    try:
        asyncio.run(run_with_login_backoff(TOKEN))
    except KeyboardInterrupt:
        log.info("Bot stopped by operator")
