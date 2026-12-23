from datetime import datetime
from sqlalchemy import (create_engine, Column, Integer, String, Text, DateTime, Date, BigInteger,
                        Numeric, ForeignKey, Index, UniqueConstraint, func)
from sqlalchemy.orm import declarative_base, sessionmaker
from .config import settings

database_url = settings.database_url
# Render's Postgres connection string uses the generic ``postgresql://`` scheme.
# Select the installed psycopg2 driver explicitly; newer SQLAlchemy releases may
# otherwise resolve the generic scheme to psycopg (v3).
if database_url.startswith("postgres://"):
    database_url = "postgresql+psycopg2://" + database_url[len("postgres://"):]
elif database_url.startswith("postgresql://"):
    database_url = "postgresql+psycopg2://" + database_url[len("postgresql://"):]

engine = create_engine(database_url, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False)
Base = declarative_base()
_now = dict(default=datetime.utcnow)
UID = lambda: Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True)

class User(Base):
    __tablename__ = "users"
    id = Column(Integer, primary_key=True)
    email = Column(String(255), unique=True, nullable=False)
    name = Column(String(120), nullable=False)
    password_hash = Column(String(255), nullable=False)
    pin_hash = Column(String(255))
    created_at = Column(DateTime, **_now)

class Category(Base):
    __tablename__ = "categories"
    id = Column(Integer, primary_key=True)
    name = Column(String(80), unique=True, nullable=False)

class Folder(Base):
    __tablename__ = "folders"
    id = Column(Integer, primary_key=True); user_id = UID()
    name = Column(String(120), nullable=False)
    created_at = Column(DateTime, **_now)
    __table_args__ = (UniqueConstraint("user_id", "name"),)

class Document(Base):
    __tablename__ = "documents"
    id = Column(Integer, primary_key=True); user_id = UID()
    title = Column(String(255), nullable=False)
    original_filename = Column(String(255), nullable=False)
    stored_name = Column(String(80), nullable=False)
    mime = Column(String(120)); size = Column(BigInteger, nullable=False)
    sha256 = Column(String(64), nullable=False)
    category_id = Column(Integer, ForeignKey("categories.id"))
    folder_id = Column(Integer, ForeignKey("folders.id", ondelete="SET NULL"))
    description = Column(Text, default="")
    created_at = Column(DateTime, **_now)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    last_viewed_at = Column(DateTime)
    __table_args__ = (Index("ix_doc_user_created", "user_id", "created_at"),
                      Index("ix_doc_user_sha", "user_id", "sha256"))

class Tag(Base):
    __tablename__ = "tags"
    id = Column(Integer, primary_key=True); user_id = UID()
    name = Column(String(60), nullable=False)
    __table_args__ = (UniqueConstraint("user_id", "name"),)

class DocTag(Base):
    __tablename__ = "document_tags"
    id = Column(Integer, primary_key=True); user_id = UID()
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False, index=True)
    tag_id = Column(Integer, ForeignKey("tags.id", ondelete="CASCADE"), nullable=False)

class Favorite(Base):
    __tablename__ = "favorites"
    id = Column(Integer, primary_key=True); user_id = UID()
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), nullable=False)
    __table_args__ = (UniqueConstraint("user_id", "document_id"),)

