//! Identity primitives: Argon2id password hashing, server-side sessions and
//! the `AuthUser` extractor that handlers use for authorization.
//!
//! Security properties enforced here:
//!   * passwords are hashed with Argon2id (OWASP-recommended KDF), never
//!     stored or logged in plaintext
//!   * a login attempt against an unknown email still runs a real Argon2
//!     verification, so response timing cannot enumerate accounts
//!   * session tokens are 256-bit random values; only their SHA-256 hash is
//!     persisted, so leaking the sessions table cannot be replayed as a login
//!   * sessions expire server-side and are individually revocable

use argon2::password_hash::{
    rand_core::OsRng, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
};
use argon2::Argon2;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use sqlx::FromRow;
use uuid::Uuid;

use crate::error::ApiError;
use crate::state::AppState;

// ---------------------------------------------------------------------------
// configuration
// ---------------------------------------------------------------------------

pub const SESSION_COOKIE: &str = "edupro_session";

/// Session lifetime. Long enough to be convenient, short enough that a stolen
/// cookie stops working within a day.
pub const SESSION_TTL_SECONDS: i64 = 60 * 60 * 12; // 12 hours

/// Consecutive failures before the account is locked out.
pub const MAX_FAILED_LOGINS: i32 = 5;
/// Lockout duration after `MAX_FAILED_LOGINS` failures.
pub const LOCKOUT_SECONDS: i64 = 15 * 60;

/// `Secure` must be set in production (HTTPS), but breaks localhost over
/// plain http — so it is opt-in via env.
fn cookie_secure() -> bool {
    matches!(
        std::env::var("COOKIE_SECURE").as_deref(),
        Ok("1") | Ok("true") | Ok("TRUE") | Ok("yes")
    )
}

// ---------------------------------------------------------------------------
// passwords
// ---------------------------------------------------------------------------

/// Hash a password with Argon2id using OWASP-recommended parameters
/// (m=19456 KiB, t=2, p=1 — the argon2 crate defaults).
pub fn hash_password(plain: &str) -> Result<String, argon2::password_hash::Error> {
    let salt = SaltString::generate(&mut OsRng);
    Ok(Argon2::default()
        .hash_password(plain.as_bytes(), &salt)?
        .to_string())
}

/// Verify a password against a stored PHC-encoded hash.
pub fn verify_password(plain: &str, hash: &str) -> bool {
    match PasswordHash::new(hash) {
        Ok(parsed) => Argon2::default()
            .verify_password(plain.as_bytes(), &parsed)
            .is_ok(),
        Err(_) => false,
    }
}

/// A real, valid Argon2id hash of a value nobody knows.
///
/// Used to equalize timing when the email does not exist — without it an
/// attacker could distinguish "no such user" (fast) from "wrong password"
/// (slow, ~80ms of Argon2 work) and enumerate every registered address.
fn decoy_hash() -> &'static str {
    // Built once, then cached for the process lifetime.
    use std::sync::OnceLock;
    static HASH: OnceLock<String> = OnceLock::new();
    HASH.get_or_init(|| {
        hash_password("!decoy-not-a-real-password!").expect("decoy hash must succeed")
    })
}

/// Always runs one Argon2 verification, whether or not the user exists.
/// Returns `(user_exists, password_ok)`.
pub fn verify_login(plain: &str, stored: Option<&str>) -> (bool, bool) {
    match stored {
        Some(h) => (true, verify_password(plain, h)),
        None => {
            let _ = verify_password(plain, decoy_hash());
            (false, false)
        }
    }
}

// ---------------------------------------------------------------------------
// session tokens
// ---------------------------------------------------------------------------

fn sha256_hex(input: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(input.as_bytes());
    hasher.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

/// Generate `(raw_token, token_hash)`. Only `token_hash` is ever stored.
pub fn new_session_token() -> (String, String) {
    let mut raw = [0u8; 32];
    rand::RngCore::fill_bytes(&mut OsRng, &mut raw);
    let token: String = raw.iter().map(|b| format!("{b:02x}")).collect();
    let hash = sha256_hex(&token);
    (token, hash)
}

/// Pull the session token out of the `Cookie` request header.
pub fn session_token_from_headers(headers: &HeaderMap) -> Option<String> {
    let raw = headers.get(axum::http::header::COOKIE)?.to_str().ok()?;
    raw.split(';').map(str::trim).find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        if k == SESSION_COOKIE && !v.is_empty() {
            Some(v.to_string())
        } else {
            None
        }
    })
}

