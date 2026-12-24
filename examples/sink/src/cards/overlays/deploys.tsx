// A menu for each row.
import { feature, Menu, Stack, Text, text, Tooltip } from "doomed";
import { Ends, Labeled, Row, Rows, TwoLines } from "../../components/parts";

const DEPLOYS = [
  { sha: "d8f3a1c", message: "Cap webhook backoff at 30s", branch: "main", status: "Ready", ink: "success", age: "2m", live: true },
  { sha: "41be09f", message: "Spend limits on the billing page", branch: "feat/spend-limits", status: "Building", ink: "warning", age: "6m", live: false },
  { sha: "9c27e4d", message: "Move sessions to Redis 7", branch: "infra/redis-7", status: "Error", ink: "danger", age: "1h", live: false },
] as const;

export const Deploys = feature("overlays-deploys", {
  state: { note: text("") },
  actions: { say: { input: { note: text(), copies: text() }, run: (s, { note, copies }, { ui }) => { s.note = note; if (copies) ui.copy(copies); } } },
  view: (s, a) => (
    <Stack gap="sm">
      <Ends start={<Text size="sm" weight="bold">Deployments</Text>} end={<Text size="xs" color="muted" role="status">{s.note}</Text>} />
      <Rows>
        {DEPLOYS.map(({ sha, message, branch, status, ink, age, live }) => {
          const say = (note: string, copies = "") => () => a.say({ note, copies });
          return (
            <Row key={sha}><Stack direction="row" gap="md" align="center">
              <Stack width="fill"><Text size="sm" weight="medium"><Text color={ink}>●</Text>{`  ${status}`}</Text></Stack>
              <Stack width="fill"><TwoLines title={message} detail={sha} mono /></Stack>
              <Stack width="fill"><Labeled icon="git-branch" size="xs" mono color="muted">{branch}</Labeled></Stack>
              <Text size="xs" color="muted">{age}</Text>
              <Tooltip id={`tip-${sha}`} content="More actions" placement="top">
                <Menu
                  id={`deploy-${sha}`}
                  label={`Actions for ${sha}`}
                  triggerIcon="dots-three"
                  placement="bottom-end"
                  items={[
                    { id: "visit", label: "Visit preview", icon: "arrow-square-out", onSelect: say(`Opened preview for ${sha}`) },
                    { id: "redeploy", label: "Redeploy", icon: "arrows-clockwise", onSelect: say(`Redeploying ${sha}`) },
                    { id: "promote", label: "Promote to production", icon: "rocket-launch", disabled: live, onSelect: say(`Promoted ${sha} to production`) },
                    {
                      id: "copy",
                      label: "Copy",
                      icon: "copy",
                      items: [
                        { id: "url", label: "Preview URL", onSelect: say(`Copied ${sha}.preview.relay.app`, `${sha}.preview.relay.app`) },
                        { id: "sha", label: "Commit SHA", onSelect: say(`Copied ${sha}`, sha) },
                        { id: "branch", label: "Branch name", onSelect: say("Copied branch name", branch) },
                      ],
                    },
                    { divider: true },
                    { id: "logs", label: "Runtime logs", icon: "terminal-window", onSelect: say(`Opened logs for ${sha}`) },
                  ]}
                />
              </Tooltip>
            </Stack></Row>
          );
        })}
      </Rows>
    </Stack>
  ),
});
