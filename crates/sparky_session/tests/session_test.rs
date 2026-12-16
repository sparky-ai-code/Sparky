use sparky_ai::{ContentPart, Message, Role, ToolCall};
use sparky_session::{SessionEntry, SessionManager};
use tempfile::tempdir;

#[tokio::test]
async fn buffered_rewrite_preserves_exact_jsonl_and_resumes_large_entries() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session
        .append_message(Message::user("before"))
        .await
        .unwrap();
    let large = "海外✨\n\t\\quoted\"".repeat(8_000);
    session
        .append_message(Message::user(large.clone()))
        .await
        .unwrap();
    session
        .append_message(Message::user("after"))
        .await
        .unwrap();

    let original = tokio::fs::read(session.session_file()).await.unwrap();
    session.rewrite_session_file().await.unwrap();
    let rewritten = tokio::fs::read(session.session_file()).await.unwrap();
    assert_eq!(rewritten, original);

    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    let messages = reloaded.build_context_messages();
    assert_eq!(messages.len(), 3);
    assert_eq!(messages[0].text(), "before");
    assert_eq!(messages[1].text(), large);
    assert_eq!(messages[2].text(), "after");
}

#[tokio::test]
async fn test_session_manager_flow() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();

    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    assert!(!session.session_id().is_empty());

    let id1 = session
        .append_message(Message::user("Hello Sparky"))
        .await
        .unwrap();
    let id2 = session
        .append_message(Message::assistant("Hello! How can I help you?", None))
        .await
        .unwrap();

    assert_ne!(id1, id2);
    assert_eq!(id1.len(), 36);
    assert_eq!(id2.len(), 36);
    assert_eq!(uuid::Uuid::parse_str(&id1).unwrap().to_string(), id1);
    assert_eq!(uuid::Uuid::parse_str(&id2).unwrap().to_string(), id2);

    let messages = session.build_context_messages();
    assert_eq!(messages.len(), 2);
    assert_eq!(messages[0].text(), "Hello Sparky");
    assert_eq!(messages[1].text(), "Hello! How can I help you?");
    session.save().await.unwrap();
}

#[tokio::test]
async fn resumes_the_exact_session_with_its_message_history() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let session_id = {
        let mut session = SessionManager::create_new(cwd, None).await.unwrap();
        session
            .append_message(Message::user("Build a blue dashboard"))
            .await
            .unwrap();
        session
            .append_message(Message::assistant("I built the dashboard.", None))
            .await
            .unwrap();
        session.session_id().to_string()
    };

    let mut resumed = SessionManager::load(cwd, &session_id).await.unwrap();
    let before_follow_up = resumed.build_context_messages();
    assert_eq!(before_follow_up.len(), 2);
    assert_eq!(before_follow_up[0].text(), "Build a blue dashboard");
    assert_eq!(before_follow_up[1].text(), "I built the dashboard.");

    resumed
        .append_message(Message::user("Make that dashboard green"))
        .await
        .unwrap();
    let after_follow_up = resumed.build_context_messages();
    assert_eq!(after_follow_up.len(), 3);
    assert_eq!(after_follow_up[2].text(), "Make that dashboard green");
}

#[tokio::test]
async fn loads_existing_sessions_with_opaque_provider_state() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let session = SessionManager::create_new(cwd, None).await.unwrap();
    let session_id = session.session_id().to_string();
    let session_file = session.session_file().to_path_buf();
    drop(session);

    let mut contents = tokio::fs::read_to_string(&session_file).await.unwrap();
    let entry_id = uuid::Uuid::new_v4().to_string();
    let entry = serde_json::json!({
        "type": "message",
        "id": entry_id,
        "parent_id": null,
        "timestamp": chrono::Utc::now().to_rfc3339(),
        "message": {
            "role": "assistant",
            "content": [
                { "type": "text", "text": "The visible reply." },
                {
                    "type": "provider_state",
                    "provider": "openai-codex",
                    "data": {
                        "type": "reasoning",
                        "id": "reasoning-1",
                        "encrypted_content": "opaque-state",
                        "summary": []
                    }
                }
            ],
            "timestamp": 1,
            "provider": "openai-codex",
            "model": "gpt-5.6-sol"
        }
    });
    contents.push_str(&format!("{}\n", serde_json::to_string(&entry).unwrap()));
    tokio::fs::write(&session_file, contents).await.unwrap();

    let resumed = SessionManager::load(cwd, &session_id).await.unwrap();
    let messages = resumed.build_context_messages();

    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0].text(), "The visible reply.");
    assert!(messages[0].content.iter().any(|part| {
        matches!(
            part,
            ContentPart::ProviderState { provider, data }
                if provider == "openai-codex"
                    && data["encrypted_content"] == "opaque-state"
        )
    }));
}

