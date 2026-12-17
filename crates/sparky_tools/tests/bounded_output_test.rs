use serde_json::json;
use sparky_config::DEFAULT_TOOL_OUTPUT_LIMIT_BYTES;
use sparky_tools::{GrepTool, Tool};

#[tokio::test]
async fn grep_returns_identical_bounded_text_without_holding_the_long_match_buffer() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().canonicalize().unwrap();
    let long_match = format!("needle {}", "é".repeat(512 * 1024));
    std::fs::write(dir.path().join("long.txt"), format!("{long_match}\n")).unwrap();

    let result = GrepTool
        .execute(
            json!({"path":"long.txt", "pattern":"needle"}),
            cwd.to_str().unwrap(),
        )
        .await
        .unwrap();
    assert!(!result.is_error);
    let original_text = format!("long.txt:1: {long_match}\n");
    let limit = DEFAULT_TOOL_OUTPUT_LIMIT_BYTES;
    let boundary = (0..=limit)
        .rev()
        .find(|offset| original_text.is_char_boundary(*offset))
        .unwrap();
    assert_eq!(
        result.output,
        format!(
            "{}...\n[Output truncated at {limit} bytes]",
            &original_text[..boundary]
        )
    );
    assert!(result.output.capacity() <= 2 * result.output.len());
}
