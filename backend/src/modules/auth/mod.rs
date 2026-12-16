pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Session-based authentication. Cookies are HttpOnly, so tokens are never
/// readable from JavaScript — see `crate::auth` for the token design.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/login", post(handlers::login))
        .route("/logout", post(handlers::logout))
        .route("/me", get(handlers::me))
        .route("/register-teacher", post(handlers::register_teacher))
}
