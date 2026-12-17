use async_trait::async_trait;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ToolExecutionMode {
    Sequential,
    Parallel,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ToolExecutionResult {
    pub output: String,
    pub is_error: bool,
    pub background_job_id: Option<String>,
    pub completed_background_job_id: Option<String>,
}

impl ToolExecutionResult {
    pub fn success(output: impl Into<String>) -> Self {
        Self {
            output: output.into(),
            is_error: false,
            background_job_id: None,
            completed_background_job_id: None,
        }
    }

    pub fn error(error: impl Into<String>) -> Self {
        Self {
            output: error.into(),
            is_error: true,
            background_job_id: None,
            completed_background_job_id: None,
        }
    }

    pub fn background_started(mut self, job_id: impl Into<String>) -> Self {
        self.background_job_id = Some(job_id.into());
        self
    }

    pub fn background_completed(mut self, job_id: impl Into<String>) -> Self {
        self.completed_background_job_id = Some(job_id.into());
        self
    }
}

pub(crate) fn truncate_output(mut output: String, limit: usize) -> String {
    if output.len() <= limit {
        return output;
    }

    let mut boundary = limit.min(output.len());
    while boundary > 0 && !output.is_char_boundary(boundary) {
        boundary -= 1;
    }
    output.truncate(boundary);
    output.push_str(&format!("...\n[Output truncated at {} bytes]", limit));
    // Large single matches can leave a capped result holding a much larger
    // allocation. Give that memory back without reallocating ordinary output.
    if output.capacity() >= 128 * 1024 && output.len() <= output.capacity() / 4 {
        output.shrink_to_fit();
    }
    output
}

#[async_trait]
pub trait Tool: Send + Sync {
    fn name(&self) -> &str;
    fn label(&self) -> &str;
    fn description(&self) -> &str;
    fn parameters(&self) -> serde_json::Value;
    fn execution_mode(&self) -> ToolExecutionMode {
        ToolExecutionMode::Sequential
    }

    async fn execute(
        &self,
        args: serde_json::Value,
        cwd: &str,
    ) -> anyhow::Result<ToolExecutionResult>;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn large_truncated_output_drops_excess_capacity_without_changing_output() {
        let input = "é".repeat(512 * 1024);
        let output = truncate_output(input, 17);
        assert_eq!(
            output,
            format!("{}...\n[Output truncated at 17 bytes]", "é".repeat(8))
        );
        assert!(output.capacity() <= 2 * output.len());
    }

    #[test]
    fn ordinary_output_keeps_its_buffer() {
        let mut input = String::with_capacity(4096);
        input.push_str("short text");
        let capacity = input.capacity();
        let output = truncate_output(input, 20);
        assert_eq!(output, "short text");
        assert_eq!(output.capacity(), capacity);

        let input = "a".repeat(39_000);
        let capacity = input.capacity();
        let output = truncate_output(input, 32_768);
        assert_eq!(
            output,
            format!(
                "{}...\n[Output truncated at 32768 bytes]",
                "a".repeat(32_768)
            )
        );
        assert_eq!(output.capacity(), capacity);
    }

    #[test]
    fn truncation_respects_configured_limit_and_utf8_boundaries() {
        let output = truncate_output("éééé".to_string(), 5);
        assert!(output.starts_with("éé"));
        assert!(output.contains("truncated at 5 bytes"));
    }
}