class Payment(Base):
    __tablename__ = "payments"
    id = Column(Integer, primary_key=True); user_id = UID()
    transaction_id = Column(String(40), nullable=False)
    payment_date = Column(Date, nullable=False)
    description = Column(String(255), nullable=False)
    category = Column(String(40), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    method = Column(String(40), default="")
    reference = Column(String(120), default="")
    status = Column(String(10), nullable=False, default="Paid")
    notes = Column(Text, default="")
    created_at = Column(DateTime, **_now)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    __table_args__ = (UniqueConstraint("user_id", "transaction_id"),
                      Index("ix_pay_user_date", "user_id", "payment_date"))

class PaymentReceipt(Base):
    __tablename__ = "payment_receipts"
    id = Column(Integer, primary_key=True); user_id = UID()
    payment_id = Column(Integer, ForeignKey("payments.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_name = Column(String(80), nullable=False)
    mime = Column(String(120)); size = Column(BigInteger, nullable=False)
    created_at = Column(DateTime, **_now)

class BackupHistory(Base):
    __tablename__ = "backup_history"
    id = Column(Integer, primary_key=True); user_id = UID()
    filename = Column(String(120), nullable=False)
    size = Column(BigInteger, default=0)
    status = Column(String(20), default="ok")
    created_at = Column(DateTime, **_now)

class AppSetting(Base):
    __tablename__ = "app_settings"
    id = Column(Integer, primary_key=True); user_id = UID()
    key = Column(String(60), nullable=False); value = Column(Text, default="")
    __table_args__ = (UniqueConstraint("user_id", "key"),)

CATEGORIES = ["Personal Documents", "Identity Documents", "Education Certificates", "Job Documents",
              "Salary Slips", "Bank Statements", "Payment Receipts", "Insurance", "Property Documents",
              "Medical Records", "Other Documents"]

class Client(Base):
    __tablename__ = "clients"
    id = Column(Integer, primary_key=True); user_id = UID()
    name = Column(String(120), nullable=False)
    phone = Column(String(20), nullable=False)
    notes = Column(Text, default="")
    created_at = Column(DateTime, **_now)

class ServiceRequest(Base):
    __tablename__ = "service_requests"
    id = Column(Integer, primary_key=True); user_id = UID()
    name = Column(String(120), nullable=False)
    phone = Column(String(20), nullable=False)
    email = Column(String(255), nullable=False)
    service = Column(String(160), nullable=False)
    permanent_address = Column(Text, nullable=False)
    business_address = Column(Text, nullable=False)
    status = Column(String(20), nullable=False, default="new")
    created_at = Column(DateTime, **_now)
    __table_args__ = (Index("ix_service_request_user_created", "user_id", "created_at"),)

class ServiceRequestDocument(Base):
    __tablename__ = "service_request_documents"
    id = Column(Integer, primary_key=True); user_id = UID()
    request_id = Column(Integer, ForeignKey("service_requests.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_name = Column(String(80), nullable=False)
    mime = Column(String(120)); size = Column(BigInteger, nullable=False)
    created_at = Column(DateTime, **_now)

class ClientProfile(Base):
    __tablename__ = "client_profiles"
    id = Column(Integer, primary_key=True); user_id = UID()
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    client_code = Column(String(24), nullable=False)
    business_name = Column(String(180), default="")
    email = Column(String(255), default="")
    pan = Column(String(20), default="")
    gstin = Column(String(20), default="")
    address = Column(Text, default="")
    business_address = Column(Text, default="")
    created_at = Column(DateTime, **_now)
    __table_args__ = (UniqueConstraint("user_id", "client_id"), UniqueConstraint("user_id", "client_code"))

class ClientDocument(Base):
    __tablename__ = "client_documents"
    id = Column(Integer, primary_key=True); user_id = UID()
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    request_document_id = Column(Integer, ForeignKey("service_request_documents.id", ondelete="CASCADE"), index=True)
    document_type = Column(String(80), default="Other")
    created_at = Column(DateTime, **_now)

class DocumentReview(Base):
    __tablename__ = "document_reviews"
    id = Column(Integer, primary_key=True); user_id = UID()
    document_id = Column(Integer, ForeignKey("documents.id", ondelete="CASCADE"), index=True)
    request_document_id = Column(Integer, ForeignKey("service_request_documents.id", ondelete="CASCADE"), index=True)
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="SET NULL"), index=True)
    document_type = Column(String(80), default="Other")
    extracted_json = Column(Text, nullable=False, default="{}")
    confidence = Column(String(20), default="low")
    status = Column(String(20), nullable=False, default="pending")
    created_at = Column(DateTime, **_now)

class Invoice(Base):
    __tablename__ = "invoices"
    id = Column(Integer, primary_key=True); user_id = UID()
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    invoice_number = Column(String(40), nullable=False)
    invoice_date = Column(Date, nullable=False)
    service_name = Column(String(180), nullable=False)
    description = Column(Text, nullable=False, default="")
    amount = Column(Numeric(12, 2), nullable=False)
    discount = Column(Numeric(12, 2), nullable=False, default=0)
    tax_mode = Column(String(20), nullable=False, default="none")
    tax_rate = Column(Numeric(5, 2), nullable=False, default=0)
    cgst = Column(Numeric(12, 2), nullable=False, default=0)
    sgst = Column(Numeric(12, 2), nullable=False, default=0)
    igst = Column(Numeric(12, 2), nullable=False, default=0)
    total = Column(Numeric(12, 2), nullable=False)
    paid_amount = Column(Numeric(12, 2), nullable=False, default=0)
    payment_status = Column(String(20), nullable=False, default="Unpaid")
    approval_status = Column(String(20), nullable=False, default="pending")
    created_at = Column(DateTime, **_now)
    approved_at = Column(DateTime)
    __table_args__ = (UniqueConstraint("user_id", "invoice_number"), Index("ix_invoice_user_date", "user_id", "invoice_date"))

class DynamicForm(Base):
    __tablename__ = "dynamic_forms"
    id = Column(Integer, primary_key=True); user_id = UID()
    public_id = Column(String(32), nullable=False, unique=True)
    title = Column(String(160), nullable=False)
    description = Column(Text, default="")
    fields_json = Column(Text, nullable=False, default="[]")
    active = Column(Integer, nullable=False, default=0)
    created_at = Column(DateTime, **_now)

class FormSubmission(Base):
    __tablename__ = "form_submissions"
    id = Column(Integer, primary_key=True); user_id = UID()
    form_id = Column(Integer, ForeignKey("dynamic_forms.id", ondelete="CASCADE"), nullable=False, index=True)
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="SET NULL"), index=True)
    submitted_name = Column(String(120), default="")
    submitted_phone = Column(String(20), default="")
    payload_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime, **_now)

