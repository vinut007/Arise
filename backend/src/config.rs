use anyhow::{Context, Result};

pub struct Config {
    pub database_url: String,
    pub bind_addr: String,
}

impl Config {
    pub fn from_env() -> Result<Self> {
        // BIND_ADDR wins (local dev), then platform-injected PORT (Render/
        // Railway/Heroku inject PORT and route traffic to it), then the
        // local default.
        let bind_addr = std::env::var("BIND_ADDR").unwrap_or_else(|_| {
            match std::env::var("PORT") {
                Ok(port) => format!("0.0.0.0:{port}"),
                Err(_) => "127.0.0.1:3001".to_string(),
            }
        });
        Ok(Self {
            database_url: std::env::var("DATABASE_URL")
                .context("DATABASE_URL must be set (see backend/.env.example)")?,
            bind_addr,
        })
    }
}
