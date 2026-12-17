use crate::types::{ContentPart, Message, Role, ToolParamSchema};
use serde_json::{json, Value};

// Interpolating an owned Value in json! serializes it into a second JSON tree.
// Move the payload instead, especially for images and batches of tool results.
fn role_message(role: &str, field: &str, payload: Value) -> Value {
    let mut message = serde_json::Map::with_capacity(2);
    message.insert("role".into(), Value::String(role.into()));
    message.insert(field.into(), payload);
    Value::Object(message)
}

pub fn openai_messages(messages: &[Message]) -> Vec<Value> {
    fn openai_user_content(message: &Message) -> Value {
        if !message
            .content
            .iter()
            .any(|part| matches!(part, ContentPart::Image { .. }))
        {
            return Value::String(message.text());
        }
        Value::Array(
            message
                .content
                .iter()
                .filter_map(|part| match part {
                    ContentPart::Text { text } => Some(json!({ "type": "text", "text": text })),
                    ContentPart::Image { data, mime_type } => {
                        let mut image = json!({ "type": "image_url", "image_url": {} });
                        image["image_url"]["url"] =
                            Value::String(format!("data:{mime_type};base64,{data}"));
                        Some(image)
                    }
                    ContentPart::Thinking { thinking, .. } => {
                        Some(json!({ "type": "text", "text": thinking }))
                    }
                    ContentPart::ProviderState { .. } => None,
                })
                .collect(),
        )
    }

    messages
        .iter()
        .filter_map(|message| match &message.role {
            Role::System => Some(role_message(
                "system",
                "content",
                Value::String(message.text()),
            )),
            Role::User | Role::Custom(_) => Some(role_message(
                "user",
                "content",
                openai_user_content(message),
            )),
            Role::Assistant => {
                let text = message.text();
                let tool_calls = message.tool_calls.as_deref().unwrap_or_default();

                // Skip assistant messages with no text and no tool calls — they'd
                // produce an empty "content" field that strict OpenAI-compatible
                // endpoints reject with HTTP 400.
                if text.is_empty() && tool_calls.is_empty() {
                    return None;
                }

                // The OpenAI API spec says content should be `null` when there are
                // tool calls and no text, NOT an empty string. Strict-compatible
                // endpoints reject `"content": ""`.
                let content = if text.is_empty() {
                    Value::Null
                } else {
                    Value::String(text)
                };
                let mut value = role_message("assistant", "content", content);

                if !tool_calls.is_empty() {
                    value["tool_calls"] = Value::Array(
                        tool_calls
                            .iter()
                            .map(|call| {
                                json!({
                                    "id": call.id,
                                    "type": "function",
                                    "function": {
                                        "name": call.name,
                                        "arguments": call.arguments.to_string(),
                                    }
                                })
                            })
                            .collect(),
                    );
                }
                Some(value)
            }
            Role::Tool => message.tool_result.as_ref().map(|result| {
                json!({
                    "role": "tool",
                    "tool_call_id": result.tool_call_id,
                    "content": result.output,
                })
            }),
        })
        .collect()
}

pub fn openai_tools(tools: &[ToolParamSchema]) -> Vec<Value> {
    tools
        .iter()
        .map(|tool| {
            json!({
                "type": "function",
                "function": {
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.parameters,
                }
            })
        })
        .collect()
}

