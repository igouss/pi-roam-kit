import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { Button, CopyButton, Field, InlineCode, Input, Notice, Stack, Switch, Table, Text, } from "@earendil-works/elanor-react";
import { ErrorLine, RowHeading, useAction, useMe, useMessageText, ValueRow, } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
/** Returns `true` when the viewer is a signed-in machine owner and the surface is writable. */
export function useIsOwner(readOnly) {
    const me = useMe();
    return !readOnly && me?.kind === "person" && me.owner;
}
/** Manages an overlaid local settings draft and saved notice without clobbering clean reactive state. */
export function useSettingsDraft(settings, toDraft) {
    const [draft, setDraft] = useState();
    const [saved, setSaved] = useState(false);
    const shown = draft ?? toDraft(settings);
    const updateDraft = (patch) => {
        setSaved(false);
        setDraft({ ...shown, ...patch });
    };
    const replaceDraft = (next) => {
        setSaved(false);
        setDraft(next);
    };
    const markSaved = () => {
        setDraft(undefined);
        setSaved(true);
    };
    const clearSaved = () => {
        setSaved(false);
    };
    return {
        draft,
        shown,
        isDirty: draft !== undefined,
        saved,
        updateDraft,
        replaceDraft,
        markSaved,
        clearSaved,
    };
}
/** Wraps `useAction` with an `invoke` helper that catches promise rejections safely for UI handlers. */
export function useSafeAction(owner) {
    const action = useAction(owner);
    const invoke = (fn, onDone) => {
        action
            .run(fn)
            .then((result) => {
            if (result.kind === "done" && onDone !== undefined) {
                onDone(result.value);
            }
        })
            .catch(() => undefined);
    };
    return {
        pending: action.pending,
        error: action.error,
        run: action.run,
        invoke,
    };
}
/** Labeled horizontal toggle switch row built on Elanor `Switch`. */
export function SwitchRow({ label, checked, disabled, onCheckedChange, gap = "xSmall", }) {
    return (_jsxs(Stack, { align: "center", direction: "row", gap: gap, children: [_jsx(Switch.Root, { "aria-label": label, checked: checked, disabled: disabled, onCheckedChange: onCheckedChange, children: _jsx(Switch.Thumb, {}) }), _jsx(Text, { children: label })] }));
}
/** Write-only vault secret password field with status placeholder and Clear button. */
export function VaultSecretField({ label, value, hasStored, cleared, disabled, storedLabel, notSetLabel, clearLabel, description, onChange, onClear, }) {
    const placeholder = hasStored && !cleared ? storedLabel : notSetLabel;
    return (_jsxs(Stack, { align: "end", direction: "row", gap: "xSmall", children: [_jsxs(Field.Root, { children: [_jsx(Field.Label, { children: label }), _jsx(Input, { disabled: disabled, onValueChange: onChange, placeholder: placeholder, type: "password", value: value }), description === undefined ? null : _jsx(Field.Description, { children: description })] }), hasStored && !cleared ? (_jsx(Button, { disabled: disabled, hierarchy: "tertiary", onClick: onClear, children: clearLabel })) : null] }));
}
/** Renders a structured Pi Roam `Problem` via `useMessageText()` with optional expandable details. */
export function ProblemBanner({ problem, variant = "inline", detailsLabel = "Details", }) {
    const text = useMessageText();
    if (problem === null) {
        return null;
    }
    const rendered = text(problem.message);
    return (_jsxs(Stack, { align: "stretch", gap: "xSmall", children: [variant === "notice" ? (_jsxs(Notice.Root, { live: false, semantic: "warning", children: [_jsx(Notice.Icon, {}), _jsx(Notice.Title, { children: rendered })] })) : (_jsx(ErrorLine, { text: rendered })), problem.details.length > 0 ? (_jsxs("details", { children: [_jsx("summary", { children: detailsLabel }), _jsx("pre", { children: problem.details })] })) : null] }));
}
/** Heading + empty-state text or Elanor `Table` section composition. */
export function SectionTable({ heading, isEmpty, emptyText, children, }) {
    return (_jsxs(Stack, { align: "stretch", gap: "xSmall", children: [_jsx(RowHeading, { children: heading }), isEmpty ? (_jsx(Text, { children: emptyText })) : (_jsx(Table.Container, { children: _jsx(Table.Root, { children: children }) }))] }));
}
/** `ValueRow` showing an `InlineCode` value paired with a `CopyButton`. */
export function CopyableValueRow({ label, value, copyLabel, copiedLabel, }) {
    return (_jsx(ValueRow, { control: _jsx(CopyButton, { "aria-label": copyLabel, copiedLabel: copiedLabel, value: value }), description: _jsx(InlineCode, { variant: "plain", children: value }), label: label }));
}
