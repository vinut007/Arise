//! Weekly timetable: students see their own cohort's week (never another
//! section's), teachers and admins manage slots. Overlapping periods for the
//! same cohort are rejected at write time (409), mirroring the exam
//! scheduling guard.

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{FromRow, Row};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

/// Strongest approved membership (admin > teacher > student) — the tenant we
/// act in for this request.
fn primary_membership(user: &AuthUser) -> Option<&Membership> {
    ["college_admin", "teacher", "student"].iter().find_map(|role| {
        user.memberships
            .iter()
            .find(|m| m.status == "approved" && m.role == *role)
    })
}

async fn audit(
    pool: &sqlx::PgPool,
    tenant: Uuid,
    actor: Uuid,
    action: &str,
    entity_id: &str,
    detail: Value,
) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'timetable', $4, $5)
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

#[derive(Debug, FromRow, Serialize)]
struct SlotRow {
    id: Uuid,
    group_id: Option<Uuid>,
    course: String,
    class_level: String,
    section: String,
    day_of_week: i16,
    start_time: NaiveTime,
    end_time: NaiveTime,
    subject: String,
    teacher_name: Option<String>,
    room: Option<String>,
    created_by: Option<Uuid>,
    #[serde(skip)]
    tenant_id: Uuid,
}

#[derive(Debug, FromRow, Serialize)]
struct NextExam {
    id: Uuid,
    title: String,
    subject: String,
    exam_type: String,
    start_at: chrono::DateTime<Utc>,
    end_at: chrono::DateTime<Utc>,
    duration_minutes: i32,
    total_marks: f64,
    questions_count: i32,
    in_progress_attempt_id: Option<Uuid>,
}

#[derive(Debug, Deserialize)]
pub struct SlotPayload {
    #[serde(default)]
    group_id: Option<Uuid>,
    #[serde(default)]
    course: Option<String>,
    #[serde(default)]
    class_level: Option<String>,
    #[serde(default)]
    section: Option<String>,
    #[serde(default)]
    day_of_week: Option<i16>,
    #[serde(default)]
    start_time: Option<String>,
    #[serde(default)]
    end_time: Option<String>,
    #[serde(default)]
    subject: Option<String>,
    #[serde(default)]
    teacher_name: Option<String>,
    #[serde(default)]
    room: Option<String>,
}

fn parse_time(raw: Option<&str>, what: &str) -> Result<NaiveTime, ApiError> {
    let s = raw.unwrap_or("").trim();
    NaiveTime::parse_from_str(s, "%H:%M")
        .or_else(|_| NaiveTime::parse_from_str(s, "%H:%M:%S"))
        .map_err(|_| ApiError::validation(format!("{what} must be HH:MM")))
}

fn req(raw: Option<String>, what: &str) -> Result<String, ApiError> {
    let s = raw.unwrap_or_default().trim().to_string();
    if s.is_empty() {
        return Err(ApiError::validation(format!("{what} is required")));
    }
    Ok(s)
}

/// The cohort must exist in this college (real roster) — same principle as
/// exam targeting: no free-text cohorts that reach nobody.
async fn cohort_exists(
    pool: &sqlx::PgPool,
    tenant: Uuid,
    course: &str,
    class_level: &str,
    section: &str,
) -> Result<bool, ApiError> {
    let ok: bool = sqlx::query_scalar(
        r#"
        SELECT EXISTS(
                   SELECT 1 FROM college_memberships
                   WHERE tenant_id = $1 AND status = 'approved'
                     AND lower(trim(COALESCE(requested_course, ''))) = lower(trim($2))
                     AND lower(trim(COALESCE(requested_class, '')))  = lower(trim($3))
                     AND (lower(trim($4)) = 'all'
                          OR lower(trim(COALESCE(requested_section, ''))) = lower(trim($4)))
               )
            OR EXISTS(
                   SELECT 1 FROM class_groups
                   WHERE tenant_id = $1
                     AND lower(trim(COALESCE(course, '')))     = lower(trim($2))
                     AND lower(trim(COALESCE(class_level, ''))) = lower(trim($3))
                     AND (lower(trim($4)) = 'all'
                          OR lower(trim(COALESCE(section, ''))) = lower(trim($4)))
               )
        "#,
    )
    .bind(tenant)
    .bind(course)
    .bind(class_level)
    .bind(section)
    .fetch_one(pool)
    .await
    .map_err(app_error)?;
    Ok(ok)
}

