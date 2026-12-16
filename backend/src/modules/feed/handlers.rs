//! Class event feed.
//!
//! Students see posts addressed to their approved cohort plus college-wide
//! posts; teachers and admins publish to a real cohort (validated against the
//! roster) or to the whole college. Only the author or an admin can delete.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, NaiveDate, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{FromRow, Row};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

fn primary_membership(user: &AuthUser) -> Option<&Membership> {
    ["college_admin", "teacher", "student"]
        .iter()
        .find_map(|role| {
            user.memberships
                .iter()
                .find(|m| m.status == "approved" && m.role == *role)
        })
}

fn is_staff(role: &str) -> bool {
    matches!(role, "teacher" | "college_admin")
}

async fn student_cohort(
    state: &AppState,
    user_id: Uuid,
    tenant_id: Uuid,
) -> Result<Option<(String, String, String)>, ApiError> {
    let row: Option<(Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        r#"
        SELECT requested_course, requested_class, requested_section
        FROM college_memberships
        WHERE user_id = $1 AND tenant_id = $2 AND role = 'student' AND status = 'approved'
        LIMIT 1
        "#,
    )
    .bind(user_id)
    .bind(tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(row.and_then(|(course, class_level, section)| {
        match (
            course.map(|v| v.trim().to_string()),
            class_level.map(|v| v.trim().to_string()),
            section.map(|v| v.trim().to_string()),
        ) {
            (Some(c), Some(cl), Some(s)) if !c.is_empty() && !cl.is_empty() && !s.is_empty() => {
                Some((c, cl, s))
            }
            _ => None,
        }
    }))
}

#[derive(Debug, FromRow)]
struct FeedRow {
    id: Uuid,
    title: String,
    body: String,
    image_url: Option<String>,
    course: Option<String>,
    class_level: Option<String>,
    section: Option<String>,
    visibility: String,
    event_date: Option<NaiveDate>,
    created_at: DateTime<Utc>,
    author_id: Uuid,
    author_name: String,
}

// ---------------------------------------------------------------------------
// GET /api/v1/feed
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let staff = is_staff(&membership.role);

    let rows = if staff {
        sqlx::query_as::<_, FeedRow>(
            r#"
            SELECT f.id, f.title, f.body, f.image_url, f.course, f.class_level,
                   f.section, f.visibility, f.event_date, f.created_at,
                   f.author_id, u.full_name AS author_name
            FROM class_feed_posts f
            JOIN users u ON u.id = f.author_id
            WHERE f.tenant_id = $1
            ORDER BY f.created_at DESC
            LIMIT 60
            "#,
        )
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        let Some((course, class_level, section)) =
            student_cohort(&state, user.id, membership.tenant_id).await?
        else {
            return Ok(Json(json!({
                "items": [],
                "can_post": false,
                "role": membership.role,
                "server_now": Utc::now(),
            })));
        };
        sqlx::query_as::<_, FeedRow>(
            r#"
            SELECT f.id, f.title, f.body, f.image_url, f.course, f.class_level,
                   f.section, f.visibility, f.event_date, f.created_at,
                   f.author_id, u.full_name AS author_name
            FROM class_feed_posts f
            JOIN users u ON u.id = f.author_id
            WHERE f.tenant_id = $1
              AND (
                    f.visibility = 'college'
                    OR (
                      lower(trim(COALESCE(f.course, ''))) = lower(trim($2))
                      AND lower(trim(COALESCE(f.class_level, ''))) = lower(trim($3))
                      AND lower(trim(COALESCE(f.section, ''))) = lower(trim($4))
                    )
              )
            ORDER BY f.created_at DESC
            LIMIT 60
            "#,
        )
        .bind(membership.tenant_id)
        .bind(&course)
        .bind(&class_level)
        .bind(&section)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows
        .into_iter()
        .map(|row| {
            json!({
                "id": row.id,
                "title": row.title,
                "body": row.body,
                "image_url": row.image_url,
                "course": row.course,
                "class_level": row.class_level,
                "section": row.section,
                "visibility": row.visibility,
                "event_date": row.event_date,
                "created_at": row.created_at,
                "author_id": row.author_id,
                "author_name": row.author_name,
                "can_delete": staff
                    && (membership.role == "college_admin" || row.author_id == user.id),
            })
        })
        .collect();

    Ok(Json(json!({
        "items": items,
        "can_post": staff,
        "role": membership.role,
        "tenant_name": membership.college_name,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/feed
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct FeedPayload {
    #[serde(default)]
    title: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    image_url: Option<String>,
    #[serde(default)]
    course: Option<String>,
    #[serde(default)]
    class_level: Option<String>,
    #[serde(default)]
    section: Option<String>,
    #[serde(default)]
    visibility: Option<String>,
    #[serde(default)]
    event_date: Option<NaiveDate>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<FeedPayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !is_staff(&membership.role) {
        return Err(ApiError::Forbidden);
    }

    let title = payload.title.trim().to_string();
    if title.is_empty() {
        return Err(ApiError::validation("title is required"));
    }
    if title.chars().count() > 200 {
        return Err(ApiError::validation("title cannot exceed 200 characters"));
    }
    let body = payload.body.trim().to_string();
    if body.chars().count() > 4000 {
        return Err(ApiError::validation("body cannot exceed 4000 characters"));
    }
    let image_url = payload
        .image_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    if let Some(url) = &image_url {
        if url.chars().count() > 2000
            || !(url.starts_with('/')
                || url.starts_with("https://")
                || url.starts_with("http://"))
        {
            return Err(ApiError::validation(
                "image must be a local path or an http(s) URL",
            ));
        }
    }

    let visibility = payload
        .visibility
        .unwrap_or_else(|| "class".to_string())
        .trim()
        .to_lowercase();
    if !matches!(visibility.as_str(), "class" | "college") {
        return Err(ApiError::validation("visibility must be class or college"));
    }

    let (course, class_level, section) = if visibility == "class" {
        let course = payload.course.unwrap_or_default().trim().to_string();
        let class_level = payload.class_level.unwrap_or_default().trim().to_string();
        let section = payload.section.unwrap_or_default().trim().to_string();
        if course.is_empty() || class_level.is_empty() || section.is_empty() {
            return Err(ApiError::validation(
                "course, class and section are required for a class post",
            ));
        }
        let exists: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM college_memberships
                WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
                  AND lower(trim(COALESCE(requested_course, ''))) = lower(trim($2))
                  AND lower(trim(COALESCE(requested_class, ''))) = lower(trim($3))
                  AND lower(trim(COALESCE(requested_section, ''))) = lower(trim($4))
            )
            "#,
        )
        .bind(membership.tenant_id)
        .bind(&course)
        .bind(&class_level)
        .bind(&section)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
        if !exists {
            return Err(ApiError::validation(
                "that cohort has no approved students - choose a real class",
            ));
        }
        (Some(course), Some(class_level), Some(section))
    } else {
        (None, None, None)
    };

    let row = sqlx::query(
        r#"
        INSERT INTO class_feed_posts
            (tenant_id, author_id, title, body, image_url, course, class_level,
             section, visibility, event_date)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        RETURNING id, created_at
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(&title)
    .bind(&body)
    .bind(&image_url)
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(&visibility)
    .bind(payload.event_date)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let id: Uuid = row.get("id");
    let created_at: DateTime<Utc> = row.get("created_at");

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'feed.published', 'class_feed_post', $3, $4)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(id.to_string())
    .bind(json!({ "title": title, "visibility": visibility }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({
        "ok": true,
        "id": id,
        "created_at": created_at,
    })))
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/feed/{id}
// ---------------------------------------------------------------------------

pub async fn remove(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let author: Option<Uuid> = sqlx::query_scalar(
        "SELECT author_id FROM class_feed_posts WHERE id = $1 AND tenant_id = $2",
    )
    .bind(id)
    .bind(membership.tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;
    let Some(author) = author else {
        return Err(ApiError::not_found("post"));
    };
    if author != user.id && !user.is_admin_of(membership.tenant_id) {
        return Err(ApiError::Forbidden);
    }

    sqlx::query("DELETE FROM class_feed_posts WHERE id = $1 AND tenant_id = $2")
        .bind(id)
        .bind(membership.tenant_id)
        .execute(&state.pool)
        .await
        .map_err(app_error)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'feed.deleted', 'class_feed_post', $3, '{}'::jsonb)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(id.to_string())
    .execute(&state.pool)
    .await;

    Ok(Json(json!({ "ok": true })))
}
