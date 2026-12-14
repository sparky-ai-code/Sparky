use async_trait::async_trait;
use sparky_ai::{AssistantMessageEvent, CompletionOptions, EventStream, LlmProvider, Message};
use sparky_compaction::CompactionEngine;
use sparky_session::{SessionEntry, SessionManager};
use std::sync::Arc;
use std::time::Duration;

struct SummaryProvider;

struct HangingSummaryProvider;

#[async_trait]
impl LlmProvider for SummaryProvider {
    fn provider_name(&self) -> &str {
        "test"
    }

    async fn complete(
        &self,
        _messages: &[Message],
        _options: &CompletionOptions,
    ) -> anyhow::Result<Message> {
        Ok(Message::assistant("old work summarized", None))
    }

    async fn stream(
        &self,
        _messages: &[Message],
        _options: &CompletionOptions,
    ) -> anyhow::Result<EventStream> {
        Ok(Box::pin(tokio_stream::iter(vec![
            AssistantMessageEvent::TextDelta("old work summarized".into()),
            AssistantMessageEvent::Done { usage: None },
        ])))
    }
}

#[async_trait]
impl LlmProvider for HangingSummaryProvider {
    fn provider_name(&self) -> &str {
        "hanging-test"
    }

    async fn complete(
        &self,
        _messages: &[Message],
        _options: &CompletionOptions,
    ) -> anyhow::Result<Message> {
        anyhow::bail!("the compaction test must use the streaming contract")
    }

    async fn stream(
        &self,
        _messages: &[Message],
        _options: &CompletionOptions,
    ) -> anyhow::Result<EventStream> {
        std::future::pending::<anyhow::Result<EventStream>>().await
    }
}

#[tokio::test]
async fn compaction_replaces_old_prefix_with_summary_and_keeps_recent_message() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    for index in 0..4 {
        session
            .append_message(Message::user(format!(
                "message-{index}:{}",
                "x".repeat(100_000)
            )))
            .await
            .unwrap();
    }

    let compacted = CompactionEngine::new(0.0)
        .compact(&mut session, Arc::new(SummaryProvider), "test-model", 1)
        .await
        .unwrap();

    assert!(compacted);
    assert_eq!(session.entry_count(), 2);
    let context = session.build_context_messages();
    assert_eq!(context.len(), 2);
    assert_eq!(
        context[0].text(),
        "[Compaction Summary]: old work summarized"
    );
    assert!(context[1].text().starts_with("message-3:"));
}

#[tokio::test]
async fn forced_compaction_replaces_history_even_when_it_fits_the_tail_budget() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session
        .append_message(Message::user("old work ".repeat(500)))
        .await
        .unwrap();
    session
        .append_message(Message::user("what comes next?"))
        .await
        .unwrap();

    let compacted = CompactionEngine::default()
        .compact_now(
            &mut session,
            Arc::new(SummaryProvider),
            "test-model",
            64_000,
        )
        .await
        .unwrap();

    assert!(compacted);
    let context = session.build_context_messages();
    assert_eq!(context.len(), 2);
    assert_eq!(
        context[0].text(),
        "[Compaction Summary]: old work summarized"
    );
    assert_eq!(context[1].text(), "what comes next?");
}

#[tokio::test]
async fn forced_compaction_skips_an_empty_prefix_when_only_one_message_can_be_kept() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    let id = session
        .append_message(Message::user("current"))
        .await
        .unwrap();
    // Custom entries appear in context but cannot anchor a retained suffix.
    session
        .append_entry(SessionEntry::CustomMessage {
            id: "note".into(),
            parent_id: Some(id),
            timestamp: chrono::Utc::now().to_rfc3339(),
            custom_type: "note".into(),
            content: "still relevant".into(),
            display: true,
        })
        .await
        .unwrap();

    let compacted = CompactionEngine::default()
        .compact_now(
            &mut session,
            Arc::new(SummaryProvider),
            "test-model",
            64_000,
        )
        .await
        .unwrap();

    assert!(!compacted);
    assert_eq!(session.entry_count(), 2);
}

