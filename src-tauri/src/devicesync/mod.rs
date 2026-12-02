//! Keeping two computers' Tally in step through a shared folder (Google
//! Drive). Each computer keeps its own database and syncs SimpleFIN itself;
//! only the owner's edits travel, as immutable change files.
//! Design: docs/superpowers/plans/2026-10-16-device-sync.md
pub mod apply;
pub mod clock;
pub mod files;
pub mod meta;
pub mod outbox;
pub mod pair;
pub mod pull;
pub mod run;
pub mod schema;
pub mod settings;

use std::path::PathBuf;
use std::sync::Mutex;

/// What this session knows beyond the files: the last round's result, and a
/// guard so the timer and the "Sync now" button never run two rounds at once.
pub struct DeviceSyncState {
    pub app_dir: PathBuf,
    pub last: Mutex<Option<run::RunReport>>,
    pub last_error: Mutex<Option<String>>,
    pub running: Mutex<()>,
}

impl DeviceSyncState {
    pub fn new(app_dir: PathBuf) -> Self {
        DeviceSyncState { app_dir, last: Mutex::new(None), last_error: Mutex::new(None), running: Mutex::new(()) }
    }
}

/// This computer's name as its owner set it, for the other computer's card.
pub fn computer_name() -> String {
    os_computer_name().unwrap_or_else(|| "This computer".into())
}

#[cfg(windows)]
fn os_computer_name() -> Option<String> {
    std::env::var("COMPUTERNAME").ok().filter(|n| !n.is_empty())
}

/// The name in System Settings → General → About (macOS has no environment
/// variable for it).
#[cfg(target_os = "macos")]
fn os_computer_name() -> Option<String> {
    let out = std::process::Command::new("scutil").args(["--get", "ComputerName"]).output().ok()?;
    let name = String::from_utf8(out.stdout).ok()?.trim().to_string();
    (out.status.success() && !name.is_empty()).then_some(name)
}

#[cfg(not(any(windows, target_os = "macos")))]
fn os_computer_name() -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_computer_name_is_one_clean_line() {
        let name = computer_name();
        assert!(!name.is_empty());
        assert_eq!(name, name.trim(), "no stray newline from the OS tool");
    }
}