/// Build the `Set-Cookie` value for a new session.
pub fn session_cookie(token: &str) -> String {
    format!(
        "{SESSION_COOKIE}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age={SESSION_TTL_SECONDS}{}",
        if cookie_secure() { "; Secure" } else { "" }
    )
}

/// Build the `Set-Cookie` value that clears the session (logout).
pub fn clear_session_cookie() -> String {
    format!(
        "{SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{}",
        if cookie_secure() { "; Secure" } else { "" }
    )
}

// ---------------------------------------------------------------------------
// current user
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, FromRow, serde::Serialize)]
pub struct Membership {
    pub tenant_id: Uuid,
    pub college_name: String,
    pub college_slug: String,
    pub role: String,
    pub status: String,
    pub institutional_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct AuthUser {
    pub id: Uuid,
    pub email: String,
    pub full_name: String,
    pub is_super_admin: bool,
    pub memberships: Vec<Membership>,
}

impl AuthUser {
    /// Approved membership for `tenant_id`, if any.
    pub fn membership(&self, tenant_id: Uuid) -> Option<&Membership> {
        self.memberships
            .iter()
            .find(|m| m.tenant_id == tenant_id && m.status == "approved")
    }

    /// True if the user may act as `role` inside `tenant_id`.
    pub fn has_role(&self, tenant_id: Uuid, roles: &[&str]) -> bool {
        self.membership(tenant_id)
            .map(|m| roles.contains(&m.role.as_str()))
            .unwrap_or(false)
    }

    /// Platform-wide super admins bypass tenant checks.
    pub fn is_admin_of(&self, tenant_id: Uuid) -> bool {
        self.is_super_admin || self.has_role(tenant_id, &["college_admin"])
    }
}

/// Axum extractor: resolves the session cookie into the logged-in user,
/// including their college memberships. Rejects with 401 when absent/expired.
impl FromRequestParts<AppState> for AuthUser {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = session_token_from_headers(&parts.headers)
            .ok_or(ApiError::Unauthorized)?;

        #[derive(FromRow)]
        struct UserRow {
            id: Uuid,
            email: String,
            full_name: String,
            is_super_admin: bool,
        }

        let user = sqlx::query_as::<_, UserRow>(
            r#"
            SELECT u.id, u.email, u.full_name, u.is_super_admin
            FROM sessions s
            JOIN users u ON u.id = s.user_id
            WHERE s.token_hash = $1
              AND s.expires_at > NOW()
              AND u.status = 'active'
            "#,
        )
        .bind(sha256_hex(&token))
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| {
            tracing::error!("session lookup failed: {e:?}");
            ApiError::Internal(e.into())
        })?
        .ok_or(ApiError::Unauthorized)?;

        let memberships = sqlx::query_as::<_, Membership>(
            r#"
            SELECT m.tenant_id, c.name AS college_name, c.slug AS college_slug,
                   m.role, m.status, m.institutional_id
            FROM college_memberships m
            JOIN colleges c ON c.id = m.tenant_id
            WHERE m.user_id = $1
            ORDER BY c.name
            "#,
        )
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        // touch last_seen_at best-effort; never fail the request over it
        let _ = sqlx::query("UPDATE sessions SET last_seen_at = NOW() WHERE token_hash = $1")
            .bind(sha256_hex(&token))
            .execute(&state.pool)
            .await;

        Ok(AuthUser {
            id: user.id,
            email: user.email,
            full_name: user.full_name,
            is_super_admin: user.is_super_admin,
            memberships,
        })
    }
}

// ---------------------------------------------------------------------------
// session lifecycle
// ---------------------------------------------------------------------------

/// Create a session row and return the raw token to set as a cookie.
pub async fn create_session(
    pool: &sqlx::PgPool,
    user_id: Uuid,
    ip: Option<&str>,
    user_agent: Option<&str>,
) -> Result<String, ApiError> {
    let (token, hash) = new_session_token();
    sqlx::query(
        r#"
        INSERT INTO sessions (user_id, token_hash, ip_address, user_agent, expires_at)
        VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5))
        "#,
    )
    .bind(user_id)
    .bind(hash)
    .bind(ip)
    .bind(user_agent)
    .bind(SESSION_TTL_SECONDS)
    .execute(pool)
    .await
    .map_err(|e| {
        tracing::error!("session insert failed: {e:?}");
        ApiError::Internal(e.into())
    })?;

    Ok(token)
}

/// Revoke the session behind `token` (logout). Idempotent.
pub async fn revoke_session(pool: &sqlx::PgPool, token: &str) -> Result<(), ApiError> {
    sqlx::query("DELETE FROM sessions WHERE token_hash = $1")
        .bind(sha256_hex(token))
        .execute(pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
    Ok(())
}
