pub mod handlers;

use axum::{
    routing::{get, post},
    Router,
};

use crate::state::AppState;

/// Student revision APIs: the mistake book (wrong answers from released
/// papers) and a Leitner spaced-repetition flashcard deck.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/mistakes", get(handlers::mistakes))
        .route("/flashcards", get(handlers::flashcards))
        .route("/flashcards/{question_id}/grade", post(handlers::grade_card))
        .route("/flashcards/{question_id}/add", post(handlers::add_card))
        .route("/flashcards/{question_id}/master", post(handlers::master_card))
        .route("/flashcards/{question_id}/unmaster", post(handlers::unmaster_card))
        .route("/mistakes/{question_id}/resolve", post(handlers::master_card))
}
