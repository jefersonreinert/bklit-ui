"use client";

import {
  type ChangeEvent,
  Children,
  type CSSProperties,
  Fragment,
  isValidElement,
  type ReactNode,
} from "react";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

/** base-ui keeps `null` for "nothing chosen": an empty option gets its own key. */
const EMPTY = "__empty__";
const toKey = (v: string) => (v === "" ? EMPTY : v);
const fromKey = (v: string) => (v === EMPTY ? "" : v);

interface Opt {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  group?: ReactNode;
}

interface ElementProps {
  children?: ReactNode;
  value?: string | number;
  label?: ReactNode;
  disabled?: boolean;
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join("");
  }
  if (isValidElement<ElementProps>(node)) {
    return textOf(node.props.children);
  }
  return "";
}

/** Reads <option>/<optgroup> children written for a native <select>. */
function collect(children: ReactNode, group?: ReactNode, out: Opt[] = []) {
  Children.forEach(children, (child) => {
    if (!isValidElement<ElementProps>(child)) {
      return;
    }
    const { props } = child;
    if (child.type === Fragment) {
      collect(props.children, group, out);
    } else if (child.type === "optgroup") {
      collect(props.children, props.label, out);
    } else if (child.type === "option") {
      out.push({
        value: String(props.value ?? textOf(props.children)),
        label: props.children,
        disabled: props.disabled,
        group,
      });
    }
  });
  return out;
}

export interface SelectFieldProps {
  value?: string | number;
  defaultValue?: string | number;
  /** Same shape as a native select's change event: `e.target.value`. */
  onChange?: (e: ChangeEvent<HTMLSelectElement>) => void;
  onValueChange?: (value: string) => void;
  children?: ReactNode;
  className?: string;
  contentClassName?: string;
  placeholder?: ReactNode;
  size?: "sm" | "default";
  id?: string;
  name?: string;
  title?: string;
  disabled?: boolean;
  required?: boolean;
  style?: CSSProperties;
  "aria-label"?: string;
}

/**
 * The app's single-choice dropdown (shadcn Select on base-ui). Takes the same
 * <option>/<optgroup> children and onChange as a native <select>.
 */
export function SelectField({
  value,
  defaultValue,
  onChange,
  onValueChange,
  children,
  className,
  contentClassName,
  placeholder,
  size,
  id,
  name,
  title,
  disabled,
  required,
  style,
  "aria-label": ariaLabel,
}: SelectFieldProps) {
  const options = collect(children);
  const items = options.map((o) => ({ value: toKey(o.value), label: o.label }));
  const change = (next: string | null) => {
    const v = fromKey(next ?? "");
    onValueChange?.(v);
    if (onChange) {
      const target = { value: v, name } as HTMLSelectElement;
      onChange({
        target,
        currentTarget: target,
      } as ChangeEvent<HTMLSelectElement>);
    }
  };
  const groups: { label?: ReactNode; options: Opt[] }[] = [];
  for (const o of options) {
    const last = groups.at(-1);
    if (last && last.label === o.group) {
      last.options.push(o);
    } else {
      groups.push({ label: o.group, options: [o] });
    }
  }

  return (
    <Select
      defaultValue={
        defaultValue === undefined ? undefined : toKey(String(defaultValue))
      }
      disabled={disabled}
      items={items}
      name={name}
      onValueChange={(v) => change(v as string | null)}
      required={required}
      value={value === undefined ? undefined : toKey(String(value))}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn("min-w-0 max-w-full", className)}
        id={id}
        size={size}
        style={style}
        title={title}
      >
        <SelectValue className="truncate" placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent
        alignItemWithTrigger={false}
        className={cn("max-h-80 min-w-44", contentClassName)}
      >
        {groups.map((g) =>
          g.label === undefined ? (
            g.options.map((o) => (
              <SelectItem
                disabled={o.disabled}
                key={o.value}
                value={toKey(o.value)}
              >
                {o.label}
              </SelectItem>
            ))
          ) : (
            <SelectGroup key={`g-${g.options[0]?.value ?? ""}`}>
              <SelectLabel>{g.label}</SelectLabel>
              {g.options.map((o) => (
                <SelectItem
                  disabled={o.disabled}
                  key={o.value}
                  value={toKey(o.value)}
                >
                  {o.label}
                </SelectItem>
              ))}
            </SelectGroup>
          )
        )}
      </SelectContent>
    </Select>
  );
}

export interface MultiSelectProps {
  value: string[];
  onValueChange: (value: string[]) => void;
  options: { value: string; label: ReactNode }[];
  placeholder?: ReactNode;
  className?: string;
  size?: "sm" | "default";
  disabled?: boolean;
  "aria-label"?: string;
}

/** Several choices in one dropdown (shadcn Select, `multiple`). */
export function MultiSelect({
  value,
  onValueChange,
  options,
  placeholder = "Selecionar…",
  className,
  size,
  disabled,
  "aria-label": ariaLabel,
}: MultiSelectProps) {
  const labels = new Map(options.map((o) => [o.value, o.label]));
  return (
    <Select
      disabled={disabled}
      items={options}
      multiple
      onValueChange={(v) => onValueChange((v as string[] | null) ?? [])}
      value={value}
    >
      <SelectTrigger
        aria-label={ariaLabel}
        className={cn("w-full min-w-0", className)}
        size={size}
      >
        <SelectValue className="truncate">
          {(v: string[]) => {
            if (!v?.length) {
              return (
                <span className="text-muted-foreground">{placeholder}</span>
              );
            }
            const head = v[0] ?? "";
            const first = labels.get(head) ?? head;
            return v.length === 1 ? first : `${textOf(first)} +${v.length - 1}`;
          }}
        </SelectValue>
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} className="max-h-80 min-w-44">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
