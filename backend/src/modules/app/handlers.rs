//! Dashboard API: role-aware analytics, member management and college
//! approvals for the authenticated application.
//!
//! Every query here scopes by `tenant_id` explicitly (and RLS is the planned
//! second layer), so a college admin can only ever see their own college's
//! roster — the frontend never has to be trusted for that.

use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::{DateTime, Datelike, TimeDelta, Utc};
use rand::{distributions::Alphanumeric, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;

use crate::auth::{AuthUser, Membership};
use crate::error::ApiError;
use crate::state::AppState;

// ---------------------------------------------------------------------------
// role resolution
// ---------------------------------------------------------------------------

/// The user's primary role: super admin first, then the strongest approved
/// membership (admin > teacher > student). One user can hold several roles in
/// different colleges; the dashboard shows the strongest one for the demo.
fn primary_membership(user: &AuthUser) -> Option<&Membership> {
    ["college_admin", "teacher", "student"].iter().find_map(|role| {
        user.memberships
            .iter()
            .find(|m| m.status == "approved" && m.role == *role)
    })
}

fn role_label(user: &AuthUser) -> &'static str {
    if user.is_super_admin {
        return "super_admin";
    }
    match primary_membership(user) {
        Some(m) if m.role == "college_admin" => "college_admin",
        Some(m) if m.role == "teacher" => "teacher",
        Some(_) => "student",
        None => "member",
    }
}

