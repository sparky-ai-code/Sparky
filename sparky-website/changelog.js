// Public copy is reviewed here instead of importing build and packaging notes.
// Newest release first. Each entry is one line and links to the pull request that shipped it.
// An entry with a `null` pull request links to that release's GitHub page instead.
// Each PR is listed once, under the first release that shipped it.
const repo = "https://github.com/Sparky-AI-Code/Sparky";
const prUrl = (number) => `${repo}/pull/${number}`;
const releaseUrl = (version) => `${repo}/releases/tag/v${version}`;

const releases = [
  {
    version: "v2",
    label: "Sparky V2",
    publishedAt: null,
    name: "Commanders and a simpler workspace",
    entries: [
      ["Commanders keep background agents moving and report back when each one finishes, is blocked, or fails.", 224],
      ["Agent messages go to a quiet Commander inbox instead of your chat, and wake the Commander when agents need it.", 241],
      ["Commanders get a finished note for every agent they start, even when the agent never replies.", 212],
      ["Commander threads start hidden by default, and become visible only when you ask.", 261],
      ["Commanders can list and search the hidden threads they started.", 198],
      ["Commanders keep a memory file for your preferences and update it automatically.", 185],
      ["Each unread inbox message wakes a Commander once, and never during a running turn.", 250],
      ["Re-command regenerates a Commander thread with a summary.", 236],
      ["Settings open as a centered popup over your work.", 213],
      ["The top bar has one three-dot menu for scripts, editors, and git actions.", 240],
      ["Agent activity shows as one shimmer status line that expands into its tool calls.", 195],
      ["Tool-call icons use one restrained, monoline set.", 189],
      ["The project badge sits in the header, and projects in Customization have icons.", 218],
      ["Artifact buttons appear only when you use artifacts.", 207],
      ["The bottom status bar is easier to see.", 211],
      ["Focus Mode is removed, and buttons no longer use hover effects.", 201],
      ["Sparky can customize its own interface and add MCP servers while you work.", 156],
      ["Read responses aloud with a local voice model, configured in a new Voice settings tab.", 200],
      ["Local Docs, Whiteboard, and Spreadsheet artifacts stored on your computer.", 193],
      ["A Recents section and a shortcut for the side-panel browser.", 192],
      ["Language preferences for English, Arabic, and Spanish.", 160],
      ["Desktop notifications for every thread, with a badge count and click to open.", 159],
      ["A notification when a background thread waits for your approval or answer.", 226],
      ["Thread auto-scroll can be turned off in General settings.", 162],
      ["Edit and resend a message.", 220],
      ["Queue a message to send after the current turn.", 229],
      ["Continue in a new thread with a handoff.", 228],
      ["Find in thread with Ctrl+F, and search message content from the command palette.", 221],
      ["Export a thread as Markdown.", 223],
      ["One-click retry for a failed turn.", 227],
      ["Agents can schedule their own wake-ups in a thread.", 231],
      ["Attach any file type and whole folders to a message.", 237],
      ["Agents know which provider and model they run on.", 184],
      ["Claude Code is available as a provider.", 151],
      ["Claude skills appear in the slash command menu.", 177],
      ["Claude usage limits, resets, and a weekly summary in Settings.", 190],
      ["Usage totals include Claude Code tokens and cost.", 191],
      ["OpenCode has context window and thinking level selectors.", 216],
      ["GPT-6.3 Astra is added to the Codex model catalog.", 260],
      ["Sparky Flash, a lighter build with fewer features.", 196],
      ["Faster startup, with smaller route bundles.", 150],
      ["Long threads load a recent window first.", 209],
      ["Work stays marked as working while the agent pauses between tool calls.", 169],
      ["Done notifications fire as soon as a turn completes.", 188],
      ["Fixed screen flicker from re-renders.", 202],
      ["Preview browsers recover from disconnects and hangs.", 272],
      ["The open chat stays mounted while Settings is open.", 273],
    ],
  },
  {
    version: "1.5.0",
    publishedAt: "2026-11-23",
    name: "Smoother threads and computer use",
    entries: [
      ["Keep a dismissed desktop update notice closed.", 142],
      ["Show attribution on agent thread messages.", 133],
      ["Thread activity and the work timer update right away.", 129],
      ["Computer-use steps are named by the tool that drives them.", 145],
      ["Computer-use calls no longer cascade into timeouts.", 144],
      ["The Windows installer bundles the Cua Driver.", 147],
      ["An option for horizontal, icon-only sidebar buttons.", 149],
    ],
  },
  {
    version: "1.1.49",
    publishedAt: "2026-11-20",
    name: "Computer-use settings and faster threads",
    entries: [
      ["Computer-use settings and the CUA Driver runtime are available on desktop.", 136],
      ["Threads are created faster and reach the working state sooner.", 138],
      ["Chat composer and chat-surface icons moved to Hugeicons.", 139],
      ["Pull request cards use a fixed height.", 135],
      ["Sparky is released under the MIT license, with a root README.", 137],
    ],
  },
  {
    version: "1.1.48",
    publishedAt: "2026-11-19",
    name: "Workspace documents and clearer tool approvals",
    entries: [
      ["Workspace documents and presentations, with a bundled agent authoring skill.", 119],
      ["Access modes are enforced, and native tool approvals appear in chat.", 102],
      ["Hugeicons across Sparky's app chrome.", 132],
      ["Desktop usage is aggregated across model requests.", 126],
      ["GPT-6.2 Sol and Astra models are added.", 134],
      ["Archive menu rows no longer navigate when clicked.", 128],
      ["Fixed the casing of the schedule preview label.", 127],
    ],
  },
  {
    version: "1.1.47",
    publishedAt: "2026-11-17",
    name: "A workspace that feels like yours",
    entries: [
      ["Choose an accent palette or custom color, then save your favorite look as a named theme.", 124],
      ["Tune light, dark, or system color mode, hover highlights, corner shapes, and compact spacing.", 124],
      ["Reset appearance settings at any time without losing your saved themes.", 124],
    ],
  },
  {
    version: "1.1.46",
    publishedAt: "2026-11-16",
    name: "More dependable ChatGPT sign-in",
    entries: [
      ["Improved ChatGPT sign-in with a device authorization flow that does not depend on a browser callback.", 120],
    ],
  },
  {
    version: "1.1.45",
    publishedAt: "2026-11-16",
    name: "Skills and ChatGPT compatibility",
    entries: [
      ["Sparky now discovers user-installed skills from both ~/.sparky/skills and ~/.agents/skills.", 118],
      ["Improved compatibility with ChatGPT subscription-based Codex sessions.", 117],
    ],
  },
  {
    version: "1.1.44",
    publishedAt: "2026-11-15",
    name: "Smoother long-running work",
    entries: [
      ["Agents can now start threads in project folders that are not Git repositories.", 116],
      ["Improved recovery when desktop services or chat streams disconnect.", 99],
      ["Reduced idle resource use.", 104],
    ],
  },
  {
    version: "1.1.43",
    publishedAt: "2026-11-14",
    name: "Work across threads and projects",
    entries: [
      ["Agents can discover, create, read, message, and steer threads across connected projects and environments.", 106],
      ["Improved ChatGPT sign-in on slow networks so authorization is more likely to finish successfully.", 114],
    ],
  },
  {
    version: "1.1.42",
    publishedAt: "2026-11-12",
    name: "Persistent browser sessions, independent PR actions",
    entries: [
      ["Choose whether browser previews keep website sign-ins and storage across app restarts or use temporary sessions.", 110],
      ["Handle pull request reviews and merges independently, without selecting a batch of PRs.", 107],
    ],
  },
  {
    version: "1.1.41",
    publishedAt: "2026-11-10",
    name: "Usage, now with subscription limits",
    entries: [
      ["Renamed the model analytics page to Usage and made token and cost breakdowns easier to read.", 97],
      ["View available ChatGPT plan usage limits alongside your recorded model usage.", 97],
    ],
  },
  {
    version: "1.1.40",
    publishedAt: "2026-11-10",
    name: "Steer a running task",
    entries: [
      ["Send an additional instruction to a running thread without restarting its provider session.", 96],
      ["Clearer activity indicators show when a thread is working or has received a new direction.", 96],
    ],
  },
  {
    version: "1.1.39",
    publishedAt: "2026-11-09",
    name: "Clean shutdowns",
    entries: [
      ["Active provider sessions now shut down cleanly when you close the app.", 95],
    ],
  },
  {
    version: "1.1.38",
    publishedAt: "2026-11-08",
    name: "Charts, visual replies, and MCP setup",
    entries: [
      ["Assistant replies can now include rendered charts, diagrams, comparisons, and other focused visuals.", 93],
      ["Use Sparky's guided setup tool to add a streamable HTTP MCP server from its endpoint and authorization details.", 90],
    ],
  },
  {
    version: "1.1.37",
    publishedAt: "2026-11-07",
    name: "More complete coding tasks",
    entries: [
      ["Improved Sparky's task guidance so it follows requested work through to completion instead of leaving partial implementations behind.", 88],
    ],
  },
  {
    version: "1.1.36",
    publishedAt: "2026-11-06",
    name: "Review and merge pull requests together",
    entries: [
      ["Added bulk pull request review and merge actions for teams working through a larger queue.", 86],
      ["Clarified when project and backend changes are part of a requested task.", 87],
    ],
  },
  {
    version: "1.1.35",
    publishedAt: "2026-11-05",
    name: "A clearer view of agent activity",
    entries: [
      ["Added progress updates and recognizable icons for connected MCP tools in the conversation timeline.", 81],
      ["Starting a project opens the folder picker directly, and tool activity is easier to scan.", 84],
    ],
  },
  {
    version: "1.1.34",
    publishedAt: "2026-11-04",
    name: "Faster starts and more efficient sessions",
    entries: [
      ["Added a setting to prewarm Sparky processes for faster starts, with control to turn it off.", 74],
      ["Compressed supported provider requests and reduced unnecessary clarification checks to keep work moving efficiently.", 73],
    ],
  },
  {
    version: "1.1.33",
    publishedAt: "2026-11-03",
    name: "Track model usage",
    entries: [
      ["Added an on-device usage dashboard with token totals, estimated costs, trends, and model-by-model breakdowns.", 65],
      ["Introduced published developer beta releases for people who opt in to preview updates.", 66],
    ],
  },
  {
    version: "1.1.32",
    publishedAt: "2026-11-02",
    name: "More reliable AI pull request reviews",
    entries: [
      ["Refined the AI pull request review workflow for more consistent findings and clearer summaries.", 53],
    ],
  },
  {
    version: "1.1.31",
    publishedAt: "2026-11-01",
    name: "Clearer tool activity",
    entries: [
      ["Improved the presentation of tool calls so ongoing work and completed results are easier to follow.", 63],
    ],
  },
  {
    version: "1.1.30",
    publishedAt: "2026-10-31",
    name: "A new model for ChatGPT users",
    entries: [
      ["Added GPT-6.1 Terra to the ChatGPT model catalog.", 60],
      ["Retired the nightly desktop update track as Sparky moved to opt-in developer beta releases.", 55],
    ],
  },
  {
    version: "1.1.29",
    publishedAt: "2026-10-30",
    name: "Work with files beyond the project folder",
    entries: [
      ["File tools can now work with absolute paths when your task calls for files outside the open project.", 59],
      ["Final responses now point more clearly to the key files that changed.", 54],
    ],
  },
  {
    version: "1.1.28",
    publishedAt: "2026-10-26",
    name: "More reliable browser previews",
    entries: [
      ["Improved browser tab reuse and recovery so repeated preview requests are less likely to open duplicate tabs.", 50],
      ["Made navigation and browser automation waits more dependable.", 50],
    ],
  },
  {
    version: "1.1.27",
    publishedAt: "2026-10-25",
    name: "Better long-running commands",
    entries: [
      ["Shell commands that take longer now keep streaming output while they run, so progress remains visible.", 52],
      ["Reduced overhead when working with long conversations.", 49],
    ],
  },
  {
    version: "1.1.26",
    publishedAt: "2026-10-23",
    name: "Manage MCP connections",
    entries: [
      ["Added settings for adding, enabling, disabling, and checking the status of MCP servers.", 43],
      ["Improved model reasoning controls and made the selected desktop update track easier to identify.", 40],
    ],
  },
  {
    version: "1.1.25",
    publishedAt: "2026-10-22",
    name: "Developer updates and long-running work",
    entries: [
      ["Added an opt-in developer beta update track for trying prerelease builds.", 44],
      ["You can monitor commands that continue running in the background and follow their output as it arrives.", 42],
    ],
  },
  {
    version: "1.1.24",
    publishedAt: "2026-10-20",
    name: "Personalize settings and start chats with context",
    entries: [
      ["Added appearance controls and project-aware chat creation from the sidebar.", 31],
      ["Improved message streaming, pull request review summaries, and the organization of settings.", 38],
    ],
  },
  {
    version: "1.1.23",
    publishedAt: "2026-10-06",
    name: "More consistent pull request reviews",
    entries: [
      ["Normalized AI review output so findings are presented more consistently.", null],
    ],
  },
  {
    version: "1.1.22",
    publishedAt: "2026-10-03",
    name: "OpenAI models and built-in PR reviews",
    entries: [
      ["Added an AI-powered pull request reviewer directly to the Pull Requests page.", null],
      ["Sign in with your ChatGPT account to use eligible plan usage, alongside OpenAI API keys.", null],
      ["Added support for the official OpenAI SDK and the newest OpenAI and Anthropic models.", null],
    ],
  },
  {
    version: "1.1.15",
    publishedAt: "2026-09-21",
    name: "More providers and a smoother workspace",
    entries: [
      ["Added Fireworks and Ollama Cloud as new providers in Settings, Models.", null],
      ["Added split chats so two conversations can be viewed and compared side by side.", null],
      ["Improved Codex sign-in and OAuth reliability, including safer model and context handling.", null],
      ["Fixed provider discovery, model selection, split-pane controls, and other desktop bugs.", null],
    ],
  },
];

