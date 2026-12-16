//! Question & answer paper vault.
//!
//! Teachers keep past/forecast paper sets (QP + answer key) private until
//! they publish them to a class. Students only ever see published papers
//! for their own college; teachers see their own plus the tenant-wide
//! archive. Publishing is audited because it releases material to a cohort.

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
        VALUES ($1, $2, $3, 'vault_paper', $4, $5)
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
struct PaperRow {
    id: Uuid,
    title: String,
    difficulty: String,
    target_class: String,
    qp_file_name: String,
    answer_key_file_name: String,
    status: String,
    published_to: Option<String>,
    created_at: DateTime<Utc>,
    teacher_id: Uuid,
    teacher_name: Option<String>,
}

fn paper_json(row: PaperRow) -> Value {
    json!({
        "id": row.id,
        "title": row.title,
        "difficulty": row.difficulty,
        "target_class": row.target_class,
        "qp_file_name": row.qp_file_name,
        "answer_key_file_name": row.answer_key_file_name,
        "status": row.status,
        "published_to": row.published_to,
        "created_at": row.created_at,
        "teacher_id": row.teacher_id,
        "teacher_name": row.teacher_name,
    })
}

const PAPER_SELECT: &str = r#"
    SELECT p.id, p.title, p.difficulty, p.target_class,
           p.qp_file_name, p.answer_key_file_name, p.status,
           p.published_to, p.created_at, p.teacher_id,
           u.full_name AS teacher_name
    FROM vault_papers p
    JOIN users u ON u.id = p.teacher_id
"#;

// ---------------------------------------------------------------------------
// GET /api/v1/vault
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    let staff = membership.role != "student";

    let rows = if staff {
        sqlx::query_as::<_, PaperRow>(&format!(
            "{PAPER_SELECT} WHERE p.tenant_id = $1 ORDER BY p.created_at DESC LIMIT 200"
        ))
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, PaperRow>(&format!(
            "{PAPER_SELECT} WHERE p.tenant_id = $1 AND p.status = 'published' ORDER BY p.published_at DESC NULLS LAST"
        ))
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows.into_iter().map(paper_json).collect();
    Ok(Json(json!({ "items": items, "role": membership.role })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/vault  (teacher / college admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct CreateBody {
    title: String,
    difficulty: String,
    target_class: String,
    qp_file_name: String,
    answer_key_file_name: String,
}

pub async fn create(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !matches!(membership.role.as_str(), "teacher" | "college_admin") {
        return Err(ApiError::Forbidden);
    }

    let title = body.title.trim();
    if title.is_empty() || title.len() > 255 {
        return Err(ApiError::validation("title is required (max 255 characters)"));
    }
    let difficulty = body.difficulty.trim();
    if !matches!(difficulty, "Easy" | "Medium" | "Hard" | "Previous Year") {
        return Err(ApiError::validation("difficulty must be Easy, Medium, Hard or Previous Year"));
    }
    let target_class = body.target_class.trim();
    if target_class.is_empty() || target_class.len() > 100 {
        return Err(ApiError::validation("target class is required"));
    }
    let qp = body.qp_file_name.trim();
    let key = body.answer_key_file_name.trim();
    if qp.is_empty() || key.is_empty() {
        return Err(ApiError::validation("both question paper and answer key file names are required"));
    }

    let id = Uuid::new_v4();
    sqlx::query(
        r#"
        INSERT INTO vault_papers
          (id, tenant_id, teacher_id, title, difficulty, target_class,
           qp_file_name, answer_key_file_name)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        "#,
    )
    .bind(id)
    .bind(membership.tenant_id)
    .bind(user.id)
    .bind(title)
    .bind(difficulty)
    .bind(target_class)
    .bind(qp)
    .bind(key)
    .execute(&state.pool)
    .await
    .map_err(app_error)?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "vault_paper.created",
        &id.to_string(),
        json!({ "title": title, "target_class": target_class }),
    )
    .await;

    Ok(Json(json!({
        "id": id,
        "title": title,
        "difficulty": difficulty,
        "target_class": target_class,
        "qp_file_name": qp,
        "answer_key_file_name": key,
        "status": "private",
        "created_at": Utc::now(),
    })))
}

// ---------------------------------------------------------------------------
// DELETE /api/v1/vault/{id}  (owner teacher or college admin)
// ---------------------------------------------------------------------------

pub async fn remove(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !matches!(membership.role.as_str(), "teacher" | "college_admin") {
        return Err(ApiError::Forbidden);
    }

    let owner_clause = if membership.role == "teacher" {
        " AND teacher_id = $3"
    } else {
        ""
    };
    let query = format!(
        "DELETE FROM vault_papers WHERE id = $1 AND tenant_id = $2{owner_clause} RETURNING id, title"
    );

    let row = if membership.role == "teacher" {
        sqlx::query(&query)
            .bind(id)
            .bind(membership.tenant_id)
            .bind(user.id)
            .fetch_optional(&state.pool)
            .await
    } else {
        sqlx::query(&query)
            .bind(id)
            .bind(membership.tenant_id)
            .fetch_optional(&state.pool)
            .await
    }
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("paper"))?;

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "vault_paper.deleted",
        &id.to_string(),
        json!({ "title": row.get::<String, _>("title") }),
    )
    .await;

    Ok(Json(json!({ "ok": true, "id": id })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/vault/{id}/publish  (teacher / college admin)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct PublishBody {
    /// Class slug to release the paper set to, e.g. "BCA-II-A".
    target_class: Option<String>,
}

pub async fn publish(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<PublishBody>,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;
    if !matches!(membership.role.as_str(), "teacher" | "college_admin") {
        return Err(ApiError::Forbidden);
    }

    // Teachers may only publish their own papers; admins may publish any.
    let owner_clause = if membership.role == "teacher" {
        " AND teacher_id = $4"
    } else {
        ""
    };

    let query = format!(
        r#"
        UPDATE vault_papers
        SET status = 'published', published_at = NOW(),
            published_to = COALESCE($2, target_class)
        WHERE id = $1 AND tenant_id = $3{owner_clause}
        RETURNING id, title, target_class, published_to
        "#
    );

    let row = if membership.role == "teacher" {
        sqlx::query(&query)
            .bind(id)
            .bind(body.target_class.as_deref())
            .bind(membership.tenant_id)
            .bind(user.id)
            .fetch_optional(&state.pool)
            .await
    } else {
        sqlx::query(&query)
            .bind(id)
            .bind(body.target_class.as_deref())
            .bind(membership.tenant_id)
            .fetch_optional(&state.pool)
            .await
    }
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("paper"))?;

    let published_to: Option<String> = row.get("published_to");

    audit(
        &state.pool,
        membership.tenant_id,
        user.id,
        "vault_paper.published",
        &id.to_string(),
        json!({ "title": row.get::<String, _>("title"), "published_to": published_to }),
    )
    .await;

    Ok(Json(json!({
        "ok": true,
        "id": id,
        "status": "published",
        "published_to": published_to,
    })))
}
