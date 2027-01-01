"""DEV-16 Internal Service-to-Service HS256 JWT Authentication (RFC 7519).

Pure Python standard-library implementation (zero third-party JWT dependencies)
so it runs identically in both `ai-service/.venv` and system Python 3.12, and
interoperates seamlessly with Express `evaluations.auth.ts` (`jsonwebtoken` HS256).

Security invariants:
- Rejects missing, malformed, expired, wrong-signature, wrong-issuer,
  wrong-audience, and human-user JWTs (`token_type != "service"`) with HTTP 401
  and the exact SRS §24.3 `{ "error": { "code", "message", "referenceId" } }` envelope.
- Fails closed in production (`ENVIRONMENT=production` or `NODE_ENV=production`)
  if neither `AI_SERVICE_JWT_SECRET` nor `AI_SERVICE_TOKEN` is configured.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import time
from typing import Any, Optional
from uuid import uuid4

from fastapi import HTTPException, Security, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import BaseModel, ConfigDict

DEV_DEFAULT_SERVICE_JWT_SECRET = "recruitiq-dev-ai-service-secret"
ALLOWED_SERVICE_ISSUERS: frozenset[str] = frozenset(
    {"recruitiq-backend", "recruitiq-ai-worker"}
)
EXPECTED_AI_SERVICE_AUDIENCE = "recruitiq-ai-service"
DEFAULT_AI_SERVICE_ISSUER = "recruitiq-ai-service"
DEFAULT_EXPRESS_CALLBACK_AUDIENCE = "recruitiq-backend"
MAX_CLOCK_SKEW_LEEWAY_SECONDS = 30

_B64URL_SEGMENT_RE = re.compile(r"^[A-Za-z0-9_-]+$")

service_bearer_scheme = HTTPBearer(
    scheme_name="ServiceJWT",
    bearerFormat="JWT",
    auto_error=False,
    description=(
        "Internal HS256 Service-to-Service Bearer JWT "
        "(token_type='service', iss in {'recruitiq-backend','recruitiq-ai-worker'}, "
        "aud='recruitiq-ai-service'). Human user JWTs are rejected."
    ),
)


class ServiceAuthConfigurationError(RuntimeError):
    """Raised when internal service JWT secret is missing in production."""


class ServiceAuthError(HTTPException):
    """Authentication/authorization error formatted as SRS §24.3 error envelope."""

    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: int = status.HTTP_401_UNAUTHORIZED,
        reference_id: Optional[str] = None,
    ) -> None:
        self.code = code
        self.message = message
        self.reference_id = reference_id or f"ref-{uuid4().hex[:12]}"
        headers = (
            {"WWW-Authenticate": "Bearer"}
            if status_code == status.HTTP_401_UNAUTHORIZED
            else None
        )
        super().__init__(
            status_code=status_code,
            detail=self.to_response_body(),
            headers=headers,
        )

    def to_response_body(self) -> dict[str, dict[str, str]]:
        """Return the exact top-level SRS §24.3 error envelope."""
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "referenceId": self.reference_id,
            }
        }


class ServicePrincipal(BaseModel):
    """Verified internal service caller identity extracted from a service JWT."""

    model_config = ConfigDict(frozen=True, extra="forbid")

    sub: str
    iss: str
    aud: str
    token_type: str
    exp: int
    iat: Optional[int] = None
    jti: Optional[str] = None
    tenant_id: Optional[str] = None


def _is_production_env() -> bool:
    return (
        os.getenv("ENVIRONMENT", "").strip().lower() == "production"
        or os.getenv("NODE_ENV", "").strip().lower() == "production"
    )


def resolve_service_jwt_secret(secret_override: Optional[str] = None) -> str:
    """Resolve the shared HS256 signing secret, failing closed in production."""
    if secret_override is not None:
        if not secret_override.strip():
            raise ServiceAuthConfigurationError(
                "Provided service JWT secret must not be blank."
            )
        return secret_override

    for env_var in ("AI_SERVICE_JWT_SECRET", "AI_SERVICE_TOKEN"):
        value = os.getenv(env_var, "").strip()
        if value:
            return value

    if _is_production_env():
        raise ServiceAuthConfigurationError(
            "AI_SERVICE_JWT_SECRET (or AI_SERVICE_TOKEN) must be configured in production."
        )

    return DEV_DEFAULT_SERVICE_JWT_SECRET


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(segment: str) -> bytes:
    if not segment or not _B64URL_SEGMENT_RE.match(segment):
        raise ValueError("Invalid base64url segment.")
    padding = "=" * (-len(segment) % 4)
    try:
        return base64.urlsafe_b64decode((segment + padding).encode("ascii"))
    except Exception as exc:  # pragma: no cover - defensive decode guard
        raise ValueError("Unable to base64url-decode JWT segment.") from exc


def _is_valid_numeric_claim(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def mint_service_jwt(
    *,
    sub: str = DEFAULT_AI_SERVICE_ISSUER,
    iss: str = DEFAULT_AI_SERVICE_ISSUER,
    aud: str = DEFAULT_EXPRESS_CALLBACK_AUDIENCE,
    expires_in_seconds: int = 300,
    secret: Optional[str] = None,
    jti: Optional[str] = None,
    token_type: str = "service",
    extra_claims: Optional[dict[str, Any]] = None,
    now: Optional[int] = None,
) -> str:
    """Mint a standards-compliant RFC 7519 HS256 service-to-service JWT."""
    if expires_in_seconds <= 0:
        raise ValueError("expires_in_seconds must be positive.")

    signing_secret = resolve_service_jwt_secret(secret)
    issued_at = int(time.time()) if now is None else int(now)

    header = {"alg": "HS256", "typ": "JWT"}
    payload: dict[str, Any] = {
        "sub": sub,
        "iss": iss,
        "aud": aud,
        "token_type": token_type,
        "iat": issued_at,
        "exp": issued_at + int(expires_in_seconds),
        "jti": jti or f"svc-{uuid4().hex}",
    }
    if extra_claims:
        for key, value in extra_claims.items():
            if key not in payload:
                payload[key] = value

    header_b64 = _b64url_encode(
        json.dumps(header, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    payload_b64 = _b64url_encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    signature = hmac.new(
        signing_secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()
    return f"{header_b64}.{payload_b64}.{_b64url_encode(signature)}"


def decode_and_verify_service_jwt(
    token: str,
    *,
    secret: Optional[str] = None,
    allowed_issuers: frozenset[str] = ALLOWED_SERVICE_ISSUERS,
    expected_audience: str = EXPECTED_AI_SERVICE_AUDIENCE,
    leeway_seconds: int = MAX_CLOCK_SKEW_LEEWAY_SECONDS,
    now: Optional[float] = None,
) -> ServicePrincipal:
    """Verify an HS256 service JWT and return the authenticated ServicePrincipal."""
    parts = token.split(".")
    if len(parts) != 3 or not all(parts):
        raise ServiceAuthError(
            code="SERVICE_AUTH_MALFORMED",
            message="Malformed service bearer token.",
        )

    header_b64, payload_b64, sig_b64 = parts

    try:
        header = json.loads(_b64url_decode(header_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise ServiceAuthError(
            code="SERVICE_AUTH_MALFORMED",
            message="Invalid JWT header encoding.",
        ) from None

    if not isinstance(header, dict) or header.get("alg") != "HS256":
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_ALGORITHM",
            message="Unsupported JWT signing algorithm; HS256 is required.",
        )

    signing_secret = resolve_service_jwt_secret(secret)
    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    expected_sig = hmac.new(
        signing_secret.encode("utf-8"),
        signing_input,
        hashlib.sha256,
    ).digest()

    try:
        actual_sig = _b64url_decode(sig_b64)
    except ValueError:
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_SIGNATURE",
            message="Invalid JWT signature encoding.",
        ) from None

    if not hmac.compare_digest(actual_sig, expected_sig):
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_SIGNATURE",
            message="Invalid service JWT signature.",
        )

    try:
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        raise ServiceAuthError(
            code="SERVICE_AUTH_MALFORMED",
            message="Invalid JWT payload encoding.",
        ) from None

    if not isinstance(payload, dict):
        raise ServiceAuthError(
            code="SERVICE_AUTH_MALFORMED",
            message="JWT payload must be a JSON object.",
        )

    # Validate expiration & timing claims with bounded leeway (<= 30s).
    effective_leeway = min(max(0, int(leeway_seconds)), MAX_CLOCK_SKEW_LEEWAY_SECONDS)
    current_time = time.time() if now is None else float(now)

    exp_claim = payload.get("exp")
    if not _is_valid_numeric_claim(exp_claim):
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_CLAIMS",
            message="Service JWT is missing a valid exp claim.",
        )
    if current_time > float(exp_claim) + effective_leeway:
        raise ServiceAuthError(
            code="SERVICE_AUTH_EXPIRED",
            message="Service JWT has expired.",
        )

    nbf_claim = payload.get("nbf")
    if nbf_claim is not None:
        if not _is_valid_numeric_claim(nbf_claim):
            raise ServiceAuthError(
                code="SERVICE_AUTH_INVALID_CLAIMS",
                message="Service JWT nbf claim is invalid.",
            )
        if current_time + effective_leeway < float(nbf_claim):
            raise ServiceAuthError(
                code="SERVICE_AUTH_NOT_YET_VALID",
                message="Service JWT is not yet valid.",
            )

    iat_claim = payload.get("iat")
    if iat_claim is not None and not _is_valid_numeric_claim(iat_claim):
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_CLAIMS",
            message="Service JWT iat claim is invalid.",
        )

    # Reject human-user JWTs and verify service token_type, iss, aud, sub.
    token_type = payload.get("token_type")
    if token_type != "service":
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_TOKEN_TYPE",
            message="Only internal service JWTs (token_type='service') are accepted.",
        )

    iss = payload.get("iss")
    if not isinstance(iss, str) or iss not in allowed_issuers:
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_ISSUER",
            message="Untrusted service JWT issuer.",
        )

    aud = payload.get("aud")
    if isinstance(aud, str):
        aud_valid = aud == expected_audience
        aud_value = aud
    elif isinstance(aud, list) and all(isinstance(item, str) for item in aud):
        aud_valid = expected_audience in aud
        aud_value = expected_audience
    else:
        aud_valid = False
        aud_value = ""

    if not aud_valid:
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_AUDIENCE",
            message="Invalid service JWT audience.",
        )

    sub = payload.get("sub")
    if not isinstance(sub, str) or not sub.strip():
        raise ServiceAuthError(
            code="SERVICE_AUTH_INVALID_CLAIMS",
            message="Service JWT is missing a valid sub claim.",
        )

    jti_raw = payload.get("jti")
    jti = jti_raw if isinstance(jti_raw, str) and jti_raw.strip() else None

    tenant_raw = payload.get("tenant_id") or payload.get("tenantId")
    tenant_id = (
        tenant_raw if isinstance(tenant_raw, str) and tenant_raw.strip() else None
    )

    return ServicePrincipal(
        sub=sub,
        iss=iss,
        aud=aud_value,
        token_type="service",
        exp=int(exp_claim),
        iat=int(iat_claim) if iat_claim is not None else None,
        jti=jti,
        tenant_id=tenant_id,
    )


def verify_service_jwt(
    credentials: Optional[HTTPAuthorizationCredentials] = Security(
        service_bearer_scheme
    ),
) -> ServicePrincipal:
    """FastAPI dependency enforcing HS256 Service-to-Service Bearer JWT auth."""
    if (
        credentials is None
        or credentials.scheme.lower() != "bearer"
        or not credentials.credentials.strip()
    ):
        raise ServiceAuthError(
            code="SERVICE_AUTH_MISSING",
            message="Missing or invalid Authorization Bearer service token.",
        )

    try:
        return decode_and_verify_service_jwt(credentials.credentials.strip())
    except ServiceAuthConfigurationError:
        raise ServiceAuthError(
            code="SERVICE_AUTH_NOT_CONFIGURED",
            message="Internal service authentication is not configured.",
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        ) from None
