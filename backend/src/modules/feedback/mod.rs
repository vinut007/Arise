pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Confidential student-to-admin faculty feedback.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/targets", get(handlers::targets))
        .route("/", post(handlers::submit))
        .route("/mine", get(handlers::mine))
        .route("/summary", get(handlers::summary))
        .route("/review", get(handlers::review))
        .route("/{id}/review", post(handlers::mark_reviewed))
}
