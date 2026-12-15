from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables or .env file."""

    tmdb_api_key: str = ""
    demo_mode: bool = True
    embedding_model: str = "paraphrase-multilingual-MiniLM-L12-v2"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    tmdb_base_url: str = "https://api.themoviedb.org/3"
    watch_region: str = "MX"

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def is_demo_mode(self) -> bool:
        """Return True if demo mode is forced or no TMDB API key is configured."""
        return self.demo_mode or not self.tmdb_api_key.strip()

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
