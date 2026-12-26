/* global document, window, NodeFilter */
import assert from "node:assert/strict";

export async function inspectPageInvariants(page, viewport) {
  return await page.evaluate(async (vpWidth) => {
    await document.fonts.ready;
    const issues = [];

    // 1. Zero horizontal page overflow
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) {
      issues.push(
        `Horizontal page overflow: scrollWidth=${doc.scrollWidth} > clientWidth=${doc.clientWidth}`,
      );
    }

    // 2. Single-line buttons and sub-nav items must not wrap or overflow their box
    const singleLineSelectors = ['[data-slot="button"]', '[data-slot="section-subnav"] a'];
    for (const sel of singleLineSelectors) {
      for (const el of document.querySelectorAll(sel)) {
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) continue;

        if (el.scrollHeight > el.clientHeight + 2) {
          issues.push(
            `Vertical overflow in ${sel} ("${el.textContent?.trim() ?? ""}"): scrollHeight=${el.scrollHeight} > clientHeight=${el.clientHeight}`,
          );
        }
        if (el.scrollWidth > el.clientWidth + 2) {
          issues.push(
            `Horizontal overflow in ${sel} ("${el.textContent?.trim() ?? ""}"): scrollWidth=${el.scrollWidth} > clientWidth=${el.clientWidth}`,
          );
        }

        // Check line rects for visible text nodes to catch multi-line wrapping inside fixed-height controls
        const range = document.createRange();
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
        let textNode = walker.nextNode();
        while (textNode) {
          if (textNode.textContent && textNode.textContent.trim().length > 0) {
            const parentEl = textNode.parentElement;
            const parentStyle = parentEl ? window.getComputedStyle(parentEl) : null;
            if (
              parentStyle &&
              parentStyle.display !== "none" &&
              parentStyle.visibility !== "hidden" &&
              !parentEl.classList.contains("sr-only")
            ) {
              range.selectNodeContents(textNode);
              const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
              const distinctLines = new Set(rects.map((r) => Math.round(r.top / 4)));
              if (distinctLines.size > 1) {
                issues.push(
                  `Wrapped text inside ${sel} ("${el.textContent?.trim() ?? ""}"): ${distinctLines.size} lines`,
                );
                break;
              }
            }
          }
          textNode = walker.nextNode();
        }
      }
    }

    // 3. Active sub-nav item must be fully visible inside the sub-nav and viewport
    const subNav = document.querySelector('[data-slot="section-subnav"]');
    if (subNav) {
      const navRect = subNav.getBoundingClientRect();
      const active = subNav.querySelector('[aria-current="page"]');
      if (!active) {
        issues.push('Section sub-nav is missing an active [aria-current="page"] link');
      } else {
        const activeRect = active.getBoundingClientRect();
        if (
          activeRect.left < navRect.left - 1 ||
          activeRect.right > navRect.right + 1 ||
          activeRect.left < -1 ||
          activeRect.right > vpWidth + 1
        ) {
          issues.push(
            `Active sub-nav item ("${active.textContent?.trim() ?? ""}") is clipped: item=[${Math.round(activeRect.left)},${Math.round(activeRect.right)}], nav=[${Math.round(navRect.left)},${Math.round(navRect.right)}]`,
          );
        }
      }
    }

    // 4. Raw backend capability identifiers must not appear in nav or badges
    const rawCapRegex = /\b(?:mem_track|metric_persistent|gateway)\b/;
    for (const el of document.querySelectorAll('nav, [data-slot="badge"], [data-slot="section-subnav"]')) {
      const text = el.textContent?.trim() ?? "";
      const hit = rawCapRegex.exec(text);
      if (hit) {
        issues.push(`Raw backend capability token "${hit[0]}" rendered in ${el.tagName.toLowerCase()} ("${text.slice(0, 80)}")`);
      }
    }

    // 5. No exact duplicate description between card body and card footer
    for (const card of document.querySelectorAll('[data-slot="card"]')) {
      const footer = card.querySelector('[data-slot="card-footer"]');
      if (!footer) continue;
      const footerTexts = [...footer.querySelectorAll("span, p")]
        .map((n) => n.textContent?.trim() ?? "")
        .filter((s) => s.length >= 8);
      if (footerTexts.length === 0) continue;
      const bodyTexts = new Set(
        [...card.querySelectorAll("p")]
          .filter((p) => !footer.contains(p))
          .map((p) => p.textContent?.trim() ?? "")
          .filter((s) => s.length >= 8),
      );
      for (const ft of footerTexts) {
        if (bodyTexts.has(ft)) {
          issues.push(`Duplicate card body/footer copy detected: "${ft}"`);
        }
      }
    }

    // 6. On mobile (< 768px), bottom fixed tab bar must not obscure bottom-most interactive control after scrolling to bottom
    if (vpWidth < 768) {
      window.scrollTo(0, document.documentElement.scrollHeight);
      const bottomNav = document.querySelector("nav.fixed");
      if (bottomNav) {
        const navTop = bottomNav.getBoundingClientRect().top;
        const main = document.querySelector("main");
        if (main) {
          let maxBottom = 0;
          let worstLabel = "";
          for (const ctrl of main.querySelectorAll("button, a[href], input, textarea")) {
            const style = window.getComputedStyle(ctrl);
            if (style.display === "none" || style.visibility === "hidden") continue;
            const rect = ctrl.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) continue;
            if (rect.bottom > maxBottom) {
              maxBottom = rect.bottom;
              worstLabel = ctrl.textContent?.trim() || ctrl.getAttribute("aria-label") || ctrl.tagName;
            }
          }
          if (maxBottom > navTop + 1) {
            issues.push(
              `Mobile bottom bar obscures interactive control ("${worstLabel}"): controlBottom=${Math.round(maxBottom)} > navTop=${Math.round(navTop)}`,
            );
          }
        }
      }
      window.scrollTo(0, 0);
    }

    // 7. Measure the placeholder using its own typography, which can differ from the input's.
    const canvas = document.createElement("canvas").getContext("2d");
    for (const input of document.querySelectorAll("input[placeholder]:not(:disabled)")) {
      if (!["text", "search"].includes(input.type) || !input.placeholder) continue;
      if (!input.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const { width, height } = input.getBoundingClientRect();
      if (!width || !height || (width < 100 && ["numeric", "decimal"].includes(input.inputMode))) continue;

      const style = window.getComputedStyle(input);
      const placeholder = window.getComputedStyle(input, "::placeholder");
      canvas.font = `${placeholder.fontStyle} ${placeholder.fontWeight} ${placeholder.fontSize} ${placeholder.fontFamily}`;
      canvas.letterSpacing = placeholder.letterSpacing === "normal" ? "0px" : placeholder.letterSpacing;
      const available = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const measured = canvas.measureText(input.placeholder).width;
      if (measured > available + 4) {
        issues.push(`Clipped input placeholder "${input.placeholder}": ${measured.toFixed(1)}px of text in ${available.toFixed(1)}px`);
      }
    }

    // 8. A scrollable ledger may overflow. A hidden or clipped ancestor must fit its controls.
    const ledgerElements = document.querySelectorAll(
      'main thead th, main [data-slot="row-action-menu"], main [role="switch"]',
    );
    for (const element of ledgerElements) {
      // RowActionMenu uses display: contents. The trigger supplies its layout box.
      const target = element.dataset.slot === "row-action-menu"
        ? element.querySelector(":scope > button")
        : element;
      if (!target?.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const rect = target.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const { overflowX, display } = window.getComputedStyle(ancestor);
        if (display === "contents" || !["hidden", "clip"].includes(overflowX)) continue;
        const left = ancestor.getBoundingClientRect().left + ancestor.clientLeft;
        const right = left + ancestor.clientWidth;
        if (rect.left < left - 2 || rect.right > right + 2) {
          const label = target.getAttribute("aria-label") || target.textContent.trim() || target.tagName;
          const container = ancestor.dataset.slot || ancestor.tagName.toLowerCase();
          issues.push(`Clipped ledger header or control "${label}" in ${container}: [${rect.left.toFixed(1)}, ${rect.right.toFixed(1)}] outside [${left.toFixed(1)}, ${right.toFixed(1)}]`);
          break;
        }
      }
    }

    const subNavShell = subNav?.closest('[data-slot="section-subnav-sticky"]');
    if (subNavShell) {
      const style = window.getComputedStyle(subNavShell);
      if (style.position !== "sticky") issues.push("Section navigation does not stick to the workspace header.");
      if (window.scrollY > 0 && subNavShell.getBoundingClientRect().top < parseFloat(style.top) - 1) {
        issues.push("Section navigation scrolled behind the workspace header.");
      }
    }

    const workspace = document.querySelector('[data-slot="workspace-main"]');
    if (workspace && window.getComputedStyle(workspace).backgroundColor !== window.getComputedStyle(document.body).backgroundColor) {
      issues.push("Workspace background differs from the page canvas.");
    }

    for (const card of document.querySelectorAll('[data-slot="workspace-card"]')) {
      const frame = card.closest('[data-slot="workspace-frame"]');
      const cardStyle = window.getComputedStyle(card);
      const canvas = frame && window.getComputedStyle(frame);
      if (!canvas || canvas.backgroundColor === cardStyle.backgroundColor || parseFloat(cardStyle.borderTopWidth) === 0) {
        issues.push("Workbench card is missing a visible boundary from the canvas.");
      }
      if (frame && card.getBoundingClientRect().left <= frame.getBoundingClientRect().left) {
        issues.push("Workbench card has no canvas gutter.");
      }
    }

    // 9. Workbench bars keep all fixed controls visible. Only ledgers may scroll horizontally.
    const visible = (el) =>
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      el.clientWidth > 0 && el.clientHeight > 0;
    for (const bar of document.querySelectorAll('[data-slot="workbench-bar"]')) {
      if (!visible(bar)) continue;
      const bounds = bar.getBoundingClientRect();
      if (bar.scrollWidth > bar.clientWidth + 1) {
        issues.push(`Workbench bar horizontal overflow: scrollWidth=${bar.scrollWidth} > clientWidth=${bar.clientWidth}`);
      }


      for (const tabs of bar.querySelectorAll('[data-slot="workbench-view-tabs"]')) {
        if (!visible(tabs)) continue;
        const tabBounds = tabs.getBoundingClientRect();
        let visibleLeft = Math.max(0, bounds.left, tabBounds.left);
        let visibleRight = Math.min(vpWidth, bounds.right, tabBounds.right);
        // A nested scroller can hide its overflow from the toolbar's own scrollWidth.
        for (let ancestor = tabs; ancestor && ancestor !== bar; ancestor = ancestor.parentElement) {
          const { display, overflowX } = window.getComputedStyle(ancestor);
          if (display === "contents" || overflowX === "visible") continue;
          const left = ancestor.getBoundingClientRect().left + ancestor.clientLeft;
          visibleLeft = Math.max(visibleLeft, left);
          visibleRight = Math.min(visibleRight, left + ancestor.clientWidth);
        }
        for (const button of tabs.querySelectorAll("button")) {
          if (!visible(button)) continue;
          const { left, right } = button.getBoundingClientRect();
          if (
            button.scrollWidth > button.clientWidth + 1 ||
            left < visibleLeft - 1 ||
            right > visibleRight + 1
          ) {
            issues.push(`Clipped workbench tab "${button.textContent.trim()}"`);
          }
        }
      }

      for (const button of bar.querySelectorAll("button")) {
        if (!visible(button)) continue;
        const { left, right } = button.getBoundingClientRect();
        if (left < 0 || right > vpWidth) {
          const label = button.getAttribute("aria-label") || button.textContent.trim();
          issues.push(`Workbench button "${label}" outside viewport: [${left.toFixed(1)}, ${right.toFixed(1)}]`);
        }
      }
    }

    if (vpWidth >= 768) {
      const bars = '[data-slot="workbench-bar"], [data-slot="data-toolbar"], [data-slot="data-view-toolbar"]';
      const controls = [
        '[data-slot="input-group"]',
        '[data-slot="query-search-control"]',
        '[data-slot="button"]',
        '[data-slot="select-menu"] > button',
        '[data-slot="workbench-view-tabs"] > button',
        '[data-slot="view-presets"] button',
        '[data-slot="facet-popover"]',
        '[data-slot="segmented-control"]',
      ].join(", ");
      const expected = 2 * Number.parseFloat(window.getComputedStyle(doc).fontSize);
      for (const bar of document.querySelectorAll(bars)) {
        const items = [...bar.querySelectorAll(controls)].filter((el) =>
          visible(el) && el.closest(bars) === bar && !el.closest('[popover], [role="listbox"]'));
        const heights = items.map((el) => el.getBoundingClientRect().height);
        for (const [index, height] of heights.entries()) {
          if (Math.abs(height - expected) > 2) {
            const control = items[index];
            const label = control.getAttribute("aria-label") || control.querySelector("input")?.placeholder ||
              control.textContent.trim() || control.dataset.slot;
            issues.push(`Toolbar control "${label}" is ${height.toFixed(1)}px high, expected ${expected}px`);
          }
        }
        if (heights.length > 1 && Math.max(...heights) - Math.min(...heights) > 2) {
          issues.push(`Toolbar height mismatch in ${bar.dataset.slot}: ${heights.join(", ")}px`);
        }
      }
    }

    return issues;
  }, viewport.width);
}

