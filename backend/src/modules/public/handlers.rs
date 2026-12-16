//! Public, no-authentication endpoints.
//!
//! These power the anonymous college-discovery pages:
//!   GET /api/v1/public/colleges
//!   GET /api/v1/public/colleges/{slug}
//!   GET /api/v1/public/colleges/{slug}/posts
//!   GET /api/v1/public/colleges/{slug}/events
//!   GET /api/v1/public/colleges/{slug}/rankings
//!
//! Privacy invariants (enforced here, not just in the frontend):
//!   * only colleges with status='approved' AND public_visible are served
//!   * posts must be published + visibility='public'
//!   * events must be public + not a draft
//!   * rankings only include students with allow_public_ranking = TRUE
//!   * phone/email of students are never part of any public response

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use uuid::Uuid;

use crate::{
    auth::{hash_password, verify_password},
    error::ApiError,
    state::AppState,
};

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

fn log_db(err: sqlx::Error) -> ApiError {
    tracing::error!("database error: {err:?}");
    ApiError::Internal(err.into())
}

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct PageParams {
    page: Option<i64>,
    per_page: Option<i64>,
}

impl PageParams {
    fn page(&self) -> i64 {
        self.page.unwrap_or(1).max(1)
    }
    fn limit(&self, default: i64) -> i64 {
        self.per_page.unwrap_or(default).clamp(1, 50)
    }
    fn offset(&self, default: i64) -> i64 {
        (self.page() - 1) * self.limit(default)
    }
}

fn page_json(total: i64, page: i64, per_page: i64, items: serde_json::Value) -> serde_json::Value {
    serde_json::json!({
        "items": items,
        "page": page,
        "per_page": per_page,
        "total": total,
        "has_next": (page - 1) * per_page + per_page < total,
    })
}

/// Resolve a slug → tenant id, but only for approved, publicly visible
/// colleges. Returns 404 otherwise (no existence leak for pending colleges).
async fn public_college(state: &AppState, slug: &str) -> Result<Uuid, ApiError> {
    sqlx::query_scalar::<_, Uuid>(
        "SELECT id FROM colleges WHERE slug = $1 AND status = 'approved' AND public_visible",
    )
    .bind(slug)
    .fetch_optional(&state.pool)
    .await
    .map_err(log_db)?
    .ok_or_else(|| ApiError::not_found("college"))
}

// ---------------------------------------------------------------------------
// GET /api/v1/public/colleges?search=&city=&page=&per_page=
// ---------------------------------------------------------------------------

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct CollegeListParams {
    pub search: Option<String>,
    pub city: Option<String>,
    pub page: Option<i64>,
    pub per_page: Option<i64>,
}

pub async fn list_colleges(
    State(state): State<AppState>,
    Query(params): Query<CollegeListParams>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(20).clamp(1, 50);
    let offset = (page - 1) * per_page;

    let clean = |v: Option<String>| -> Option<String> {
        v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    };
    let search = clean(params.search);
    let city = clean(params.city);

    #[derive(sqlx::FromRow)]
    struct Row {
        slug: String,
        name: String,
        tagline: Option<String>,
        city: Option<String>,
        state: Option<String>,
        established_year: Option<i32>,
        logo_storage_key: Option<String>,
        total: i64,
    }

    let rows = sqlx::query_as::<_, Row>(
        r#"
        SELECT slug, name, tagline, city, state, established_year, logo_storage_key,
               COUNT(*) OVER() AS total
        FROM colleges
        WHERE status = 'approved'
          AND public_visible
          AND ($1::text IS NULL
               OR name ILIKE '%' || $1 || '%'
               OR COALESCE(tagline, '') ILIKE '%' || $1 || '%')
          AND ($2::text IS NULL OR city ILIKE '%' || $2 || '%')
        ORDER BY name ASC
        LIMIT $3 OFFSET $4
        "#,
    )
    .bind(search)
    .bind(city)
    .bind(per_page)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(log_db)?;

    let total = rows.first().map(|r| r.total).unwrap_or(0);
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "slug": r.slug,
                "name": r.name,
                "tagline": r.tagline,
                "city": r.city,
                "state": r.state,
                "established_year": r.established_year,
                "logo_url": r.logo_storage_key.map(|k| format!("/api/v1/media/{k}")),
            })
        })
        .collect();

    Ok(Json(page_json(
        total,
        page,
        per_page,
        serde_json::Value::Array(items),
    )))
}

