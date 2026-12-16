//! Attendance tracker, roll call and leave approvals.
//!
//! Students see per-course percentages and exam eligibility (75% rule) plus
//! their own leave requests. Teachers mark roll call for a cohort and
//! approve or reject leave. College admins get the same staff view.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::NaiveDate;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{FromRow, PgPool, Row};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

/// Minimum attendance required to sit an examination.
const ELIGIBILITY_THRESHOLD: f64 = 75.0;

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

async fn audit(pool: &PgPool, tenant: Uuid, actor: Uuid, action: &str, entity_id: &str, detail: Value) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'attendance', $4, $5)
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
struct CourseAttendance {
    course: String,
    class_level: String,
    section: String,
    attended: i64,
    total: i64,
}

#[derive(Debug, FromRow)]
struct LeaveRow {
    id: Uuid,
    leave_type: String,
    subject: String,
    date: NaiveDate,
    reason: Option<String>,
    status: String,
    created_at: chrono::DateTime<chrono::Utc>,
    student_name: Option<String>,
}

// ---------------------------------------------------------------------------
// GET /api/v1/attendance/summary
// ---------------------------------------------------------------------------

pub async fn summary(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;

    if membership.role == "student" {
        let rows = sqlx::query_as::<_, CourseAttendance>(
            r#"
            SELECT a.course, a.class_level, a.section,
                   COUNT(*) FILTER (WHERE a.attended) AS attended,
                   COUNT(*) AS total
            FROM attendance_log a
            WHERE a.tenant_id = $1 AND a.student_id = $2
            GROUP BY a.course, a.class_level, a.section
            ORDER BY a.course
            "#,
        )
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?;

        let courses: Vec<Value> = rows
            .into_iter()
            .map(|r| {
                let pct = if r.total > 0 {
                    (r.attended as f64 / r.total as f64) * 100.0
                } else {
                    0.0
                };
                json!({
                    "course": r.course,
                    "class_level": r.class_level,
                    "section": r.section,
                    "attended": r.attended,
                    "total": r.total,
                    "percentage": (pct * 10.0).round() / 10.0,
                    "eligible": pct >= ELIGIBILITY_THRESHOLD,
                })
            })
            .collect();

        let eligible = courses
            .iter()
            .all(|c| c["eligible"] == json!(true)) && !courses.is_empty();
        let overall_pct = if courses.is_empty() {
            0.0
        } else {
            let attended: i64 = courses.iter().map(|c| c["attended"].as_i64().unwrap_or(0)).sum();
            let total: i64 = courses.iter().map(|c| c["total"].as_i64().unwrap_or(0)).sum();
            if total > 0 {
                (attended as f64 / total as f64) * 100.0
            } else {
                0.0
            }
        };

        return Ok(Json(json!({
            "role": "student",
            "courses": courses,
            "overall_percentage": (overall_pct * 10.0).round() / 10.0,
            "eligible": eligible,
            "threshold": ELIGIBILITY_THRESHOLD,
        })));
    }

    // Staff: cohort roll-call view. Default cohort comes from query params.
    let cohort = sqlx::query_as::<_, (String, String, String)>(
        r#"
        SELECT DISTINCT requested_course, requested_class, requested_section
        FROM college_memberships
        WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
          AND requested_course IS NOT NULL
        ORDER BY 1, 2, 3 LIMIT 1
        "#,
    )
    .bind(membership.tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    let (course, class_level, section) = cohort.unwrap_or_default();

    let roster = sqlx::query(
        r#"
        SELECT m.user_id, u.full_name, m.institutional_id,
               COUNT(a.id) AS total,
               COUNT(a.id) FILTER (WHERE a.attended) AS attended
        FROM college_memberships m
        JOIN users u ON u.id = m.user_id
        LEFT JOIN attendance_log a
          ON a.student_id = m.user_id AND a.tenant_id = m.tenant_id
         AND lower(trim(a.course)) = lower(trim($2))
         AND lower(trim(a.class_level)) = lower(trim($3))
         AND lower(trim(a.section)) = lower(trim($4))
        WHERE m.tenant_id = $1 AND m.role = 'student' AND m.status = 'approved'
        GROUP BY m.user_id, u.full_name, m.institutional_id
        ORDER BY u.full_name
        "#,
    )
    .bind(membership.tenant_id)
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let students: Vec<Value> = roster
        .iter()
        .map(|r| {
            let total: i64 = r.get("total");
            let attended: i64 = r.get("attended");
            let pct = if total > 0 {
                (attended as f64 / total as f64) * 100.0
            } else {
                0.0
            };
            json!({
                "student_id": r.get::<Uuid, _>("user_id"),
                "full_name": r.get::<String, _>("full_name"),
                "institutional_id": r.get::<Option<String>, _>("institutional_id"),
                "attended": attended,
                "total": total,
                "percentage": (pct * 10.0).round() / 10.0,
                "eligible": pct >= ELIGIBILITY_THRESHOLD,
            })
        })
        .collect();

    Ok(Json(json!({
        "role": membership.role,
        "cohort": { "course": course, "class_level": class_level, "section": section },
        "students": students,
        "threshold": ELIGIBILITY_THRESHOLD,
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/attendance/roll-call  (teacher / admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct RollCallBody {
    course: String,
    class_level: String,
    #[serde(default = "default_section")]
    section: String,
    marks: Vec<MarkEntry>,
}

fn default_section() -> String {
    "A".to_string()
}

#[derive(Deserialize)]
pub struct MarkEntry {
    student_id: Uuid,
    attended: bool,
}

pub async fn roll_call(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<RollCallBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !is_staff(&membership.role) {
        return Err(ApiError::Forbidden);
    }
    if body.course.trim().is_empty() || body.class_level.trim().is_empty() {
        return Err(ApiError::validation("course and class are required"));
    }
    if body.marks.is_empty() {
        return Err(ApiError::validation("at least one student mark is required"));
    }
    if body.marks.len() > 500 {
        return Err(ApiError::validation("too many students in one roll call"));
    }

    // Only students of this tenant may be marked.
    let ids: Vec<Uuid> = body.marks.iter().map(|m| m.student_id).collect();
    let allowed = sqlx::query_scalar::<_, Uuid>(
        r#"
        SELECT user_id FROM college_memberships
        WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
          AND user_id = ANY($2)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(&ids)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    if allowed.len() != ids.len() {
        return Err(ApiError::validation("one or more students are not in this college"));
    }

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    for mark in &body.marks {
        sqlx::query(
            r#"
            INSERT INTO attendance_log
              (tenant_id, course, class_level, section, student_id, attended, marked_by)
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            "#,
        )
        .bind(membership.tenant_id)
        .bind(body.course.trim())
        .bind(body.class_level.trim())
        .bind(body.section.trim())
        .bind(mark.student_id)
        .bind(mark.attended)
        .bind(user.id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    }
    tx.commit().await.map_err(app_error)?;

    let present = body.marks.iter().filter(|m| m.attended).count();
    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "attendance.roll_call",
        &format!("{} {} {}", body.course, body.class_level, body.section),
        json!({ "marked": body.marks.len(), "present": present }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "marked": body.marks.len(), "present": present })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/attendance/leave
// ---------------------------------------------------------------------------

pub async fn leave_list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;

    let rows = if is_staff(&membership.role) {
        sqlx::query_as::<_, LeaveRow>(
            r#"
            SELECT l.id, l.leave_type, l.subject, l.date, l.reason, l.status,
                   l.created_at, u.full_name AS student_name
            FROM leave_requests l
            JOIN users u ON u.id = l.student_id
            WHERE l.tenant_id = $1
            ORDER BY (l.status = 'pending') DESC, l.date DESC
            LIMIT 200
            "#,
        )
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, LeaveRow>(
            r#"
            SELECT l.id, l.leave_type, l.subject, l.date, l.reason, l.status,
                   l.created_at, NULL::text AS student_name
            FROM leave_requests l
            WHERE l.tenant_id = $1 AND l.student_id = $2
            ORDER BY l.date DESC
            "#,
        )
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows
        .into_iter()
        .map(|r| {
            json!({
                "id": r.id,
                "leave_type": r.leave_type,
                "subject": r.subject,
                "date": r.date,
                "reason": r.reason,
                "status": r.status,
                "created_at": r.created_at,
                "student_name": r.student_name,
            })
        })
        .collect();

    Ok(Json(json!({ "items": items, "role": membership.role })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/attendance/leave/{id}/resolve  (teacher / admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct ResolveBody {
    status: String,
}

pub async fn leave_resolve(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<ResolveBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !is_staff(&membership.role) {
        return Err(ApiError::Forbidden);
    }
    if !matches!(body.status.as_str(), "approved" | "rejected") {
        return Err(ApiError::validation("status must be approved or rejected"));
    }

    let row = sqlx::query(
        r#"
        UPDATE leave_requests
        SET status = $2, approved_by = $3, approved_at = NOW()
        WHERE id = $1 AND tenant_id = $4 AND status = 'pending'
        RETURNING id, student_id, subject, date
        "#,
    )
    .bind(id)
    .bind(&body.status)
    .bind(user.id)
    .bind(membership.tenant_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::Conflict("leave request not found or already resolved".into()))?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        &format!("leave.{}", body.status),
        &id.to_string(),
        json!({ "subject": row.get::<String, _>("subject"), "date": row.get::<NaiveDate, _>("date") }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "status": body.status })))
}
