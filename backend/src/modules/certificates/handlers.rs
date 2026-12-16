//! Verified certificates & exam hall tickets.
//!
//! Students list their issued certificates and download a portable PDF that
//! carries a public verification code. Anyone holding the code can verify a
//! certificate through `/verify/{code}` without authentication — the code is
//! an opaque random string, never an internal id.

use axum::{
    extract::{Path, State},
    response::Response,
    Json,
};
use chrono::NaiveDate;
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
struct CertificateRow {
    id: Uuid,
    title: String,
    course: String,
    exam_name: String,
    score: String,
    issued_on: NaiveDate,
    verification_code: String,
    student_id: Uuid,
    student_name: Option<String>,
}

fn certificate_json(row: CertificateRow) -> Value {
    json!({
        "id": row.id,
        "title": row.title,
        "course": row.course,
        "exam_name": row.exam_name,
        "score": row.score,
        "issued_on": row.issued_on,
        "verification_code": row.verification_code,
        "student_id": row.student_id,
        "student_name": row.student_name,
    })
}

// ---------------------------------------------------------------------------
// GET /api/v1/certificates
// ---------------------------------------------------------------------------

pub async fn list(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Value>, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;

    let rows = if membership.role == "student" {
        sqlx::query_as::<_, CertificateRow>(
            r#"
            SELECT c.id, c.title, c.course, c.exam_name, c.score, c.issued_on,
                   c.verification_code, c.student_id, u.full_name AS student_name
            FROM certificates c
            JOIN users u ON u.id = c.student_id
            WHERE c.tenant_id = $1 AND c.student_id = $2
            ORDER BY c.issued_on DESC
            "#,
        )
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    } else {
        sqlx::query_as::<_, CertificateRow>(
            r#"
            SELECT c.id, c.title, c.course, c.exam_name, c.score, c.issued_on,
                   c.verification_code, c.student_id, u.full_name AS student_name
            FROM certificates c
            JOIN users u ON u.id = c.student_id
            WHERE c.tenant_id = $1
            ORDER BY c.issued_on DESC
            LIMIT 200
            "#,
        )
        .bind(membership.tenant_id)
        .fetch_all(&state.pool)
        .await
        .map_err(app_error)?
    };

    let items: Vec<Value> = rows.into_iter().map(certificate_json).collect();
    Ok(Json(json!({ "items": items, "role": membership.role })))
}

// ---------------------------------------------------------------------------
// GET /api/v1/certificates/download/{id}
// ---------------------------------------------------------------------------

pub async fn download(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<Uuid>,
) -> Result<Response, ApiError> {
    let membership = primary_membership(&user).ok_or(ApiError::Forbidden)?;

    let row = if membership.role == "student" {
        sqlx::query_as::<_, CertificateRow>(
            r#"
            SELECT c.id, c.title, c.course, c.exam_name, c.score, c.issued_on,
                   c.verification_code, c.student_id, u.full_name AS student_name
            FROM certificates c
            JOIN users u ON u.id = c.student_id
            WHERE c.id = $1 AND c.tenant_id = $2 AND c.student_id = $3
            "#,
        )
        .bind(id)
        .bind(membership.tenant_id)
        .bind(user.id)
        .fetch_optional(&state.pool)
        .await
    } else {
        sqlx::query_as::<_, CertificateRow>(
            r#"
            SELECT c.id, c.title, c.course, c.exam_name, c.score, c.issued_on,
                   c.verification_code, c.student_id, u.full_name AS student_name
            FROM certificates c
            JOIN users u ON u.id = c.student_id
            WHERE c.id = $1 AND c.tenant_id = $2
            "#,
        )
        .bind(id)
        .bind(membership.tenant_id)
        .fetch_optional(&state.pool)
        .await
    }
    .map_err(app_error)?
    .ok_or_else(|| ApiError::not_found("certificate"))?;

    let file_name = format!(
        "certificate-{}.pdf",
        row.verification_code.to_lowercase()
    );
    let pdf = build_pdf(&[
        "EduPro Certificate of Achievement".to_string(),
        format!("Awarded to: {}", row.student_name.clone().unwrap_or_default()),
        format!("Course: {}", row.course),
        format!("Examination: {}", row.exam_name),
        format!("Score: {}", row.score),
        format!("Issued on: {}", row.issued_on),
        format!("Verification code: {}", row.verification_code),
        "Verify at /api/v1/certificates/verify/".to_string() + &row.verification_code,
    ]);

    use axum::http::{header, StatusCode};
    use axum::response::IntoResponse;

    Ok((
        StatusCode::OK,
        [
            (header::CONTENT_TYPE, "application/pdf".to_string()),
            (
                header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"{file_name}\""),
            ),
        ],
        pdf,
    )
        .into_response())
}

