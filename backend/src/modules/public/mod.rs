pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Public, no-authentication routes — everything here must only ever expose
/// data that the college has explicitly marked as public.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/colleges", get(handlers::list_colleges))
        .route("/colleges/{slug}", get(handlers::college_detail))
        .route("/colleges/{slug}/posts", get(handlers::college_posts))
        .route("/colleges/{slug}/events", get(handlers::college_events))
        .route("/colleges/{slug}/rankings", get(handlers::college_rankings))
        .route("/register-college", post(handlers::register_college))
        .route("/join/{token}", get(handlers::get_join_info).post(handlers::join_group))
}
