use sparky_tools::{GrepTool, Tool};

#[tokio::test]
async fn grep_reuses_storage_without_leaking_text_or_matching_binary_prefixes() {
    let dir = tempfile::tempdir().unwrap();
    let canonical = dir.path().canonicalize().unwrap();
    let cwd = canonical.to_str().unwrap();
    std::fs::write(dir.path().join("binary.txt"), b"SPARK\r\n\xff\nSPARK\n").unwrap();
    std::fs::write(dir.path().join("empty.txt"), "").unwrap();
    std::fs::write(
        dir.path().join("clean.txt"),
        "ignored\r\n  Spark — café \r\n",
    )
    .unwrap();
    std::fs::write(dir.path().join(".hidden.txt"), "SPARK").unwrap();
    let output = GrepTool
        .execute(
            serde_json::json!({"path": ".", "pattern": "SPARK", "case_insensitive": true}),
            cwd,
        )
        .await
        .unwrap();
    assert!(!output.is_error);
    assert_eq!(output.output, "clean.txt:2: Spark — café\n");
}

#[tokio::test]
async fn grep_preserves_the_match_cap_when_reusing_a_large_file_buffer() {
    let dir = tempfile::tempdir().unwrap();
    let canonical = dir.path().canonicalize().unwrap();
    let cwd = canonical.to_str().unwrap();
    std::fs::write(
        dir.path().join("large.txt"),
        format!("{}{}", "hit\n".repeat(600), "x".repeat(300 * 1024)),
    )
    .unwrap();
    let output = GrepTool
        .execute(
            serde_json::json!({"path": "large.txt", "pattern": "^hit$"}),
            cwd,
        )
        .await
        .unwrap();
    assert!(!output.is_error);
    assert!(output.output.starts_with("large.txt:1: hit\n"));
    assert!(output
        .output
        .ends_with("large.txt:500: hit\n\n[Grep capped at 500 matches]"));
}
