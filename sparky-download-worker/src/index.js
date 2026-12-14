// Sparky's public download and desktop-update router. Release assets are public
// immutable files; Convex remains the app's update metadata source.

const PUBLIC_CACHE_CONTROL = "no-store, max-age=0";
const PLATFORM_ALIASES = new Map([
  ["win", "windows-x64"],
  ["windows", "windows-x64"],
  ["windows-x64", "windows-x64"],
  ["mac", "macos-arm64"],
  ["macos", "macos-arm64"],
  ["macos-arm64", "macos-arm64"],
  ["macx64", "macos-x64"],
  ["macosintel", "macos-x64"],
  ["macos-x64", "macos-x64"],
  ["linux", "linux-x64"],
  ["linux-x64", "linux-x64"],
]);

function publicHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Range",
    "Cache-Control": PUBLIC_CACHE_CONTROL,
  };
}

function json(value, status = 200) {
  return Response.json(value, { status, headers: publicHeaders() });
}

function errorResponse(message, status) {
  return json({ error: message }, status);
}

function requiredHttpsUrl(value, label) {
  const url = value?.trim().replace(/\/+$/u, "");
  if (!url?.startsWith("https://")) throw new Error(`${label} must be configured with HTTPS.`);
  return url;
}

function releaseConfig(env) {
  const publicBaseUrl = env.RELEASE_PUBLIC_BASE_URL?.trim();
  if (publicBaseUrl) return githubReleaseConfig(env, requiredHttpsUrl(publicBaseUrl, "RELEASE_PUBLIC_BASE_URL"));
  const baseUrl = requiredHttpsUrl(env.AWS_RELEASE_BASE_URL, "AWS_RELEASE_BASE_URL");
  const version = env.RELEASE_VERSION?.trim();
  if (!version) throw new Error("RELEASE_VERSION is not configured.");
  const windowsSize = Number(env.RELEASE_WINDOWS_SIZE);
  if (!Number.isSafeInteger(windowsSize) || windowsSize <= 0) throw new Error("RELEASE_WINDOWS_SIZE is invalid.");
  const windowsBaseUrl = requiredHttpsUrl(env.AWS_WINDOWS_BASE_URL || `${baseUrl}/windows`, "AWS_WINDOWS_BASE_URL");
  const macArm64BaseUrl = env.AWS_MAC_ARM64_BASE_URL ? requiredHttpsUrl(env.AWS_MAC_ARM64_BASE_URL, "AWS_MAC_ARM64_BASE_URL") : null;
  const macX64BaseUrl = env.AWS_MAC_X64_BASE_URL ? requiredHttpsUrl(env.AWS_MAC_X64_BASE_URL, "AWS_MAC_X64_BASE_URL") : null;
  const linuxSize = env.RELEASE_LINUX_SIZE?.trim();
  const linuxBaseUrl = linuxSize ? requiredHttpsUrl(env.AWS_LINUX_BASE_URL, "AWS_LINUX_BASE_URL") : null;
  const files = [
    { name: "Sparky-x64.exe", platform: "windows-x64", size: windowsSize, contentType: "application/x-msdownload", sha256: env.RELEASE_WINDOWS_SHA256?.trim() || null, url: `${windowsBaseUrl}/Sparky.exe` },
    { name: "Sparky-x64.exe.blockmap", platform: "windows-x64", size: null, contentType: "application/octet-stream", sha256: null, url: `${baseUrl}/Sparky-x64.exe.blockmap` },
    { name: "latest.yml", platform: "windows-x64", size: null, contentType: "text/yaml", sha256: null, url: `${baseUrl}/latest.yml` },
  ];
  if (macArm64BaseUrl) files.push({ name: "Sparky-arm64.dmg", platform: "macos-arm64", size: Number(env.RELEASE_MAC_ARM64_SIZE) || null, contentType: "application/x-apple-diskimage", sha256: env.RELEASE_MAC_ARM64_SHA256?.trim() || null, url: `${macArm64BaseUrl}/Sparky.dmg` });
  if (macX64BaseUrl) files.push({ name: "Sparky-x64.dmg", platform: "macos-x64", size: Number(env.RELEASE_MAC_X64_SIZE) || null, contentType: "application/x-apple-diskimage", sha256: env.RELEASE_MAC_X64_SHA256?.trim() || null, url: `${macX64BaseUrl}/Sparky.dmg` });
  if (env.RELEASE_LINUX_SIZE?.trim()) {
    files.push({ name: "Sparky-x64.AppImage", platform: "linux-x64", size: Number(env.RELEASE_LINUX_SIZE) || null, contentType: "application/octet-stream", sha256: env.RELEASE_LINUX_SHA256?.trim() || null, url: `${linuxBaseUrl}/Sparky-x64.AppImage` });
    if (env.RELEASE_LINUX_ASC_SIZE?.trim() && env.RELEASE_LINUX_ASC_SHA256?.trim()) {
      files.push({ name: "Sparky-x64.AppImage.asc", platform: "linux-x64", size: Number(env.RELEASE_LINUX_ASC_SIZE) || null, contentType: "application/pgp-signature", sha256: env.RELEASE_LINUX_ASC_SHA256?.trim() || null, url: `${linuxBaseUrl}/Sparky-x64.AppImage.asc` });
    }
  }
  return { schemaVersion: 0, id: version, version, name: `Sparky ${version}`, channel: "release", changelog: env.RELEASE_CHANGELOG?.trim() || "", publishedAt: env.RELEASE_PUBLISHED_AT?.trim() || null, files };
}