// ---------------------------------------------------------------------------
// GET /api/v1/public/colleges/{slug}
// ---------------------------------------------------------------------------

pub async fn college_detail(
    State(state): State<AppState>,
    Path(slug): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    #[derive(sqlx::FromRow)]
    struct Row {
        name: String,
        tagline: Option<String>,
        description: Option<String>,
        city: Option<String>,
        state: Option<String>,
        country: String,
        established_year: Option<i32>,
        website: Option<String>,
        phone: Option<String>,
        official_email: Option<String>,
        address: Option<String>,
        affiliation_number: Option<String>,
        logo_storage_key: Option<String>,
        cover_storage_key: Option<String>,
        approved_at: Option<chrono::DateTime<chrono::Utc>>,
        students_count: i64,
        teachers_count: i64,
    }

    let row = sqlx::query_as::<_, Row>(
        r#"
        SELECT c.name, c.tagline, c.description, c.city, c.state, c.country,
               c.established_year, c.website, c.phone, c.official_email, c.address,
               c.affiliation_number, c.logo_storage_key, c.cover_storage_key,
               c.approved_at,
               (SELECT COUNT(*) FROM college_memberships m
                 WHERE m.tenant_id = c.id AND m.role = 'student' AND m.status = 'approved')
                   AS students_count,
               (SELECT COUNT(*) FROM college_memberships m
                 WHERE m.tenant_id = c.id AND m.role = 'teacher' AND m.status = 'approved')
                   AS teachers_count
        FROM colleges c
        WHERE c.slug = $1 AND c.status = 'approved' AND c.public_visible
        "#,
    )
    .bind(&slug)
    .fetch_optional(&state.pool)
    .await
    .map_err(log_db)?
    .ok_or_else(|| ApiError::not_found("college"))?;

    Ok(Json(serde_json::json!({
        "slug": slug,
        "name": row.name,
        "tagline": row.tagline,
        "description": row.description,
        "city": row.city,
        "state": row.state,
        "country": row.country,
        "established_year": row.established_year,
        "website": row.website,
        "phone": row.phone,
        "official_email": row.official_email,
        "address": row.address,
        "affiliation_number": row.affiliation_number,
        "logo_url": row.logo_storage_key.map(|k| format!("/api/v1/media/{k}")),
        "cover_url": row.cover_storage_key.map(|k| format!("/api/v1/media/{k}")),
        "approved_at": row.approved_at,
        "stats": { "students": row.students_count, "teachers": row.teachers_count },
    })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/public/colleges/{slug}/posts
// ---------------------------------------------------------------------------

pub async fn college_posts(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(params): Query<PageParams>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let tenant_id = public_college(&state, &slug).await?;
    let page = params.page();
    let per_page = params.limit(10);
    let offset = params.offset(10);

    #[derive(sqlx::FromRow)]
    struct PostRow {
        id: Uuid,
        post_type: String,
        title: Option<String>,
        content: String,
        is_pinned: bool,
        published_at: Option<chrono::DateTime<chrono::Utc>>,
        author_name: String,
        author_role: String,
        total: i64,
    }

    let rows = sqlx::query_as::<_, PostRow>(
        r#"
        SELECT p.id, p.post_type, p.title, p.content, p.is_pinned, p.published_at,
               u.full_name AS author_name, p.author_role,
               COUNT(*) OVER() AS total
        FROM posts p
        JOIN users u ON u.id = p.author_id
        WHERE p.tenant_id = $1
          AND p.status = 'published'
          AND p.visibility = 'public'
        ORDER BY p.is_pinned DESC, p.published_at DESC NULLS LAST, p.created_at DESC
        LIMIT $2 OFFSET $3
        "#,
    )
    .bind(tenant_id)
    .bind(per_page)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(log_db)?;

    // Attach media in a second query (avoids row explosion from a join).
    let ids: Vec<Uuid> = rows.iter().map(|r| r.id).collect();
    #[derive(sqlx::FromRow)]
    struct MediaRow {
        post_id: Uuid,
        media_key: String,
        media_type: String,
    }
    let media: Vec<MediaRow> = if ids.is_empty() {
        Vec::new()
    } else {
        sqlx::query_as::<_, MediaRow>(
            r#"SELECT post_id, media_key, media_type
               FROM post_media WHERE post_id = ANY($1)
               ORDER BY position"#,
        )
        .bind(&ids)
        .fetch_all(&state.pool)
        .await
        .map_err(log_db)?
    };

    let total = rows.first().map(|r| r.total).unwrap_or(0);
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let media: Vec<serde_json::Value> = media
                .iter()
                .filter(|m| m.post_id == r.id)
                .map(|m| {
                    serde_json::json!({
                        "type": m.media_type,
                        "url": format!("/api/v1/media/{}", m.media_key),
                    })
                })
                .collect();
            serde_json::json!({
                "id": r.id,
                "type": r.post_type,
                "title": r.title,
                "content": r.content,
                "is_pinned": r.is_pinned,
                "published_at": r.published_at,
                "author": { "name": r.author_name, "role": r.author_role },
                "media": media,
            })
        })
        .collect();

    Ok(Json(page_json(
        total,
        page,
        per_page,
        serde_json::Value::Array(items),
    )))
}

// ---------------------------------------------------------------------------
// GET /api/v1/public/colleges/{slug}/events
// ---------------------------------------------------------------------------

pub async fn college_events(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(params): Query<PageParams>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let tenant_id = public_college(&state, &slug).await?;
    let page = params.page();
    let per_page = params.limit(20);
    let offset = params.offset(20);

    #[derive(sqlx::FromRow)]
    struct EventRow {
        id: Uuid,
        title: String,
        description: Option<String>,
        category: String,
        venue: Option<String>,
        city: Option<String>,
        cover_media_key: Option<String>,
        starts_at: chrono::DateTime<chrono::Utc>,
        ends_at: Option<chrono::DateTime<chrono::Utc>>,
        registration_closes_at: Option<chrono::DateTime<chrono::Utc>>,
        max_participants: Option<i32>,
        status: String,
        registered_count: i64,
        total: i64,
    }

    let rows = sqlx::query_as::<_, EventRow>(
        r#"
        SELECT e.id, e.title, e.description, e.category, e.venue, e.city,
               e.cover_media_key, e.starts_at, e.ends_at, e.registration_closes_at,
               e.max_participants, e.status,
               (SELECT COUNT(*) FROM event_registrations er
                 WHERE er.event_id = e.id AND er.status = 'approved')
                   AS registered_count,
               COUNT(*) OVER() AS total
        FROM events e
        WHERE e.tenant_id = $1
          AND e.visibility = 'public'
          AND e.status IN ('published', 'registration_closed', 'in_progress',
                           'completed', 'cancelled')
        ORDER BY e.starts_at DESC
        LIMIT $2 OFFSET $3
        "#,
    )
    .bind(tenant_id)
    .bind(per_page)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(log_db)?;

    let total = rows.first().map(|r| r.total).unwrap_or(0);
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            let seats_left = r
                .max_participants
                .map(|m| (m as i64 - r.registered_count).max(0));
            serde_json::json!({
                "id": r.id,
                "title": r.title,
                "description": r.description,
                "category": r.category,
                "venue": r.venue,
                "city": r.city,
                "cover_url": r.cover_media_key.map(|k| format!("/api/v1/media/{k}")),
                "starts_at": r.starts_at,
                "ends_at": r.ends_at,
                "registration_closes_at": r.registration_closes_at,
                "max_participants": r.max_participants,
                "registered_count": r.registered_count,
                "seats_left": seats_left,
                "status": r.status,
            })
        })
        .collect();

    Ok(Json(page_json(
        total,
        page,
        per_page,
        serde_json::Value::Array(items),
    )))
}