async fn find_conflict(
    pool: &sqlx::PgPool,
    tenant: Uuid,
    day: i16,
    start: NaiveTime,
    end: NaiveTime,
    course: &str,
    class_level: &str,
    section: &str,
    exclude: Option<Uuid>,
) -> Result<Option<String>, ApiError> {
    let row: Option<(String,)> = sqlx::query_as(
        r#"
        SELECT subject FROM timetable_slots
        WHERE tenant_id = $1
          AND day_of_week = $2
          AND start_time < $4
          AND end_time   > $3
          AND lower(trim(course))      = lower(trim($5))
          AND lower(trim(class_level)) = lower(trim($6))
          AND (lower(trim(section)) = lower(trim($7))
               OR section = 'all' OR lower(trim($7)) = 'all')
          AND ($8::uuid IS NULL OR id <> $8)
        LIMIT 1
        "#,
    )
    .bind(tenant)
    .bind(day)
    .bind(start)
    .bind(end)
    .bind(course)
    .bind(class_level)
    .bind(section)
    .bind(exclude)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?;
    Ok(row.map(|(subject,)| subject))
}

// ---------------------------------------------------------------------------
// GET /api/v1/timetable
// ---------------------------------------------------------------------------

pub async fn list_slots(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let Some(m) = primary_membership(&user) else {
        return Ok(Json(json!({
            "slots": [], "next_exams": [], "can_manage": false, "server_now": Utc::now(),
        })));
    };
    let tenant = m.tenant_id;
    let is_staff = m.role == "teacher" || m.role == "college_admin";
    let now = Utc::now();

    // The student's cohort (Membership carries only role/status).
    let cohort: (Option<String>, Option<String>, Option<String>) = sqlx::query_as(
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
    .map_err(app_error)?
    .unwrap_or_default();
    let c_course = cohort.0.as_deref().unwrap_or("");
    let c_class = cohort.1.as_deref().unwrap_or("");
    let c_section = cohort.2.as_deref().unwrap_or("");

    let slots = if m.role == "student" {
        sqlx::query_as::<_, SlotRow>(
            r#"
            SELECT * FROM timetable_slots
            WHERE tenant_id = $1
              AND (
                -- cohort slots
                (
                  group_id IS NULL
                  AND lower(trim(COALESCE(course, '')))      = lower(trim($2))
                  AND lower(trim(COALESCE(class_level, '')))  = lower(trim($3))
                  AND (lower(trim($4)) = 'all'
                       OR lower(trim(COALESCE(section, '')))  = lower(trim($4)))
                )
                -- slots for groups I belong to
                OR (
                  group_id IS NOT NULL
                  AND (
                    EXISTS (
                      SELECT 1 FROM enrollments en
                      WHERE en.group_id = timetable_slots.group_id
                        AND en.user_id = $5 AND en.status = 'active'
                    )
                    OR EXISTS (
                      SELECT 1 FROM college_memberships gm
                      WHERE gm.group_id = timetable_slots.group_id
                        AND gm.user_id = $5
                        AND gm.role = 'student' AND gm.status = 'approved'
                    )
                  )
                )
              )
            ORDER BY day_of_week, start_time
            "#,
        )
        .bind(tenant)
        .bind(c_course)
        .bind(c_class)
        .bind(c_section)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, SlotRow>(
            "SELECT * FROM timetable_slots WHERE tenant_id = $1 ORDER BY day_of_week, start_time",
        )
        .bind(tenant)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    // --- next exams (14-day countdown) ------------------------------------
    let exam_rows = if m.role == "student" {
        sqlx::query(
            r#"
            SELECT e.id, e.title, e.subject, e.exam_type, e.start_at, e.end_at,
                   e.duration_minutes, e.total_marks,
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
              AND e.start_at >= $3 AND e.start_at <= $4
              AND (
                (e.group_id IS NULL
                 AND lower(trim(COALESCE(e.course, '')))      = lower(trim($5))
                 AND lower(trim(COALESCE(e.class_level, '')))  = lower(trim($6))
                 AND (lower(trim(e.section)) = 'all'
                      OR lower(trim(COALESCE(e.section, '')))  = lower(trim($7))))
                OR (e.group_id IS NOT NULL AND (
                      EXISTS (SELECT 1 FROM enrollments en
                              WHERE en.group_id = e.group_id AND en.user_id = $2
                                AND en.status = 'active')
                      OR EXISTS (SELECT 1 FROM college_memberships gm
                                 WHERE gm.group_id = e.group_id AND gm.user_id = $2
                                   AND gm.role = 'student' AND gm.status = 'approved')))
              )
            ORDER BY e.start_at
            LIMIT 5
            "#,
        )
        .bind(tenant)
        .bind(user.id)
        .bind(now)
        .bind(now + chrono::Duration::days(14))
        .bind(c_course)
        .bind(c_class)
        .bind(c_section)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query(
            r#"
            SELECT e.id, e.title, e.subject, e.exam_type, e.start_at, e.end_at,
                   e.duration_minutes, e.total_marks,
                   (SELECT COUNT(*) FROM exam_questions q
                     WHERE q.exam_id = e.id)::int AS questions_count,
                   NULL::uuid AS in_progress_attempt_id
            FROM exams e
            WHERE e.tenant_id = $1
              AND e.status = 'published'
              AND e.start_at >= $2 AND e.start_at <= $3
            ORDER BY e.start_at
            LIMIT 5
            "#,
        )
        .bind(tenant)
        .bind(now)
        .bind(now + chrono::Duration::days(14))
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let next_exams: Vec<NextExam> = exam_rows
        .iter()
        .map(|r| NextExam {
            id: r.get("id"),
            title: r.get("title"),
            subject: r.get("subject"),
            exam_type: r.get("exam_type"),
            start_at: r.get("start_at"),
            end_at: r.get("end_at"),
            duration_minutes: r.get("duration_minutes"),
            total_marks: r.get("total_marks"),
            questions_count: r.get("questions_count"),
            in_progress_attempt_id: r.get("in_progress_attempt_id"),
        })
        .collect();

    Ok(Json(json!({
        "slots": slots,
        "next_exams": next_exams,
        "can_manage": is_staff,
        "server_now": now,
    })))
}

// ---------------------------------------------------------------------------
// GET /{id}
// ---------------------------------------------------------------------------

pub async fn get_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let slot = sqlx::query_as::<_, SlotRow>("SELECT * FROM timetable_slots WHERE id = $1")
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(app_error)?
        .ok_or_else(|| ApiError::not_found("slot"))?;
    if !user.is_admin_of(slot.tenant_id)
        && !user.has_role(slot.tenant_id, &["teacher", "student"])
    {
        return Err(ApiError::Forbidden);
    }
    Ok(Json(json!({ "slot": slot })))
}

// ---------------------------------------------------------------------------
// POST /  ·  PUT /{id}  ·  DELETE /{id}
// ---------------------------------------------------------------------------

async fn resolve_target(
    state: &AppState,
    user: &AuthUser,
    payload: &SlotPayload,
    exclude: Option<Uuid>,
) -> Result<(Uuid, String, String, String, i16, NaiveTime, NaiveTime, String), ApiError> {
    let m = primary_membership(user).ok_or(ApiError::Forbidden)?;
    if !(m.role == "teacher" || m.role == "college_admin") {
        return Err(ApiError::Forbidden);
    }
    let tenant = m.tenant_id;

    let mut course = req(payload.course.clone(), "course")?;
    let mut class_level = req(payload.class_level.clone(), "class")?;
    let mut section = payload
        .section
        .clone()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "All".to_string());

    if let Some(gid) = payload.group_id {
        let g: (Uuid, Uuid, String, String, String) = sqlx::query_as(
            "SELECT id, tenant_id, COALESCE(course,''), COALESCE(class_level,''), COALESCE(section,'All') FROM class_groups WHERE id = $1",
        )
        .bind(gid)
        .fetch_optional(&state.pool)
        .await
        .map_err(app_error)?
        .ok_or_else(|| ApiError::not_found("class group"))?;
        if g.1 != tenant {
            return Err(ApiError::Forbidden);
        }
        course = g.2;
        class_level = g.3;
        section = g.4;
    }

    let day = payload.day_of_week.ok_or_else(|| ApiError::validation("day_of_week is required"))?;
    if !(1..=5).contains(&day) {
        return Err(ApiError::validation("day_of_week must be 1 (Mon) to 5 (Fri)"));
    }
    let start = parse_time(payload.start_time.as_deref(), "start_time")?;
    let end = parse_time(payload.end_time.as_deref(), "end_time")?;
    if end <= start {
        return Err(ApiError::validation("end_time must be after start_time"));
    }
    let subject = req(payload.subject.clone(), "subject")?;

    if !cohort_exists(&state.pool, tenant, &course, &class_level, &section).await? {
        return Err(ApiError::validation(
            "no students match this course / class / section in this college",
        ));
    }
    if let Some(conflict) =
        find_conflict(&state.pool, tenant, day, start, end, &course, &class_level, &section, exclude)
            .await?
    {
        return Err(ApiError::Conflict(format!(
            "scheduling conflict: \"{conflict}\" already occupies this cohort in that slot"
        )));
    }

    Ok((tenant, course, class_level, section, day, start, end, subject))
}

pub async fn create_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<SlotPayload>,
) -> Result<Json<Value>, ApiError> {
    let (tenant, course, class_level, section, day, start, end, subject) =
        resolve_target(&state, &user, &payload, None).await?;

    let id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO timetable_slots
            (tenant_id, group_id, course, class_level, section, day_of_week,
             start_time, end_time, subject, teacher_name, room, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        RETURNING id
        "#,
    )
    .bind(tenant)
    .bind(payload.group_id)
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(day)
    .bind(start)
    .bind(end)
    .bind(&subject)
    .bind(payload.teacher_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(payload.room.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        tenant,
        user.id,
        "timetable.created",
        &id.to_string(),
        json!({ "subject": subject, "day_of_week": day, "start": start.to_string(), "end": end.to_string() }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "id": id })))
}

