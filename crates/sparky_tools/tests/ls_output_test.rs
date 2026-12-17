use sparky_tools::{LsTool, Tool};

#[tokio::test]
async fn listing_keeps_sizes_relative_names_and_hidden_file_behavior() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    std::fs::write(root.join("café.txt"), "hello").unwrap();
    std::fs::write(root.join(".hidden.txt"), "no").unwrap();
    let result = LsTool
        .execute(serde_json::json!({"path": "."}), root.to_str().unwrap())
        .await
        .unwrap();
    assert!(!result.is_error);
    assert_eq!(
        result.output,
        format!(
            "Listing: . (recursive: false)\n\n[FILE] {:<40} 5 B\n",
            std::path::Path::new("café.txt").display()
        )
    );
}
