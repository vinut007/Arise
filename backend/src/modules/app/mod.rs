pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Authenticated application APIs that power the role-aware dashboards.
/// Everything here runs behind the `AuthUser` extractor (session cookie).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/overview", get(handlers::overview))
        .route("/class-students", get(handlers::class_students))
        .route("/group-rankings", get(handlers::group_rankings))
        .route("/members", get(handlers::members))
        .route("/members/{id}/approve", post(handlers::approve_member))
        .route("/members/{id}/reject", post(handlers::reject_member))
        .route("/colleges", get(handlers::colleges))
        .route("/colleges/{id}/approve", post(handlers::approve_college))
        .route(
            "/colleges/{id}/request-info",
            post(handlers::request_college_info),
        )
        .route(
            "/class-groups",
            get(handlers::list_class_groups).post(handlers::create_class_group),
        )
        .route(
            "/class-groups/{id}/regenerate",
            post(handlers::regenerate_class_group),
        )
        .route("/class-groups/{id}/toggle", post(handlers::toggle_class_group))
        .route("/teacher/requests", get(handlers::list_teacher_requests))
        .route(
            "/teacher/requests/{id}/approve",
            post(handlers::approve_teacher_request),
        )
        .route(
            "/teacher/requests/{id}/reject",
            post(handlers::reject_teacher_request),
        )
}
