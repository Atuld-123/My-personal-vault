import base64, io, json, os, zipfile
from datetime import datetime, date
from decimal import Decimal
from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC
from sqlalchemy import text
from .config import settings
from .db import (Folder, Tag, Document, DocTag, Favorite, Payment, PaymentReceipt, AppSetting, Client, ClientEntry, Reminder,
                 ServiceRequest, ServiceRequestDocument, ClientProfile, ClientDocument, DocumentReview, Invoice,
                 DynamicForm, FormSubmission, FormSubmissionDocument, AssistantMessage, AIAudit)

MODELS = [Folder, Tag, Document, DocTag, Favorite, Payment, PaymentReceipt, AppSetting, Client, ClientEntry, Reminder,
          ServiceRequest, ServiceRequestDocument, ClientProfile, ClientDocument, DocumentReview, Invoice,
          DynamicForm, FormSubmission, FormSubmissionDocument, AssistantMessage, AIAudit]
MAGIC = b"VAULTBK1"

def user_dir(uid):
    p = os.path.join(settings.storage_dir, str(uid)); os.makedirs(p, exist_ok=True); return p

def _key(passphrase, salt):
    kdf = PBKDF2HMAC(hashes.SHA256(), 32, salt, 480000)
    return base64.urlsafe_b64encode(kdf.derive(passphrase.encode()))

def _ser(v):
    if isinstance(v, (datetime, date)): return v.isoformat()
    if isinstance(v, Decimal): return str(v)
    return v

def _de(col, v):
    if v is None: return None
    t = col.type.python_type
    if t is datetime: return datetime.fromisoformat(v)
    if t is date: return date.fromisoformat(v)
    if t is Decimal: return Decimal(v)
    return v

def build(db, uid, passphrase=None):
    tables = {m.__tablename__: [{c.name: _ser(getattr(r, c.name)) for c in m.__table__.columns}
                                for r in db.query(m).filter(m.user_id == uid)] for m in MODELS}
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("data.json", json.dumps({"version": 1, "created": datetime.utcnow().isoformat(), "tables": tables}))
        for t in ("documents", "payment_receipts", "service_request_documents", "form_submission_documents"):
            for row in tables[t]:
                p = os.path.join(user_dir(uid), row["stored_name"])
                if os.path.exists(p): z.write(p, "files/" + row["stored_name"])
    salt = os.urandom(16)
    return MAGIC + salt + Fernet(_key(passphrase or settings.backup_passphrase, salt)).encrypt(buf.getvalue())

def restore(db, uid, blob, passphrase=None):
    if not blob.startswith(MAGIC): raise ValueError("Not a Vault backup file")
    salt, token = blob[8:24], blob[24:]
    try:
        raw = Fernet(_key(passphrase or settings.backup_passphrase, salt)).decrypt(token)
    except InvalidToken:
        raise ValueError("Wrong passphrase or corrupted backup")
    z = zipfile.ZipFile(io.BytesIO(raw))
    data = json.loads(z.read("data.json"))["tables"]
    for m in reversed(MODELS):
        db.query(m).filter(m.user_id == uid).delete()
    db.flush()
    for m in MODELS:
        for row in data.get(m.__tablename__, []):
            vals = {c.name: _de(c, row.get(c.name)) for c in m.__table__.columns}
            vals["user_id"] = uid
            db.add(m(**vals))
        db.flush()
    for m in MODELS:
        t = m.__tablename__
        db.execute(text(f"SELECT setval(pg_get_serial_sequence('{t}','id'), COALESCE((SELECT MAX(id) FROM {t}),0)+1, false)"))
    for name in z.namelist():
        if name.startswith("files/") and os.path.basename(name) == name[6:]:
            with open(os.path.join(user_dir(uid), name[6:]), "wb") as f: f.write(z.read(name))
    db.commit()
