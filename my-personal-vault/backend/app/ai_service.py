import base64
import os
from typing import Literal, Optional

from openai import OpenAI
from pydantic import BaseModel, Field

from .config import settings


def client() -> OpenAI:
    if not settings.openai_api_key:
        raise RuntimeError("OpenAI API is not configured. Add OPENAI_API_KEY in the backend environment.")
    return OpenAI(api_key=settings.openai_api_key, timeout=45, max_retries=1)


class DocumentExtraction(BaseModel):
    document_type: Literal["PAN Card", "Aadhaar Card", "GST Certificate", "ITR", "Bank Statement", "Invoice", "Other"]
    client_name: Optional[str] = None
    business_name: Optional[str] = None
    pan: Optional[str] = None
    gstin: Optional[str] = None
    address: Optional[str] = None
    mobile: Optional[str] = None
    email: Optional[str] = None
    financial_year: Optional[str] = None
    confidence: float = Field(ge=0, le=1)
    notes: str = ""


def extract_document(filename: str, mime: str, data: bytes) -> DocumentExtraction:
    suffix = os.path.splitext(filename)[1].lower()
    data_url = f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"
    if suffix == ".pdf":
        attachment = {"type": "input_file", "filename": os.path.basename(filename), "file_data": data_url}
    elif suffix in (".png", ".jpg", ".jpeg"):
        attachment = {"type": "input_image", "image_url": data_url, "detail": "high"}
    else:
        raise ValueError("AI reading supports PDF, JPG, JPEG and PNG files")
    response = client().responses.parse(
        model=settings.openai_model,
        input=[
            {"role": "system", "content": "Read this Indian business or tax document. Extract only clearly visible values. Never infer or invent personal IDs. Use null for missing or uncertain values. Classify it as PAN Card, Aadhaar Card, GST Certificate, ITR, Bank Statement, Invoice, or Other. This is a draft for human verification; do not treat it as legally verified."},
            {"role": "user", "content": [attachment, {"type": "input_text", "text": "Extract document type, client and business identifiers, address, contact details and financial year."}]},
        ],
        text_format=DocumentExtraction,
    )
    if not response.output_parsed:
        raise RuntimeError("The AI could not read this document. Try a clearer scan or enter the details manually.")
    return response.output_parsed


class FormField(BaseModel):
    key: str = Field(min_length=1, max_length=48)
    label: str = Field(min_length=1, max_length=100)
    type: Literal["text", "email", "tel", "textarea", "date", "number", "select", "checkbox", "file"]
    required: bool = False
    options: list[str] = []


class GeneratedForm(BaseModel):
    title: str = Field(min_length=1, max_length=160)
    description: str = Field(max_length=1000)
    fields: list[FormField] = Field(min_length=1, max_length=40)


def generate_form(prompt: str) -> GeneratedForm:
    response = client().responses.parse(
        model=settings.openai_model,
        input=[
            {"role": "system", "content": "Create a clear client intake form schema for an Indian CA/legal/tax services practice. Include only fields relevant to the request, use short unique snake_case keys, mark genuinely necessary fields required, and do not ask for passwords, OTPs, or banking PINs."},
            {"role": "user", "content": prompt[:3000]},
        ],
        text_format=GeneratedForm,
    )
    if not response.output_parsed:
        raise RuntimeError("The AI did not return a valid form schema")
    return response.output_parsed


class InvoiceCopy(BaseModel):
    service_name: str = Field(min_length=1, max_length=180)
    description: str = Field(min_length=1, max_length=1500)


def invoice_copy(prompt: str) -> InvoiceCopy:
    response = client().responses.parse(
        model=settings.openai_model,
        input=[
            {"role": "system", "content": "Prepare concise, professional invoice service wording for a legal, accounting or tax services practice. Never invent fees, dates, GST numbers, tax rates, or legal outcomes."},
            {"role": "user", "content": prompt[:2000]},
        ],
        text_format=InvoiceCopy,
    )
    if not response.output_parsed:
        raise RuntimeError("The AI did not return invoice wording")
    return response.output_parsed
