//! Confidential faculty feedback.
//!
//! Students rate their teachers; the college admin reviews the scorecards and
//! teachers only ever see anonymized aggregates. No audit row is written for a
//! submission, because `audit_logs.actor_id` would quietly de-anonymize the
//! ballot. The admin review action is audited (that is staff activity).

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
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

fn current_period() -> &'static str {
    "2026-27"
}

#[derive(Debug, FromRow)]
struct TeacherTarget {
    id: Uuid,
    full_name: String,
    department: Option<String>,
    designation: Option<String>,
    my_rating: Option<i16>,
    my_status: Option<String>,
}

// ---------------------------------------------------------------------------
// GET /api/v1/feedback/targets  (student)
// ---------------------------------------------------------------------------

pub async fn targets(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if membership.role != "student" {
        return Err(ApiError::Forbidden);
    }
    let period = current_period();

    let rows = sqlx::query_as::<_, TeacherTarget>(
        r#"
        SELECT u.id, u.full_name, m.department, m.designation,
               (SELECT f.rating FROM teacher_feedback f
                 WHERE f.student_id = $2 AND f.teacher_id = u.id AND f.period = $3
                 ORDER BY f.created_at DESC LIMIT 1) AS my_rating,
               (SELECT f.status FROM teacher_feedback f
                 WHERE f.student_id = $2 AND f.teacher_id = u.id AND f.period = $3
                 ORDER BY f.created_at DESC LIMIT 1) AS my_status
        FROM users u
        JOIN college_memberships m ON m.user_id = u.id
        WHERE m.tenant_id = $1 AND m.role = 'teacher' AND m.status = 'approved'
        ORDER BY u.full_name
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(period)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        // Courses this teacher can be reviewed for, from their timetable
        // periods and approved class groups. Empty teachers fall back to a
        // general faculty review so every card is actionable.
        let mut courses: Vec<String> = sqlx::query_scalar(
            r#"
            SELECT DISTINCT trim(subject) FROM timetable_slots
            WHERE tenant_id = $1
              AND lower(trim(teacher_name)) = lower(trim($2))
              AND trim(subject) <> ''
            ORDER BY 1
            "#,
        )
        .bind(membership.tenant_id)
        .bind(&row.full_name)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?;
        if courses.is_empty() {
            courses = sqlx::query_scalar(
                r#"
                SELECT DISTINCT trim(subject) FROM class_groups
                WHERE tenant_id = $1 AND teacher_id = $2 AND is_active
                  AND subject IS NOT NULL AND trim(subject) <> ''
                ORDER BY 1
                "#,
            )
            .bind(membership.tenant_id)
            .bind(row.id)
            .fetch_all(&state.pool)
            .await
            .map_err(app_error)?;
        }
        if courses.is_empty() {
            courses.push("General faculty review".to_string());
        }

        out.push(json!({
            "teacher_id": row.id,
            "full_name": row.full_name,
            "department": row.department,
            "designation": row.designation,
            "courses": courses,
            "submitted": row.my_rating.is_some(),
            "my_rating": row.my_rating,
            "my_status": row.my_status,
        }));
    }

    Ok(Json(json!({
        "targets": out,
        "period": period,
        "role": membership.role,
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/feedback  (student)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct FeedbackPayload {
    teacher_id: Uuid,
    #[serde(default)]
    course: Option<String>,
    rating: i16,
    #[serde(default)]
    clarity: Option<i16>,
    #[serde(default)]
    engagement: Option<i16>,
    #[serde(default)]
    comment: Option<String>,
    #[serde(default = "default_true")]
    anonymous: bool,
}

fn default_true() -> bool {
    true
}

pub async fn submit(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<FeedbackPayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if membership.role != "student" {
        return Err(ApiError::Forbidden);
    }
    if !(1..=5).contains(&payload.rating) {
        return Err(ApiError::validation("rating must be between 1 and 5"));
    }
    let clarity = payload.clarity.unwrap_or(payload.rating);
    let engagement = payload.engagement.unwrap_or(payload.rating);
    if !(1..=5).contains(&clarity) || !(1..=5).contains(&engagement) {
        return Err(ApiError::validation("clarity and engagement must be 1-5"));
    }
    let comment = payload.comment.unwrap_or_default().trim().to_string();
    if comment.chars().count() > 1200 {
        return Err(ApiError::validation("comment cannot exceed 1200 characters"));
    }
    let course = payload
        .course
        .unwrap_or_default()
        .trim()
        .to_string();
    let course = if course.is_empty() {
        "General faculty review".to_string()
    } else {
        course
    };

    let teacher_ok: bool = sqlx::query_scalar(
        r#"
        SELECT EXISTS(
            SELECT 1 FROM college_memberships
            WHERE user_id = $1 AND tenant_id = $2
              AND role = 'teacher' AND status = 'approved'
        )
        "#,
    )
    .bind(payload.teacher_id)
    .bind(membership.tenant_id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;
    if !teacher_ok {
        return Err(ApiError::validation("choose a teacher from your college"));
    }

    let inserted: Option<Uuid> = sqlx::query_scalar(
        r#"
        INSERT INTO teacher_feedback
            (tenant_id, student_id, teacher_id, course, period, rating, clarity,
             engagement, comment, anonymous)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (student_id, teacher_id, course, period) DO NOTHING
        RETURNING id
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(payload.teacher_id)
    .bind(course)
    .bind(current_period())
    .bind(payload.rating)
    .bind(clarity)
    .bind(engagement)
    .bind(&comment)
    .bind(payload.anonymous)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    if inserted.is_none() {
        return Err(ApiError::Conflict(
            "you have already reviewed this teacher for that course".to_string(),
        ));
    }

    Ok(Json(json!({ "ok": true, "id": inserted })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/feedback/mine  (student)
// ---------------------------------------------------------------------------

pub async fn mine(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let rows = sqlx::query(
        r#"
        SELECT f.id, f.course, f.rating, f.clarity, f.engagement, f.comment,
               f.anonymous, f.status, f.created_at, u.full_name AS teacher_name
        FROM teacher_feedback f
        JOIN users u ON u.id = f.teacher_id
        WHERE f.student_id = $1 AND f.tenant_id = $2
        ORDER BY f.created_at DESC
        "#,
    )
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        out.push(json!({
            "id": row.get::<Uuid, _>("id"),
            "teacher_name": row.get::<String, _>("teacher_name"),
            "course": row.get::<String, _>("course"),
            "rating": row.get::<i16, _>("rating"),
            "clarity": row.get::<i16, _>("clarity"),
            "engagement": row.get::<i16, _>("engagement"),
            "comment": row.get::<String, _>("comment"),
            "anonymous": row.get::<bool, _>("anonymous"),
            "status": row.get::<String, _>("status"),
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
        }));
    }

    Ok(Json(json!({ "items": out })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/feedback/summary  (teacher)
// ---------------------------------------------------------------------------

pub async fn summary(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if membership.role != "teacher" {
        return Err(ApiError::Forbidden);
    }

    let agg = sqlx::query(
        r#"
        SELECT COUNT(*) AS total,
               COALESCE(AVG(rating), 0)::float8 AS avg_rating,
               COALESCE(AVG(clarity), 0)::float8 AS avg_clarity,
               COALESCE(AVG(engagement), 0)::float8 AS avg_engagement,
               COUNT(*) FILTER (WHERE status = 'flagged') AS flagged
        FROM teacher_feedback
        WHERE teacher_id = $1 AND tenant_id = $2
        "#,
    )
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let courses = sqlx::query(
        r#"
        SELECT course, COUNT(*) AS total, AVG(rating)::float8 AS avg_rating
        FROM teacher_feedback
        WHERE teacher_id = $1 AND tenant_id = $2
        GROUP BY course
        ORDER BY avg_rating DESC, course
        "#,
    )
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let recent = sqlx::query(
        r#"
        SELECT rating, comment, created_at
        FROM teacher_feedback
        WHERE teacher_id = $1 AND tenant_id = $2 AND comment <> ''
        ORDER BY created_at DESC
        LIMIT 8
        "#,
    )
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let course_items: Vec<Value> = courses
        .into_iter()
        .map(|row| {
            json!({
                "course": row.get::<String, _>("course"),
                "total": row.get::<i64, _>("total"),
                "avg_rating": row.get::<f64, _>("avg_rating"),
            })
        })
        .collect();
    let comment_items: Vec<Value> = recent
        .into_iter()
        .map(|row| {
            json!({
                "rating": row.get::<i16, _>("rating"),
                "comment": row.get::<String, _>("comment"),
                "created_at": row.get::<DateTime<Utc>, _>("created_at"),
            })
        })
        .collect();

    Ok(Json(json!({
        "total": agg.get::<i64, _>("total"),
        "avg_rating": agg.get::<f64, _>("avg_rating"),
        "avg_clarity": agg.get::<f64, _>("avg_clarity"),
        "avg_engagement": agg.get::<f64, _>("avg_engagement"),
        "flagged": agg.get::<i64, _>("flagged"),
        "courses": course_items,
        "recent_comments": comment_items,
        "period": current_period(),
    })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/feedback/review  (college admin)
// ---------------------------------------------------------------------------

pub async fn review(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !user.is_admin_of(membership.tenant_id) {
        return Err(ApiError::Forbidden);
    }

    let rows = sqlx::query(
        r#"
        SELECT f.id, f.course, f.period, f.rating, f.clarity, f.engagement,
               f.comment, f.anonymous, f.status, f.created_at,
               t.full_name AS teacher_name,
               s.full_name AS student_name
        FROM teacher_feedback f
        JOIN users t ON t.id = f.teacher_id
        JOIN users s ON s.id = f.student_id
        WHERE f.tenant_id = $1
        ORDER BY
            CASE f.status WHEN 'flagged' THEN 0 WHEN 'submitted' THEN 1 ELSE 2 END,
            f.created_at DESC
        LIMIT 200
        "#,
    )
    .bind(membership.tenant_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows {
        let anonymous: bool = row.get("anonymous");
        items.push(json!({
            "id": row.get::<Uuid, _>("id"),
            "teacher_name": row.get::<String, _>("teacher_name"),
            "student_name": if anonymous { "Anonymous".to_string() } else { row.get::<String, _>("student_name") },
            "course": row.get::<String, _>("course"),
            "period": row.get::<String, _>("period"),
            "rating": row.get::<i16, _>("rating"),
            "clarity": row.get::<i16, _>("clarity"),
            "engagement": row.get::<i16, _>("engagement"),
            "comment": row.get::<String, _>("comment"),
            "anonymous": anonymous,
            "status": row.get::<String, _>("status"),
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
        }));
    }

    let agg = sqlx::query(
        r#"
        SELECT COUNT(*) AS total,
               COALESCE(AVG(rating), 0)::float8 AS avg_rating,
               COUNT(DISTINCT student_id) AS respondents,
               COUNT(*) FILTER (WHERE status = 'flagged') AS flagged,
               COUNT(*) FILTER (WHERE status = 'submitted') AS pending
        FROM teacher_feedback
        WHERE tenant_id = $1
        "#,
    )
    .bind(membership.tenant_id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let teachers = sqlx::query(
        r#"
        SELECT t.full_name AS teacher_name,
               COUNT(*) AS total,
               AVG(f.rating)::float8 AS avg_rating,
               COUNT(*) FILTER (WHERE f.status = 'flagged') AS flagged
        FROM teacher_feedback f
        JOIN users t ON t.id = f.teacher_id
        WHERE f.tenant_id = $1
        GROUP BY t.full_name
        ORDER BY avg_rating DESC, t.full_name
        "#,
    )
    .bind(membership.tenant_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let teacher_items: Vec<Value> = teachers
        .into_iter()
        .map(|row| {
            json!({
                "teacher_name": row.get::<String, _>("teacher_name"),
                "total": row.get::<i64, _>("total"),
                "avg_rating": row.get::<f64, _>("avg_rating"),
                "flagged": row.get::<i64, _>("flagged"),
            })
        })
        .collect();

    Ok(Json(json!({
        "items": items,
        "teachers": teacher_items,
        "summary": {
            "total": agg.get::<i64, _>("total"),
            "avg_rating": agg.get::<f64, _>("avg_rating"),
            "respondents": agg.get::<i64, _>("respondents"),
            "flagged": agg.get::<i64, _>("flagged"),
            "pending": agg.get::<i64, _>("pending"),
        },
        "period": current_period(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/feedback/{id}/review  (college admin)
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ReviewPayload {
    #[serde(default)]
    status: String,
}

pub async fn mark_reviewed(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<ReviewPayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !user.is_admin_of(membership.tenant_id) {
        return Err(ApiError::Forbidden);
    }
    let status = payload.status.trim().to_lowercase();
    if !matches!(status.as_str(), "submitted" | "reviewed" | "flagged") {
        return Err(ApiError::validation(
            "status must be submitted, reviewed or flagged",
        ));
    }

    let result = sqlx::query(
        r#"
        UPDATE teacher_feedback
        SET status = $1, reviewed_by = $2, reviewed_at = NOW()
        WHERE id = $3 AND tenant_id = $4
        "#,
    )
    .bind(&status)
    .bind(user.id)
    .bind(id)
    .bind(membership.tenant_id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;
    if result.rows_affected() == 0 {
        return Err(ApiError::not_found("feedback"));
    }

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'feedback.reviewed', 'teacher_feedback', $3, $4)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(id.to_string())
    .bind(json!({ "status": status }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({ "ok": true, "status": status })))
}
