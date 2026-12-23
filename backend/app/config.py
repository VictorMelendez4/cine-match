import ipaddress
import re
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.services.url_safety import validate_tmdb_base_url

_EMBEDDING_MODEL_RE = re.compile(r"^[A-Za-z0-9._/-]{1,120}$")


def _parse_and_validate_cors_origins(raw: str) -> list[str]:
    origins: list[str] = []
    for entry in raw.split(","):
        origin = entry.strip().strip('"').strip("'")
        if not origin:
            continue
        if origin == "*" or "*" in origin:
            raise ValueError("CORS origins no puede contener comodines ('*').")
        parsed = urlsplit(origin)
        if parsed.scheme.lower() not in ("http", "https"):
            raise ValueError("CORS origin debe usar esquema http o https.")
        if parsed.username is not None or parsed.password is not None:
            raise ValueError("CORS origin no puede incluir credenciales.")
        if not parsed.netloc or not parsed.hostname:
            raise ValueError("CORS origin debe incluir un host válido.")
        if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
            raise ValueError("CORS origin no puede incluir ruta, query ni fragmento.")
        origins.append(f"{parsed.scheme.lower()}://{parsed.netloc}")
    return origins


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    tmdb_api_key: SecretStr = SecretStr("")
    demo_mode: bool = True
    debug: bool = False
    enable_docs: bool = False
    embedding_model: str = "paraphrase-multilingual-MiniLM-L12-v2"
    cors_origins: str = (
        "http://localhost:5173,http://127.0.0.1:5173,"
        "http://localhost:4173,http://127.0.0.1:4173"
    )
    tmdb_base_url: str = "https://api.themoviedb.org/3"
    watch_region: str = "MX"
    max_request_body_bytes: int = Field(default=65_536, ge=1)
    rate_limit_enabled: bool = True
    rate_limit_recommend_per_min: int = Field(default=20, ge=1)
    rate_limit_search_per_min: int = Field(default=60, ge=1)
    rate_limit_read_per_min: int = Field(default=120, ge=1)
    trusted_proxy_ips: str = ""
    static_dir: str = ""
    telemetry_admin_token: SecretStr = SecretStr("")
    telemetry_db_path: str = ""
    supabase_url: str = ""
    supabase_service_role_key: SecretStr = SecretStr("")

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("tmdb_base_url")
    @classmethod
    def _validate_tmdb_base_url(cls, value: str) -> str:
        return validate_tmdb_base_url(value)

    @field_validator("embedding_model")
    @classmethod
    def _validate_embedding_model(cls, value: str) -> str:
        cleaned = value.strip()
        if cleaned.startswith("/") or ".." in cleaned or not _EMBEDDING_MODEL_RE.fullmatch(cleaned):
            raise ValueError("Nombre de modelo de embeddings inválido.")
        return cleaned

    @field_validator("cors_origins")
    @classmethod
    def _validate_cors_origins(cls, value: str) -> str:
        _parse_and_validate_cors_origins(value)
        return value

    @field_validator("supabase_url")
    @classmethod
    def _validate_supabase_url(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            return ""
        if "*" in cleaned:
            raise ValueError("SUPABASE_URL no puede contener comodines ('*').")
        parsed = urlsplit(cleaned)
        if parsed.scheme.lower() != "https":
            raise ValueError("SUPABASE_URL debe usar esquema https.")
        if parsed.username is not None or parsed.password is not None:
            raise ValueError("SUPABASE_URL no puede incluir credenciales.")
        if not parsed.netloc or not parsed.hostname:
            raise ValueError("SUPABASE_URL debe incluir un host válido.")
        if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
            raise ValueError("SUPABASE_URL no puede incluir ruta, query ni fragmento.")
        return f"https://{parsed.netloc}"

    @field_validator("trusted_proxy_ips")
    @classmethod
    def _validate_trusted_proxies(cls, value: str) -> str:
        for entry in value.split(","):
            ip_str = entry.strip()
            if ip_str:
                ipaddress.ip_network(ip_str, strict=False)
        return value

    @property
    def is_demo_mode(self) -> bool:
        """Return True if demo mode is forced or no TMDB API key is configured."""
        return self.demo_mode or not self.tmdb_api_key.get_secret_value().strip()

    @property
    def has_supabase_service(self) -> bool:
        """Return True when server-side Supabase REST persistence is configured."""
        return bool(
            self.supabase_url.strip()
            and self.supabase_service_role_key.get_secret_value().strip()
        )

    @property
    def cors_origin_list(self) -> list[str]:
        return _parse_and_validate_cors_origins(self.cors_origins)

    @property
    def trusted_proxy_ip_set(self) -> frozenset[str]:
        return frozenset(ip.strip() for ip in self.trusted_proxy_ips.split(",") if ip.strip())

    @property
    def trusted_proxy_networks(self) -> tuple[ipaddress.IPv4Network | ipaddress.IPv6Network, ...]:
        nets: list[ipaddress.IPv4Network | ipaddress.IPv6Network] = []
        for entry in self.trusted_proxy_ips.split(","):
            cleaned = entry.strip()
            if cleaned:
                nets.append(ipaddress.ip_network(cleaned, strict=False))
        return tuple(nets)


settings = Settings()
