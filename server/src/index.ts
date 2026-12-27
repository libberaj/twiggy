import "./lib/env.js";
import { createApp } from "./app.js";
import { startOrderScheduler } from "./services/scheduler.js";

const port = Number(process.env.PORT ?? 4000);
const app = createApp();
startOrderScheduler();

app.listen(port, () => {
  console.log(`Twiggy server listening on http://localhost:${port}`);
});
