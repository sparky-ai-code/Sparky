use async_trait::async_trait;
use sparky_agent::{AgentLoop, AgentLoopOptions};
use sparky_ai::{AssistantMessageEvent, CompletionOptions, EventStream, LlmProvider, Message};
use sparky_extensions::EventBus;
use sparky_session::SessionManager;
use sparky_tools::{Tool, ToolExecutionResult, ToolRegistry};
use std::sync::{
    atomic::{AtomicUsize, Ordering},
    Arc,
};

struct ReadSample;
#[async_trait]
impl Tool for ReadSample {
    fn name(&self) -> &str {
        "read_sample"
    }
    fn label(&self) -> &str {
        "Read sample"
    }
    fn description(&self) -> &str {
        "Return the fixed sample"
    }
    fn parameters(&self) -> serde_json::Value {
        serde_json::json!({"type":"object","properties":{"sample":{"type":"integer"}}})
    }
    async fn execute(
        &self,
        args: serde_json::Value,
        _cwd: &str,
    ) -> anyhow::Result<ToolExecutionResult> {
        assert_eq!(args, serde_json::json!({"sample": 7}));
        Ok(ToolExecutionResult::success("sample=7"))
    }
}

struct LocalProvider {
    attempts: AtomicUsize,
    expected_names: Vec<String>,
}

#[async_trait]
impl LlmProvider for LocalProvider {
    fn provider_name(&self) -> &str {
        "local-test"
    }
    async fn complete(&self, _: &[Message], _: &CompletionOptions) -> anyhow::Result<Message> {
        anyhow::bail!("not used by the turn runner")
    }
    async fn stream(
        &self,
        messages: &[Message],
        options: &CompletionOptions,
    ) -> anyhow::Result<EventStream> {
        let attempt = self.attempts.fetch_add(1, Ordering::Relaxed);
        assert_eq!(options.model, "fixture-model");
        assert_eq!(options.temperature, Some(0.25));
        assert_eq!(
            options.max_tokens,
            Some(sparky_config::max_output_tokens_for_model("fixture-model"))
        );
        assert_eq!(options.reasoning_effort.as_deref(), Some("medium"));
        assert!(!options.prompt_cache);
        assert!(options
            .tools
            .iter()
            .map(|tool| &tool.name)
            .eq(&self.expected_names));
        let sample = options
            .tools
            .iter()
            .find(|tool| tool.name == "read_sample")
            .unwrap();
        assert_eq!(sample.description, "Return the fixed sample");
        assert_eq!(sample.parameters, ReadSample.parameters());
        let results = messages
            .iter()
            .filter(|message| {
                message
                    .tool_result
                    .as_ref()
                    .is_some_and(|result| result.output == "sample=7")
            })
            .count();
        assert_eq!(results, attempt);
        let delta = if attempt < 2 {
            AssistantMessageEvent::ToolCallDelta {
                id: format!("sample-{attempt}"),
                name: "read_sample".into(),
                arguments_delta: r#"{"sample":7}"#.into(),
            }
        } else {
            AssistantMessageEvent::TextDelta("finished".into())
        };
        Ok(Box::pin(futures::stream::iter([
            delta,
            AssistantMessageEvent::Done { usage: None },
        ])))
    }
}

#[tokio::test]
async fn native_provider_receives_matching_settings_and_tool_catalog_each_round() {
    let workspace =
        std::env::temp_dir().join(format!("sparky-completion-test-{}", std::process::id()));
    let cwd = workspace.to_str().unwrap().to_owned();
    let mut session = SessionManager::create_new(&cwd, None).await.unwrap();
    let mut registry = ToolRegistry::new();
    registry.register(Arc::new(ReadSample));
    let provider = Arc::new(LocalProvider {
        attempts: AtomicUsize::new(0),
        expected_names: registry
            .get_schemas_for_mode(false)
            .into_iter()
            .map(|tool| tool.name)
            .collect(),
    });
    let runner = AgentLoop::new(
        provider.clone(),
        registry,
        EventBus::new(),
        AgentLoopOptions {
            cwd,
            workspace_context: false,
            context_window_tokens: None,
            model_name: "fixture-model".into(),
            temperature: Some(0.25),
            reasoning_effort: Some("medium".into()),
            prompt_cache: false,
            ..AgentLoopOptions::default()
        },
    );
    let finished = runner
        .run_turn("Read the sample twice.", &mut session)
        .await;
    drop(session);
    tokio::fs::remove_dir_all(workspace).await.unwrap();
    assert_eq!(finished.unwrap(), "finished");
    assert_eq!(provider.attempts.load(Ordering::Relaxed), 3);
}
