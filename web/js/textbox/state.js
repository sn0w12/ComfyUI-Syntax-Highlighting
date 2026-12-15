import { hexToRgb } from "../util.js";
import { settingsHelper, API_PREFIX } from "../settings.js";

function parseColor(color) {
    return color.charAt(0) === "#" ? hexToRgb(color) : color;
}

export class TextHighlightConfig {
    validLoras = null;
    validEmbeddings = null;
    colors = null;
    wildcardColor = null;
    wildcardHighlight = true;
    commentColor = null;
    commentHighlight = true;
    highlightType = "nesting";
    errorColor = "var(--error-text)";
    autocompleteEnabled = false;
    autocompleteMaxSuggestions = 20;
    autocompleteAutoComma = true;
    autocompleteReplaceUnderscores = false;
    autocompleteInsertOnTab = true;
    autocompleteInsertOnEnter = true;
    autocompleteIncludeLoras = false;

    async init() {
        const [loras, embeddings] = await Promise.all([
            this.#fetchValidList("loras"),
            this.#fetchValidList("embeddings"),
        ]);
        this.validLoras = loras;
        this.validEmbeddings = embeddings;
        await this.#updateTextColors();
    }

    async #fetchValidList(type) {
        return await settingsHelper.fetchApi(`${API_PREFIX}/${type}`, {
            method: "GET",
        });
    }

    async #updateTextColors() {
        const [
            customTextboxColors,
            rawWildcardColor,
            wildcardHighlight,
            rawCommentColor,
            commentHighlight,
            autocompleteEnabled,
            autocompleteMaxSuggestions,
            autocompleteAutoComma,
            autocompleteReplaceUnderscores,
            autocompleteInsertOnTab,
            autocompleteInsertOnEnter,
            autocompleteIncludeLoras,
        ] = await Promise.all([
            settingsHelper.getSetting("Textbox Colors"),
            settingsHelper.getSetting("Wildcard Color"),
            settingsHelper.getSetting("Wildcard Highlighting"),
            settingsHelper.getSetting("Comment Color"),
            settingsHelper.getSetting("Comment Highlighting"),
            settingsHelper.getSetting("Tag Autocomplete"),
            settingsHelper.getSetting("Tag Autocomplete Max Suggestions"),
            settingsHelper.getSetting("Tag Autocomplete Auto Comma"),
            settingsHelper.getSetting("Tag Autocomplete Replace Underscores"),
            settingsHelper.getSetting("Tag Autocomplete Insert On Tab"),
            settingsHelper.getSetting("Tag Autocomplete Insert On Enter"),
            settingsHelper.getSetting("Tag Autocomplete Include LoRAs"),
        ]);
        this.autocompleteEnabled = autocompleteEnabled;
        this.autocompleteMaxSuggestions = autocompleteMaxSuggestions;
        this.autocompleteAutoComma = autocompleteAutoComma;
        this.autocompleteReplaceUnderscores = autocompleteReplaceUnderscores;
        this.autocompleteInsertOnTab = autocompleteInsertOnTab;
        this.autocompleteInsertOnEnter = autocompleteInsertOnEnter;
        this.autocompleteIncludeLoras = autocompleteIncludeLoras;
        this.highlightType = await settingsHelper.getSetting(
            "Textbox Highlight Type",
        );
        this.colors = customTextboxColors
            .split("\n")
            .map((color) => parseColor(color));
            
        this.wildcardColor = parseColor(rawWildcardColor);
        this.wildcardHighlight = wildcardHighlight;

        this.commentColor = parseColor(rawCommentColor);
        this.commentHighlight = commentHighlight;
    }
}

export const config = new TextHighlightConfig();