// ---------------------------------------------------------------------------
// GET /api/v1/public/colleges/{slug}/rankings?batch=&course=
// ---------------------------------------------------------------------------

#[derive(Deserialize, Default)]
#[serde(default)]
pub struct RankingParams {
    pub batch: Option<String>,
    pub course: Option<String>,
    pub page: Option<i64>,
    pub per_page: Option<i64>,
}

pub async fn college_rankings(
    State(state): State<AppState>,
    Path(slug): Path<String>,
    Query(params): Query<RankingParams>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let tenant_id = public_college(&state, &slug).await?;
    let page = params.page.unwrap_or(1).max(1);
    let per_page = params.per_page.unwrap_or(50).clamp(1, 50);
    let offset = (page - 1) * per_page;

    let clean = |v: Option<String>| -> Option<String> {
        v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    };
    let batch = clean(params.batch);
    let course = clean(params.course);

    #[derive(sqlx::FromRow)]
    struct RankRow {
        rank: i32,
        name: String,
        institutional_id: Option<String>,
        batch_year: String,
        course: String,
        class_section: Option<String>,
        achievement: Option<String>,
        score: Option<f64>,
        max_score: Option<f64>,
        total: i64,
    }

    let rows = sqlx::query_as::<_, RankRow>(
        r#"
        SELECT tm.rank, u.full_name AS name, m.institutional_id,
               tm.batch_year, tm.course, tm.class_section, tm.achievement,
               tm.score::float8 AS score, tm.max_score::float8 AS max_score,
               COUNT(*) OVER() AS total
        FROM top_students tm
        JOIN college_memberships m ON m.id = tm.membership_id
        JOIN users u ON u.id = m.user_id
        WHERE tm.tenant_id = $1
          AND tm.status = 'published'
          AND m.status = 'approved'
          AND m.allow_public_ranking
          AND ($2::text IS NULL OR tm.batch_year = $2)
          AND ($3::text IS NULL OR tm.course = $3)
        ORDER BY tm.rank ASC
        LIMIT $4 OFFSET $5
        "#,
    )
    .bind(tenant_id)
    .bind(batch)
    .bind(course)
    .bind(per_page)
    .bind(offset)
    .fetch_all(&state.pool)
    .await
    .map_err(log_db)?;

    let total = rows.first().map(|r| r.total).unwrap_or(0);
    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "rank": r.rank,
                "name": r.name,
                "institutional_id": r.institutional_id,
                "batch_year": r.batch_year,
                "course": r.course,
                "class_section": r.class_section,
                "achievement": r.achievement,
                "score": r.score,
                "max_score": r.max_score,
            })
        })
        .collect();

    Ok(Json(page_json(
        total,
        page,
        per_page,
        serde_json::Value::Array(items),
    )))
}

