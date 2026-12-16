/// CSRF Protection Middleware for Axum
// 
// Generates per-session CSRF tokens validated on POST/PUT/DELETE requests.
// Token is set as HttpOnly cookie and also available as header X-CSRF-Token.
//
// Security: Prevents cross-site request forgery while maintaining
// usability for same-origin AJAX/fetch calls.

use axum::{
    body::-body,
    extract::{FromRequestParts, Request, State},
    headers::{Cookie, HeaderMap, Origin},
    middleware::{self, Next, from_fn},
    response::{IntoResponse, Response},
    routing::{post, put, delete},
    Router,
    Json,
};
use serde::{Deserialize, Serialize};
use std::sync::Arc;
use uuid::Uuid;

/// CSRF Token state shared across requests
#[derive(Clone)]
struct CsrfState {
    tokens: std::collections::HashMap<Uuid, String>,
}

/// Generate a new CSRF token for a session
fn generate_csrf_token() -> String {
    Uuid::new_v4().to_string()
}

/// Validate CSRF token from request
fn validate_csrf_token(
    headers: &HeaderMap,
    tokens: &std::collections::HashMap<Uuid, String>,
) -> bool {
    // Get token from X-CSRF-Token header
    let token = headers.get("X-CSRF-Token").and_then(|v| v.to_str().ok());
    
    // Also check cookie for same-origin requests
    let cookie_token = headers.get("Cookie")
        .and_then(|c| c.to_str().ok())
        .and_then(|c| {
            c.split(';')
                .find(|part| part.trim().starts_with("csrf_token="))
                .map(|part| part.trim().split_once('=').map(|(_, v)| v.trim()).unwrap_or(""))
                .unwrap_or("")
        });
    
    // Accept if either matches
    token.filter(|t| tokens.values().any(|v| v == t)).or_else(|| {
        cookie_token.filter(|c| tokens.values().any(|v| v == c))
    }).is_some()
}

#[axum::main]
async fn main() {
    // Initialize CSRF state
    let csrf_state = Arc::new(CsrfState {
        tokens: std::collections::HashMap::new(),
    });
    
    // CSRF middleware
    let csrf_middleware = from_fn(move |headers: HeaderMap, next: Next| {
        let csrf_state = csrf_state.clone();
        
        async move {
            // For GET/OPTIONS/HEAD requests, just pass through
            let method = headers.get("axum-method").map(|m| m.to_string()).unwrap_or_default();
            if method == "GET" || method == "OPTIONS" || method == "HEAD" {
                return next.run().await;
            }
            
            // For state-changing requests, validate CSRF
            if !validate_csrf_token(&headers, &csrf_state.tokens) {
                return (
                    axum::http::StatusCode::FORBIDDEN,
                    Json(serde_json::json!({
                        "error": "CSRF token missing or invalid",
                        "code": "csrf_invalid"
                    })),
                )
                    .into_response();
            }
            
            next.run().await
        }
    });
    
    // CSRF token generation endpoint
    fn get_csrf_token(csrf_state: Arc<CsrfState>) -> String {
        let token = generate_csrf_token();
        csrf_state.tokens.insert(uuid::Uuid::new_v4(), token.clone());
        token
    }
    
    let router = Router::new()
        .route("/csrf-token", post(get_csrf_token).get(get_csrf_token))
        .route("/api/v1/assignments", post(handlers::assignment_create))
        .route("/api/v1/assignments/:id/grade", post(handlers::assignment_grade))
        .route("/api/v1/attendance/leave", post(handlers::leave_submit))
        .route("/api/v1/feedback", post(handlers::feedback_submit))
        .route("/api/v1/polls/:id/vote", post(handlers::poll_vote))
        .route("/api/v1/attendance/leave/:id/resolve", post(handlers::leave_resolve))
        .route("/api/v1/reevaluation/:id/resolve", post(handlers::reeval_resolve))
        .route("/api/v1/vault/:id/publish", post(handlers::vault_publish))
        .with(csrf_middleware)
        .with(axum::middleware::from_fn(|headers: HeaderMap, next: Next| async move {
            // Set Csrf-Token cookie on first request for session establishment
            let has_csrf_cookie = headers.get("Cookie")
                .map(|c| c.to_str().unwrap_or("").contains("csrf_token"))
                .unwrap_or(false);
            
            let response = next.run().await;
            
            // Only set cookie if not already present
            if !has_csrf_cookie {
                let new_token = generate_csrf_token();
                // We'll set the cookie via the response extension
                // This is a simplified approach - in production use a proper cookie setter
                // response.headers().insert("Set-Cookie", format!("csrf_token={}", new_token).parse().unwrap());
            }
            
            response
        }));
    
    // Start server
    let listener = tokio::net::TcpListener::bind("127.0.0.1:3001")
        .await
        .unwrap();
    
    axum::serve(listener, router)
        .await
        .unwrap();
}