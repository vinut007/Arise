//! Re-evaluation appeals & grace-marks queue.
//!
//! Students appeal a marked answer script with a written justification;
//! teachers review the queue, inspect the original score and either grant
//! grace marks (`approved` + `teacher_score`) or uphold the result
//! (`rejected`). Every decision is audited so the outcome can be
//! reconstructed later.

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
        VALUES ($1, $2, $3, 'reevaluation', $4, $5)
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
struct AppealRow {
    id: Uuid,
    exam_title: Option<String>,
    subject: Option<String>,
    original_score: f64,
    teacher_score: Option<f64>,
    student_note: Option<String>,
    teacher_note: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
    student_id: Uuid,
    student_name: Option<String>,
}

fn appeal_json(row: AppealRow) -> Value {
    json!({
        "id": row.id,
        "exam_title": row.exam_title,
        "subject": row.subject,
        "original_marks": row.original_score,
        "awarded_marks": row.teacher_score,
        "justification": row.student_note,
        "feedback": row.teacher_note,
        "status": row.status,
        "created_at": row.created_at,
        "student_id": row.student_id,
        "student_name": row.student_name,
    })
}

const APPEAL_SELECT: &str = r#"
    SELECT a.id, e.title AS exam_title, e.subject,
           a.original_score, a.teacher_score, a.student_note, a.teacher_note,
           a.status, a.created_at, a.student_id, u.full_name AS student_name
    FROM re_evaluation_appeals a
    LEFT JOIN exam_attempts att ON att.id = a.attempt_id
    LEFT JOIN exams e ON e.id = att.exam_id
    JOIN users u ON u.id = a.student_id
"#;

// ---------------------------------------------------------------------------
// GET /api/v1/reevaluation
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let staff = membership.role != "student";

    let rows = if staff {
        sqlx::query_as::<_, AppealRow>(&format!(
            "{APPEAL_SELECT} WHERE a.tenant_id = $1 ORDER BY (a.status = 'pending') DESC, a.created_at DESC LIMIT 200"
        ))
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, AppealRow>(&format!(
            "{APPEAL_SELECT} WHERE a.tenant_id = $1 AND a.student_id = $2 ORDER BY a.created_at DESC"
        ))
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows.into_iter().map(appeal_json).collect();

    let pending = items
        .iter()
        .filter(|i| i["status"] == json!("pending"))
        .count();

    Ok(Json(json!({ "items": items, "role": membership.role, "pending": pending })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/reevaluation/{id}/resolve  (teacher / college admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct ResolveBody {
    /// "approved" (grace marks granted) or "rejected" (original upheld).
    decision: String,
    /// Required when approving; the new score for the question.
    #[serde(default)]
    awarded_marks: Option<f64>,
    #[serde(default)]
    feedback: String,
}

pub async fn resolve(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<ResolveBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !matches!(membership.role.as_str(), "teacher" | "college_admin") {
        return Err(ApiError::Forbidden);
    }

    let decision = body.decision.trim().to_lowercase();
    // Accept the queue's own vocabulary plus the table's status vocabulary.
    let status = match decision.as_str() {
        "approved" | "grace" => "approved",
        "rejected" | "upheld" => "rejected",
        _ => return Err(ApiError::validation("decision must be approved or rejected")),
    };

    let teacher_score = if status == "approved" {
        let marks = body.awarded_marks.ok_or_else(|| {
            ApiError::validation("awarded_marks is required when granting grace marks")
        })?;
        if marks < 0.0 {
            return Err(ApiError::validation("awarded marks cannot be negative"));
        }
        Some(marks)
    } else {
        None
    };

    let existing = sqlx::query(
        r#"
        SELECT id, original_score, status
        FROM re_evaluation_appeals
        WHERE id = $1 AND tenant_id = $2
        "#,
    )
    .bind(id)
    .bind(membership.tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("appeal"))?;

    let current: String = existing.get("status");
    if current != "pending" {
        return Err(ApiError::Conflict("this appeal has already been resolved".into()));
    }

    let row = sqlx::query(
        r#"
        UPDATE re_evaluation_appeals
        SET status = $2, teacher_score = $3, teacher_note = $4,
            reviewed_by = $5, reviewed_at = NOW()
        WHERE id = $1 AND tenant_id = $6
        RETURNING id, original_score
        "#,
    )
    .bind(id)
    .bind(status)
    .bind(teacher_score)
    .bind(body.feedback.trim())
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        &format!("reevaluation.{status}"),
        &id.to_string(),
        json!({
            "original_score": row.get::<f64, _>("original_score"),
            "teacher_score": teacher_score,
            "teacher_note": body.feedback.trim(),
        }),
    )
    .await;

    Ok(Json(json!({
        "ok": true,
        "id": id,
        "status": status,
        "awarded_marks": teacher_score,
    })))
}
