pub mod handlers;

use axum::routing::get;
use axum::Router;

use crate::state::AppState;

/// Verified certificates & exam hall tickets.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list))
        .route("/download/{id}", get(handlers::download))
        .route("/verify/{code}", get(handlers::verify))
}