// ---------------------------------------------------------------------------
// POST /api/v1/public/register-college — institution applies, Super Admin
// approves. Creates a *pending* college plus a suspended College Admin
// account (activated by the approval — see app::approve_college).
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct RegisterCollegePayload {
    name: String,
    email: String,
    phone: Option<String>,
    website: Option<String>,
    affiliation_number: Option<String>,
    principal_name: String,
    state: Option<String>,
    city: Option<String>,
    address: Option<String>,
    password: String,
}

fn slugify(name: &str) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for ch in name.to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            last_dash = false;
        } else if !last_dash && !out.is_empty() {
            out.push('-');
            last_dash = true;
        }
    }
    let slug = out.trim_matches('-').to_string();
    if slug.is_empty() {
        "college".to_string()
    } else {
        slug
    }
}

fn clean_opt(v: &Option<String>, max: usize) -> Option<String> {
    v.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.chars().take(max).collect())
}

pub async fn register_college(
    State(state): State<AppState>,
    Json(payload): Json<RegisterCollegePayload>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let name = payload.name.trim();
    if name.len() < 2 || name.len() > 255 {
        return Err(ApiError::validation("college name is required"));
    }
    let principal = payload.principal_name.trim();
    if principal.len() < 2 || principal.len() > 255 {
        return Err(ApiError::validation("principal / authorized person is required"));
    }
    let email = payload.email.trim().to_lowercase();
    if email.len() > 255 || !email.contains('@') {
        return Err(ApiError::validation("a valid official email is required"));
    }
    if payload.password.len() < 8 || payload.password.len() > 256 {
        return Err(ApiError::validation("password must be at least 8 characters"));
    }

    let existing: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM users WHERE lower(email) = $1)",
    )
    .bind(&email)
    .fetch_one(&state.pool)
    .await
    .map_err(log_db)?;
    if existing {
        return Err(ApiError::Conflict(
            "an account with this email already exists".into(),
        ));
    }

    let password_hash =
        hash_password(&payload.password).map_err(|e| ApiError::Internal(anyhow::anyhow!("password hashing failed: {e}")))?;

    let mut tx = state.pool.begin().await.map_err(log_db)?;
    let admin_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO users (email, phone, password_hash, full_name, status)
        VALUES ($1, $2, $3, $4, 'suspended')
        RETURNING id
        "#,
    )
    .bind(&email)
    .bind(clean_opt(&payload.phone, 30))
    .bind(&password_hash)
    .bind(principal)
    .fetch_one(&mut *tx)
    .await
    .map_err(log_db)?;

    // Unique slug: base, then -2, -3, …
    let base = slugify(name);
    let mut slug = base.clone();
    for attempt in 2..50 {
        let taken: bool = sqlx::query_scalar(
            "SELECT EXISTS(SELECT 1 FROM colleges WHERE slug = $1)",
        )
        .bind(&slug)
        .fetch_one(&mut *tx)
        .await
        .map_err(log_db)?;
        if !taken {
            break;
        }
        slug = format!("{base}-{attempt}");
    }

    let college_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO colleges
            (created_by, name, slug, official_email, phone, address, website,
             affiliation_number, city, state, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
        RETURNING id
        "#,
    )
    .bind(admin_id)
    .bind(name)
    .bind(&slug)
    .bind(&email)
    .bind(clean_opt(&payload.phone, 30))
    .bind(clean_opt(&payload.address, 1000))
    .bind(clean_opt(&payload.website, 255))
    .bind(clean_opt(&payload.affiliation_number, 100))
    .bind(clean_opt(&payload.city, 100))
    .bind(clean_opt(&payload.state, 100))
    .fetch_one(&mut *tx)
    .await
    .map_err(log_db)?;

    sqlx::query(
        r#"
        INSERT INTO college_memberships (tenant_id, user_id, role, status)
        VALUES ($1, $2, 'college_admin', 'pending')
        "#,
    )
    .bind(college_id)
    .bind(admin_id)
    .execute(&mut *tx)
    .await
    .map_err(log_db)?;

    tx.commit().await.map_err(log_db)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'college.registered', 'college', $1::text, $3)
        "#,
    )
    .bind(college_id)
    .bind(admin_id)
    .bind(serde_json::json!({ "name": name, "slug": slug }))
    .execute(&state.pool)
    .await;

    Ok(Json(serde_json::json!({
        "ok": true,
        "college_id": college_id,
        "slug": slug,
        "status": "pending",
    })))
}

