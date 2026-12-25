import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { queryKeys } from "@/lib/query-keys";
import { getMockScenario, scenarios, setMockScenario, subscribeMockScenario } from "@/mocks/scenarios";

export function PreviewToolbar() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [scenario, setScenario] = useState(getMockScenario);
  useEffect(() => subscribeMockScenario(setScenario), []);
  return (
    <div data-vista-marker="VISTA_DEV_PREVIEW_TOOLBAR"
      className="flex items-center justify-between gap-0.5 rounded-control bg-surface-subtle p-0.5">
      {scenarios.map((id) => (
        <button key={id} type="button" aria-pressed={scenario === id}
          onClick={() => {
            setMockScenario(id);
            void queryClient.invalidateQueries({ queryKey: queryKeys.overview.all });
          }}
          className="flex-1 cursor-pointer rounded-badge px-1.5 py-1 text-[0.6875rem] text-nowrap max-[355px]:px-0.5 sm:px-2 text-muted transition-colors hover:text-ink aria-pressed:bg-surface aria-pressed:font-medium aria-pressed:text-ink aria-pressed:shadow-control">
          {t(`preview.${id}`)}
        </button>
      ))}
    </div>
  );
}
