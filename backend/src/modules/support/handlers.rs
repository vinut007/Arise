//! Live Help Desk: every signed-in user chats with the EduPro Assistant
//! bot first; the conversation is simultaneously delivered to the platform
//! Super Admin inbox, where a human can reply, add internal notes and
//! resolve the request.
//!
//! Privacy rules enforced here (never trust the frontend):
//!   * requesters only ever see their own conversations;
//!   * `visibility = 'internal'` messages are filtered out for requesters;
//!   * only Super Admins send `sender_kind = 'admin'` messages or use the
//!     support-side statuses (`waiting_user`).

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::{FromRow, PgPool};
use uuid::Uuid;

use crate::auth::AuthUser;
use crate::error::ApiError;
use crate::state::AppState;

// ---------------------------------------------------------------------------
// EduPro Assistant — dedicated, non-login service account (see 0005_support)
// ---------------------------------------------------------------------------

const BOT_USER_ID: &str = "00000000-0000-4000-8000-000000000900";
const BOT_NAME: &str = "EduPro Assistant";

fn bot_user_id() -> Uuid {
    Uuid::parse_str(BOT_USER_ID).expect("bot account uuid is a constant")
}

// ---------------------------------------------------------------------------
// payloads & rows
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct CreateConversationPayload {
    subject: Option<String>,
    message: String,
    category: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub struct ChatMessagePayload {
    body: String,
    #[serde(default)]
    internal: bool,
}

#[derive(Debug, Deserialize)]
pub struct StatusPayload {
    status: String,
}

#[derive(Debug, Deserialize)]
pub struct ListQuery {
    status: Option<String>,
    q: Option<String>,
}

#[derive(Debug, FromRow, Serialize)]
struct ConversationRow {
    id: Uuid,
    user_id: Uuid,
    tenant_id: Option<Uuid>,
    tenant_name: Option<String>,
    requester_name: String,
    requester_email: String,
    requester_role: String,
    subject: String,
    category: String,
    priority: String,
    status: String,
    assigned_to: Option<Uuid>,
    assigned_name: Option<String>,
    last_message_at: DateTime<Utc>,
    last_sender_kind: String,
    last_message_body: Option<String>,
    user_unread_count: i32,
    admin_unread_count: i32,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

#[derive(Debug, FromRow, Serialize)]
struct MessageRow {
    id: Uuid,
    conversation_id: Uuid,
    sender_id: Option<Uuid>,
    sender_kind: String,
    sender_name: String,
    body: String,
    visibility: String,
    created_at: DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct ConversationDetail {
    conversation: ConversationRow,
    messages: Vec<MessageRow>,
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

fn app_error(e: sqlx::Error) -> ApiError {
    ApiError::Internal(e.into())
}

fn clean_text(raw: &str, max: usize, what: &str) -> Result<String, ApiError> {
    let cleaned = raw.trim();
    if cleaned.is_empty() {
        return Err(ApiError::validation(format!("{what} is required")));
    }
    if cleaned.chars().count() > max {
        return Err(ApiError::validation(format!(
            "{what} must be at most {max} characters"
        )));
    }
    Ok(cleaned.to_string())
}

fn actor_role(user: &AuthUser) -> String {
    if user.is_super_admin {
        return "super_admin".to_string();
    }
    for wanted in ["college_admin", "teacher", "student"] {
        if user
            .memberships
            .iter()
            .any(|m| m.status == "approved" && m.role == wanted)
        {
            return wanted.to_string();
        }
    }
    "member".to_string()
}

fn actor_tenant(user: &AuthUser) -> Option<Uuid> {
    user.memberships
        .iter()
        .find(|m| m.status == "approved")
        .map(|m| m.tenant_id)
        .or_else(|| user.memberships.first().map(|m| m.tenant_id))
}

fn classify_category(text_lower: &str, requested: Option<&str>) -> String {
    if let Some(raw) = requested {
        let v = raw.trim().to_lowercase();
        if ["account", "exam", "results", "approval", "technical", "other"].contains(&v.as_str()) {
            return v;
        }
    }
    let t = text_lower;
    if t.contains("login")
        || t.contains("password")
        || t.contains("sign in")
        || t.contains("sign-in")
        || t.contains("locked")
        || t.contains("account")
    {
        "account".to_string()
    } else if t.contains("exam")
        || t.contains("timer")
        || t.contains("autosave")
        || t.contains("submit")
        || t.contains("question")
    {
        "exam".to_string()
    } else if t.contains("result")
        || t.contains("mark")
        || t.contains("grade")
        || t.contains("rank")
        || t.contains("score")
    {
        "results".to_string()
    } else if t.contains("approv")
        || t.contains("enroll")
        || t.contains("member")
        || t.contains("college")
    {
        "approval".to_string()
    } else if t.contains("error")
        || t.contains("bug")
        || t.contains("broken")
        || t.contains("not working")
        || t.contains("cannot")
        || t.contains("can't")
        || t.contains("cant")
    {
        "technical".to_string()
    } else {
        "other".to_string()
    }
}

fn classify_priority(text_lower: &str) -> &'static str {
    let t = text_lower;
    if t.contains("urgent")
        || t.contains("emergency")
        || t.contains("blocked")
        || t.contains("cannot login")
        || t.contains("can't login")
        || t.contains("cant login")
        || t.contains("locked out")
        || t.contains("exam is down")
        || t.contains("deadline")
    {
        "urgent"
    } else if t.contains("error")
        || t.contains("fail")
        || t.contains("cannot")
        || t.contains("can't")
        || t.contains("not working")
        || t.contains("broken")
        || t.contains("wrong")
    {
        "high"
    } else if t.contains("when you can")
        || t.contains("minor")
        || t.contains("suggestion")
    {
        "low"
    } else {
        "normal"
    }
}

fn ticket_label(id: Uuid) -> String {
    id.to_string()[..8].to_uppercase()
}

fn bot_reply(category: &str, body: &str, conversation_id: Uuid) -> String {
    let t = body.to_lowercase();
    let ticket = ticket_label(conversation_id);
    let trimmed = t.trim();

    if trimmed == "hi" || trimmed == "hello" || trimmed == "hey" || trimmed == "hii" {
        return format!(
            "Hello, I’m {BOT_NAME}. I can help with sign-in, exams, results and approvals. \
             Ticket #{ticket} is open — describe your issue and the Platform Super Admin \
             also receives it live."
        );
    }
    if t.contains("thank") {
        return format!(
            "You’re welcome. Ticket #{ticket} stays here if anything else comes up — \
             just send another message in this chat."
        );
    }
    if t.contains("human")
        || t.contains("agent")
        || t.contains("super admin")
        || t.contains("real person")
        || t.contains("talk to someone")
    {
        return format!(
            "Of course — I’ve escalated ticket #{ticket} (priority noted) to the Platform \
             Super Admin’s live inbox. They’ll reply here directly. While you wait, add \
             any details that will help them act faster."
        );
    }

    let lead = format!(
        "Ticket #{ticket} recorded. I’ve also sent it live to the Platform Super Admin \
         inbox, so a human can join this same conversation."
    );
    match category {
        "account" => format!(
            "{lead}\n\nQuick checks first: use the exact email you registered with, watch \
             Caps Lock, and note that repeated failed sign-ins lock the account for \
             15 minutes. Please don’t share your password here — tell me your role and \
             the email on the account instead."
        ),
        "exam" => format!(
            "{lead}\n\nFor exam issues, the server clock and autosaved answers are the \
             source of truth, so nothing is lost when a tab closes. Please add the exam \
             title and roughly when it happened (started / timer / submit) so the Super \
             Admin can check the attempt straight away."
        ),
        "results" => format!(
            "{lead}\n\nResults appear once your college releases them; descriptive \
             answers can delay release until a teacher finishes rubric marking. Add the \
             exam title and when you submitted so the Super Admin can verify its status."
        ),
        "approval" => format!(
            "{lead}\n\nApprovals are handled by your college admin from the Members \
             queue. Add the applicant’s name/email if this is about a specific request \
             so it can be traced quickly."
        ),
        "technical" => format!(
            "{lead}\n\nPlease add the page you were on, what you clicked, the exact error \
             text (if any) and the time. That lets the Super Admin reproduce it fast."
        ),
        _ => format!(
            "{lead}\n\nAdd any helpful details here — exam or college name, who is \
             affected, and when it happened — and the Super Admin will pick it up in \
             this thread."
        ),
    }
}

async fn audit(
    pool: &PgPool,
    tenant_id: Option<Uuid>,
    actor_id: Uuid,
    action: &str,
    conversation_id: Uuid,
    details: Value,
) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'support_conversation', $4, $5)
        "#,
    )
    .bind(tenant_id)
    .bind(actor_id)
    .bind(action)
    .bind(conversation_id.to_string())
    .bind(details)
    .execute(pool)
    .await;
}

