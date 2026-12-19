from typing import Any, Dict, Literal, Optional
from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator


class StreamCheckScope(BaseModel):
    scope: Literal["all", "assigned", "favorites"]


class PlaybackRouting(BaseModel):
    use_acexy: bool = Field(False, description="Route web, tuner and remote-player playback through Acexy")
    acexy_url: str = Field("http://localhost:8080", description="HTTP(S) origin where the backend reaches Acexy in MPEG-TS mode")

    @field_validator("acexy_url")
    @classmethod
    def validate_acexy_url(cls, value: str) -> str:
        from app.services.public_url_service import normalize_public_base_url

        if any(char.isspace() for char in value.strip()):
            raise ValueError("Acexy URL must not contain whitespace")
        try:
            normalized = normalize_public_base_url(value)
        except ValueError as exc:
            raise ValueError("Acexy URL must be an HTTP(S) origin without a path, query or credentials") from exc
        if not normalized:
            raise ValueError("Acexy URL is required")
        return normalized

class BaseUrlUpdate(BaseModel):
    """Schema for updating the base URL for Acestream links"""
    base_url: Optional[str] = Field(None, description="Base URL for Acestream links")
    value: Optional[str] = Field(None, description="Compatibility alias for base_url")

    def resolved_value(self) -> Optional[str]:
        return self.base_url or self.value

class AceEngineUrlUpdate(BaseModel):
    """Schema for updating the Acestream Engine URL"""
    value: str = Field(..., description="Acestream Engine URL")

class RescrapeIntervalUpdate(BaseModel):
    """Schema for updating the rescrape interval"""
    value: Optional[str] = Field(None, description="Hours between automatic rescrapes")
    hours: Optional[int] = Field(None, description="Numeric hours between automatic rescrapes")

    def resolved_value(self) -> Optional[str]:
        if self.value is not None:
            return self.value
        if self.hours is not None:
            return str(self.hours)
        return None

class AddPidUpdate(BaseModel):
    """Schema for updating the addpid setting"""
    value: str = Field(..., description="Whether to add PID to Acestream links")


class AppIdUpdate(BaseModel):
    """Schema for updating appid setting"""
    value: str = Field(..., description="Whether to add appid to Acestream links")


class PublicBaseUrlUpdate(BaseModel):
    """Schema for updating the externally reachable origin (spec 4.3)."""
    value: str = Field("", description="http(s)://host[:port]; empty clears the override")


class NotificationWebhookUpdate(BaseModel):
    """Schema for updating the notification webhook (#41)."""
    value: str = Field("", description="HTTP(S) webhook URL with a valid host and port, without whitespace or fragments; empty turns notifications off")


class DashboardConfigUpdate(BaseModel):
    """Schema for dashboard config updates"""
    retention_days: Optional[int] = None
    auto_refresh_interval: Optional[int] = None


class DashboardConfigResponse(BaseModel):
    """Schema for dashboard config response"""
    retention_days: int
    auto_refresh_interval: int


class ConfigUpdateResponse(BaseModel):
    """Schema for simple config mutation result"""
    message: str
    value: str


class ConfigKeyUpdate(BaseModel):
    """Schema for generic config key update endpoint"""
    value: Optional[str] = Field(None, description="Setting value; channel_status_interval uses whole minutes (1–10080, default 60); acestream_check_timeout whole seconds (5–120, default 10)")
    base_url: Optional[str] = None
    hours: Optional[int] = None

    def get_value_for_key(self, key: str) -> Optional[str]:
        if key == "base_url":
            return self.base_url or self.value
        if key == "rescrape_interval":
            if self.value is not None:
                return self.value
            if self.hours is not None:
                return str(self.hours)
            return None
        return self.value

class SettingResponse(BaseModel):
    """Schema for a setting response"""
    key: str = Field(..., description="Setting key")
    value: str = Field(..., description="Setting value")

class SettingsResponse(BaseModel):
    """Schema for all settings response"""
    settings: Dict[str, str] = Field(..., description="All settings")

class StatusResponse(BaseModel):
    """Schema for a status check response"""
    status: str = Field(..., description="Status of the component (online, offline, error, etc.)")
    message: str = Field(..., description="Status message")
    details: Optional[str] = Field(None, description="Additional details")

class HealthResponse(BaseModel):
    """Schema for the health check response"""
    status: str = Field(..., description="Overall system status (healthy, degraded, unhealthy)")
    acestream: StatusResponse = Field(..., description="Acestream Engine status")
    database: Dict[str, Any] = Field(..., description="Database connection status")
    settings: Dict[str, Any] = Field(..., description="Application settings")
    version: str = Field(..., description="Application version")


class CheckEngineConfig(BaseModel):
    use_dedicated: bool = False
    url: str = ""

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        from app.services.public_url_service import normalize_public_base_url
        if any(char.isspace() for char in value.strip()):
            raise ValueError("Engine URL must not contain whitespace")
        return normalize_public_base_url(value)

    @model_validator(mode="after")
    def require_dedicated_url(self):
        if self.use_dedicated and not self.url:
            raise ValueError("A dedicated checking engine URL is required")
        return self


class CheckEngineConfigResponse(CheckEngineConfig):
    managed: bool = False


class ScheduleAnchors(BaseModel):
    """Maintenance clock anchors and opt-in bundled service restart intervals."""
    acestream_restart_minutes: Optional[int] = Field(None, strict=True, ge=1, le=10080)
    acexy_restart_minutes: Optional[int] = Field(None, strict=True, ge=1, le=10080)
    timezone: str = Field("UTC", description="IANA timezone used to interpret start times")
    url_scraping: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$", description="HH:MM anchor; null retains startup-relative scheduling")
    epg_refresh: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    channel_status: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    offline_stream_cleanup: Optional[str] = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value: str) -> str:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError) as exc:
            raise ValueError("Use an IANA timezone such as Europe/Madrid or UTC") from exc
        return value


class EPGMatchingConfig(BaseModel):
    enabled: bool = Field(False, description='Automatically apply unambiguous exact guide matches after successful scraping or EPG refresh')


class OfflineCleanupConfig(BaseModel):
    enabled: bool = False
    offline_days: int = Field(14, ge=1, le=365)
    interval_days: int = Field(7, ge=1, le=90)
    remove_linked: bool = False
    rescrape: bool = True


class OfflineCleanupPreview(BaseModel):
    eligible_streams: int
    sources: int
    limit: int = 500


class EPGMatchingRun(BaseModel):
    status: str = 'never'
    finished_at: Optional[datetime] = None
    created: int = 0
    assigned: int = 0
    review_needed: int = 0
