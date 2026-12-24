// A square on a canvas.
import { app, Canvas } from "doomed";

const WIDTH = 640;
const HEIGHT = 480;
const SIZE = 200;

export default app({
  title: "Square",
  features: [],
  view: () => (
    <Canvas
      plain
      label="Square"
      width={WIDTH}
      height={HEIGHT}
      shapes={[{ x: (WIDTH - SIZE) / 2, y: (HEIGHT - SIZE) / 2, box: true, width: SIZE, height: SIZE, color: 0xff5a36 }]}
    />
  ),
});