#[tokio::test]
async fn rejects_non_uuid_session_paths() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();

    let error = SessionManager::load(cwd, "..\\outside")
        .await
        .err()
        .expect("path-like session ids must be rejected");
    assert!(error.to_string().contains("Invalid Sparky session id"));
}

#[tokio::test]
async fn compaction_trims_memory_and_rebuilds_summary_plus_kept_messages() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();

    session
        .append_message(Message::user("old one"))
        .await
        .unwrap();
    session
        .append_message(Message::assistant("old two", None))
        .await
        .unwrap();
    let first_kept_id = session
        .append_message(Message::user("recent one"))
        .await
        .unwrap();
    session
        .append_message(Message::assistant("recent two", None))
        .await
        .unwrap();

    let compaction_id = uuid::Uuid::new_v4().to_string();
    session
        .append_entry(SessionEntry::Compaction {
            id: compaction_id,
            parent_id: None,
            timestamp: chrono::Utc::now().to_rfc3339(),
            summary: "summary of old messages".to_string(),
            first_kept_entry_id: first_kept_id.clone(),
            tokens_before: 42,
        })
        .await
        .unwrap();

    assert_eq!(session.trim_entries_before(&first_kept_id).unwrap(), 2);
    assert_eq!(session.entry_count(), 3);

    let messages = session.build_context_messages();
    assert_eq!(messages.len(), 3);
    assert_eq!(
        messages[0].text(),
        "[Compaction Summary]: summary of old messages"
    );
    assert_eq!(messages[1].text(), "recent one");
    assert_eq!(messages[2].text(), "recent two");

    session
        .append_message(Message::user("after compaction"))
        .await
        .unwrap();
    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    assert_eq!(reloaded.entry_count(), 4);
    let reloaded_messages = reloaded.build_context_messages();
    assert_eq!(reloaded_messages.len(), 4);
    assert_eq!(
        reloaded_messages[0].text(),
        "[Compaction Summary]: summary of old messages"
    );
    assert_eq!(reloaded_messages[3].text(), "after compaction");
}

#[tokio::test]
async fn appended_session_rows_preserve_exact_json_lines() {
    let workspace = tempfile::tempdir().unwrap();
    let cwd = workspace.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    let mut expected = tokio::fs::read(session.session_file()).await.unwrap();
    let rows = [
        SessionEntry::Message {
            id: "first".into(),
            parent_id: None,
            timestamp: "fixed".into(),
            message: Message::user("Text ☀️ with \n embedded \r\n line breaks and \"quotes\"."),
        },
        SessionEntry::CustomMessage {
            id: "rich".into(),
            parent_id: Some("first".into()),
            timestamp: "fixed".into(),
            custom_type: "artifact".into(),
            content: "سجل \"\\\n".repeat(32 * 1024),
            display: true,
        },
    ];
    for row in rows {
        expected.extend(serde_json::to_string(&row).unwrap().bytes());
        expected.push(b'\n');
        session.append_entry(row).await.unwrap();
        assert_eq!(
            tokio::fs::read(session.session_file()).await.unwrap(),
            expected
        );
    }
    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    assert_eq!(reloaded.entry_count(), 2);
}

#[tokio::test]
async fn concurrent_managers_append_complete_json_lines() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let session = SessionManager::create_new(cwd, None).await.unwrap();
    let session_id = session.session_id().to_string();
    let session_file = session.session_file().to_path_buf();
    drop(session);

    let mut first = SessionManager::load(cwd, &session_id).await.unwrap();
    let mut second = SessionManager::load(cwd, &session_id).await.unwrap();
    let (first_result, second_result) = tokio::join!(
        async {
            for index in 0..50 {
                first
                    .append_message(Message::user(format!("first-{index}")))
                    .await?;
            }
            anyhow::Ok(())
        },
        async {
            for index in 0..50 {
                second
                    .append_message(Message::user(format!("second-{index}")))
                    .await?;
            }
            anyhow::Ok(())
        }
    );
    first_result.unwrap();
    second_result.unwrap();

    let content = tokio::fs::read_to_string(session_file).await.unwrap();
    let lines: Vec<_> = content.lines().collect();
    assert_eq!(lines.len(), 101);
    for line in lines {
        serde_json::from_str::<serde_json::Value>(line).unwrap();
    }
}

