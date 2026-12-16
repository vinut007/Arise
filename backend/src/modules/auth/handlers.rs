//! Authentication endpoints: login, logout, current session.
//!
//! Threat model addressed here:
//!   * account enumeration → unknown emails still burn an Argon2 verification
//!     (see `auth::verify_login`), and both failures return the same message
//!   * brute force       → per-account lockout after 5 failures for 15 minutes
//!   * session theft     → HttpOnly + SameSite=Lax cookie, hashed at rest
//!   * CSRF              → SameSite=Lax blocks cross-site POSTs carrying the
//!     cookie; state-changing routes should additionally check Origin
//!   * auditability      → every login outcome is written to audit_logs

use axum::{
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use serde::Deserialize;
use serde_json::json;
use std::net::SocketAddr;
use uuid::Uuid;

use crate::auth::{self, AuthUser};
use crate::error::ApiError;
use crate::state::AppState;

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

fn client_ip(addr: Option<&SocketAddr>, headers: &HeaderMap) -> Option<String> {
    if let Some(a) = addr {
        return Some(a.ip().to_string());
    }
    // behind a reverse proxy, prefer the leftmost X-Forwarded-For entry
    headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
}

async fn audit(
    state: &AppState,
    tenant_id: Option<Uuid>,
    actor_id: Option<Uuid>,
    action: &str,
    detail: serde_json::Value,
    ip: Option<&str>,
) {
    let q = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id,
                                new_value, ip_address)
        VALUES ($1, $2, $3, 'user', $4::text, $5, $6)
        "#,
    )
    .bind(tenant_id)
    .bind(actor_id)
    .bind(action)
    .bind(actor_id.map(|id| id.to_string()))
    .bind(detail)
    .bind(ip);

    if let Err(e) = q.execute(&state.pool).await {
        // Never fail a request just because the audit trail could not be written,
        // but do make noise — an audit log that silently drops rows is a liability.
        tracing::warn!("audit write failed ({action}): {e:?}");
    }
}

/// Profile returned to the client after login / on /me.
async fn profile(state: &AppState, user: &AuthUser) -> Result<serde_json::Value, ApiError> {
    let colleges = sqlx::query_as::<_, (Uuid, String, String)>(
        r#"
        SELECT c.id, c.name, c.slug
        FROM college_memberships m
        JOIN colleges c ON c.id = m.tenant_id
        WHERE m.user_id = $1 AND m.status = 'approved'
        ORDER BY c.name
        "#,
    )
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(json!({
        "id": user.id,
        "email": user.email,
        "full_name": user.full_name,
        "is_super_admin": user.is_super_admin,
        "memberships": user.memberships,
        "colleges": colleges
            .into_iter()
            .map(|(id, name, slug)| json!({ "id": id, "name": name, "slug": slug }))
            .collect::<Vec<_>>(),
    }))
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/login
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct LoginRequest {
    pub email: String,
    pub password: String,
}

pub async fn login(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(body): Json<LoginRequest>,
) -> Result<Response, ApiError> {
    let email = body.email.trim().to_lowercase();
    let ip = client_ip(Some(&addr), &headers);
    let ua = headers
        .get("user-agent")
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);

    if email.is_empty() || body.password.is_empty() {
        return Err(ApiError::validation("email and password are required"));
    }
    if body.password.len() > 256 {
        // cheap guard: Argon2 is deliberately slow, don't let a huge body DoS it
        return Err(ApiError::validation("invalid credentials"));
    }

    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        password_hash: String,
        full_name: String,
        is_super_admin: bool,
        status: String,
        failed_login_count: i32,
        locked_until: Option<chrono::DateTime<chrono::Utc>>,
    }

    let row = sqlx::query_as::<_, Row>(
        r#"
        SELECT id, password_hash, full_name, is_super_admin, status,
               failed_login_count, locked_until
        FROM users WHERE lower(email) = $1
        "#,
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| {
        tracing::error!("login query failed: {e:?}");
        ApiError::Internal(e.into())
    })?;

    // ---- locked out? ------------------------------------------------------
    if let Some(row) = &row {
        if let Some(until) = row.locked_until {
            if until > chrono::Utc::now() {
                audit(
                    &state,
                    None,
                    Some(row.id),
                    "auth.login.locked",
                    json!({ "email": email }),
                    ip.as_deref(),
                )
                .await;
                return Err(ApiError::RateLimited);
            }
        }
    }

    // ---- verify (always runs Argon2, even for unknown emails) -------------
    let (exists, ok) = auth::verify_login(
        &body.password,
        row.as_ref().map(|r| r.password_hash.as_str()),
    );

    if !exists || !ok || row.as_ref().map(|r| r.status.as_str()) != Some("active") {
        // increment the counter / escalate to lockout
        if let Some(r) = &row {
            let next = r.failed_login_count + 1;
            let lock = if next >= auth::MAX_FAILED_LOGINS {
                Some(chrono::Utc::now() + chrono::Duration::seconds(auth::LOCKOUT_SECONDS))
            } else {
                r.locked_until
            };
            let _ = sqlx::query(
                "UPDATE users SET failed_login_count = $2, locked_until = $3 WHERE id = $1",
            )
            .bind(r.id)
            .bind(next)
            .bind(lock)
            .execute(&state.pool)
            .await;
        }

        audit(
            &state,
            None,
            row.as_ref().map(|r| r.id),
            "auth.login.failed",
            json!({ "email": email, "reason": if !exists { "unknown_email" } else { "bad_password" } }),
            ip.as_deref(),
        )
        .await;

        // Identical message + shape for every failure mode: no enumeration.
        return Err(ApiError::validation("incorrect email or password"));
    }

    let user = row.expect("exists implies row");

    // ---- success: reset counters, open a session --------------------------
    let _ = sqlx::query(
        "UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE id = $1",
    )
    .bind(user.id)
    .execute(&state.pool)
    .await;

    let token = auth::create_session(&state.pool, user.id, ip.as_deref(), ua.as_deref()).await?;

    audit(
        &state,
        None,
        Some(user.id),
        "auth.login.success",
        json!({ "email": email }),
        ip.as_deref(),
    )
    .await;

    let auth_user = AuthUser {
        id: user.id,
        email: email.clone(),
        full_name: user.full_name,
        is_super_admin: user.is_super_admin,
        memberships: vec![],
    };
    // load real memberships for the response
    let mut auth_user = auth_user;
    auth_user.memberships = load_memberships(&state, user.id).await?;

    let mut body = Json(profile(&state, &auth_user).await?).into_response();
    let headers = body.headers_mut();
    headers.insert(
        axum::http::header::SET_COOKIE,
        auth::session_cookie(&token).parse().unwrap(),
    );
    headers.insert(
        axum::http::header::CACHE_CONTROL,
        "no-store".parse().unwrap(),
    );
    Ok(body)
}

