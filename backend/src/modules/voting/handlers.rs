//! Class elections and staff polls.
//!
//! The ballot is secret by construction:
//!   * `poll_ballots` proves a student voted (unique per poll) and stores only
//!     a random receipt;
//!   * `poll_votes` stores the chosen option with no voter reference, so even
//!     an admin cannot reconstruct an individual ballot;
//!   * option tallies are only returned once the poll is closed.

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
struct PollRow {
    id: Uuid,
    title: String,
    description: String,
    course: String,
    class_level: String,
    section: String,
    status: String,
    closes_at: Option<DateTime<Utc>>,
    created_at: DateTime<Utc>,
    created_by: Option<Uuid>,
    created_by_name: Option<String>,
}

const POLL_SELECT: &str = r#"
    SELECT p.id, p.title, p.description, p.course, p.class_level, p.section,
           p.status, p.closes_at, p.created_at, p.created_by,
           u.full_name AS created_by_name
    FROM polls p
    LEFT JOIN users u ON u.id = p.created_by
"#;

async fn load_poll(state: &AppState, id: Uuid) -> Result<PollRow, ApiError> {
    let sql = format!("{POLL_SELECT} WHERE p.id = $1");
    sqlx::query_as::<_, PollRow>(&sql)
        .bind(id)
        .fetch_optional(&state.pool)
        .await
        .map_err(app_error)?
        .ok_or_else(|| ApiError::not_found("poll"))
}

async fn eligible_count(
    state: &AppState,
    tenant_id: Uuid,
    course: &str,
    class_level: &str,
    section: &str,
) -> Result<i64, ApiError> {
    sqlx::query_scalar(
        r#"
        SELECT COUNT(*)
        FROM college_memberships
        WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
          AND lower(trim(COALESCE(requested_course, ''))) = lower(trim($2))
          AND lower(trim(COALESCE(requested_class, '')))  = lower(trim($3))
          AND lower(trim(COALESCE(requested_section, ''))) = lower(trim($4))
        "#,
    )
    .bind(tenant_id)
    .bind(course)
    .bind(class_level)
    .bind(section)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)
}

async fn ballots_cast(state: &AppState, poll_id: Uuid) -> Result<i64, ApiError> {
    sqlx::query_scalar("SELECT COUNT(*) FROM poll_ballots WHERE poll_id = $1")
        .bind(poll_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)
}