pub fn anthropic_messages(messages: &[Message]) -> (String, Vec<Value>) {
    let mut system = String::new();
    let mut formatted: Vec<Value> = Vec::new();

    // Temporary accumulator for consecutive tool results
    let mut pending_tool_results: Vec<Value> = Vec::new();

    fn flush_tool_results(formatted: &mut Vec<Value>, results: &mut Vec<Value>) {
        if results.is_empty() {
            return;
        }
        formatted.push(role_message(
            "user",
            "content",
            Value::Array(std::mem::take(results)),
        ));
    }

    for message in messages {
        match &message.role {
            Role::System => {
                flush_tool_results(&mut formatted, &mut pending_tool_results);
                system.push_str(&message.text());
                system.push('\n');
            }
            Role::User | Role::Custom(_) => {
                flush_tool_results(&mut formatted, &mut pending_tool_results);
                let mut content = Vec::new();
                for part in &message.content {
                    match part {
                        ContentPart::Text { text } => {
                            content.push(json!({ "type": "text", "text": text }));
                        }
                        ContentPart::Image { data, mime_type } => {
                            content.push(json!({
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": mime_type,
                                    "data": data,
                                },
                            }));
                        }
                        ContentPart::Thinking { thinking, .. } => {
                            content.push(json!({ "type": "text", "text": thinking }));
                        }
                        ContentPart::ProviderState { .. } => {}
                    }
                }
                formatted.push(role_message("user", "content", Value::Array(content)));
            }
            Role::Assistant => {
                flush_tool_results(&mut formatted, &mut pending_tool_results);
                let mut content = Vec::new();
                let text = message.text();
                if !text.is_empty() {
                    let mut block = json!({ "type": "text" });
                    block["text"] = Value::String(text);
                    content.push(block);
                }
                for call in message.tool_calls.as_deref().unwrap_or_default() {
                    content.push(json!({
                        "type": "tool_use",
                        "id": call.id,
                        "name": call.name,
                        "input": call.arguments,
                    }));
                }
                // Skip assistant messages with no text and no tool calls — empty content
                // would cause Anthropic to reject the request with HTTP 400.
                if !content.is_empty() {
                    formatted.push(role_message("assistant", "content", Value::Array(content)));
                }
            }
            Role::Tool => {
                if let Some(result) = &message.tool_result {
                    pending_tool_results.push(json!({
                        "type": "tool_result",
                        "tool_use_id": result.tool_call_id,
                        "content": result.output,
                        "is_error": result.is_error,
                    }));
                }
            }
        }
    }

    flush_tool_results(&mut formatted, &mut pending_tool_results);

    (system.trim().to_string(), formatted)
}

pub fn anthropic_tools(tools: &[ToolParamSchema]) -> Vec<Value> {
    tools
        .iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "description": tool.description,
                "input_schema": tool.parameters,
            })
        })
        .collect()
}

pub fn gemini_messages(messages: &[Message]) -> (Option<Value>, Vec<Value>) {
    let mut system = None;
    let mut contents = Vec::new();

    for message in messages {
        match &message.role {
            Role::System => {
                system = Some(json!({ "parts": [{ "text": message.text() }] }));
            }
            Role::User | Role::Custom(_) => {
                let parts = message
                    .content
                    .iter()
                    .filter_map(|part| match part {
                        ContentPart::Text { text }
                        | ContentPart::Thinking { thinking: text, .. } => {
                            Some(json!({ "text": text }))
                        }
                        ContentPart::Image { data, mime_type } => Some(json!({
                            "inline_data": { "mime_type": mime_type, "data": data }
                        })),
                        ContentPart::ProviderState { .. } => None,
                    })
                    .collect();
                contents.push(role_message("user", "parts", Value::Array(parts)));
            }
            Role::Assistant => {
                let mut parts = Vec::new();
                let text = message.text();
                if !text.is_empty() {
                    parts.push(json!({ "text": text }));
                }
                for call in message.tool_calls.as_deref().unwrap_or_default() {
                    parts.push(json!({
                        "functionCall": { "name": call.name, "args": call.arguments }
                    }));
                }
                contents.push(role_message("model", "parts", Value::Array(parts)));
            }
            Role::Tool => {
                if let Some(result) = &message.tool_result {
                    contents.push(json!({
                        "role": "user",
                        "parts": [{
                            "functionResponse": {
                                "name": result.tool_call_id,
                                "response": {
                                    "output": result.output,
                                    "is_error": result.is_error,
                                }
                            }
                        }]
                    }));
                }
            }
        }
    }

    (system, contents)
}

