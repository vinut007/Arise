//! EduPro API library crate.
//!
//! Split out of `main.rs` so binaries (`edupro-api`, `seed_roster`) share the
//! same auth, config and module code instead of duplicating it.

pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod modules;
pub mod state;
