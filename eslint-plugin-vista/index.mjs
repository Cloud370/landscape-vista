const ROLES = "canvas|sidebar|surface|ink|muted|hint|hairline|accent|healthy|warn|danger|download|upload|latency|cpu|memory|cache|dns-miss|dns-filter|dns-block|tcp|udp";
const RESTYLE_TOKEN_RE = new RegExp(
  "^(?:bg-|text-(?:xs|sm|base|lg|xl|2xl|3xl|white|black|slate|gray|zinc|neutral|stone|red|amber|green|emerald|blue|indigo|violet|purple)" +
  "|(?:text|border|ring|outline|fill|stroke|divide)-(?:" + ROLES + ")(?:$|[-/!])" +
  "|border-(?:0|2|4|8|slate|gray|zinc|red|blue|green)|rounded(?:-|$)|p[xytrbl]?-|h-(?:\\d|\\[)|min-h-|shadow(?:-|$))",
);

const RAW_HEX_OR_ARBITRARY_COLOR_RE =
  /(?:^|:)!?(?:(?:bg|text|border|ring|fill|stroke)-\[#[0-9a-fA-F]{3,8}\]|shadow-\[)/;

const PALETTE_RE =
  /(?:^|:)!?(?:bg|text|border(?:-[xytrblse])?|divide|ring(?:-offset)?|inset-ring|outline|shadow|drop-shadow|fill|stroke|decoration|placeholder|accent|caret|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|mauve|olive|mist|taupe)-(?:50|[1-9]00|950)(?:$|\/|!)/;

// Read literal branches in cn(), ternaries and templates without evaluating arbitrary code.
function classTokens(node) {
  if (!node) return [];
  switch (node.type) {
    case "JSXExpressionContainer": return classTokens(node.expression);
    case "Literal": return typeof node.value === "string" ? node.value.split(/\s+/) : [];
    case "TemplateLiteral": return [
      ...node.quasis.flatMap((part) => part.value.raw.split(/\s+/)),
      ...node.expressions.flatMap(classTokens),
    ];
    case "CallExpression": return node.arguments.flatMap(classTokens);
    case "ArrayExpression": return node.elements.flatMap(classTokens);
    case "ConditionalExpression": return [...classTokens(node.consequent), ...classTokens(node.alternate)];
    case "LogicalExpression": return [...classTokens(node.left), ...classTokens(node.right)];
    case "ObjectExpression": return node.properties.flatMap((item) => classTokens(item.key));
    default: return [];
  }
}

function getStaticString(node) {
  if (!node) return null;
  if (node.type === "Literal" && typeof node.value === "string") return node.value;
  if (node.type === "JSXExpressionContainer") {
    const expr = node.expression;
    if (expr.type === "Literal" && typeof expr.value === "string") return expr.value;
    if (expr.type === "TemplateLiteral" && expr.expressions.length === 0) {
      return expr.quasis[0]?.value.cooked ?? "";
    }
  }
  return null;
}

function isPurePunctuationOrNumber(text) {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/^°[CF]$/.test(trimmed)) return true;
  return /^[\d.,:%+\-/<>·•|()[\]{}\s°↓↑]+$/.test(trimmed);
}

const plugin = {
  meta: {
    name: "eslint-plugin-vista",
    version: "0.1.0",
  },
  rules: {
    "no-sparkles-icon": {
      meta: {
        type: "problem",
        docs: { description: "Disallow AI-cliché Sparkles icon imports from lucide-react." },
        schema: [],
      },
      create(context) {
        return {
          ImportDeclaration(node) {
            if (node.source.value !== "lucide-react") return;
            for (const spec of node.specifiers) {
              if (spec.type === "ImportSpecifier" && spec.imported.name === "Sparkles") {
                context.report({
                  node: spec,
                  message: "Do not use Lucide Sparkles icon. Choose a concrete domain icon instead.",
                });
              }
            }
          },
        };
      },
    },

    "no-native-title-tooltip": {
      meta: {
        type: "problem",
        docs: { description: "Disallow native HTML title attributes; use components/ui/tooltip." },
        schema: [],
      },
      create(context) {
        return {
          JSXAttribute(node) {
            if (node.name?.type !== "JSXIdentifier" || node.name.name !== "title") return;
            const opening = node.parent;
            if (opening?.type !== "JSXOpeningElement") return;
            const tagName = opening.name?.type === "JSXIdentifier" ? opening.name.name : "";
            if (tagName && /^[a-z]/.test(tagName)) {
              context.report({
                node,
                message: "Avoid native HTML `title` tooltips. Use Tooltip from `@/components/ui/tooltip`.",
              });
            }
          },
        };
      },
    },

    "no-em-dash-copy": {
      meta: {
        type: "problem",
        docs: { description: "Disallow em-dash (—) in user-facing JSX strings." },
        schema: [],
      },
      create(context) {
        return {
          JSXText(node) {
            if (node.value.includes("—")) {
              context.report({
                node,
                message: "Avoid em-dash (—) in UI copy. Use `·` or concise phrasing instead.",
              });
            }
          },
          JSXAttribute(node) {
            const val = getStaticString(node.value);
            if (val && val.includes("—")) {
              context.report({
                node,
                message: "Avoid em-dash (—) in UI attributes.",
              });
            }
          },
        };
      },
    },

    "no-untranslated-jsx-text": {
      meta: {
        type: "problem",
        docs: { description: "Require visible UI copy in features/components to go through i18n." },
        schema: [],
      },
      create(context) {
        const visibleAttrs = new Set(["placeholder", "aria-label", "alt"]);
        return {
          JSXText(node) {
            if (!isPurePunctuationOrNumber(node.value)) {
              context.report({
                node,
                message:
                  "Hardcoded visible JSX text detected. Move copy to src/i18n/locales and render via t().",
              });
            }
          },
          JSXAttribute(node) {
            if (node.name?.type !== "JSXIdentifier" || !visibleAttrs.has(node.name.name)) return;
            const val = getStaticString(node.value);
            if (val && !isPurePunctuationOrNumber(val)) {
              context.report({
                node,
                message: `Hardcoded "${node.name.name}" copy detected. Render via t().`,
              });
            }
          },
        };
      },
    },

    "no-ui-primitive-restyle": {
      meta: {
        type: "problem",
        docs: { description: "Prevent restyling components/ui primitives via className overrides." },
        schema: [],
      },
      create(context) {
        const uiComponents = new Set();
        return {
          ImportDeclaration(node) {
            const src = String(node.source.value ?? "");
            if (!src.includes("components/ui/")) return;
            for (const spec of node.specifiers) {
              if (spec.local?.name && /^[A-Z]/.test(spec.local.name)) {
                uiComponents.add(spec.local.name);
              }
            }
          },
          JSXOpeningElement(node) {
            const name = node.name?.type === "JSXIdentifier" ? node.name.name : null;
            if (!name || !uiComponents.has(name)) return;
            const classAttr = node.attributes.find(
              (a) => a.type === "JSXAttribute" && a.name?.name === "className",
            );
            const badTokens = classTokens(classAttr?.value)
              .filter((token) => RESTYLE_TOKEN_RE.test(token.replace(/^.*:/, "").replace(/^!/, "")));
            if (badTokens.length > 0) {
              context.report({
                node: classAttr,
                message: `Do not restyle UI primitive <${name}> with [${badTokens.join(", ")}]. Use or add a variant/size on components/ui instead.`,
              });
            }
          },
        };
      },
    },

    "no-raw-api-in-features": {
      meta: {
        type: "problem",
        docs: { description: "Keep raw OpenAPI SDK, Axios, fetch, and WebSocket calls inside src/lib/api." },
        schema: [],
      },
      create(context) {
        return {
          ImportDeclaration(node) {
            const src = String(node.source.value ?? "");
            if (src === "axios" || src.startsWith("@landscape-router/types")) {
              context.report({
                node,
                message: `Import "${src}" only inside src/lib/api or src/lib/domain, not directly in UI/features.`,
              });
            }
          },
          CallExpression(node) {
            if (node.callee.type === "Identifier" && node.callee.name === "fetch") {
              context.report({
                node,
                message: "Do not call raw fetch() in UI/features. Route requests through src/lib/api.",
              });
            }
          },
          NewExpression(node) {
            if (node.callee.type === "Identifier" && node.callee.name === "WebSocket") {
              context.report({
                node,
                message: "Do not construct raw WebSocket in UI/features. Use the factory in src/lib/api/ws.ts.",
              });
            }
          },
        };
      },
    },

    "no-raw-design-values": {
      meta: {
        type: "problem",
        docs: { description: "Require semantic color and shadow roles, including class maps and conditional utilities." },
        schema: [],
      },
      create(context) {
        function checkPalette(node, text) {
          const hit = text.split(/\s+/).find((token) => PALETTE_RE.test(token));
          if (hit) {
            context.report({ node, message: `Replace the Tailwind palette class "${hit}" with a semantic color role from src/index.css.` });
          }
        }
        return {
          JSXAttribute(node) {
            if (node.name?.type !== "JSXIdentifier") return;
            if (node.name.name !== "className") return;
            if (classTokens(node.value).some((token) => RAW_HEX_OR_ARBITRARY_COLOR_RE.test(token))) {
              context.report({ node, message: "Use semantic tokens instead of raw hex colors or arbitrary shadows." });
            }
          },
          // Also catch utilities stored in static maps before being passed to className.
          Literal(node) {
            if (typeof node.value === "string") checkPalette(node, node.value);
          },
          TemplateElement(node) {
            checkPalette(node, node.value.raw);
          },
        };
      },
    },

    "no-raw-capability-render": {
      meta: {
        type: "problem",
        docs: { description: "Disallow rendering raw backend capability identifiers directly in JSX text." },
        schema: [],
      },
      create(context) {
        function isCapabilityExpr(expr) {
          if (!expr) return false;
          if (expr.type === "Identifier" && expr.name === "capability") return true;
          if (
            expr.type === "MemberExpression" &&
            !expr.computed &&
            expr.property?.type === "Identifier" &&
            expr.property.name === "capability"
          ) {
            return true;
          }
          if (expr.type === "LogicalExpression") {
            return isCapabilityExpr(expr.left) || isCapabilityExpr(expr.right);
          }
          if (expr.type === "ConditionalExpression") {
            return isCapabilityExpr(expr.consequent) || isCapabilityExpr(expr.alternate);
          }
          return false;
        }
        return {
          JSXExpressionContainer(node) {
            if (node.parent?.type !== "JSXElement" && node.parent?.type !== "JSXFragment") return;
            if (isCapabilityExpr(node.expression)) {
              context.report({
                node,
                message:
                  "Do not render raw backend capability identifiers (e.g. `.capability`) in UI copy. Use human-readable translated messages instead.",
              });
            }
          },
        };
      },
    },
  },
};

export default plugin;