function githubReleaseConfig(env, baseUrl) {
  const version = env.RELEASE_VERSION?.trim();
  if (!version) throw new Error("RELEASE_VERSION is not configured.");
  const asset = (name) => `${baseUrl}/${encodeURIComponent(name)}`;
  const file = (name, platform, size, contentType, sha256) => ({
    name,
    platform,
    size: Number.isSafeInteger(size) && size > 0 ? size : null,
    contentType,
    sha256: sha256?.trim() || null,
    url: asset(name),
  });
  const files = [
    file("Sparky-x64.exe", "windows-x64", Number(env.RELEASE_WINDOWS_SIZE), "application/x-msdownload", env.RELEASE_WINDOWS_SHA256),
    file("Sparky-x64.exe.blockmap", "windows-x64", Number(env.RELEASE_WINDOWS_BLOCKMAP_SIZE), "application/octet-stream", env.RELEASE_WINDOWS_BLOCKMAP_SHA256),
    file("latest.yml", "windows-x64", Number(env.RELEASE_WINDOWS_YML_SIZE), "text/yaml", env.RELEASE_WINDOWS_YML_SHA256),
  ];
  if (env.RELEASE_LINUX_SIZE?.trim()) {
    files.push(file("Sparky-x64.AppImage", "linux-x64", Number(env.RELEASE_LINUX_SIZE), "application/octet-stream", env.RELEASE_LINUX_SHA256));
    if (env.RELEASE_LINUX_ASC_SIZE?.trim() && env.RELEASE_LINUX_ASC_SHA256?.trim()) {
      files.push(file("Sparky-x64.AppImage.asc", "linux-x64", Number(env.RELEASE_LINUX_ASC_SIZE), "application/pgp-signature", env.RELEASE_LINUX_ASC_SHA256));
    }
    files.push(file("latest-linux.yml", "linux-x64", Number(env.RELEASE_LINUX_YML_SIZE), "text/yaml", env.RELEASE_LINUX_YML_SHA256));
  }
  if (env.RELEASE_MAC_ARM64_SIZE?.trim()) {
    const manifestName = env.RELEASE_MAC_ARM64_YML_NAME?.trim() || "latest-mac.yml";
    files.push(
      file("Sparky-arm64.zip", "macos-arm64", Number(env.RELEASE_MAC_ARM64_ZIP_SIZE), "application/zip", env.RELEASE_MAC_ARM64_ZIP_SHA256),
      file("Sparky-arm64.dmg", "macos-arm64", Number(env.RELEASE_MAC_ARM64_SIZE), "application/x-apple-diskimage", env.RELEASE_MAC_ARM64_SHA256),
      file("Sparky-arm64.dmg.blockmap", "macos-arm64", Number(env.RELEASE_MAC_ARM64_BLOCKMAP_SIZE), "application/octet-stream", env.RELEASE_MAC_ARM64_BLOCKMAP_SHA256),
      file(manifestName, "macos-arm64", Number(env.RELEASE_MAC_ARM64_YML_SIZE), "text/yaml", env.RELEASE_MAC_ARM64_YML_SHA256),
    );
  }
  if (env.RELEASE_MAC_X64_SIZE?.trim()) {
    const manifestName = env.RELEASE_MAC_X64_YML_NAME?.trim() || "latest-mac.yml";
    files.push(
      file("Sparky-x64.zip", "macos-x64", Number(env.RELEASE_MAC_X64_ZIP_SIZE), "application/zip", env.RELEASE_MAC_X64_ZIP_SHA256),
      file("Sparky-x64.dmg", "macos-x64", Number(env.RELEASE_MAC_X64_SIZE), "application/x-apple-diskimage", env.RELEASE_MAC_X64_SHA256),
      file("Sparky-x64.dmg.blockmap", "macos-x64", Number(env.RELEASE_MAC_X64_BLOCKMAP_SIZE), "application/octet-stream", env.RELEASE_MAC_X64_BLOCKMAP_SHA256),
      file(manifestName, "macos-x64", Number(env.RELEASE_MAC_X64_YML_SIZE), "text/yaml", env.RELEASE_MAC_X64_YML_SHA256),
    );
  }
  return { schemaVersion: 0, id: version, version, name: `Sparky ${version}`, channel: "release", changelog: env.RELEASE_CHANGELOG?.trim() || "", publishedAt: env.RELEASE_PUBLISHED_AT?.trim() || null, files };
}

