//! Mistake book + flashcards.
//!
//! Privacy rules (never trust the frontend):
//!   * only the caller's own evaluated attempts on RELEASED papers appear;
//!   * the correct answer / explanation is included only when the exam has
//!     `show_correct_answers` AND results are visible to the student;
//!   * `rubric`, `tolerance` and `case_sensitive` are stripped from every
//!     payload — students never see marking internals, even after release.

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::FromRow;
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::state::AppState;

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

const HIDDEN_KEYS: [&str; 3] = ["rubric", "tolerance", "case_sensitive"];

/// Remove marking internals from a question config. The remaining keys are
/// only ever sent when the exam allows revealing answers.
fn sanitize_config(config: &Value) -> Value {
    let mut cfg = config.clone();
    if let Some(obj) = cfg.as_object_mut() {
        for key in HIDDEN_KEYS {
            obj.remove(key);
        }
    }
    cfg
}

fn answers_visible(show_correct: bool, results_published: bool, immediate: bool) -> bool {
    show_correct && (results_published || immediate)
}

#[derive(Debug, Deserialize)]
pub struct MistakeQuery {
    subject: Option<String>,
    topic: Option<String>,
    limit: Option<i64>,
}

#[derive(Debug, FromRow, Serialize)]
struct MistakeRow {
    question_id: Uuid,
    exam_title: String,
    subject: String,
    topic: Option<String>,
    difficulty: Option<String>,
    qtype: String,
    prompt: String,
    marks: f64,
    awarded_marks: Option<f64>,
    your_answer: Option<Value>,
    attempted_at: Option<DateTime<Utc>>,
    #[serde(skip)]
    config: Option<Value>,
    #[serde(skip)]
    show_correct_answers: bool,
    #[serde(skip)]
    results_published: bool,
    #[serde(skip)]
    show_result_immediately: bool,
    #[serde(skip)]
    mastered_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Serialize)]
struct MistakeOut {
    question_id: Uuid,
    exam_title: String,
    subject: String,
    topic: Option<String>,
    difficulty: Option<String>,
    qtype: String,
    prompt: String,
    marks: f64,
    awarded_marks: Option<f64>,
    your_answer: Option<Value>,
    correct_answer: Option<Value>,
    explanation: Option<Value>,
    config: Option<Value>,
    attempted_at: Option<DateTime<Utc>>,
    mastered: bool,
}

// ---------------------------------------------------------------------------
// GET /api/v1/review/mistakes
// ---------------------------------------------------------------------------

