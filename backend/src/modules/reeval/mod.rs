pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Re-evaluation appeals & grace marks queue.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/{id}/resolve", post(handlers::resolve))
}
