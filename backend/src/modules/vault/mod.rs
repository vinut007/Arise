pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Question & answer paper vault: teachers store and publish paper sets.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/", post(handlers::create))
        .route("/{id}", axum::routing::delete(handlers::remove))
        .route("/{id}/publish", post(handlers::publish))
}
