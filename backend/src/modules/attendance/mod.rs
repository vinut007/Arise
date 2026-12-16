pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Attendance tracker, roll call and leave approvals.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/summary", get(handlers::summary))
        .route("/roll-call", post(handlers::roll_call))
        .route("/leave", get(handlers::leave_list))
        .route("/leave/{id}/resolve", post(handlers::leave_resolve))
}
