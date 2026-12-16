pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Class doubt rooms + faculty lounge.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/rooms", get(handlers::rooms))
        .route("/rooms/{id}/messages", get(handlers::messages))
        .route("/rooms/{id}/messages", post(handlers::send_message))
        .route("/rooms/{id}/read", post(handlers::mark_read))
}
