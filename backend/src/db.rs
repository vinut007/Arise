use sqlx::postgres::PgPoolOptions;
use std::time::Duration;

/// Create the shared Postgres connection pool.
///
/// Every tenant-scoped transaction must run inside a `SET LOCAL app.tenant_id`
/// context (see `core::tenant`), which PostgreSQL Row-Level Security then
/// enforces as a second line of defence behind application authorization.
pub async fn connect(url: &str) -> Result<sqlx::PgPool, sqlx::Error> {
    PgPoolOptions::new()
        .max_connections(20)
        .min_connections(2)
        .idle_timeout(Duration::from_secs(300))
        .acquire_timeout(Duration::from_secs(10))
        .connect(url)
        .await
}