#[tokio::test]
async fn repeated_compaction_keeps_a_bounded_same_session_tail() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    let provider = Arc::new(SummaryProvider);

    for index in 0..8 {
        session
            .append_message(Message::user(format!(
                "message-{index}:{}",
                "x".repeat(8_000)
            )))
            .await
            .unwrap();
    }

    let engine = CompactionEngine::new(0.0);
    assert!(engine
        .compact(&mut session, provider.clone(), "test-model", 1)
        .await
        .unwrap());

    for index in 8..12 {
        session
            .append_message(Message::user(format!(
                "message-{index}:{}",
                "y".repeat(8_000)
            )))
            .await
            .unwrap();
    }

    assert!(engine
        .compact(&mut session, provider, "test-model", 1)
        .await
        .unwrap());

    let context = session.build_context_messages();
    assert_eq!(context.len(), 2);
    assert!(context[0].text().contains("old work summarized"));
    assert!(context[1].text().starts_with("message-11:"));
    assert!(session.entry_count() <= 3);
}

#[tokio::test]
async fn compaction_times_out_without_writing_a_partial_summary() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    for index in 0..4 {
        session
            .append_message(Message::user(format!(
                "message-{index}:{}",
                "x".repeat(1_000)
            )))
            .await
            .unwrap();
    }

    let engine = CompactionEngine::new_with_timeout(0.0, Duration::from_millis(10));
    let operation = engine.compact(
        &mut session,
        Arc::new(HangingSummaryProvider),
        "test-model",
        1,
    );
    let error = tokio::time::timeout(Duration::from_secs(1), operation)
        .await
        .unwrap()
        .unwrap_err();
    assert!(error.to_string().contains("timed out"));
    assert_eq!(session.entry_count(), 4);
}

#[tokio::test]
async fn consecutive_overflows_advance_past_real_messages_not_just_the_summary() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    for text in ["old", "middle", "current"] {
        session.append_message(Message::user(text)).await.unwrap();
    }
    let engine = CompactionEngine::default();
    for count in [3, 2] {
        assert!(engine
            .compact_now(
                &mut session,
                Arc::new(SummaryProvider),
                "test-model",
                64_000
            )
            .await
            .unwrap());
        session = SessionManager::load(cwd, session.session_id())
            .await
            .unwrap();
        let context = session.build_context_messages();
        assert_eq!(context.len(), count);
        assert_eq!(context.last().unwrap().text(), "current");
    }
    let entries = session.entry_count();
    assert!(!engine
        .compact_now(
            &mut session,
            Arc::new(SummaryProvider),
            "test-model",
            64_000
        )
        .await
        .unwrap());
    assert_eq!(session.entry_count(), entries);
}

#[tokio::test]
async fn a_cutoff_inside_parallel_tool_results_keeps_the_whole_exchange() {
    let dir = tempfile::tempdir().unwrap();
    let cwd = dir.path().to_str().unwrap();
    let mut session = SessionManager::create_new(cwd, None).await.unwrap();
    session.append_message(Message::user("old")).await.unwrap();
    let calls = ["a", "b"].map(|id| sparky_ai::ToolCall {
        id: id.into(),
        name: "read".into(),
        arguments: serde_json::json!({}),
    });
    session
        .append_message(Message::assistant("", Some(calls.into())))
        .await
        .unwrap();
    for id in ["a", "b"] {
        session
            .append_message(Message::tool_result(id, id.repeat(200), false))
            .await
            .unwrap();
    }
    session
        .append_message(Message::user("current"))
        .await
        .unwrap();
    let before = session.build_context_messages();
    assert!(CompactionEngine::default()
        .compact_now(&mut session, Arc::new(SummaryProvider), "test-model", 120)
        .await
        .unwrap());
    let reloaded = SessionManager::load(cwd, session.session_id())
        .await
        .unwrap();
    assert_eq!(reloaded.build_context_messages()[1..], before[1..]);
}