const GITHUB_RELEASE_ASSETS = new Map([
  ["Sparky-x64.exe", "windows-x64"],
  ["Sparky-x64.exe.blockmap", "windows-x64"],
  ["latest.yml", "windows-x64"],
  ["Sparky-arm64.zip", "macos-arm64"],
  ["Sparky-arm64.dmg", "macos-arm64"],
  ["Sparky-arm64.dmg.blockmap", "macos-arm64"],
  ["latest-mac-arm64.yml", "macos-arm64"],
  ["Sparky-x64.zip", "macos-x64"],
  ["Sparky-x64.dmg", "macos-x64"],
  ["Sparky-x64.dmg.blockmap", "macos-x64"],
  ["latest-mac-x64.yml", "macos-x64"],
  ["Sparky-x64.AppImage", "linux-x64"],
  ["Sparky-x64.AppImage.asc", "linux-x64"],
  ["Sparky-x64.AppImage.zsync", "linux-x64"],
  ["Sparky-amd64.deb", "linux-x64"],
  ["latest-linux.yml", "linux-x64"],
]);

const REQUIRED_GITHUB_RELEASE_ASSETS = [
  "Sparky-x64.exe", "Sparky-x64.exe.blockmap", "latest.yml",
  "Sparky-arm64.dmg", "Sparky-arm64.dmg.blockmap", "Sparky-arm64.zip", "latest-mac-arm64.yml",
  "Sparky-x64.dmg", "Sparky-x64.dmg.blockmap", "Sparky-x64.zip", "latest-mac-x64.yml",
  "Sparky-x64.AppImage", "Sparky-amd64.deb", "latest-linux.yml",
];

