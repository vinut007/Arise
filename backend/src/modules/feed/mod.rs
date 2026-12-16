pub mod handlers;

use axum::{
    routing::{delete, get, post},
    Router,
};

use crate::state::AppState;

/// Class event feed with photos.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/", post(handlers::create))
        .route("/{id}", delete(handlers::remove))
}
