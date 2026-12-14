import { withMockProvider } from "./smoke-cli.mjs";

const requests = [];

async function respond(request, response) {
  let body = "";
  request.setEncoding("utf8");
  try {
    for await (const chunk of request) body += chunk;
    requests.push(JSON.parse(body));
  } catch {
    response.writeHead(400).end("Expected a JSON request");
    return;
  }
  const content = requests.length === 1 ? "I will remember cobalt." : "The color is cobalt.";
  response.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  response.end(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\ndata: [DONE]\n\n`);
}

await withMockProvider("session", respond, async ({ runPrompt }) => {
  const result = (events) => events.find((event) => event.value.type === "result")?.value;
  const first = result(await runPrompt("Remember that the project color is cobalt."));
  if (!first?.sessionId) throw new Error("The first run did not return a session id");
  const second = result(await runPrompt("What project color did I give you?", first.sessionId));
  if (second?.response !== "The color is cobalt.") {
    throw new Error(`Unexpected resumed response: ${JSON.stringify(second)}`);
  }

  const resumedMessages = requests[1]?.messages ?? [];
  const conversation = resumedMessages
    .filter((message) => message.role !== "system")
    .map((message) => ({ role: message.role, content: message.content }));
  const expected = [
    { role: "user", content: "Remember that the project color is cobalt." },
    { role: "assistant", content: "I will remember cobalt." },
    { role: "user", content: "What project color did I give you?" },
  ];
  if (JSON.stringify(conversation) !== JSON.stringify(expected)) {
    throw new Error(`Resumed provider context was incorrect: ${JSON.stringify(conversation)}`);
  }

  console.log(`Session resume smoke passed for ${first.sessionId}.`);
});
