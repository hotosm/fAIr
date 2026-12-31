from enum import StrEnum
from pathlib import Path
from typing import Annotated, Self

from pydantic import (
    AnyHttpUrl,
    Field,
    PositiveInt,
    SecretStr,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class AuthProvider(StrEnum):
    HANKO = "hanko"
    DEV = "dev"


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=BASE_DIR / ".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        env_ignore_empty=True,
    )

    # Core Django
    debug: bool = False
    secret_key: SecretStr

    # Database
    database_url: str
    database_ssl_mode: str | None = None
    db_pool_min_size: int = 4
    db_pool_max_size: int = 20
    db_pool_timeout: float = 30.0

    @field_validator("database_url")
    @classmethod
    def _check_database_url(cls, value: str) -> str:
        scheme = value.split("://", 1)[0]
        if scheme not in {"postgres", "postgresql", "postgis"}:
            raise ValueError(
                f"DATABASE_URL must use postgres/postgresql/postgis scheme, got '{scheme}'"
            )
        return value

    # HTTP / hosts / CORS
    allowed_hosts: Annotated[list[str], NoDecode] = Field(default_factory=list)
    csrf_trusted_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    cors_allowed_origins: Annotated[list[str], NoDecode] = Field(default_factory=list)
    cors_allow_all_origins: bool = False
    secure_ssl_redirect: bool = True

    # Frontend / API URLs
    frontend_url: AnyHttpUrl
    api_base_url: AnyHttpUrl
    hostname: str = "127.0.0.1"

    # Serve the built frontend SPA from this backend (bundled deploy). When true,
    # WhiteNoise serves the SPA assets from `frontend_dist_dir` and a catch-all
    # route returns index.html for client-side routes. Leave false when the
    # frontend is served separately (e.g. S3 + CloudFront).
    serve_frontend: bool = False
    frontend_dist_dir: Path = BASE_DIR / "frontend_html"

    # Authentication
    auth_provider: AuthProvider = AuthProvider.HANKO
    fair_dev_token: SecretStr | None = None
    fair_admin_osm_ids: Annotated[list[int], NoDecode] = Field(default_factory=list)
    # Read from the environment by hotosm_auth; declared so a malformed value fails at startup.
    osm_redirect_uri: AnyHttpUrl | None = None
    hanko_api_url: AnyHttpUrl | None = None
    cookie_secret: SecretStr | None = None
    cookie_domain: str | None = None
    cookie_secure: bool | None = None
    jwt_audience: str | None = None
    login_url: AnyHttpUrl = AnyHttpUrl("https://login.hotosm.org")
    login_internal_api_key: SecretStr | None = None
    login_backend_url: AnyHttpUrl | None = None

    # fair-py-ops (ZenML + STAC)
    fair_zenml_store_url: AnyHttpUrl
    fair_stac_api_url: AnyHttpUrl
    fair_stac_public_url: AnyHttpUrl | None = None
    fair_stac_api_key: SecretStr | None = None
    # This backend's image, which runs the map request tile download step.
    fair_backend_image: str = "ghcr.io/hotosm/fair/api:latest"
    # Optional: write STAC items to pgstac directly
    fair_stac_dsn: SecretStr | None = None

    # Object storage (S3 / MinIO)
    bucket_name: str
    parent_bucket_folder: str = "dev"
    aws_region: str = "us-east-1"
    aws_access_key_id: SecretStr | None = None
    aws_secret_access_key: SecretStr | None = None
    aws_endpoint_url: AnyHttpUrl | None = None
    presigned_url_expiry: int = 21600

    # Hugging Face Hub, where admins can publish built datasets
    hf_token: SecretStr | None = None
    hf_dataset_org: str | None = None

    # DRF throttles
    user_rate_limit: str = "1000/h"
    anon_rate_limit: str = "100/h"
    training_rate_limit: str = "10/h"
    prediction_rate_limit: str = "50/h"
    model_run_rate_limit: str = "600/h"
    file_rate_limit: str = "6000/h"
    validation_answer_rate_limit: str = "1200/h"
    validation_answer_network_rate_limit: str = "12000/h"
    validation_read_network_rate_limit: str = "6000/h"

    # OSM raw-data API and Postpass
    raw_data_api_url: AnyHttpUrl = AnyHttpUrl("https://api-prod.raw-data.hotosm.org/v1")
    postpass_api_url: AnyHttpUrl = AnyHttpUrl("https://postpass.geofabrik.de/api/interpreter")
    osm_fetch_timeout: PositiveInt = 600

    # Email (SMTP)
    email_host: str = "smtp.gmail.com"
    email_port: int = 587
    email_use_tls: bool = True
    email_use_ssl: bool = False
    email_host_user: str = ""
    email_host_password: SecretStr = SecretStr("")
    default_from_email: str = "no-reply@fair.hotosm.org"

    # Operational
    default_pagination_size: int = 50
    session_cookie_age: int = 3600
    user_state_max_bytes: PositiveInt = 2 * 1024 * 1024
    user_state_retention_days: PositiveInt = 30

    # Sentry (off by default; set enable_sentry=true with a sentry_dsn to turn on)
    enable_sentry: bool = False
    sentry_dsn: SecretStr | None = None

    # Tunable polling / caching / processing knobs
    health_probe_timeout: float = 2.0
    prediction_sync_interval: int = 15
    delete_prediction_input_tiles: bool = True
    map_request_max_tiles: PositiveInt = 50_000
    training_sync_interval: int = 30
    stac_cache_ttl: int = 300
    stac_bulk_fetch_workers: int = 16
    pmtiles_min_zoom: int = 10
    pmtiles_max_zoom: int = 20
    validation_refresh_interval: int = 300
    validation_build_timeout: int = 3600
    dataset_build_timeout: int = 21600
    tile_size_min: int = 64
    tile_size_max: int = 2048

    @field_validator(
        "allowed_hosts",
        "csrf_trusted_origins",
        "cors_allowed_origins",
        "fair_admin_osm_ids",
        mode="before",
    )
    @classmethod
    def _split_csv(cls, value: str | list[str]) -> list[str]:
        if isinstance(value, list):
            return value
        return [item.strip() for item in value.split(",") if item.strip()]

    @model_validator(mode="after")
    def _check_auth_provider_fields(self) -> Self:
        if self.auth_provider is AuthProvider.HANKO:
            missing = [
                name
                for name, value in (
                    ("hanko_api_url", self.hanko_api_url),
                    ("cookie_secret", self.cookie_secret),
                )
                if not value
            ]
            if missing:
                raise ValueError(f"AUTH_PROVIDER=hanko requires: {', '.join(missing)}")
        if self.auth_provider is AuthProvider.DEV and not self.fair_dev_token:
            raise ValueError("AUTH_PROVIDER=dev requires: fair_dev_token")
        return self

    @model_validator(mode="after")
    def _check_tile_size_bounds(self) -> Self:
        # 32767 is the largest value Prediction.tile_size, a PositiveSmallIntegerField, can store.
        if not 0 < self.tile_size_min <= self.tile_size_max <= 32767:
            raise ValueError("TILE_SIZE_MIN and TILE_SIZE_MAX need 0 < MIN <= MAX <= 32767")
        return self

    @model_validator(mode="after")
    def _check_sentry_fields(self) -> Self:
        if self.enable_sentry and not self.sentry_dsn:
            raise ValueError("ENABLE_SENTRY=true requires: sentry_dsn")
        return self

    @model_validator(mode="after")
    def _reject_weak_secret_in_prod(self) -> Self:
        if self.debug:
            return self
        secret = self.secret_key.get_secret_value()
        if len(secret) < 32 or "dev" in secret or "unsafe" in secret:
            raise ValueError("SECRET_KEY is too weak for production")
        return self


settings = Settings()  # raises on missing required env vars
