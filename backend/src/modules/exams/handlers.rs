//! Examination engine: Teacher Studio, Student Exam Portal and the
//! evaluation/control centre.
//!
//! Trust boundaries enforced here:
//!   * every query is tenant-scoped
//!   * the student payload never contains correct answers, rubrics or keys
//!   * timers are server-owned (`deadline_at`) — the browser clock is display
//!     only; autosave/submit are rejected after the deadline
//!   * submissions are idempotent
//!   * question/option order is fixed per attempt, and grading maps by option
//!     ID so shuffling can never change correctness

use std::collections::{HashMap, HashSet};

use axum::{
    extract::{Path, State},
    Json,
};
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use rand::seq::SliceRandom;
use rand::{rngs::StdRng, SeedableRng};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use sqlx::{FromRow, PgPool, Row};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

fn primary_membership(user: &AuthUser) -> Option<&Membership> {
    ["college_admin", "teacher", "student"].iter().find_map(|role| {
        user.memberships
            .iter()
            .find(|m| m.status == "approved" && m.role == *role)
    })
}

fn staff_membership(user: &AuthUser) -> Option<&Membership> {
    ["college_admin", "teacher"].iter().find_map(|role| {
        user.memberships
            .iter()
            .find(|m| m.status == "approved" && m.role == *role)
    })
}

fn can_manage(user: &AuthUser, tenant: Uuid) -> bool {
    user.is_admin_of(tenant) || user.has_role(tenant, &["teacher"])
}

fn app_error(err: sqlx::Error) -> ApiError {
    ApiError::Internal(err.into())
}

