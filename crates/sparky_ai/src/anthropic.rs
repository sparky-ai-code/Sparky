use crate::formatting::{anthropic_messages, anthropic_tools};
use crate::provider::{CompletionOptions, EventStream, LlmProvider};
use crate::retry::send_with_retry;
use crate::stream_parser;
use crate::types::{Message, ToolCall};
use async_trait::async_trait;
use reqwest::Client;
use serde_json::{json, Value};

pub struct AnthropicProvider {
    api_key: String,
    base_url: String,
    client: Client,
}

impl AnthropicProvider {
    pub fn new(api_key: impl Into<String>, base_url: Option<String>) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url.unwrap_or_else(|| "https://api.anthropic.com/v1".to_string()),
            client: Client::new(),
        }
    }

    fn validate_api_key(&self) -> anyhow::Result<()> {
        anyhow::ensure!(
            !self.api_key.trim().is_empty(),
            "ERROR: ANTHROPIC_API_KEY environment variable is not set. Set it before running sparky."
        );
        Ok(())
    }

    fn supports_request_gzip(&self) -> bool {
        self.base_url.trim_end_matches('/') == "https://api.anthropic.com/v1"
    }

    fn request_body(
        &self,
        messages: &[Message],
        options: &CompletionOptions,
        stream: bool,
    ) -> Value {
        let (system_prompt, formatted_msgs) = anthropic_messages(messages);

        let mut body = json!({
            "model": options.model,
            "max_tokens": options.max_tokens.unwrap_or(sparky_config::DEFAULT_MAX_OUTPUT_TOKENS),
            "messages": null,
        });
        body["messages"] = Value::Array(formatted_msgs);
        if stream {
            body["stream"] = json!(true);
        }

        if !system_prompt.is_empty() {
            body["system"] = Value::String(system_prompt);
        }

        if !options.tools.is_empty() {
            body["tools"] = Value::Array(anthropic_tools(&options.tools));
        }
        if let Some(effort) = options.reasoning_effort.as_deref() {
            body["output_config"] = json!({ "effort": effort });
        }
        self.apply_prompt_cache(&mut body, options.prompt_cache);
        body
    }

    fn apply_prompt_cache(&self, body: &mut Value, enabled: bool) {
        if !enabled || !self.supports_request_gzip() {
            return;
        }
        if let Some(system) = body["system"].as_str().map(str::to_owned) {
            body["system"] = json!([{
                "type": "text",
                "text": system,
                "cache_control": { "type": "ephemeral" }
            }]);
        }
        if let Some(tools) = body["tools"].as_array_mut() {
            if let Some(last) = tools.last_mut() {
                last["cache_control"] = json!({ "type": "ephemeral" });
            }
        }
    }
}

#[async_trait]
impl LlmProvider for AnthropicProvider {
    fn provider_name(&self) -> &str {
        "anthropic"
    }

    async fn complete(
        &self,
        messages: &[Message],
        options: &CompletionOptions,
    ) -> anyhow::Result<Message> {
        self.validate_api_key()?;
        let body = self.request_body(messages, options, false);

        let encoded = crate::request_body::encode_json(&body, self.supports_request_gzip())?;
        let resp = send_with_retry("anthropic", || async {
            let mut request = self
                .client
                .post(format!("{}/messages", self.base_url))
                .header("x-api-key", &self.api_key)
                .header("anthropic-version", "2023-06-01")
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(encoded.bytes.clone());
            if encoded.compressed {
                request = request.header(reqwest::header::CONTENT_ENCODING, "gzip");
            }
            request.send().await
        })
        .await?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await?;
            let hint = if matches!(status.as_u16(), 401 | 403) {
                " Check that ANTHROPIC_API_KEY is valid and authorized for this model."
            } else {
                ""
            };
            anyhow::bail!("Anthropic API error (HTTP {}): {}{}", status, err, hint);
        }

        let val: Value = resp.json().await?;
        let content_arr = val["content"].as_array();

        let mut text_buf = String::new();
        let mut tool_calls = Vec::new();

        if let Some(arr) = content_arr {
            for item in arr {
                if item["type"] == "text" {
                    if let Some(txt) = item["text"].as_str() {
                        text_buf.push_str(txt);
                    }
                } else if item["type"] == "tool_use" {
                    let id = item["id"].as_str().unwrap_or("").to_string();
                    let name = item["name"].as_str().unwrap_or("").to_string();
                    let input = item["input"].clone();
                    tool_calls.push(ToolCall {
                        id,
                        name,
                        arguments: input,
                    });
                }
            }
        }

