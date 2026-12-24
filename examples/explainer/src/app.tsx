import { app } from "doomed";
import { Lessons } from "./player";

export default app({ title: "Doomed, explained", features: [Lessons], view: () => <Lessons /> });
