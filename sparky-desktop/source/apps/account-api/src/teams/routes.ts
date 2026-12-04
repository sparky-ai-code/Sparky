import { TeamsError, type TeamsActor, type TeamsService } from "./types.ts";

export interface TeamsRequest {
  readonly method: string;
  readonly path: string;
  readonly query: URLSearchParams;
  readonly body: string;
  /** Verified token identity. `username` comes from the signed `username` claim. */
  readonly principal: { readonly userId: string; readonly username?: string | undefined };
  readonly signal?: AbortSignal;
}

export interface TeamsResponse {
  readonly status: number;
  readonly body: unknown;
}

type Handler = (
  params: ReadonlyArray<string>,
  input: Record<string, unknown>,
  ctx: { actor: TeamsActor; request: TeamsRequest },
) => Promise<TeamsResponse>;

const ok = (body: unknown, status = 200): TeamsResponse => ({ status, body });
const noContent = (): TeamsResponse => ({ status: 204, body: null });

/**
 * Returns `null` for paths that are not Teams routes so the caller can fall
 * through to its own 404. Throws `TeamsError` for every expected failure.
 */
export function createTeamsRouter(service: TeamsService) {
  const routes: Array<{ method: string; pattern: RegExp; handler: Handler }> = [];
  const route = (method: string, pattern: string, handler: Handler) => {
    const source = pattern.replace(/:[a-z]+/giu, "([\\w.-]+)");
    routes.push({ method, pattern: new RegExp(`^${source}$`, "u"), handler });
  };

  route("GET", "/v1/teams", async (_p, _i, { actor }) => ok(await service.list(actor)));
  route("POST", "/v1/teams", async (_p, input, { actor }) =>
    ok(await service.createTeam(actor, text(input, "name")), 201),
  );
  route("GET", "/v1/teams/:id", async ([id], _i, { actor }) =>
    ok(await service.snapshot(id!, actor)),
  );
  route("PATCH", "/v1/teams/:id", async ([id], input, { actor }) => {
    await service.setDefaultModel(id!, actor, text(input, "defaultModel"));
    return ok(await service.snapshot(id!, actor));
  });
  route("PATCH", "/v1/teams/:id/reply-settings", async ([id], input, { actor }) => {
    if (typeof input["shareNotesWithReplies"] !== "boolean") {
      throw new TeamsError(400, "invalid_request", "shareNotesWithReplies must be true or false.");
    }
    await service.setShareNotesWithReplies(id!, actor, input["shareNotesWithReplies"]);
    return ok(await service.snapshot(id!, actor));
  });
  route("DELETE", "/v1/teams/:id", async ([id], _i, { actor }) => {
    await service.deleteTeam(id!, actor);
    return noContent();
  });
  route("POST", "/v1/teams/:id/leave", async ([id], _i, { actor }) => {
    await service.leave(id!, actor);
    return noContent();
  });
  route("POST", "/v1/teams/:id/invites", async ([id], input, { actor }) =>
    ok(await service.invite(id!, actor, text(input, "username")), 201),
  );
  route("POST", "/v1/invites/:id/respond", async ([id], input, { actor }) => {
    if (typeof input["accept"] !== "boolean")
      throw new TeamsError(400, "invalid_request", "accept must be true or false.");
    const consent = input["consent"];
    if (
      consent !== undefined &&
      (typeof consent !== "object" || consent === null || Array.isArray(consent))
    ) {
      throw new TeamsError(400, "invalid_request", "consent must be an object.");
    }
    return ok(
      await service.respondToInvite(
        id!,
        actor,
        input["accept"],
        (consent ?? {}) as Record<string, boolean>,
      ),
    );
  });
  route("GET", "/v1/invites/events", async (_p, _i, { actor, request }) => {
    const after = Number(request.query.get("after") ?? "0");
    const waitMs = Number(request.query.get("waitMs") ?? "0");
    if (!Number.isFinite(after) || after < 0 || !Number.isFinite(waitMs)) {
      throw new TeamsError(400, "invalid_request", "after and waitMs must be numbers.");
    }
    return ok(await service.invitesChanged(actor, Math.floor(after), waitMs, request.signal));
  });
  route("PATCH", "/v1/teams/:id/consent", async ([id], input, { actor }) => {
    await service.updateConsent(id!, actor, input as Record<string, boolean>);
    return ok(await service.snapshot(id!, actor));
  });
  route("POST", "/v1/teams/:id/messages", async ([id], input, { actor }) =>
    ok(await service.sendMessage(id!, actor, text(input, "text")), 201),
  );
  route("PATCH", "/v1/teams/:id/features/:fid", async ([id, fid], input, { actor }) => {
    if (typeof input["enabled"] !== "boolean")
      throw new TeamsError(400, "invalid_request", "enabled must be true or false.");
    await service.setFeatureEnabled(id!, actor, fid!, input["enabled"]);
    return noContent();
  });
  route("DELETE", "/v1/teams/:id/features/:fid", async ([id, fid], _i, { actor }) => {
    await service.removeFeature(id!, actor, fid!);
    return noContent();
  });
  route("POST", "/v1/teams/:id/subscriptions", async ([id], input, { actor }) =>
    ok(
      await service.addSubscription(id!, actor, {
        provider: text(input, "provider"),
        plan: optionalText(input, "plan"),
      }),
      201,
    ),
  );
  route("PATCH", "/v1/teams/:id/subscriptions/:sid", async ([id, sid], input, { actor }) => {
    if (typeof input["enabled"] !== "boolean")
      throw new TeamsError(400, "invalid_request", "enabled must be true or false.");
    await service.setSubscriptionEnabled(id!, actor, sid!, input["enabled"]);
    return noContent();
  });
  route("DELETE", "/v1/teams/:id/subscriptions/:sid", async ([id, sid], _i, { actor }) => {
    await service.removeSubscription(id!, actor, sid!);
    return noContent();
  });
  route("POST", "/v1/teams/:id/projects", async ([id], input, { actor }) =>
    ok(await service.addProject(id!, actor, text(input, "repo")), 201),
  );
  route("DELETE", "/v1/teams/:id/projects/:pid", async ([id, pid], _i, { actor }) => {
    await service.removeProject(id!, actor, pid!);
    return noContent();
  });
  route("DELETE", "/v1/teams/:id/notes", async ([id], _i, { actor }) => {
    await service.deleteNote(id!, actor, null);
    return noContent();
  });
  route("DELETE", "/v1/teams/:id/notes/:nid", async ([id, nid], _i, { actor }) => {
    await service.deleteNote(id!, actor, nid!);
    return noContent();
  });
  route("PATCH", "/v1/teams/:id/threads/:tid", async ([id, tid], input, { actor }) => {
    await service.setThreadStatus(id!, actor, tid!, text(input, "status"));
    return noContent();
  });
  route("GET", "/v1/sparky/requests", async (_p, _i, { actor }) =>
    ok(await service.pendingSparkyRequests(actor)),
  );
  route("POST", "/v1/teams/:id/sparky-requests/:rid/claim", async ([id, rid], _i, { actor }) =>
    ok(await service.claimSparkyRequest(id!, actor, rid!)),
  );
  route("POST", "/v1/teams/:id/sparky-requests/:rid/complete", async ([id, rid], input, { actor }) => {
    const hasText = typeof input["text"] === "string";
    const hasError = typeof input["error"] === "string";
    if (hasText === hasError) {
      throw new TeamsError(400, "invalid_request", "Send either text or error.");
    }
    const outcome = hasText
      ? { text: input["text"] as string }
      : { error: input["error"] as string };
    await service.completeSparkyRequest(id!, actor, rid!, outcome);
    return noContent();
  });
  route("GET", "/v1/teams/:id/events", async ([id], _i, { actor, request }) => {
    const after = Number(request.query.get("after") ?? "0");
    const waitMs = Number(request.query.get("waitMs") ?? "0");
    if (!Number.isFinite(after) || after < 0 || !Number.isFinite(waitMs)) {
      throw new TeamsError(400, "invalid_request", "after and waitMs must be numbers.");
    }
    return ok(await service.events(id!, actor, Math.floor(after), waitMs, request.signal));
  });

  return async (request: TeamsRequest): Promise<TeamsResponse | null> => {
    if (
      !request.path.startsWith("/v1/teams") &&
      !request.path.startsWith("/v1/invites/") &&
      !request.path.startsWith("/v1/sparky/")
    ) {
      return null;
    }
    const match = routes
      .map((candidate) => ({ candidate, found: candidate.pattern.exec(request.path) }))
      .find((entry) => entry.found && entry.candidate.method === request.method);
    if (!match?.found) {
      const pathMatches = routes.some((candidate) => candidate.pattern.test(request.path));
      throw new TeamsError(
        pathMatches ? 405 : 404,
        pathMatches ? "method_not_allowed" : "not_found",
      );
    }
    // The username must come from the verified token. Without it we cannot
    // address invites or show who said what.
    const username = request.principal.username?.trim().toLowerCase();
    if (!username) {
      throw new TeamsError(
        403,
        "username_required",
        "Choose a Sparky username in your account to use Teams.",
      );
    }
    const actor: TeamsActor = { userId: request.principal.userId, username };
    return match.candidate.handler(match.found.slice(1), parseObject(request.body), {
      actor,
      request,
    });
  };
}

function parseObject(body: string): Record<string, unknown> {
  if (!body.trim()) return {};
  try {
    const value: unknown = JSON.parse(body);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error();
    return value as Record<string, unknown>;
  } catch {
    throw new TeamsError(400, "invalid_request", "Request body must be a JSON object.");
  }
}

function text(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== "string")
    throw new TeamsError(400, "invalid_request", `${key} is required.`);
  return value;
}

function optionalText(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (value === undefined || value === null) return "";
  if (typeof value !== "string")
    throw new TeamsError(400, "invalid_request", `${key} must be text.`);
  return value;
}