// ---------------------------------------------------------------------------
// GET /api/v1/certificates/verify/{code}   (public)
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct VerifyParams {
    #[serde(default)]
    code: Option<String>,
}

pub async fn verify(
    State(state): State<AppState>,
    Path(code): Path<String>,
) -> Result<Json<Value>, ApiError> {
    let code = code.trim();
    if code.is_empty() || code.len() > 64 {
        return Err(ApiError::validation("verification code is required"));
    }

    let row = sqlx::query(
        r#"
        SELECT c.title, c.course, c.exam_name, c.score, c.issued_on,
               c.verification_code, u.full_name AS student_name, col.name AS college
        FROM certificates c
        JOIN users u ON u.id = c.student_id
        JOIN colleges col ON col.id = c.tenant_id
        WHERE c.verification_code = $1
        "#,
    )
    .bind(code)
    .fetch_optional(&state.pool)
    .await
    .map_err(app_error)?;

    match row {
        Some(r) => Ok(Json(json!({
            "valid": true,
            "title": r.get::<String, _>("title"),
            "course": r.get::<String, _>("course"),
            "exam_name": r.get::<String, _>("exam_name"),
            "score": r.get::<String, _>("score"),
            "issued_on": r.get::<NaiveDate, _>("issued_on"),
            "verification_code": r.get::<String, _>("verification_code"),
            "student_name": r.get::<String, _>("student_name"),
            "college": r.get::<String, _>("college"),
        }))),
        None => Ok(Json(json!({ "valid": false, "error": "no certificate matches this code" }))),
    }
}

// ---------------------------------------------------------------------------
// Minimal single-page PDF writer (Helvetica, no dependencies).
// ---------------------------------------------------------------------------

fn pdf_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('(', "\\(").replace(')', "\\)")
}

fn build_pdf(lines: &[String]) -> Vec<u8> {
    let mut stream = String::from("BT\n/F1 22 Tf\n60 770 Td\n");
    for (i, line) in lines.iter().enumerate() {
        if i > 0 {
            stream.push_str("0 -34 Td\n");
        }
        let size = if i == 0 { 22 } else { 14 };
        if i > 0 {
            // switch font size mid-stream for body lines
            stream.push_str(&format!("/F1 {size} Tf\n"));
        }
        stream.push_str(&format!("({}) Tj\n", pdf_escape(line)));
    }
    stream.push_str("ET");

    let objects = vec![
        "<< /Type /Catalog /Pages 2 0 R >>".to_string(),
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>".to_string(),
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] \
         /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>"
            .to_string(),
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>".to_string(),
        format!("<< /Length {} >>\nstream\n{}\nendstream", stream.len(), stream),
    ];

    let mut out = Vec::from(b"%PDF-1.4\n");
    let mut offsets = Vec::new();
    for (i, obj) in objects.iter().enumerate() {
        offsets.push(out.len());
        out.extend_from_slice(format!("{} 0 obj\n{}\nendobj\n", i + 1, obj).as_bytes());
    }

    let xref_pos = out.len();
    out.extend_from_slice(format!("xref\n0 {}\n", objects.len() + 1).as_bytes());
    out.extend_from_slice(b"0000000000 65535 f \n");
    for off in &offsets {
        out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(
        format!(
            "trailer\n<< /Size {} /Root 1 0 R >>\nstartxref\n{}\n%%EOF\n",
            objects.len() + 1,
            xref_pos
        )
        .as_bytes(),
    );
    out
}
