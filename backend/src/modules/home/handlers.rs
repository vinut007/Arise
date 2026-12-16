//! Student Home feed: notifications + upcoming events + prep papers.
//!
//! Privacy rules:
//!   * notifications are fetched by `user_id` only — nobody else's inbox;
//!   * prep papers reuse the exams module's audience rules (cohort match or
//!     class-group enrollment), so a student never sees a paper that cannot
//!     reach them;
//!   * staff callers get their notifications/events but an empty paper list.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Serialize;
use serde_json::{json, Value};
use sqlx::{FromRow, Row};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

/// First approved membership (any role) — used only to resolve the caller's
/// college for tenant-scoped reads like events.
fn any_membership(user: &AuthUser) -> Option<&Membership> {
    user.memberships.iter().find(|m| m.status == "approved")
}

#[derive(Debug, FromRow, Serialize)]
struct NotificationRow {
    id: Uuid,
    kind: String,
    title: String,
    body: String,
    link_tab: Option<String>,
    read_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
}

#[derive(Debug, FromRow, Serialize)]
struct EventRow {
    id: Uuid,
    title: String,
    category: String,
    venue: Option<String>,
    starts_at: DateTime<Utc>,
    ends_at: Option<DateTime<Utc>>,
}

#[derive(Debug, FromRow, Serialize)]
struct PrepPaper {
    id: Uuid,
    title: String,
    subject: String,
    exam_type: String,
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    duration_minutes: i32,
    total_marks: f64,
    passing_marks: f64,
    questions_count: i32,
    in_progress_attempt_id: Option<Uuid>,
}

// ---------------------------------------------------------------------------
// GET /api/v1/home/feed
// ---------------------------------------------------------------------------

pub async fn feed(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let now = Utc::now();

    // --- notifications (per user) ----------------------------------------
    let notifications = sqlx::query_as::<_, NotificationRow>(
        r#"
        SELECT id, kind, title, body, link_tab, read_at, created_at
        FROM notifications
        WHERE user_id = $1
        ORDER BY created_at DESC
        LIMIT 20
        "#,
    )
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let unread: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read_at IS NULL",
    )
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    // --- events (tenant) ---------------------------------------------------
    let mut events: Vec<EventRow> = Vec::new();
    if let Some(m) = any_membership(&user) {
        events = sqlx::query_as::<_, EventRow>(
            r#"
            SELECT id, title, category, venue, starts_at, ends_at
            FROM events
            WHERE tenant_id = $1
              AND status IN ('published', 'registration_closed', 'in_progress')
              AND starts_at >= $2
            ORDER BY starts_at
            LIMIT 6
            "#,
        )
        .bind(m.tenant_id)
        .bind(now)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?;
    }

    // --- prep papers (student audience only) -------------------------------
    // Cohort comes from college_memberships (the Membership struct only
    // carries role/status, not the requested course/class/section).
    let student: Option<(Uuid, Option<String>, Option<String>, Option<String>)> = sqlx::query_as(
        r#"
        SELECT tenant_id, requested_course, requested_class, requested_section
        FROM college_memberships
        WHERE user_id = $1 AND role = 'student' AND status = 'approved'
        LIMIT 1
        "#,
    )
    .bind(user.id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    let mut papers: Vec<PrepPaper> = Vec::new();
    if let Some((tenant, course, class_level, section)) = student {
        let rows = sqlx::query(
            r#"
            SELECT e.id, e.title, e.subject, e.exam_type, e.start_at, e.end_at,
                   e.duration_minutes, e.total_marks, e.passing_marks,
                   (SELECT COUNT(*) FROM exam_questions q
                     WHERE q.exam_id = e.id)::int AS questions_count,
                   (SELECT a.id FROM exam_attempts a
                     WHERE a.exam_id = e.id AND a.student_id = $2
                       AND a.status = 'in_progress'
                       AND a.deadline_at > NOW()
                     ORDER BY a.started_at DESC NULLS LAST
                     LIMIT 1) AS in_progress_attempt_id
            FROM exams e
            WHERE e.tenant_id = $1
              AND e.status = 'published'
              AND e.end_at >= $3
              AND (
                -- cohort papers
                (
                  e.group_id IS NULL
                  AND lower(trim(COALESCE(e.course, '')))     = lower(trim($4))
                  AND lower(trim(COALESCE(e.class_level, ''))) = lower(trim($5))
                  AND (
                        lower(trim(e.section)) = 'all'
                        OR lower(trim(COALESCE(e.section, ''))) = lower(trim($6))
                  )
                )
                -- group papers
                OR (
                  e.group_id IS NOT NULL
                  AND (
                    EXISTS (
                      SELECT 1 FROM enrollments en
                      WHERE en.group_id = e.group_id AND en.user_id = $2
                        AND en.status = 'active'
                    )
                    OR EXISTS (
                      SELECT 1 FROM college_memberships gm
                      WHERE gm.group_id = e.group_id AND gm.user_id = $2
                        AND gm.role = 'student' AND gm.status = 'approved'
                    )
                  )
                )
              )
            ORDER BY e.start_at
            LIMIT 6
            "#,
        )
        .bind(tenant)
        .bind(user.id)
        .bind(now - chrono::Duration::days(1))
        .bind(course.as_deref().unwrap_or(""))
        .bind(class_level.as_deref().unwrap_or(""))
        .bind(section.as_deref().unwrap_or(""))
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?;

        for r in rows {
            let start_at: DateTime<Utc> = r.get("start_at");
            papers.push(PrepPaper {
                id: r.get("id"),
                title: r.get("title"),
                subject: r.get("subject"),
                exam_type: r.get("exam_type"),
                start_at,
                end_at: r.get("end_at"),
                duration_minutes: r.get("duration_minutes"),
                total_marks: r.get("total_marks"),
                passing_marks: r.get("passing_marks"),
                questions_count: r.get("questions_count"),
                in_progress_attempt_id: r.get("in_progress_attempt_id"),
            });
        }
    }

    Ok(Json(json!({
        "notifications": notifications,
        "unread_count": unread,
        "events": events,
        "prep_papers": papers,
        "server_now": now,
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/home/notifications/read-all  ·  /{id}/read
// ---------------------------------------------------------------------------

pub async fn mark_all_read(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let result = sqlx::query(
        "UPDATE notifications SET read_at = NOW() WHERE user_id = $1 AND read_at IS NULL",
    )
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;
    Ok(Json(json!({ "updated": result.rows_affected() as i64 })))
}

pub async fn mark_read(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let result = sqlx::query(
        "UPDATE notifications SET read_at = COALESCE(read_at, NOW()) WHERE id = $1 AND user_id = $2",
    )
    .bind(id)
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::not_found("notification"));
    }
    Ok(Json(json!({ "ok": true })))
}
