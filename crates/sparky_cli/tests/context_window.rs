use std::process::Command;
use std::time::{SystemTime, UNIX_EPOCH};

#[test]
fn invalid_context_window_does_not_create_or_announce_a_session() {
    let nonce = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let cwd = std::env::temp_dir().join(format!("sparky-context-{}-{nonce}", std::process::id()));
    let output = Command::new(env!("CARGO_BIN_EXE_sparky"))
        .args([
            "--provider",
            "ollama",
            "--base-url",
            "invalid-url",
            "--json-stream",
            "--no-workspace-context",
            "--context-window",
            "1.00000000000000001",
            "--cwd",
        ])
        .arg(&cwd)
        .output()
        .unwrap();
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("positive whole number of tokens"));
    assert!(output.stdout.is_empty());
    assert!(!cwd.exists());
}
