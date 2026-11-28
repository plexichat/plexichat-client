// DOM construction helpers used by every ribbon tab.

import { FONTS, PARAGRAPH_STYLES } from '../styles.js';

export function createElement(tag, attrs, children) {
    var el = document.createElement(tag);
    if (attrs) {
        Object.keys(attrs).forEach(function (key) {
            if (key === "className") {
                el.className = attrs[key];
            } else if (key === "dataset") {
                Object.keys(attrs.dataset).forEach(function (dk) {
                    el.dataset[dk] = attrs.dataset[dk];
                });
            } else if (key.startsWith("data-")) {
                el.setAttribute(key, attrs[key]);
            } else if (key === "style" && typeof attrs[key] === "object") {
                Object.assign(el.style, attrs[key]);
            } else if (key === "innerHTML") {
                el.innerHTML = attrs[key];
            } else {
                el.setAttribute(key, attrs[key]);
            }
        });
    }
    if (children) {
        children.forEach(function (child) {
            if (typeof child === "string") {
                el.appendChild(document.createTextNode(child));
            } else if (child instanceof Node) {
                el.appendChild(child);
            }
        });
    }
    return el;
}

export function getGroup(label, children) {
    var group = createElement("div", { className: "ribbon-group" });
    var labelEl = createElement("div", { className: "ribbon-group-label" }, [document.createTextNode(label)]);
    var content = createElement("div", { className: "ribbon-group-content" }, children);
    group.appendChild(labelEl);
    group.appendChild(content);
    return group;
}

export function buildFontPicker() {
    var select = createElement("select", {
        className: "ribbon-select ribbon-font-select",
        dataset: { action: "font" },
        title: "Font",
        "aria-label": "Font",
    });
    FONTS.forEach(function (f) {
        var opt = document.createElement("option");
        opt.value = f.family;
        opt.textContent = f.family;
        select.appendChild(opt);
    });
    return select;
}

export function buildFontSizePicker() {
    var sizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32, 36, 42, 48, 54, 60, 72];
    var select = createElement("select", {
        className: "ribbon-select ribbon-size-select",
        dataset: { action: "fontsize" },
        title: "Size",
    });
    sizes.forEach(function (s) {
        var opt = document.createElement("option");
        opt.value = String(s);
        opt.textContent = String(s);
        select.appendChild(opt);
    });
    return select;
}

export function buildStylePicker() {
    var select = createElement("select", {
        className: "ribbon-select",
        dataset: { action: "style" },
        title: "Paragraph Style",
    });
    PARAGRAPH_STYLES.forEach(function (style) {
        var opt = document.createElement("option");
        opt.value = style.id;
        opt.textContent = style.label;
        select.appendChild(opt);
    });
    return select;
}

export function buildFormattingButtons() {
    var buttons = [
        { action: "bold", icon: "ph-text-bolder", title: "Bold" },
        { action: "italic", icon: "ph-text-italic", title: "Italic" },
        { action: "underline", icon: "ph-text-underline", title: "Underline" },
        { action: "strikethrough", icon: "ph-text-strikethrough", title: "Strikethrough" },
        { action: "superscript", icon: "ph-superscript", title: "Superscript" },
        { action: "subscript", icon: "ph-subscript", title: "Subscript" },
    ];
    return buttons.map(function (btn) {
        return createElement("button", {
            className: "ribbon-btn ribbon-btn-icon",
            dataset: { action: btn.action },
            title: btn.title,
            innerHTML: '<i class="ph ' + btn.icon + '"></i>',
        });
    });
}
