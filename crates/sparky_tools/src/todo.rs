use crate::tool::{Tool, ToolExecutionResult};
use async_trait::async_trait;
use serde_json::{json, Value};

pub const TODO_WRITE_TOOL_NAME: &str = "todo_write";

const STATUS_PENDING: &str = "pending";
const STATUS_IN_PROGRESS: &str = "in_progress";
const STATUS_COMPLETED: &str = "completed";

/// Replaces the thread's todo list. Every call carries the complete list, so the
/// latest call is the source of truth. The list persists across turns because the
/// call stays in the session history, and the desktop adapter mirrors it into the
/// plan panel.
pub struct TodoWriteTool;

#[async_trait]
impl Tool for TodoWriteTool {
    fn name(&self) -> &str {
        TODO_WRITE_TOOL_NAME
    }

    fn label(&self) -> &str {
        "Update Todos"
    }

    fn description(&self) -> &str {
        "Replace the thread's todo list with the complete, ordered list. Use it to track multi-step work. Send [] to wipe the list. The list persists across turns."
    }

    fn parameters(&self) -> serde_json::Value {
        json!({
            "type": "object",
            "properties": {
                "todos": {
                    "type": "array",
                    "description": "The complete ordered todo list. Send an empty array to clear it.",
                    "items": {
                        "type": "object",
                        "properties": {
                            "content": {
                                "type": "string",
                                "description": "Short imperative task, for example 'Run focused tests'"
                            },
                            "status": {
                                "type": "string",
                                "enum": [STATUS_PENDING, STATUS_IN_PROGRESS, STATUS_COMPLETED],
                                "description": "pending, in_progress, or completed. At most one item may be in_progress."
                            }
                        },
                        "required": ["content", "status"]
                    }
                }
            },
            "required": ["todos"]
        })
    }

    async fn execute(&self, args: Value, _cwd: &str) -> anyhow::Result<ToolExecutionResult> {
        let Some(todos) = args.get("todos").and_then(Value::as_array) else {
            return Ok(ToolExecutionResult::error("Missing 'todos' array"));
        };

        let mut in_progress = 0usize;
        let mut completed = 0usize;
        let mut lines = Vec::with_capacity(todos.len());
        for (index, todo) in todos.iter().enumerate() {
            let position = index + 1;
            let content = todo
                .get("content")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|value| !value.is_empty());
            let Some(content) = content else {
                return Ok(ToolExecutionResult::error(format!(
                    "Todo {position} needs non-empty 'content'"
                )));
            };
            let status = todo.get("status").and_then(Value::as_str).unwrap_or_default();
            let marker = match status {
                STATUS_PENDING => "[ ]",
                STATUS_IN_PROGRESS => {
                    in_progress += 1;
                    "[~]"
                }
                STATUS_COMPLETED => {
                    completed += 1;
                    "[x]"
                }
                _ => {
                    return Ok(ToolExecutionResult::error(format!(
                        "Todo {position} has invalid status '{status}'; use pending, in_progress, or completed"
                    )));
                }
            };
            lines.push(format!("{marker} {content}"));
        }

        if in_progress > 1 {
            return Ok(ToolExecutionResult::error(
                "At most one todo may be in_progress at a time",
            ));
        }
        if lines.is_empty() {
            return Ok(ToolExecutionResult::success("Todo list cleared."));
        }

        let mut output = format!(
            "Todo list updated ({} items: {} completed, {} in progress, {} pending):",
            lines.len(),
            completed,
            in_progress,
            lines.len() - completed - in_progress,
        );
        for line in lines {
            output.push('\n');
            output.push_str(&line);
        }
        Ok(ToolExecutionResult::success(output))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn todo_write_reports_counts_and_items() {
        let result = TodoWriteTool
            .execute(
                json!({ "todos": [
                    { "content": "Read the code", "status": "completed" },
                    { "content": "Edit the parser", "status": "in_progress" },
                    { "content": "Run tests", "status": "pending" }
                ] }),
                ".",
            )
            .await
            .unwrap();

        assert!(!result.is_error);
        assert!(result.output.contains("3 items: 1 completed, 1 in progress, 1 pending"));
        assert!(result.output.contains("[x] Read the code"));
        assert!(result.output.contains("[~] Edit the parser"));
        assert!(result.output.contains("[ ] Run tests"));
    }

    #[tokio::test]
    async fn todo_write_empty_list_clears_the_list() {
        let result = TodoWriteTool
            .execute(json!({ "todos": [] }), ".")
            .await
            .unwrap();

        assert!(!result.is_error);
        assert_eq!(result.output, "Todo list cleared.");
    }

    #[tokio::test]
    async fn todo_write_rejects_invalid_items() {
        let missing = TodoWriteTool.execute(json!({}), ".").await.unwrap();
        assert!(missing.is_error);

        let blank = TodoWriteTool
            .execute(
                json!({ "todos": [{ "content": "  ", "status": "pending" }] }),
                ".",
            )
            .await
            .unwrap();
        assert!(blank.is_error);

        let bad_status = TodoWriteTool
            .execute(
                json!({ "todos": [{ "content": "Ship it", "status": "done" }] }),
                ".",
            )
            .await
            .unwrap();
        assert!(bad_status.is_error);
        assert!(bad_status.output.contains("invalid status 'done'"));

        let two_active = TodoWriteTool
            .execute(
                json!({ "todos": [
                    { "content": "A", "status": "in_progress" },
                    { "content": "B", "status": "in_progress" }
                ] }),
                ".",
            )
            .await
            .unwrap();
        assert!(two_active.is_error);
    }
}