// ---------------------------------------------------------------------------
// QR invitation joins: GET + POST /api/v1/public/join/{token}
// ---------------------------------------------------------------------------

#[derive(Debug, sqlx::FromRow)]
struct JoinGroupRow {
    id: Uuid,
    tenant_id: Uuid,
    teacher_id: Uuid,
    group_code: String,
    course: String,
    class_level: String,
    section: String,
    subject: Option<String>,
    scope: String,
    max_students: i32,
    invite_expires_at: DateTime<Utc>,
    is_active: bool,
    college_name: String,
    teacher_name: String,
    used_count: i64,
}

const JOIN_GROUP_SQL: &str = r#"
    SELECT g.id, g.tenant_id, g.teacher_id, g.group_code, g.course,
           g.class_level, g.section, g.subject, g.scope, g.max_students,
           g.invite_expires_at, g.is_active,
           c.name AS college_name, u.full_name AS teacher_name,
           (SELECT COUNT(*) FROM enrollment_requests r
            WHERE r.group_id = g.id AND r.status IN ('pending', 'approved'))::bigint
               AS used_count
    FROM class_groups g
    JOIN colleges c ON c.id = g.tenant_id
    JOIN users u ON u.id = g.teacher_id
    WHERE g.invite_token = $1
"#;

fn join_availability(g: &JoinGroupRow) -> (bool, String) {
    if !g.is_active {
        return (false, "This invitation is currently paused by your teacher.".to_string());
    }
    if g.invite_expires_at <= Utc::now() {
        return (false, "This invitation link has expired.".to_string());
    }
    if g.used_count >= g.max_students as i64 {
        return (false, "This classroom group is full.".to_string());
    }
    (true, "open".to_string())
}

