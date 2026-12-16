pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Secret-ballot class elections and staff polls.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/", post(handlers::create))
        .route("/{id}/vote", post(handlers::vote))
        .route("/{id}/close", post(handlers::close))
        .route("/{id}/results", get(handlers::results))
}
