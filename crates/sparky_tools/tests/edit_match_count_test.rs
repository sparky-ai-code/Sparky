use sparky_tools::{EditTool, Tool};

#[tokio::test]
async fn repeated_matches_report_the_exact_count_and_leave_the_file_unchanged() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("repeat.txt");
    let content = "abc\n".repeat(16_384);
    std::fs::write(&path, &content).unwrap();
    let result = EditTool
        .execute(
            serde_json::json!({"path": "repeat.txt", "old_text": "abc", "new_text": "x"}),
            directory.path().to_str().unwrap(),
        )
        .await
        .unwrap();
    assert!(result.is_error);
    assert!(result.output.contains("Found multiple occurrences (16384)"));
    assert_eq!(std::fs::read_to_string(path).unwrap(), content);
}

#[tokio::test]
async fn edits_the_unique_multibyte_match_without_changing_neighbour_bytes() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("unique.txt");
    std::fs::write(&path, "🪐 café\r\nстарое\r\nfin ✨").unwrap();
    let result = EditTool
        .execute(
            serde_json::json!({"path": "unique.txt", "old_text": "старое", "new_text": "new\nline"}),
            directory.path().to_str().unwrap(),
        )
        .await
        .unwrap();
    assert!(!result.is_error, "{}", result.output);
    assert_eq!(
        std::fs::read_to_string(path).unwrap(),
        "🪐 café\r\nnew\r\nline\r\nfin ✨"
    );
}