pub async fn get_join_info(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let group = sqlx::query_as::<_, JoinGroupRow>(JOIN_GROUP_SQL)
        .bind(&token)
        .fetch_optional(&state.pool)
        .await
        .map_err(log_db)?
        .ok_or_else(|| ApiError::not_found("invitation"))?;

    let (available, reason) = join_availability(&group);
    let seats_left = (group.max_students as i64 - group.used_count).max(0);

    Ok(Json(serde_json::json!({
        "available": available,
        "reason": reason,
        "group": {
            "id": group.id,
            "group_code": group.group_code,
            "course": group.course,
            "class_level": group.class_level,
            "section": group.section,
            "subject": group.subject,
            "scope": group.scope,
            "college_name": group.college_name,
            "teacher_name": group.teacher_name,
            "max_students": group.max_students,
            "seats_left": seats_left,
            "expires_at": group.invite_expires_at,
        },
    })))
}

#[derive(Debug, Deserialize)]
pub struct JoinGroupPayload {
    full_name: String,
    email: String,
    phone: Option<String>,
    password: String,
    college_reg_number: Option<String>,
}

pub async fn join_group(
    State(state): State<AppState>,
    Path(token): Path<String>,
    Json(payload): Json<JoinGroupPayload>,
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
        return Err(ApiError::validation("password must be at least 8 characters"));
    }
    let reg_number = clean_opt(&payload.college_reg_number, 50);

    let group = sqlx::query_as::<_, JoinGroupRow>(JOIN_GROUP_SQL)
        .bind(&token)
        .fetch_optional(&state.pool)
        .await
        .map_err(log_db)?
        .ok_or_else(|| ApiError::not_found("invitation"))?;
    let (available, reason) = join_availability(&group);
    if !available {
        return Err(ApiError::Conflict(reason));
    }

    // Resolve (or create) the student account. An existing email must prove
    // password ownership before it can be attached to a new group request.
    let existing_user: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT id, password_hash FROM users WHERE lower(email) = $1",
    )
    .bind(&email)
    .fetch_optional(&state.pool)
    .await
    .map_err(log_db)?;

    let mut tx = state.pool.begin().await.map_err(log_db)?;
    let user_id: Uuid = match &existing_user {
        Some((id, hash)) => {
            if !verify_password(&payload.password, hash) {
                return Err(ApiError::Conflict(
                    "an account with this email already exists — sign in with its password to join another group".into(),
                ));
            }
            *id
        }
        None => {
            let hash = hash_password(&payload.password)
                .map_err(|e| ApiError::Internal(anyhow::anyhow!("password hashing failed: {e}")))?;
            sqlx::query_scalar(
                r#"
                INSERT INTO users (email, phone, password_hash, full_name, status)
                VALUES ($1, $2, $3, $4, 'suspended')
                RETURNING id
                "#,
            )
            .bind(&email)
            .bind(clean_opt(&payload.phone, 30))
            .bind(&hash)
            .bind(full_name)
            .fetch_one(&mut *tx)
            .await
            .map_err(log_db)?
        }
    };

    // Duplicate college registration number (another student's live request).
    if let Some(reg) = &reg_number {
        let dup: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM enrollment_requests
                WHERE tenant_id = $1 AND college_reg_number = $2
                  AND status <> 'rejected' AND user_id <> $3
            )
            "#,
        )
        .bind(group.tenant_id)
        .bind(reg)
        .bind(user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(log_db)?;
        if dup {
            return Err(ApiError::Conflict(
                "this college registration number is already on a live request".into(),
            ));
        }
    }

    // College membership: one per student per college. First join creates it
    // pending (with the group's course/class/section); later subject-group
    // joins reuse the approved membership and only add an enrollment request.
    let membership: Option<(Uuid, String)> = sqlx::query_as(
        "SELECT id, status FROM college_memberships WHERE tenant_id = $1 AND user_id = $2",
    )
    .bind(group.tenant_id)
    .bind(user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(log_db)?;

    let membership_id: Uuid = match membership {
        Some((id, ref status)) => {
            if status != "approved" {
                sqlx::query("UPDATE college_memberships SET group_id = $2 WHERE id = $1")
                    .bind(id)
                    .bind(group.id)
                    .execute(&mut *tx)
                    .await
                    .map_err(log_db)?;
            }
            id
        }
        None => {
            sqlx::query_scalar(
                r#"
                INSERT INTO college_memberships
                    (tenant_id, user_id, role, status, group_id,
                     requested_course, requested_class, requested_section)
                VALUES ($1, $2, 'student', 'pending', $3, $4, $5, $6)
                RETURNING id
                "#,
            )
            .bind(group.tenant_id)
            .bind(user_id)
            .bind(group.id)
            .bind(&group.course)
            .bind(&group.class_level)
            .bind(&group.section)
            .fetch_one(&mut *tx)
            .await
            .map_err(log_db)?
        }
    };

    let request_insert = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO enrollment_requests
            (tenant_id, group_id, user_id, membership_id, college_reg_number)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING id
        "#,
    )
    .bind(group.tenant_id)
    .bind(group.id)
    .bind(user_id)
    .bind(membership_id)
    .bind(&reg_number)
    .fetch_one(&mut *tx)
    .await;

    let request_id = match request_insert {
        Ok(v) => v,
        Err(sqlx::Error::Database(db)) if db.is_unique_violation() => {
            return Err(ApiError::Conflict(
                "this college registration number is already on a live request".into(),
            ));
        }
        Err(e) => return Err(log_db(e)),
    };

    tx.commit().await.map_err(log_db)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'enrollment.requested', 'enrollment_request', $3::text, $4)
        "#,
    )
    .bind(group.tenant_id)
    .bind(user_id)
    .bind(request_id.to_string())
    .bind(serde_json::json!({ "group_code": group.group_code, "scope": group.scope }))
    .execute(&state.pool)
    .await;

    Ok(Json(serde_json::json!({
        "ok": true,
        "request_id": request_id,
        "group_code": group.group_code,
        "status": "pending",
    })))
}
