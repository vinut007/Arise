pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Live Help Desk APIs: the EduPro Assistant bot answers first, then the
/// conversation lands in the Super Admin inbox for live human support.
/// Everything runs behind the `AuthUser` extractor (session cookie).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/conversations", get(handlers::list_conversations).post(handlers::create_conversation))
        .route(
            "/conversations/{id}",
            get(handlers::get_conversation),
        )
        .route(
            "/conversations/{id}/messages",
            post(handlers::add_message),
        )
        .route(
            "/conversations/{id}/status",
            post(handlers::set_status),
        )
        .route(
            "/conversations/{id}/read",
            post(handlers::mark_read),
        )
}
