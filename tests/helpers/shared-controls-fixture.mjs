/* global document */
import { createElement as h, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { createRoot } from "react-dom/client";
import { setAppLocale } from "../../src/i18n/index.ts";
import "../../src/index.css";
import "../../src/lib/theme/palettes.css";
import { CellOverflow } from "../../src/components/ui/cells/cell-overflow.tsx";
import { ChipOverflow } from "../../src/components/ui/chip-overflow.tsx";
import { LiveLock } from "../../src/components/ui/data-view/live-lock.tsx";
import { QuerySearch } from "../../src/components/ui/data-view/search-field.tsx";
import { ModalDialog } from "../../src/components/ui/dialog.tsx";
import { RowActionMenu } from "../../src/components/ui/row-action-menu.tsx";
import { SelectMenu } from "../../src/components/ui/select-menu.tsx";
import { ScopePicker } from "../../src/components/ui/scope-picker.tsx";
import { WorkbenchBar, WorkbenchViewTabs } from "../../src/components/ui/workbench-bar.tsx";
import { Switch } from "../../src/components/ui/switch.tsx";
import { TooltipProvider } from "../../src/components/ui/tooltip.tsx";
import { useSearchShortcut } from "../../src/lib/hooks/useSearchShortcut.ts";

const options = ["Alpha", "Beta", "Gamma"].map((label) => ({ label, value: label }));
const chips = ["First", "Second", "Third", "Selected"].map((content) => ({ key: content, content }));

function WorkbenchFixture() {
  const { t } = useTranslation();
  const [view, setView] = useState("Rules");
  const [scope, setScope] = useState("0");
  const [count, setCount] = useState(-1);
  const views = ["Rules", "Routes", "Peers", "Logs"].map((label) => ({ label, value: label }));
  const scopes = Array.from({ length: 12 }, (_, index) => ({
    value: String(index),
    label: `Operational scope ${index}`,
    code: `#${index}`,
    count: "2/2",
    statusTone: "healthy",
  }));
  return h("section", null,
    h("div", { className: "flex flex-wrap gap-2" },
      ...["en-US", "zh-CN"].map((locale) =>
        h("button", { key: locale, onClick: () => setAppLocale(locale) }, locale)),
      ...[-1, 0, 1, 99, 140].map((count) =>
        h("button", { key: count, onClick: () => setCount(count) }, `State ${count}`)),
    ),
    h(WorkbenchBar, {
      views: h(WorkbenchViewTabs, { label: "Views", items: views, value: view, onChange: setView }),
      scope: h(ScopePicker, { label: "Scope", options: scopes, value: scope, onChange: setScope }),
      liveLock: h(LiveLock, {
        isFrozen: count >= 0,
        manualPaused: count >= 0,
        pendingReorderCount: count,
        liveLabel: t("collection.live"),
        frozenLabel: t("collection.frozen"),
        pendingLabel: (displayCount) => t("collection.pendingUpdates", { displayCount }),
        tooltip: "Order",
        onToggleManual: () => setCount(count < 0 ? 0 : -1),
        onApplyOrder: () => setCount(0),
      }),
    }),
  );
}

function Controls() {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [query, setQuery] = useState("");
  const [value, setValue] = useState("Alpha");
  const [submits, setSubmits] = useState(0);
  const [action, setAction] = useState("");
  const [checked, setChecked] = useState(false);
  const search = useRef(null);
  useSearchShortcut(search);
  const rowMenu = (label) => h(RowActionMenu, {
    label,
    items: [
      { id: "edit", label: "Edit", onSelect: () => setAction("edit") },
      { id: "skip", label: "Unavailable", disabled: true, onSelect: () => setAction("skip") },
      { id: "delete", label: "Delete", tone: "danger", onSelect: () => setAction("delete") },
    ],
  });

  return h("main", { className: "space-y-3 p-6" },
    h("button", { type: "button", onClick: () => setOpen(true) }, "Open controls"),
    h(TooltipProvider, null, h(WorkbenchFixture)),
    h("button", { type: "button", onClick: () => setSheet(true) }, "Open sheet"),
    h("input", { ref: search, "aria-label": "Search workspace" }),
    h("div", { className: "w-24 overflow-hidden" }, rowMenu("Row actions")),
    h("div", { tabIndex: 0, "data-terminal-input": "true" }, "Terminal"),
    h(ChipOverflow, { items: chips, maxVisible: 2, selectedKey: "Selected" }),
    h(QuerySearch, {
      value: query,
      onChange: setQuery,
      placeholder: "Token search",
      clearLabel: "Clear tokens",
      suggestionsLabel: "Suggested tokens",
      suggestions: [{ key: "flow", label: "Flow", options: [{ value: "42", label: "Work" }] }],
      enableSlashShortcut: false,
    }),
    h(Switch, { "aria-label": "Test switch", checked, onCheckedChange: setChecked }),
    h("output", { id: "action" }, action),
    h("div", { id: "scrolling-rows", className: "h-36 w-72 overflow-y-auto" },
      h("div", { className: "h-16", "aria-hidden": true }),
      h("div", { className: "flex items-center justify-end gap-2 px-3" },
        rowMenu("Scrolling row actions"),
        h(CellOverflow, { count: 2 }, h("p", null, "Remaining cells")),
      ),
      h("div", { className: "h-56", "aria-hidden": true }),
    ),
    h(ModalDialog, { open: sheet, onOpenChange: setSheet, title: "Positioning", description: "Check a scrollable sheet", size: "wide" },
      h("button", { type: "button" }, "Sheet start"),
      h("div", { className: "h-80", "aria-hidden": true }),
      h(SelectMenu, {
        id: "sheet-select", label: "Sheet select", variant: "field", value: "full-0", onChange() {},
        options: Array.from({ length: 12 }, (_, index) => ({
          value: `full-${index}`,
          label: index < 3 ? `Short ${index}` : `Extended option ${index}`,
        })),
      }),
      h("div", { className: "h-[36rem]", "aria-hidden": true }),
    ),
    h(ModalDialog, { open, onOpenChange: setOpen, title: "Shared controls", description: "Control test" },
      h("form", {
        onSubmit: (event) => {
          event.preventDefault();
          setSubmits((count) => count + 1);
        },
      },
      h(SelectMenu, { label: "Fixture select", searchable: true, variant: "field", value, onChange: setValue, options }),
      h("button", { type: "submit" }, "Submit"),
      h("output", { id: "submits" }, submits),
      h("output", { id: "selection" }, value),
      rowMenu("Dialog row actions")),
    ),
  );
}

// SSR unit tests can render the primitives without a browser or a portal.
export function renderFixtureControls() {
  return h("div", null,
    h(SelectMenu, { label: "Fixture select", searchable: true, value: "Alpha", onChange() {}, options }),
    h(RowActionMenu, { label: "Row actions", items: [{ id: "delete", label: "Delete", tone: "danger", onSelect() {} }] }),
    h(ChipOverflow, { items: chips, maxVisible: 2, selectedKey: "Selected" }),
  );
}

export function mount() {
  const root = document.getElementById("root");
  createRoot(root).render(h(Controls));
}
