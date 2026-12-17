use sparky_tools::{FindTool, Tool};
#[tokio::test]
async fn writes_relative_unicode_matches_and_retains_the_existing_output_cap() {
    let root = tempfile::tempdir().unwrap();
    let path = root.path().canonicalize().unwrap();
    let cwd = path.to_str().unwrap();
    std::fs::write(path.join("café.txt"), "plain").unwrap();
    let one = FindTool
        .execute(serde_json::json!({"path":".","pattern":"*.txt"}), cwd)
        .await
        .unwrap();
    assert_eq!(one.output, "café.txt\n");
    for i in 0..1001 {
        std::fs::write(path.join(format!("item{i:04}.md")), "fixture").unwrap();
    }
    let many = FindTool
        .execute(serde_json::json!({"path":".","pattern":"*.md"}), cwd)
        .await
        .unwrap();
    assert!(!many.is_error);
    assert_eq!(
        many.output
            .lines()
            .filter(|line| line.ends_with(".md"))
            .count(),
        1000
    );
    assert!(many.output.ends_with("[Find capped at 1000 matches]"));
}
