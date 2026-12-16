use axum::{routing::get, Router};
use tower_http::{
    compression::CompressionLayer, cors::CorsLayer, limit::RequestBodyLimitLayer,
    trace::TraceLayer,
};

use edupro_api::{config, db, modules, state::AppState};

async fn root() -> &'static str {
    "EduPro API — see /api/v1/health"
}

/// Origins allowed to call the API directly (everything else goes through
/// the same-origin Next.js rewrite). Override with `ALLOWED_ORIGINS` as a
/// comma-separated list.
fn security_cors_layer() -> CorsLayer {
    use axum::http::HeaderValue;

    let origins: Vec<HeaderValue> = std::env::var("ALLOWED_ORIGINS")
        .unwrap_or_else(|_| "http://localhost:3000,http://127.0.0.1:3000".into())
        .split(',')
        .filter_map(|o| o.trim().parse().ok())
        .collect();

    CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([
            axum::http::Method::GET,
            axum::http::Method::POST,
            axum::http::Method::PUT,
            axum::http::Method::PATCH,
            axum::http::Method::DELETE,
            axum::http::Method::OPTIONS,
        ])
        .allow_headers([
            axum::http::header::CONTENT_TYPE,
            axum::http::header::AUTHORIZATION,
        ])
        .max_age(std::time::Duration::from_secs(600))
}

/// Response headers every API reply carries (clickjacking, MIME sniffing,
/// referrer leaks, caching of authenticated payloads).
async fn security_headers(
    request: axum::extract::Request,
    next: axum::middleware::Next,
) -> axum::response::Response {
    use axum::http::{header, HeaderName, HeaderValue};

    let mut response = next.run(request).await;
    let headers = response.headers_mut();
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(
        HeaderName::from_static("x-frame-options"),
        HeaderValue::from_static("DENY"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    // Authenticated payloads must never sit in a shared cache.
    if !headers.contains_key(header::CACHE_CONTROL) {
        headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    }
    response
}

async fn health() -> axum::Json<serde_json::Value> {
    axum::Json(serde_json::json!({
        "status": "ok",
        "service": "edupro-api",
        "time": chrono::Utc::now().to_rfc3339(),
    }))
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "edupro_api=info,tower_http=info".into()),
        )
        .init();

    let cfg = config::Config::from_env()?;
    let pool = db::connect(&cfg.database_url).await?;

    // Apply pending migrations on startup (dev convenience).
    sqlx::migrate!("./migrations").run(&pool).await?;
    tracing::info!("database migrations applied");

    let app_state = AppState { pool };

    let app = Router::new()
        .route("/", get(root))
        .route("/health", get(health))
        .route("/api/v1/health", get(health))
        // Session-based auth: login / logout / whoami. HttpOnly cookie.
        .nest("/api/v1/auth", modules::auth::router())
        // Authenticated dashboard APIs: role-aware analytics, member
        // management and college approvals.
        .nest("/api/v1/app", modules::app::router())
        // Examination engine: Teacher Studio, Student Exam Portal and the
        // evaluation/control centre.
        .nest("/api/v1/exams", modules::exams::router())
        // Live Help Desk: EduPro Assistant bot + Super Admin support inbox.
        .nest("/api/v1/support", modules::support::router())
        // Student Home: notifications, events and prep papers.
        .nest("/api/v1/home", modules::home::router())
        // Weekly timetable + next-exam countdowns.
        .nest("/api/v1/timetable", modules::timetable::router())
        // Mistake book + spaced-repetition flashcards.
        .nest("/api/v1/review", modules::review::router())
        // Pre-start instructions / system check for the Student Exam Portal.
        .nest("/api/v1/precheck", modules::precheck::router())
        // Class doubt rooms + faculty lounge.
        .nest("/api/v1/chat", modules::chat::router())
        // Secret-ballot class elections and staff polls.
        .nest("/api/v1/polls", modules::voting::router())
        // Confidential faculty feedback (student -> admin -> teacher).
        .nest("/api/v1/feedback", modules::feedback::router())
        // Class event feed with photos.
        .nest("/api/v1/feed", modules::feed::router())
        // Public, no-login college discovery (search, profile, posts,
        // events, rankings) — see modules::public for privacy rules.
        .nest("/api/v1/public", modules::public::router())
        // Wave 3: assignments & lab submissions.
        .nest("/api/v1/assignments", modules::assignments::router())
        // Wave 3: attendance, roll call and leave approvals.
        .nest("/api/v1/attendance", modules::attendance::router())
        // Wave 3: re-evaluation appeals & grace marks queue.
        .nest("/api/v1/reevaluation", modules::reeval::router())
        // Wave 3: question & answer paper vault.
        .nest("/api/v1/vault", modules::vault::router())
        // Wave 3: verified certificates & hall tickets.
        .nest("/api/v1/certificates", modules::certificates::router())
        // 50 MB upload ceiling (per-category policies enforced in handlers)
        .layer(RequestBodyLimitLayer::new(50 * 1024 * 1024))
        // Same-origin only: the browser always reaches the API through the
        // Next.js rewrite on one origin, so no cross-origin CORS is needed.
        // Never use `CorsLayer::permissive()` here — with cookie sessions it
        // would let any website read authenticated responses.
        .layer(security_cors_layer())
        // Baseline security headers for every API response.
        .layer(axum::middleware::from_fn(security_headers))
        .layer(TraceLayer::new_for_http())
        .layer(CompressionLayer::new())
        .with_state(app_state);

    let listener = tokio::net::TcpListener::bind(&cfg.bind_addr).await?;
    tracing::info!("EduPro API listening on http://{}", cfg.bind_addr);
    // ConnectInfo<SocketAddr> (used for audit-log IP capture) requires this
    // serving method rather than plain `axum::serve`.
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<std::net::SocketAddr>(),
    )
    .await?;

    Ok(())
}
