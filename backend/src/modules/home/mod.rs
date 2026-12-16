pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Student Home APIs: personal notifications, upcoming college events and
/// "prep papers" (the exams the caller can actually sit).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/feed", get(handlers::feed))
        .route("/notifications/read-all", post(handlers::mark_all_read))
        .route("/notifications/{id}/read", post(handlers::mark_read))
}
