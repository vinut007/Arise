//! Assignments & lab submission hub.
//!
//! Students submit lab reports / source files against their cohort; teachers
//! and college admins see every submission in the tenant and release marks
//! with rubric feedback. Every query is tenant-scoped through the caller's
//! approved membership.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{FromRow, PgPool, Row};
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

async fn audit(pool: &PgPool, tenant: Uuid, actor: Uuid, action: &str, entity_id: &str, detail: Value) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'assignment', $4, $5)
        "#,
    )
    .bind(tenant)
    .bind(actor)
    .bind(action)
    .bind(entity_id)
    .bind(detail)
    .execute(pool)
    .await;
}

#[derive(Debug, FromRow)]
struct SubmissionRow {
    id: Uuid,
    title: String,
    file_name: String,
    file_type: String,
    file_size_bytes: i64,
    similarity_score: f64,
    status: String,
    course: String,
    class_level: String,
    section: String,
    created_at: DateTime<Utc>,
    student_id: Uuid,
    student_name: Option<String>,
    awarded_marks: Option<f64>,
    feedback: Option<String>,
}

fn submission_json(row: SubmissionRow) -> Value {
    json!({
        "id": row.id,
        "title": row.title,
        "file_name": row.file_name,
        "file_type": row.file_type,
        "file_size_bytes": row.file_size_bytes,
        "similarity_score": (row.similarity_score * 10.0).round() / 10.0,
        "status": row.status,
        "course": row.course,
        "class_level": row.class_level,
        "section": row.section,
        "created_at": row.created_at,
        "student_id": row.student_id,
        "student_name": row.student_name,
        "awarded_marks": row.awarded_marks,
        "feedback": row.feedback,
    })
}

const SUBMISSION_SELECT: &str = r#"
    SELECT s.id, s.title, s.file_name, s.file_type, s.file_size_bytes,
           s.similarity_score, s.status, s.course, s.class_level, s.section,
           s.created_at, s.student_id, u.full_name AS student_name,
           g.awarded_marks, g.feedback
    FROM assignment_submissions s
    JOIN users u ON u.id = s.student_id
    LEFT JOIN assignment_grades g ON g.submission_id = s.id
"#;

// ---------------------------------------------------------------------------
// GET /api/v1/assignments
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let staff = membership.role != "student";

    let rows = if staff {
        sqlx::query_as::<_, SubmissionRow>(&format!(
            "{SUBMISSION_SELECT} WHERE s.tenant_id = $1 ORDER BY s.created_at DESC LIMIT 200"
        ))
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, SubmissionRow>(&format!(
            "{SUBMISSION_SELECT} WHERE s.tenant_id = $1 AND s.student_id = $2 ORDER BY s.created_at DESC"
        ))
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows.into_iter().map(submission_json).collect();
    Ok(Json(json!({ "items": items, "role": membership.role })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/assignments  (student submit)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct SubmitBody {
    title: String,
    file_name: String,
    file_type: String,
    #[serde(default)]
    file_size_bytes: i64,
    course: String,
    class_level: String,
    #[serde(default = "default_section")]
    section: String,
}

fn default_section() -> String {
    "A".to_string()
}

pub async fn submit(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SubmitBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if membership.role != "student" {
        return Err(ApiError::Forbidden);
    }

    let title = body.title.trim();
    let file_name = body.file_name.trim();
    if title.is_empty() || title.len() > 255 {
        return Err(ApiError::validation("title is required (max 255 characters)"));
    }
    if file_name.is_empty() || file_name.len() > 255 {
        return Err(ApiError::validation("file name is required"));
    }
    let allowed = ["pdf", "c", "cpp"];
    let file_type = body.file_type.trim().to_lowercase();
    if !allowed.contains(&file_type.as_str()) {
        return Err(ApiError::validation("file type must be pdf, c or cpp"));
    }
    if body.file_size_bytes < 0 || body.file_size_bytes > 50 * 1024 * 1024 {
        return Err(ApiError::validation("file size must be between 0 and 50 MB"));
    }
    if body.course.trim().is_empty() || body.class_level.trim().is_empty() {
        return Err(ApiError::validation("course and class are required"));
    }

    let id = Uuid::new_v4();
    sqlx::query(
        r#"
        INSERT INTO assignment_submissions
          (id, tenant_id, course, class_level, section, student_id,
           title, file_name, file_type, file_size_bytes)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        "#,
    )
    .bind(id)
    .bind(membership.tenant_id)
    .bind(body.course.trim())
    .bind(body.class_level.trim())
    .bind(body.section.trim())
    .bind(user.id)
    .bind(title)
    .bind(file_name)
    .bind(&file_type)
    .bind(body.file_size_bytes)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "assignment.submitted",
        &id.to_string(),
        json!({ "title": title, "file_name": file_name }),
    )
    .await;

    Ok(Json(json!({
        "id": id,
        "title": title,
        "file_name": file_name,
        "file_type": file_type,
        "status": "pending",
        "created_at": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/assignments/{id}/grade  (teacher / college admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct GradeBody {
    awarded_marks: f64,
    #[serde(default)]
    feedback: String,
}

pub async fn grade(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<GradeBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !matches!(membership.role.as_str(), "teacher" | "college_admin") {
        return Err(ApiError::Forbidden);
    }
    if !(0.0..=1000.0).contains(&body.awarded_marks) {
        return Err(ApiError::validation("marks must be between 0 and 1000"));
    }

    let submission = sqlx::query(
        r#"
        UPDATE assignment_submissions
        SET status = 'graded', graded_by = $2, graded_at = NOW()
        WHERE id = $1 AND tenant_id = $3
        RETURNING id
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("submission"))?;

    sqlx::query(
        r#"
        INSERT INTO assignment_grades (submission_id, awarded_marks, feedback, graded_by)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (submission_id) DO UPDATE
          SET awarded_marks = EXCLUDED.awarded_marks,
              feedback = EXCLUDED.feedback,
              graded_by = EXCLUDED.graded_by,
              graded_at = NOW()
        "#,
    )
    .bind(id)
    .bind(body.awarded_marks)
    .bind(body.feedback.trim())
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "assignment.graded",
        &submission.get::<Uuid, _>("id").to_string(),
        json!({ "awarded_marks": body.awarded_marks }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "awarded_marks": body.awarded_marks })))
}