export async function assertZeroHoverDisplacement(page, targetLocator, trackedSelectors = [], { expectTooltip = true } = {}) {
  await page.evaluate(() => document.fonts.ready);
  await targetLocator.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);

  await targetLocator.evaluate((target, selectors) => {
    const nodes = new Set([target]);
    for (const selector of selectors) {
      const matches = [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility());
      if (matches.length === 0) throw new Error(`No visible hover measurement target for ${selector}`);
      for (const node of matches) nodes.add(node);
    }

    const measure = (el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y, width, height];
    };
    const baseline = [...nodes].map((el) => [el, measure(el)]);
    let maxDelta = 0;
    let moved = null;
    let frame;
    const sample = () => {
      for (const [el, origin] of baseline) {
        const delta = Math.max(...measure(el).map((value, i) => Math.abs(value - origin[i])));
        if (delta > maxDelta) {
          maxDelta = delta;
          moved = el.getAttribute("data-slot") || el.tagName;
        }
      }
    };
    const tick = () => {
      sample();
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    window.finishVistaHoverMeasurement = () => {
      window.cancelAnimationFrame(frame);
      delete window.finishVistaHoverMeasurement;
      sample();
      return { maxDelta, moved };
    };
  }, trackedSelectors);

  let result;
  try {
    await targetLocator.hover();
    // Include the tooltip delay and its entrance and exit animations.
    const tooltip = page.getByRole("tooltip");
    if (expectTooltip) await tooltip.waitFor();
    await page.mouse.move(0, 0, { steps: 4 });
    if (expectTooltip) await tooltip.waitFor({ state: "hidden" });
  } finally {
    result = await page.evaluate(() => window.finishVistaHoverMeasurement());
  }
  assert.equal(result.maxDelta, 0, `Hover moved ${result.moved} by ${result.maxDelta}px`);
}
