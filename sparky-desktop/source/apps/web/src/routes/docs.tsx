import { createFileRoute, redirect } from "@tanstack/react-router";

import { DocsPage } from "../components/docs/DocsPage";

export const Route = createFileRoute("/docs")({
  validateSearch: (search: Record<string, unknown>): { doc?: string } =>
    typeof search.doc === "string" && search.doc.trim().length > 0 ? { doc: search.doc } : {},
  beforeLoad: async ({ context }) => {
    if (
      context.authGateState.status !== "authenticated" &&
      context.authGateState.status !== "hosted-static"
    ) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: DocsRouteComponent,
});

function DocsRouteComponent() {
  const search = Route.useSearch();
  return <DocsPage docId={search.doc ?? null} />;
}
