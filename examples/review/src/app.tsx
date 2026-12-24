import { app } from "doomed";
import { Review } from "./review";

export default app({ title: "Review", features: [Review], view: () => <Review /> });
