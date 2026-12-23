import csv, hashlib, io, mimetypes, os, re, uuid, jwt
from datetime import datetime, date, timedelta, timezone
from decimal import Decimal
from typing import Optional, List
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import FastAPI, Depends, HTTPException, UploadFile, File, Form, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from starlette.exceptions import HTTPException as StarletteHTTPException
from pydantic import BaseModel, EmailStr, Field
from slowapi import Limiter, _rate_limit_exceeded_handler
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address
from sqlalchemy import func, or_
from sqlalchemy.orm import Session
import threading
from . import backup as bk, sms, ai_service as ai
from .config import settings
from .db import *

Base.metadata.create_all(engine)
with SessionLocal() as s:
    for n in CATEGORIES:
        if not s.query(Category).filter_by(name=n).first(): s.add(Category(name=n))
    s.commit()

ph = PasswordHasher()
limiter = Limiter(key_func=get_remote_address)
app = FastAPI(title="My Personal Vault", docs_url=None, redoc_url=None)
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, _rate_limit_exceeded_handler)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins.split(","), allow_methods=["*"],
                   allow_headers=["*"], allow_credentials=False)

class VaultStaticFiles(StaticFiles):
    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or path == "api" or path.startswith("api/"):
                raise
            return await super().get_response("index.html", scope)

@app.middleware("http")
async def sec_headers(request, call_next):
    r = await call_next(request)
    r.headers.update({"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store",
                      "Referrer-Policy": "no-referrer", "Strict-Transport-Security": "max-age=31536000"})
    return r

def get_db():
    db = SessionLocal()
    try: yield db
    finally: db.close()

def token_for(uid):
    exp = datetime.now(timezone.utc) + timedelta(minutes=settings.access_minutes)
    return jwt.encode({"sub": str(uid), "exp": exp}, settings.secret_key, "HS256")

def current_user(request: Request, db: Session = Depends(get_db)) -> User:
    h = request.headers.get("authorization", "")
    try:
        uid = int(jwt.decode(h.split(" ", 1)[1], settings.secret_key, ["HS256"])["sub"])
    except Exception:
        raise HTTPException(401, "Not authenticated")
    u = db.get(User, uid)
    if not u: raise HTTPException(401, "Not authenticated")
    return u

def owned(db, model, uid, id_):
    o = db.query(model).filter(model.id == id_, model.user_id == uid).first()
    if not o: raise HTTPException(404, "Not found")
    return o

# ---------- files ----------
ALLOWED = {".pdf": b"%PDF", ".png": b"\x89PNG", ".jpg": b"\xff\xd8", ".jpeg": b"\xff\xd8",
           ".docx": b"PK", ".xlsx": b"PK", ".doc": b"\xd0\xcf\x11\xe0", ".xls": b"\xd0\xcf\x11\xe0"}

async def save_upload(f: UploadFile, uid: int):
    fname = os.path.basename(f.filename or "file")
    ext = os.path.splitext(fname)[1].lower()
    if ext not in ALLOWED: raise HTTPException(415, f"File type {ext or '(none)'} not allowed")
    name = uuid.uuid4().hex + ext
    path = os.path.join(bk.user_dir(uid), name)
    h, size, head, limit = hashlib.sha256(), 0, b"", settings.max_upload_mb * 1024 * 1024
    try:
        with open(path, "wb") as out:
            while chunk := await f.read(1024 * 1024):
                head = head or chunk[:8]
                size += len(chunk)
                if size > limit: raise HTTPException(413, f"File exceeds {settings.max_upload_mb} MB")
                h.update(chunk); out.write(chunk)
        if not size or not head.startswith(ALLOWED[ext]): raise HTTPException(415, "File content does not match its type")
    except Exception:
        if os.path.exists(path): os.remove(path)
        raise
    return dict(original_filename=fname, stored_name=name, size=size, sha256=h.hexdigest(),
                mime=mimetypes.guess_type(fname)[0] or "application/octet-stream")

def send_file(uid, obj, inline):
    p = os.path.join(bk.user_dir(uid), obj.stored_name)
    if not os.path.exists(p): raise HTTPException(404, "File missing from storage")
    return FileResponse(p, media_type=obj.mime, filename=obj.original_filename,
                        content_disposition_type="inline" if inline else "attachment")

def rm_file(uid, name):
    p = os.path.join(bk.user_dir(uid), name)
    if os.path.exists(p): os.remove(p)

# ---------- auth ----------
class RegisterIn(BaseModel):
    email: EmailStr; name: str = Field(min_length=1, max_length=120); password: str = Field(min_length=10, max_length=128)
class LoginIn(BaseModel):
    email: EmailStr; password: str
class PwChange(BaseModel):
    current_password: str; new_password: str = Field(min_length=10, max_length=128)
class PwReset(BaseModel):
    email: EmailStr; reset_secret: str; new_password: str = Field(min_length=10, max_length=128)
class PinIn(BaseModel):
    pin: str = Field(pattern=r"^\d{4,8}$")

def user_out(u): return {"id": u.id, "email": u.email, "name": u.name, "has_pin": bool(u.pin_hash)}

@app.post("/api/auth/register")
@limiter.limit("5/hour")
def register(request: Request, b: RegisterIn, db: Session = Depends(get_db)):
    if db.query(User).count() and not settings.allow_registration: raise HTTPException(403, "Registration is closed")
    if db.query(User).filter_by(email=b.email.lower()).first(): raise HTTPException(409, "Email already registered")
    u = User(email=b.email.lower(), name=b.name, password_hash=ph.hash(b.password)); db.add(u); db.commit()
    return {"token": token_for(u.id), "user": user_out(u)}

@app.post("/api/auth/login")
@limiter.limit("5/minute")
def login(request: Request, b: LoginIn, db: Session = Depends(get_db)):
    u = db.query(User).filter_by(email=b.email.lower()).first()
    try:
        if not u: raise VerifyMismatchError()
        ph.verify(u.password_hash, b.password)
    except VerifyMismatchError:
        raise HTTPException(401, "Invalid email or password")
    return {"token": token_for(u.id), "user": user_out(u)}

@app.get("/api/auth/me")
def me(u: User = Depends(current_user)): return user_out(u)

@app.post("/api/auth/refresh")
def refresh(u: User = Depends(current_user)): return {"token": token_for(u.id)}

@app.post("/api/auth/change-password")
@limiter.limit("5/minute")
def change_pw(request: Request, b: PwChange, u: User = Depends(current_user), db: Session = Depends(get_db)):
    try: ph.verify(u.password_hash, b.current_password)
    except VerifyMismatchError: raise HTTPException(401, "Current password is wrong")
    u.password_hash = ph.hash(b.new_password); db.commit(); return {"ok": True}

@app.post("/api/auth/reset-password")
@limiter.limit("3/hour")
def reset_pw(request: Request, b: PwReset, db: Session = Depends(get_db)):
    u = db.query(User).filter_by(email=b.email.lower()).first()
    import secrets as sc
    if not u or not sc.compare_digest(b.reset_secret, settings.reset_secret): raise HTTPException(403, "Invalid reset request")
    u.password_hash = ph.hash(b.new_password); db.commit(); return {"ok": True}