// ---------------------------------------------------------------------------
// GET /api/v1/app/overview
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
struct PendingMember {
    id: Uuid,
    full_name: String,
    email: String,
    role: String,
    course: Option<String>,
    class: Option<String>,
    section: Option<String>,
    allow_public_ranking: bool,
    created_at: chrono::DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct PendingCollege {
    id: Uuid,
    name: String,
    slug: String,
    city: Option<String>,
    state: Option<String>,
    created_at: chrono::DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct ActivityItem {
    name: String,
    role: String,
    status: String,
    college: Option<String>,
    at: chrono::DateTime<Utc>,
}

#[derive(Debug, Serialize)]
struct MonthPoint {
    month: String,
    members: i64,
}

#[derive(Debug, Serialize)]
struct Slice {
    label: String,
    value: i64,
}

#[derive(Debug, Serialize)]
struct ClassRow {
    course: String,
    section: String,
    students: i64,
}

#[derive(Debug, Serialize)]
struct StudentRank {
    rank: i32,
    score: Option<f64>,
    max_score: Option<f64>,
    achievement: Option<String>,
    batch_year: String,
    course: String,
    class_section: Option<String>,
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/// Last 12 calendar months, oldest first, e.g. `["2026-01", …, "2026-12"]`.
fn last_12_months() -> Vec<String> {
    let now = Utc::now();
    let mut year = now.year();
    let mut month = now.month() as i32;
    let mut out = Vec::with_capacity(12);
    for _ in 0..12 {
        out.push(format!("{year:04}-{month:02}"));
        month -= 1;
        if month == 0 {
            month = 12;
            year -= 1;
        }
    }
    out.reverse();
    out
}

/// New-members-per-month series, zero-filled so charts never look broken.
async fn monthly_trend(
    pool: &sqlx::PgPool,
    tenant: Option<Uuid>,
) -> Result<Vec<MonthPoint>, ApiError> {
    let rows: Vec<(String, i64)> = sqlx::query_as(
        r#"
        SELECT to_char(date_trunc('month', created_at), 'YYYY-MM'), COUNT(*)::bigint
        FROM college_memberships
        WHERE created_at >= date_trunc('month', NOW()) - INTERVAL '11 months'
          AND ($1::uuid IS NULL OR tenant_id = $1)
        GROUP BY 1
        "#,
    )
    .bind(tenant)
    .fetch_all(pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    let lookup: std::collections::HashMap<String, i64> = rows.into_iter().collect();
    Ok(last_12_months()
        .into_iter()
        .map(|month| {
            let members = lookup.get(&month).copied().unwrap_or(0);
            MonthPoint { month, members }
        })
        .collect())
}

/// Students grouped by course (approved only).
async fn course_distribution(
    pool: &sqlx::PgPool,
    tenant: Option<Uuid>,
) -> Result<Vec<Slice>, ApiError> {
    let rows: Vec<(String, i64)> = sqlx::query_as(
        r#"
        SELECT COALESCE(requested_course, 'Unassigned'), COUNT(*)::bigint
        FROM college_memberships
        WHERE role = 'student' AND status = 'approved'
          AND ($1::uuid IS NULL OR tenant_id = $1)
        GROUP BY 1
        ORDER BY 2 DESC
        LIMIT 8
        "#,
    )
    .bind(tenant)
    .fetch_all(pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(rows
        .into_iter()
        .map(|(label, value)| Slice { label, value })
        .collect())
}

async fn pending_members(
    pool: &sqlx::PgPool,
    tenant: Uuid,
) -> Result<Vec<PendingMember>, ApiError> {
    let rows: Vec<(Uuid, String, String, String, Option<String>, Option<String>, Option<String>, bool, chrono::DateTime<Utc>)> =
        sqlx::query_as(
            r#"
            SELECT m.id, u.full_name, u.email, m.role,
                   m.requested_course, m.requested_class, m.requested_section,
                   m.allow_public_ranking, m.created_at
            FROM college_memberships m
            JOIN users u ON u.id = m.user_id
            WHERE m.tenant_id = $1 AND m.status = 'pending'
            ORDER BY m.created_at DESC
            LIMIT 8
            "#,
        )
        .bind(tenant)
        .fetch_all(pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(rows
        .into_iter()
        .map(|(id, full_name, email, role, course, class, section, allow, created_at)| {
            PendingMember {
                id,
                full_name,
                email,
                role,
                course,
                class,
                section,
                allow_public_ranking: allow,
                created_at,
            }
        })
        .collect())
}

async fn pending_colleges(pool: &sqlx::PgPool) -> Result<Vec<PendingCollege>, ApiError> {
    let rows: Vec<(Uuid, String, String, Option<String>, Option<String>, chrono::DateTime<Utc>)> =
        sqlx::query_as(
            r#"
            SELECT id, name, slug, city, state, created_at
            FROM colleges
            WHERE status = 'pending'
            ORDER BY created_at DESC
            LIMIT 8
            "#,
        )
        .fetch_all(pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(rows
        .into_iter()
        .map(|(id, name, slug, city, state, created_at)| PendingCollege {
            id,
            name,
            slug,
            city,
            state,
            created_at,
        })
        .collect())
}

/// Recent membership events — the "live activity feed".
async fn recent_activity(
    pool: &sqlx::PgPool,
    tenant: Option<Uuid>,
) -> Result<Vec<ActivityItem>, ApiError> {
    let rows: Vec<(String, String, String, Option<String>, chrono::DateTime<Utc>)> =
        sqlx::query_as(
            r#"
            SELECT u.full_name, m.role, m.status, c.name, m.created_at
            FROM college_memberships m
            JOIN users u ON u.id = m.user_id
            JOIN colleges c ON c.id = m.tenant_id
            WHERE ($1::uuid IS NULL OR m.tenant_id = $1)
            ORDER BY m.created_at DESC
            LIMIT 6
            "#,
        )
        .bind(tenant)
        .fetch_all(pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(rows
        .into_iter()
        .map(|(name, role, status, college, at)| ActivityItem {
            name,
            role,
            status,
            college,
            at,
        })
        .collect())
}

async fn classes_for(pool: &sqlx::PgPool, tenant: Uuid) -> Result<Vec<ClassRow>, ApiError> {
    let rows: Vec<(String, String, i64)> = sqlx::query_as(
        r#"
        SELECT COALESCE(requested_course, 'Unassigned'),
               COALESCE(requested_section, '—'),
               COUNT(*)::bigint
        FROM college_memberships
        WHERE tenant_id = $1 AND role = 'student' AND status = 'approved'
        GROUP BY 1, 2
        ORDER BY 1, 2
        "#,
    )
    .bind(tenant)
    .fetch_all(pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(rows
        .into_iter()
        .map(|(course, section, students)| ClassRow {
            course,
            section,
            students,
        })
        .collect())
}

pub async fn overview(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let role = role_label(&user);
    let primary = primary_membership(&user).cloned();

    let mut payload = json!({
        "role": role,
        "user": {
            "id": user.id,
            "email": user.email,
            "full_name": user.full_name,
            "is_super_admin": user.is_super_admin,
        },
    });

    if user.is_super_admin {
        let (total, approved, pending): (i64, i64, i64) = sqlx::query_as(
            r#"
            SELECT COUNT(*),
                   COUNT(*) FILTER (WHERE status = 'approved'),
                   COUNT(*) FILTER (WHERE status = 'pending')
            FROM colleges
            "#,
        )
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        let students: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM college_memberships WHERE role = 'student' AND status = 'approved'",
        )
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        let teachers: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM college_memberships WHERE role = 'teacher' AND status = 'approved'",
        )
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        payload["tenant"] = Value::Null;
        payload["stats"] = json!({
            "colleges_total": total,
            "colleges_approved": approved,
            "colleges_pending": pending,
            "students": students,
            "teachers": teachers,
            "pending_members": 0,
            "opted_in": 0,
        });
        payload["pending_colleges"] =
            serde_json::to_value(pending_colleges(&state.pool).await?).unwrap();
        payload["trend"] = serde_json::to_value(monthly_trend(&state.pool, None).await?).unwrap();
        payload["distribution"] =
            serde_json::to_value(course_distribution(&state.pool, None).await?).unwrap();
        payload["activity"] =
            serde_json::to_value(recent_activity(&state.pool, None).await?).unwrap();
    } else if let Some(m) = primary {
        let tenant = m.tenant_id;

        let (students, teachers, pending, opted_in): (i64, i64, i64, i64) = sqlx::query_as(
            r#"
            SELECT COUNT(*) FILTER (WHERE role = 'student' AND status = 'approved'),
                   COUNT(*) FILTER (WHERE role = 'teacher' AND status = 'approved'),
                   COUNT(*) FILTER (WHERE status = 'pending'),
                   COUNT(*) FILTER (WHERE role = 'student' AND status = 'approved'
                                      AND allow_public_ranking)
            FROM college_memberships
            WHERE tenant_id = $1
            "#,
        )
        .bind(tenant)
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        payload["tenant"] = json!({
            "id": tenant,
            "name": m.college_name,
            "slug": m.college_slug,
            "role": m.role,
            "institutional_id": m.institutional_id,
        });
        payload["stats"] = json!({
            "colleges_total": 1,
            "colleges_approved": 1,
            "colleges_pending": 0,
            "students": students,
            "teachers": teachers,
            "pending_members": pending,
            "opted_in": opted_in,
        });
        payload["pending_colleges"] = json!([]);
        payload["trend"] =
            serde_json::to_value(monthly_trend(&state.pool, Some(tenant)).await?).unwrap();
        payload["distribution"] =
            serde_json::to_value(course_distribution(&state.pool, Some(tenant)).await?).unwrap();
        payload["activity"] =
            serde_json::to_value(recent_activity(&state.pool, Some(tenant)).await?).unwrap();

        // Only admins get the approval queue; teachers/students get classes.
        if role == "college_admin" {
            payload["pending_members"] =
                serde_json::to_value(pending_members(&state.pool, tenant).await?).unwrap();
        } else {
            payload["pending_members"] = json!([]);
        }

        if role == "teacher" {
            payload["classes"] =
                serde_json::to_value(classes_for(&state.pool, tenant).await?).unwrap();
        }

        if role == "student" {
            let membership: Option<(
                Uuid,
                Option<String>,
                Option<String>,
                Option<String>,
                Option<String>,
                bool,
            )> = sqlx::query_as(
                r#"
                SELECT id, institutional_id, requested_course, requested_class,
                       requested_section, allow_public_ranking
                FROM college_memberships
                WHERE tenant_id = $1 AND user_id = $2
                "#,
            )
            .bind(tenant)
            .bind(user.id)
            .fetch_optional(&state.pool)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;

            if let Some((id, inst, course, class, section, allow)) = membership {
                payload["membership"] = json!({
                    "id": id,
                    "institutional_id": inst,
                    "course": course,
                    "class": class,
                    "section": section,
                    "allow_public_ranking": allow,
                });

                let rank: Option<(i32, Option<f64>, Option<f64>, Option<String>, String, String, Option<String>)> =
                    sqlx::query_as(
                        r#"
                        SELECT rank, score::float8, max_score::float8, achievement,
                               batch_year, course, class_section
                        FROM top_students
                        WHERE membership_id = $1 AND status = 'published'
                        ORDER BY created_at DESC
                        LIMIT 1
                        "#,
                    )
                    .bind(id)
                    .fetch_optional(&state.pool)
                    .await
                    .map_err(|e| ApiError::Internal(e.into()))?;

                payload["rank"] = match rank {
                    Some((rank, score, max_score, achievement, batch_year, course, class_section)) => {
                        serde_json::to_value(StudentRank {
                            rank,
                            score,
                            max_score,
                            achievement,
                            batch_year,
                            course,
                            class_section,
                        })
                        .unwrap()
                    }
                    None => Value::Null,
                };
            }
        }
    }

    Ok(Json(payload))
}

// ---------------------------------------------------------------------------
// GET /api/v1/app/members
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct MembersQuery {
    pub tenant_id: Option<Uuid>,
    pub status: Option<String>,
    pub role: Option<String>,
    pub q: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
struct MemberRow {
    id: Uuid,
    user_id: Uuid,
    full_name: String,
    email: String,
    role: String,
    status: String,
    institutional_id: Option<String>,
    course: Option<String>,
    class: Option<String>,
    section: Option<String>,
    allow_public_ranking: bool,
    employee_id: Option<String>,
    department: Option<String>,
    designation: Option<String>,
    qualification: Option<String>,
    group_id: Option<Uuid>,
    created_at: chrono::DateTime<Utc>,
}

/// Apply the shared WHERE filters to both the count and the page query.
fn apply_member_filters(
    qb: &mut sqlx::QueryBuilder<'_, sqlx::Postgres>,
    status: &str,
    role: &str,
    search: &str,
) {
    if status != "all" {
        qb.push(" AND m.status = ").push_bind(status.to_string());
    }
    if role != "all" {
        qb.push(" AND m.role = ").push_bind(role.to_string());
    }
    if !search.is_empty() {
        let like = format!("%{search}%");
        qb.push(" AND (u.full_name ILIKE ")
            .push_bind(like.clone())
            .push(" OR u.email ILIKE ")
            .push_bind(like)
            .push(" OR m.institutional_id ILIKE ")
            .push_bind(format!("%{search}%"))
            .push(")");
    }
}

pub async fn members(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<MembersQuery>,
) -> Result<Json<Value>, ApiError> {
    // Resolve which tenant this request may read.
    let tenant = if user.is_super_admin {
        q.tenant_id
            .ok_or_else(|| ApiError::validation("tenant_id is required for platform admins"))?
    } else {
        primary_membership(&user)
            .filter(|m| m.role == "college_admin")
            .map(|m| m.tenant_id)
            .ok_or(ApiError::Forbidden)?
    };

    let status = q.status.as_deref().unwrap_or("all");
    let role = q.role.as_deref().unwrap_or("all");
    let search = q.q.as_deref().unwrap_or("").trim().to_string();
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(10).clamp(1, 50);
    let offset = (page - 1) * page_size;

    let mut count_qb = sqlx::QueryBuilder::<sqlx::Postgres>::new(
        "SELECT COUNT(*)::bigint FROM college_memberships m \
         JOIN users u ON u.id = m.user_id WHERE m.tenant_id = ",
    );
    count_qb.push_bind(tenant);
    apply_member_filters(&mut count_qb, status, role, &search);
    let total: i64 = count_qb
        .build_query_scalar()
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    let mut qb = sqlx::QueryBuilder::<sqlx::Postgres>::new(
        r#"
        SELECT m.id, m.user_id, u.full_name, u.email, m.role, m.status,
               m.institutional_id, m.requested_course AS course,
               m.requested_class AS class, m.requested_section AS section,
               m.allow_public_ranking, m.employee_id, m.department,
               m.designation, m.qualification, m.group_id, m.created_at
        FROM college_memberships m
        JOIN users u ON u.id = m.user_id
        WHERE m.tenant_id =
        "#,
    );
    qb.push_bind(tenant);
    apply_member_filters(&mut qb, status, role, &search);
    qb.push(" ORDER BY CASE m.status WHEN 'pending' THEN 0 ELSE 1 END, m.created_at DESC");
    qb.push(" LIMIT ")
        .push_bind(page_size)
        .push(" OFFSET ")
        .push_bind(offset);

    let rows: Vec<MemberRow> = qb
        .build_query_as()
        .fetch_all(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(Json(json!({
        "items": rows,
        "total": total,
        "page": page,
        "page_size": page_size,
        "pages": (total as f64 / page_size as f64).ceil() as i64,
    })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/app/members/{id}/approve | reject
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct DecisionBody {
    pub note: Option<String>,
}

/// Build `SCET-STU-000123` style institutional IDs from the college name.
fn college_code(name: &str) -> String {
    let code: String = name
        .split_whitespace()
        .filter(|w| {
            !matches!(
                w.to_ascii_lowercase().as_str(),
                "of" | "and" | "the" | "&" | "for" | "college" | "university" | "institute"
            )
        })
        .filter_map(|w| w.chars().next())
        .map(|c| c.to_ascii_uppercase())
        .collect();
    if code.is_empty() {
        "EDU".to_string()
    } else {
        code
    }
}

pub async fn approve_member(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    body: Option<Json<DecisionBody>>,
) -> Result<Json<Value>, ApiError> {
    let row: Option<(Uuid, String, Option<String>, String, String, Uuid, Option<Uuid>)> =
        sqlx::query_as(
            r#"
        SELECT m.tenant_id, m.role, m.institutional_id, c.name, c.slug,
               m.user_id, m.group_id
        FROM college_memberships m
        JOIN colleges c ON c.id = m.tenant_id
        WHERE m.id = $1
        "#,
        )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    let (tenant, role, existing_id, college_name, _slug, member_user_id, member_group_id) =
        row.ok_or_else(|| ApiError::not_found("membership"))?;

    if !user.is_admin_of(tenant) {
        return Err(ApiError::Forbidden);
    }

    // Keep newly issued IDs consistent with the institution's existing IDs
    // (e.g. SUNC-...) instead of deriving a different code from the name.
    let prefix: Option<String> = sqlx::query_scalar(
        r#"
        SELECT split_part(institutional_id, '-', 1)
        FROM college_memberships
        WHERE tenant_id = $1 AND institutional_id IS NOT NULL AND institutional_id <> ''
        ORDER BY institutional_id
        LIMIT 1
        "#,
    )
    .bind(tenant)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    let prefix = prefix.unwrap_or_else(|| college_code(&college_name));

    let institutional_id = match existing_id {
        Some(inst) => inst,
        None => {
            let seq: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM college_memberships WHERE tenant_id = $1",
            )
            .bind(tenant)
            .fetch_one(&state.pool)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            let role_code = match role.as_str() {
                "teacher" => "TCH",
                "college_admin" => "ADM",
                _ => "STU",
            };
            format!(
                "{}-{}-{:05}",
                prefix,
                role_code,
                seq + 1
            )
        }
    };

    let note = body.as_ref().and_then(|Json(b)| b.note.clone());

    sqlx::query(
        r#"
        UPDATE college_memberships
        SET status = 'approved',
            institutional_id = $2,
            decided_by = $3,
            decided_at = NOW(),
            decision_note = COALESCE($4, decision_note)
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(&institutional_id)
    .bind(user.id)
    .bind(note)
    .execute(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    // Activation: registration flows create accounts suspended until an
    // approval exists. Approving the membership activates the login.
    sqlx::query("UPDATE users SET status = 'active' WHERE id = $1")
        .bind(member_user_id)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    // Invitation flow: approving here (College Admin) also approves the
    // linked group enrollment request and creates the enrollment.
    if let Some(gid) = member_group_id {
        sqlx::query(
            r#"
            UPDATE enrollment_requests
            SET status = 'approved', decided_by = $2, decided_at = NOW()
            WHERE membership_id = $1 AND status = 'pending'
            "#,
        )
        .bind(id)
        .bind(user.id)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        sqlx::query(
            r#"
            INSERT INTO enrollments (tenant_id, group_id, user_id, status, enrolled_by)
            VALUES ($1, $2, $3, 'active', $4)
            ON CONFLICT (group_id, user_id) WHERE status = 'active' DO NOTHING
            "#,
        )
        .bind(tenant)
        .bind(gid)
        .bind(member_user_id)
        .bind(user.id)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
    }

    audit_member(&state, tenant, &user, id, "membership.approved").await;

    Ok(Json(json!({
        "ok": true,
        "membership_id": id,
        "institutional_id": institutional_id,
    })))
}

pub async fn reject_member(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    body: Option<Json<DecisionBody>>,
) -> Result<Json<Value>, ApiError> {
    let row: Option<(Uuid, Option<Uuid>)> = sqlx::query_as(
        "SELECT tenant_id, group_id FROM college_memberships WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    let (tenant, group_id) = row.ok_or_else(|| ApiError::not_found("membership"))?;

    if !user.is_admin_of(tenant) {
        return Err(ApiError::Forbidden);
    }

    let note = body.as_ref().and_then(|Json(b)| b.note.clone());

    sqlx::query(
        r#"
        UPDATE college_memberships
        SET status = 'rejected', decided_by = $2, decided_at = NOW(),
            decision_note = COALESCE($3, decision_note)
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(note)
    .execute(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    // Invitation flow: keep the linked enrollment request in sync.
    if group_id.is_some() {
        sqlx::query(
            r#"
            UPDATE enrollment_requests
            SET status = 'rejected', decided_by = $2, decided_at = NOW()
            WHERE membership_id = $1 AND status = 'pending'
            "#,
        )
        .bind(id)
        .bind(user.id)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
    }

    audit_member(&state, tenant, &user, id, "membership.rejected").await;

    Ok(Json(json!({ "ok": true })))
}

async fn audit_member(
    state: &AppState,
    tenant: Uuid,
    user: &AuthUser,
    target: Uuid,
    action: &str,
) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, ip_address)
        VALUES ($1, $2, $3, 'college_membership', $4::text, NULL)
        "#,
    )
    .bind(tenant)
    .bind(user.id)
    .bind(action)
    .bind(target.to_string())
    .execute(&state.pool)
    .await;
}

// ---------------------------------------------------------------------------
// GET /api/v1/app/colleges (platform admin)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, sqlx::FromRow)]
struct CollegeRow {
    id: Uuid,
    name: String,
    slug: String,
    city: Option<String>,
    state: Option<String>,
    status: String,
    public_visible: bool,
    students: i64,
    teachers: i64,
    created_at: chrono::DateTime<Utc>,
}

pub async fn colleges(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    if !user.is_super_admin {
        return Err(ApiError::Forbidden);
    }

    let rows: Vec<CollegeRow> = sqlx::query_as::<_, CollegeRow>(
        r#"
        SELECT c.id, c.name, c.slug, c.city, c.state, c.status, c.public_visible,
               (SELECT COUNT(*) FROM college_memberships m
                 WHERE m.tenant_id = c.id AND m.role = 'student'
                   AND m.status = 'approved')::bigint AS students,
               (SELECT COUNT(*) FROM college_memberships m
                 WHERE m.tenant_id = c.id AND m.role = 'teacher'
                   AND m.status = 'approved')::bigint AS teachers,
               c.created_at
        FROM colleges c
        ORDER BY CASE c.status WHEN 'pending' THEN 0 ELSE 1 END, c.created_at DESC
        LIMIT 100
        "#,
    )
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    Ok(Json(json!({ "items": rows })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/app/colleges/{id}/approve (platform admin)
// ---------------------------------------------------------------------------

pub async fn approve_college(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    if !user.is_super_admin {
        return Err(ApiError::Forbidden);
    }

    let college: Option<(String, Option<String>)> = sqlx::query_as(
        "SELECT name, college_code FROM colleges WHERE id = $1",
    )
    .bind(id)
    .fetch_optional(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    let (college_name, existing_code) =
        college.ok_or_else(|| ApiError::not_found("college"))?;

    let platform_code = match existing_code {
        Some(code) => code,
        None => {
            let seq: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM colleges WHERE college_code IS NOT NULL",
            )
            .fetch_one(&state.pool)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            format!("EDU-COL-{:05}", seq + 1)
        }
    };

    let affected = sqlx::query(
        r#"
        UPDATE colleges
        SET status = 'approved', public_visible = TRUE,
            approved_at = COALESCE(approved_at, NOW()),
            college_code = $2,
            rejection_reason = NULL
        WHERE id = $1 AND status IN ('pending', 'needs_information')
        "#,
    )
    .bind(id)
    .bind(&platform_code)
    .execute(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    if affected.rows_affected() == 0 {
        return Err(ApiError::Conflict(
            "only pending applications can be approved".into(),
        ));
    }

    // Activate the College Admin account(s) created at registration:
    // approve their memberships, mint institutional IDs, unlock login.
    let admins: Vec<(Uuid, Uuid, Option<String>)> = sqlx::query_as(
        r#"
        SELECT id, user_id, institutional_id FROM college_memberships
        WHERE tenant_id = $1 AND role = 'college_admin' AND status = 'pending'
        "#,
    )
    .bind(id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    for (membership_id, admin_user_id, existing_inst) in admins {
        let institutional_id = match existing_inst {
            Some(inst) => inst,
            None => {
                let seq: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM college_memberships WHERE tenant_id = $1",
                )
                .bind(id)
                .fetch_one(&state.pool)
                .await
                .map_err(|e| ApiError::Internal(e.into()))?;
                format!("{}-ADM-{:05}", college_code(&college_name), seq + 1)
            }
        };
        sqlx::query(
            r#"
            UPDATE college_memberships
            SET status = 'approved', institutional_id = $2,
                decided_by = $3, decided_at = NOW()
            WHERE id = $1
            "#,
        )
        .bind(membership_id)
        .bind(&institutional_id)
        .bind(user.id)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

        sqlx::query("UPDATE users SET status = 'active' WHERE id = $1")
            .bind(admin_user_id)
            .execute(&state.pool)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
    }

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'college.approved', 'college', $1::text, $3)
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(json!({ "college_code": platform_code }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({ "ok": true, "college_code": platform_code })))
}

// ---------------------------------------------------------------------------
// POST /api/v1/app/colleges/{id}/request-info (platform admin)
// ---------------------------------------------------------------------------

pub async fn request_college_info(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    body: Option<Json<DecisionBody>>,
) -> Result<Json<Value>, ApiError> {
    if !user.is_super_admin {
        return Err(ApiError::Forbidden);
    }
    let note = body.as_ref().and_then(|Json(b)| b.note.clone());
    let affected = sqlx::query(
        r#"
        UPDATE colleges
        SET status = 'needs_information',
            rejection_reason = COALESCE($2, rejection_reason)
        WHERE id = $1 AND status = 'pending'
        "#,
    )
    .bind(id)
    .bind(note.as_deref())
    .execute(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    if affected.rows_affected() == 0 {
        return Err(ApiError::not_found("pending college"));
    }

    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, 'college.info_requested', 'college', $1::text, $3)
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(json!({ "note": note }))
    .execute(&state.pool)
    .await;

    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// Classroom groups + QR invitations (teachers)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
struct ClassGroupRow {
    id: Uuid,
    tenant_id: Uuid,
    tenant_name: String,
    teacher_id: Uuid,
    teacher_name: String,
    group_code: String,
    course: String,
    class_level: String,
    section: String,
    subject: Option<String>,
    scope: String,
    max_students: i32,
    invite_token: String,
    invite_expires_at: DateTime<Utc>,
    is_active: bool,
    pending_count: i64,
    approved_count: i64,
    created_at: DateTime<Utc>,
    updated_at: DateTime<Utc>,
}

const GROUP_SELECT: &str = r#"
    SELECT g.id, g.tenant_id, c.name AS tenant_name,
           g.teacher_id, u.full_name AS teacher_name,
           g.group_code, g.course, g.class_level, g.section, g.subject,
           g.scope, g.max_students, g.invite_token, g.invite_expires_at,
           g.is_active,
           (SELECT COUNT(*) FROM enrollment_requests r
            WHERE r.group_id = g.id AND r.status = 'pending')::bigint AS pending_count,
           (SELECT COUNT(*) FROM enrollments e
            WHERE e.group_id = g.id AND e.status = 'active')::bigint AS approved_count,
           g.created_at, g.updated_at
    FROM class_groups g
    JOIN colleges c ON c.id = g.tenant_id
    JOIN users u ON u.id = g.teacher_id
"#;

fn new_invite_token() -> String {
    rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(10)
        .map(char::from)
        .collect()
}

fn required_text(v: &str, max: usize, what: &str) -> Result<String, ApiError> {
    let t = v.trim();
    if t.is_empty() || t.chars().count() > max {
        return Err(ApiError::validation(format!("{what} is required")));
    }
    Ok(t.to_string())
}

fn admin_tenants(user: &AuthUser) -> Vec<Uuid> {
    user.memberships
        .iter()
        .filter(|m| m.status == "approved" && m.role == "college_admin")
        .map(|m| m.tenant_id)
        .collect()
}

fn group_access(user: &AuthUser, row: &ClassGroupRow) -> Result<(), ApiError> {
    if user.is_super_admin || row.teacher_id == user.id || user.is_admin_of(row.tenant_id) {
        Ok(())
    } else {
        Err(ApiError::Forbidden)
    }
}

async fn load_group(
    pool: &sqlx::PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<ClassGroupRow, ApiError> {
    let row = sqlx::query_as::<_, ClassGroupRow>(&format!("{GROUP_SELECT} WHERE g.id = $1"))
        .bind(id)
        .fetch_optional(pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?
        .ok_or_else(|| ApiError::not_found("class group"))?;
    group_access(user, &row)?;
    Ok(row)
}

async fn audit_group(
    pool: &sqlx::PgPool,
    tenant_id: Uuid,
    actor_id: Uuid,
    action: &str,
    group_id: Uuid,
    details: Value,
) {
    let _ = sqlx::query(
        r#"
        INSERT INTO audit_logs (tenant_id, actor_id, action, entity_type, entity_id, new_value)
        VALUES ($1, $2, $3, 'class_group', $4::text, $5)
        "#,
    )
    .bind(tenant_id)
    .bind(actor_id)
    .bind(action)
    .bind(group_id.to_string())
    .bind(details)
    .execute(pool)
    .await;
}

pub async fn list_class_groups(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let rows = sqlx::query_as::<_, ClassGroupRow>(
        &format!("{GROUP_SELECT} WHERE ($1 OR g.teacher_id = $2 OR g.tenant_id = ANY($3)) ORDER BY g.created_at DESC LIMIT 200"),
    )
    .bind(user.is_super_admin)
    .bind(user.id)
    .bind(admin_tenants(&user))
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    Ok(Json(json!({ "items": rows })))
}

#[derive(Debug, Deserialize)]
pub struct CreateClassGroupPayload {
    course: String,
    class_level: String,
    section: Option<String>,
    subject: Option<String>,
    scope: Option<String>,
    max_students: Option<i32>,
    expires_in_days: Option<i64>,
}

pub async fn create_class_group(
    State(state): State<AppState>,
    user: AuthUser,
    Json(payload): Json<CreateClassGroupPayload>,
) -> Result<Json<Value>, ApiError> {
    let course = required_text(&payload.course, 150, "course")?;
    let class_level = required_text(&payload.class_level, 50, "class / academic year")?;
    let section = payload
        .section
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("A")
        .to_string();
    let scope_raw = payload
        .scope
        .as_deref()
        .unwrap_or("subject")
        .trim()
        .to_lowercase();
    if scope_raw != "subject" && scope_raw != "class" {
        return Err(ApiError::validation("scope must be subject or class"));
    }
    let subject = payload
        .subject
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from);
    if scope_raw == "subject" && subject.is_none() {
        return Err(ApiError::validation("subject is required for subject-scoped groups"));
    }
    let max_students = payload.max_students.unwrap_or(60);
    if !(1..=500).contains(&max_students) {
        return Err(ApiError::validation("maximum students must be between 1 and 500"));
    }
    let days = payload.expires_in_days.unwrap_or(30).clamp(1, 365);
    let expires_at = Utc::now() + TimeDelta::days(days);

    // The creator needs an approved teacher (or college-admin) membership.
    let tenant_id = user
        .memberships
        .iter()
        .find(|m| m.status == "approved" && (m.role == "teacher" || m.role == "college_admin"))
        .map(|m| m.tenant_id)
        .ok_or(ApiError::Forbidden)?;

    let mut created: Option<Uuid> = None;
    for _ in 0..5 {
        let seq: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM class_groups")
            .fetch_one(&state.pool)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
        let code = format!("EDU-GRP-{:05}", seq + 1);
        let insert = sqlx::query_scalar::<_, Uuid>(
            r#"
            INSERT INTO class_groups
                (tenant_id, teacher_id, group_code, course, class_level, section,
                 subject, scope, max_students, invite_token, invite_expires_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
            RETURNING id
            "#,
        )
        .bind(tenant_id)
        .bind(user.id)
        .bind(&code)
        .bind(&course)
        .bind(&class_level)
        .bind(&section)
        .bind(&subject)
        .bind(&scope_raw)
        .bind(max_students)
        .bind(new_invite_token())
        .bind(expires_at)
        .fetch_one(&state.pool)
        .await;
        match insert {
            Ok(id) => {
                created = Some(id);
                break;
            }
            Err(sqlx::Error::Database(db)) if db.is_unique_violation() => continue,
            Err(e) => return Err(ApiError::Internal(e.into())),
        }
    }
    let group_id = created.ok_or_else(|| {
        ApiError::Internal(anyhow::anyhow!("could not allocate a unique group code"))
    })?;

    audit_group(
        &state.pool,
        tenant_id,
        user.id,
        "class_group.created",
        group_id,
        json!({ "course": course, "class": class_level, "section": section, "scope": scope_raw }),
    )
    .await;

    let row = load_group(&state.pool, &user, group_id).await?;
    Ok(Json(json!(row)))
}

#[derive(Debug, Deserialize)]
pub struct RegeneratePayload {
    expires_in_days: Option<i64>,
}

pub async fn regenerate_class_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    body: Option<Json<RegeneratePayload>>,
) -> Result<Json<Value>, ApiError> {
    let row = load_group(&state.pool, &user, id).await?;
    let days = body
        .as_ref()
        .and_then(|Json(b)| b.expires_in_days)
        .unwrap_or(30)
        .clamp(1, 365);
    sqlx::query(
        r#"
        UPDATE class_groups
        SET invite_token = $2, invite_expires_at = $3, is_active = TRUE
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(new_invite_token())
    .bind(Utc::now() + TimeDelta::days(days))
    .execute(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    audit_group(&state.pool, row.tenant_id, user.id, "class_group.invite_regenerated", id, json!({})).await;
    let updated = load_group(&state.pool, &user, id).await?;
    Ok(Json(json!(updated)))
}

#[derive(Debug, Deserialize)]
pub struct TogglePayload {
    active: bool,
}

pub async fn toggle_class_group(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    Json(payload): Json<TogglePayload>,
) -> Result<Json<Value>, ApiError> {
    let row = load_group(&state.pool, &user, id).await?;
    sqlx::query("UPDATE class_groups SET is_active = $2 WHERE id = $1")
        .bind(id)
        .bind(payload.active)
        .execute(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    audit_group(
        &state.pool,
        row.tenant_id,
        user.id,
        if payload.active { "class_group.invitation_resumed" } else { "class_group.invitation_paused" },
        id,
        json!({}),
    )
    .await;
    let updated = load_group(&state.pool, &user, id).await?;
    Ok(Json(json!(updated)))
}

// ---------------------------------------------------------------------------
// Teacher student requests (enrollment approvals)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize, sqlx::FromRow)]
struct TeacherRequestRow {
    id: Uuid,
    tenant_id: Uuid,
    group_id: Uuid,
    group_code: String,
    course: String,
    class_level: String,
    section: String,
    subject: Option<String>,
    scope: String,
    user_id: Uuid,
    full_name: String,
    email: String,
    phone: Option<String>,
    institutional_id: Option<String>,
    college_reg_number: Option<String>,
    status: String,
    created_at: DateTime<Utc>,
}

const REQUEST_SELECT: &str = r#"
    SELECT r.id, r.tenant_id, r.group_id, g.group_code, g.course,
           g.class_level, g.section, g.subject, g.scope,
           r.user_id, u.full_name, u.email, u.phone,
           m.institutional_id, r.college_reg_number, r.status, r.created_at
    FROM enrollment_requests r
    JOIN class_groups g ON g.id = r.group_id
    JOIN users u ON u.id = r.user_id
    LEFT JOIN college_memberships m ON m.id = r.membership_id
"#;

pub async fn list_teacher_requests(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let rows = sqlx::query_as::<_, TeacherRequestRow>(
        &format!(
            r#"
            {REQUEST_SELECT}
            WHERE r.status = 'pending'
              AND ($1 OR g.teacher_id = $2 OR r.tenant_id = ANY($3))
            ORDER BY r.created_at ASC
            LIMIT 200
            "#,
            REQUEST_SELECT = REQUEST_SELECT
        ),
    )
    .bind(user.is_super_admin)
    .bind(user.id)
    .bind(admin_tenants(&user))
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;
    Ok(Json(json!({ "items": rows })))
}

#[derive(Debug, sqlx::FromRow)]
struct RequestJoinRow {
    id: Uuid,
    tenant_id: Uuid,
    group_id: Uuid,
    user_id: Uuid,
    membership_id: Option<Uuid>,
    status: String,
    teacher_id: Uuid,
}

async fn load_request(
    pool: &sqlx::PgPool,
    user: &AuthUser,
    id: Uuid,
) -> Result<RequestJoinRow, ApiError> {
    let row = sqlx::query_as::<_, RequestJoinRow>(
        r#"
        SELECT r.id, r.tenant_id, r.group_id, r.user_id, r.membership_id,
               r.status, g.teacher_id
        FROM enrollment_requests r
        JOIN class_groups g ON g.id = r.group_id
        WHERE r.id = $1
        "#,
    )
    .bind(id)
    .fetch_optional(pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?
    .ok_or_else(|| ApiError::not_found("enrollment request"))?;
    if user.is_super_admin || row.teacher_id == user.id || user.is_admin_of(row.tenant_id) {
        Ok(row)
    } else {
        Err(ApiError::Forbidden)
    }
}

pub async fn approve_teacher_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, ApiError> {
    let req = load_request(&state.pool, &user, id).await?;
    if req.status != "pending" {
        return Err(ApiError::Conflict("request already decided".into()));
    }

    let mut tx = state.pool.begin().await.map_err(|e| ApiError::Internal(e.into()))?;
    sqlx::query(
        r#"
        UPDATE enrollment_requests
        SET status = 'approved', decided_by = $2, decided_at = NOW()
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(user.id)
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    // Activate the student's college membership (first join) + login.
    let membership: Option<(Uuid, String, Option<String>)> = sqlx::query_as(
        "SELECT id, status, institutional_id FROM college_memberships WHERE tenant_id = $1 AND user_id = $2",
    )
    .bind(req.tenant_id)
    .bind(req.user_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    let mut institutional_id: Option<String> = None;
    if let Some((membership_id, m_status, existing_inst)) = membership {
        institutional_id = existing_inst.clone();
        if m_status != "approved" {
            let college_name: String = sqlx::query_scalar(
                "SELECT name FROM colleges WHERE id = $1",
            )
            .bind(req.tenant_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            let prefix: Option<String> = sqlx::query_scalar(
                r#"
                SELECT split_part(institutional_id, '-', 1)
                FROM college_memberships
                WHERE tenant_id = $1 AND institutional_id IS NOT NULL AND institutional_id <> ''
                ORDER BY institutional_id
                LIMIT 1
                "#,
            )
            .bind(req.tenant_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            let prefix = prefix.unwrap_or_else(|| college_code(&college_name));
            let seq: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM college_memberships WHERE tenant_id = $1",
            )
            .bind(req.tenant_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            let generated = format!("{}-STU-{:05}", prefix, seq + 1);
            sqlx::query(
                r#"
                UPDATE college_memberships
                SET status = 'approved', institutional_id = $2, decided_by = $3, decided_at = NOW()
                WHERE id = $1
                "#,
            )
            .bind(membership_id)
            .bind(&generated)
            .bind(user.id)
            .execute(&mut *tx)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
            institutional_id = Some(generated);
        }
    }

    sqlx::query("UPDATE users SET status = 'active' WHERE id = $1")
        .bind(req.user_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;

    sqlx::query(
        r#"
        INSERT INTO enrollments (tenant_id, group_id, user_id, status, enrolled_by)
        VALUES ($1, $2, $3, 'active', $4)
        ON CONFLICT (group_id, user_id) WHERE status = 'active' DO NOTHING
        "#,
    )
    .bind(req.tenant_id)
    .bind(req.group_id)
    .bind(req.user_id)
    .bind(user.id)
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    tx.commit().await.map_err(|e| ApiError::Internal(e.into()))?;

    audit_group(&state.pool, req.tenant_id, user.id, "enrollment.approved", req.group_id, json!({ "request_id": id })).await;

    Ok(Json(json!({
        "ok": true,
        "institutional_id": institutional_id,
    })))
}

pub async fn reject_teacher_request(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
    body: Option<Json<DecisionBody>>,
) -> Result<Json<Value>, ApiError> {
    let req = load_request(&state.pool, &user, id).await?;
    if req.status != "pending" {
        return Err(ApiError::Conflict("request already decided".into()));
    }
    let note = body.as_ref().and_then(|Json(b)| b.note.clone());

    let mut tx = state.pool.begin().await.map_err(|e| ApiError::Internal(e.into()))?;
    sqlx::query(
        r#"
        UPDATE enrollment_requests
        SET status = 'rejected', decided_by = $2, decided_at = NOW(), decision_note = $3
        WHERE id = $1
        "#,
    )
    .bind(id)
    .bind(user.id)
    .bind(note.as_deref())
    .execute(&mut *tx)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    // If the student has no approved enrollment anywhere in this college,
    // their pending membership is rejected too (login stays suspended).
    if let Some(membership_id) = req.membership_id {
        let other_approved: bool = sqlx::query_scalar(
            r#"
            SELECT EXISTS(
                SELECT 1 FROM enrollment_requests
                WHERE tenant_id = $1 AND user_id = $2 AND status = 'approved'
            )
            "#,
        )
        .bind(req.tenant_id)
        .bind(req.user_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
        if !other_approved {
            sqlx::query(
                r#"
                UPDATE college_memberships
                SET status = 'rejected', decided_by = $2, decided_at = NOW(), decision_note = $3
                WHERE id = $1 AND status = 'pending'
                "#,
            )
            .bind(membership_id)
            .bind(user.id)
            .bind(note.as_deref())
            .execute(&mut *tx)
            .await
            .map_err(|e| ApiError::Internal(e.into()))?;
        }
    }

    tx.commit().await.map_err(|e| ApiError::Internal(e.into()))?;

    audit_group(&state.pool, req.tenant_id, user.id, "enrollment.rejected", req.group_id, json!({ "request_id": id })).await;

    Ok(Json(json!({ "ok": true })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/app/class-students?course=&section= — enrolled students of a
// course/section group (teacher / college-admin; used by the expandable
// Courses & Classes cards).
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct ClassStudentsQuery {
    course: Option<String>,
    section: Option<String>,
    tenant_id: Option<Uuid>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
struct ClassStudentRow {
    full_name: String,
    email: String,
    institutional_id: Option<String>,
    course: Option<String>,
    class_level: Option<String>,
    section: Option<String>,
    subject: Option<String>,
    created_at: DateTime<Utc>,
}

pub async fn class_students(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ClassStudentsQuery>,
) -> Result<Json<Value>, ApiError> {
    let tenant = if user.is_super_admin {
        q.tenant_id
            .ok_or_else(|| ApiError::validation("tenant_id is required for platform admins"))?
    } else {
        primary_membership(&user)
            .filter(|m| m.role == "college_admin" || m.role == "teacher")
            .map(|m| m.tenant_id)
            .ok_or(ApiError::Forbidden)?
    };

    let course = q.course.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(String::from);
    let section = q.section.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(String::from);

    let rows = sqlx::query_as::<_, ClassStudentRow>(
        r#"
        SELECT u.full_name, u.email, m.institutional_id,
               m.requested_course AS course,
               m.requested_class AS class_level,
               m.requested_section AS section,
               g.subject, m.created_at
        FROM college_memberships m
        JOIN users u ON u.id = m.user_id
        LEFT JOIN class_groups g ON g.id = m.group_id
        WHERE m.tenant_id = $1
          AND m.role = 'student'
          AND m.status = 'approved'
          AND ($2::text IS NULL OR lower(m.requested_course) = lower($2))
          AND ($3::text IS NULL OR lower(m.requested_section) = lower($3))
        ORDER BY m.requested_section, u.full_name
        LIMIT 500
        "#,
    )
    .bind(tenant)
    .bind(course)
    .bind(section)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    let total = rows.len();
    Ok(Json(json!({ "items": rows, "total": total })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/app/group-rankings?group_id=|exam_id= — tie-aware ranks from
// the group's LAST exam (matched by course/class/section/subject), e.g.
// "#1 #2 #3 in Data Structures based on the most recent paper".
// Staff only (teacher/admin of the tenant, or Super Admin).
// ---------------------------------------------------------------------------

#[derive(Debug, Deserialize)]
pub struct GroupRankingsQuery {
    group_id: Option<Uuid>,
    exam_id: Option<Uuid>,
}

#[derive(Debug, serde::Serialize, sqlx::FromRow)]
struct RankExamRow {
    id: Uuid,
    title: String,
    subject: String,
    total_marks: f64,
    passing_marks: f64,
    start_at: DateTime<Utc>,
}

pub async fn group_rankings(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<GroupRankingsQuery>,
) -> Result<Json<Value>, ApiError> {
    let (exam, group_echo) = if let Some(exam_id) = q.exam_id {
        let row: Option<(Uuid,)> =
            sqlx::query_as("SELECT tenant_id FROM exams WHERE id = $1")
                .bind(exam_id)
                .fetch_optional(&state.pool)
                .await
                .map_err(|e| ApiError::Internal(e.into()))?;
        let (tenant_id,) = row.ok_or_else(|| ApiError::not_found("exam"))?;
        let allowed = user.is_super_admin
            || user
                .membership(tenant_id)
                .map(|m| m.role == "teacher" || m.role == "college_admin")
                .unwrap_or(false);
        if !allowed {
            return Err(ApiError::Forbidden);
        }
        let exam: RankExamRow = sqlx::query_as(
            "SELECT id, title, subject, total_marks, passing_marks, start_at FROM exams WHERE id = $1",
        )
        .bind(exam_id)
        .fetch_one(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
        (Some(exam), None)
    } else if let Some(group_id) = q.group_id {
        let group = load_group(&state.pool, &user, group_id).await?;
        let echo = group.clone();
        let subject_filter = if group.scope == "class" {
            None
        } else {
            group.subject.clone()
        };
        let exam: Option<RankExamRow> = sqlx::query_as(
            r#"
            SELECT id, title, subject, total_marks, passing_marks, start_at
            FROM exams
            WHERE tenant_id = $1
              AND lower(course) = lower($2)
              AND lower(class_level) = lower($3)
              AND (lower(section) = 'all' OR lower(section) = lower($4))
              AND ($5::text IS NULL OR lower(subject) = lower($5))
              AND status IN ('published', 'closed')
            ORDER BY start_at DESC
            LIMIT 1
            "#,
        )
        .bind(group.tenant_id)
        .bind(&group.course)
        .bind(&group.class_level)
        .bind(&group.section)
        .bind(subject_filter)
        .fetch_optional(&state.pool)
        .await
        .map_err(|e| ApiError::Internal(e.into()))?;
        (exam, Some(echo))
    } else {
        return Err(ApiError::validation("group_id or exam_id is required"));
    };

    let Some(exam) = exam else {
        return Ok(Json(json!({
            "exam": null,
            "group": group_echo.map(|g| json!({
                "id": g.id, "group_code": g.group_code, "course": g.course,
                "class_level": g.class_level, "section": g.section,
                "subject": g.subject, "scope": g.scope,
            })),
            "rankings": [],
            "total": 0,
        })));
    };

    #[derive(Debug, sqlx::FromRow)]
    struct AttemptRow {
        full_name: String,
        institutional_id: Option<String>,
        score: f64,
        max_marks: f64,
        submitted_at: Option<DateTime<Utc>>,
    }

    let attempts = sqlx::query_as::<_, AttemptRow>(
        r#"
        SELECT u.full_name, m.institutional_id, a.score, a.max_marks, a.submitted_at
        FROM exam_attempts a
        JOIN users u ON u.id = a.student_id
        LEFT JOIN college_memberships m
               ON m.user_id = a.student_id AND m.tenant_id = a.tenant_id
        WHERE a.exam_id = $1 AND a.status = 'evaluated' AND a.score IS NOT NULL
        ORDER BY a.score DESC, a.submitted_at ASC NULLS LAST, u.full_name ASC
        LIMIT 100
        "#,
    )
    .bind(exam.id)
    .fetch_all(&state.pool)
    .await
    .map_err(|e| ApiError::Internal(e.into()))?;

    // Tie-aware competition ranking: equal scores share a rank (1, 2, 2, 4).
    let mut rankings: Vec<Value> = Vec::with_capacity(attempts.len());
    let mut prev_score: Option<f64> = None;
    let mut prev_rank = 0usize;
    for (idx, a) in attempts.iter().enumerate() {
        let rank = match prev_score {
            Some(prev) if (a.score - prev).abs() < 1e-9 => prev_rank,
            _ => idx + 1,
        };
        prev_score = Some(a.score);
        prev_rank = rank;
        let percentage = if a.max_marks > 0.0 {
            ((a.score / a.max_marks * 1000.0).round() / 10.0)
        } else {
            0.0
        };
        rankings.push(json!({
            "rank": rank,
            "student_name": a.full_name,
            "institutional_id": a.institutional_id,
            "score": a.score,
            "max_marks": a.max_marks,
            "percentage": percentage,
            "passed": a.score >= exam.passing_marks,
            "submitted_at": a.submitted_at,
        }));
    }

    Ok(Json(json!({
        "exam": {
            "id": exam.id,
            "title": exam.title,
            "subject": exam.subject,
            "total_marks": exam.total_marks,
            "passing_marks": exam.passing_marks,
            "start_at": exam.start_at,
        },
        "group": group_echo.map(|g| json!({
            "id": g.id, "group_code": g.group_code, "course": g.course,
            "class_level": g.class_level, "section": g.section,
            "subject": g.subject, "scope": g.scope,
        })),
        "rankings": rankings,
        "total": attempts.len(),
    })))
}