const GITHUB_BETA_RELEASE_ASSETS = new Map([
  ["Sparky-x64.exe", "windows-x64"],
  ["Sparky-x64.exe.blockmap", "windows-x64"],
  ["beta.yml", "windows-x64"],
  ["nightly.yml", "windows-x64"],
  ["Sparky-arm64.zip", "macos-arm64"],
  ["Sparky-arm64.dmg", "macos-arm64"],
  ["Sparky-arm64.dmg.blockmap", "macos-arm64"],
  ["beta-mac-arm64.yml", "macos-arm64"],
  ["nightly-mac-arm64.yml", "macos-arm64"],
  ["Sparky-x64.zip", "macos-x64"],
  ["Sparky-x64.dmg", "macos-x64"],
  ["Sparky-x64.dmg.blockmap", "macos-x64"],
  ["beta-mac-x64.yml", "macos-x64"],
  ["nightly-mac-x64.yml", "macos-x64"],
  ["Sparky-x64.AppImage", "linux-x64"],
  ["Sparky-amd64.deb", "linux-x64"],
]);

const REQUIRED_GITHUB_BETA_RELEASE_ASSETS = [
  "Sparky-x64.exe", "Sparky-x64.exe.blockmap", "beta.yml", "nightly.yml",
  "Sparky-arm64.dmg", "Sparky-arm64.dmg.blockmap", "Sparky-arm64.zip", "beta-mac-arm64.yml", "nightly-mac-arm64.yml",
  "Sparky-x64.dmg", "Sparky-x64.dmg.blockmap", "Sparky-x64.zip", "beta-mac-x64.yml", "nightly-mac-x64.yml",
  "Sparky-x64.AppImage", "Sparky-amd64.deb",
];

function githubLatestReleaseConfig(release) {
  if (!release || typeof release !== "object" || release.draft || release.prerelease || typeof release.tag_name !== "string") {
    throw new Error("GitHub latest release has an invalid shape.");
  }
  const version = release.tag_name.replace(/^v/u, "");
  if (!version) throw new Error("GitHub latest release has no version.");
  const assets = new Map((Array.isArray(release.assets) ? release.assets : []).map((asset) => [asset.name, asset]));
  for (const name of REQUIRED_GITHUB_RELEASE_ASSETS) {
    if (!assets.has(name)) throw new Error(`GitHub latest release is missing ${name}.`);
  }
  const files = [];
  for (const [name, platform] of GITHUB_RELEASE_ASSETS) {
    const asset = assets.get(name);
    if (!asset) continue;
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || typeof asset.browser_download_url !== "string") {
      throw new Error(`GitHub latest release contains invalid metadata for ${name}.`);
    }
    files.push({
      name,
      platform,
      size: asset.size,
      contentType: typeof asset.content_type === "string" ? asset.content_type : "application/octet-stream",
      sha256: null,
      url: requiredHttpsUrl(asset.browser_download_url, `URL for ${name}`),
    });
  }
  return {
    schemaVersion: 0,
    id: String(release.id ?? version),
    version,
    name: release.name || `Sparky ${version}`,
    channel: "release",
    changelog: typeof release.body === "string" ? release.body : "",
    publishedAt: release.published_at || null,
    files,
    githubLatestRelease: true,
  };
}

