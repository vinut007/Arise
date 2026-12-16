pub mod handlers;

use axum::{
    routing::get,
    Router,
};

use crate::state::AppState;

/// Weekly timetable APIs: students read their cohort's week plus upcoming
/// exam countdowns; teachers/admins manage the slots.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(handlers::list_slots).post(handlers::create_slot))
        .route("/{id}", get(handlers::get_slot).put(handlers::update_slot).delete(handlers::delete_slot))
}
