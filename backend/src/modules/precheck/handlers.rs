//! Exam pre-start check: everything a student needs *before* pressing
//! "Start exam" — instructions, question mix, attempts left, server clock —
//! plus a machine-readable `blocked_reason` when starting is not possible.
//!
//! Trust rules:
//!   * student-only (staff get 403 — teachers preview through the studio);
//!   * audience matching reuses the exams module's cohort/group rules;
//!   * the phase comes from the SERVER clock, never the browser.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::state::AppState;

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

/// Cohort matching — whitespace-trimmed, case-insensitive, exactly like
/// `matches_eligibility` in the exams module.
fn matches_eligibility(
    course: &str,
    class_level: &str,
    section: &str,
    m_course: Option<&str>,
    m_class: Option<&str>,
    m_section: Option<&str>,
) -> bool {
    let eq = |a: &str, b: Option<&str>| {
        b.map(|v| v.trim().eq_ignore_ascii_case(a.trim()))
            .unwrap_or(false)
    };
    eq(course, m_course)
        && eq(class_level, m_class)
        && (section.eq_ignore_ascii_case("all") || eq(section, m_section))
}

pub async fn precheck(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = sqlx::query(
        r#"
        SELECT id, tenant_id, title, subject, exam_type, instructions,
               duration_minutes, total_marks, passing_marks, attempts_allowed,
               negative_marking, shuffle_questions, autosave,
               show_result_immediately, late_entry_allowed,
               start_at, end_at, status, group_id,
               course, class_level, section
        FROM exams WHERE id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("exam"))?;

    let tenant: Uuid = exam.get("tenant_id");

    // Students only, and only inside their own college.
    let membership = sqlx::query(
        r#"
        SELECT requested_course, requested_class, requested_section
        FROM college_memberships
        WHERE user_id = $1 AND tenant_id = $2
          AND role = 'student' AND status = 'approved'
        "#,
    )
    .bind(user.id)
    .bind(tenant)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    let Some(m) = membership else {
        return Err(ApiError::Forbidden);
    };
    let m_course: Option<String> = m.get("requested_course");
    let m_class: Option<String> = m.get("requested_class");
    let m_section: Option<String> = m.get("requested_section");

    // --- audience ---------------------------------------------------------
    let group_id: Option<Uuid> = exam.get("group_id");
    let eligible = if let Some(gid) = group_id {
        sqlx::query(
            r#"
            SELECT EXISTS(
                       SELECT 1 FROM enrollments en
                       WHERE en.group_id = $1 AND en.user_id = $2 AND en.status = 'active'
                   )
                OR EXISTS(
                       SELECT 1 FROM college_memberships gm
                       WHERE gm.group_id = $1 AND gm.user_id = $2
                         AND gm.role = 'student' AND gm.status = 'approved'
                   )
            "#,
        )
        .bind(gid)
        .bind(user.id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?
        .get::<bool, _>(0)
    } else {
        matches_eligibility(
            &exam.get::<String, _>("course"),
            &exam.get::<String, _>("class_level"),
            &exam.get::<String, _>("section"),
            m_course.as_deref(),
            m_class.as_deref(),
            m_section.as_deref(),
        )
    };

    // --- attempts ---------------------------------------------------------
    let attempts: (i32, i32, Option<Uuid>, bool) = sqlx::query_as(
        r#"
        SELECT COUNT(*)::int AS used,
               COUNT(*) FILTER (
                   WHERE status IN ('submitted', 'evaluated', 'expired')
                      OR (status = 'in_progress' AND deadline_at <= NOW())
               )::int AS consumed,
               (SELECT id FROM exam_attempts
                 WHERE exam_id = $1 AND student_id = $2
                   AND status = 'in_progress' AND deadline_at > NOW()
                 ORDER BY started_at DESC NULLS LAST
                 LIMIT 1) AS active_id,
               COALESCE(BOOL_OR(status = 'in_progress' AND deadline_at > NOW()), FALSE) AS has_active
        FROM exam_attempts
        WHERE exam_id = $1 AND student_id = $2
        "#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let attempts_allowed: i32 = exam.get("attempts_allowed");
    let consumed = attempts.1;
    let attempts_left = (attempts_allowed - consumed).max(0);
    let active_attempt = attempts.2;
    let has_in_progress = attempts.3;

    // --- question mix -----------------------------------------------------
    let q_rows = sqlx::query(
        "SELECT qtype, COUNT(*)::int AS n FROM exam_questions WHERE exam_id = $1 GROUP BY qtype",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;
    let mut questions_by_type = serde_json::Map::new();
    let mut questions_count = 0i32;
    for r in q_rows {
        let n: i32 = r.get("n");
        questions_count += n;
        questions_by_type.insert(r.get::<String, _>("qtype"), json!(n));
    }

    // --- phase & blocking (server clock) ----------------------------------
    let now = Utc::now();
    let start_at: DateTime<Utc> = exam.get("start_at");
    let end_at: DateTime<Utc> = exam.get("end_at");
    let status: String = exam.get("status");
    let phase = if now < start_at {
        "scheduled"
    } else if now <= end_at {
        "open"
    } else {
        "closed"
    };

    let blocked_reason = if status != "published" {
        Some("This paper has not been published yet.".to_string())
    } else if !eligible {
        Some("This paper is not scheduled for your class.".to_string())
    } else if has_in_progress {
        None // resume path, not a block
    } else if attempts_left <= 0 {
        Some(format!(
            "You have used all {attempts_allowed} attempt(s) for this paper."
        ))
    } else if phase == "scheduled" {
        Some(format!(
            "This paper opens at {}.",
            start_at.format("%d %b %Y, %H:%M UTC")
        ))
    } else if phase == "closed" {
        Some("The exam window has closed.".to_string())
    } else {
        None
    };

    let can_start = blocked_reason.is_none() && !has_in_progress && eligible;

    Ok(Json(json!({
        "exam": {
            "id": exam.get::<Uuid, _>("id"),
            "title": exam.get::<String, _>("title"),
            "subject": exam.get::<String, _>("subject"),
            "exam_type": exam.get::<String, _>("exam_type"),
            "instructions": exam.get::<Option<String>, _>("instructions"),
            "duration_minutes": exam.get::<i32, _>("duration_minutes"),
            "total_marks": exam.get::<f64, _>("total_marks"),
            "passing_marks": exam.get::<f64, _>("passing_marks"),
            "attempts_allowed": attempts_allowed,
            "negative_marking": exam.get::<bool, _>("negative_marking"),
            "shuffle_questions": exam.get::<bool, _>("shuffle_questions"),
            "autosave": exam.get::<bool, _>("autosave"),
            "show_result_immediately": exam.get::<bool, _>("show_result_immediately"),
            "late_entry_allowed": exam.get::<bool, _>("late_entry_allowed"),
            "course": exam.get::<String, _>("course"),
            "class_level": exam.get::<String, _>("class_level"),
            "section": exam.get::<String, _>("section"),
            "start_at": start_at,
            "end_at": end_at,
        },
        "server_now": now,
        "phase": phase,
        "eligible": eligible,
        "attempts_used": attempts.0,
        "attempts_left": attempts_left,
        "has_in_progress": has_in_progress,
        "in_progress_attempt_id": active_attempt,
        "questions_count": questions_count,
        "questions_by_type": Value::Object(questions_by_type),
        "blocked_reason": blocked_reason,
        "can_start": can_start,
    })))
}