function githubBetaReleaseConfig(release) {
  if (!release || typeof release !== "object" || release.draft || !release.prerelease || typeof release.tag_name !== "string" || !/^v?\d+\.\d+\.\d+-beta\.\d+$/u.test(release.tag_name)) {
    throw new Error("GitHub beta release has an invalid shape.");
  }
  const version = release.tag_name.replace(/^v/u, "");
  const assets = new Map((Array.isArray(release.assets) ? release.assets : []).map((asset) => [asset.name, asset]));
  for (const name of REQUIRED_GITHUB_BETA_RELEASE_ASSETS) {
    if (!assets.has(name)) throw new Error(`GitHub beta release is missing ${name}.`);
  }
  const files = [];
  for (const [name, platform] of GITHUB_BETA_RELEASE_ASSETS) {
    const asset = assets.get(name);
    if (!asset) continue;
    if (!Number.isSafeInteger(asset.size) || asset.size <= 0 || typeof asset.browser_download_url !== "string") {
      throw new Error(`GitHub beta release contains invalid metadata for ${name}.`);
    }
    files.push({
      name,
      platform,
      size: asset.size,
      contentType: typeof asset.content_type === "string" ? asset.content_type : "application/octet-stream",
      sha256: null,
      url: requiredHttpsUrl(asset.browser_download_url, `URL for ${name}`),
    });
  }
  return {
    schemaVersion: 0,
    id: String(release.id ?? version),
    version,
    name: release.name || `Sparky ${version} (Developer Beta)`,
    channel: "beta",
    changelog: typeof release.body === "string" ? release.body : "",
    publishedAt: release.published_at || null,
    files,
    githubLatestRelease: true,
  };
}

function betaReleaseApiUrl(env) {
  const configuredUrl = env.RELEASE_BETA_API_URL?.trim();
  if (configuredUrl) return requiredHttpsUrl(configuredUrl, "RELEASE_BETA_API_URL");
  const latestUrl = env.RELEASE_LATEST_API_URL?.trim();
  if (!latestUrl) return null;
  const parsed = new URL(requiredHttpsUrl(latestUrl, "RELEASE_LATEST_API_URL"));
  if (!parsed.pathname.endsWith("/releases/latest")) {
    throw new Error("RELEASE_LATEST_API_URL must end in /releases/latest to discover beta releases.");
  }
  parsed.pathname = parsed.pathname.slice(0, -"/latest".length);
  parsed.search = "?per_page=100";
  return parsed.toString();
}

function validateManifest(raw) {
  if (!raw || typeof raw !== "object" || typeof raw.version !== "string" || !Array.isArray(raw.files)) {
    throw new Error("Release manifest has an invalid shape.");
  }
  const files = raw.files.map((file) => {
    if (!file || typeof file.name !== "string" || !PLATFORM_ALIASES.has(file.platform) || !Number.isSafeInteger(file.size) || file.size <= 0) {
      throw new Error("Release manifest contains an invalid file.");
    }
    return { ...file, platform: PLATFORM_ALIASES.get(file.platform), url: requiredHttpsUrl(file.url, `URL for ${file.name}`) };
  });
  return { ...raw, files };
}