pub async fn mistakes(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<MistakeQuery>,
) -> Result<Json<Value>, ApiError> {
    let limit = q.limit.unwrap_or(100).clamp(1, 200);

    let rows = sqlx::query_as::<_, MistakeRow>(
        r#"
        SELECT q.id AS question_id,
               e.title AS exam_title,
               e.subject AS subject,
               q.topic, q.difficulty, q.qtype, q.prompt, q.marks,
               a.awarded_marks,
               a.answer AS your_answer,
               at.submitted_at AS attempted_at,
               q.config,
               e.show_correct_answers,
               (e.results_published_at IS NOT NULL) AS results_published,
               e.show_result_immediately,
               f.mastered_at
        FROM exam_answers a
        JOIN exam_questions q ON q.id = a.question_id
        JOIN exam_attempts at ON at.id = a.attempt_id
        JOIN exams e ON e.id = at.exam_id
        LEFT JOIN flashcard_reviews f
               ON f.question_id = q.id AND f.user_id = at.student_id
        WHERE at.student_id = $1
          AND at.status = 'evaluated'
          AND (e.results_published_at IS NOT NULL OR e.show_result_immediately)
          AND (a.awarded_marks IS NULL OR a.awarded_marks < q.marks)
          AND a.answer IS NOT NULL
          AND a.answer::text NOT IN ('null', '""', '[]')
          AND ($2::text IS NULL OR lower(e.subject) = lower($2))
          AND ($3::text IS NULL OR lower(COALESCE(q.topic, '')) = lower($3))
        ORDER BY at.submitted_at DESC NULLS LAST, q.id
        LIMIT $4
        "#,
    )
    .bind(user.id)
    .bind(q.subject.as_deref())
    .bind(q.topic.as_deref())
    .bind(limit)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut items: Vec<MistakeOut> = Vec::new();
    for r in rows {
        let visible = answers_visible(
            r.show_correct_answers,
            r.results_published,
            r.show_result_immediately,
        );
        items.push(MistakeOut {
            question_id: r.question_id,
            exam_title: r.exam_title,
            subject: r.subject,
            topic: r.topic,
            difficulty: r.difficulty,
            qtype: r.qtype,
            prompt: r.prompt,
            marks: r.marks,
            awarded_marks: r.awarded_marks,
            your_answer: r.your_answer,
            correct_answer: if visible {
                r.config.as_ref().and_then(|c| {
                    c.get("correct")
                        .or_else(|| c.get("accepted_answers"))
                        .cloned()
                })
            } else {
                None
            },
            explanation: if visible {
                r.config.as_ref().and_then(|c| c.get("explanation").cloned())
            } else {
                None
            },
            config: if visible { r.config.as_ref().map(sanitize_config) } else { None },
            attempted_at: r.attempted_at,
            mastered: r.mastered_at.is_some(),
        });
    }

    // filter option lists (from the caller's own mistakes only)
    let subjects: Vec<String> = sqlx::query_scalar(
        r#"
        SELECT DISTINCT e.subject
        FROM exam_answers a
        JOIN exam_questions q ON q.id = a.question_id
        JOIN exam_attempts at ON at.id = a.attempt_id
        JOIN exams e ON e.id = at.exam_id
        WHERE at.student_id = $1 AND at.status = 'evaluated'
          AND (e.results_published_at IS NOT NULL OR e.show_result_immediately)
          AND (a.awarded_marks IS NULL OR a.awarded_marks < q.marks)
        ORDER BY 1
        "#,
    )
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let topics: Vec<String> = sqlx::query_scalar(
        r#"
        SELECT DISTINCT COALESCE(q.topic, '')
        FROM exam_answers a
        JOIN exam_questions q ON q.id = a.question_id
        JOIN exam_attempts at ON at.id = a.attempt_id
        JOIN exams e ON e.id = at.exam_id
        WHERE at.student_id = $1 AND at.status = 'evaluated'
          AND (e.results_published_at IS NOT NULL OR e.show_result_immediately)
          AND (a.awarded_marks IS NULL OR a.awarded_marks < q.marks)
          AND q.topic IS NOT NULL AND q.topic <> ''
        ORDER BY 1
        "#,
    )
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({
        "items": items,
        "subjects": subjects,
        "topics": topics,
        "total": items.len() as i64,
    })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/review/flashcards
// ---------------------------------------------------------------------------

#[derive(Debug, FromRow, Serialize)]
struct CardRow {
    question_id: Uuid,
    box_number: i16,
    next_due_at: DateTime<Utc>,
    last_reviewed_at: Option<DateTime<Utc>>,
    qtype: String,
    prompt: String,
    marks: f64,
    topic: Option<String>,
    difficulty: Option<String>,
    exam_title: String,
    subject: String,
    #[serde(skip)]
    config: Option<Value>,
    #[serde(skip)]
    show_correct_answers: bool,
    #[serde(skip)]
    results_published: bool,
    #[serde(skip)]
    show_result_immediately: bool,
    #[serde(skip)]
    your_answer: Option<Value>,
    #[serde(skip)]
    awarded_marks: Option<f64>,
}

#[derive(Debug, Serialize)]
struct CardOut {
    question_id: Uuid,
    box_number: i16,
    next_due_at: DateTime<Utc>,
    last_reviewed_at: Option<DateTime<Utc>>,
    qtype: String,
    prompt: String,
    marks: f64,
    topic: Option<String>,
    difficulty: Option<String>,
    exam_title: String,
    subject: String,
    your_answer: Option<Value>,
    correct_answer: Option<Value>,
    config: Option<Value>,
    awarded_marks: Option<f64>,
}

#[derive(Debug, Deserialize)]
pub struct CardQuery {
    due: Option<bool>,
}

pub async fn flashcards(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<CardQuery>,
) -> Result<Json<Value>, ApiError> {
    let due_only = q.due.unwrap_or(false);

    let rows = sqlx::query_as::<_, CardRow>(
        r#"
        SELECT f.question_id,
               f.box AS box_number,
               f.next_due_at, f.last_reviewed_at,
               q.qtype, q.prompt, q.marks, q.topic, q.difficulty, q.config,
               e.title AS exam_title, e.subject AS subject,
               e.show_correct_answers,
               (e.results_published_at IS NOT NULL) AS results_published,
               e.show_result_immediately,
               a.answer AS your_answer,
               a.awarded_marks
        FROM flashcard_reviews f
        JOIN exam_questions q ON q.id = f.question_id
        JOIN exams e ON e.id = q.exam_id
        LEFT JOIN LATERAL (
            SELECT a2.id FROM exam_attempts a2
            WHERE a2.exam_id = e.id AND a2.student_id = f.user_id
              AND a2.status = 'evaluated'
            ORDER BY a2.submitted_at DESC NULLS LAST
            LIMIT 1
        ) att ON TRUE
        LEFT JOIN exam_answers a
               ON a.attempt_id = att.id AND a.question_id = q.id
        WHERE f.user_id = $1
          AND f.mastered_at IS NULL
          AND (e.results_published_at IS NOT NULL OR e.show_result_immediately)
          AND ($2 = FALSE OR f.next_due_at <= NOW())
        ORDER BY f.next_due_at
        LIMIT 200
        "#,
    )
    .bind(user.id)
    .bind(due_only)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut cards: Vec<CardOut> = Vec::new();
    for r in rows {
        let visible = answers_visible(
            r.show_correct_answers,
            r.results_published,
            r.show_result_immediately,
        );
        cards.push(CardOut {
            question_id: r.question_id,
            box_number: r.box_number,
            next_due_at: r.next_due_at,
            last_reviewed_at: r.last_reviewed_at,
            qtype: r.qtype,
            prompt: r.prompt,
            marks: r.marks,
            topic: r.topic,
            difficulty: r.difficulty,
            exam_title: r.exam_title,
            subject: r.subject,
            your_answer: r.your_answer,
            correct_answer: if visible {
                r.config.as_ref().and_then(|c| {
                    c.get("correct")
                        .or_else(|| c.get("accepted_answers"))
                        .cloned()
                })
            } else {
                None
            },
            config: if visible { r.config.as_ref().map(sanitize_config) } else { None },
            awarded_marks: r.awarded_marks,
        });
    }

    let (due_count, total_count, learned_count): (i64, i64, i64) = sqlx::query_as(
        r#"
        SELECT COUNT(*) FILTER (WHERE mastered_at IS NULL AND next_due_at <= NOW()),
               COUNT(*) FILTER (WHERE mastered_at IS NULL),
               COUNT(*) FILTER (WHERE mastered_at IS NOT NULL)
        FROM flashcard_reviews WHERE user_id = $1
        "#,
    )
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({
        "cards": cards,
        "due_count": due_count,
        "total_count": total_count,
        "learned_count": learned_count,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// helpers for the mutating endpoints
// ---------------------------------------------------------------------------

/// The question must exist in an exam of a college the caller belongs to.
async fn authorize_question(
    pool: &sqlx::PgPool,
    user: &AuthUser,
    question_id: Uuid,
) -> Result<(Uuid, bool, bool, bool), ApiError> {
    let row: Option<(Uuid, bool, bool, bool)> = sqlx::query_as(
        r#"
        SELECT e.tenant_id, e.show_correct_answers,
               (e.results_published_at IS NOT NULL), e.show_result_immediately
        FROM exam_questions q
        JOIN exams e ON e.id = q.exam_id
        WHERE q.id = $1
        "#,
    )
    .bind(question_id)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?;

    let (tenant, show_correct, published, immediate) =
        row.ok_or_else(|| ApiError::not_found("question"))?;
    if !user.has_role(tenant, &["student"]) {
        return Err(ApiError::Forbidden);
    }
    Ok((tenant, show_correct, published, immediate))
}

fn box_days(box_number: i32) -> i32 {
    2i32.pow(box_number.clamp(1, 5) as u32)
}

// ---------------------------------------------------------------------------
// POST /flashcards/{question_id}/add — put a mistake into the deck
// ---------------------------------------------------------------------------

pub async fn add_card(
    State(state): State<AppState>,
    user: AuthUser,
    Path(question_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let (tenant, ..) = authorize_question(&state.pool, &user, question_id).await?;
    sqlx::query(
        r#"
        INSERT INTO flashcard_reviews (tenant_id, user_id, question_id, box, next_due_at)
        VALUES ($1, $2, $3, 1, NOW())
        ON CONFLICT (user_id, question_id)
        DO UPDATE SET mastered_at = NULL, next_due_at = NOW()
        "#,
    )
    .bind(tenant)
    .bind(user.id)
    .bind(question_id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;
    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// POST /flashcards/{question_id}/grade  ·  /master  ·  /unmaster
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct GradePayload {
    quality: i32,
}

pub async fn grade_card(
    State(state): State<AppState>,
    user: AuthUser,
    Path(question_id): Path<Uuid>,
    Json(payload): Json<GradePayload>,
) -> Result<Json<Value>, ApiError> {
    if !(0..=5).contains(&payload.quality) {
        return Err(ApiError::validation("quality must be between 0 and 5"));
    }
    let (tenant, ..) = authorize_question(&state.pool, &user, question_id).await?;

    let existing: Option<(i16,)> = sqlx::query_as(
        "SELECT box FROM flashcard_reviews WHERE user_id = $1 AND question_id = $2",
    )
    .bind(user.id)
    .bind(question_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    // Leitner: a "good" grade (>=3) graduates the card one box up, anything
    // lower restarts it at box 1. Due in 2^box days.
    let new_box = match existing {
        None => {
            if payload.quality >= 3 {
                2
            } else {
                1
            }
        }
        Some((b,)) => {
            if payload.quality >= 3 {
                (b as i32 + 1).min(5)
            } else {
                1
            }
        }
    };
    let days = box_days(new_box);

    sqlx::query(
        r#"
        INSERT INTO flashcard_reviews
            (tenant_id, user_id, question_id, box, last_grade, last_reviewed_at, next_due_at)
        VALUES ($1, $2, $3, $4, $5, NOW(), NOW() + make_interval(days => $6))
        ON CONFLICT (user_id, question_id) DO UPDATE
        SET box = EXCLUDED.box,
            last_grade = EXCLUDED.last_grade,
            last_reviewed_at = NOW(),
            next_due_at = EXCLUDED.next_due_at
        "#,
    )
    .bind(tenant)
    .bind(user.id)
    .bind(question_id)
    .bind(new_box as i16)
    .bind(payload.quality)
    .bind(days)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    let due: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM flashcard_reviews WHERE user_id = $1 AND mastered_at IS NULL AND next_due_at <= NOW()",
    )
    .bind(user.id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({
        "box": new_box,
        "due_count": due,
        "next_due_days": days,
    })))
}

async fn set_mastered(
    state: &AppState,
    user: &AuthUser,
    question_id: Uuid,
    mastered: bool,
) -> Result<Json<Value>, ApiError> {
    authorize_question(&state.pool, user, question_id).await?;
    let result = sqlx::query(
        r#"
        UPDATE flashcard_reviews
        SET mastered_at = CASE WHEN $3 THEN COALESCE(mastered_at, NOW()) ELSE NULL END
        WHERE user_id = $1 AND question_id = $2
        "#,
    )
    .bind(user.id)
    .bind(question_id)
    .bind(mastered)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    if result.rows_affected() == 0 {
        // "resolve" from the mistake book may target a card that was never
        // graded — create it straight at mastered state.
        if mastered {
            let (tenant, ..) = authorize_question(&state.pool, user, question_id).await?;
            sqlx::query(
                r#"
                INSERT INTO flashcard_reviews (tenant_id, user_id, question_id, box, mastered_at)
                VALUES ($1, $2, $3, 5, NOW())
                ON CONFLICT (user_id, question_id)
                DO UPDATE SET mastered_at = COALESCE(flashcard_reviews.mastered_at, NOW())
                "#,
            )
            .bind(tenant)
            .bind(user.id)
            .bind(question_id)
            .execute(&state.pool)
            .await
            .map_err(app_error)?;
        } else {
            return Err(ApiError::not_found("flashcard"));
        }
    }
    Ok(Json(json!({ "ok": true, "mastered": mastered })))
}

pub async fn master_card(
    State(state): State<AppState>,
    user: AuthUser,
    Path(question_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    set_mastered(&state, &user, question_id, true).await
}

pub async fn unmaster_card(
    State(state): State<AppState>,
    user: AuthUser,
    Path(question_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    set_mastered(&state, &user, question_id, false).await
}
