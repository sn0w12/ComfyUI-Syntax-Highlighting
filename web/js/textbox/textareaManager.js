import { html } from "../highlighting/html.js";
import { SyntaxTokenizer } from "../highlighting/tokenizer.js";
import { SyntaxHighlighter } from "../highlighting/highlighter.js";
import { config } from "./state.js";
import {
    originalTextareaBackgroundColors,
    refreshAuthoredBackgroundColor,
    setOverlayPosition,
    setOverlayStyle,
} from "./styleUtils.js";
import { addTooltips } from "./tooltipManager.js";
import { attachTagAutocomplete } from "./autocomplete.js";
const { api } = window.comfyAPI.api;

// Maps each enhanced textarea to its overlay and lifecycle hooks, so an
// enhanced textarea that is re-added to the DOM (e.g. after switching
// workflow tabs) gets its overlay back instead of being skipped.
const enhancedTextareas = new WeakMap();

function reattachTextarea(textarea) {
    const state = enhancedTextareas.get(textarea);
    if (!state || !textarea.parentNode) return;
    state.attach();
}

export function syncText(inputEl, overlayEl, tries = 1) {
    const text = inputEl.value;
    overlayEl.textContent = text;

    const { colors, errorColor, wildcardColor, highlightType } = config;
    const loraColor = colors ? colors[0] : undefined;

    if (
        !colors ||
        !errorColor ||
        !loraColor ||
        !wildcardColor ||
        highlightType === undefined
    ) {
        if (tries < 5) {
            setTimeout(() => syncText(inputEl, overlayEl, tries++), tries * 5);
        }
        return;
    }

    const tokenizer = new SyntaxTokenizer();
    const highlighter = new SyntaxHighlighter();

    const tokens = tokenizer.tokenize(text);
    let highlightedText = highlighter.processTokens(tokens);

    const processNode = (node) => {
        if (node.nodeType === Node.TEXT_NODE) {
            return node.textContent
                .split(",")
                .map((tag) => {
                    if (!tag.trim()) return tag;
                    return html("span", tag, {
                        className: "tag-span",
                        style: { height: "fit-content" },
                        attributes: { "data-tag": tag.trim() },
                    });
                })
                .join(",");
        } else if (node.nodeType === Node.ELEMENT_NODE) {
            const textContent = node.textContent;
            if (textContent.includes(",")) {
                const tags = textContent.split(",");
                let result = node.outerHTML;
                tags.forEach((tag, index) => {
                    if (tag.trim()) {
                        const tagRegex = new RegExp(
                            `(${tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`,
                            "g",
                        );
                        result = result.replace(
                            tagRegex,
                            html("span", "$1", {
                                className: "tag-span",
                                style: { height: "fit-content" },
                                attributes: { "data-tag": tag.trim() },
                                escape: false,
                            }),
                        );
                    }
                });
                return result;
            } else {
                const clone = node.cloneNode(true);
                const trimmedText = textContent.trim();
                if (trimmedText) {
                    return html("span", clone.outerHTML, {
                        className: "tag-span",
                        style: { height: "fit-content" },
                        attributes: { "data-tag": trimmedText },
                        escape: false,
                    });
                }
                return clone.outerHTML;
            }
        }
        return "";
    };

    const tempDiv = document.createElement("div");
    tempDiv.innerHTML = highlightedText;
    let result = Array.from(tempDiv.childNodes)
        .map((node) => processNode(node))
        .join("");
    overlayEl.innerHTML = result;
}

function setTextColors(inputEl, overlayEl) {
    syncText(inputEl, overlayEl);
}

export function enhanceTextarea(textarea) {
    const isSupported =
        textarea.closest(".dom-widget") ||
        textarea.closest(".lg-node-widgets");
    if (enhancedTextareas.has(textarea)) {
        reattachTextarea(textarea);
        return;
    }
    if (!isSupported || textarea.closest(".widget-markdown")) {
        return;
    }

    const overlayEl = document.createElement("div");
    overlayEl.className = "input-overlay";
    textarea.parentNode.insertBefore(overlayEl, textarea);

    originalTextareaBackgroundColors.set(textarea, {
        value: textarea.style.getPropertyValue("background-color"),
        backgroundColorPriority:
            textarea.style.getPropertyPriority("background-color"),
    });
    refreshAuthoredBackgroundColor(textarea);

    textarea.style.backgroundColor = "transparent";
    textarea.style.position = "relative";
    textarea.style.zIndex = "1";

    setOverlayPosition(textarea, overlayEl);
    setOverlayStyle(textarea, overlayEl);
    setTextColors(textarea, overlayEl);
    addTooltips(textarea);
    let detachAutocomplete = attachTagAutocomplete(textarea);

    textarea.addEventListener("scroll", () => {
        overlayEl.scrollTop = textarea.scrollTop;
        overlayEl.scrollLeft = textarea.scrollLeft;
    });

    textarea.addEventListener("input", () => {
        syncText(textarea, overlayEl);
        setOverlayStyle(textarea, overlayEl);
    });

    textarea.addEventListener("paste", () => {
        setTimeout(() => {
            try {
                if (overlayEl && document.contains(overlayEl)) {
                    syncText(textarea, overlayEl);
                    setOverlayStyle(textarea, overlayEl);
                } else {
                    console.error(
                        "Overlay element not found during paste operation",
                    );
                }
            } catch (err) {
                console.error("Error handling paste event:", err);
            }
        }, 10);
    });

    api.addEventListener("update_text_highlight", (event) => {
        setTextColors(textarea, overlayEl);
        setOverlayStyle(textarea, overlayEl);
        syncText(textarea, overlayEl);
    });

    textarea.addEventListener("keydown", (event) => {
        if (
            event.ctrlKey &&
            (event.key === "ArrowUp" || event.key === "ArrowDown")
        ) {
            setTimeout(() => {
                syncText(textarea, overlayEl);
            }, 10);
        }
    });

    const observer = new MutationObserver(() => {
        refreshAuthoredBackgroundColor(textarea);
        setOverlayPosition(textarea, overlayEl);
        setOverlayStyle(textarea, overlayEl);
    });

    observer.observe(textarea, {
        attributes: true,
        attributeFilter: ["style"],
        childList: true,
        subtree: true,
        characterData: true,
    });

    const resizeObserver = new ResizeObserver(() => {
        setOverlayPosition(textarea, overlayEl);
        setOverlayStyle(textarea, overlayEl);
    });
    resizeObserver.observe(textarea);

    // When the textarea leaves the DOM, drop the overlay and the
    // autocomplete but keep the textarea registered: ComfyUI reuses the
    // same element when a workflow tab is shown again.
    const parentObserver = new MutationObserver(() => {
        if (!document.contains(textarea)) {
            overlayEl.remove();
            detachAutocomplete?.();
            detachAutocomplete = null;
            parentObserver.disconnect();
        }
    });

    const attach = () => {
        if (textarea.previousSibling !== overlayEl) {
            textarea.parentNode.insertBefore(overlayEl, textarea);
        }
        if (!detachAutocomplete) {
            detachAutocomplete = attachTagAutocomplete(textarea);
        }
        parentObserver.disconnect();
        parentObserver.observe(textarea.parentNode, { childList: true });
        setOverlayPosition(textarea, overlayEl);
        setOverlayStyle(textarea, overlayEl);
        syncText(textarea, overlayEl);
        overlayEl.scrollTop = textarea.scrollTop;
        overlayEl.scrollLeft = textarea.scrollLeft;
    };

    enhancedTextareas.set(textarea, { attach });
    parentObserver.observe(textarea.parentNode, { childList: true });
}
