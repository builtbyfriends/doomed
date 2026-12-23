import { app, Choice, choice, Divider, feature, Stack, Text } from "doomed";
import { Choreography } from "./choreography";
import { PointerCourse } from "./pointer-course";
import { SpringLab } from "./spring-lab";

const Studio = feature("studio", {
  state: {
    tab: choice(["choreography", "springs", "pointer"]),
  },
  actions: {
    selectTab: {
      input: { tab: choice(["choreography", "springs", "pointer"]) },
      run: (s, { tab }) => {
        s.tab = tab;
      },
    },
  },
  view(s, a) {
    return (
      <Stack gap="md">
        <Stack direction="row" spread align="center">
          <Stack gap="xs">
            <Text role="heading" size="lg">
              Motion Studio
            </Text>
            <Text size="sm" color="muted">
              Perceptual choreography, spring physics, and legible agent pointer control
            </Text>
          </Stack>
          <Choice
            label="Studio View"
            value={s.tab}
            options={[
              { value: "choreography", label: "Choreography" },
              { value: "springs", label: "Springs" },
              { value: "pointer", label: "Pointer" },
            ]}
            onChange={(tab) => a.selectTab({ tab: tab as "choreography" | "springs" | "pointer" })}
          />
        </Stack>
        <Divider />
        {s.tab === "choreography" && <Choreography />}
        {s.tab === "springs" && <SpringLab />}
        {s.tab === "pointer" && <PointerCourse />}
      </Stack>
    );
  },
});

export default app({
  title: "Motion Studio",
  features: [Studio, Choreography, SpringLab, PointerCourse],
  view: () => <Studio />,
});
