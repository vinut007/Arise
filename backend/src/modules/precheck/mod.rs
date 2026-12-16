pub mod handlers;

use axum::{routing::get, Router};

use crate::state::AppState;

/// Exam pre-start APIs: instructions, system-check facts and the start
/// receipt for the Student Exam Portal. Read-only — the attempt itself is
/// still created by the exams module.
pub fn router() -> Router<AppState> {
    Router::new().route("/exams/{id}", get(handlers::precheck))
}