class FormSubmissionDocument(Base):
    __tablename__ = "form_submission_documents"
    id = Column(Integer, primary_key=True); user_id = UID()
    submission_id = Column(Integer, ForeignKey("form_submissions.id", ondelete="CASCADE"), nullable=False, index=True)
    original_filename = Column(String(255), nullable=False)
    stored_name = Column(String(80), nullable=False)
    mime = Column(String(120)); size = Column(BigInteger, nullable=False)
    created_at = Column(DateTime, **_now)

class AssistantMessage(Base):
    __tablename__ = "assistant_messages"
    id = Column(Integer, primary_key=True); user_id = UID()
    role = Column(String(10), nullable=False)
    content = Column(Text, nullable=False)
    created_at = Column(DateTime, **_now)

class AIAudit(Base):
    __tablename__ = "ai_audit"
    id = Column(Integer, primary_key=True); user_id = UID()
    command = Column(Text, nullable=False)
    action = Column(String(80), default="chat")
    detail = Column(Text, default="")
    created_at = Column(DateTime, **_now)

class ClientEntry(Base):  # kind: billed (amount due from client) | received (amount paid by client)
    __tablename__ = "client_entries"
    id = Column(Integer, primary_key=True); user_id = UID()
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    kind = Column(String(10), nullable=False)
    amount = Column(Numeric(12, 2), nullable=False)
    entry_date = Column(Date, nullable=False)
    note = Column(String(255), default="")
    created_at = Column(DateTime, **_now)

class Reminder(Base):  # status: scheduled | due (needs manual send) | sent | failed | done
    __tablename__ = "reminders"
    id = Column(Integer, primary_key=True); user_id = UID()
    client_id = Column(Integer, ForeignKey("clients.id", ondelete="CASCADE"), nullable=False, index=True)
    send_at = Column(DateTime, nullable=False)  # naive UTC
    repeat = Column(String(10), default="none")
    message = Column(Text, default="")
    status = Column(String(10), default="scheduled")
    last_sent_at = Column(DateTime)
    last_error = Column(String(255), default="")
    created_at = Column(DateTime, **_now)
    __table_args__ = (Index("ix_rem_status_time", "status", "send_at"),)