#[tokio::test]
async fn custom_messages_are_restored_as_user_context() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session
        .append_entry(SessionEntry::CustomMessage {
            id: uuid::Uuid::new_v4().to_string(),
            parent_id: None,
            timestamp: chrono::Utc::now().to_rfc3339(),
            custom_type: "note".to_string(),
            content: "remember this constraint".to_string(),
            display: false,
        })
        .await
        .unwrap();

    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    let context = reloaded.build_context_messages();
    assert_eq!(context.len(), 1);
    assert_eq!(context[0].text(), "remember this constraint");
}

#[tokio::test]
async fn recovered_tool_batches_keep_results_and_fill_missing_calls_in_order() {
    let workspace = tempfile::tempdir().unwrap();
    let cwd = workspace.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    let call = |id: &str| ToolCall {
        id: id.into(),
        name: "read".into(),
        arguments: serde_json::json!({}),
    };
    for message in [
        Message::assistant(
            "",
            Some(vec![
                call("missing-first"),
                call("recorded"),
                call("missing-last"),
                call("duplicate"),
                call("duplicate"),
            ]),
        ),
        Message::tool_result("duplicate", "first output", false),
        Message::tool_result("recorded", "second output", false),
        Message::tool_result("duplicate", "third output", false),
        Message::tool_result("duplicate", "orphan", false),
        Message::user("Next turn"),
        Message::assistant("", Some(vec![call("missing-at-end")])),
    ] {
        session.append_message(message).await.unwrap();
    }

    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    let context = reloaded.build_context_messages();
    let results: Vec<_> = context
        .iter()
        .filter_map(|message| message.tool_result.as_ref())
        .map(|result| (result.tool_call_id.as_str(), result.is_error))
        .collect();
    assert_eq!(
        results,
        [
            ("duplicate", false),
            ("recorded", false),
            ("duplicate", false),
            ("missing-first", true),
            ("missing-last", true),
            ("missing-at-end", true),
        ],
    );
    assert_eq!(context[6].text(), "Next turn");
}

#[tokio::test]
async fn interrupted_tool_calls_are_repaired_before_the_next_message() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session
        .append_message(Message::user("Start the preview server"))
        .await
        .unwrap();
    session
        .append_message(Message::assistant(
            "",
            Some(vec![ToolCall {
                id: "call-preview".to_string(),
                name: "bash".to_string(),
                arguments: serde_json::json!({ "command": "python -m http.server 8080" }),
            }]),
        ))
        .await
        .unwrap();
    session
        .append_message(Message::user("Test it in the browser"))
        .await
        .unwrap();

    let context = session.build_context_messages();
    assert_eq!(context.len(), 4);
    assert_eq!(context[2].role, Role::Tool);
    let repaired = context[2].tool_result.as_ref().unwrap();
    assert_eq!(repaired.tool_call_id, "call-preview");
    assert!(repaired.is_error);
    assert!(repaired.output.contains("interrupted"));
    assert_eq!(context[3].text(), "Test it in the browser");
}

#[tokio::test]
async fn complete_tool_calls_are_not_modified_and_orphan_results_are_removed() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session
        .append_message(Message::assistant(
            "",
            Some(vec![ToolCall {
                id: "call-status".to_string(),
                name: "preview_status".to_string(),
                arguments: serde_json::json!({}),
            }]),
        ))
        .await
        .unwrap();
    session
        .append_message(Message::tool_result("call-status", "ready", false))
        .await
        .unwrap();
    session
        .append_message(Message::tool_result("orphan", "invalid", false))
        .await
        .unwrap();

    let context = session.build_context_messages();
    assert_eq!(context.len(), 2);
    assert_eq!(context[1].tool_result.as_ref().unwrap().output, "ready");
}

#[tokio::test]
async fn restores_only_the_selected_branch_before_and_after_reload() {
    let dir = tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    let root = session
        .append_message(Message::user("shared root"))
        .await
        .unwrap();
    session
        .append_message(Message::user("abandoned branch"))
        .await
        .unwrap();

    session
        .append_entry(SessionEntry::Message {
            id: uuid::Uuid::new_v4().to_string(),
            parent_id: Some(root),
            timestamp: chrono::Utc::now().to_rfc3339(),
            message: Message::user("selected branch"),
        })
        .await
        .unwrap();
    let session_id = session.session_id().to_owned();
    let reloaded = SessionManager::load(cwd, &session_id).await.unwrap();

    for model in [&session, &reloaded] {
        assert_eq!(model.entry_count(), 3);
        let context = model.build_context_messages();
        assert_eq!(context.len(), 2);
        assert_eq!(context[0].text(), "shared root");
        assert_eq!(context[1].text(), "selected branch");
    }
}
