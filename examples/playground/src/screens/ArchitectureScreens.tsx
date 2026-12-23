// Layer 5: Architecture, dynamic :param/?query detail, guarded /protected, /login, and 404 fallback screens.
import { Badge, Card, Press, screen, Stack, Text } from "doomed";
import { Architecture, AuthPrompt } from "../features/architecture";

export const ArchitectureScreen = screen("architecture", {
  path: "/architecture",
  title: "Layers 4 & 5: Features, Screens & Router",
  description: "Demonstrates feature composition, typed route params, reactive guards, history, and 404 fallback.",
  view: ({ path, navigate, back, forward, canBack, canForward }) => (
    <Stack gap="md">
      <Architecture />
      <Card
        title="Layer 5: Declarative Router, Params, Guards & 404 Fallback"
        subtitle="Router is a serializable Doomed Feature — replayable in snapshots and synced with browser history"
      >
        <Stack gap="sm">
          <Text size="sm" mono color="muted">{`Current route: ${path}`}</Text>
          <Stack direction="row" gap="xs">
            <Press label="Open Alpha Overview" color="accent" onPress={() => navigate("/architecture/item/alpha?tab=overview")} />
            <Press label="Open Beta Events" variant="outline" onPress={() => navigate("/architecture/item/beta?tab=events")} />
            <Press label="Open Protected Screen" variant="outline" onPress={() => navigate("/protected")} />
            <Press label="Test 404 Route" variant="ghost" onPress={() => navigate("/missing-page")} />
          </Stack>
          <Stack direction="row" gap="xs">
            <Press label="History Back" variant="ghost" compact disabled={!canBack} onPress={() => back()} />
            <Press label="History Forward" variant="ghost" compact disabled={!canForward} onPress={() => forward()} />
          </Stack>
        </Stack>
      </Card>
    </Stack>
  ),
});

export const RecordDetailScreen = screen("record-detail", {
  path: "/architecture/item/:id",
  title: ({ params }) => `Record Detail: ${params.id}`,
  view: ({ params, query, navigate, back }) => (
    <Card title={`Record Detail: ${params.id}`} subtitle="Parsed dynamically from /architecture/item/:id?tab=...">
      <Stack gap="sm">
        <Stack direction="row" gap="sm" align="center">
          <Badge label={`id=${params.id}`} color="accent" />
          <Badge label={`Tab: ${query.tab ?? "overview"}`} color="info" />
        </Stack>
        <Stack direction="row" gap="xs">
          <Press label="Switch to Overview Tab" variant="outline" onPress={() => navigate(`/architecture/item/${params.id}?tab=overview`, { replace: true })} />
          <Press label="Switch to Events Tab" variant="outline" onPress={() => navigate(`/architecture/item/${params.id}?tab=events`, { replace: true })} />
          <Press label="Open Protected Screen" variant="outline" onPress={() => navigate("/protected")} />
          <Press label="Go Back" variant="ghost" onPress={() => back()} />
        </Stack>
      </Stack>
    </Card>
  ),
});

export const ProtectedScreen = screen("protected", {
  path: "/protected",
  title: "Unlocked Protected Screen",
  guard: ({ state }) => (state.architecture?.signedIn ? null : "/login"),
  view: ({ navigate }) => (
    <Card title="Unlocked Protected Screen" subtitle="Pure reactive route guard allowed access because architecture.signedIn is true">
      <Stack gap="sm">
        <Text size="sm" color="success">Access granted! Sign out to watch the guard redirect automatically.</Text>
        <AuthPrompt />
        <Press label="Back to Architecture" variant="outline" onPress={() => navigate("/architecture")} />
      </Stack>
    </Card>
  ),
});

export const LoginScreen = screen("login", {
  path: "/login",
  title: "Protected Route — Sign In Required",
  view: ({ navigate }) => (
    <Card title="Protected Route — Sign In Required" subtitle="Redirected here by ProtectedScreen.guard when signedIn is false">
      <Stack gap="sm">
        <AuthPrompt />
        <Stack direction="row" gap="xs">
          <Press label="Continue to Protected Screen" color="accent" onPress={() => navigate("/protected")} />
          <Press label="Back to Architecture" variant="ghost" onPress={() => navigate("/architecture")} />
        </Stack>
      </Stack>
    </Card>
  ),
});

export const NotFoundScreen = screen("not-found", {
  path: "*",
  title: "404 — Screen Not Found",
  view: ({ path, navigate }) => (
    <Card title="404 — Screen Not Found" subtitle={`No route matched "${path}"`}>
      <Press label="Return Home" color="accent" onPress={() => navigate("/")} />
    </Card>
  ),
});
