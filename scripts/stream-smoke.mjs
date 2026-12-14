import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { withMockProvider } from "./smoke-cli.mjs";

let requestCount = 0;
function respond(_request, response) {
  requestCount += 1;
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  if (requestCount === 1) {
    setTimeout(() => {
      response.write(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call-1","function":{"name":"read","arguments":"{\\"path\\":\\""}}]}}]}\n\n',
      );
    }, 100);
    setTimeout(() => {
      response.write(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"README.md\\"}"}}]}}]}\n\n',
      );
    }, 250);
    setTimeout(() => response.end("data: [DONE]\n\n"), 350);
    return;
  }

  setTimeout(() => {
    response.write('data: {"choices":[{"delta":{"content":"Hel"}}]}\n\n');
  }, 100);
  setTimeout(() => {
    response.write('data: {"choices":[{"delta":{"content":"lo"}}]}\n\n');
  }, 350);
  setTimeout(() => response.end("data: [DONE]\n\n"), 600);
}

const events = await withMockProvider("stream", respond, async ({ workspace, runPrompt }) => {
  await writeFile(join(workspace, "README.md"), "Sparky tool streaming works.\n", "utf8");
  return runPrompt("Say hello");
});

const deltas = events.filter((event) => event.value.type === "delta");
const result = events.find((event) => event.value.type === "result");
const toolStarted = events.find((event) => event.value.type === "tool.started");
const toolCompleted = events.find((event) => event.value.type === "tool.completed");
if (
  !toolStarted ||
  toolStarted.value.toolCallId !== "call-1" ||
  toolStarted.value.toolName !== "read" ||
  toolStarted.value.arguments?.path !== "README.md"
) {
  throw new Error(`Expected a streamed tool start event, received ${JSON.stringify(events)}`);
}
if (
  !toolCompleted ||
  toolCompleted.value.toolCallId !== "call-1" ||
  toolCompleted.value.toolName !== "read" ||
  toolCompleted.value.isError !== false ||
  !toolCompleted.value.output.includes("Sparky tool streaming works.") ||
  events.indexOf(toolCompleted) <= events.indexOf(toolStarted)
) {
  throw new Error(`Expected a streamed tool completion event, received ${JSON.stringify(events)}`);
}
if (deltas.map((event) => event.value.delta).join("") !== "Hello") {
  throw new Error(`Expected two streamed deltas, received ${JSON.stringify(events)}`);
}
if (!result || result.value.response !== "Hello" || events.indexOf(result) <= events.indexOf(deltas.at(-1))) {
  throw new Error(`Expected the final result after the deltas, received ${JSON.stringify(events)}`);
}
if (deltas.length < 2 || deltas[1].at - deltas[0].at < 150) {
  throw new Error(`Deltas were buffered instead of streamed: ${JSON.stringify(events)}`);
}

console.log(
  `Streaming smoke test passed: live tool lifecycle and ${deltas.length} text deltas before result (${result.at}ms).`,
);
