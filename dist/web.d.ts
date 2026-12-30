import type { Context, Problem } from "@earendil-works/pi-roam/v1";
import { type Result, useAction } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode } from "react";
/** Returns `true` when the viewer is a signed-in machine owner and the surface is writable. */
export declare function useIsOwner(readOnly: boolean): boolean;
/** Manages an overlaid local settings draft and saved notice without clobbering clean reactive state. */
export declare function useSettingsDraft<TSettings, TDraft extends object>(settings: TSettings, toDraft: (settings: TSettings) => TDraft): {
    draft: TDraft | undefined;
    shown: TDraft;
    isDirty: boolean;
    saved: boolean;
    updateDraft: (patch: Partial<TDraft>) => void;
    replaceDraft: (next: TDraft) => void;
    markSaved: () => void;
    clearSaved: () => void;
};
/** Return shape of `useSafeAction`. */
export interface SafeAction {
    readonly pending: boolean;
    readonly error: string | undefined;
    readonly run: <T>(call: (context: Context) => T | Promise<T>) => Promise<Result<T>>;
    readonly invoke: <T>(fn: (context: Context) => T | Promise<T>, onDone?: (value: T) => void) => void;
}
/** Wraps `useAction` with an `invoke` helper that catches promise rejections safely for UI handlers. */
export declare function useSafeAction(owner: Parameters<typeof useAction>[0]): SafeAction;
/** Labeled horizontal toggle switch row built on Elanor `Switch`. */
export declare function SwitchRow({ label, checked, disabled, onCheckedChange, gap, }: {
    readonly label: string;
    readonly checked: boolean;
    readonly disabled?: boolean;
    readonly onCheckedChange: (checked: boolean) => void;
    readonly gap?: "xSmall" | "small";
}): import("react/jsx-runtime").JSX.Element;
/** Write-only vault secret password field with status placeholder and Clear button. */
export declare function VaultSecretField({ label, value, hasStored, cleared, disabled, storedLabel, notSetLabel, clearLabel, description, onChange, onClear, }: {
    readonly label: string;
    readonly value: string;
    readonly hasStored: boolean;
    readonly cleared: boolean;
    readonly disabled?: boolean;
    readonly storedLabel: string;
    readonly notSetLabel: string;
    readonly clearLabel: string;
    readonly description?: string;
    readonly onChange: (value: string) => void;
    readonly onClear: () => void;
}): import("react/jsx-runtime").JSX.Element;
/** Renders a structured Pi Roam `Problem` via `useMessageText()` with optional expandable details. */
export declare function ProblemBanner({ problem, variant, detailsLabel, }: {
    readonly problem: Problem | null;
    readonly variant?: "notice" | "inline";
    readonly detailsLabel?: string;
}): import("react/jsx-runtime").JSX.Element | null;
/** Heading + empty-state text or Elanor `Table` section composition. */
export declare function SectionTable({ heading, isEmpty, emptyText, children, }: {
    readonly heading: string;
    readonly isEmpty: boolean;
    readonly emptyText: string;
    readonly children: ReactNode;
}): import("react/jsx-runtime").JSX.Element;
/** `ValueRow` showing an `InlineCode` value paired with a `CopyButton`. */
export declare function CopyableValueRow({ label, value, copyLabel, copiedLabel, }: {
    readonly label: string;
    readonly value: string;
    readonly copyLabel: string;
    readonly copiedLabel: string;
}): import("react/jsx-runtime").JSX.Element;