async fn load_memberships(
    state: &AppState,
    user_id: Uuid,
) -> Result<Vec<auth::Membership>, ApiError> {
    sqlx::query_as::<_, auth::Membership>(
        r#"
        SELECT m.tenant_id, c.name AS college_name, c.slug AS college_slug,
               m.role, m.status, m.institutional_id
        FROM college_memberships m
        JOIN colleges c ON c.id = m.tenant_id
        WHERE m.user_id = $1
        ORDER BY c.name
        "#,
    )
    .bind(user_id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/logout
// ---------------------------------------------------------------------------

pub async fn logout(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, ApiError> {
    if let Some(token) = auth::session_token_from_headers(&headers) {
        auth::revoke_session(&state.pool, &token).await?;
    }

    let mut resp = (StatusCode::NO_CONTENT, ()).into_response();
    resp.headers_mut().insert(
        axum::http::header::SET_COOKIE,
        auth::clear_session_cookie().parse().unwrap(),
    );
    resp.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        "no-store".parse().unwrap(),
    );
    Ok(resp)
}

// ---------------------------------------------------------------------------
// GET /api/v1/auth/me
// ---------------------------------------------------------------------------

pub async fn me(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Response, ApiError> {
    let mut resp = Json(profile(&state, &user).await?).into_response();
    resp.headers_mut().insert(
        axum::http::header::CACHE_CONTROL,
        "no-store".parse().unwrap(),
    );
    Ok(resp)
}

// ---------------------------------------------------------------------------
// POST /api/v1/auth/register-teacher (public — College Admin approval flow)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct RegisterTeacherPayload {
    full_name: String,
    email: String,
    phone: Option<String>,
    password: String,
    college_slug: String,
    employee_id: Option<String>,
    department: Option<String>,
    designation: Option<String>,
    qualification: Option<String>,
}

/// A teacher applies to join an approved college. The account is created
/// suspended (cannot sign in) with a *pending* membership; the college admin
/// approves it from the Teachers queue, which activates the account and
/// mints the permanent institutional (teacher) ID.
pub async fn register_teacher(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(payload): Json<RegisterTeacherPayload>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let full_name = payload.full_name.trim();
    if full_name.len() < 2 || full_name.len() > 255 {
        return Err(ApiError::validation("full name is required"));
    }
    let email = payload.email.trim().to_lowercase();
    if email.len() > 255 || !email.contains('@') {
        return Err(ApiError::validation("a valid email is required"));
    }
    if payload.password.len() < 8 || payload.password.len() > 256 {
        return Err(ApiError::validation(
            "password must be at least 8 characters",
        ));
    }

    let college: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT id, name FROM colleges WHERE slug = $1 AND status = 'approved'",
    )
    .bind(payload.college_slug.trim())
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    let (college_id, college_name) = college
        .ok_or_else(|| ApiError::validation("college not found or not yet approved"))?;

    let existing: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM users WHERE lower(email) = $1)",
    )
    .bind(&email)
    .fetch_one(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    if existing {
        return Err(ApiError::Conflict(
            "an account with this email already exists".into(),
        ));
    }

    let password_hash = auth::hash_password(&payload.password)
        .map_err(|e| ApiError::Internal(anyhow::anyhow!("password hashing failed: {e}")))?;

    let mut tx = state.pool.begin().await.map_err(|e| ApiError::Internal(e.into()))?;
    let user_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO users (email, phone, password_hash, full_name, status)
        VALUES ($1, $2, $3, $4, 'suspended')
        RETURNING id
        "#,
    )
    .bind(&email)
    .bind(payload.phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(&password_hash)
    .bind(full_name)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    let membership_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO college_memberships
            (tenant_id, user_id, role, status,
             employee_id, department, designation, qualification)
        VALUES ($1, $2, 'teacher', 'pending', $3, $4, $5, $6)
        RETURNING id
        "#,
    )
    .bind(college_id)
    .bind(user_id)
    .bind(payload.employee_id.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(payload.department.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(payload.designation.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(payload.qualification.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    tx.commit().await.map_err(|e| ApiError::Internal(e.into()))?;

    audit(
        &state,
        Some(college_id),
        Some(user_id),
        "teacher.registration.requested",
        json!({ "college": college_name, "membership_id": membership_id }),
        client_ip(None, &headers).as_deref(),
    )
    .await;

    Ok(Json(json!({
        "ok": true,
        "membership_id": membership_id,
        "status": "pending",
        "college_name": college_name,
    })))
}
