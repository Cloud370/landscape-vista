import { http, HttpResponse, delay } from "msw";
import { getOverviewForCurrentScenario } from "./scenarios";

export const handlers = [
  http.get("/api/v1/vista/overview", async () => {
    await delay(120);
    return HttpResponse.json({
      data: getOverviewForCurrentScenario(),
    });
  }),
];
