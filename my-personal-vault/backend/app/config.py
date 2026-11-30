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
    cors_origins: str = "http://localhost:5173"

settings = Settings()
