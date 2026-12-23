from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    database_url: str
    secret_key: str
    backup_passphrase: str
    reset_secret: str
    storage_dir: str = "/data/files"
    backup_dir: str = "/data/backups"
    access_minutes: int = 30
    max_upload_mb: int = 25
    allow_registration: bool = False
    cors_origins: str = "http://localhost:5173,https://atuld-123.github.io,https://adv-app-2bwy.onrender.com"
    sms_provider: str = ""  # "twilio" to send SMS automatically; empty = manual one-tap SMS
    twilio_sid: str = ""
    twilio_token: str = ""
    twilio_from: str = ""
    default_country_code: str = "+91"
    currency_label: str = "Rs"
    openai_api_key: str = ""
    openai_model: str = "gpt-6.3-astra"

settings = Settings()