        let mut msg = Message::assistant(
            text_buf,
            if tool_calls.is_empty() {
                None
            } else {
                Some(tool_calls)
            },
        );
        msg.provider = Some("anthropic".to_string());
        msg.model = Some(options.model.clone());
        Ok(msg)
    }

    async fn stream(
        &self,
        messages: &[Message],
        options: &CompletionOptions,
    ) -> anyhow::Result<EventStream> {
        self.validate_api_key()?;
        let body = self.request_body(messages, options, true);

        let encoded = crate::request_body::encode_json(&body, self.supports_request_gzip())?;
        let resp = send_with_retry("anthropic", || async {
            let mut request = self
                .client
                .post(format!("{}/messages", self.base_url))
                .header("x-api-key", &self.api_key)
                .header("anthropic-version", "2023-06-01")
                .header(reqwest::header::CONTENT_TYPE, "application/json")
                .body(encoded.bytes.clone());
            if encoded.compressed {
                request = request.header(reqwest::header::CONTENT_ENCODING, "gzip");
            }
            request.send().await
        })
        .await?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err = resp.text().await?;
            let hint = if matches!(status.as_u16(), 401 | 403) {
                " Check that ANTHROPIC_API_KEY is valid and authorized for this model."
            } else {
                ""
            };
            anyhow::bail!("Anthropic API error (HTTP {}): {}{}", status, err, hint);
        }

        Ok(stream_parser::anthropic(resp))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prompt_cache_hint_is_added_only_when_enabled_on_official_endpoint() {
        let provider = AnthropicProvider::new("test-key", None);
        let mut body = json!({ "system": "stable system prefix", "tools": [{"name":"read"}] });
        provider.apply_prompt_cache(&mut body, true);
        assert_eq!(body["system"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!(body["tools"][0]["cache_control"]["type"], "ephemeral");

        let mut disabled = json!({ "system": "stable system prefix" });
        provider.apply_prompt_cache(&mut disabled, false);
        assert!(disabled["system"].is_string());

        let custom = AnthropicProvider::new("test-key", Some("https://gateway.example/v1".into()));
        let mut custom_body = json!({ "system": "stable system prefix" });
        custom.apply_prompt_cache(&mut custom_body, true);
        assert!(custom_body["system"].is_string());
    }

    #[test]
    fn formatted_request_keeps_optional_fields_and_cache_policy() {
        let messages = [
            Message::system("System instructions"),
            Message::user_with_content(vec![
                crate::ContentPart::Text {
                    text: "Inspect this.".into(),
                },
                crate::ContentPart::Image {
                    data: "YWJj".into(),
                    mime_type: "image/png".into(),
                },
            ]),
        ];
        let options = CompletionOptions {
            max_tokens: Some(64),
            reasoning_effort: Some("medium".into()),
            tools: vec![crate::ToolParamSchema {
                name: "inspect".into(),
                description: "Inspect the fixture".into(),
                parameters: json!({"type": "object"}),
            }],
            prompt_cache: true,
            ..Default::default()
        };
        let (system, formatted) = anthropic_messages(&messages);
        for official in [false, true] {
            let provider = AnthropicProvider::new(
                "unit-test",
                (!official).then(|| "https://local.example/v1".into()),
            );
            for stream in [false, true] {
                let mut expected = json!({
                    "model": options.model,
                    "messages": formatted,
                    "max_tokens": 64,
                    "system": system,
                    "tools": anthropic_tools(&options.tools),
                    "output_config": { "effort": "medium" },
                });
                if stream {
                    expected["stream"] = json!(true);
                }
                if official {
                    expected["system"] = json!([{
                        "type": "text",
                        "text": system,
                        "cache_control": { "type": "ephemeral" },
                    }]);
                    expected["tools"][0]["cache_control"] = json!({ "type": "ephemeral" });
                }
                let actual = provider.request_body(&messages, &options, stream);
                assert_eq!(
                    serde_json::to_vec(&actual).unwrap(),
                    serde_json::to_vec(&expected).unwrap()
                );
            }
        }
    }

    #[test]
    fn request_gzip_is_limited_to_the_canonical_anthropic_endpoint() {
        assert!(AnthropicProvider::new("", None).supports_request_gzip());
        assert!(
            !AnthropicProvider::new("", Some("https://gateway.example/v1".into()))
                .supports_request_gzip()
        );
    }
}