async fn audit(
    pool: &PgPool,
    tenant: Uuid,
    actor: Uuid,
    action: &str,
    entity_id: &str,
    detail: Value,
) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'exam', $4, $5)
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
struct ExamRow {
    id: Uuid,
    tenant_id: Uuid,
    created_by: Option<Uuid>,
    title: String,
    subject: String,
    course: String,
    class_level: String,
    section: String,
    group_id: Option<Uuid>,
    academic_year: Option<String>,
    exam_type: String,
    instructions: Option<String>,
    duration_minutes: i32,
    total_marks: f64,
    passing_marks: f64,
    attempts_allowed: i32,
    negative_marking: bool,
    shuffle_questions: bool,
    shuffle_options: bool,
    show_one_question_at_a_time: bool,
    allow_previous_navigation: bool,
    autosave: bool,
    show_result_immediately: bool,
    show_correct_answers: bool,
    late_entry_allowed: bool,
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    status: String,
    published_at: Option<DateTime<Utc>>,
    closed_at: Option<DateTime<Utc>>,
    results_published_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

impl ExamRow {
    fn public_json(&self) -> Value {
        json!({
            "id": self.id,
            "title": self.title,
            "subject": self.subject,
            "course": self.course,
            "class": self.class_level,
            "section": self.section,
            "group_id": self.group_id,
            "academic_year": self.academic_year,
            "exam_type": self.exam_type,
            "instructions": self.instructions,
            "duration_minutes": self.duration_minutes,
            "total_marks": self.total_marks,
            "passing_marks": self.passing_marks,
            "attempts_allowed": self.attempts_allowed,
            "negative_marking": self.negative_marking,
            "shuffle_questions": self.shuffle_questions,
            "shuffle_options": self.shuffle_options,
            "show_one_question_at_a_time": self.show_one_question_at_a_time,
            "allow_previous_navigation": self.allow_previous_navigation,
            "autosave": self.autosave,
            "show_result_immediately": self.show_result_immediately,
            "show_correct_answers": self.show_correct_answers,
            "late_entry_allowed": self.late_entry_allowed,
            "start_at": self.start_at,
            "end_at": self.end_at,
            "status": self.status,
            "published_at": self.published_at,
            "results_published_at": self.results_published_at,
            "created_at": self.created_at,
        })
    }
}

#[derive(Debug, FromRow)]
struct QuestionRow {
    id: Uuid,
    exam_id: Uuid,
    position: i32,
    section_title: String,
    qtype: String,
    prompt: String,
    marks: f64,
    negative_marks: f64,
    difficulty: String,
    topic: Option<String>,
    explanation: Option<String>,
    config: Value,
}

impl QuestionRow {
    fn teacher_json(&self) -> Value {
        json!({
            "id": self.id,
            "position": self.position,
            "section_title": self.section_title,
            "qtype": self.qtype,
            "prompt": self.prompt,
            "marks": self.marks,
            "negative_marks": self.negative_marks,
            "difficulty": self.difficulty,
            "topic": self.topic,
            "explanation": self.explanation,
            "config": self.config,
        })
    }
}

#[derive(Debug, FromRow)]
struct AttemptRow {
    id: Uuid,
    exam_id: Uuid,
    tenant_id: Uuid,
    student_id: Uuid,
    status: String,
    question_order: Value,
    option_order: Value,
    started_at: DateTime<Utc>,
    deadline_at: DateTime<Utc>,
    submitted_at: Option<DateTime<Utc>>,
    auto_submitted: bool,
    score: Option<f64>,
    max_marks: f64,
    manual_pending: i32,
    graded_at: Option<DateTime<Utc>>,
}

#[derive(Debug, FromRow)]
struct AnswerRow {
    question_id: Uuid,
    answer: Option<Value>,
    flagged: bool,
    awarded_marks: Option<f64>,
    feedback: Option<String>,
    saved_at: DateTime<Utc>,
}

#[derive(Debug, FromRow)]
struct StudentMembership {
    tenant_id: Uuid,
    requested_course: Option<String>,
    requested_class: Option<String>,
    requested_section: Option<String>,
}

async fn load_exam(pool: &PgPool, id: Uuid) -> Result<ExamRow, ApiError> {
    sqlx::query_as::<_, ExamRow>("SELECT * FROM exams WHERE id = $1")
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(app_error)?
        .ok_or_else(|| ApiError::not_found("exam"))
}

async fn staff_exam(pool: &PgPool, user: &AuthUser, id: Uuid) -> Result<ExamRow, ApiError> {
    let exam = load_exam(pool, id).await?;
    if !can_manage(user, exam.tenant_id) {
        return Err(ApiError::Forbidden);
    }
    Ok(exam)
}

fn matches_eligibility(
    exam: &ExamRow,
    course: Option<&str>,
    class_level: Option<&str>,
    section: Option<&str>,
) -> bool {
    let eq = |a: &str, b: Option<&str>| {
        b.map(|v| v.trim().eq_ignore_ascii_case(a.trim()))
            .unwrap_or(false)
    };
    eq(&exam.course, course)
        && eq(&exam.class_level, class_level)
        && (exam.section.eq_ignore_ascii_case("all") || eq(&exam.section, section))
}

/// Teachers may manage the papers they created; college admins may manage
/// every paper in their college. Everyone else is rejected.
fn can_manage_exam(user: &AuthUser, exam: &ExamRow) -> bool {
    user.is_admin_of(exam.tenant_id)
        || (user.has_role(exam.tenant_id, &["teacher"]) && exam.created_by == Some(user.id))
}

async fn staff_manage_exam(
    pool: &PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<ExamRow, ApiError> {
    let exam = load_exam(pool, id).await?;
    if !can_manage_exam(user, &exam) {
        return Err(ApiError::Forbidden);
    }
    Ok(exam)
}

/// Resolve the audience for a create/update payload. A group-scoped exam
/// inherits the group's cohort, which removes free-text mismatches between
/// what the teacher typed and what students are registered under.
async fn resolve_exam_cohort(
    pool: &PgPool,
    user: &AuthUser,
    tenant: Uuid,
    payload: &ExamPayload,
) -> Result<(String, String, String, Option<Uuid>), ApiError> {
    if let Some(group_id) = payload.group_id {
        let row: Option<(Uuid, Uuid, String, String, String)> = sqlx::query_as(
            r#"
            SELECT id, tenant_id, course, class_level, section
            FROM class_groups WHERE id = $1
            "#,
        )
        .bind(group_id)
        .fetch_optional(pool)
        .await
        .map_err(app_error)?;
        let (_, g_tenant, course, class_level, section) =
            row.ok_or_else(|| ApiError::not_found("class group"))?;
        if g_tenant != tenant {
            return Err(ApiError::Forbidden);
        }
        if !user.is_admin_of(tenant) {
            let owns: bool = sqlx::query_scalar(
                "SELECT EXISTS(SELECT 1 FROM class_groups WHERE id = $1 AND teacher_id = $2)",
            )
            .bind(group_id)
            .bind(user.id)
            .fetch_one(pool)
            .await
            .map_err(app_error)?;
            if !owns {
                return Err(ApiError::Forbidden);
            }
        }
        return Ok((course, class_level, section, Some(group_id)));
    }

    let course = payload.course.trim().to_string();
    let class_level = payload.class_level.trim().to_string();
    let mut section = payload.section.as_deref().unwrap_or("All").trim().to_string();
    if course.is_empty() || class_level.is_empty() {
        return Err(ApiError::validation("course and class are required"));
    }
    if section.is_empty() {
        section = "All".into();
    }
    Ok((course, class_level, section, None))
}

/// Effective course/class/section for an exam (group values when scoped).
async fn effective_cohort(
    pool: &PgPool,
    exam: &ExamRow,
) -> Result<(String, String, String), ApiError> {
    if let Some(group_id) = exam.group_id {
        let row: Option<(String, String, String)> = sqlx::query_as(
            "SELECT course, class_level, section FROM class_groups WHERE id = $1",
        )
        .bind(group_id)
        .fetch_optional(pool)
        .await
        .map_err(app_error)?;
        if let Some((course, class_level, section)) = row {
            return Ok((course, class_level, section));
        }
    }
    Ok((
        exam.course.clone(),
        exam.class_level.clone(),
        exam.section.clone(),
    ))
}

/// Number of approved students this exam will actually reach.
async fn eligible_student_count(pool: &PgPool, exam: &ExamRow) -> Result<i64, ApiError> {
    let count = if let Some(group_id) = exam.group_id {
        sqlx::query_scalar(
            r#"
            SELECT COUNT(DISTINCT m.user_id)::bigint
            FROM college_memberships m
            WHERE m.tenant_id = $1 AND m.role = 'student' AND m.status = 'approved'
              AND (
                m.group_id = $2
                OR EXISTS (SELECT 1 FROM enrollments en
                           WHERE en.group_id = $2 AND en.user_id = m.user_id
                             AND en.status = 'active')
              )
            "#,
        )
        .bind(exam.tenant_id)
        .bind(group_id)
        .fetch_one(pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_scalar(
            r#"
            SELECT COUNT(*)::bigint
            FROM college_memberships
            WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
              AND lower(trim(COALESCE(requested_course, ''))) = lower(trim($2))
              AND lower(trim(COALESCE(requested_class, ''))) = lower(trim($3))
              AND (lower(trim($4)) = 'all'
                   OR lower(trim(COALESCE(requested_section, ''))) = lower(trim($4)))
            "#,
        )
        .bind(exam.tenant_id)
        .bind(&exam.course)
        .bind(&exam.class_level)
        .bind(&exam.section)
        .fetch_one(pool)
        .await
        .map_err(app_error)?
    };
    Ok(count)
}

/// A student may open an exam when it is group-scoped and they are an active
/// member of that group, or when they match the paper's course/class/section.
async fn exam_accessible_to_student(
    pool: &PgPool,
    exam: &ExamRow,
    user_id: Uuid,
    membership: &StudentMembership,
) -> Result<bool, ApiError> {
    if let Some(group_id) = exam.group_id {
        let ok: bool = sqlx::query_scalar(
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
        .bind(group_id)
        .bind(user_id)
        .fetch_one(pool)
        .await
        .map_err(app_error)?;
        return Ok(ok);
    }
    Ok(matches_eligibility(
        exam,
        membership.requested_course.as_deref(),
        membership.requested_class.as_deref(),
        membership.requested_section.as_deref(),
    ))
}

/// Lazily finalise attempts whose server deadline has passed. Without this a
/// student whose network dropped at the deadline would be stuck "in progress"
/// forever and blocked from every later paper.
async fn expire_stale_attempts(pool: &PgPool, user_id: Uuid) -> Result<(), ApiError> {
    let stale: Vec<(Uuid,)> = sqlx::query_as(
        r#"
        SELECT id FROM exam_attempts
        WHERE student_id = $1 AND status = 'in_progress' AND deadline_at < NOW()
        "#,
    )
    .bind(user_id)
    .fetch_all(pool)
    .await
    .map_err(app_error)?;
    for (attempt_id,) in stale {
        finalize_attempt(pool, attempt_id, true).await?;
    }
    Ok(())
}

/// Reject publication when another published paper already occupies the same
/// cohort in an overlapping window (e.g. 09:00-09:30 vs 09:15-09:45).
async fn find_schedule_conflict(
    pool: &PgPool,
    exam: &ExamRow,
) -> Result<Option<(String, DateTime<Utc>, DateTime<Utc>)>, ApiError> {
    let (course, class_level, section) = effective_cohort(pool, exam).await?;
    let row: Option<(String, DateTime<Utc>, DateTime<Utc>)> = sqlx::query_as(
        r#"
        SELECT e.title, e.start_at, e.end_at
        FROM exams e
        LEFT JOIN class_groups g ON g.id = e.group_id
        WHERE e.tenant_id = $1
          AND e.id <> $2
          AND e.status = 'published'
          AND e.start_at < $4
          AND e.end_at > $3
          AND lower(trim(COALESCE(g.course, e.course))) = lower(trim($5))
          AND lower(trim(COALESCE(g.class_level, e.class_level))) = lower(trim($6))
          AND (
            lower(trim(COALESCE(g.section, e.section))) IN ('all', '')
            OR lower(trim($7)) IN ('all', '')
            OR lower(trim(COALESCE(g.section, e.section))) = lower(trim($7))
          )
        ORDER BY e.start_at
        LIMIT 1
        "#,
    )
    .bind(exam.tenant_id)
    .bind(exam.id)
    .bind(exam.start_at)
    .bind(exam.end_at)
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?;
    Ok(row)
}

async fn student_membership(
    pool: &PgPool,
    user_id: Uuid,
    tenant: Uuid,
) -> Result<StudentMembership, ApiError> {
    sqlx::query_as::<_, StudentMembership>(
        r#"
        SELECT tenant_id, requested_course, requested_class, requested_section
        FROM college_memberships
        WHERE user_id = $1 AND tenant_id = $2 AND role = 'student' AND status = 'approved'
        "#,
    )
    .bind(user_id)
    .bind(tenant)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?
    .ok_or(ApiError::Forbidden)
}

fn exam_visible_result(exam: &ExamRow, attempt: &AttemptRow) -> bool {
    let complete = attempt.status == "evaluated" || attempt.manual_pending == 0;
    (exam.results_published_at.is_some() || exam.show_result_immediately) && complete
}

// ---------------------------------------------------------------------------
// validation / normalisation
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct QuestionPayload {
    #[serde(default)]
    pub section_title: Option<String>,
    pub qtype: String,
    pub prompt: String,
    pub marks: f64,
    #[serde(default)]
    pub negative_marks: Option<f64>,
    #[serde(default)]
    pub difficulty: Option<String>,
    #[serde(default)]
    pub topic: Option<String>,
    #[serde(default)]
    pub explanation: Option<String>,
    #[serde(default)]
    pub config: Value,
}

#[derive(Debug, Deserialize)]
pub struct ExamPayload {
    pub title: String,
    pub subject: String,
    pub course: String,
    #[serde(rename = "class")]
    pub class_level: String,
    #[serde(default)]
    pub section: Option<String>,
    #[serde(default)]
    pub group_id: Option<Uuid>,
    #[serde(default)]
    pub academic_year: Option<String>,
    #[serde(default)]
    pub exam_type: Option<String>,
    #[serde(default)]
    pub instructions: Option<String>,
    pub duration_minutes: i32,
    #[serde(default)]
    pub passing_marks: Option<f64>,
    #[serde(default)]
    pub attempts_allowed: Option<i32>,
    #[serde(default)]
    pub negative_marking: Option<bool>,
    #[serde(default)]
    pub shuffle_questions: Option<bool>,
    #[serde(default)]
    pub shuffle_options: Option<bool>,
    #[serde(default)]
    pub show_one_question_at_a_time: Option<bool>,
    #[serde(default)]
    pub allow_previous_navigation: Option<bool>,
    #[serde(default)]
    pub autosave: Option<bool>,
    #[serde(default)]
    pub show_result_immediately: Option<bool>,
    #[serde(default)]
    pub show_correct_answers: Option<bool>,
    #[serde(default)]
    pub late_entry_allowed: Option<bool>,
    pub start_at: DateTime<Utc>,
    pub end_at: DateTime<Utc>,
    #[serde(default)]
    pub questions: Vec<QuestionPayload>,
}

struct NormalizedQuestion {
    section_title: String,
    qtype: String,
    prompt: String,
    marks: f64,
    negative_marks: f64,
    difficulty: String,
    topic: Option<String>,
    explanation: Option<String>,
    config: Value,
}

const AUTO_TYPES: &[&str] = &[
    "mcq",
    "multiple_select",
    "true_false",
    "fill_blank",
    "matching",
    "ordering",
    "numerical",
];
const MANUAL_TYPES: &[&str] = &["short_answer", "long_answer", "essay"];
const ALL_TYPES: &[&str] = &[
    "mcq",
    "multiple_select",
    "true_false",
    "fill_blank",
    "matching",
    "ordering",
    "numerical",
    "short_answer",
    "long_answer",
    "essay",
];

fn non_empty_str(v: &Value, key: &str, what: &str) -> Result<String, ApiError> {
    v.get(key)
        .and_then(|x| x.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .ok_or_else(|| ApiError::validation(format!("{what} is required")))
}

fn normalize_question(q: QuestionPayload) -> Result<NormalizedQuestion, ApiError> {
    let qtype = q.qtype.trim().to_ascii_lowercase();
    if !ALL_TYPES.contains(&qtype.as_str()) {
        return Err(ApiError::validation(format!(
            "unsupported question type: {qtype}"
        )));
    }
    let prompt = q.prompt.trim().to_string();
    if prompt.is_empty() {
        return Err(ApiError::validation("question text is required"));
    }
    if prompt.chars().count() > 20_000 {
        return Err(ApiError::validation("question text is too long"));
    }
    if !q.marks.is_finite() || q.marks <= 0.0 || q.marks > 1000.0 {
        return Err(ApiError::validation("question marks must be between 0 and 1000"));
    }
    let negative = q.negative_marks.unwrap_or(0.0).max(0.0);
    if negative > q.marks {
        return Err(ApiError::validation(
            "negative marks cannot exceed the question marks",
        ));
    }
    let difficulty = q.difficulty.unwrap_or_else(|| "medium".into());
    if !matches!(difficulty.as_str(), "easy" | "medium" | "hard") {
        return Err(ApiError::validation("invalid difficulty"));
    }
    let topic = q.topic.map(|t| t.trim().to_string()).filter(|t| !t.is_empty());
    let explanation = q
        .explanation
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty());
    let mut config = match q.config {
        Value::Object(map) => map,
        Value::Null => Map::new(),
        _ => return Err(ApiError::validation("question config must be an object")),
    };

    match qtype.as_str() {
        "mcq" | "multiple_select" => {
            let options = option_array(&config)?;
            let ids: Vec<String> = options
                .iter()
                .filter_map(|o| o.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect();
            if ids.len() != options.len() {
                return Err(ApiError::validation("every option needs an id"));
            }
            let unique: HashSet<&String> = ids.iter().collect();
            if unique.len() != ids.len() {
                return Err(ApiError::validation("option ids must be unique"));
            }
            let correct = correct_ids(&config)?;
            if correct.is_empty() {
                return Err(ApiError::validation("select at least one correct option"));
            }
            if qtype == "mcq" && correct.len() != 1 {
                return Err(ApiError::validation("single-choice questions need one answer"));
            }
            for id in &correct {
                if !ids.contains(id) {
                    return Err(ApiError::validation("correct option is not in the option list"));
                }
            }
            config.insert("options".into(), Value::Array(options));
            config.insert("correct".into(), json!(correct));
        }
        "true_false" => {
            let mut options = config
                .get("options")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_else(|| {
                    vec![
                        json!({"id": "A", "text": "True"}),
                        json!({"id": "B", "text": "False"}),
                    ]
                });
            if options.len() < 2 {
                return Err(ApiError::validation("true/false needs two options"));
            }
            if options.len() > 2 {
                options.truncate(2);
            }
            let correct = correct_ids(&config)?;
            if correct.len() != 1 || !matches!(correct[0].as_str(), "A" | "B") {
                return Err(ApiError::validation("true/false answer must be A or B"));
            }
            config.insert("options".into(), Value::Array(options));
            config.insert("correct".into(), json!(correct));
        }
        "fill_blank" => {
            let accepted = config
                .get("accepted")
                .or_else(|| config.get("accepted_answers"))
                .and_then(|v| v.as_array())
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                })
                .unwrap_or_default();
            if accepted.is_empty() {
                return Err(ApiError::validation(
                    "provide at least one accepted answer for fill-in-the-blank",
                ));
            }
            let case_sensitive = config
                .get("case_sensitive")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            config.insert("accepted".into(), json!(accepted));
            config.insert("case_sensitive".into(), json!(case_sensitive));
        }
        "numerical" => {
            let answer = config
                .get("answer")
                .and_then(|v| v.as_f64().or_else(|| v.as_str()?.parse::<f64>().ok()))
                .ok_or_else(|| ApiError::validation("numeric answer is required"))?;
            let tolerance = config
                .get("tolerance")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0)
                .abs();
            config.insert("answer".into(), json!(answer));
            config.insert("tolerance".into(), json!(tolerance));
        }
        "matching" => {
            let left = config
                .get("left")
                .or_else(|| config.get("left_items"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let right = config
                .get("right")
                .or_else(|| config.get("right_items"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let pairs = config
                .get("pairs")
                .or_else(|| config.get("correct_pairs"))
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if left.len() < 2 || right.len() < 2 || pairs.is_empty() {
                return Err(ApiError::validation(
                    "matching questions need two columns and at least one pair",
                ));
            }
            let left_ids: HashSet<String> = left
                .iter()
                .filter_map(|x| x.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect();
            let right_ids: HashSet<String> = right
                .iter()
                .filter_map(|x| x.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect();
            for pair in &pairs {
                let l = pair.get("left").and_then(|v| v.as_str()).unwrap_or("");
                let r = pair.get("right").and_then(|v| v.as_str()).unwrap_or("");
                if !left_ids.contains(l) || !right_ids.contains(r) {
                    return Err(ApiError::validation("matching pair references an unknown item"));
                }
            }
            config.insert("left".into(), Value::Array(left));
            config.insert("right".into(), Value::Array(right));
            config.insert("pairs".into(), Value::Array(pairs));
        }
        "ordering" => {
            let items = config
                .get("items")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let correct = config
                .get("correct")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            if items.len() < 2 || correct.len() != items.len() {
                return Err(ApiError::validation(
                    "ordering questions need items and a complete correct order",
                ));
            }
            let ids: HashSet<String> = items
                .iter()
                .filter_map(|x| x.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect();
            for id in &correct {
                if !id.as_str().map(|s| ids.contains(s)).unwrap_or(false) {
                    return Err(ApiError::validation("correct order references an unknown item"));
                }
            }
            config.insert("items".into(), Value::Array(items));
            config.insert("correct".into(), Value::Array(correct));
        }
        _ => {}
    }

    let section_title = q
        .section_title
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| {
            if MANUAL_TYPES.contains(&qtype.as_str()) {
                "Descriptive".into()
            } else {
                "Objective".into()
            }
        });

    Ok(NormalizedQuestion {
        section_title,
        qtype,
        prompt,
        marks: q.marks,
        negative_marks: negative,
        difficulty,
        topic,
        explanation,
        config: Value::Object(config),
    })
}

fn option_array(config: &Map<String, Value>) -> Result<Vec<Value>, ApiError> {
    let options = config
        .get("options")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    if options.len() < 2 || options.len() > 20 {
        return Err(ApiError::validation(
            "choice questions need between 2 and 20 options",
        ));
    }
    for o in &options {
        let text = o.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
        if text.is_empty() {
            return Err(ApiError::validation("option text cannot be empty"));
        }
    }
    Ok(options)
}

fn correct_ids(config: &Map<String, Value>) -> Result<Vec<String>, ApiError> {
    let arr = config
        .get("correct")
        .or_else(|| config.get("correct_answer"))
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let ids = arr
        .iter()
        .filter_map(|x| x.as_str().map(String::from))
        .collect::<Vec<_>>();
    Ok(ids)
}

fn validate_exam_payload(payload: &ExamPayload) -> Result<Vec<NormalizedQuestion>, ApiError> {
    if payload.title.trim().is_empty() {
        return Err(ApiError::validation("exam title is required"));
    }
    if payload.subject.trim().is_empty() {
        return Err(ApiError::validation("subject is required"));
    }
    if payload.group_id.is_none()
        && (payload.course.trim().is_empty() || payload.class_level.trim().is_empty())
    {
        return Err(ApiError::validation("course and class are required"));
    }
    if payload.duration_minutes < 1 || payload.duration_minutes > 600 {
        return Err(ApiError::validation("duration must be between 1 and 600 minutes"));
    }
    if payload.end_at <= payload.start_at {
        return Err(ApiError::validation("end time must be after start time"));
    }
    if payload.questions.len() > 500 {
        return Err(ApiError::validation("an exam can contain at most 500 questions"));
    }
    let mut questions = Vec::with_capacity(payload.questions.len());
    for q in &payload.questions {
        let normalized = normalize_question(QuestionPayload {
            section_title: q.section_title.clone(),
            qtype: q.qtype.clone(),
            prompt: q.prompt.clone(),
            marks: q.marks,
            negative_marks: q.negative_marks,
            difficulty: q.difficulty.clone(),
            topic: q.topic.clone(),
            explanation: q.explanation.clone(),
            config: q.config.clone(),
        })?;
        questions.push(normalized);
    }
    let total: f64 = questions.iter().map(|q| q.marks).sum();
    let passing = payload.passing_marks.unwrap_or((total * 0.4).round());
    if passing < 0.0 || passing > total {
        return Err(ApiError::validation("passing marks cannot exceed total marks"));
    }
    Ok(questions)
}

fn exam_type(payload: &ExamPayload) -> String {
    let t = payload
        .exam_type
        .as_deref()
        .unwrap_or("internal")
        .trim()
        .to_ascii_lowercase();
    if matches!(
        t.as_str(),
        "internal" | "midterm" | "semester" | "practice" | "mock" | "final"
    ) {
        t
    } else {
        "internal".into()
    }
}

async fn insert_questions(
    conn: &mut sqlx::PgConnection,
    exam_id: Uuid,
    questions: &[NormalizedQuestion],
) -> Result<(), sqlx::Error> {
    for (i, q) in questions.iter().enumerate() {
        sqlx::query(
            r#"
            INSERT INTO exam_questions
                (exam_id, position, section_title, qtype, prompt, marks,
                 negative_marks, difficulty, topic, explanation, config)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            "#,
        )
        .bind(exam_id)
        .bind(i as i32)
        .bind(&q.section_title)
        .bind(&q.qtype)
        .bind(&q.prompt)
        .bind(q.marks)
        .bind(q.negative_marks)
        .bind(&q.difficulty)
        .bind(&q.topic)
        .bind(&q.explanation)
        .bind(&q.config)
        .execute(&mut *conn)
        .await?;
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Teacher Studio: list / create / detail / update / publish
// ---------------------------------------------------------------------------

pub async fn list_exams(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let tenant = if user.is_super_admin {
        None
    } else {
        Some(
            staff_membership(&user)
                .map(|m| m.tenant_id)
                .ok_or(ApiError::Forbidden)?,
        )
    };

    let rows = sqlx::query(
        r#"
        SELECT e.id, e.title, e.subject, e.course, e.class_level, e.section,
               e.group_id, g.group_code,
               e.exam_type, e.status, e.duration_minutes, e.total_marks,
               e.passing_marks, e.start_at, e.end_at, e.published_at,
               e.results_published_at, e.created_at, e.show_result_immediately,
               c.name AS tenant_name, u.full_name AS created_by_name,
               (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id)::bigint
                   AS questions_count,
               (SELECT COUNT(*) FROM exam_attempts a
                WHERE a.exam_id = e.id AND a.status <> 'in_progress')::bigint
                   AS submissions,
               (SELECT COUNT(*) FROM exam_attempts a
                WHERE a.exam_id = e.id AND a.status = 'in_progress')::bigint
                   AS live,
               (SELECT COALESCE(SUM(a.manual_pending), 0) FROM exam_attempts a
                WHERE a.exam_id = e.id AND a.status = 'submitted')::bigint
                   AS pending_manual
        FROM exams e
        JOIN colleges c ON c.id = e.tenant_id
        LEFT JOIN class_groups g ON g.id = e.group_id
        LEFT JOIN users u ON u.id = e.created_by
        WHERE ($1::uuid IS NULL OR e.tenant_id = $1)
        ORDER BY e.created_at DESC
        LIMIT 100
        "#,
    )
    .bind(tenant)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "title": r.get::<String, _>("title"),
                "subject": r.get::<String, _>("subject"),
                "course": r.get::<String, _>("course"),
                "class": r.get::<String, _>("class_level"),
                "section": r.get::<String, _>("section"),
                "group_id": r.get::<Option<Uuid>, _>("group_id"),
                "group_code": r.get::<Option<String>, _>("group_code"),
                "exam_type": r.get::<String, _>("exam_type"),
                "status": r.get::<String, _>("status"),
                "duration_minutes": r.get::<i32, _>("duration_minutes"),
                "total_marks": r.get::<f64, _>("total_marks"),
                "passing_marks": r.get::<f64, _>("passing_marks"),
                "start_at": r.get::<DateTime<Utc>, _>("start_at"),
                "end_at": r.get::<DateTime<Utc>, _>("end_at"),
                "published_at": r.get::<Option<DateTime<Utc>>, _>("published_at"),
                "results_published_at": r.get::<Option<DateTime<Utc>>, _>("results_published_at"),
                "created_at": r.get::<DateTime<Utc>, _>("created_at"),
                "show_result_immediately": r.get::<bool, _>("show_result_immediately"),
                "tenant_name": r.get::<String, _>("tenant_name"),
                "created_by_name": r.get::<Option<String>, _>("created_by_name"),
                "questions_count": r.get::<i64, _>("questions_count"),
                "submissions": r.get::<i64, _>("submissions"),
                "live": r.get::<i64, _>("live"),
                "pending_manual": r.get::<i64, _>("pending_manual"),
            })
        })
        .collect();

    Ok(Json(json!({ "items": items })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/exams/audience — real cohorts + class groups for the wizard.
// The studio uses this to replace free-text course/class/section inputs, so an
// exam can never silently target the wrong programme.
// ---------------------------------------------------------------------------

pub async fn exam_audience(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = staff_membership(&user).ok_or(ApiError::Forbidden)?;
    let tenant = membership.tenant_id;

    let cohort_rows = sqlx::query(
        r#"
        SELECT requested_course AS course,
               requested_class AS class_level,
               COALESCE(NULLIF(trim(requested_section), ''), 'All') AS section,
               COUNT(*)::bigint AS students
        FROM college_memberships
        WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
          AND requested_course IS NOT NULL AND trim(requested_course) <> ''
          AND requested_class IS NOT NULL AND trim(requested_class) <> ''
        GROUP BY 1, 2, 3
        ORDER BY 1, 2, 3
        "#,
    )
    .bind(tenant)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let cohorts: Vec<Value> = cohort_rows
        .iter()
        .map(|r| {
            json!({
                "course": r.get::<String, _>("course"),
                "class": r.get::<String, _>("class_level"),
                "section": r.get::<String, _>("section"),
                "students": r.get::<i64, _>("students"),
            })
        })
        .collect();

    let is_admin = user.is_admin_of(tenant);
    let group_rows = sqlx::query(
        r#"
        SELECT g.id, g.group_code, g.course, g.class_level, g.section,
               g.subject, g.scope, g.is_active,
               (SELECT COUNT(DISTINCT m.user_id) FROM college_memberships m
                WHERE m.tenant_id = g.tenant_id AND m.role = 'student'
                  AND m.status = 'approved'
                  AND (m.group_id = g.id
                       OR EXISTS (SELECT 1 FROM enrollments en
                                  WHERE en.group_id = g.id AND en.user_id = m.user_id
                                    AND en.status = 'active')))::bigint AS approved_count
        FROM class_groups g
        WHERE g.tenant_id = $1 AND ($2 OR g.teacher_id = $3)
        ORDER BY g.created_at DESC
        LIMIT 100
        "#,
    )
    .bind(tenant)
    .bind(is_admin)
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let groups: Vec<Value> = group_rows
        .iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "group_code": r.get::<String, _>("group_code"),
                "course": r.get::<String, _>("course"),
                "class": r.get::<String, _>("class_level"),
                "section": r.get::<String, _>("section"),
                "subject": r.get::<Option<String>, _>("subject"),
                "scope": r.get::<String, _>("scope"),
                "is_active": r.get::<bool, _>("is_active"),
                "approved_count": r.get::<i64, _>("approved_count"),
            })
        })
        .collect();

    Ok(Json(json!({ "cohorts": cohorts, "groups": groups })))
}

pub async fn create_exam(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<ExamPayload>,
) -> Result<Json<Value>, ApiError> {
    if user.is_super_admin {
        return Err(ApiError::validation(
            "switch to a college teacher or admin account to create an exam",
        ));
    }
    let membership = staff_membership(&user).ok_or(ApiError::Forbidden)?;
    let tenant = membership.tenant_id;
    let (course, class_level, section, group_id) =
        resolve_exam_cohort(&state.pool, &user, tenant, &payload).await?;
    let questions = validate_exam_payload(&payload)?;
    let total: f64 = questions.iter().map(|q| q.marks).sum();
    let passing = payload.passing_marks.unwrap_or((total * 0.4).round());

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    let id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO exams
            (tenant_id, created_by, title, subject, course, class_level, section,
             academic_year, exam_type, instructions, duration_minutes, total_marks,
             passing_marks, attempts_allowed, negative_marking, shuffle_questions,
             shuffle_options, show_one_question_at_a_time, allow_previous_navigation,
             autosave, show_result_immediately, show_correct_answers, late_entry_allowed,
             start_at, end_at, group_id, status)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,'draft')
        RETURNING id
        "#,
    )
    .bind(tenant)
    .bind(user.id)
    .bind(payload.title.trim())
    .bind(payload.subject.trim())
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(&payload.academic_year)
    .bind(exam_type(&payload))
    .bind(&payload.instructions)
    .bind(payload.duration_minutes)
    .bind(total)
    .bind(passing)
    .bind(payload.attempts_allowed.unwrap_or(1).clamp(1, 10))
    .bind(payload.negative_marking.unwrap_or(false))
    .bind(payload.shuffle_questions.unwrap_or(true))
    .bind(payload.shuffle_options.unwrap_or(true))
    .bind(payload.show_one_question_at_a_time.unwrap_or(false))
    .bind(payload.allow_previous_navigation.unwrap_or(true))
    .bind(payload.autosave.unwrap_or(true))
    .bind(payload.show_result_immediately.unwrap_or(false))
    .bind(payload.show_correct_answers.unwrap_or(false))
    .bind(payload.late_entry_allowed.unwrap_or(false))
    .bind(payload.start_at)
    .bind(payload.end_at)
    .bind(group_id)
    .fetch_one(&mut *tx)
    .await
    .map_err(app_error)?;

    insert_questions(&mut tx, id, &questions)
        .await
        .map_err(app_error)?;
    tx.commit().await.map_err(app_error)?;

    audit(
        &state.pool,
        tenant,
        user.id,
        "exam.created",
        &id.to_string(),
        json!({ "title": payload.title, "questions": questions.len() }),
    )
    .await;

    Ok(Json(json!({ "id": id })))
}

pub async fn exam_detail(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_exam(&state.pool, &user, id).await?;
    let questions = sqlx::query_as::<_, QuestionRow>(
        "SELECT * FROM exam_questions WHERE exam_id = $1 ORDER BY position",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let stats: (i64, i64, i64, Option<f64>) = sqlx::query_as(
        r#"
        SELECT COUNT(*)::bigint,
               COUNT(*) FILTER (WHERE status = 'in_progress')::bigint,
               COUNT(*) FILTER (WHERE status IN ('submitted','evaluated'))::bigint,
               AVG(score) FILTER (WHERE score IS NOT NULL)
        FROM exam_attempts WHERE exam_id = $1
        "#,
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let tenant_name: String = sqlx::query_scalar("SELECT name FROM colleges WHERE id = $1")
        .bind(exam.tenant_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;

    let eligible_total = eligible_student_count(&state.pool, &exam).await?;

    Ok(Json(json!({
        "exam": exam.public_json(),
        "tenant_name": tenant_name,
        "questions": questions.iter().map(QuestionRow::teacher_json).collect::<Vec<_>>(),
        "stats": {
            "attempts": stats.0,
            "live": stats.1,
            "submitted": stats.2,
            "average_score": stats.3,
            "eligible_students": eligible_total,
        }
    })))
}

pub async fn update_exam(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<ExamPayload>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_manage_exam(&state.pool, &user, id).await?;
    if exam.status != "draft" {
        return Err(ApiError::Conflict(
            "only draft exams can be edited".into(),
        ));
    }
    let (course, class_level, section, group_id) =
        resolve_exam_cohort(&state.pool, &user, exam.tenant_id, &payload).await?;
    let questions = validate_exam_payload(&payload)?;
    let total: f64 = questions.iter().map(|q| q.marks).sum();
    let passing = payload.passing_marks.unwrap_or((total * 0.4).round());

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    sqlx::query(
        r#"
        UPDATE exams SET
            title = $2, subject = $3, course = $4, class_level = $5, section = $6,
            academic_year = $7, exam_type = $8, instructions = $9,
            duration_minutes = $10, total_marks = $11, passing_marks = $12,
            attempts_allowed = $13, negative_marking = $14, shuffle_questions = $15,
            shuffle_options = $16, show_one_question_at_a_time = $17,
            allow_previous_navigation = $18, autosave = $19,
            show_result_immediately = $20, show_correct_answers = $21,
            late_entry_allowed = $22, start_at = $23, end_at = $24, group_id = $25
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(payload.title.trim())
    .bind(payload.subject.trim())
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(&payload.academic_year)
    .bind(exam_type(&payload))
    .bind(&payload.instructions)
    .bind(payload.duration_minutes)
    .bind(total)
    .bind(passing)
    .bind(payload.attempts_allowed.unwrap_or(1).clamp(1, 10))
    .bind(payload.negative_marking.unwrap_or(false))
    .bind(payload.shuffle_questions.unwrap_or(true))
    .bind(payload.shuffle_options.unwrap_or(true))
    .bind(payload.show_one_question_at_a_time.unwrap_or(false))
    .bind(payload.allow_previous_navigation.unwrap_or(true))
    .bind(payload.autosave.unwrap_or(true))
    .bind(payload.show_result_immediately.unwrap_or(false))
    .bind(payload.show_correct_answers.unwrap_or(false))
    .bind(payload.late_entry_allowed.unwrap_or(false))
    .bind(payload.start_at)
    .bind(payload.end_at)
    .bind(group_id)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    sqlx::query("DELETE FROM exam_questions WHERE exam_id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    insert_questions(&mut tx, id, &questions)
        .await
        .map_err(app_error)?;
    tx.commit().await.map_err(app_error)?;

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.updated",
        &id.to_string(),
        json!({ "title": payload.title, "questions": questions.len() }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "id": id })))
}

pub async fn publish_exam(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_manage_exam(&state.pool, &user, id).await?;
    if exam.status != "draft" {
        return Err(ApiError::Conflict("this exam is already published".into()));
    }
    let (count, total): (i64, Option<f64>) = sqlx::query_as(
        "SELECT COUNT(*)::bigint, SUM(marks) FROM exam_questions WHERE exam_id = $1",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;
    if count == 0 || total.unwrap_or(0.0) <= 0.0 {
        return Err(ApiError::Validation(
            "add at least one graded question before publishing".into(),
        ));
    }
    if exam.end_at <= Utc::now() {
        return Err(ApiError::Validation(
            "the exam window has already ended".into(),
        ));
    }

    let eligible = eligible_student_count(&state.pool, &exam).await?;
    if eligible == 0 {
        let (course, class_level, section) = effective_cohort(&state.pool, &exam).await?;
        return Err(ApiError::Validation(format!(
            "no approved students match this paper's audience ({course} · {class_level} · Section {section}). \
             Enrol students in the class group or correct the course/class/section before publishing."
        )));
    }

    if let Some((other_title, other_start, other_end)) =
        find_schedule_conflict(&state.pool, &exam).await?
    {
        return Err(ApiError::Conflict(format!(
            "scheduling conflict: \"{other_title}\" is already published for this class from {} to {}. \
             Pick a non-overlapping window before publishing this paper.",
            other_start.format("%d %b %Y, %H:%M UTC"),
            other_end.format("%d %b %Y, %H:%M UTC"),
        )));
    }

    sqlx::query(
        "UPDATE exams SET status = 'published', published_at = NOW() WHERE id = $1",
    )
    .bind(id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.published",
        &id.to_string(),
        json!({ "title": exam.title, "eligible_students": eligible }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "eligible_students": eligible })))
}

// ---------------------------------------------------------------------------
// Teacher Control Center: submissions, grading, result publication
// ---------------------------------------------------------------------------

pub async fn submissions(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_exam(&state.pool, &user, id).await?;

    let rows = sqlx::query(
        r#"
        SELECT a.id, a.status, a.started_at, a.submitted_at, a.deadline_at,
               a.score, a.max_marks, a.manual_pending, a.auto_submitted,
               u.full_name, u.email, m.institutional_id,
               (SELECT COUNT(*) FROM exam_questions q
                WHERE q.exam_id = a.exam_id)::bigint AS questions_count,
               (SELECT COUNT(*) FROM exam_answers e
                WHERE e.attempt_id = a.id
                  AND e.answer IS NOT NULL
                  AND e.answer::text NOT IN ('null', '""'))::bigint AS answered_count,
               (SELECT MAX(e.saved_at) FROM exam_answers e
                WHERE e.attempt_id = a.id) AS last_saved_at
        FROM exam_attempts a
        JOIN users u ON u.id = a.student_id
        LEFT JOIN college_memberships m
               ON m.user_id = a.student_id AND m.tenant_id = a.tenant_id
        WHERE a.exam_id = $1
        ORDER BY a.submitted_at DESC NULLS LAST, a.started_at DESC
        "#,
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let attempts: Vec<Value> = rows
        .iter()
        .map(|r| {
            json!({
                "id": r.get::<Uuid, _>("id"),
                "status": r.get::<String, _>("status"),
                "started_at": r.get::<DateTime<Utc>, _>("started_at"),
                "submitted_at": r.get::<Option<DateTime<Utc>>, _>("submitted_at"),
                "deadline_at": r.get::<DateTime<Utc>, _>("deadline_at"),
                "score": r.get::<Option<f64>, _>("score"),
                "max_marks": r.get::<f64, _>("max_marks"),
                "manual_pending": r.get::<i32, _>("manual_pending"),
                "auto_submitted": r.get::<bool, _>("auto_submitted"),
                "student_name": r.get::<String, _>("full_name"),
                "email": r.get::<String, _>("email"),
                "institutional_id": r.get::<Option<String>, _>("institutional_id"),
                "questions_count": r.get::<i64, _>("questions_count"),
                "answered_count": r.get::<i64, _>("answered_count"),
                "last_saved_at": r.get::<Option<DateTime<Utc>>, _>("last_saved_at"),
            })
        })
        .collect();

    let eligible = eligible_student_count(&state.pool, &exam).await?;

    let distinct_students: HashSet<Uuid> = sqlx::query_scalar(
        "SELECT DISTINCT student_id FROM exam_attempts WHERE exam_id = $1",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?
    .into_iter()
    .collect();

    Ok(Json(json!({
        "exam": exam.public_json(),
        "attempts": attempts,
        "eligible_total": eligible,
        "started_total": distinct_students.len(),
        "not_started": (eligible - distinct_students.len() as i64).max(0),
    })))
}

/// One attempt, normalised for the live monitor.
struct MonitorAttempt {
    id: Uuid,
    student_id: Uuid,
    status: String,
    started_at: DateTime<Utc>,
    submitted_at: Option<DateTime<Utc>>,
    deadline_at: DateTime<Utc>,
    score: Option<f64>,
    auto_submitted: bool,
    answered: i64,
    last_saved_at: Option<DateTime<Utc>>,
}

/// Display status of an attempt at a given instant. An attempt whose server
/// deadline has passed counts as expired even before the lazy finaliser runs.
fn monitor_status(a: &MonitorAttempt, now: DateTime<Utc>) -> &'static str {
    match a.status.as_str() {
        "in_progress" => {
            if a.deadline_at <= now {
                "expired"
            } else {
                "in_progress"
            }
        }
        "evaluated" => "evaluated",
        "submitted" => "submitted",
        _ => "expired",
    }
}

fn monitor_rank(status: &str) -> i32 {
    match status {
        "in_progress" => 2,
        "submitted" | "evaluated" => 1,
        _ => 0,
    }
}

/// Live exam monitor: the complete eligible roster (including students who
/// have not opened the paper yet), a server-owned clock, per-question
/// progress and a rolling activity feed.
///
/// Monitoring is open to any staff member of the college; only the exam owner
/// or a college admin may intervene (`can_manage`).
pub async fn exam_monitor(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_exam(&state.pool, &user, id).await?;
    let now = Utc::now();
    let late_after = exam.start_at + ChronoDuration::minutes(15);
    let stale_after_secs: i64 = 180;

    // --- roster: every student this paper can reach -----------------------
    let roster_rows: Vec<sqlx::postgres::PgRow> = if let Some(group_id) = exam.group_id {
        sqlx::query(
            r#"
            SELECT DISTINCT ON (m.user_id)
                   m.user_id AS id, u.full_name, u.email, m.institutional_id
            FROM college_memberships m
            JOIN users u ON u.id = m.user_id
            WHERE m.tenant_id = $1 AND m.role = 'student' AND m.status = 'approved'
              AND (
                m.group_id = $2
                OR EXISTS (SELECT 1 FROM enrollments en
                           WHERE en.group_id = $2 AND en.user_id = m.user_id
                             AND en.status = 'active')
              )
            ORDER BY m.user_id
            "#,
        )
        .bind(exam.tenant_id)
        .bind(group_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query(
            r#"
            SELECT DISTINCT ON (m.user_id)
                   m.user_id AS id, u.full_name, u.email, m.institutional_id
            FROM college_memberships m
            JOIN users u ON u.id = m.user_id
            WHERE m.tenant_id = $1 AND m.role = 'student' AND m.status = 'approved'
              AND lower(trim(COALESCE(m.requested_course, ''))) = lower(trim($2))
              AND lower(trim(COALESCE(m.requested_class, ''))) = lower(trim($3))
              AND (lower(trim($4)) = 'all'
                   OR lower(trim(COALESCE(m.requested_section, ''))) = lower(trim($4)))
            ORDER BY m.user_id
            "#,
        )
        .bind(exam.tenant_id)
        .bind(&exam.course)
        .bind(&exam.class_level)
        .bind(&exam.section)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };
    let eligible_total = roster_rows.len() as i64;

    // --- attempts ---------------------------------------------------------
    let attempt_rows = sqlx::query(
        r#"
        SELECT a.id, a.student_id, a.status, a.started_at, a.submitted_at,
               a.deadline_at, a.score, a.auto_submitted,
               (SELECT COUNT(*) FROM exam_answers e
                 WHERE e.attempt_id = a.id
                   AND e.answer IS NOT NULL
                   AND e.answer::text NOT IN ('null', '""'))::bigint AS answered,
               (SELECT MAX(e.saved_at) FROM exam_answers e
                 WHERE e.attempt_id = a.id) AS last_saved_at
        FROM exam_attempts a
        WHERE a.exam_id = $1
        ORDER BY a.started_at
        "#,
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut attempts: HashMap<Uuid, MonitorAttempt> = HashMap::new();
    for row in attempt_rows {
        let attempt = MonitorAttempt {
            id: row.get("id"),
            student_id: row.get("student_id"),
            status: row.get("status"),
            started_at: row.get("started_at"),
            submitted_at: row.get("submitted_at"),
            deadline_at: row.get("deadline_at"),
            score: row.get("score"),
            auto_submitted: row.get("auto_submitted"),
            answered: row.get("answered"),
            last_saved_at: row.get("last_saved_at"),
        };
        // A student may hold several attempts (attempts_allowed > 1). Keep the
        // most useful one: a running attempt first, otherwise the newest.
        match attempts.get(&attempt.student_id) {
            None => {
                attempts.insert(attempt.student_id, attempt);
            }
            Some(current) => {
                let rank_now = monitor_rank(monitor_status(&attempt, now));
                let rank_cur = monitor_rank(monitor_status(current, now));
                let better = rank_now > rank_cur
                    || (rank_now == rank_cur && attempt.started_at > current.started_at);
                if better {
                    attempts.insert(attempt.student_id, attempt);
                }
            }
        }
    }

    // Students who started but are no longer in the roster (membership was
    // changed mid-session) still belong on the teacher's screen.
    let mut roster: Vec<(Uuid, String, String, Option<String>)> = roster_rows
        .iter()
        .map(|r| {
            (
                r.get::<Uuid, _>("id"),
                r.get::<String, _>("full_name"),
                r.get::<String, _>("email"),
                r.get::<Option<String>, _>("institutional_id"),
            )
        })
        .collect();
    let known: HashSet<Uuid> = roster.iter().map(|r| r.0).collect();
    let orphans: Vec<Uuid> = attempts
        .keys()
        .filter(|k| !known.contains(k))
        .copied()
        .collect();
    if !orphans.is_empty() {
        let rows = sqlx::query(
            r#"
            SELECT u.id, u.full_name, u.email,
                   (SELECT m.institutional_id FROM college_memberships m
                     WHERE m.user_id = u.id AND m.tenant_id = $2
                     LIMIT 1) AS institutional_id
            FROM users u
            WHERE u.id = ANY($1)
            "#,
        )
        .bind(&orphans)
        .bind(exam.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?;
        for r in rows {
            roster.push((
                r.get::<Uuid, _>("id"),
                r.get::<String, _>("full_name"),
                r.get::<String, _>("email"),
                r.get::<Option<String>, _>("institutional_id"),
            ));
        }
    }

    let names: HashMap<Uuid, String> = roster
        .iter()
        .map(|r| (r.0, r.1.clone()))
        .collect::<HashMap<_, _>>();

    let questions_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM exam_questions WHERE exam_id = $1",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    // --- one row per student ---------------------------------------------
    let mut students: Vec<Value> = Vec::new();
    let mut writing = 0i64;
    let mut started_total = 0i64;
    let mut submitted_total = 0i64;
    let mut late_total = 0i64;
    let mut stalled_total = 0i64;
    let mut missing_total = 0i64;
    let mut progress_sum = 0.0f64;
    let mut time_left_sum = 0.0f64;

    for (student_id, name, email, institutional_id) in &roster {
        let attempt = attempts.get(student_id);
        let status = attempt
            .map(|a| monitor_status(a, now))
            .unwrap_or("not_started");
        let answered = attempt.map(|a| a.answered).unwrap_or(0);
        let progress_pct = if questions_count > 0 {
            ((answered as f64 / questions_count as f64) * 100.0).round() as i64
        } else {
            0
        };

        let mut flags: Vec<&str> = Vec::new();
        let mut seconds_left: Option<i64> = None;
        let mut seconds_since_activity: Option<i64> = None;
        let mut attempt_id: Option<Uuid> = None;
        let mut started_at: Option<DateTime<Utc>> = None;
        let mut submitted_at: Option<DateTime<Utc>> = None;
        let mut deadline_at: Option<DateTime<Utc>> = None;
        let mut score: Option<f64> = None;
        let mut auto_submitted = false;
        let mut last_saved_at: Option<DateTime<Utc>> = None;

        match attempt {
            None => {
                if now > late_after {
                    flags.push("missing");
                    missing_total += 1;
                }
            }
            Some(a) => {
                attempt_id = Some(a.id);
                started_at = Some(a.started_at);
                submitted_at = a.submitted_at;
                deadline_at = Some(a.deadline_at);
                score = a.score;
                auto_submitted = a.auto_submitted;
                last_saved_at = a.last_saved_at;
                if a.started_at > late_after {
                    flags.push("late");
                    late_total += 1;
                }
                match status {
                    "in_progress" => {
                        let left = (a.deadline_at - now).num_seconds().max(0);
                        seconds_left = Some(left);
                        time_left_sum += left as f64;
                        progress_sum += progress_pct as f64;
                        let activity = a.last_saved_at.unwrap_or(a.started_at);
                        let idle = (now - activity).num_seconds().max(0);
                        seconds_since_activity = Some(idle);
                        if idle >= stale_after_secs {
                            flags.push("stalled");
                            stalled_total += 1;
                        }
                        writing += 1;
                    }
                    "expired" => flags.push("expired"),
                    _ => {}
                }
            }
        }

        if attempt.is_some() {
            started_total += 1;
            if status != "in_progress" {
                submitted_total += 1;
            }
        }

        students.push(json!({
            "student_id": student_id,
            "student_name": name,
            "email": email,
            "institutional_id": institutional_id,
            "status": status,
            "attempt_id": attempt_id,
            "started_at": started_at,
            "submitted_at": submitted_at,
            "deadline_at": deadline_at,
            "score": score,
            "auto_submitted": auto_submitted,
            "answered_count": answered,
            "questions_count": questions_count,
            "progress_pct": progress_pct,
            "last_saved_at": last_saved_at,
            "seconds_since_activity": seconds_since_activity,
            "seconds_left": seconds_left,
            "flags": flags,
        }));
    }

    // --- per-question progress among students who are writing -------------
    let question_rows = sqlx::query(
        r#"
        SELECT q.id, q.position, q.qtype, q.marks,
               (SELECT COUNT(*) FROM exam_answers e
                 WHERE e.question_id = q.id
                   AND e.attempt_id IN (SELECT id FROM exam_attempts
                                         WHERE exam_id = $1
                                           AND status = 'in_progress'
                                           AND deadline_at > NOW())
                   AND e.answer IS NOT NULL
                   AND e.answer::text NOT IN ('null', '""'))::bigint AS answered
        FROM exam_questions q
        WHERE q.exam_id = $1
        ORDER BY q.position
        "#,
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let writing_now: i64 = sqlx::query_scalar(
        r#"SELECT COUNT(*) FROM exam_attempts
            WHERE exam_id = $1 AND status = 'in_progress' AND deadline_at > NOW()"#,
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let questions: Vec<Value> = question_rows
        .iter()
        .map(|r| {
            json!({
                "question_id": r.get::<Uuid, _>("id"),
                "position": r.get::<i32, _>("position"),
                "qtype": r.get::<String, _>("qtype"),
                "marks": r.get::<f64, _>("marks"),
                "answered": r.get::<i64, _>("answered"),
                "writing": writing_now,
            })
        })
        .collect();

    // --- recent activity ---------------------------------------------------
    let mut events: Vec<(DateTime<Utc>, String, &'static str)> = Vec::new();
    for (student_id, a) in &attempts {
        let name = names
            .get(student_id)
            .cloned()
            .unwrap_or_else(|| "Student".to_string());
        events.push((a.started_at, name.clone(), "started"));
        if let Some(submitted) = a.submitted_at {
            events.push((submitted, name, "submitted"));
        }
    }
    events.sort_by(|a, b| b.0.cmp(&a.0));
    events.truncate(12);
    let event_items: Vec<Value> = events
        .into_iter()
        .map(|(at, name, kind)| json!({ "at": at, "student_name": name, "type": kind }))
        .collect();

    let avg_progress = if writing > 0 {
        (progress_sum / writing as f64).round() as i64
    } else {
        0
    };
    let avg_seconds_left = if writing > 0 {
        (time_left_sum / writing as f64).round() as i64
    } else {
        0
    };
    let phase = if now < exam.start_at {
        "scheduled"
    } else if now <= exam.end_at {
        "open"
    } else {
        "closed"
    };

    Ok(Json(json!({
        "exam": exam.public_json(),
        "server_now": now,
        "phase": phase,
        "can_manage": can_manage_exam(&user, &exam),
        "summary": {
            "eligible": eligible_total,
            "started": started_total,
            "writing": writing,
            "submitted": submitted_total,
            "not_started": (eligible_total - started_total).max(0),
            "participation_pct": if eligible_total > 0 {
                (started_total * 100 / eligible_total).min(100)
            } else { 0 },
            "avg_progress": avg_progress,
            "avg_seconds_left": avg_seconds_left,
            "late": late_total,
            "stalled": stalled_total,
            "missing": missing_total,
        },
        "students": students,
        "questions": questions,
        "events": event_items,
    })))
}

/// Force-finish one running attempt (teacher intervention: the student is
/// done early, or must be stopped). Owner/admin only, always audited.
pub async fn end_attempt(
    State(state): State<AppState>,
    user: AuthUser,
    Path((exam_id, attempt_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_manage_exam(&state.pool, &user, exam_id).await?;
    let student_id: Option<Uuid> = sqlx::query_scalar(
        "SELECT student_id FROM exam_attempts WHERE id = $1 AND exam_id = $2",
    )
    .bind(attempt_id)
    .bind(exam_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;
    let student_id = student_id.ok_or_else(|| ApiError::not_found("attempt"))?;

    finalize_attempt(&state.pool, attempt_id, false).await?;

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.attempt_ended",
        &attempt_id.to_string(),
        json!({ "exam_id": exam_id, "student_id": student_id }),
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

pub async fn attempt_detail(
    State(state): State<AppState>,
    user: AuthUser,
    Path((exam_id, attempt_id)): Path<(Uuid, Uuid)>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_exam(&state.pool, &user, exam_id).await?;

    let attempt = sqlx::query(
        r#"
        SELECT a.id, a.status, a.started_at, a.submitted_at, a.deadline_at,
               a.score, a.max_marks, a.manual_pending, a.auto_submitted,
               u.full_name, u.email, m.institutional_id
        FROM exam_attempts a
        JOIN users u ON u.id = a.student_id
        LEFT JOIN college_memberships m
               ON m.user_id = a.student_id AND m.tenant_id = a.tenant_id
        WHERE a.id = $1 AND a.exam_id = $2
        "#,
    )
    .bind(attempt_id)
    .bind(exam_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;

    let questions = sqlx::query_as::<_, QuestionRow>(
        "SELECT * FROM exam_questions WHERE exam_id = $1 ORDER BY position",
    )
    .bind(exam_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let answers = sqlx::query(
        r#"
        SELECT e.question_id, e.answer, e.flagged, e.awarded_marks, e.feedback
        FROM exam_answers e
        WHERE e.attempt_id = $1
        "#,
    )
    .bind(attempt_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let answer_items: Vec<Value> = answers
        .iter()
        .map(|r| {
            json!({
                "question_id": r.get::<Uuid, _>("question_id"),
                "answer": r.get::<Option<Value>, _>("answer"),
                "flagged": r.get::<bool, _>("flagged"),
                "awarded_marks": r.get::<Option<f64>, _>("awarded_marks"),
                "feedback": r.get::<Option<String>, _>("feedback"),
            })
        })
        .collect();

    Ok(Json(json!({
        "exam": exam.public_json(),
        "attempt": {
            "id": attempt.get::<Uuid, _>("id"),
            "status": attempt.get::<String, _>("status"),
            "started_at": attempt.get::<DateTime<Utc>, _>("started_at"),
            "submitted_at": attempt.get::<Option<DateTime<Utc>>, _>("submitted_at"),
            "deadline_at": attempt.get::<DateTime<Utc>, _>("deadline_at"),
            "score": attempt.get::<Option<f64>, _>("score"),
            "max_marks": attempt.get::<f64, _>("max_marks"),
            "manual_pending": attempt.get::<i32, _>("manual_pending"),
            "auto_submitted": attempt.get::<bool, _>("auto_submitted"),
            "student_name": attempt.get::<String, _>("full_name"),
            "email": attempt.get::<String, _>("email"),
            "institutional_id": attempt.get::<Option<String>, _>("institutional_id"),
        },
        "questions": questions.iter().map(QuestionRow::teacher_json).collect::<Vec<_>>(),
        "answers": answer_items,
    })))
}

#[derive(Debug, Deserialize)]
pub struct GradeItem {
    pub question_id: Uuid,
    pub awarded_marks: f64,
    #[serde(default)]
    pub feedback: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct GradePayload {
    pub grades: Vec<GradeItem>,
}

pub async fn grade_attempt(
    State(state): State<AppState>,
    user: AuthUser,
    Path((exam_id, attempt_id)): Path<(Uuid, Uuid)>,
    Json(payload): Json<GradePayload>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_exam(&state.pool, &user, exam_id).await?;

    let attempt_status: String = sqlx::query_scalar(
        "SELECT status FROM exam_attempts WHERE id = $1 AND exam_id = $2",
    )
    .bind(attempt_id)
    .bind(exam_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;
    if attempt_status == "in_progress" {
        return Err(ApiError::Conflict(
            "wait until the student submits before grading".into(),
        ));
    }

    let manual: Vec<(Uuid, f64)> = sqlx::query_as(
        r#"
        SELECT id, marks FROM exam_questions
        WHERE exam_id = $1 AND qtype IN ('short_answer', 'long_answer', 'essay')
        "#,
    )
    .bind(exam_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;
    let marks_by_question: HashMap<Uuid, f64> = manual.into_iter().collect();

    for g in &payload.grades {
        let max = marks_by_question
            .get(&g.question_id)
            .ok_or_else(|| ApiError::validation("this question is not manually graded"))?;
        if !g.awarded_marks.is_finite() || g.awarded_marks < 0.0 || g.awarded_marks > *max {
            return Err(ApiError::validation(format!(
                "awarded marks must be between 0 and {max}"
            )));
        }
    }

    for g in &payload.grades {
        sqlx::query(
            r#"
            INSERT INTO exam_answers
                (attempt_id, question_id, answer, awarded_marks, feedback, graded_by, graded_at)
            VALUES ($1, $2, NULL, $3, $4, $5, NOW())
            ON CONFLICT (attempt_id, question_id) DO UPDATE SET
                awarded_marks = EXCLUDED.awarded_marks,
                feedback = EXCLUDED.feedback,
                graded_by = EXCLUDED.graded_by,
                graded_at = NOW()
            "#,
        )
        .bind(attempt_id)
        .bind(g.question_id)
        .bind(g.awarded_marks)
        .bind(g.feedback.as_deref())
        .bind(user.id)
        .execute(&state.pool)
        .await
        .map_err(app_error)?;
    }

    recompute_attempt(&state.pool, attempt_id, Some(user.id)).await?;

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.attempt.graded",
        &attempt_id.to_string(),
        json!({ "grades": payload.grades.len(), "exam_id": exam_id }),
    )
    .await;

    let summary = attempt_summary(&state.pool, attempt_id).await?;
    Ok(Json(json!({ "ok": true, "attempt": summary })))
}

pub async fn publish_results(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = staff_manage_exam(&state.pool, &user, id).await?;

    let pending: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::bigint FROM exam_attempts
        WHERE exam_id = $1 AND status = 'submitted' AND manual_pending > 0
        "#,
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;
    if pending > 0 {
        return Err(ApiError::Conflict(
            "grade every descriptive answer before publishing results".into(),
        ));
    }

    sqlx::query("UPDATE exams SET results_published_at = NOW() WHERE id = $1")
        .bind(id)
        .execute(&state.pool)
        .await
        .map_err(app_error)?;

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.results.published",
        &id.to_string(),
        json!({ "title": exam.title }),
    )
    .await;

    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// grading internals
// ---------------------------------------------------------------------------

fn answer_is_blank(answer: Option<&Value>) -> bool {
    match answer {
        None | Some(Value::Null) => true,
        Some(Value::String(s)) => s.trim().is_empty(),
        Some(Value::Array(a)) => a.is_empty(),
        Some(Value::Object(o)) => o.is_empty(),
        _ => false,
    }
}

fn objective_award(
    qtype: &str,
    marks: f64,
    negative: f64,
    config: &Value,
    answer: Option<&Value>,
    negative_enabled: bool,
) -> f64 {
    if answer_is_blank(answer) {
        return 0.0;
    }
    let answer = answer.unwrap();
    let wrong = -if negative_enabled { negative } else { 0.0 };
    let strings = |v: Option<&Value>| -> Vec<String> {
        v.and_then(|x| x.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|s| s.as_str().map(String::from))
                    .collect()
            })
            .unwrap_or_default()
    };

    match qtype {
        "mcq" | "true_false" => {
            let correct = strings(config.get("correct"));
            match answer.as_str() {
                Some(a) if correct.iter().any(|c| c == a) => marks,
                Some(_) => wrong,
                None => wrong,
            }
        }
        "multiple_select" => {
            let correct: HashSet<String> = strings(config.get("correct")).into_iter().collect();
            let given: HashSet<String> = strings(Some(answer)).into_iter().collect();
            if given.is_empty() {
                0.0
            } else if given == correct {
                marks
            } else {
                wrong
            }
        }
        "fill_blank" => {
            let accepted = strings(config.get("accepted"));
            let case_sensitive = config
                .get("case_sensitive")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let given = answer.as_str().unwrap_or("").trim();
            let ok = accepted.iter().any(|a| {
                if case_sensitive {
                    a.trim() == given
                } else {
                    a.trim().eq_ignore_ascii_case(given)
                }
            });
            if ok {
                marks
            } else {
                wrong
            }
        }
        "numerical" => {
            let expected = config
                .get("answer")
                .and_then(|v| v.as_f64())
                .unwrap_or(f64::NAN);
            let tolerance = config
                .get("tolerance")
                .and_then(|v| v.as_f64())
                .unwrap_or(0.0)
                .abs();
            let given = match answer {
                Value::Number(n) => n.as_f64(),
                Value::String(s) => s.trim().parse::<f64>().ok(),
                _ => None,
            };
            match given {
                Some(v) if (v - expected).abs() <= tolerance + f64::EPSILON => marks,
                _ => wrong,
            }
        }
        "matching" => {
            let pairs = config
                .get("pairs")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            let given = answer.as_object();
            let mut ok = !pairs.is_empty();
            for pair in &pairs {
                let l = pair.get("left").and_then(|v| v.as_str()).unwrap_or("");
                let r = pair.get("right").and_then(|v| v.as_str()).unwrap_or("");
                if given
                    .and_then(|g| g.get(l))
                    .and_then(|v| v.as_str())
                    != Some(r)
                {
                    ok = false;
                    break;
                }
            }
            if ok {
                marks
            } else {
                wrong
            }
        }
        "ordering" => {
            let correct = strings(config.get("correct"));
            let given = strings(Some(answer));
            if !given.is_empty() && given == correct {
                marks
            } else {
                wrong
            }
        }
        _ => 0.0,
    }
}

async fn finalize_attempt(
    pool: &PgPool,
    attempt_id: Uuid,
    auto: bool,
) -> Result<(), ApiError> {
    let attempt: Option<(Uuid, String, Option<DateTime<Utc>>)> = sqlx::query_as(
        "SELECT exam_id, status, submitted_at FROM exam_attempts WHERE id = $1",
    )
    .bind(attempt_id)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?;
    let Some((exam_id, status, submitted_at)) = attempt else {
        return Err(ApiError::not_found("attempt"));
    };
    if status != "in_progress" {
        return Ok(());
    }

    let exam = load_exam(pool, exam_id).await?;
    let questions = sqlx::query_as::<_, QuestionRow>(
        "SELECT * FROM exam_questions WHERE exam_id = $1 ORDER BY position",
    )
    .bind(exam_id)
    .fetch_all(pool)
    .await
    .map_err(app_error)?;
    let answers = sqlx::query_as::<_, AnswerRow>(
        r#"
        SELECT question_id, answer, flagged, awarded_marks, feedback, saved_at
        FROM exam_answers WHERE attempt_id = $1
        "#,
    )
    .bind(attempt_id)
    .fetch_all(pool)
    .await
    .map_err(app_error)?;
    let answer_map: HashMap<Uuid, &AnswerRow> =
        answers.iter().map(|a| (a.question_id, a)).collect();

    let mut manual_pending = 0i32;
    for q in &questions {
        let row = answer_map.get(&q.id);
        let answer = row.and_then(|r| r.answer.as_ref());
        if MANUAL_TYPES.contains(&q.qtype.as_str()) {
            if !answer_is_blank(answer) && row.and_then(|r| r.awarded_marks).is_none() {
                manual_pending += 1;
            }
            continue;
        }
        let awarded = objective_award(
            &q.qtype,
            q.marks,
            q.negative_marks,
            &q.config,
            answer,
            exam.negative_marking,
        );
        sqlx::query(
            "UPDATE exam_answers SET awarded_marks = $3, graded_at = NOW() WHERE attempt_id = $1 AND question_id = $2",
        )
        .bind(attempt_id)
        .bind(q.id)
        .bind(awarded)
        .execute(pool)
        .await
        .map_err(app_error)?;
    }

    let score: f64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(awarded_marks), 0)::double precision FROM exam_answers WHERE attempt_id = $1",
    )
    .bind(attempt_id)
    .fetch_one(pool)
    .await
    .map_err(app_error)?;

    let new_status = if manual_pending == 0 {
        "evaluated"
    } else {
        "submitted"
    };
    sqlx::query(
        r#"
        UPDATE exam_attempts SET
            status = $2,
            submitted_at = COALESCE($3, NOW()),
            auto_submitted = auto_submitted OR $4,
            score = $5,
            max_marks = $6,
            manual_pending = $7,
            graded_at = CASE WHEN $7 = 0 THEN NOW() ELSE NULL END
        WHERE id = $1 AND status = 'in_progress'
        "#,
    )
    .bind(attempt_id)
    .bind(new_status)
    .bind(submitted_at)
    .bind(auto)
    .bind(score)
    .bind(exam.total_marks)
    .bind(manual_pending)
    .execute(pool)
    .await
    .map_err(app_error)?;

    Ok(())
}

async fn recompute_attempt(
    pool: &PgPool,
    attempt_id: Uuid,
    graded_by: Option<Uuid>,
) -> Result<(), ApiError> {
    let exam_id: Uuid = sqlx::query_scalar(
        "SELECT exam_id FROM exam_attempts WHERE id = $1",
    )
    .bind(attempt_id)
    .fetch_one(pool)
    .await
    .map_err(app_error)?;

    let pending: i64 = sqlx::query_scalar(
        r#"
        SELECT COUNT(*)::bigint
        FROM exam_questions q
        JOIN exam_answers a ON a.question_id = q.id AND a.attempt_id = $2
        WHERE q.exam_id = $1
          AND q.qtype IN ('short_answer', 'long_answer', 'essay')
          AND a.awarded_marks IS NULL
          AND a.answer IS NOT NULL
          AND a.answer::text NOT IN ('null', '""', '"   "')
        "#,
    )
    .bind(exam_id)
    .bind(attempt_id)
    .fetch_one(pool)
    .await
    .map_err(app_error)?;

    let (score, max_marks): (f64, f64) = sqlx::query_as(
        r#"
        SELECT COALESCE((SELECT SUM(awarded_marks) FROM exam_answers WHERE attempt_id = $1), 0)::double precision,
               COALESCE((SELECT total_marks FROM exams WHERE id = $2), 0)::double precision
        "#,
    )
    .bind(attempt_id)
    .bind(exam_id)
    .fetch_one(pool)
    .await
    .map_err(app_error)?;

    let status = if pending == 0 { "evaluated" } else { "submitted" };
    sqlx::query(
        r#"
        UPDATE exam_attempts SET
            status = $2, score = $3, max_marks = $4, manual_pending = $5,
            graded_at = CASE WHEN $5 = 0 THEN NOW() ELSE NULL END,
            graded_by = $6
        WHERE id = $1
        "#,
    )
    .bind(attempt_id)
    .bind(status)
    .bind(score)
    .bind(max_marks)
    .bind(pending as i32)
    .bind(graded_by)
    .execute(pool)
    .await
    .map_err(app_error)?;

    Ok(())
}

// ---------------------------------------------------------------------------
// Student portal
// ---------------------------------------------------------------------------

pub async fn student_exams(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    // One query, all approved student memberships: a paper is visible when
    //   * it is group-scoped and the student is an active member of that group,
    //   * or it is cohort-scoped and course/class/section match (trim + case
    //     insensitive). Whitespace or casing differences can never leak a paper
    //     into another programme.
    let rows = sqlx::query(
        r#"
        SELECT * FROM (
            SELECT DISTINCT ON (e.id)
                   e.id, e.title, e.subject, e.exam_type, e.status, e.duration_minutes,
                   e.total_marks, e.passing_marks, e.start_at, e.end_at,
                   e.instructions, e.show_result_immediately, e.results_published_at,
                   e.attempts_allowed, e.group_id,
                   a.id AS attempt_id, a.status AS attempt_status, a.score,
                   a.max_marks, a.manual_pending, a.deadline_at, a.submitted_at,
                   (SELECT COUNT(*) FROM exam_attempts x
                    WHERE x.exam_id = e.id AND x.student_id = $1)::bigint AS attempts_used,
                   (SELECT COUNT(*) FROM exam_questions q WHERE q.exam_id = e.id)::bigint
                       AS questions_count
            FROM college_memberships m
            JOIN exams e ON e.tenant_id = m.tenant_id
            LEFT JOIN LATERAL (
                SELECT * FROM exam_attempts
                WHERE exam_id = e.id AND student_id = $1
                ORDER BY created_at DESC LIMIT 1
            ) a ON TRUE
            WHERE m.user_id = $1
              AND m.role = 'student'
              AND m.status = 'approved'
              AND e.status IN ('published', 'closed')
              AND (
                (e.group_id IS NOT NULL AND (
                    EXISTS (SELECT 1 FROM enrollments en
                            WHERE en.group_id = e.group_id
                              AND en.user_id = $1 AND en.status = 'active')
                    OR EXISTS (SELECT 1 FROM college_memberships gm
                               WHERE gm.group_id = e.group_id
                                 AND gm.user_id = $1
                                 AND gm.role = 'student' AND gm.status = 'approved')
                ))
                OR
                (e.group_id IS NULL
                 AND lower(trim(e.course)) = lower(trim(COALESCE(m.requested_course, '')))
                 AND lower(trim(e.class_level)) = lower(trim(COALESCE(m.requested_class, '')))
                 AND (lower(trim(e.section)) = 'all'
                      OR lower(trim(e.section)) = lower(trim(COALESCE(m.requested_section, '')))))
              )
            ORDER BY e.id, e.start_at DESC
        ) sub
        ORDER BY start_at DESC
        "#,
    )
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let now = Utc::now();
    let items: Vec<Value> = rows
        .iter()
        .map(|r| {
            let raw_status = r.get::<Option<String>, _>("attempt_status");
            let deadline = r.get::<Option<DateTime<Utc>>, _>("deadline_at");
            // An attempt whose deadline passed is reported as expired even
            // before the lazy finalise runs on the next interaction.
            let status = match raw_status {
                Some(s)
                    if s == "in_progress"
                        && deadline.map(|d| d <= now).unwrap_or(false) =>
                {
                    Some("expired".to_string())
                }
                other => other,
            };
            let manual_pending = r.get::<Option<i32>, _>("manual_pending").unwrap_or(0);
            let attempt_score = r.get::<Option<f64>, _>("score");
            let results_published = r.get::<Option<DateTime<Utc>>, _>("results_published_at").is_some();
            let show_immediate = r.get::<bool, _>("show_result_immediately");
            let result_visible = (results_published || show_immediate)
                && manual_pending == 0
                && attempt_score.is_some();
            json!({
                "id": r.get::<Uuid, _>("id"),
                "title": r.get::<String, _>("title"),
                "subject": r.get::<String, _>("subject"),
                "exam_type": r.get::<String, _>("exam_type"),
                "status": r.get::<String, _>("status"),
                "duration_minutes": r.get::<i32, _>("duration_minutes"),
                "total_marks": r.get::<f64, _>("total_marks"),
                "passing_marks": r.get::<f64, _>("passing_marks"),
                "start_at": r.get::<DateTime<Utc>, _>("start_at"),
                "end_at": r.get::<DateTime<Utc>, _>("end_at"),
                "instructions": r.get::<Option<String>, _>("instructions"),
                "attempts_allowed": r.get::<i32, _>("attempts_allowed"),
                "attempts_used": r.get::<i64, _>("attempts_used"),
                "questions_count": r.get::<i64, _>("questions_count"),
                "group_id": r.get::<Option<Uuid>, _>("group_id"),
                "attempt": status.map(|s| json!({
                    "id": r.get::<Uuid, _>("attempt_id"),
                    "status": s,
                    "deadline_at": r.get::<Option<DateTime<Utc>>, _>("deadline_at"),
                    "submitted_at": r.get::<Option<DateTime<Utc>>, _>("submitted_at"),
                    "score": if result_visible { json!(attempt_score) } else { Value::Null },
                    "max_marks": r.get::<Option<f64>, _>("max_marks"),
                    "result_visible": result_visible,
                    "manual_pending": manual_pending,
                })),
                "result_visible": result_visible,
                "available": now >= r.get::<DateTime<Utc>, _>("start_at")
                    && now <= r.get::<DateTime<Utc>, _>("end_at")
                    && r.get::<String, _>("status") == "published",
            })
        })
        .collect();

    Ok(Json(json!({ "items": items })))
}

pub async fn student_exam_detail(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = load_exam(&state.pool, id).await?;
    let membership = student_membership(&state.pool, user.id, exam.tenant_id).await?;
    if !exam_accessible_to_student(&state.pool, &exam, user.id, &membership).await? {
        return Err(ApiError::not_found("exam"));
    }
    if !matches!(exam.status.as_str(), "published" | "closed") {
        return Err(ApiError::not_found("exam"));
    }

    let attempt = sqlx::query(
        r#"
        SELECT id, status, score, max_marks, manual_pending, deadline_at, submitted_at
        FROM exam_attempts
        WHERE exam_id = $1 AND student_id = $2
        ORDER BY created_at DESC LIMIT 1
        "#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    let attempt_json = attempt.map(|r| {
        let status = r.get::<String, _>("status");
        let manual_pending = r.get::<i32, _>("manual_pending");
        let result_visible = (exam.results_published_at.is_some()
            || exam.show_result_immediately)
            && manual_pending == 0
            && status == "evaluated";
        json!({
            "id": r.get::<Uuid, _>("id"),
            "status": status,
            "score": if result_visible { json!(r.get::<Option<f64>, _>("score")) } else { Value::Null },
            "max_marks": r.get::<f64, _>("max_marks"),
            "manual_pending": manual_pending,
            "deadline_at": r.get::<DateTime<Utc>, _>("deadline_at"),
            "submitted_at": r.get::<Option<DateTime<Utc>>, _>("submitted_at"),
            "result_visible": result_visible,
        })
    });

    let questions_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*)::bigint FROM exam_questions WHERE exam_id = $1")
            .bind(id)
            .fetch_one(&state.pool)
            .await
            .map_err(app_error)?;

    Ok(Json(json!({
        "exam": exam.public_json(),
        "questions_count": questions_count,
        "attempt": attempt_json,
    })))
}

pub async fn start_attempt(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let exam = load_exam(&state.pool, id).await?;
    let membership = student_membership(&state.pool, user.id, exam.tenant_id).await?;
    if !exam_accessible_to_student(&state.pool, &exam, user.id, &membership).await? {
        return Err(ApiError::Forbidden);
    }
    if exam.status != "published" {
        return Err(ApiError::Conflict("this exam is not open".into()));
    }
    let now = Utc::now();
    if now < exam.start_at {
        return Err(ApiError::Conflict("this exam has not started yet".into()));
    }
    if now > exam.end_at {
        return Err(ApiError::Conflict("this exam has closed".into()));
    }
    if !exam.late_entry_allowed && now > exam.start_at + ChronoDuration::minutes(30) {
        return Err(ApiError::Conflict(
            "the late-entry window has closed".into(),
        ));
    }

    // Clear out attempts whose deadline already passed before deciding whether
    // this student is free to start another paper.
    expire_stale_attempts(&state.pool, user.id).await?;

    let active: Option<(Uuid, DateTime<Utc>)> = sqlx::query_as(
        r#"
        SELECT id, deadline_at FROM exam_attempts
        WHERE exam_id = $1 AND student_id = $2 AND status = 'in_progress'
        "#,
    )
    .bind(id)
    .bind(user.id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;
    if let Some((attempt_id, deadline_at)) = active {
        return Ok(Json(json!({
            "attempt_id": attempt_id,
            "resumed": true,
            "deadline_at": deadline_at,
            "server_now": now,
        })));
    }

    // A student can only write one paper at a time. This prevents a second
    // exam (even a non-overlapping one) from being opened while another
    // attempt is still running in the same college.
    let other_active: Option<String> = sqlx::query_scalar(
        r#"
        SELECT e.title
        FROM exam_attempts a
        JOIN exams e ON e.id = a.exam_id
        WHERE a.student_id = $1 AND a.tenant_id = $2
          AND a.status = 'in_progress' AND a.exam_id <> $3
        ORDER BY a.started_at DESC
        LIMIT 1
        "#,
    )
    .bind(user.id)
    .bind(exam.tenant_id)
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;
    if let Some(other_title) = other_active {
        return Err(ApiError::Conflict(format!(
            "you already have \"{other_title}\" in progress. Submit it before starting another exam."
        )));
    }

    let used: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM exam_attempts WHERE exam_id = $1 AND student_id = $2",
    )
    .bind(id)
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;
    if used >= exam.attempts_allowed as i64 {
        return Err(ApiError::Conflict(
            "you have used all attempts for this exam".into(),
        ));
    }

    let questions = sqlx::query_as::<_, QuestionRow>(
        "SELECT * FROM exam_questions WHERE exam_id = $1 ORDER BY position",
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;
    if questions.is_empty() {
        return Err(ApiError::Conflict("this exam has no questions yet".into()));
    }

    // StdRng is Send (unlike ThreadRng), so the handler future satisfies
    // axum's Handler bound even though shuffling precedes the database await.
    let mut rng = StdRng::from_entropy();
    let mut question_ids: Vec<Uuid> = questions.iter().map(|q| q.id).collect();
    if exam.shuffle_questions {
        question_ids.shuffle(&mut rng);
    }
    let mut option_orders = Map::new();
    for q in &questions {
        // Shuffle candidate options for choice questions and candidate items
        // for ordering questions, then persist that order on the attempt so
        // every reload shows the same presentation without leaking the key.
        let candidates = q
            .config
            .get("options")
            .or_else(|| q.config.get("items"))
            .and_then(|v| v.as_array());
        if let Some(candidates) = candidates {
            let mut ids: Vec<String> = candidates
                .iter()
                .filter_map(|o| o.get("id").and_then(|v| v.as_str()).map(String::from))
                .collect();
            if exam.shuffle_options {
                ids.shuffle(&mut rng);
            }
            option_orders.insert(q.id.to_string(), json!(ids));
        }
    }
    // Drop the RNG before the first database await so the handler future
    // stays Send (required by axum).
    drop(rng);

    let deadline = std::cmp::min(
        now + ChronoDuration::minutes(exam.duration_minutes as i64),
        exam.end_at,
    );

    let insert = sqlx::query_scalar::<_, Uuid>(
        r#"
        INSERT INTO exam_attempts
            (exam_id, tenant_id, student_id, question_order, option_order, deadline_at)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING id
        "#,
    )
    .bind(id)
    .bind(exam.tenant_id)
    .bind(user.id)
    .bind(json!(question_ids))
    .bind(Value::Object(option_orders))
    .bind(deadline)
    .fetch_one(&state.pool)
    .await;

    let attempt_id = match insert {
        Ok(v) => v,
        Err(sqlx::Error::Database(db)) if db.is_unique_violation() => {
            let existing: (Uuid, DateTime<Utc>) = sqlx::query_as(
                "SELECT id, deadline_at FROM exam_attempts WHERE exam_id = $1 AND student_id = $2 AND status = 'in_progress'",
            )
            .bind(id)
            .bind(user.id)
            .fetch_one(&state.pool)
            .await
            .map_err(app_error)?;
            return Ok(Json(json!({
                "attempt_id": existing.0,
                "resumed": true,
                "deadline_at": existing.1,
                "server_now": now,
            })));
        }
        Err(e) => return Err(app_error(e)),
    };

    audit(
        &state.pool,
        exam.tenant_id,
        user.id,
        "exam.attempt.started",
        &attempt_id.to_string(),
        json!({ "exam_id": id, "title": exam.title }),
    )
    .await;

    Ok(Json(json!({
        "attempt_id": attempt_id,
        "resumed": false,
        "deadline_at": deadline,
        "server_now": now,
    })))
}

pub async fn get_attempt(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let attempt = sqlx::query_as::<_, AttemptRow>(
        "SELECT * FROM exam_attempts WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;
    if attempt.student_id != user.id {
        return Err(ApiError::Forbidden);
    }
    let exam = load_exam(&state.pool, attempt.exam_id).await?;
    let _membership = student_membership(&state.pool, user.id, exam.tenant_id).await?;

    // Deadline passed while the student was away: grade what was autosaved and
    // reload, so the response reflects the submitted attempt (no recursion).
    let attempt = if attempt.status == "in_progress" && Utc::now() >= attempt.deadline_at {
        finalize_attempt(&state.pool, attempt.id, true).await?;
        sqlx::query_as::<_, AttemptRow>("SELECT * FROM exam_attempts WHERE id = $1")
            .bind(id)
            .fetch_one(&state.pool)
            .await
            .map_err(app_error)?
    } else {
        attempt
    };

    let questions = sqlx::query_as::<_, QuestionRow>(
        "SELECT * FROM exam_questions WHERE exam_id = $1 ORDER BY position",
    )
    .bind(exam.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;
    let question_map: HashMap<Uuid, &QuestionRow> =
        questions.iter().map(|q| (q.id, q)).collect();

    let mut ordered_ids: Vec<Uuid> =
        serde_json::from_value(attempt.question_order.clone()).unwrap_or_default();
    if ordered_ids.is_empty() {
        ordered_ids = questions.iter().map(|q| q.id).collect();
    }
    let option_orders: HashMap<String, Vec<String>> =
        serde_json::from_value(attempt.option_order.clone()).unwrap_or_default();

    let mut public_questions = Vec::new();
    for (idx, qid) in ordered_ids.iter().enumerate() {
        let Some(q) = question_map.get(qid) else {
            continue;
        };
        let mut qj = json!({
            "id": q.id,
            "number": idx + 1,
            "section_title": q.section_title,
            "qtype": q.qtype,
            "prompt": q.prompt,
            "marks": q.marks,
            "difficulty": q.difficulty,
            "topic": q.topic,
        });

        match q.qtype.as_str() {
            "mcq" | "multiple_select" | "true_false" => {
                let mut options = q
                    .config
                    .get("options")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                if q.qtype == "true_false" && options.is_empty() {
                    options = vec![
                        json!({"id": "A", "text": "True"}),
                        json!({"id": "B", "text": "False"}),
                    ];
                }
                if let Some(order) = option_orders.get(&q.id.to_string()) {
                    let mut by_id: HashMap<String, Value> = options
                        .into_iter()
                        .filter_map(|o| {
                            let id = o.get("id").and_then(|v| v.as_str())?.to_string();
                            Some((id, o))
                        })
                        .collect();
                    options = order
                        .iter()
                        .filter_map(|id| by_id.remove(id))
                        .collect();
                    options.extend(by_id.into_values());
                }
                let safe: Vec<Value> = options
                    .iter()
                    .map(|o| json!({
                        "id": o.get("id").cloned().unwrap_or(Value::Null),
                        "text": o.get("text").cloned().unwrap_or(Value::Null),
                    }))
                    .collect();
                qj["options"] = json!(safe);
            }
            "matching" => {
                let mut safe = Map::new();
                for key in ["left", "right"] {
                    safe.insert(
                        key.into(),
                        q.config.get(key).cloned().unwrap_or_else(|| json!([])),
                    );
                }
                qj["config"] = Value::Object(safe);
            }
            "ordering" => {
                let items = q
                    .config
                    .get("items")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let mut ordered = items;
                if let Some(order) = option_orders.get(&q.id.to_string()) {
                    let mut by_id: HashMap<String, Value> = ordered
                        .into_iter()
                        .filter_map(|o| {
                            let id = o.get("id").and_then(|v| v.as_str())?.to_string();
                            Some((id, o))
                        })
                        .collect();
                    ordered = order
                        .iter()
                        .filter_map(|id| by_id.remove(id))
                        .collect();
                    ordered.extend(by_id.into_values());
                }
                let safe: Vec<Value> = ordered
                    .iter()
                    .map(|o| json!({
                        "id": o.get("id").cloned().unwrap_or(Value::Null),
                        "text": o.get("text").cloned().unwrap_or(Value::Null),
                    }))
                    .collect();
                qj["items"] = json!(safe);
            }
            "short_answer" | "long_answer" | "essay" => {
                if let Some(wl) = q.config.get("word_limit") {
                    qj["word_limit"] = wl.clone();
                }
            }
            _ => {}
        }
        public_questions.push(qj);
    }

    let answers = sqlx::query_as::<_, AnswerRow>(
        r#"
        SELECT question_id, answer, flagged, awarded_marks, feedback, saved_at
        FROM exam_answers WHERE attempt_id = $1
        "#,
    )
    .bind(attempt.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut answer_map = Map::new();
    let mut flags = Vec::new();
    for a in &answers {
        answer_map.insert(a.question_id.to_string(), a.answer.clone().unwrap_or(Value::Null));
        if a.flagged {
            flags.push(a.question_id);
        }
    }

    let now = Utc::now();
    let remaining = (attempt.deadline_at - now).num_seconds().max(0);
    let result_visible = exam_visible_result(&exam, &attempt);

    Ok(Json(json!({
        "exam": exam.public_json(),
        "attempt": {
            "id": attempt.id,
            "status": attempt.status,
            "started_at": attempt.started_at,
            "deadline_at": attempt.deadline_at,
            "submitted_at": attempt.submitted_at,
            "auto_submitted": attempt.auto_submitted,
            "max_marks": attempt.max_marks,
            "manual_pending": attempt.manual_pending,
            "score": if result_visible { json!(attempt.score) } else { Value::Null },
            "result_visible": result_visible,
            "graded_at": attempt.graded_at,
        },
        "questions": public_questions,
        "answers": Value::Object(answer_map),
        "flags": flags,
        "server_now": now,
        "remaining_seconds": remaining,
    })))
}

#[derive(Debug, Deserialize)]
pub struct SaveAnswerPayload {
    pub question_id: Uuid,
    pub answer: Value,
    #[serde(default)]
    pub flagged: Option<bool>,
}

fn validate_answer_shape(qtype: &str, answer: &Value) -> Result<(), ApiError> {
    if answer.is_null() {
        return Ok(());
    }
    let too_big = |s: &str| s.chars().count() > 20_000;
    match qtype {
        "mcq" | "true_false" => {
            if answer.as_str().is_none() {
                return Err(ApiError::validation("invalid answer for this question"));
            }
        }
        "multiple_select" => {
            let Some(arr) = answer.as_array() else {
                return Err(ApiError::validation("invalid answer for this question"));
            };
            if arr.len() > 20 || arr.iter().any(|v| v.as_str().is_none()) {
                return Err(ApiError::validation("invalid answer for this question"));
            }
        }
        "fill_blank" => {
            if answer.as_str().map(|s| s.chars().count() > 2_000).unwrap_or(true) {
                return Err(ApiError::validation("invalid answer for this question"));
            }
        }
        "numerical" => {
            if answer.as_f64().is_none()
                && answer
                    .as_str()
                    .and_then(|s| s.trim().parse::<f64>().ok())
                    .is_none()
            {
                return Err(ApiError::validation("enter a valid number"));
            }
        }
        "matching" => {
            if answer.as_object().is_none() {
                return Err(ApiError::validation("invalid matching answer"));
            }
        }
        "ordering" => {
            if answer.as_array().is_none() {
                return Err(ApiError::validation("invalid ordering answer"));
            }
        }
        _ => {
            if answer.as_str().map(&too_big).unwrap_or(true) {
                return Err(ApiError::validation("invalid answer for this question"));
            }
        }
    }
    Ok(())
}

pub async fn save_answer(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<SaveAnswerPayload>,
) -> Result<Json<Value>, ApiError> {
    let attempt = sqlx::query_as::<_, AttemptRow>(
        "SELECT * FROM exam_attempts WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;
    if attempt.student_id != user.id {
        return Err(ApiError::Forbidden);
    }

    let qtype: String = sqlx::query_scalar(
        "SELECT qtype FROM exam_questions WHERE id = $1 AND exam_id = $2",
    )
    .bind(payload.question_id)
    .bind(attempt.exam_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("question"))?;

    if attempt.status != "in_progress" {
        return Ok(Json(json!({
            "saved": false,
            "status": attempt.status,
            "server_now": Utc::now(),
        })));
    }
    if Utc::now() >= attempt.deadline_at {
        finalize_attempt(&state.pool, attempt.id, true).await?;
        return Ok(Json(json!({
            "saved": false,
            "status": "submitted",
            "server_now": Utc::now(),
        })));
    }

    validate_answer_shape(&qtype, &payload.answer)?;

    let saved_at: DateTime<Utc> = sqlx::query_scalar(
        r#"
        INSERT INTO exam_answers (attempt_id, question_id, answer, flagged)
        VALUES ($1, $2, $3, COALESCE($4, FALSE))
        ON CONFLICT (attempt_id, question_id) DO UPDATE SET
            answer = EXCLUDED.answer,
            flagged = COALESCE($4, exam_answers.flagged),
            revision = exam_answers.revision + 1,
            saved_at = NOW()
        RETURNING saved_at
        "#,
    )
    .bind(attempt.id)
    .bind(payload.question_id)
    .bind(&payload.answer)
    .bind(payload.flagged)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let now = Utc::now();
    Ok(Json(json!({
        "saved": true,
        "saved_at": saved_at,
        "server_now": now,
        "remaining_seconds": (attempt.deadline_at - now).num_seconds().max(0),
    })))
}

async fn attempt_summary(pool: &PgPool, attempt_id: Uuid) -> Result<Value, ApiError> {
    let attempt = sqlx::query_as::<_, AttemptRow>(
        "SELECT * FROM exam_attempts WHERE id = $1",
    )
    .bind(attempt_id)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;
    let exam = load_exam(pool, attempt.exam_id).await?;
    let result_visible = exam_visible_result(&exam, &attempt);
    Ok(json!({
        "id": attempt.id,
        "status": attempt.status,
        "submitted_at": attempt.submitted_at,
        "auto_submitted": attempt.auto_submitted,
        "score": if result_visible { json!(attempt.score) } else { Value::Null },
        "max_marks": attempt.max_marks,
        "manual_pending": attempt.manual_pending,
        "result_visible": result_visible,
        "passing_marks": exam.passing_marks,
        "results_published_at": exam.results_published_at,
    }))
}

pub async fn submit_attempt(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let attempt = sqlx::query_as::<_, AttemptRow>(
        "SELECT * FROM exam_attempts WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("attempt"))?;
    if attempt.student_id != user.id {
        return Err(ApiError::Forbidden);
    }

    if attempt.status == "in_progress" {
        finalize_attempt(&state.pool, attempt.id, false).await?;
        audit(
            &state.pool,
            attempt.tenant_id,
            user.id,
            "exam.attempt.submitted",
            &attempt.id.to_string(),
            json!({ "exam_id": attempt.exam_id }),
        )
        .await;
    }

    let summary = attempt_summary(&state.pool, id).await?;
    Ok(Json(json!({ "ok": true, "attempt": summary })))
}
