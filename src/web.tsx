import {
  Button,
  CopyButton,
  Field,
  InlineCode,
  Input,
  Notice,
  Stack,
  Switch,
  Table,
  Text,
} from "@earendil-works/elanor-react";
import type { Context, Problem } from "@earendil-works/pi-roam/v1";
import {
  ErrorLine,
  type Result,
  RowHeading,
  useAction,
  useMe,
  useMessageText,
  ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useState } from "react";

/** Returns `true` when the viewer is a signed-in machine owner and the surface is writable. */
export function useIsOwner(readOnly: boolean): boolean {
  const me = useMe();
  return !readOnly && me?.kind === "person" && me.owner;
}

/** Manages an overlaid local settings draft and saved notice without clobbering clean reactive state. */
export function useSettingsDraft<TSettings, TDraft extends object>(
  settings: TSettings,
  toDraft: (settings: TSettings) => TDraft,
) {
  const [draft, setDraft] = useState<TDraft>();
  const [saved, setSaved] = useState(false);

  const shown = draft ?? toDraft(settings);
  const updateDraft = (patch: Partial<TDraft>) => {
    setSaved(false);
    setDraft({ ...shown, ...patch });
  };
  const replaceDraft = (next: TDraft) => {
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

/** Return shape of `useSafeAction`. */
export interface SafeAction {
  readonly pending: boolean;
  readonly error: string | undefined;
  readonly run: <T>(call: (context: Context) => T | Promise<T>) => Promise<Result<T>>;
  readonly invoke: <T>(
    fn: (context: Context) => T | Promise<T>,
    onDone?: (value: T) => void,
  ) => void;
}

/** Wraps `useAction` with an `invoke` helper that catches promise rejections safely for UI handlers. */
export function useSafeAction(owner: Parameters<typeof useAction>[0]): SafeAction {
  const action = useAction(owner);
  const invoke = <T,>(
    fn: (context: Context) => T | Promise<T>,
    onDone?: (value: T) => void,
  ): void => {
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
export function SwitchRow({
  label,
  checked,
  disabled,
  onCheckedChange,
  gap = "xSmall",
}: {
  readonly label: string;
  readonly checked: boolean;
  readonly disabled?: boolean;
  readonly onCheckedChange: (checked: boolean) => void;
  readonly gap?: "xSmall" | "small";
}) {
  return (
    <Stack align="center" direction="row" gap={gap}>
      <Switch.Root
        aria-label={label}
        checked={checked}
        disabled={disabled}
        onCheckedChange={onCheckedChange}
      >
        <Switch.Thumb />
      </Switch.Root>
      <Text>{label}</Text>
    </Stack>
  );
}

/** Write-only vault secret password field with status placeholder and Clear button. */
export function VaultSecretField({
  label,
  value,
  hasStored,
  cleared,
  disabled,
  storedLabel,
  notSetLabel,
  clearLabel,
  description,
  onChange,
  onClear,
}: {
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
}) {
  const placeholder = hasStored && !cleared ? storedLabel : notSetLabel;
  return (
    <Stack align="end" direction="row" gap="xSmall">
      <Field.Root>
        <Field.Label>{label}</Field.Label>
        <Input
          disabled={disabled}
          onValueChange={onChange}
          placeholder={placeholder}
          type="password"
          value={value}
        />
        {description === undefined ? null : <Field.Description>{description}</Field.Description>}
      </Field.Root>
      {hasStored && !cleared ? (
        <Button disabled={disabled} hierarchy="tertiary" onClick={onClear}>
          {clearLabel}
        </Button>
      ) : null}
    </Stack>
  );
}

/** Renders a structured Pi Roam `Problem` via `useMessageText()` with optional expandable details. */
export function ProblemBanner({
  problem,
  variant = "inline",
  detailsLabel = "Details",
}: {
  readonly problem: Problem | null;
  readonly variant?: "notice" | "inline";
  readonly detailsLabel?: string;
}) {
  const text = useMessageText();
  if (problem === null) {
    return null;
  }
  const rendered = text(problem.message);
  return (
    <Stack align="stretch" gap="xSmall">
      {variant === "notice" ? (
        <Notice.Root live={false} semantic="warning">
          <Notice.Icon />
          <Notice.Title>{rendered}</Notice.Title>
        </Notice.Root>
      ) : (
        <ErrorLine text={rendered} />
      )}
      {problem.details.length > 0 ? (
        <details>
          <summary>{detailsLabel}</summary>
          <pre>{problem.details}</pre>
        </details>
      ) : null}
    </Stack>
  );
}

/** Heading + empty-state text or Elanor `Table` section composition. */
export function SectionTable({
  heading,
  isEmpty,
  emptyText,
  children,
}: {
  readonly heading: string;
  readonly isEmpty: boolean;
  readonly emptyText: string;
  readonly children: ReactNode;
}) {
  return (
    <Stack align="stretch" gap="xSmall">
      <RowHeading>{heading}</RowHeading>
      {isEmpty ? (
        <Text>{emptyText}</Text>
      ) : (
        <Table.Container>
          <Table.Root>{children}</Table.Root>
        </Table.Container>
      )}
    </Stack>
  );
}

/** `ValueRow` showing an `InlineCode` value paired with a `CopyButton`. */
export function CopyableValueRow({
  label,
  value,
  copyLabel,
  copiedLabel,
}: {
  readonly label: string;
  readonly value: string;
  readonly copyLabel: string;
  readonly copiedLabel: string;
}) {
  return (
    <ValueRow
      control={<CopyButton aria-label={copyLabel} copiedLabel={copiedLabel} value={value} />}
      description={<InlineCode variant="plain">{value}</InlineCode>}
      label={label}
    />
  );
}