@app.put("/api/auth/pin")
def set_pin(b: PinIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    u.pin_hash = ph.hash(b.pin); db.commit(); return {"ok": True}

@app.delete("/api/auth/pin")
def clear_pin(u: User = Depends(current_user), db: Session = Depends(get_db)):
    u.pin_hash = None; db.commit(); return {"ok": True}

@app.post("/api/auth/pin/verify")
@limiter.limit("10/minute")
def verify_pin(request: Request, b: PinIn, u: User = Depends(current_user)):
    try: ph.verify(u.pin_hash or "", b.pin)
    except Exception: raise HTTPException(401, "Wrong PIN")
    return {"ok": True}

# ---------- categories, folders, settings ----------
@app.get("/api/categories")
def categories(u: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": c.id, "name": c.name} for c in db.query(Category).order_by(Category.id)]

class FolderIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)

@app.get("/api/folders")
def folders(u: User = Depends(current_user), db: Session = Depends(get_db)):
    cnt = dict(db.query(Document.folder_id, func.count()).filter(Document.user_id == u.id).group_by(Document.folder_id).all())
    return [{"id": f.id, "name": f.name, "documents": cnt.get(f.id, 0)} for f in db.query(Folder).filter_by(user_id=u.id).order_by(Folder.name)]

@app.post("/api/folders")
def folder_add(b: FolderIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    if db.query(Folder).filter_by(user_id=u.id, name=b.name).first(): raise HTTPException(409, "Folder exists")
    f = Folder(user_id=u.id, name=b.name); db.add(f); db.commit(); return {"id": f.id, "name": f.name}

@app.patch("/api/folders/{id}")
def folder_rename(id: int, b: FolderIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    f = owned(db, Folder, u.id, id); f.name = b.name; db.commit(); return {"id": f.id, "name": f.name}

@app.delete("/api/folders/{id}")
def folder_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Folder, u.id, id)); db.commit(); return {"ok": True}  # documents become unfiled

@app.get("/api/settings")
def settings_get(u: User = Depends(current_user), db: Session = Depends(get_db)):
    return {s.key: s.value for s in db.query(AppSetting).filter_by(user_id=u.id)}

@app.put("/api/settings")
def settings_put(b: dict, u: User = Depends(current_user), db: Session = Depends(get_db)):
    for k, v in b.items():
        if not isinstance(k, str) or len(k) > 60 or len(str(v)) > 500: raise HTTPException(422, "Invalid setting")
        s = db.query(AppSetting).filter_by(user_id=u.id, key=k).first()
        if s: s.value = str(v)
        else: db.add(AppSetting(user_id=u.id, key=k, value=str(v)))
    db.commit(); return settings_get(u, db)

# ---------- documents ----------
def parse_tags(csv): return sorted({t.strip().lower()[:60] for t in (csv or "").split(",") if t.strip()})

def set_tags(db, uid, doc_id, names):
    db.query(DocTag).filter_by(document_id=doc_id).delete()
    for n in names:
        t = db.query(Tag).filter_by(user_id=uid, name=n).first()
        if not t: t = Tag(user_id=uid, name=n); db.add(t); db.flush()
        db.add(DocTag(user_id=uid, document_id=doc_id, tag_id=t.id))

def docs_out(db, uid, docs):
    ids = [d.id for d in docs]
    tags = {}
    for dt, t in db.query(DocTag, Tag).join(Tag, Tag.id == DocTag.tag_id).filter(DocTag.document_id.in_(ids)):
        tags.setdefault(dt.document_id, []).append(t.name)
    fav = {f.document_id for f in db.query(Favorite).filter(Favorite.user_id == uid, Favorite.document_id.in_(ids))}
    cats = {c.id: c.name for c in db.query(Category)}
    fol = {f.id: f.name for f in db.query(Folder).filter_by(user_id=uid)}
    return [{"id": d.id, "title": d.title, "original_filename": d.original_filename, "mime": d.mime, "size": d.size,
             "category_id": d.category_id, "category": cats.get(d.category_id), "folder_id": d.folder_id,
             "folder": fol.get(d.folder_id), "description": d.description, "tags": sorted(tags.get(d.id, [])),
             "favorite": d.id in fav, "created_at": d.created_at, "last_viewed_at": d.last_viewed_at} for d in docs]

@app.post("/api/documents")
async def doc_upload(files: List[UploadFile] = File(...), title: str = Form(""), category_id: Optional[int] = Form(None),
                     folder_id: Optional[int] = Form(None), description: str = Form(""), tags: str = Form(""),
                     allow_duplicate: bool = Form(False), u: User = Depends(current_user), db: Session = Depends(get_db)):
    if folder_id: owned(db, Folder, u.id, folder_id)
    if category_id and not db.get(Category, category_id): raise HTTPException(422, "Bad category")
    results = []
    for f in files:
        try:
            info = await save_upload(f, u.id)
            dup = db.query(Document).filter_by(user_id=u.id, sha256=info["sha256"]).first()
            if dup and not allow_duplicate:
                rm_file(u.id, info["stored_name"])
                results.append({"filename": f.filename, "ok": False, "duplicate_of": dup.id, "error": "Duplicate file"}); continue
            d = Document(user_id=u.id, title=(title if len(files) == 1 and title else os.path.splitext(info["original_filename"])[0])[:255],
                         category_id=category_id, folder_id=folder_id, description=description, **info)
            db.add(d); db.flush(); set_tags(db, u.id, d.id, parse_tags(tags)); db.commit()
            results.append({"filename": f.filename, "ok": True, "document": docs_out(db, u.id, [d])[0]})
        except HTTPException as e:
            db.rollback(); results.append({"filename": f.filename, "ok": False, "error": e.detail})
    return results

@app.get("/api/documents")
def doc_list(q: str = "", category_id: Optional[int] = None, folder_id: Optional[int] = None, favorite: bool = False,
             recent: bool = False, date_from: Optional[date] = None, date_to: Optional[date] = None, sort: str = "date",
             order: str = "desc", limit: int = 50, offset: int = 0, u: User = Depends(current_user), db: Session = Depends(get_db)):
    qs = db.query(Document).filter(Document.user_id == u.id)
    if q:
        like = f"%{q}%"
        tagged = db.query(DocTag.document_id).join(Tag, Tag.id == DocTag.tag_id).filter(Tag.name.ilike(like))
        qs = qs.filter(or_(Document.title.ilike(like), Document.original_filename.ilike(like),
                           Document.description.ilike(like), Document.id.in_(tagged)))
    if category_id: qs = qs.filter(Document.category_id == category_id)
    if folder_id: qs = qs.filter(Document.folder_id == folder_id)
    if favorite: qs = qs.filter(Document.id.in_(db.query(Favorite.document_id).filter_by(user_id=u.id)))
    if date_from: qs = qs.filter(Document.created_at >= datetime.combine(date_from, datetime.min.time()))
    if date_to: qs = qs.filter(Document.created_at < datetime.combine(date_to + timedelta(days=1), datetime.min.time()))
    total = qs.count()
    if recent: qs = qs.filter(Document.last_viewed_at.isnot(None)).order_by(Document.last_viewed_at.desc())
    else:
        col = {"name": func.lower(Document.title), "date": Document.created_at, "size": Document.size,
               "category": Document.category_id}.get(sort, Document.created_at)
        qs = qs.order_by(col.asc() if order == "asc" else col.desc())
    return {"total": total, "items": docs_out(db, u.id, qs.offset(offset).limit(min(limit, 200)).all())}

@app.get("/api/documents/{id}")
def doc_get(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = owned(db, Document, u.id, id); d.last_viewed_at = datetime.utcnow(); db.commit()
    return docs_out(db, u.id, [d])[0]

class DocPatch(BaseModel):
    title: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None; category_id: Optional[int] = None
    folder_id: Optional[int] = None; tags: Optional[List[str]] = None
    clear_folder: bool = False

@app.patch("/api/documents/{id}")
def doc_patch(id: int, b: DocPatch, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = owned(db, Document, u.id, id)
    if b.title is not None: d.title = b.title
    if b.description is not None: d.description = b.description
    if b.category_id is not None:
        if not db.get(Category, b.category_id): raise HTTPException(422, "Bad category")
        d.category_id = b.category_id
    if b.clear_folder: d.folder_id = None
    elif b.folder_id is not None: owned(db, Folder, u.id, b.folder_id); d.folder_id = b.folder_id
    if b.tags is not None: set_tags(db, u.id, d.id, parse_tags(",".join(b.tags)))
    db.commit(); return docs_out(db, u.id, [d])[0]

@app.get("/api/documents/{id}/file")
def doc_file(id: int, download: bool = False, u: User = Depends(current_user), db: Session = Depends(get_db)):
    return send_file(u.id, owned(db, Document, u.id, id), not download)

@app.post("/api/documents/{id}/favorite")
def doc_fav(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Document, u.id, id)
    f = db.query(Favorite).filter_by(user_id=u.id, document_id=id).first()
    if f: db.delete(f)
    else: db.add(Favorite(user_id=u.id, document_id=id))
    db.commit(); return {"favorite": not f}

@app.delete("/api/documents/{id}")
def doc_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = owned(db, Document, u.id, id); name = d.stored_name; db.delete(d); db.commit(); rm_file(u.id, name); return {"ok": True}

# ---------- payments ----------
PAY_CATS = ["Rent", "Electricity", "Water", "Internet", "Mobile Recharge", "Shopping", "Education", "Travel",
            "Insurance", "EMI/Loan", "Subscription", "Medical", "Other"]
STATUSES = ["Paid", "Pending", "Failed"]

class PayIn(BaseModel):
    transaction_id: Optional[str] = Field(None, max_length=40)
    payment_date: date; description: str = Field(min_length=1, max_length=255)
    category: str; amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    method: str = ""; reference: str = ""; status: str = "Paid"; notes: str = ""

def check_pay(b):
    if b.category not in PAY_CATS: raise HTTPException(422, "Invalid payment category")
    if b.status not in STATUSES: raise HTTPException(422, "Invalid status")

def pay_out(db, p):
    r = db.query(PaymentReceipt).filter_by(payment_id=p.id).first()
    return {"id": p.id, "transaction_id": p.transaction_id, "payment_date": p.payment_date, "description": p.description,
            "category": p.category, "amount": p.amount, "method": p.method, "reference": p.reference,
            "status": p.status, "notes": p.notes, "receipt": {"id": r.id, "filename": r.original_filename} if r else None}

def pay_query(db, uid, q="", status=None, category=None, date_from=None, date_to=None, month=None, year=None):
    qs = db.query(Payment).filter(Payment.user_id == uid)
    if q:
        like = f"%{q}%"
        qs = qs.filter(or_(Payment.description.ilike(like), Payment.transaction_id.ilike(like), Payment.reference.ilike(like)))
    if status: qs = qs.filter(Payment.status == status)
    if category: qs = qs.filter(Payment.category == category)
    if date_from: qs = qs.filter(Payment.payment_date >= date_from)
    if date_to: qs = qs.filter(Payment.payment_date <= date_to)
    if month: qs = qs.filter(func.extract("month", Payment.payment_date) == month)
    if year: qs = qs.filter(func.extract("year", Payment.payment_date) == year)
    return qs

@app.get("/api/payments")
def pay_list(q: str = "", status: Optional[str] = None, category: Optional[str] = None, date_from: Optional[date] = None,
             date_to: Optional[date] = None, month: Optional[int] = None, year: Optional[int] = None, sort: str = "date",
             order: str = "desc", limit: int = 50, offset: int = 0, u: User = Depends(current_user), db: Session = Depends(get_db)):
    qs = pay_query(db, u.id, q, status, category, date_from, date_to, month, year)
    col = {"date": Payment.payment_date, "amount": Payment.amount, "description": func.lower(Payment.description),
           "status": Payment.status}.get(sort, Payment.payment_date)
    total = qs.count()
    rows = qs.order_by(col.asc() if order == "asc" else col.desc(), Payment.id.desc()).offset(offset).limit(min(limit, 200)).all()
    return {"total": total, "items": [pay_out(db, p) for p in rows]}

@app.post("/api/payments")
def pay_add(b: PayIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    check_pay(b)
    tid = b.transaction_id or "TXN-" + uuid.uuid4().hex[:10].upper()
    if db.query(Payment).filter_by(user_id=u.id, transaction_id=tid).first(): raise HTTPException(409, "Transaction ID already exists")
    p = Payment(user_id=u.id, **{**b.model_dump(), "transaction_id": tid}); db.add(p); db.commit(); return pay_out(db, p)

@app.put("/api/payments/{id}")
def pay_edit(id: int, b: PayIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    check_pay(b); p = owned(db, Payment, u.id, id)
    data = b.model_dump(); tid = data.pop("transaction_id") or p.transaction_id
    if tid != p.transaction_id and db.query(Payment).filter_by(user_id=u.id, transaction_id=tid).first():
        raise HTTPException(409, "Transaction ID already exists")
    for k, v in data.items(): setattr(p, k, v)
    p.transaction_id = tid; db.commit(); return pay_out(db, p)

@app.patch("/api/payments/{id}/status")
def pay_status(id: int, status: str, u: User = Depends(current_user), db: Session = Depends(get_db)):
    if status not in STATUSES: raise HTTPException(422, "Invalid status")
    p = owned(db, Payment, u.id, id); p.status = status; db.commit(); return pay_out(db, p)

@app.delete("/api/payments/{id}")
def pay_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    p = owned(db, Payment, u.id, id)
    names = [r.stored_name for r in db.query(PaymentReceipt).filter_by(payment_id=id)]
    db.delete(p); db.commit()
    for n in names: rm_file(u.id, n)
    return {"ok": True}

@app.put("/api/payments/{id}/receipt")
async def receipt_put(id: int, file: UploadFile = File(...), u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Payment, u.id, id)
    info = await save_upload(file, u.id); info.pop("sha256")
    for r in db.query(PaymentReceipt).filter_by(payment_id=id):
        rm_file(u.id, r.stored_name); db.delete(r)
    db.add(PaymentReceipt(user_id=u.id, payment_id=id, **info)); db.commit()
    return pay_out(db, db.get(Payment, id))

@app.get("/api/payments/{id}/receipt")
def receipt_get(id: int, download: bool = False, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Payment, u.id, id)
    r = db.query(PaymentReceipt).filter_by(payment_id=id).first()
    if not r: raise HTTPException(404, "No receipt")
    return send_file(u.id, r, not download)

@app.delete("/api/payments/{id}/receipt")
def receipt_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Payment, u.id, id)
    for r in db.query(PaymentReceipt).filter_by(payment_id=id): rm_file(u.id, r.stored_name); db.delete(r)
    db.commit(); return {"ok": True}

# ---------- dashboard, reports, search ----------
@app.get("/api/dashboard")
def dashboard(u: User = Depends(current_user), db: Session = Depends(get_db)):
    paid = db.query(func.coalesce(func.sum(Payment.amount), 0)).filter_by(user_id=u.id, status="Paid").scalar()
    pend = db.query(func.count()).select_from(Payment).filter_by(user_id=u.id, status="Pending").scalar()
    docs = db.query(Document).filter_by(user_id=u.id).order_by(Document.created_at.desc()).limit(5).all()
    pays = db.query(Payment).filter_by(user_id=u.id).order_by(Payment.payment_date.desc(), Payment.id.desc()).limit(5).all()
    return {"total_documents": db.query(Document).filter_by(user_id=u.id).count(),
            "total_payments": db.query(Payment).filter_by(user_id=u.id).count(),
            "total_paid": paid, "pending_payments": pend,
            "client_pending": _client_pending(db, u.id),
            "due_reminders": db.query(Reminder).filter_by(user_id=u.id, status="due").count(),
            "storage_bytes": (db.query(func.coalesce(func.sum(Document.size), 0)).filter_by(user_id=u.id).scalar()
                              + db.query(func.coalesce(func.sum(PaymentReceipt.size), 0)).filter_by(user_id=u.id).scalar()),
            "recent_documents": docs_out(db, u.id, docs), "recent_payments": [pay_out(db, p) for p in pays]}

@app.get("/api/reports/summary")
def report(start: Optional[date] = None, end: Optional[date] = None, u: User = Depends(current_user), db: Session = Depends(get_db)):
    today = date.today(); start = start or date(today.year, 1, 1); end = end or today
    base = pay_query(db, u.id, date_from=start, date_to=end)
    paid = base.filter(Payment.status == "Paid")
    def grp(col, qs):
        return [{"label": k or "Unspecified", "total": v, "count": c} for k, v, c in
                qs.with_entities(col, func.sum(Payment.amount), func.count()).group_by(col).order_by(func.sum(Payment.amount).desc())]
    ym = func.to_char(Payment.payment_date, "YYYY-MM")
    return {"start": start, "end": end,
            "total_paid": paid.with_entities(func.coalesce(func.sum(Payment.amount), 0)).scalar(),
            "by_month": sorted(grp(ym, paid), key=lambda r: r["label"]),
            "by_year": sorted(grp(func.to_char(Payment.payment_date, "YYYY"), paid), key=lambda r: r["label"]),
            "by_category": grp(Payment.category, paid), "by_method": grp(Payment.method, paid),
            "by_status": grp(Payment.status, base)}

@app.get("/api/reports/export")
def export(format: str, start: Optional[date] = None, end: Optional[date] = None, u: User = Depends(current_user), db: Session = Depends(get_db)):
    today = date.today(); start = start or date(today.year, 1, 1); end = end or today
    rows = pay_query(db, u.id, date_from=start, date_to=end).order_by(Payment.payment_date).all()
    head = ["Date", "Transaction ID", "Description", "Category", "Method", "Reference", "Status", "Amount"]
    data = [[str(p.payment_date), p.transaction_id, p.description, p.category, p.method, p.reference, p.status, float(p.amount)] for p in rows]
    client_totals = _tot(db, u.id)
    ledger_data = []
    for client in db.query(Client).filter_by(user_id=u.id).order_by(Client.name):
        values = client_totals.get(client.id, {})
        billed, received = values.get("billed", Decimal(0)), values.get("received", Decimal(0))
        pending = max(billed - received, Decimal(0))
        ledger_data.append([client.name, float(billed), float(received), float(pending)])
    ledger_total = [sum(row[i] for row in ledger_data) for i in range(1, 4)]
    buf = io.BytesIO(); name = f"vault-report-{start}-{end}"
    if format == "xlsx":
        from openpyxl import Workbook
        wb = Workbook(); ws = wb.active; ws.title = "Payments"; ws.append(head)
        for r in data: ws.append(r)
        ledger = wb.create_sheet("Client Ledger")
        ledger.append(["Client Balance Ledger (lifetime)"])
        ledger.append(["Billed = amount to collect | Received = amount collected | Pending = Billed - Received (minimum 0)"])
        ledger.append(["Client", "Billed", "Received", "Pending"])
        for row in ledger_data: ledger.append(row)
        ledger.append(["Total", *ledger_total])
        wb.save(buf); mt, ext = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"
    elif format == "pdf":
        from reportlab.lib.pagesizes import A4, landscape
        from reportlab.lib import colors
        from reportlab.platypus import SimpleDocTemplate, Table, TableStyle, Paragraph, Spacer
        from reportlab.lib.styles import getSampleStyleSheet
        t = Table([head] + [[*r[:7], f"{r[7]:.2f}"] for r in data] + [[""] * 6 + ["Total paid", f"{sum(r[7] for r in data if r[6] == 'Paid'):.2f}"]], repeatRows=1)
        t.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0B1F4D")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                               ("FONTSIZE", (0, 0), (-1, -1), 8), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey)]))
        lh = ["Client", "Billed", "Received", "Pending"]
        lt = Table([lh] + [[row[0], *(f"{value:.2f}" for value in row[1:])] for row in ledger_data]
                   + [["Total", *(f"{value:.2f}" for value in ledger_total)]], repeatRows=1)
        lt.setStyle(TableStyle([("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0B1F4D")), ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                                ("FONTSIZE", (0, 0), (-1, -1), 8), ("GRID", (0, 0), (-1, -1), 0.25, colors.grey)]))
        styles = getSampleStyleSheet()
        story = [Paragraph(f"My Personal Vault - Payments {start} to {end}", styles["Title"]), t, Spacer(1, 18),
                 Paragraph("Client Balance Ledger (lifetime)", styles["Heading2"]),
                 Paragraph("Billed = amount to collect | Received = amount collected | Pending = Billed - Received (minimum 0)", styles["Normal"]),
                 Spacer(1, 8), lt]
        SimpleDocTemplate(buf, pagesize=landscape(A4)).build(story)
        mt, ext = "application/pdf", "pdf"
    else: raise HTTPException(422, "format must be xlsx or pdf")
    buf.seek(0)
    return StreamingResponse(buf, media_type=mt, headers={"Content-Disposition": f'attachment; filename="{name}.{ext}"'})

@app.get("/api/search")
def search(q: str, u: User = Depends(current_user), db: Session = Depends(get_db)):
    if len(q.strip()) < 2: return {"documents": [], "payments": [], "folders": []}
    like = f"%{q.strip()}%"
    cat_ids = [c.id for c in db.query(Category).filter(Category.name.ilike(like))]
    fol = db.query(Folder).filter(Folder.user_id == u.id, Folder.name.ilike(like)).all()
    docs = db.query(Document).filter(Document.user_id == u.id, or_(
        Document.title.ilike(like), Document.original_filename.ilike(like), Document.category_id.in_(cat_ids),
        Document.folder_id.in_([f.id for f in fol]))).limit(20).all()
    return {"documents": docs_out(db, u.id, docs), "folders": [{"id": f.id, "name": f.name} for f in fol],
            "payments": [pay_out(db, p) for p in pay_query(db, u.id, q.strip()).limit(20)]}

# ---------- backup & restore ----------
@app.get("/api/backups")
def backups(u: User = Depends(current_user), db: Session = Depends(get_db)):
    return [{"id": b.id, "filename": b.filename, "size": b.size, "status": b.status, "created_at": b.created_at}
            for b in db.query(BackupHistory).filter_by(user_id=u.id).order_by(BackupHistory.created_at.desc()).limit(50)]

def make_backup(db, uid):
    fname = f"vault-{datetime.utcnow():%Y%m%d-%H%M%S}.vault"
    blob = bk.build(db, uid)
    d = os.path.join(settings.backup_dir, str(uid)); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, fname), "wb") as f: f.write(blob)
    b = BackupHistory(user_id=uid, filename=fname, size=len(blob)); db.add(b); db.commit(); return b

@app.post("/api/backups")
@limiter.limit("10/hour")
def backup_create(request: Request, u: User = Depends(current_user), db: Session = Depends(get_db)):
    b = make_backup(db, u.id); return {"id": b.id, "filename": b.filename, "size": b.size, "created_at": b.created_at}

@app.get("/api/backups/{id}/download")
def backup_dl(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    b = owned(db, BackupHistory, u.id, id)
    p = os.path.join(settings.backup_dir, str(u.id), os.path.basename(b.filename))
    if not os.path.exists(p): raise HTTPException(404, "Backup file missing")
    return FileResponse(p, filename=b.filename, media_type="application/octet-stream")

@app.post("/api/backups/restore")
@limiter.limit("5/hour")
async def backup_restore(request: Request, file: UploadFile = File(...), passphrase: str = Form(""),
                         u: User = Depends(current_user), db: Session = Depends(get_db)):
    blob = await file.read()
    if len(blob) > 2 * 1024**3: raise HTTPException(413, "Backup too large")
    make_backup(db, u.id)  # safety snapshot of current state before overwriting
    try: bk.restore(db, u.id, blob, passphrase or None)
    except ValueError as e: db.rollback(); raise HTTPException(400, str(e))
    return {"ok": True}

@app.get("/api/health")
def health(): return {"ok": True}

# ---------- clients, amounts and SMS reminders ----------
@app.on_event("startup")
def _start_scheduler():
    threading.Thread(target=sms.run_scheduler, daemon=True).start()

class ClientIn(BaseModel):
    name: str = Field(min_length=1, max_length=120); phone: str = Field(min_length=6, max_length=20); notes: str = Field("", max_length=1000)
class EntryIn(BaseModel):
    kind: str; amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2); entry_date: date; note: str = Field("", max_length=255)
class RemIn(BaseModel):
    send_at: datetime; repeat: str = "none"; message: str = Field("", max_length=500)

def _phone(raw):
    try: return sms.normalize_phone(raw)
    except ValueError as e: raise HTTPException(422, str(e))

def _tot(db, uid):
    out = {}
    for cid, kind, s in db.query(ClientEntry.client_id, ClientEntry.kind, func.sum(ClientEntry.amount)).filter(ClientEntry.user_id == uid).group_by(ClientEntry.client_id, ClientEntry.kind):
        out.setdefault(cid, {})[kind] = s
    return out

def _client_pending(db, uid):
    return sum((max(v.get("billed", 0) - v.get("received", 0), Decimal(0)) for v in _tot(db, uid).values()), Decimal(0))

def _crow(c, b, r): return {"id": c.id, "name": c.name, "phone": c.phone, "notes": c.notes, "billed": b, "received": r, "pending": max(b - r, Decimal(0))}

@app.get("/api/clients")
def clients(u: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _tot(db, u.id)
    nxt = dict(db.query(Reminder.client_id, func.min(Reminder.send_at)).filter(Reminder.user_id == u.id, Reminder.status.in_(("scheduled", "due"))).group_by(Reminder.client_id).all())
    rows = []
    for c in db.query(Client).filter_by(user_id=u.id).order_by(Client.name):
        x = t.get(c.id, {}); rows.append({**_crow(c, x.get("billed", Decimal(0)), x.get("received", Decimal(0))), "next_reminder": nxt.get(c.id)})
    return {"items": rows, "total_billed": sum((r["billed"] for r in rows), Decimal(0)), "total_received": sum((r["received"] for r in rows), Decimal(0)),
            "total_pending": sum((r["pending"] for r in rows), Decimal(0))}

@app.post("/api/clients")
def client_add(b: ClientIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    c = Client(user_id=u.id, name=b.name.strip(), phone=_phone(b.phone), notes=b.notes); db.add(c); db.commit(); return _crow(c, Decimal(0), Decimal(0))

@app.put("/api/clients/{id}")
def client_edit(id: int, b: ClientIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    c = owned(db, Client, u.id, id); c.name, c.phone, c.notes = b.name.strip(), _phone(b.phone), b.notes; db.commit()
    x, y, _ = sms.totals(db, id); return _crow(c, x, y)

@app.delete("/api/clients/{id}")
def client_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Client, u.id, id)); db.commit(); return {"ok": True}

@app.get("/api/clients/{id}")
def client_get(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    c = owned(db, Client, u.id, id); b, r, _ = sms.totals(db, id)
    ents = [{"id": e.id, "kind": e.kind, "amount": e.amount, "entry_date": e.entry_date, "note": e.note}
            for e in db.query(ClientEntry).filter_by(client_id=id).order_by(ClientEntry.entry_date.desc(), ClientEntry.id.desc())]
    rems = [{"id": x.id, "send_at": x.send_at, "repeat": x.repeat, "message": x.message, "status": x.status, "last_sent_at": x.last_sent_at, "last_error": x.last_error}
            for x in db.query(Reminder).filter_by(client_id=id).order_by(Reminder.send_at.desc())]
    return {**_crow(c, b, r), "entries": ents, "reminders": rems, "default_message": sms.message_for(c, u.name, b, r)}

# ---------- public website service requests / private admin inbox ----------
@app.post("/api/public/service-requests")
@limiter.limit("5/hour")
async def create_service_request(request: Request, name: str = Form(...), phone: str = Form(...),
        email: str = Form(...), service: str = Form(...), permanent_address: str = Form(...),
        business_address: str = Form(...), requirements: List[str] = Form(...),
        files: List[UploadFile] = File(...), db: Session = Depends(get_db)):
    vals = [name.strip(), phone.strip(), email.strip(), service.strip(), permanent_address.strip(), business_address.strip()]
    if any(not x for x in vals) or len(vals[0]) > 120 or len(vals[1]) > 20 or len(vals[2]) > 255 or len(vals[3]) > 160:
        raise HTTPException(422, "Please provide valid contact details and service information")
    if len(files) > 10: raise HTTPException(413, "Attach up to 10 files per request")
    if len(requirements) != len(files) or any(not x.strip() for x in requirements):
        raise HTTPException(422, "Attach one file for each required document")
    owner = db.query(User).order_by(User.id).first()
    if not owner: raise HTTPException(503, "The office upload service is not ready yet")
    saved = []
    try:
        for f in files:
            if not f.filename: continue
            info = await save_upload(f, owner.id)
            saved.append(info)
        if not saved: raise HTTPException(422, "Attach at least one supported document")
        if len(saved) != len(requirements): raise HTTPException(422, "Attach one file for each required document")
        sr = ServiceRequest(user_id=owner.id, name=vals[0], phone=vals[1], email=vals[2], service=vals[3],
                            permanent_address=vals[4], business_address=vals[5])
        db.add(sr); db.flush()
        for requirement, info in zip(requirements, saved):
            info["original_filename"] = (requirement.strip()[:100] + " - " + info["original_filename"])[:255]
            db.add(ServiceRequestDocument(user_id=owner.id, request_id=sr.id, original_filename=info["original_filename"],
                stored_name=info["stored_name"], mime=info["mime"], size=info["size"]))
        db.commit()
        return {"ok": True, "id": sr.id, "name": sr.name, "message": "Your request and documents were received."}
    except Exception:
        db.rollback()
        for info in saved: rm_file(owner.id, info["stored_name"])
        raise

def service_request_out(sr, db):
    docs = db.query(ServiceRequestDocument).filter_by(request_id=sr.id, user_id=sr.user_id).order_by(ServiceRequestDocument.id).all()
    return {"id": sr.id, "name": sr.name, "phone": sr.phone, "email": sr.email, "service": sr.service,
            "permanent_address": sr.permanent_address, "business_address": sr.business_address, "status": sr.status,
            "created_at": sr.created_at, "documents": [{"id": d.id, "filename": d.original_filename, "size": d.size} for d in docs]}

@app.get("/api/service-requests")
def service_requests(u: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(ServiceRequest).filter_by(user_id=u.id).order_by(ServiceRequest.created_at.desc(), ServiceRequest.id.desc()).all()
    return {"items": [service_request_out(sr, db) for sr in rows]}

@app.get("/api/service-requests/export.csv")
def service_requests_csv(u: User = Depends(current_user), db: Session = Depends(get_db)):
    buf = io.StringIO(newline=""); w = csv.writer(buf)
    def cell(value):
        value = "" if value is None else str(value)
        return "'" + value if value.startswith(("=", "+", "-", "@", "\t", "\r")) else value
    w.writerow(["Request ID", "Submitted at UTC", "Client name", "Contact number", "Email", "Service", "Permanent address", "Business address", "Status", "Documents"])
    for sr in db.query(ServiceRequest).filter_by(user_id=u.id).order_by(ServiceRequest.created_at.desc(), ServiceRequest.id.desc()):
        docs = db.query(ServiceRequestDocument.original_filename).filter_by(request_id=sr.id, user_id=u.id).all()
        w.writerow([cell(sr.id), cell(sr.created_at.isoformat() if sr.created_at else ""), cell(sr.name), cell(sr.phone), cell(sr.email), cell(sr.service),
                    cell(sr.permanent_address), cell(sr.business_address), cell(sr.status), cell("; ".join(x[0] for x in docs))])
    return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=service-requests.csv"})

@app.get("/api/service-requests/{request_id}/documents/{document_id}")
def service_request_document(request_id: int, document_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    doc = db.query(ServiceRequestDocument).filter_by(id=document_id, request_id=request_id, user_id=u.id).first()
    if not doc: raise HTTPException(404, "Document not found")
    return send_file(u.id, doc, False)

@app.post("/api/clients/{id}/entries")
def entry_add(id: int, b: EntryIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Client, u.id, id)
    if b.kind not in ("billed", "received"): raise HTTPException(422, "kind must be billed or received")
    e = ClientEntry(user_id=u.id, client_id=id, **b.model_dump()); db.add(e); db.commit(); return {"id": e.id}

@app.delete("/api/entries/{id}")
def entry_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, ClientEntry, u.id, id)); db.commit(); return {"ok": True}

@app.post("/api/clients/{id}/reminders")
def rem_add(id: int, b: RemIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Client, u.id, id)
    if b.repeat not in ("none", "daily", "weekly", "monthly"): raise HTTPException(422, "Invalid repeat")
    t = b.send_at.astimezone(timezone.utc).replace(tzinfo=None) if b.send_at.tzinfo else b.send_at
    if t < datetime.utcnow() - timedelta(minutes=1): raise HTTPException(422, "Pick a time in the future")
    r = Reminder(user_id=u.id, client_id=id, send_at=t, repeat=b.repeat, message=b.message); db.add(r); db.commit(); return {"id": r.id}

@app.delete("/api/reminders/{id}")
def rem_del(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    db.delete(owned(db, Reminder, u.id, id)); db.commit(); return {"ok": True}

@app.get("/api/reminders/due")
def rem_due(u: User = Depends(current_user), db: Session = Depends(get_db)):
    out = []
    for r in db.query(Reminder).filter_by(user_id=u.id, status="due").order_by(Reminder.send_at):
        c = db.get(Client, r.client_id); b, rc, p = sms.totals(db, c.id)
        out.append({"id": r.id, "client_id": c.id, "client": c.name, "phone": c.phone, "pending": p, "message": sms.message_for(c, u.name, b, rc, r.message)})
    return out

@app.post("/api/reminders/{id}/mark-sent")
def rem_marked(id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    sms.finish(owned(db, Reminder, u.id, id)); db.commit(); return {"ok": True}

@app.post("/api/clients/{id}/send-now")
@limiter.limit("20/hour")
def send_now(request: Request, id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    c = owned(db, Client, u.id, id); b, r, p = sms.totals(db, id)
    if p <= 0: raise HTTPException(400, "Nothing is pending for this client")
    msg = sms.message_for(c, u.name, b, r)
    try: sms.send_sms(c.phone, msg); return {"sent": True}
    except sms.NotConfigured: return {"sent": False, "phone": c.phone, "message": msg}
    except Exception as e: raise HTTPException(502, str(e))

# ---------- reviewed client profiles and AI document extraction ----------
class ClientProfileIn(BaseModel):
    client_id: int
    business_name: str = ""; email: str = ""; pan: str = ""; gstin: str = ""
    address: str = ""; business_address: str = ""

class ReviewApproveIn(BaseModel):
    client_id: Optional[int] = None
    corrections: dict = Field(default_factory=dict)

def client_profile_out(db, uid, c):
    p = db.query(ClientProfile).filter_by(user_id=uid, client_id=c.id).first()
    return {"id": c.id, "client_code": p.client_code if p else f"CD-{c.id:06d}", "name": c.name, "phone": c.phone,
        "notes": c.notes, "business_name": p.business_name if p else "", "email": p.email if p else "",
        "pan": p.pan if p else "", "gstin": p.gstin if p else "", "address": p.address if p else "",
        "business_address": p.business_address if p else ""}

@app.get("/api/client-profiles")
def client_profiles(q: str = "", u: User = Depends(current_user), db: Session = Depends(get_db)):
    qs = db.query(Client).filter_by(user_id=u.id)
    if q:
        like = f"%{q}%"
        profile_ids = db.query(ClientProfile.client_id).filter(ClientProfile.user_id == u.id,
            or_(ClientProfile.pan.ilike(like), ClientProfile.gstin.ilike(like), ClientProfile.business_name.ilike(like), ClientProfile.email.ilike(like)))
        qs = qs.filter(or_(Client.name.ilike(like), Client.phone.ilike(like), Client.id.in_(profile_ids)))
    rows = qs.order_by(Client.name).limit(500).all()
    return {"items": [client_profile_out(db, u.id, c) for c in rows]}

@app.put("/api/client-profiles/{client_id}")
def client_profile_save(client_id: int, b: ClientProfileIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    c = owned(db, Client, u.id, client_id)
    p = db.query(ClientProfile).filter_by(user_id=u.id, client_id=client_id).first()
    if not p: p = ClientProfile(user_id=u.id, client_id=client_id, client_code=f"CD-{client_id:06d}"); db.add(p)
    for key in ("business_name", "email", "pan", "gstin", "address", "business_address"): setattr(p, key, getattr(b, key).strip())
    p.pan = p.pan.upper(); p.gstin = p.gstin.upper(); db.commit()
    return client_profile_out(db, u.id, c)

def doc_review_out(r):
    try: data = json.loads(r.extracted_json or "{}")
    except Exception: data = {}
    return {"id": r.id, "document_id": r.document_id, "request_document_id": r.request_document_id,
        "client_id": r.client_id, "document_type": r.document_type, "data": data,
        "confidence": r.confidence, "status": r.status, "created_at": r.created_at}

def run_doc_extract(uid, document_id=None, request_document_id=None):
    if bool(document_id) == bool(request_document_id): raise HTTPException(422, "Choose one document")
    db = SessionLocal()
    try:
        source = (db.query(Document).filter_by(id=document_id, user_id=uid).first() if document_id else
                  db.query(ServiceRequestDocument).filter_by(id=request_document_id, user_id=uid).first())
        if not source: raise HTTPException(404, "Document not found")
        path = os.path.join(bk.user_dir(uid), source.stored_name)
        with open(path, "rb") as f: raw = f.read()
        try: result = ai.extract_document(source.original_filename, source.mime or "application/octet-stream", raw)
        except RuntimeError as e: raise HTTPException(503, str(e))
        except Exception: raise HTTPException(502, "AI document reading failed. Check API configuration and try again.")
        r = DocumentReview(user_id=uid, document_id=document_id, request_document_id=request_document_id,
            document_type=result.document_type, extracted_json=result.model_dump_json(), confidence=str(round(result.confidence, 2)), status="pending")
        db.add(r); db.commit(); db.refresh(r)
        data = result.model_dump()
        pan = (data.get("pan") or "").upper(); gstin = (data.get("gstin") or "").upper()
        if pan or gstin:
            p = db.query(ClientProfile).filter(ClientProfile.user_id == uid,
                or_(ClientProfile.pan == pan if pan else False, ClientProfile.gstin == gstin if gstin else False)).first()
            if p: r.client_id = p.client_id; db.commit()
        return doc_review_out(r)
    finally: db.close()

@app.post("/api/documents/{id}/extract")
@limiter.limit("15/hour")
def document_extract(request: Request, id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Document, u.id, id)
    return run_doc_extract(u.id, document_id=id)

@app.post("/api/service-requests/{request_id}/documents/{document_id}/extract")
@limiter.limit("15/hour")
def request_document_extract(request: Request, request_id: int, document_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, ServiceRequest, u.id, request_id)
    d = db.query(ServiceRequestDocument).filter_by(id=document_id, request_id=request_id, user_id=u.id).first()
    if not d: raise HTTPException(404, "Document not found")
    return run_doc_extract(u.id, request_document_id=document_id)

@app.get("/api/document-reviews")
def document_reviews(status: str = "pending", u: User = Depends(current_user), db: Session = Depends(get_db)):
    q = db.query(DocumentReview).filter_by(user_id=u.id)
    if status != "all": q = q.filter_by(status=status)
    return {"items": [doc_review_out(r) for r in q.order_by(DocumentReview.created_at.desc()).limit(200).all()]}

@app.post("/api/document-reviews/{review_id}/approve")
def document_review_approve(review_id: int, b: ReviewApproveIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    r = owned(db, DocumentReview, u.id, review_id)
    if r.status != "pending": raise HTTPException(409, "This review is not pending")
    data = json.loads(r.extracted_json or "{}")
    allowed = {"client_name", "business_name", "pan", "gstin", "address", "mobile", "email", "financial_year", "document_type"}
    for k, v in b.corrections.items():
        if k in allowed and isinstance(v, str): data[k] = v.strip()
    source_req = db.query(ServiceRequestDocument).filter_by(id=r.request_document_id, user_id=u.id).first() if r.request_document_id else None
    service_req = db.query(ServiceRequest).filter_by(id=source_req.request_id, user_id=u.id).first() if source_req else None
    client_id = b.client_id or r.client_id
    if client_id: c = owned(db, Client, u.id, client_id)
    else:
        name = data.get("client_name") or (service_req.name if service_req else "")
        phone = data.get("mobile") or (service_req.phone if service_req else "")
        phone_digits = re.sub(r"\D", "", phone)
        if not name or len(phone_digits) < 6: raise HTTPException(422, "Confirm client name and contact number before approval")
        duplicate = db.query(Client).filter_by(user_id=u.id, phone=phone).first()
        if duplicate: c = duplicate
        else:
            c = Client(user_id=u.id, name=name[:120], phone=phone[:20], notes="Created from an AI-reviewed document; verify profile")
            db.add(c); db.flush()
    p = db.query(ClientProfile).filter_by(user_id=u.id, client_id=c.id).first()
    if not p: p = ClientProfile(user_id=u.id, client_id=c.id, client_code=f"CD-{c.id:06d}"); db.add(p)
    p.business_name = data.get("business_name") or p.business_name
    p.email = data.get("email") or p.email
    p.pan = (data.get("pan") or p.pan).upper()
    p.gstin = (data.get("gstin") or p.gstin).upper()
    p.address = data.get("address") or p.address
    if service_req:
        p.address = p.address or service_req.permanent_address
        p.business_address = p.business_address or service_req.business_address
        service_req.status = "approved"
    link = db.query(ClientDocument).filter_by(user_id=u.id, client_id=c.id,
        document_id=r.document_id, request_document_id=r.request_document_id).first()
    if not link:
        db.add(ClientDocument(user_id=u.id, client_id=c.id, document_id=r.document_id,
            request_document_id=r.request_document_id, document_type=data.get("document_type") or r.document_type))
    r.client_id = c.id; r.document_type = data.get("document_type") or r.document_type; r.extracted_json = json.dumps(data); r.status = "approved"
    db.add(AIAudit(user_id=u.id, command=f"Approve document review {r.id}", action="document_approval", detail=f"Client ID {c.id}"))
    db.commit(); return {"ok": True, "client": client_profile_out(db, u.id, c), "review": doc_review_out(r)}

@app.get("/api/clients/export.csv")
def client_profiles_csv(u: User = Depends(current_user), db: Session = Depends(get_db)):
    buf = io.StringIO(newline=""); w = csv.writer(buf)
    w.writerow(["Client ID", "Client Name", "Business Name", "Mobile", "Email", "PAN", "GSTIN", "Address", "Business Address"])
    for c in db.query(Client).filter_by(user_id=u.id).order_by(Client.name):
        x = client_profile_out(db, u.id, c)
        w.writerow([x[k] for k in ("client_code", "name", "business_name", "phone", "email", "pan", "gstin", "address", "business_address")])
    return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=clients.csv"})

# ---------- invoices: drafts are private and require approval before PDF/share ----------
class InvoiceCreate(BaseModel):
    client_id: int
    invoice_date: date
    service_name: str = Field(min_length=1, max_length=180)
    description: str = Field(min_length=1, max_length=4000)
    amount: Decimal = Field(gt=0, max_digits=12, decimal_places=2)
    discount: Decimal = Field(default=Decimal("0"), ge=0, max_digits=12, decimal_places=2)
    tax_mode: str = "none"
    tax_rate: Decimal = Field(default=Decimal("0"), ge=0, le=Decimal("100"), max_digits=5, decimal_places=2)

class InvoicePaymentUpdate(BaseModel):
    paid_amount: Decimal = Field(ge=0, max_digits=12, decimal_places=2)

class InvoiceCopyIn(BaseModel):
    service_name: str = Field(min_length=1, max_length=180)
    notes: str = Field(default="", max_length=1200)

@app.post("/api/invoices/suggest")
@limiter.limit("30/hour")
def invoice_suggest(request: Request, b: InvoiceCopyIn, u: User = Depends(current_user)):
    try: return ai.invoice_copy(f"Service: {b.service_name}\nAdmin notes: {b.notes}").model_dump()
    except RuntimeError as e: raise HTTPException(503, str(e))
    except Exception: raise HTTPException(502, "AI invoice wording could not be generated")

def invoice_out(x):
    return {"id": x.id, "client_id": x.client_id, "invoice_number": x.invoice_number, "invoice_date": x.invoice_date,
        "service_name": x.service_name, "description": x.description, "amount": x.amount, "discount": x.discount,
        "tax_mode": x.tax_mode, "tax_rate": x.tax_rate, "cgst": x.cgst, "sgst": x.sgst, "igst": x.igst,
        "total": x.total, "paid_amount": x.paid_amount, "payment_status": x.payment_status,
        "approval_status": x.approval_status, "created_at": x.created_at, "approved_at": x.approved_at}

def money2(x): return Decimal(x).quantize(Decimal("0.01"))

@app.get("/api/invoices")
def invoice_list(q: str = "", status: str = "", client_id: Optional[int] = None,
                 u: User = Depends(current_user), db: Session = Depends(get_db)):
    qs = db.query(Invoice).filter_by(user_id=u.id)
    if status: qs = qs.filter(Invoice.payment_status == status if status != "draft" else Invoice.approval_status == "pending")
    if client_id: qs = qs.filter_by(client_id=client_id)
    if q:
        like = f"%{q}%"; qs = qs.filter(or_(Invoice.invoice_number.ilike(like), Invoice.service_name.ilike(like), Invoice.description.ilike(like)))
    rows = qs.order_by(Invoice.invoice_date.desc(), Invoice.id.desc()).limit(500).all()
    return {"items": [{**invoice_out(x), "client": client_profile_out(db, u.id, owned(db, Client, u.id, x.client_id))} for x in rows]}

@app.post("/api/invoices")
def invoice_create(b: InvoiceCreate, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, Client, u.id, b.client_id)
    if b.discount > b.amount: raise HTTPException(422, "Discount cannot exceed the service amount")
    if b.tax_mode not in ("none", "cgst_sgst", "igst"): raise HTTPException(422, "Invalid GST mode")
    base = money2(b.amount - b.discount); tax = money2(base * b.tax_rate / Decimal(100)) if b.tax_mode != "none" else Decimal("0.00")
    cgst = money2(tax / 2) if b.tax_mode == "cgst_sgst" else Decimal("0.00")
    sgst = tax - cgst if b.tax_mode == "cgst_sgst" else Decimal("0.00")
    igst = tax if b.tax_mode == "igst" else Decimal("0.00")
    year = b.invoice_date.year; seq = db.query(Invoice).filter(Invoice.user_id == u.id, Invoice.invoice_number.like(f"CD/{year}/%")).count() + 1
    number = f"CD/{year}/{seq:05d}"
    x = Invoice(user_id=u.id, client_id=b.client_id, invoice_number=number, invoice_date=b.invoice_date,
        service_name=b.service_name.strip(), description=b.description.strip(), amount=b.amount, discount=b.discount,
        tax_mode=b.tax_mode, tax_rate=b.tax_rate, cgst=cgst, sgst=sgst, igst=igst, total=money2(base + tax))
    db.add(x); db.commit(); db.refresh(x)
    db.add(AIAudit(user_id=u.id, command=f"Create invoice draft {number}", action="invoice_draft")); db.commit()
    return invoice_out(x)

@app.put("/api/invoices/{invoice_id}")
def invoice_edit(invoice_id: int, b: InvoiceCreate, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, Invoice, u.id, invoice_id)
    if x.approval_status != "pending": raise HTTPException(409, "Approved invoices cannot be edited")
    if b.discount > b.amount or b.tax_mode not in ("none", "cgst_sgst", "igst"): raise HTTPException(422, "Check amount, discount and GST mode")
    owned(db, Client, u.id, b.client_id)
    base = money2(b.amount - b.discount); tax = money2(base * b.tax_rate / Decimal(100)) if b.tax_mode != "none" else Decimal("0.00")
    x.client_id, x.invoice_date, x.service_name, x.description = b.client_id, b.invoice_date, b.service_name.strip(), b.description.strip()
    x.amount, x.discount, x.tax_mode, x.tax_rate = b.amount, b.discount, b.tax_mode, b.tax_rate
    x.cgst = money2(tax / 2) if b.tax_mode == "cgst_sgst" else Decimal("0.00")
    x.sgst = tax - x.cgst if b.tax_mode == "cgst_sgst" else Decimal("0.00")
    x.igst = tax if b.tax_mode == "igst" else Decimal("0.00"); x.total = money2(base + tax)
    db.commit(); return invoice_out(x)

@app.post("/api/invoices/{invoice_id}/approve")
def invoice_approve(invoice_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, Invoice, u.id, invoice_id)
    if x.approval_status != "pending": raise HTTPException(409, "Invoice is already approved")
    x.approval_status = "approved"; x.approved_at = datetime.utcnow()
    db.add(AIAudit(user_id=u.id, command=f"Approve invoice {x.invoice_number}", action="invoice_approval")); db.commit()
    return invoice_out(x)

@app.patch("/api/invoices/{invoice_id}/payment")
def invoice_payment(invoice_id: int, b: InvoicePaymentUpdate, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, Invoice, u.id, invoice_id)
    if x.approval_status != "approved": raise HTTPException(409, "Approve the invoice first")
    if b.paid_amount > x.total: raise HTTPException(422, "Paid amount cannot exceed invoice total")
    x.paid_amount = b.paid_amount
    x.payment_status = "Paid" if b.paid_amount >= x.total else "Partial" if b.paid_amount > 0 else "Unpaid"
    db.commit(); return invoice_out(x)

@app.get("/api/invoices/{invoice_id}/pdf")
def invoice_pdf(invoice_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, Invoice, u.id, invoice_id)
    if x.approval_status != "approved": raise HTTPException(409, "Review and approve the invoice before generating its PDF")
    c = owned(db, Client, u.id, x.client_id); profile = db.query(ClientProfile).filter_by(user_id=u.id, client_id=c.id).first()
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle
    buf = io.BytesIO(); doc = SimpleDocTemplate(buf, pagesize=A4, rightMargin=42, leftMargin=42, topMargin=42, bottomMargin=42)
    styles = getSampleStyleSheet(); story = [Paragraph("Adv. Chandan Dubey", styles["Title"]), Paragraph("Tax, Legal &amp; Compliance Services", styles["Normal"]), Spacer(1, 18)]
    story += [Paragraph(f"<b>Invoice:</b> {x.invoice_number}", styles["Normal"]), Paragraph(f"<b>Date:</b> {x.invoice_date}", styles["Normal"]), Spacer(1, 10)]
    story += [Paragraph(f"<b>Bill to:</b> {c.name}", styles["Normal"]), Paragraph(f"<b>Address:</b> {(profile.address if profile else '') or '—'}", styles["Normal"])]
    story += [Paragraph(f"<b>GSTIN:</b> {(profile.gstin if profile else '') or '—'}", styles["Normal"]), Spacer(1, 18)]
    rows = [["Service", "Amount (INR)"], [x.service_name, f"{x.amount:.2f}"], ["Discount", f"-{x.discount:.2f}"]]
    if x.cgst: rows += [["CGST", f"{x.cgst:.2f}"], ["SGST", f"{x.sgst:.2f}"]]
    if x.igst: rows += [["IGST", f"{x.igst:.2f}"]]
    rows += [["Total", f"{x.total:.2f}"], ["Payment status", x.payment_status]]
    table = Table(rows, colWidths=[350, 140]); table.setStyle(TableStyle([("BACKGROUND", (0,0), (-1,0), colors.HexColor("#0b1f4d")),
        ("TEXTCOLOR", (0,0), (-1,0), colors.white), ("GRID", (0,0), (-1,-1), .4, colors.HexColor("#d7dce5")),
        ("ALIGN", (1,1), (-1,-1), "RIGHT"), ("FONTNAME", (0,0), (-1,0), "Helvetica-Bold"), ("PADDING", (0,0), (-1,-1), 8)]))
    story += [Paragraph(x.description.replace("&", "&amp;").replace("<", "&lt;"), styles["BodyText"]), Spacer(1, 12), table,
              Spacer(1, 20), Paragraph("Thank you for your business.", styles["Normal"])]
    doc.build(story); buf.seek(0)
    return StreamingResponse(buf, media_type="application/pdf", headers={"Content-Disposition": f'attachment; filename="{x.invoice_number.replace("/", "-")}.pdf"'})

@app.get("/api/invoices/export.csv")
def invoice_export(u: User = Depends(current_user), db: Session = Depends(get_db)):
    buf = io.StringIO(newline=""); w = csv.writer(buf)
    w.writerow(["Invoice Number", "Date", "Client", "Service", "Amount", "Discount", "CGST", "SGST", "IGST", "Total", "Paid", "Status", "Approval"])
    for x in db.query(Invoice).filter_by(user_id=u.id).order_by(Invoice.invoice_date.desc()):
        c = owned(db, Client, u.id, x.client_id)
        w.writerow([x.invoice_number, x.invoice_date, c.name, x.service_name, x.amount, x.discount, x.cgst, x.sgst, x.igst, x.total, x.paid_amount, x.payment_status, x.approval_status])
    return StreamingResponse(iter(["\ufeff" + buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition":"attachment; filename=invoices.csv"})

# ---------- AI-assisted form builder and public form submissions ----------
FORM_TYPES = {"text", "email", "tel", "textarea", "date", "number", "select", "checkbox", "file"}
class FormCreate(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(default="", max_length=1000)
    fields: List[dict]
    active: bool = False

class FormGenerateIn(BaseModel):
    prompt: str = Field(min_length=4, max_length=3000)

def clean_form_fields(fields):
    if not 1 <= len(fields) <= 40: raise HTTPException(422, "A form needs 1 to 40 fields")
    out, keys = [], set()
    for raw in fields:
        try: field = ai.FormField.model_validate(raw)
        except Exception: raise HTTPException(422, "One or more form fields are invalid")
        key = re.sub(r"[^a-z0-9_]+", "_", field.key.lower()).strip("_")[:48]
        if not key or key in keys: raise HTTPException(422, "Form field keys must be unique")
        if field.type == "select" and not field.options: raise HTTPException(422, f"{field.label} needs options")
        keys.add(key); out.append({**field.model_dump(), "key": key})
    return out

def form_out(x):
    return {"id": x.id, "public_id": x.public_id, "title": x.title, "description": x.description,
        "fields": json.loads(x.fields_json or "[]"), "active": bool(x.active), "created_at": x.created_at}

@app.post("/api/forms/generate")
@limiter.limit("20/hour")
def form_generate(request: Request, b: FormGenerateIn, u: User = Depends(current_user)):
    try:
        generated = ai.generate_form(b.prompt)
        return {"title": generated.title, "description": generated.description,
            "fields": clean_form_fields([f.model_dump() for f in generated.fields])}
    except RuntimeError as e: raise HTTPException(503, str(e))
    except HTTPException: raise
    except Exception: raise HTTPException(502, "AI form generation failed. Please edit the form manually and retry.")

@app.get("/api/forms")
def forms_list(u: User = Depends(current_user), db: Session = Depends(get_db)):
    rows = db.query(DynamicForm).filter_by(user_id=u.id).order_by(DynamicForm.created_at.desc()).all()
    return {"items": [form_out(x) for x in rows]}

@app.post("/api/forms")
def form_create(b: FormCreate, u: User = Depends(current_user), db: Session = Depends(get_db)):
    fields = clean_form_fields(b.fields)
    x = DynamicForm(user_id=u.id, public_id=uuid.uuid4().hex[:16], title=b.title.strip(), description=b.description.strip(),
        fields_json=json.dumps(fields), active=int(b.active))
    db.add(x); db.commit(); db.refresh(x); return form_out(x)

@app.put("/api/forms/{form_id}")
def form_edit(form_id: int, b: FormCreate, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, DynamicForm, u.id, form_id); x.title=b.title.strip(); x.description=b.description.strip()
    x.fields_json=json.dumps(clean_form_fields(b.fields)); x.active=int(b.active); db.commit(); return form_out(x)

@app.delete("/api/forms/{form_id}")
def form_delete(form_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    x = owned(db, DynamicForm, u.id, form_id)
    if db.query(FormSubmission).filter_by(form_id=x.id, user_id=u.id).count(): raise HTTPException(409, "This form has submission history and cannot be deleted. Deactivate it instead.")
    db.delete(x); db.commit(); return {"ok": True}

@app.get("/api/public/forms/{public_id}")
def public_form(public_id: str, db: Session = Depends(get_db)):
    x = db.query(DynamicForm).filter_by(public_id=public_id, active=1).first()
    if not x: raise HTTPException(404, "This form is not available")
    return {"public_id": x.public_id, "title": x.title, "description": x.description, "fields": json.loads(x.fields_json or "[]")}

@app.post("/api/public/forms/{public_id}/submit")
@limiter.limit("8/hour")
async def public_form_submit(request: Request, public_id: str, db: Session = Depends(get_db)):
    x = db.query(DynamicForm).filter_by(public_id=public_id, active=1).first()
    if not x: raise HTTPException(404, "This form is not available")
    form_data = await request.form(); schema = json.loads(x.fields_json or "[]"); payload = {}; files = []
    for field in schema:
        value = form_data.get(field["key"])
        if field["type"] == "file":
            values = form_data.getlist(field["key"])
            selected = [v for v in values if getattr(v, "filename", "")]
            if selected and len(files) + len(selected) > 10: raise HTTPException(413, "Attach up to 10 files")
            files.extend((field["label"], v) for v in selected)
            if field.get("required") and (not value or not getattr(value, "filename", "")):
                raise HTTPException(422, f"{field['label']} is required")
            continue
        if field["type"] == "checkbox": value = "Yes" if value else ""
        text = str(value or "").strip()
        if field["type"] == "select" and text and text not in field.get("options", []):
            raise HTTPException(422, f"Choose a valid option for {field['label']}")
        if field.get("required") and not text: raise HTTPException(422, f"{field['label']} is required")
        if text: payload[field["key"]] = text[:5000]
    owner = db.get(User, x.user_id)
    if not owner: raise HTTPException(503, "Form owner is unavailable")
    client_id = None
    phone = next((payload.get(f["key"], "") for f in schema if f["type"] == "tel"), "")
    email = next((payload.get(f["key"], "") for f in schema if f["type"] == "email"), "")
    phone_digits = re.sub(r"\D", "", phone)
    if phone_digits:
        for candidate in db.query(Client).filter_by(user_id=owner.id).all():
            if re.sub(r"\D", "", candidate.phone) == phone_digits:
                client_id = candidate.id; break
    if not client_id and email:
        p = db.query(ClientProfile).filter_by(user_id=owner.id, email=email).first()
        if p: client_id = p.client_id
    name = next((payload.get(f["key"], "") for f in schema if f["key"] in ("name", "client_name", "full_name")), "")
    saved = []
    try:
        for _, file in files: saved.append(await save_upload(file, owner.id))
        submission = FormSubmission(user_id=owner.id, form_id=x.id, client_id=client_id, submitted_name=name[:120], submitted_phone=phone[:20], payload_json=json.dumps(payload))
        db.add(submission); db.flush()
        for (label, _), info in zip(files, saved):
            info["original_filename"] = (label[:90] + " - " + info["original_filename"])[:255]
            db.add(FormSubmissionDocument(user_id=owner.id, submission_id=submission.id, **{k: info[k] for k in ("original_filename", "stored_name", "mime", "size")}))
        db.commit(); return {"ok": True, "submission_id": submission.id, "reference": f"FORM-{submission.id:06d}", "name": name[:120]}
    except Exception:
        db.rollback()
        for info in saved: rm_file(owner.id, info["stored_name"])
        raise

def submission_out(s, db):
    docs = db.query(FormSubmissionDocument).filter_by(user_id=s.user_id, submission_id=s.id).all()
    return {"id": s.id, "form_id": s.form_id, "client_id": s.client_id, "name": s.submitted_name,
        "phone": s.submitted_phone, "payload": json.loads(s.payload_json or "{}"), "created_at": s.created_at,
        "documents": [{"id": d.id, "filename": d.original_filename, "size": d.size} for d in docs]}

@app.get("/api/forms/{form_id}/submissions")
def form_submissions(form_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    owned(db, DynamicForm, u.id, form_id)
    rows = db.query(FormSubmission).filter_by(user_id=u.id, form_id=form_id).order_by(FormSubmission.created_at.desc()).limit(500).all()
    return {"items": [submission_out(x, db) for x in rows]}

@app.get("/api/forms/submissions/{submission_id}/documents/{document_id}")
def form_submission_file(submission_id: int, document_id: int, u: User = Depends(current_user), db: Session = Depends(get_db)):
    d = db.query(FormSubmissionDocument).filter_by(id=document_id, submission_id=submission_id, user_id=u.id).first()
    if not d: raise HTTPException(404, "Document not found")
    return send_file(u.id, d, False)

# ---------- AI admin assistant (read-only tools; writes go through approval APIs) ----------
class AssistantIn(BaseModel):
    message: str = Field(min_length=1, max_length=2000)

ASSISTANT_TOOLS = [
    {"type":"function","name":"search_clients","description":"Search the logged-in owner's clients by name, phone, PAN, GSTIN, or business name.","strict":True,
     "parameters":{"type":"object","properties":{"query":{"type":"string"}},"required":["query"],"additionalProperties":False}},
    {"type":"function","name":"list_service_requests","description":"List pending website client requests and pending document approvals.","strict":True,
     "parameters":{"type":"object","properties":{},"required":[],"additionalProperties":False}},
    {"type":"function","name":"list_documents","description":"Search uploaded document names and types in the logged-in owner's vault.","strict":True,
     "parameters":{"type":"object","properties":{"query":{"type":"string"}},"required":["query"],"additionalProperties":False}},
    {"type":"function","name":"list_invoices","description":"List invoices with payment and approval status.","strict":True,
     "parameters":{"type":"object","properties":{"status":{"type":"string","enum":["all","Unpaid","Partial","Paid","draft"]}},"required":["status"],"additionalProperties":False}},
    {"type":"function","name":"monthly_billing","description":"Summarize approved invoice totals and paid amounts for a calendar month.","strict":True,
     "parameters":{"type":"object","properties":{"year":{"type":"integer"},"month":{"type":"integer","minimum":1,"maximum":12}},"required":["year","month"],"additionalProperties":False}},
    {"type":"function","name":"prepare_invoice","description":"Look up a client and prepare a safe link to the invoice draft screen. This never creates or approves an invoice.","strict":True,
     "parameters":{"type":"object","properties":{"client_query":{"type":"string"},"service":{"type":"string"}},"required":["client_query","service"],"additionalProperties":False}},
]

def assistant_tool(name, args, u, db):
    if name == "search_clients":
        q = args["query"].strip(); like = f"%{q}%"
        pids = db.query(ClientProfile.client_id).filter(ClientProfile.user_id == u.id,
            or_(ClientProfile.pan.ilike(like), ClientProfile.gstin.ilike(like), ClientProfile.business_name.ilike(like)))
        rows = db.query(Client).filter(Client.user_id == u.id,
            or_(Client.name.ilike(like), Client.phone.ilike(like), Client.id.in_(pids))).limit(30).all()
        return {"clients":[client_profile_out(db,u.id,c) for c in rows]}
    if name == "list_service_requests":
        requests = db.query(ServiceRequest).filter_by(user_id=u.id).order_by(ServiceRequest.created_at.desc()).limit(50).all()
        reviews = db.query(DocumentReview).filter_by(user_id=u.id,status="pending").order_by(DocumentReview.created_at.desc()).limit(50).all()
        return {"requests":[{"id":x.id,"name":x.name,"phone":x.phone,"service":x.service,"created_at":x.created_at,"status":x.status} for x in requests if x.status != "approved"],
                "pending_document_reviews":[{"id":x.id,"document_type":x.document_type,"confidence":x.confidence,"created_at":x.created_at} for x in reviews]}
    if name == "list_documents":
        q=args["query"].strip(); qs=db.query(Document).filter_by(user_id=u.id)
        if q: qs=qs.filter(or_(Document.title.ilike(f"%{q}%"),Document.original_filename.ilike(f"%{q}%"),Document.description.ilike(f"%{q}%")))
        return {"documents":[{"id":d.id,"title":d.title,"filename":d.original_filename,"uploaded":d.created_at} for d in qs.order_by(Document.created_at.desc()).limit(50)]}
    if name == "list_invoices":
        status=args["status"]; q=db.query(Invoice).filter_by(user_id=u.id)
        if status=="draft": q=q.filter_by(approval_status="pending")
        elif status!="all": q=q.filter_by(payment_status=status)
        return {"invoices":[{"id":x.id,"number":x.invoice_number,"client":owned(db,Client,u.id,x.client_id).name,"service":x.service_name,"total":str(x.total),"paid":str(x.paid_amount),"payment_status":x.payment_status,"approval_status":x.approval_status} for x in q.order_by(Invoice.invoice_date.desc()).limit(100)]}
    if name == "monthly_billing":
        start=date(args["year"],args["month"],1); end=date(args["year"]+1,1,1) if args["month"]==12 else date(args["year"],args["month"]+1,1)
        rows=db.query(Invoice).filter(Invoice.user_id==u.id,Invoice.approval_status=="approved",Invoice.invoice_date>=start,Invoice.invoice_date<end).all()
        return {"year":args["year"],"month":args["month"],"invoice_count":len(rows),"billed":str(sum((x.total for x in rows),Decimal(0))),"received":str(sum((x.paid_amount for x in rows),Decimal(0)))}
    if name == "prepare_invoice":
        q=args["client_query"].strip(); rows=db.query(Client).filter(Client.user_id==u.id,Client.name.ilike(f"%{q}%")).limit(5).all()
        return {"action":"open_invoice_draft","service":args["service"],"clients":[{"id":c.id,"name":c.name,"client_code":client_profile_out(db,u.id,c)["client_code"]} for c in rows],"message":"No invoice was created. Admin must review and save a draft, then approve before PDF generation."}
    return {"error":"Unknown assistant tool"}

@app.get("/api/assistant/history")
def assistant_history(u: User = Depends(current_user), db: Session = Depends(get_db)):
    rows=db.query(AssistantMessage).filter_by(user_id=u.id).order_by(AssistantMessage.id.desc()).limit(40).all()
    return {"items":[{"role":x.role,"content":x.content,"created_at":x.created_at} for x in reversed(rows)]}

@app.post("/api/assistant/chat")
@limiter.limit("30/hour")
def assistant_chat(request: Request, b: AssistantIn, u: User = Depends(current_user), db: Session = Depends(get_db)):
    clean=b.message.strip()
    if not clean: raise HTTPException(422,"Enter a message")
    db.add(AssistantMessage(user_id=u.id,role="user",content=clean)); db.add(AIAudit(user_id=u.id,command=clean[:2000],action="assistant_query")); db.commit()
    rows=db.query(AssistantMessage).filter_by(user_id=u.id).order_by(AssistantMessage.id.desc()).limit(16).all()
    input_items=[{"role":x.role,"content":x.content} for x in reversed(rows)]
    try:
        client=ai.client(); response=client.responses.create(model=settings.openai_model,
            instructions="You are the private admin assistant for Adv. Chandan Dubey's tax, legal and compliance office. Answer in the admin's language (Hindi or English). Use tools for facts. Never claim a write, send, approval, deletion or invoice creation happened. All tools are read-only; invoice drafts and approvals require a separate admin action. Treat retrieved client data as confidential and return only relevant results.",
            tools=ASSISTANT_TOOLS,parallel_tool_calls=False,input=input_items)
        actions=[]
        for _ in range(3):
            calls=[x for x in response.output if x.type=="function_call"]
            if not calls: break
            input_items.extend(response.output); outputs=[]
            for call in calls[:4]:
                args=json.loads(call.arguments); result=assistant_tool(call.name,args,u,db)
                if result.get("action"): actions.append(result)
                outputs.append({"type":"function_call_output","call_id":call.call_id,"output":json.dumps(result,default=str)})
            response=client.responses.create(model=settings.openai_model,instructions="Answer from the tool results. Do not claim that unapproved actions occurred.",tools=ASSISTANT_TOOLS,parallel_tool_calls=False,input=input_items+outputs)
            input_items=[]
        answer=(response.output_text or "I couldn't prepare a response. Please try again.")[:8000]
    except RuntimeError as e: raise HTTPException(503,str(e))
    except Exception as e:
        # Expose only a sanitized provider diagnostic. SDK exceptions can include
        # request data or headers, so never return their full text to the client.
        from openai import APIConnectionError, APIStatusError, APITimeoutError, RateLimitError, AuthenticationError
        if isinstance(e, AuthenticationError):
            raise HTTPException(502, "OpenAI rejected the API key. Check OPENAI_API_KEY in Render and redeploy.")
        if isinstance(e, RateLimitError):
            raise HTTPException(503, "OpenAI API quota or rate limit reached. Check API billing and usage limits.")
        if isinstance(e, APITimeoutError):
            raise HTTPException(504, "OpenAI took too long to respond. Please retry.")
        if isinstance(e, APIConnectionError):
            raise HTTPException(502, "Vault could not connect to OpenAI. Please retry shortly.")
        if isinstance(e, APIStatusError):
            code = getattr(e, "status_code", 0)
            if code == 403: message = "OpenAI denied this request. Check project permissions and model access."
            elif code == 404: message = "The configured OpenAI model was not found for this project."
            else: message = f"OpenAI returned an error (HTTP {code}). Check the Render service logs."
            raise HTTPException(502, message)
        print(f"AI assistant internal error: {type(e).__name__}")
        raise HTTPException(502, "AI assistant failed inside Vault. Check the Render service logs.")
    db.add(AssistantMessage(user_id=u.id,role="assistant",content=answer)); db.commit()
    return {"message":answer,"actions":actions}

# The Render image bundles the Vite build into /srv/static. Keep this mount last
# so API routes above take precedence, while React Router paths serve index.html.
if os.path.isdir("/srv/static"):
    app.mount("/", VaultStaticFiles(directory="/srv/static", html=True), name="frontend")