async function loadManifest(env) {
  const latestReleaseUrl = env.RELEASE_LATEST_API_URL?.trim();
  if (latestReleaseUrl) {
    try {
      const response = await fetch(requiredHttpsUrl(latestReleaseUrl, "RELEASE_LATEST_API_URL"), {
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": "Sparky-download-worker",
          "x-github-api-version": "2022-11-28",
        },
        cf: { cacheTtl: 60, cacheEverything: true },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return githubLatestReleaseConfig(await response.json());
    } catch (error) {
      console.error(JSON.stringify({ event: "github_latest_release_fetch_failed", message: error instanceof Error ? error.message : String(error) }));
    }
  }
  // A versioned public release remains a safe fallback if GitHub's API is
  // temporarily unavailable. The latest-release API is authoritative when it
  // responds, so future stable releases need no worker configuration update.
  if (env.RELEASE_PUBLIC_BASE_URL?.trim()) return releaseConfig(env);
  const manifestUrl = (env.RELEASE_MANIFEST_URL || env.AWS_RELEASE_MANIFEST_URL)?.trim();
  if (!manifestUrl) return releaseConfig(env);
  try {
    const response = await fetch(requiredHttpsUrl(manifestUrl, "AWS_RELEASE_MANIFEST_URL"), {
      headers: { accept: "application/json" },
      cf: { cacheTtl: 10, cacheEverything: true },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return validateManifest(await response.json());
  } catch (error) {
    console.error(JSON.stringify({ event: "release_manifest_fetch_failed", message: error instanceof Error ? error.message : String(error) }));
    return releaseConfig(env);
  }
}

async function loadBetaRelease(env) {
  const betaUrl = betaReleaseApiUrl(env);
  if (!betaUrl) return null;
  try {
    const response = await fetch(betaUrl, {
      headers: {
        accept: "application/vnd.github+json",
        "user-agent": "Sparky-download-worker",
        "x-github-api-version": "2022-11-28",
      },
      cf: { cacheTtl: 60, cacheEverything: true },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    const releases = Array.isArray(payload) ? payload : [payload];
    const latestBeta = releases.find((release) =>
      release && !release.draft && release.prerelease && /^v?\d+\.\d+\.\d+-beta\.\d+$/u.test(release.tag_name ?? ""),
    );
    return latestBeta ? githubBetaReleaseConfig(latestBeta) : null;
  } catch (error) {
    console.error(JSON.stringify({ event: "github_beta_release_fetch_failed", message: error instanceof Error ? error.message : String(error) }));
    return null;
  }
}

function publicManifest(release) {
  return {
    id: release.id ?? release.version,
    version: release.version,
    name: release.name ?? `Sparky ${release.version}`,
    channel: release.channel ?? "release",
    changelog: release.changelog ?? "",
    publishedAt: release.publishedAt ?? null,
    files: release.files.filter((file) => /\.(?:exe|dmg|AppImage|asc|deb)$/iu.test(file.name)).map(({ name, platform, size, contentType, sha256 }) => ({ name, platform, size, contentType, sha256: sha256 ?? null })),
  };
}

function requestedPlatform(request, url) {
  const explicit = url.searchParams.get("platform");
  if (explicit) return PLATFORM_ALIASES.get(explicit) ?? explicit;
  const userAgent = (request.headers.get("User-Agent") || "").toLowerCase();
  if (userAgent.includes("mac") || userAgent.includes("darwin")) return "macos-arm64";
  if (userAgent.includes("linux") && !userAgent.includes("android")) return "linux-x64";
  return "windows-x64";
}

function findInstaller(release, platform) {
  return release.files.find((file) => file.platform === platform && (file.name.endsWith(".exe") || file.name.endsWith(".dmg") || file.name.endsWith(".AppImage")));
}

function updateRequest(path) {
  const suffix = path.slice("/get/updates/".length);
  const decoded = suffix.split("/").map(decodeURIComponent);
  if (decoded.some((part) => !part || part === "." || part === ".." || part.includes("\\"))) return null;
  if (decoded.length === 1) {
    if (decoded[0] === "latest-mac.yml" || decoded[0] === "beta-mac.yml" || decoded[0] === "nightly-mac.yml") return { platform: "macos-arm64", name: decoded[0] === "beta-mac.yml" ? "beta-mac-arm64.yml" : decoded[0] === "nightly-mac.yml" ? "nightly-mac-arm64.yml" : decoded[0] };
    // A redirected legacy feed can contain relative URLs. The updater
    // requests those against its original flat base, not the redirect target.
    const macPlatform = GITHUB_RELEASE_ASSETS.get(decoded[0]);
    if (macPlatform?.startsWith("macos-")) return { platform: macPlatform, name: decoded[0] };
    if (decoded[0] === "latest-linux.yml") return { platform: "linux-x64", name: decoded[0] };
    return { platform: "windows-x64", name: decoded[0] };
  }
  if (decoded[0] === "windows" && decoded.length === 2) return { platform: "windows-x64", name: decoded[1] };
  // Keep the legacy architecture-qualified Windows feed working. Some
  // already-published installers baked /get/updates/windows/x64 into their
  // app-update.yml; changing the release repository must not strand them.
  if (decoded[0] === "windows" && decoded[1] === "x64" && decoded.length === 3) {
    return { platform: "windows-x64", name: decoded[2] };
  }
  if (decoded[0] === "linux" && decoded.length === 2 && (decoded[1] === "latest-linux.yml" || decoded[1].endsWith(".AppImage") || decoded[1].endsWith(".asc") || decoded[1].endsWith(".deb") || decoded[1].endsWith(".zsync"))) return { platform: "linux-x64", name: decoded[1] };
  if (decoded[0] === "macos" && decoded.length === 3 && (decoded[1] === "arm64" || decoded[1] === "x64")) {
    const arch = decoded[1];
    const name = decoded[2] === "latest-mac.yml" ? `latest-mac-${arch}.yml`
      : decoded[2] === "beta-mac.yml" ? `beta-mac-${arch}.yml`
        : decoded[2] === "nightly-mac.yml" ? `nightly-mac-${arch}.yml`
          : decoded[2];
    return { platform: `macos-${arch}`, name };
  }
  return null;
}

function findUpdateAsset(release, { platform, name }) {
  const lookup = (filename) => release.files.find((file) => file.platform === platform && file.name === filename);
  // New GitHub releases split the stable feed by architecture; older manifests
  // store latest-mac.yml under each platform. Never fall back across platforms.
  if (platform === "macos-arm64" || platform === "macos-x64") {
    const stableFeed = platform === "macos-arm64" ? "latest-mac-arm64.yml" : "latest-mac-x64.yml";
    if (name === "latest-mac.yml" || name === stableFeed) return lookup(stableFeed) ?? lookup("latest-mac.yml");
  }
  return lookup(name);
}

function redirect(url) {
  return new Response(null, { status: 302, headers: { ...publicHeaders(), Location: url } });
}

async function githubFeedResponse(request, release, feedFile) {
  const response = await fetch(feedFile.url, { cf: { cacheTtl: 60, cacheEverything: true } });
  if (!response.ok) throw new Error(`GitHub update feed returned HTTP ${response.status}.`);
  const feed = await response.text();
  let rewrittenUrls = 0;
  const pinnedFeed = feed.replace(/^([\t ]*-\s*url:\s*)(["']?)([^"'\s]+)\2(\s*(?:#.*)?)$/gmu, (_line, prefix, quote, reference, suffix) => {
    const assetName = decodeURIComponent(new URL(reference, feedFile.url).pathname.split("/").at(-1));
    const asset = release.files.find((candidate) => candidate.name === assetName && candidate.platform === feedFile.platform);
    if (!asset) throw new Error(`GitHub update feed references an unknown asset: ${assetName}.`);
    rewrittenUrls += 1;
    return `${prefix}${quote}${asset.url}${quote}${suffix}`;
  });
  if (rewrittenUrls === 0) throw new Error(`GitHub update feed ${feedFile.name} contains no downloadable files.`);
  return new Response(request.method === "HEAD" ? null : pinnedFeed, {
    status: 200,
    headers: { ...publicHeaders(), "Content-Type": response.headers.get("content-type") || "text/yaml; charset=utf-8" },
  });
}

function classifyUserAgent(userAgent) {
  const browser = /edg\//iu.test(userAgent) ? "Edge" : /firefox\//iu.test(userAgent) ? "Firefox" : /chrome\//iu.test(userAgent) ? "Chrome" : /safari\//iu.test(userAgent) ? "Safari" : "Other";
  const os = /mac|darwin/iu.test(userAgent) ? "macOS" : /windows/iu.test(userAgent) ? "Windows" : /linux/iu.test(userAgent) ? "Linux" : "Other";
  const device = /tablet|ipad/iu.test(userAgent) ? "Tablet" : /mobile|iphone|android/iu.test(userAgent) ? "Mobile" : "Desktop";
  return { browser, os, device };
}

function referrerOrigin(value) {
  if (!value) return "direct";
  try {
    return new URL(value).origin;
  } catch {
    return "unknown";
  }
}

function trackDownloadRequest(env, request, executionContext, release, details) {
  const endpoint = env.ANALYTICS_ENDPOINT?.trim();
  if (!endpoint) return;
  const url = new URL(request.url);
  const requestId = crypto.randomUUID();
  const downloadId = url.searchParams.get("downloadId") || undefined;
  const visitorId = url.searchParams.get("visitor") || `edge:${requestId}`;
  const sessionId = url.searchParams.get("session") || `edge:${requestId}`;
  const environment = classifyUserAgent(request.headers.get("User-Agent") || "");
  const payload = {
    visitorId,
    sessionId,
    source: "edge",
    kind: details.outcome === "redirect" ? "download_request" : "download_error",
    path: (url.searchParams.get("from") || url.pathname).slice(0, 300),
    label: details.file || "Installer request",
    at: Date.now(),
    downloadId,
    requestId,
    platform: details.platform,
    release: release?.version,
    file: details.file,
    outcome: details.outcome,
    referrer: referrerOrigin(request.headers.get("Referer")),
    ...environment,
    country: request.cf?.country || undefined,
    colo: request.cf?.colo || undefined,
    status: details.status,
  };
  const promise = fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  }).catch(() => {});
  if (executionContext?.waitUntil) executionContext.waitUntil(promise);
}

async function handleRequest(request, env, executionContext) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/u, "") || "/";
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: publicHeaders() });
  if (request.method !== "GET" && request.method !== "HEAD") return errorResponse("Method not allowed.", 405);
  if (env.DOWNLOADS_DISABLED === "true") return errorResponse("Downloads are temporarily unavailable.", 503);

  const update = path.startsWith("/get/updates/") ? updateRequest(path) : null;
  const legacyBetaFeed = update && /^(?:beta|nightly)(?:-mac(?:-(?:arm64|x64))?)?\.yml$/u.test(update.name);
  const betaChannel = url.searchParams.get("channel") === "beta" || Boolean(legacyBetaFeed);
  const release = betaChannel ? await loadBetaRelease(env) : await loadManifest(env);
  if (!release) return errorResponse("No published beta release.", 404);
  if (path === "/get/manifest") return json(publicManifest(release));
  if (path === "/get/releases") return json([publicManifest(release)]);
  if (path.startsWith("/get/updates/")) {
    // Desktop auto-updaters poll these feeds in the background. They are not
    // user-initiated installer calls, so keep them out of download analytics.
    const requested = update;
    if (!requested) return errorResponse("Update asset not found.", 404);
    const file = findUpdateAsset(release, requested);
    if (!file) return errorResponse("Update asset not found.", 404);
    if (release.githubLatestRelease && requested.name.endsWith(".yml")) return githubFeedResponse(request, release, file);
    return redirect(file.url);
  }
  if (path !== "/get" && path !== "/") return errorResponse("Not found.", 404);
  const platform = requestedPlatform(request, url);
  const installer = findInstaller(release, platform);
  if (!installer) {
    trackDownloadRequest(env, request, executionContext, release, { platform, file: "unknown", outcome: "missing-installer", status: 404 });
    return errorResponse(`The published release does not contain a ${platform} installer.`, 404);
  }
  trackDownloadRequest(env, request, executionContext, release, { platform: installer.platform, file: installer.name, outcome: "redirect", status: 302 });
  return redirect(installer.url);
}

export { handleRequest, loadManifest, publicManifest, releaseConfig, requestedPlatform, updateRequest, validateManifest };

export default {
  async fetch(request, env, executionContext) {
    try {
      return await handleRequest(request, env, executionContext);
    } catch (error) {
      console.error(JSON.stringify({ event: "release_request_failed", message: error instanceof Error ? error.message : String(error) }));
      return errorResponse(error instanceof Error ? error.message : "Release request failed.", 502);
    }
  },
};
