import base64, calendar, re, time, urllib.error, urllib.parse, urllib.request
from datetime import datetime, timedelta
from decimal import Decimal
from sqlalchemy import func
from .config import settings
from .db import SessionLocal, Client, ClientEntry, Reminder, User

class NotConfigured(Exception): pass

def normalize_phone(raw: str) -> str:
    raw = (raw or "").strip(); d = re.sub(r"\D", "", raw)
    if raw.startswith("+"): p = "+" + d
    elif d.startswith("00"): p = "+" + d[2:]
    elif len(d) == 10: p = settings.default_country_code + d
    elif len(d) == 11 and d.startswith("0"): p = settings.default_country_code + d[1:]
    elif len(d) > 10: p = "+" + d
    else: raise ValueError("Invalid phone number")
    if not re.fullmatch(r"\+\d{8,15}", p): raise ValueError("Invalid phone number")
    return p

def totals(db, client_id):
    rows = dict(db.query(ClientEntry.kind, func.coalesce(func.sum(ClientEntry.amount), 0)).filter(ClientEntry.client_id == client_id).group_by(ClientEntry.kind).all())
    b, r = Decimal(rows.get("billed", 0)), Decimal(rows.get("received", 0))
    return b, r, max(b - r, Decimal(0))

def message_for(client, owner, billed, received, template=""):
    pending = max(billed - received, Decimal(0))
    if template.strip():
        return (template.replace("{name}", client.name).replace("{pending}", f"{pending:,.2f}")
                .replace("{received}", f"{received:,.2f}").replace("{billed}", f"{billed:,.2f}"))
    return (f"Hello {client.name},\n\n"
            f"This is a friendly reminder that your outstanding balance is {settings.currency_label} {pending:,.2f}. "
            "Please arrange payment at your earliest convenience.\n\n"
            f"Regards,\n{owner}")

def send_sms(to: str, body: str):
    if settings.sms_provider != "twilio" or not (settings.twilio_sid and settings.twilio_token and settings.twilio_from):
        raise NotConfigured()
    url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_sid}/Messages.json"
    req = urllib.request.Request(url, urllib.parse.urlencode({"To": to, "From": settings.twilio_from, "Body": body}).encode())
    req.add_header("Authorization", "Basic " + base64.b64encode(f"{settings.twilio_sid}:{settings.twilio_token}".encode()).decode())
    try:
        with urllib.request.urlopen(req, timeout=20) as r: r.read()
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"SMS provider error {e.code}: {e.read()[:150].decode(errors='ignore')}")
    except Exception as e:
        raise RuntimeError(f"SMS failed: {e}")

def next_time(t, repeat):
    if repeat == "daily": return t + timedelta(days=1)
    if repeat == "weekly": return t + timedelta(days=7)
    y, m = t.year + t.month // 12, t.month % 12 + 1
    return t.replace(year=y, month=m, day=min(t.day, calendar.monthrange(y, m)[1]))

def advance(rem):
    now = datetime.utcnow(); t = rem.send_at
    while t <= now: t = next_time(t, rem.repeat)
    rem.send_at = t; rem.status = "scheduled"

def finish(rem):  # call after a message was actually sent
    rem.last_sent_at = datetime.utcnow(); rem.last_error = ""
    if rem.repeat == "none": rem.status = "sent"
    else: advance(rem)

def process(db, rem):
    c, owner = db.get(Client, rem.client_id), db.get(User, rem.user_id)
    if not c or not owner: rem.status, rem.last_error = "failed", "Client missing"; return
    b, r, p = totals(db, c.id)
    if p <= 0:
        rem.last_error = "Nothing pending - skipped"
        if rem.repeat == "none": rem.status = "done"
        else: advance(rem)
        return
    try:
        send_sms(c.phone, message_for(c, owner.name, b, r, rem.message)); finish(rem)
    except NotConfigured: rem.status = "due"
    except Exception as e: rem.status, rem.last_error = "failed", str(e)[:250]

def run_scheduler():
    while True:
        try:
            with SessionLocal() as db:
                for rem in db.query(Reminder).filter(Reminder.status == "scheduled", Reminder.send_at <= datetime.utcnow()).limit(50).all():
                    process(db, rem)
                db.commit()
        except Exception:
            pass
        time.sleep(30)