const CONVERSATION_SELECT: &str = r#"
    SELECT c.id, c.user_id, c.tenant_id, col.name AS tenant_name,
           c.requester_name, c.requester_email, c.requester_role,
           c.subject, c.category, c.priority, c.status,
           c.assigned_to, au.full_name AS assigned_name,
           c.last_message_at, c.last_sender_kind,
           last_msg.body AS last_message_body,
           c.user_unread_count, c.admin_unread_count,
           c.created_at, c.updated_at
    FROM support_conversations c
    LEFT JOIN colleges col ON col.id = c.tenant_id
    LEFT JOIN users au ON au.id = c.assigned_to
    LEFT JOIN LATERAL (
        SELECT m.body FROM support_messages m
        WHERE m.conversation_id = c.id AND ($2 OR m.visibility = 'user')
        ORDER BY m.seq DESC
        LIMIT 1
    ) last_msg ON TRUE
"#;

async fn load_conversation(
    pool: &PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<ConversationRow, ApiError> {
    let row = sqlx::query_as::<_, ConversationRow>(
        &format!("{CONVERSATION_SELECT} WHERE c.id = $3"),
    )
    .bind(user.id)
    .bind(user.is_super_admin)
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("support conversation"))?;
    assert_access(user, &row)?;
    Ok(row)
}