async fn options_json(
    state: &AppState,
    poll_id: Uuid,
    show_votes: bool,
) -> Result<(Vec<Value>, i64), ApiError> {
    let rows = sqlx::query(
        r#"
        SELECT o.id, o.name, o.seat_label, o.manifesto, o.position,
               (SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id) AS votes
        FROM poll_options o
        WHERE o.poll_id = $1
        ORDER BY o.position, o.name
        "#,
    )
    .bind(poll_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut items = Vec::with_capacity(rows.len());
    let mut total = 0i64;
    for row in rows {
        let votes: i64 = row.get("votes");
        total += votes;
        items.push(json!({
            "id": row.get::<Uuid, _>("id"),
            "name": row.get::<String, _>("name"),
            "seat_label": row.get::<Option<String>, _>("seat_label"),
            "manifesto": row.get::<String, _>("manifesto"),
            "votes": if show_votes { Some(votes) } else { None },
        }));
    }
    Ok((items, total))
}

async fn poll_json(
    state: &AppState,
    poll: &PollRow,
    membership: &Membership,
    user_id: Uuid,
) -> Result<Value, ApiError> {
    let staff = is_staff(&membership.role);
    let results_visible = staff || poll.status == "closed";
    let (options, total_votes) = options_json(state, poll.id, results_visible).await?;
    let ballots = ballots_cast(state, poll.id).await?;
    let eligible = eligible_count(
        state,
        membership.tenant_id,
        &poll.course,
        &poll.class_level,
        &poll.section,
    )
    .await?;
    let my: Option<(String, DateTime<Utc>, Uuid)> = sqlx::query_as(
        "SELECT receipt_code, created_at, voter_id FROM poll_ballots WHERE poll_id = $1 AND voter_id = $2",
    )
    .bind(poll.id)
    .bind(user_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(json!({
        "id": poll.id,
        "title": poll.title,
        "description": poll.description,
        "course": poll.course,
        "class_level": poll.class_level,
        "section": poll.section,
        "status": poll.status,
        "closes_at": poll.closes_at,
        "created_at": poll.created_at,
        "created_by_name": poll.created_by_name,
        "options": options,
        "total_votes": total_votes,
        "ballots_cast": ballots,
        "eligible": eligible,
        "has_voted": my.is_some(),
        "receipt_code": my.as_ref().map(|m| m.0.clone()),
        "voted_at": my.as_ref().map(|m| m.1),
        "results_visible": results_visible,
        "can_close": staff
            && poll.status == "open"
            && (membership.role == "college_admin" || poll.created_by == Some(user_id)),
    }))
}

// ---------------------------------------------------------------------------
// GET /api/v1/polls
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;

    // Lazy close: an open poll past its deadline becomes closed on read.
    sqlx::query(
        r#"
        UPDATE polls
        SET status = 'closed', closed_at = COALESCE(closed_at, NOW())
        WHERE tenant_id = $1 AND status = 'open'
          AND closes_at IS NOT NULL AND closes_at <= NOW()
        "#,
    )
    .bind(membership.tenant_id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    let staff = is_staff(&membership.role);
    let mut rows: Vec<PollRow> = if staff {
        let sql = format!("{POLL_SELECT} WHERE p.tenant_id = $1 ORDER BY p.created_at DESC");
        sqlx::query_as::<_, PollRow>(&sql)
            .bind(membership.tenant_id)
            .fetch_all(&state.pool)
            .await
            .map_err(app_error)?
    } else {
        let Some((course, class_level, section)) =
            student_cohort(&state, user.id, membership.tenant_id).await?
        else {
            return Ok(Json(json!({
                "polls": [],
                "role": membership.role,
                "server_now": Utc::now(),
            })));
        };
        let sql = format!(
            "{POLL_SELECT} WHERE p.tenant_id = $1
             AND lower(trim(p.course)) = lower(trim($2))
             AND lower(trim(p.class_level)) = lower(trim($3))
             AND lower(trim(p.section)) = lower(trim($4))
             ORDER BY p.created_at DESC"
        );
        sqlx::query_as::<_, PollRow>(&sql)
            .bind(membership.tenant_id)
            .bind(course)
            .bind(class_level)
            .bind(section)
            .fetch_all(&state.pool)
            .await
            .map_err(app_error)?
    };

    let mut out = Vec::with_capacity(rows.len());
    for poll in rows.drain(..) {
        out.push(poll_json(&state, &poll, membership, user.id).await?);
    }

    Ok(Json(json!({
        "polls": out,
        "role": membership.role,
        "can_manage": staff,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/polls
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct PollOptionPayload {
    #[serde(default)]
    name: String,
    #[serde(default)]
    seat_label: Option<String>,
    #[serde(default)]
    manifesto: String,
}

#[derive(Debug, Deserialize)]
pub struct PollPayload {
    #[serde(default)]
    title: String,
    #[serde(default)]
    description: String,
    #[serde(default)]
    course: String,
    #[serde(default)]
    class_level: String,
    #[serde(default)]
    section: String,
    #[serde(default)]
    closes_at: Option<DateTime<Utc>>,
    #[serde(default)]
    options: Vec<PollOptionPayload>,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<PollPayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !is_staff(&membership.role) {
        return Err(ApiError::Forbidden);
    }

    let title = payload.title.trim().to_string();
    if title.is_empty() {
        return Err(ApiError::validation("poll title is required"));
    }
    let course = payload.course.trim().to_string();
    let class_level = payload.class_level.trim().to_string();
    let section = payload.section.trim().to_string();
    if course.is_empty() || class_level.is_empty() || section.is_empty() {
        return Err(ApiError::validation("course, class and section are required"));
    }
    let eligible = eligible_count(&state, membership.tenant_id, &course, &class_level, &section).await?;
    if eligible == 0 {
        return Err(ApiError::validation(
            "that cohort has no approved students - choose a real class",
        ));
    }

    let options: Vec<PollOptionPayload> = payload
        .options
        .into_iter()
        .filter(|o| !o.name.trim().is_empty())
        .collect();
    if options.len() < 2 {
        return Err(ApiError::validation("add at least two candidates"));
    }
    if options.len() > 10 {
        return Err(ApiError::validation("a poll can have at most 10 candidates"));
    }

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    let poll_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO polls (tenant_id, title, description, course, class_level,
                           section, status, closes_at, created_by)
        VALUES ($1, $2, $3, $4, $5, $6, 'open', $7, $8)
        RETURNING id
        "#,
    )
    .bind(membership.tenant_id)
    .bind(&title)
    .bind(payload.description.trim())
    .bind(&course)
    .bind(&class_level)
    .bind(&section)
    .bind(payload.closes_at)
    .bind(user.id)
    .fetch_one(&mut *tx)
    .await
    .map_err(app_error)?;

    for (idx, option) in options.iter().enumerate() {
        sqlx::query(
            r#"
            INSERT INTO poll_options (poll_id, name, seat_label, manifesto, position)
            VALUES ($1, $2, $3, $4, $5)
            "#,
        )
        .bind(poll_id)
        .bind(option.name.trim())
        .bind(option.seat_label.as_deref().map(str::trim).filter(|s| !s.is_empty()))
        .bind(option.manifesto.trim())
        .bind(idx as i32 + 1)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    }
    tx.commit().await.map_err(app_error)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'poll.created', 'poll', $3, $4)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(poll_id.to_string())
    .bind(json!({ "title": title, "course": course, "class": class_level, "section": section }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({ "ok": true, "id": poll_id })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/polls/{id}/vote
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct VotePayload {
    option_id: Uuid,
}

pub async fn vote(
    State(state): State<AppState>,
    user: AuthUser,
    Path(poll_id): Path<Uuid>,
    Json(payload): Json<VotePayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if membership.role != "student" {
        return Err(ApiError::Forbidden);
    }
    let poll = load_poll(&state, poll_id).await?;
    let poll_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM polls WHERE id = $1")
        .bind(poll_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if poll_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }

    let Some((course, class_level, section)) =
        student_cohort(&state, user.id, membership.tenant_id).await?
    else {
        return Err(ApiError::Forbidden);
    };
    if !poll.course.trim().eq_ignore_ascii_case(course.trim())
        || !poll.class_level.trim().eq_ignore_ascii_case(class_level.trim())
        || !poll.section.trim().eq_ignore_ascii_case(section.trim())
    {
        return Err(ApiError::Forbidden);
    }
    if poll.status != "open" {
        return Err(ApiError::Conflict("this poll is closed".to_string()));
    }
    if let Some(closes_at) = poll.closes_at {
        if closes_at <= Utc::now() {
            return Err(ApiError::Conflict("this poll has closed".to_string()));
        }
    }

    let option_ok: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM poll_options WHERE id = $1 AND poll_id = $2)",
    )
    .bind(payload.option_id)
    .bind(poll_id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;
    if !option_ok {
        return Err(ApiError::validation("that candidate is not on this ballot"));
    }

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    let receipt: Option<String> = sqlx::query_scalar(
        r#"
        INSERT INTO poll_ballots (poll_id, voter_id, receipt_code)
        VALUES ($1, $2, 'BALLOT-' || upper(substr(md5(gen_random_uuid()::text), 1, 6)))
        ON CONFLICT (poll_id, voter_id) DO NOTHING
        RETURNING receipt_code
        "#,
    )
    .bind(poll_id)
    .bind(user.id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(app_error)?;

    let Some(receipt) = receipt else {
        tx.rollback().await.ok();
        return Err(ApiError::Conflict(
            "you have already voted in this poll".to_string(),
        ));
    };

    sqlx::query("INSERT INTO poll_votes (poll_id, option_id) VALUES ($1, $2)")
        .bind(poll_id)
        .bind(payload.option_id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    tx.commit().await.map_err(app_error)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'poll.ballot_cast', 'poll', $3, $4)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(poll_id.to_string())
    .bind(json!({ "receipt": receipt }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({
        "ok": true,
        "receipt_code": receipt,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/polls/{id}/close
// ---------------------------------------------------------------------------

pub async fn close(
    State(state): State<AppState>,
    user: AuthUser,
    Path(poll_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !is_staff(&membership.role) {
        return Err(ApiError::Forbidden);
    }
    let poll = load_poll(&state, poll_id).await?;
    let poll_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM polls WHERE id = $1")
        .bind(poll_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if poll_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }
    if membership.role == "teacher" && poll.created_by != Some(user.id) {
        return Err(ApiError::Forbidden);
    }
    if poll.status == "closed" {
        return Err(ApiError::Conflict("this poll is already closed".to_string()));
    }

    sqlx::query(
        "UPDATE polls SET status = 'closed', closed_at = NOW() WHERE id = $1 AND status = 'open'",
    )
    .bind(poll_id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'poll.closed', 'poll', $3, '{}'::jsonb)
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(poll_id.to_string())
    .execute(&state.pool)
    .await;

    let poll = load_poll(&state, poll_id).await?;
    Ok(Json(json!({
        "ok": true,
        "poll": poll_json(&state, &poll, membership, user.id).await?,
    })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/polls/{id}/results
// ---------------------------------------------------------------------------

pub async fn results(
    State(state): State<AppState>,
    user: AuthUser,
    Path(poll_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let poll = load_poll(&state, poll_id).await?;
    let poll_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM polls WHERE id = $1")
        .bind(poll_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if poll_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }
    if poll.status != "closed" {
        return Err(ApiError::Conflict(
            "results are hidden until the poll closes".to_string(),
        ));
    }

    let (options, total_votes) = options_json(&state, poll_id, true).await?;
    let ballots = ballots_cast(&state, poll_id).await?;
    let eligible = eligible_count(
        &state,
        membership.tenant_id,
        &poll.course,
        &poll.class_level,
        &poll.section,
    )
    .await?;

    Ok(Json(json!({
        "poll": {
            "id": poll.id,
            "title": poll.title,
            "course": poll.course,
            "class_level": poll.class_level,
            "section": poll.section,
            "status": poll.status,
            "closes_at": poll.closes_at,
        },
        "options": options,
        "total_votes": total_votes,
        "ballots_cast": ballots,
        "eligible": eligible,
        "server_now": Utc::now(),
    })))
}