pub fn gemini_tools(tools: &[ToolParamSchema]) -> Value {
    let declarations = tools
        .iter()
        .map(|tool| {
            json!({
                "name": tool.name,
                "description": tool.description,
                "parameters": tool.parameters,
            })
        })
        .collect();
    // Move the completed declarations instead of interpolating their JSON
    // values through json!, which walks and copies every nested schema again.
    let mut group = serde_json::Map::new();
    group.insert("functionDeclarations".into(), Value::Array(declarations));
    Value::Array(vec![Value::Object(group)])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gemini_declarations_keep_the_exact_envelope_order_and_nested_schema() {
        let tools = [
            ToolParamSchema {
                name: "read_status".into(),
                description: "Read the \"answer\" \n résumé 東京.".into(),
                parameters: json!({
                    "type": "object",
                    "properties": {
                        "status": {"enum": ["ready", "pending"], "type": "string"},
                        "items": {"type": "array", "items": {"type": "integer"}}
                    },
                    "required": ["status"]
                }),
            },
            ToolParamSchema {
                name: "show_stats".into(),
                description: "Show stats.".into(),
                parameters: json!({"type": "object", "properties": {}}),
            },
        ];

        for count in 0..=tools.len() {
            let expected = json!([{
                "functionDeclarations": tools[..count].iter().map(|tool| json!({
                    "name": tool.name,
                    "description": tool.description,
                    "parameters": tool.parameters,
                })).collect::<Vec<_>>()
            }]);
            assert_eq!(
                gemini_tools(&tools[..count]).to_string(),
                expected.to_string()
            );
        }
    }

    #[test]
    fn multipart_payloads_preserve_order_and_provider_specific_shapes() {
        let mut user = Message::user_with_content(vec![
            ContentPart::Text { text: "A".into() },
            ContentPart::ProviderState {
                provider: "other".into(),
                data: json!({"opaque": true}),
            },
            ContentPart::Image {
                data: "YQ==".into(),
                mime_type: "image/png".into(),
            },
            ContentPart::Thinking {
                thinking: "B".into(),
                signature: None,
            },
        ]);
        user.role = Role::Custom("note".into());
        let messages = [user, Message::assistant("OK", Some(vec![]))];

        assert_eq!(
            openai_messages(&messages),
            vec![
                json!({"role": "user", "content": [
                    {"type": "text", "text": "A"},
                    {"type": "image_url", "image_url": {"url": "data:image/png;base64,YQ=="}},
                    {"type": "text", "text": "B"},
                ]}),
                json!({"role": "assistant", "content": "OK"}),
            ]
        );
        assert_eq!(
            anthropic_messages(&messages).1,
            vec![
                json!({"role": "user", "content": [
                    {"type": "text", "text": "A"},
                    {"type": "image", "source": {
                        "type": "base64", "media_type": "image/png", "data": "YQ=="
                    }},
                    {"type": "text", "text": "B"},
                ]}),
                json!({"role": "assistant", "content": [{"type": "text", "text": "OK"}]}),
            ]
        );
        assert_eq!(
            gemini_messages(&messages).1,
            vec![
                json!({"role": "user", "parts": [
                    {"text": "A"},
                    {"inline_data": {"mime_type": "image/png", "data": "YQ=="}},
                    {"text": "B"},
                ]}),
                json!({"role": "model", "parts": [{"text": "OK"}]}),
            ]
        );
    }

    #[test]
    fn openai_preserves_assistant_tool_calls_and_results() {
        let messages = vec![
            Message::assistant(
                "",
                Some(vec![crate::types::ToolCall {
                    id: "call-1".to_string(),
                    name: "read".to_string(),
                    arguments: json!({ "path": "README.md" }),
                }]),
            ),
            Message::tool_result("call-1", "contents", false),
        ];

        let formatted = openai_messages(&messages);
        assert_eq!(formatted[0]["tool_calls"][0]["function"]["name"], "read");
        assert_eq!(
            formatted[0]["tool_calls"][0]["function"]["arguments"],
            r#"{"path":"README.md"}"#
        );
        assert_eq!(formatted[1]["tool_call_id"], "call-1");
    }

    #[test]
    fn openai_skips_empty_assistant_messages() {
        let messages = vec![
            Message::user("hello"),
            // An assistant message with no text and no tool_calls — should be skipped
            Message::assistant("", None::<Vec<crate::types::ToolCall>>),
            Message::assistant("hi there", None),
        ];

        let formatted = openai_messages(&messages);

        // The empty assistant should be filtered out: user -> assistant
        assert_eq!(formatted.len(), 2);
        assert_eq!(formatted[0]["role"], "user");
        assert_eq!(formatted[1]["role"], "assistant");
        assert_eq!(formatted[1]["content"], "hi there");
    }

    #[test]
    fn openai_uses_null_content_for_assistant_with_only_tool_calls() {
        let messages = vec![
            Message::user("read a file"),
            Message::assistant(
                "",
                Some(vec![crate::types::ToolCall {
                    id: "call-1".to_string(),
                    name: "read".to_string(),
                    arguments: json!({"path": "README.md"}),
                }]),
            ),
        ];

        let formatted = openai_messages(&messages);

        assert_eq!(formatted.len(), 2);
        assert_eq!(formatted[1]["role"], "assistant");
        // Content should be null, not empty string
        assert!(formatted[1]["content"].is_null());
        assert_eq!(formatted[1]["tool_calls"][0]["function"]["name"], "read");
    }

    #[test]
    fn anthropic_merges_consecutive_tool_results() {
        let messages = vec![
            Message::user("read two files"),
            Message::assistant(
                "",
                Some(vec![
                    crate::types::ToolCall {
                        id: "toolu_1".to_string(),
                        name: "read".to_string(),
                        arguments: json!({ "path": "a.txt" }),
                    },
                    crate::types::ToolCall {
                        id: "toolu_2".to_string(),
                        name: "read".to_string(),
                        arguments: json!({ "path": "b.txt" }),
                    },
                ]),
            ),
            Message::tool_result("toolu_1", "contents of a", false),
            Message::tool_result("toolu_2", "contents of b", false),
            Message::assistant("Here are both files.", None),
        ];

        let (_system, formatted) = anthropic_messages(&messages);

        // Should have: user, assistant (with 2 tool_use), user (1 with 2 tool_results merged), assistant
        assert_eq!(formatted.len(), 4);

        // The third message should be a single user message with TWO tool_result blocks
        assert_eq!(formatted[2]["role"], "user");
        let content = formatted[2]["content"].as_array().unwrap();
        assert_eq!(content.len(), 2);
        assert_eq!(content[0]["type"], "tool_result");
        assert_eq!(content[0]["tool_use_id"], "toolu_1");
        assert_eq!(content[1]["type"], "tool_result");
        assert_eq!(content[1]["tool_use_id"], "toolu_2");
    }

    #[test]
    fn anthropic_skips_empty_assistant_content() {
        let messages = vec![
            Message::user("hello"),
            // An assistant message with no text and no tool_calls — should be skipped
            Message::assistant("", None::<Vec<crate::types::ToolCall>>),
            Message::assistant("hi there", None),
        ];

        let (_system, formatted) = anthropic_messages(&messages);

        // The empty assistant should be filtered out: user -> assistant
        assert_eq!(formatted.len(), 2);
        assert_eq!(formatted[0]["role"], "user");
        assert_eq!(formatted[1]["role"], "assistant");
        assert_eq!(formatted[1]["content"][0]["text"], "hi there");
    }
}