async fn load_slot(
    pool: &sqlx::PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<SlotRow, ApiError> {
    let slot = sqlx::query_as::<_, SlotRow>("SELECT * FROM timetable_slots WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(app_error)?
        .ok_or_else(|| ApiError::not_found("slot"))?;
    // Teachers edit their own periods; college admins edit any in their college.
    let owner = slot.created_by == Some(user.id);
    if !user.is_admin_of(slot.tenant_id) && !owner {
        return Err(ApiError::Forbidden);
    }
    Ok(slot)
}

pub async fn update_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<SlotPayload>,
) -> Result<Json<Value>, ApiError> {
    let existing = load_slot(&state.pool, &user, id).await?;

    // When the cohort/slot moves, re-validate as a fresh slot (excluding self).
    let mut merged = SlotPayload {
        group_id: payload.group_id.or(existing.group_id),
        course: payload.course.or_else(|| Some(existing.course.clone())),
        class_level: payload.class_level.or_else(|| Some(existing.class_level.clone())),
        section: payload.section.or_else(|| Some(existing.section.clone())),
        day_of_week: payload.day_of_week.or(Some(existing.day_of_week)),
        start_time: payload
            .start_time
            .clone()
            .or_else(|| Some(existing.start_time.format("%H:%M").to_string())),
        end_time: payload
            .end_time
            .clone()
            .or_else(|| Some(existing.end_time.format("%H:%M").to_string())),
        subject: payload.subject.clone().or_else(|| Some(existing.subject.clone())),
        teacher_name: payload.teacher_name.clone().or(Some(existing.teacher_name.clone().unwrap_or_default())),
        room: payload.room.clone().or(Some(existing.room.clone().unwrap_or_default())),
    };
    if merged.group_id.is_some() && payload.group_id.is_none() {
        merged.group_id = existing.group_id;
    }

    let (tenant, course, class_level, section, day, start, end, subject) =
        resolve_target(&state, &user, &merged, Some(id)).await?;

    sqlx::query(
        r#"
        UPDATE timetable_slots
        SET group_id = $2, course = $3, class_level = $4, section = $5,
            day_of_week = $6, start_time = $7, end_time = $8, subject = $9,
            teacher_name = $10, room = $11
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(merged.group_id)
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(day)
    .bind(start)
    .bind(end)
    .bind(&subject)
    .bind(
        merged
            .teacher_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty()),
    )
    .bind(merged.room.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        tenant,
        user.id,
        "timetable.updated",
        &id.to_string(),
        json!({ "subject": subject, "day_of_week": day }),
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

pub async fn delete_slot(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let existing = load_slot(&state.pool, &user, id).await?;
    sqlx::query("DELETE FROM timetable_slots WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(app_error)?;
    audit(
        &state.pool,
        existing.tenant_id,
        user.id,
        "timetable.deleted",
        &id.to_string(),
        json!({ "subject": existing.subject }),
    )
    .await;
    Ok(Json(json!({ "ok": true })))
}
