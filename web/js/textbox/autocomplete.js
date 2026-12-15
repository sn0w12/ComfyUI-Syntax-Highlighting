import { config } from "./state.js";
import { API_PREFIX } from "../settings.js";

const styleId = "syntax-highlighting-autocomplete-styles";
if (!document.getElementById(styleId)) {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
.syntax-autocomplete {
    position: fixed;
    z-index: 20000;
    overflow-y: auto;
    max-width: 90vw;
}
.syntax-autocomplete-item {
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 4px;
}
.syntax-autocomplete-pill {
    margin-left: auto;
    flex-shrink: 0;
}
.syntax-autocomplete-pill + .syntax-autocomplete-pill {
    margin-left: 0;
}

.syntax-autocomplete--legacy {
    color: var(--descrip-text, #ddd);
    background-color: var(--comfy-menu-bg, #222);
    font-family: sans-serif;
    font-size: 13px;
    box-shadow: 3px 3px 8px rgba(0, 0, 0, 0.4);
}
.syntax-autocomplete--legacy .syntax-autocomplete-item {
    padding: 3px 7px;
    border-left: 3px solid transparent;
}
.syntax-autocomplete--legacy .syntax-autocomplete-item--selected {
    border-left-color: dodgerblue;
}
.syntax-autocomplete--legacy .syntax-autocomplete-highlight {
    font-weight: bold;
    text-decoration: underline;
    text-decoration-color: dodgerblue;
}
.syntax-autocomplete--legacy .syntax-autocomplete-pill {
    font-size: 10px;
    color: #fff;
    padding: 2px 4px 2px 14px;
    position: relative;
}
.syntax-autocomplete--legacy .syntax-autocomplete-pill::after {
    content: "";
    display: block;
    background: rgba(255, 255, 255, 0.25);
    width: calc(100% - 10px);
    height: 100%;
    position: absolute;
    left: 10px;
    top: 0;
    border-radius: 5px;
}
.syntax-autocomplete--legacy .syntax-autocomplete-pill + .syntax-autocomplete-pill {
    margin-left: 0;
}

.syntax-autocomplete--nodes2 {
    color: var(--foreground, #fff);
    background-color: var(--popover, #171718);
    border: 1px solid var(--border, #494a50);
    border-radius: var(--radius-lg, 0.5rem);
    box-shadow: var(--shadow-lg, 0 2px 16px 0 rgba(0, 0, 0, 0.4));
    font-family: inherit;
    font-size: var(--text-sm, 0.875rem);
    padding: 0.25rem;
}
.syntax-autocomplete--nodes2 .syntax-autocomplete-item {
    padding: 0.375rem 0.5rem;
    border-radius: var(--radius-md, 0.375rem);
    color: var(--foreground, #fff);
}
.syntax-autocomplete--nodes2 .syntax-autocomplete-item--selected {
    background-color: var(--accent, #313235);
}
.syntax-autocomplete--nodes2 .syntax-autocomplete-highlight {
    color: var(--foreground, #fff);
    font-weight: 600;
    text-decoration: underline;
    text-decoration-color: var(--primary, #0b8ce9);
}
.syntax-autocomplete--nodes2 .syntax-autocomplete-pill {
    border-radius: 999px;
    background-color: var(--secondary, #262729);
    color: var(--muted-foreground, #b4b4b4);
    font-size: 0.625rem;
    padding: 0.125rem 0.4rem;
}
`;
    document.head.appendChild(style);
}

/*
    Caret coordinate mirror based on textarea-caret-position.
    Copyright (c) 2015 Jonathan Ong me@jongleberry.com, MIT License.
*/
const caretProperties = [
    "direction",
    "boxSizing",
    "width",
    "height",
    "overflowX",
    "overflowY",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "borderStyle",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "fontStyle",
    "fontVariant",
    "fontWeight",
    "fontStretch",
    "fontSize",
    "fontSizeAdjust",
    "lineHeight",
    "fontFamily",
    "textAlign",
    "textTransform",
    "textIndent",
    "textDecoration",
    "letterSpacing",
    "wordSpacing",
    "tabSize",
    "MozTabSize",
];

function getCaretCoordinates(element, position) {
    const div = document.createElement("div");
    div.id = "syntax-highlighting-caret-mirror";
    document.body.appendChild(div);

    const computed = window.getComputedStyle(element);
    const style = div.style;
    style.whiteSpace = "pre-wrap";
    style.wordWrap = "break-word";
    style.position = "absolute";
    style.visibility = "hidden";

    for (const prop of caretProperties) {
        style[prop] = computed[prop];
    }
    style.overflow = "hidden";

    div.textContent = element.value.substring(0, position);

    const span = document.createElement("span");
    span.textContent = element.value.substring(position) || ".";
    div.appendChild(span);

    const coordinates = {
        top:
            span.offsetTop + parseInt(computed.borderTopWidth, 10) || 0,
        left:
            span.offsetLeft + parseInt(computed.borderLeftWidth, 10) || 0,
        height: parseInt(computed.lineHeight, 10) || span.offsetHeight,
    };

    document.body.removeChild(div);
    return coordinates;
}

const suggestionCache = new Map();

async function fetchTagSuggestions(term, limit) {
    const key = `${limit}:${term.toLowerCase()}`;
    if (suggestionCache.has(key)) {
        return suggestionCache.get(key);
    }

    try {
        const params = new URLSearchParams({
            q: term,
            limit: String(limit),
        });
        const response = await fetch(`${API_PREFIX}/tags?${params}`, {
            cache: "no-store",
        });
        if (!response.ok) {
            return [];
        }
        const data = await response.json();
        const tags = Array.isArray(data?.tags) ? data.tags : [];
        if (suggestionCache.size >= 200) {
            suggestionCache.delete(suggestionCache.keys().next().value);
        }
        suggestionCache.set(key, tags);
        return tags;
    } catch (error) {
        console.warn("Tag autocomplete request failed", error);
        return [];
    }
}

export class TagAutocomplete {
    constructor(textarea) {
        this.el = textarea;
        this.dropdown = null;
        this.items = [];
        this.itemElements = [];
        this.selectedIndex = 0;
        this.updateTimer = null;
        this.requestSeq = 0;

        this.boundKeyDown = this.#onKeyDown.bind(this);
        this.boundKeyUp = this.#onKeyUp.bind(this);
        this.boundInput = this.#onInput.bind(this);
        this.boundClick = this.#onClick.bind(this);
        this.boundBlur = this.#onBlur.bind(this);
        this.boundScroll = this.#onScroll.bind(this);
        this.boundViewportChange = this.#onViewportChange.bind(this);

        this.el.addEventListener("keydown", this.boundKeyDown);
        this.el.addEventListener("keyup", this.boundKeyUp);
        this.el.addEventListener("input", this.boundInput);
        this.el.addEventListener("click", this.boundClick);
        this.el.addEventListener("blur", this.boundBlur);
        this.el.addEventListener("scroll", this.boundScroll);
        window.addEventListener("resize", this.boundViewportChange);
        window.addEventListener("scroll", this.boundViewportChange, true);
    }

    destroy() {
        clearTimeout(this.updateTimer);
        this.#hide();
        this.el.removeEventListener("keydown", this.boundKeyDown);
        this.el.removeEventListener("keyup", this.boundKeyUp);
        this.el.removeEventListener("input", this.boundInput);
        this.el.removeEventListener("click", this.boundClick);
        this.el.removeEventListener("blur", this.boundBlur);
        this.el.removeEventListener("scroll", this.boundScroll);
        window.removeEventListener("resize", this.boundViewportChange);
        window.removeEventListener("scroll", this.boundViewportChange, true);
    }

    get isVisible() {
        return !!this.dropdown?.isConnected;
    }

    #getToken() {
        const start = this.el.selectionStart;
        const end = this.el.selectionEnd;
        if (start == null || start !== end) {
            return null;
        }
        const before = this.el.value.substring(0, start);
        const match = before.match(/([^,;"|{}()\n]+)$/);
        if (!match) {
            return null;
        }
        const term = match[1].trimStart().replace(/\s/g, "_");
        if (!term) {
            return null;
        }
        return { term };
    }

    #isSpecialTerm(term) {
        const lower = term.toLowerCase();
        return (
            lower.startsWith("embedding:") ||
            lower.startsWith("<lora:") ||
            lower.startsWith("lora:")
        );
    }

    #getLocalSuggestions(term, limit) {
        const lowerTerm = term.toLowerCase();
        const prefixMatches = [];
        const includesMatches = [];

        const addMatches = (text, hint) => {
            const lower = text.toLowerCase();
            if (lower === lowerTerm) {
                return;
            }
            const pos = lower.indexOf(lowerTerm);
            if (pos === -1) {
                return;
            }
            const entry = {
                text,
                hint,
                pos,
                useReplacer: false,
            };
            if (pos === 0) {
                prefixMatches.push(entry);
            } else {
                includesMatches.push(entry);
            }
        };

        if (Array.isArray(config.validEmbeddings)) {
            for (const embedding of config.validEmbeddings) {
                addMatches(`embedding:${embedding}`, "embedding");
            }
        }
        if (
            config.autocompleteIncludeLoras &&
            Array.isArray(config.validLoras)
        ) {
            for (const lora of config.validLoras) {
                addMatches(`<lora:${lora}:1.0>`, "lora");
            }
        }

        const sortMatches = (matches) =>
            matches.sort(
                (a, b) =>
                    a.text.length - b.text.length ||
                    a.text.localeCompare(b.text),
            );

        return sortMatches(prefixMatches)
            .concat(sortMatches(includesMatches))
            .slice(0, limit);
    }

    #onInput(event) {
        if (event?.isComposing) {
            return;
        }
        this.requestSeq++;
        if (!config.autocompleteEnabled) {
            this.#hide();
            return;
        }
        this.#scheduleUpdate();
    }

    #onKeyDown(event) {
        if (!config.autocompleteEnabled || !this.isVisible) {
            return;
        }
        switch (event.key) {
            case "ArrowUp":
                event.preventDefault();
                this.#moveSelection(-1);
                break;
            case "ArrowDown":
                event.preventDefault();
                this.#moveSelection(1);
                break;
            case "Tab":
                if (config.autocompleteInsertOnTab) {
                    event.preventDefault();
                    this.#insertSelected();
                }
                break;
            case "Enter":
                if (
                    config.autocompleteInsertOnEnter &&
                    !event.shiftKey &&
                    !event.ctrlKey &&
                    !event.metaKey
                ) {
                    event.preventDefault();
                    this.#insertSelected();
                }
                break;
            case "Escape":
                event.preventDefault();
                this.#hide();
                break;
        }
    }

    #onKeyUp(event) {
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
            return;
        }
        this.#onInput();
    }

    #onClick() {
        this.#hide();
    }

    #onBlur() {
        setTimeout(() => {
            if (document.activeElement !== this.el) {
                this.#hide();
            }
        }, 150);
    }

    #onScroll() {
        if (this.isVisible) {
            this.#position();
        }
    }

    #onViewportChange(event) {
        if (this.dropdown?.contains(event.target)) {
            return;
        }
        if (this.isVisible) {
            this.#position();
        }
    }

    #scheduleUpdate(delay = 80) {
        clearTimeout(this.updateTimer);
        this.updateTimer = setTimeout(() => {
            this.updateTimer = null;
            this.#update();
        }, delay);
    }

    async #update() {
        if (!config.autocompleteEnabled) {
            this.#hide();
            return;
        }
        const token = this.#getToken();
        if (!token) {
            this.#hide();
            return;
        }

        const limit = Math.max(
            1,
            Math.min(100, Number(config.autocompleteMaxSuggestions) || 20),
        );
        const seq = ++this.requestSeq;
        const term = token.term;
        const lowerTerm = term.toLowerCase();
        const special = this.#isSpecialTerm(term);
        const local = this.#getLocalSuggestions(term, limit);
        const tags = special
            ? []
            : await fetchTagSuggestions(term, limit);

        if (
            seq !== this.requestSeq ||
            !config.autocompleteEnabled ||
            document.activeElement !== this.el
        ) {
            return;
        }
        const currentToken = this.#getToken();
        if (!currentToken || currentToken.term.toLowerCase() !== lowerTerm) {
            return;
        }

        const items = [];
        const seen = new Set();
        const groups = special ? [local, tags] : [tags, local];
        for (const group of groups) {
            for (const entry of group) {
                if (!entry?.text) {
                    continue;
                }
                const key = entry.text.toLowerCase();
                if (seen.has(key)) {
                    continue;
                }
                seen.add(key);
                items.push(entry);
                if (items.length >= limit) {
                    break;
                }
            }
            if (items.length >= limit) {
                break;
            }
        }

        this.#render(items, term);
    }

    #render(items, term) {
        if (!items.length) {
            this.#hide();
            return;
        }

        const previousText = this.items[this.selectedIndex]?.text;
        this.items = items;
        const selectedIndex = Math.max(
            0,
            items.findIndex((item) => item.text === previousText),
        );
        this.selectedIndex = selectedIndex;
        this.itemElements = [];

        if (!this.dropdown) {
            this.dropdown = document.createElement("div");
            this.dropdown.addEventListener("mousedown", (event) => {
                if (event.target.closest(".syntax-autocomplete-item")) {
                    event.preventDefault();
                }
            });
        }
        const mode = this.el.closest(".lg-node-widgets")
            ? "nodes2"
            : "legacy";
        this.dropdown.className = `syntax-autocomplete syntax-autocomplete--${mode}`;

        const lowerTerm = term.toLowerCase();
        const elements = items.map((item, index) => {
            const lowerText = item.text.toLowerCase();
            const pos = lowerText.indexOf(lowerTerm);
            const textPart = document.createElement("span");
            textPart.className = "syntax-autocomplete-text";
            const parts = [textPart];
            const addSpan = (text, className) => {
                if (!text) return;
                const span = document.createElement("span");
                if (className) span.className = className;
                span.textContent = text;
                textPart.appendChild(span);
            };

            if (pos === -1) {
                addSpan(item.text);
            } else {
                addSpan(item.text.substring(0, pos));
                addSpan(
                    item.text.substring(pos, pos + term.length),
                    "syntax-autocomplete-highlight",
                );
                addSpan(item.text.substring(pos + term.length));
            }

            if (item.hint) {
                const pill = document.createElement("span");
                pill.className = "syntax-autocomplete-pill";
                pill.textContent = item.hint;
                parts.push(pill);
            }
            if (item.priority) {
                const pill = document.createElement("span");
                pill.className = "syntax-autocomplete-pill";
                pill.textContent = Number(item.priority).toLocaleString();
                parts.push(pill);
            }

            const element = document.createElement("div");
            element.className = "syntax-autocomplete-item";
            element.append(...parts);
            element.addEventListener("click", () => {
                this.#insert(item);
            });
            this.itemElements.push(element);
            return element;
        });

        this.dropdown.replaceChildren(...elements);
        if (!this.dropdown.isConnected) {
            document.body.appendChild(this.dropdown);
        }
        this.#setSelected(selectedIndex);
        this.#position();
    }

    #setSelected(index) {
        if (!this.itemElements.length) return;
        const nextIndex =
            (index + this.itemElements.length) % this.itemElements.length;
        this.itemElements[this.selectedIndex]?.classList.remove(
            "syntax-autocomplete-item--selected",
        );
        this.selectedIndex = nextIndex;
        const selected = this.itemElements[nextIndex];
        selected.classList.add("syntax-autocomplete-item--selected");
        if (selected.offsetTop < this.dropdown.scrollTop) {
            this.dropdown.scrollTop = selected.offsetTop;
        } else if (
            selected.offsetTop + selected.offsetHeight >
            this.dropdown.scrollTop + this.dropdown.clientHeight
        ) {
            this.dropdown.scrollTop =
                selected.offsetTop +
                selected.offsetHeight -
                this.dropdown.clientHeight;
        }
    }

    #moveSelection(delta) {
        if (!this.itemElements.length) return;
        this.#setSelected(this.selectedIndex + delta);
    }

    #insertSelected() {
        const item = this.items[this.selectedIndex];
        if (item) {
            this.#insert(item);
        }
    }

    #insert(item) {
        const token = this.#getToken();
        if (!token) {
            this.#hide();
            return;
        }

        let value = item.value ?? item.text;
        if (
            config.autocompleteReplaceUnderscores &&
            item.useReplacer !== false
        ) {
            value = value.replaceAll("_", " ");
        }
        value = value.replace(/\(/g, "\\(").replace(/\)/g, "\\)");

        const selectionStart = this.el.selectionStart;
        const selectionEnd = this.el.selectionEnd;
        const afterCursor = this.el.value.substring(selectionEnd);
        const addComma =
            config.autocompleteAutoComma &&
            !afterCursor.trimStart().startsWith(",");
        const insertText = value + (addComma ? ", " : "");

        const replaceStart = selectionStart - token.term.length;
        this.el.focus();
        this.el.setSelectionRange(replaceStart, selectionEnd);

        let inserted = false;
        try {
            inserted = document.execCommand("insertText", false, insertText);
        } catch (error) {
            inserted = false;
        }
        if (!inserted) {
            this.el.setRangeText(
                insertText,
                replaceStart,
                selectionEnd,
                "end",
            );
            this.el.dispatchEvent(new Event("input", { bubbles: true }));
        }

        const cursor = replaceStart + insertText.length;
        this.el.setSelectionRange(cursor, cursor);
        this.#hide();
    }

    #position() {
        if (!this.dropdown || !this.isVisible) {
            return;
        }
        const rect = this.el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
            this.#hide();
            return;
        }

        const scaleX = this.el.offsetWidth
            ? rect.width / this.el.offsetWidth
            : 1;
        const scaleY = this.el.offsetHeight
            ? rect.height / this.el.offsetHeight
            : 1;
        const position = this.el.selectionEnd ?? this.el.value.length;
        const caret = getCaretCoordinates(this.el, position);
        const caretLeft =
            rect.left + (caret.left - this.el.scrollLeft) * scaleX;
        const caretTop =
            rect.top + (caret.top - this.el.scrollTop) * scaleY;
        const lineHeight = caret.height * scaleY;
        const caretBottom = caretTop + lineHeight;

        this.dropdown.style.left = "0px";
        this.dropdown.style.top = "0px";
        this.dropdown.style.maxHeight = "";
        const dropdownWidth = this.dropdown.offsetWidth;
        let left = caretLeft;
        if (left + dropdownWidth > window.innerWidth - 4) {
            left = Math.max(4, window.innerWidth - dropdownWidth - 4);
        }

        let top = caretBottom + 2;
        const spaceBelow = window.innerHeight - top - 8;
        if (spaceBelow < 100 && caretTop > window.innerHeight - caretTop) {
            const maxAbove = Math.max(80, caretTop - 8);
            const dropdownHeight = Math.min(
                this.dropdown.scrollHeight,
                maxAbove,
            );
            top = Math.max(4, caretTop - dropdownHeight - 2);
            this.dropdown.style.maxHeight = `${maxAbove}px`;
        } else {
            this.dropdown.style.maxHeight = `${Math.max(80, spaceBelow)}px`;
        }

        this.dropdown.style.left = `${Math.max(4, left)}px`;
        this.dropdown.style.top = `${top}px`;
    }

    #hide() {
        this.items = [];
        this.itemElements = [];
        this.selectedIndex = 0;
        this.dropdown?.remove();
    }
}

export function attachTagAutocomplete(textarea) {
    const autocomplete = new TagAutocomplete(textarea);
    return () => autocomplete.destroy();
}