fn assert_access(user: &AuthUser, row: &ConversationRow) -> Result<(), ApiError> {
    if user.is_super_admin || row.user_id == user.id {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

async fn build_detail(
    pool: &PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<ConversationDetail, ApiError> {
    let conversation = load_conversation(pool, user, id).await?;
    let messages = sqlx::query_as::<_, MessageRow>(
        r#"
        SELECT id, conversation_id, sender_id, sender_kind, sender_name,
               body, visibility, created_at
        FROM support_messages
        WHERE conversation_id = $1 AND ($2 OR visibility = 'user')
        ORDER BY seq ASC
        "#,
    )
    .bind(id)
    .bind(user.is_super_admin)
    .fetch_all(pool)
    .await
    .map_err(app_error)?;
    Ok(ConversationDetail {
        conversation,
        messages,
    })
}

// ---------------------------------------------------------------------------
// GET /api/v1/support/conversations
// ---------------------------------------------------------------------------

pub async fn list_conversations(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListQuery>,
) -> Result<Json<Value>, ApiError> {
    let status = q
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && *s != "all")
        .map(String::from);
    let search = q.q.as_deref().unwrap_or("").trim().to_string();
    let pattern = format!("%{search}%");

    let rows = sqlx::query_as::<_, ConversationRow>(
        &format!(
            r#"
            {CONVERSATION_SELECT}
            WHERE ($2 OR c.user_id = $1)
              AND ($3::varchar IS NULL OR c.status = $3)
              AND (
                    $4 = '%%'
                    OR c.subject ILIKE $4
                    OR c.requester_name ILIKE $4
                    OR c.requester_email ILIKE $4
                    OR EXISTS (
                        SELECT 1 FROM support_messages m
                        WHERE m.conversation_id = c.id AND m.body ILIKE $4
                    )
                  )
            ORDER BY c.last_message_at DESC
            LIMIT 100
            "#,
            CONVERSATION_SELECT = CONVERSATION_SELECT
        ),
    )
    .bind(user.id)
    .bind(user.is_super_admin)
    .bind(status)
    .bind(pattern)
    .fetch_all(&state.pool)
    .await
    .map_err(app_error)?;

    Ok(Json(json!({
        "items": rows,
        "is_support_admin": user.is_super_admin,
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/support/conversations  (+ instant bot first response)
// ---------------------------------------------------------------------------

pub async fn create_conversation(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<CreateConversationPayload>,
) -> Result<Json<Value>, ApiError> {
    let message = clean_text(&payload.message, 5000, "message")?;
    let lower = message.to_lowercase();
    let category = classify_category(&lower, payload.category.as_deref());
    let priority = classify_priority(&lower);
    let subject = payload
        .subject
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            s.chars()
                .take(160)
                .collect::<String>()
        })
        .unwrap_or_else(|| {
            let first_line = message.lines().next().unwrap_or("Support request");
            let mut s: String = first_line.chars().take(72).collect();
            if first_line.chars().count() > 72 {
                s.push('…');
            }
            if s.trim().is_empty() {
                "Support request".to_string()
            } else {
                s.trim().to_string()
            }
        });

    let tenant_id = actor_tenant(&user);
    let role = actor_role(&user);

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    let conversation_id: Uuid = sqlx::query_scalar(
        r#"
        INSERT INTO support_conversations
            (user_id, tenant_id, requester_name, requester_email, requester_role,
             subject, category, priority, status,
             last_sender_kind, user_unread_count, admin_unread_count)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'waiting_support', 'user', 0, 1)
        RETURNING id
        "#,
    )
    .bind(user.id)
    .bind(tenant_id)
    .bind(&user.full_name)
    .bind(&user.email)
    .bind(&role)
    .bind(&subject)
    .bind(&category)
    .bind(priority)
    .fetch_one(&mut *tx)
    .await
    .map_err(app_error)?;

    sqlx::query(
        r#"
        INSERT INTO support_messages
            (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
        VALUES ($1, $2, 'user', $3, $4, 'user')
        "#,
    )
    .bind(conversation_id)
    .bind(user.id)
    .bind(&user.full_name)
    .bind(&message)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    let reply = bot_reply(&category, &message, conversation_id);
    sqlx::query(
        r#"
        INSERT INTO support_messages
            (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
        VALUES ($1, $2, 'bot', $3, $4, 'user')
        "#,
    )
    .bind(conversation_id)
    .bind(bot_user_id())
    .bind(BOT_NAME)
    .bind(&reply)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    sqlx::query(
        r#"
        UPDATE support_conversations
        SET last_message_at = clock_timestamp(),
            last_sender_kind = 'bot',
            user_unread_count = 1,
            admin_unread_count = 1
        WHERE id = $1
        "#,
    )
    .bind(conversation_id)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    tx.commit().await.map_err(app_error)?;

    audit(
        &state.pool,
        tenant_id,
        user.id,
        "support.conversation.created",
        conversation_id,
        json!({ "subject": subject, "category": category, "priority": priority }),
    )
    .await;

    let detail = build_detail(&state.pool, &user, conversation_id).await?;
    Ok(Json(json!(detail)))
}

// ---------------------------------------------------------------------------
// GET /api/v1/support/conversations/{id}
// ---------------------------------------------------------------------------

pub async fn get_conversation(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let detail = build_detail(&state.pool, &user, id).await?;
    Ok(Json(json!(detail)))
}

// ---------------------------------------------------------------------------
// POST /api/v1/support/conversations/{id}/messages
// ---------------------------------------------------------------------------

pub async fn add_message(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<ChatMessagePayload>,
) -> Result<Json<Value>, ApiError> {
    let conversation = load_conversation(&state.pool, &user, id).await?;
    let body = clean_text(&payload.body, 5000, "message")?;
    let is_admin = user.is_super_admin;

    if payload.internal && !is_admin {
        return Err(ApiError::Forbidden);
    }

    let reopened = matches!(conversation.status.as_str(), "resolved" | "closed")
        && !is_admin
        && !payload.internal;

    let admin_engaged: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM support_messages WHERE conversation_id = $1 AND sender_kind = 'admin')",
    )
    .bind(id)
    .fetch_one(&state.pool)
    .await
    .map_err(app_error)?;

    let mut tx = state.pool.begin().await.map_err(app_error)?;

    sqlx::query(
        r#"
        INSERT INTO support_messages
            (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
        VALUES ($1, $2, $3, $4, $5, $6)
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(if is_admin { "admin" } else { "user" })
    .bind(&user.full_name)
    .bind(&body)
    .bind(if payload.internal { "internal" } else { "user" })
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    if payload.internal {
        sqlx::query(
            r#"
            UPDATE support_conversations
            SET assigned_to = $2,
                last_message_at = clock_timestamp(),
                last_sender_kind = 'admin',
                admin_unread_count = 0
            WHERE id = $1
            "#,
        )
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    } else if is_admin {
        sqlx::query(
            r#"
            UPDATE support_conversations
            SET assigned_to = $2,
                status = 'waiting_user',
                last_message_at = clock_timestamp(),
                last_sender_kind = 'admin',
                user_unread_count = user_unread_count + 1,
                admin_unread_count = 0
            WHERE id = $1
            "#,
        )
        .bind(id)
        .bind(user.id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    } else {
        sqlx::query(
            r#"
            UPDATE support_conversations
            SET status = 'waiting_support',
                last_message_at = clock_timestamp(),
                last_sender_kind = 'user',
                user_unread_count = 0,
                admin_unread_count = admin_unread_count + 1
            WHERE id = $1
            "#,
        )
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
    }

    let mut last_kind = if is_admin { "admin" } else { "user" };

    if reopened {
        sqlx::query(
            r#"
            INSERT INTO support_messages
                (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
            VALUES ($1, NULL, 'system', 'EduPro Support', $2, 'user')
            "#,
        )
        .bind(id)
        .bind("This conversation was reopened by your follow-up message. The Platform Super Admin has been notified.")
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
        last_kind = "system";
    }

    // The bot only speaks when a human hasn't engaged yet (or on reopen),
    // so it never talks over the Super Admin mid-conversation.
    if !is_admin && !payload.internal && (reopened || !admin_engaged) {
        let reply = bot_reply(&conversation.category, &body, id);
        sqlx::query(
            r#"
            INSERT INTO support_messages
                (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
            VALUES ($1, $2, 'bot', $3, $4, 'user')
            "#,
        )
        .bind(id)
        .bind(bot_user_id())
        .bind(BOT_NAME)
        .bind(&reply)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;

        sqlx::query(
            r#"
            UPDATE support_conversations
            SET last_message_at = clock_timestamp(),
                last_sender_kind = 'bot',
                user_unread_count = 1
            WHERE id = $1
            "#,
        )
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(app_error)?;
        last_kind = "bot";
    }

    let _ = last_kind;
    tx.commit().await.map_err(app_error)?;

    if is_admin && !payload.internal {
        audit(
            &state.pool,
            conversation.tenant_id,
            user.id,
            "support.message.admin_reply",
            id,
            json!({ "ticket": ticket_label(id) }),
        )
        .await;
    }

    let detail = build_detail(&state.pool, &user, id).await?;
    Ok(Json(json!(detail)))
}

// ---------------------------------------------------------------------------
// POST /api/v1/support/conversations/{id}/status
// ---------------------------------------------------------------------------

pub async fn set_status(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<StatusPayload>,
) -> Result<Json<Value>, ApiError> {
    let conversation = load_conversation(&state.pool, &user, id).await?;
    let status = payload.status.trim().to_lowercase();
    if !matches!(
        status.as_str(),
        "open" | "waiting_support" | "waiting_user" | "resolved" | "closed"
    ) {
        return Err(ApiError::validation("invalid support status"));
    }
    let is_admin = user.is_super_admin;
    if !is_admin && !matches!(status.as_str(), "open" | "resolved" | "closed") {
        return Err(ApiError::Forbidden);
    }
    if conversation.status == status {
        let detail = build_detail(&state.pool, &user, id).await?;
        return Ok(Json(json!(detail)));
    }

    let system_body = match status.as_str() {
        "resolved" if is_admin => {
            "Marked as resolved by the Platform Super Admin. Reply here any time if the problem continues — the ticket will reopen automatically."
        }
        "resolved" => {
            "You marked this request as resolved. Reply here any time if it comes back."
        }
        "closed" if is_admin => {
            "Closed by the Platform Super Admin. Reply here any time to reopen it."
        }
        "closed" => "You closed this request. Reply here any time to reopen it.",
        "open" => "This request was reopened and sent back to the support queue.",
        "waiting_user" => "The support team is waiting for your reply.",
        _ => "Ticket status updated by the support team.",
    };

    let mut tx = state.pool.begin().await.map_err(app_error)?;
    sqlx::query(
        r#"
        UPDATE support_conversations
        SET status = $2,
            assigned_to = CASE WHEN $3 THEN $4 ELSE assigned_to END,
            admin_unread_count = CASE WHEN $3 THEN 0 ELSE admin_unread_count END,
            user_unread_count = CASE WHEN $3 THEN user_unread_count + 1 ELSE user_unread_count END,
            last_message_at = clock_timestamp(),
            last_sender_kind = 'system'
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(&status)
    .bind(is_admin)
    .bind(user.id)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    sqlx::query(
        r#"
        INSERT INTO support_messages
            (conversation_id, sender_id, sender_kind, sender_name, body, visibility)
        VALUES ($1, $2, 'system', 'EduPro Support', $3, 'user')
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(system_body)
    .execute(&mut *tx)
    .await
    .map_err(app_error)?;

    tx.commit().await.map_err(app_error)?;

    audit(
        &state.pool,
        conversation.tenant_id,
        user.id,
        "support.conversation.status",
        id,
        json!({ "from": conversation.status, "to": status }),
    )
    .await;

    let detail = build_detail(&state.pool, &user, id).await?;
    Ok(Json(json!(detail)))
}

// ---------------------------------------------------------------------------
// POST /api/v1/support/conversations/{id}/read
// ---------------------------------------------------------------------------

pub async fn mark_read(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let conversation = load_conversation(&state.pool, &user, id).await?;
    let is_admin = user.is_super_admin;
    let is_owner = conversation.user_id == user.id;
    sqlx::query(
        r#"
        UPDATE support_conversations
        SET admin_unread_count = CASE WHEN $2 THEN 0 ELSE admin_unread_count END,
            user_unread_count = CASE WHEN $3 THEN 0 ELSE user_unread_count END
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(is_admin)
    .bind(is_owner)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;
    Ok(Json(json!({ "ok": true })))
}
