pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Examination APIs: teacher studio, student portal and evaluation centre.
/// Everything is session-authenticated; tenant scoping is enforced in queries.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list_exams).post(handlers::create_exam))
        .route("/audience", get(handlers::exam_audience))
        .route("/{id}", get(handlers::exam_detail).put(handlers::update_exam))
        .route("/{id}/publish", post(handlers::publish_exam))
        .route("/{id}/publish-results", post(handlers::publish_results))
        .route("/{id}/submissions", get(handlers::submissions))
        .route("/{id}/monitor", get(handlers::exam_monitor))
        .route(
            "/{id}/attempts/{attempt_id}",
            get(handlers::attempt_detail),
        )
        .route(
            "/{id}/attempts/{attempt_id}/end",
            post(handlers::end_attempt),
        )
        .route(
            "/{id}/attempts/{attempt_id}/grade",
            post(handlers::grade_attempt),
        )
        .route("/student/exams", get(handlers::student_exams))
        .route("/student/exams/{id}", get(handlers::student_exam_detail))
        .route("/student/exams/{id}/start", post(handlers::start_attempt))
        .route("/student/attempts/{id}", get(handlers::get_attempt))
        .route(
            "/student/attempts/{id}/answers",
            post(handlers::save_answer),
        )
        .route(
            "/student/attempts/{id}/submit",
            post(handlers::submit_attempt),
        )
}