const list = document.getElementById("changelog-list");
for (const release of releases) {
  const label = release.label || `v${release.version}`;
  const anchor = `release-${release.version}`;
  const article = document.createElement("article");
  article.className = "cl-entry";
  article.id = anchor;
  const meta = document.createElement("div");
  meta.className = "cl-meta";
  const version = document.createElement("a");
  version.className = "cl-version";
  version.id = `${anchor}-version`;
  version.href = `#${anchor}`;
  version.textContent = label;
  version.setAttribute("aria-label", `${label} release notes`);
  const date = document.createElement(release.publishedAt ? "time" : "span");
  date.className = "cl-date";
  if (release.publishedAt) {
    date.dateTime = release.publishedAt;
    date.textContent = new Date(release.publishedAt).toLocaleDateString("en", {
      year: "numeric", month: "long", day: "numeric", timeZone: "UTC",
    });
  } else {
    date.textContent = "Release date to be announced";
  }
  meta.append(version, date);
  const body = document.createElement("div");
  body.className = "cl-body";
  const heading = document.createElement("h2");
  heading.id = `${anchor}-heading`;
  heading.textContent = release.name;
  article.setAttribute("aria-labelledby", `${version.id} ${heading.id}`);
  const items = document.createElement("ul");
  for (const [text, ref] of release.entries) {
    const item = document.createElement("li");
    item.append(text, " ");
    const link = document.createElement("a");
    link.className = "cl-pr";
    if (typeof ref === "number") {
      link.href = prUrl(ref);
      link.textContent = `PR #${ref}`;
    } else {
      link.href = releaseUrl(release.version);
      link.textContent = `Release ${label}`;
    }
    item.append(link);
    items.append(item);
  }
  body.append(heading, items);
  article.append(meta, body);
  list.append(article);
}
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
