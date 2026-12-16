pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Assignments & lab submission hub: students submit work, teachers grade it.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/", post(handlers::submit))
        .route("/{id}/grade", post(handlers::grade))
}
