//! Class doubt rooms and the faculty lounge.
//!
//! Access rules:
//!   * a student can only open the class room that matches their approved
//!     cohort (course / class / section) - never another section's room;
//!   * teachers and college admins can read and post in every class room of
//!     their own college plus the faculty lounge;
//!   * the faculty lounge is invisible to students;
//!   * unread counts are per user, based on their own `chat_room_reads` row.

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

#[derive(Debug, FromRow)]
struct RoomRow {
    id: Uuid,
    kind: String,
    name: String,
    course: Option<String>,
    class_level: Option<String>,
    section: Option<String>,
    subject: Option<String>,
}

async fn load_room(state: &AppState, room_id: Uuid) -> Result<RoomRow, ApiError> {
    sqlx::query_as::<_, RoomRow>(
        "SELECT id, kind, name, course, class_level, section, subject FROM chat_rooms WHERE id = $1",
    )
    .bind(room_id)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("chat room"))
}

/// Approved cohort of the calling student, if they are one.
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

fn cohort_matches(room: &RoomRow, cohort: &(String, String, String)) -> bool {
    let same = |a: &Option<String>, b: &str| {
        a.as_deref()
            .map(|v| v.trim().eq_ignore_ascii_case(b.trim()))
            .unwrap_or(false)
    };
    same(&room.course, &cohort.0)
        && same(&room.class_level, &cohort.1)
        && same(&room.section, &cohort.2)
}

fn can_access(
    room: &RoomRow,
    membership: &Membership,
    cohort: Option<&(String, String, String)>,
) -> bool {
    if room.kind == "faculty" {
        return matches!(membership.role.as_str(), "teacher" | "college_admin");
    }
    match membership.role.as_str() {
        "teacher" | "college_admin" => true,
        "student" => cohort.map(|c| cohort_matches(room, c)).unwrap_or(false),
        _ => false,
    }
}

// ---------------------------------------------------------------------------
// GET /api/v1/chat/rooms
// ---------------------------------------------------------------------------

pub async fn rooms(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let cohort = student_cohort(&state, user.id, membership.tenant_id).await?;

    let rows = sqlx::query(
        r#"
        SELECT r.id, r.kind, r.name, r.course, r.class_level, r.section, r.subject,
               (SELECT m.body FROM chat_messages m
                 WHERE m.room_id = r.id
                 ORDER BY m.created_at DESC LIMIT 1) AS last_body,
               (SELECT m.created_at FROM chat_messages m
                 WHERE m.room_id = r.id
                 ORDER BY m.created_at DESC LIMIT 1) AS last_at,
               (SELECT u.full_name FROM chat_messages m
                 JOIN users u ON u.id = m.sender_id
                 WHERE m.room_id = r.id
                 ORDER BY m.created_at DESC LIMIT 1) AS last_sender,
               (SELECT COUNT(*) FROM chat_messages m
                 WHERE m.room_id = r.id
                   AND m.sender_id <> $2
                   AND (rr.last_read_at IS NULL OR m.created_at > rr.last_read_at)) AS unread
        FROM chat_rooms r
        LEFT JOIN chat_room_reads rr
               ON rr.room_id = r.id AND rr.user_id = $2
        WHERE r.tenant_id = $1
        ORDER BY last_at DESC NULLS LAST, r.name
        "#,
    )
    .bind(membership.tenant_id)
    .bind(user.id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut out = Vec::new();
    for row in rows {
        let room = RoomRow {
            id: row.get("id"),
            kind: row.get("kind"),
            name: row.get("name"),
            course: row.get("course"),
            class_level: row.get("class_level"),
            section: row.get("section"),
            subject: row.get("subject"),
        };
        if !can_access(&room, membership, cohort.as_ref()) {
            continue;
        }
        // Staff only see subject rooms that have activity (otherwise the list
        // would be 80+ empty rows); students always see their own subjects.
        if !matches!(membership.role.as_str(), "student")
            && room.subject.is_some()
            && row.get::<Option<DateTime<Utc>>, _>("last_at").is_none()
        {
            continue;
        }
        out.push(json!({
            "id": room.id,
            "kind": room.kind,
            "name": room.name,
            "course": room.course,
            "class_level": room.class_level,
            "section": room.section,
            "subject": room.subject,
            "last_body": row.get::<Option<String>, _>("last_body"),
            "last_at": row.get::<Option<DateTime<Utc>>, _>("last_at"),
            "last_sender": row.get::<Option<String>, _>("last_sender"),
            "unread": row.get::<i64, _>("unread"),
        }));
    }

    Ok(Json(json!({
        "rooms": out,
        "role": membership.role,
        "tenant_name": membership.college_name,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/chat/rooms/{id}/messages
// ---------------------------------------------------------------------------

pub async fn messages(
    State(state): State<AppState>,
    user: AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let room = load_room(&state, room_id).await?;
    if room.kind == "faculty" && membership.role == "student" {
        return Err(ApiError::Forbidden);
    }
    // Tenant boundary: the room must belong to the caller's college.
    let room_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM chat_rooms WHERE id = $1")
        .bind(room_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if room_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }
    let cohort = student_cohort(&state, user.id, membership.tenant_id).await?;
    if !can_access(&room, membership, cohort.as_ref()) {
        return Err(ApiError::Forbidden);
    }

    let rows = sqlx::query(
        r#"
        SELECT m.id, m.body, m.created_at, m.sender_id, u.full_name AS sender_name
        FROM chat_messages m
        JOIN users u ON u.id = m.sender_id
        WHERE m.room_id = $1
        ORDER BY m.created_at DESC, m.seq DESC
        LIMIT 80
        "#,
    )
    .bind(room_id)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    let mut items = Vec::with_capacity(rows.len());
    for row in rows.into_iter().rev() {
        items.push(json!({
            "id": row.get::<Uuid, _>("id"),
            "body": row.get::<String, _>("body"),
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
            "sender_id": row.get::<Uuid, _>("sender_id"),
            "sender_name": row.get::<String, _>("sender_name"),
            "mine": row.get::<Uuid, _>("sender_id") == user.id,
        }));
    }

    Ok(Json(json!({
        "room": {
            "id": room.id,
            "kind": room.kind,
            "name": room.name,
            "course": room.course,
            "class_level": room.class_level,
            "section": room.section,
            "subject": room.subject,
        },
        "messages": items,
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/chat/rooms/{id}/messages
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct MessagePayload {
    #[serde(default)]
    body: String,
}

pub async fn send_message(
    State(state): State<AppState>,
    user: AuthUser,
    Path(room_id): Path<Uuid>,
    Json(payload): Json<MessagePayload>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let room = load_room(&state, room_id).await?;
    let room_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM chat_rooms WHERE id = $1")
        .bind(room_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if room_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }
    let cohort = student_cohort(&state, user.id, membership.tenant_id).await?;
    if !can_access(&room, membership, cohort.as_ref()) {
        return Err(ApiError::Forbidden);
    }

    let body = payload.body.trim().to_string();
    let len = body.chars().count();
    if len == 0 {
        return Err(ApiError::validation("message cannot be empty"));
    }
    if len > 2000 {
        return Err(ApiError::validation("message cannot exceed 2000 characters"));
    }

    let row = sqlx::query(
        r#"
        INSERT INTO chat_messages (room_id, sender_id, body)
        VALUES ($1, $2, $3)
        RETURNING id, created_at
        "#,
    )
    .bind(room_id)
    .bind(user.id)
    .bind(&body)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({
        "ok": true,
        "message": {
            "id": row.get::<Uuid, _>("id"),
            "body": body,
            "created_at": row.get::<DateTime<Utc>, _>("created_at"),
            "sender_id": user.id,
            "sender_name": user.full_name,
            "mine": true,
        },
        "server_now": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/chat/rooms/{id}/read
// ---------------------------------------------------------------------------

pub async fn mark_read(
    State(state): State<AppState>,
    user: AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let room = load_room(&state, room_id).await?;
    let room_tenant: Uuid = sqlx::query_scalar("SELECT tenant_id FROM chat_rooms WHERE id = $1")
        .bind(room_id)
        .fetch_one(&state.pool)
        .await
        .map_err(app_error)?;
    if room_tenant != membership.tenant_id {
        return Err(ApiError::Forbidden);
    }
    let cohort = student_cohort(&state, user.id, membership.tenant_id).await?;
    if !can_access(&room, membership, cohort.as_ref()) {
        return Err(ApiError::Forbidden);
    }

    sqlx::query(
        r#"
        INSERT INTO chat_room_reads (room_id, user_id, last_read_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (room_id, user_id)
        DO UPDATE SET last_read_at = NOW()
        "#,
    )
    .bind(room_id)
    .bind(user.id)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({ "ok": true })))
}
