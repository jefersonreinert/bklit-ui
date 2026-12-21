"use client";

import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { type ChangeEvent, type ReactNode, useState } from "react";
import type { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Icon } from "@/lib/icons";
import { cn } from "@/lib/utils";

/*
 * Date, month, time and period pickers built on the shadcn Calendar.
 * They speak the same strings as the native inputs they replace:
 * date "YYYY-MM-DD", month "YYYY-MM", time "HH:mm", and onChange(e) gives
 * e.target.value, so screens keep their logic.
 */

type InputChange = (e: ChangeEvent<HTMLInputElement>) => void;

interface BaseProps {
  value?: string;
  onChange?: InputChange;
  onValueChange?: (value: string) => void;
  className?: string;
  id?: string;
  name?: string;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
  autoFocus?: boolean;
}

function emit(props: BaseProps, value: string) {
  props.onValueChange?.(value);
  if (props.onChange) {
    const target = { value, name: props.name } as HTMLInputElement;
    props.onChange({
      target,
      currentTarget: target,
    } as ChangeEvent<HTMLInputElement>);
  }
}

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})/;
const MONTH_RE = /^(\d{4})-(\d{2})/;
const TIME_RE = /^(\d{1,2}):(\d{2})/;

const pad = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD" → local Date (no time zone shift). */
export function parseDay(value?: string): Date | undefined {
  const m = value?.match(DAY_RE);
  if (!m) {
    return;
  }
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export const toDay = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

const TRIGGER =
  "h-9 w-full min-w-0 justify-start gap-2 rounded-md border-input bg-transparent px-2.5 font-normal shadow-xs dark:bg-input/30";

function Trigger({
  props,
  icon,
  label,
}: {
  props: BaseProps;
  icon: "IconCalendar1" | "IconClock";
  label: ReactNode;
}) {
  return (
    <PopoverTrigger
      disabled={props.disabled}
      render={
        <Button
          aria-label={props["aria-label"]}
          autoFocus={props.autoFocus}
          className={cn(TRIGGER, props.className)}
          id={props.id}
          variant="outline"
        />
      }
    >
      <Icon className="size-4 shrink-0 text-muted-foreground" name={icon} />
      {label ? (
        <span className="truncate">{label}</span>
      ) : (
        <span className="truncate text-muted-foreground">
          {props.placeholder ?? "Selecionar"}
        </span>
      )}
    </PopoverTrigger>
  );
}

const yearsAround = (min?: Date, max?: Date) => ({
  startMonth: min ?? new Date(new Date().getFullYear() - 90, 0),
  endMonth: max ?? new Date(new Date().getFullYear() + 10, 11),
});

export interface DateInputProps extends BaseProps {
  min?: string;
  max?: string;
}

/** One day, picked on the calendar. */
export function DateInput(props: DateInputProps) {
  const [open, setOpen] = useState(false);
  const selected = parseDay(props.value);
  const min = parseDay(props.min);
  const max = parseDay(props.max);
  const disabled = [
    ...(min ? [{ before: min }] : []),
    ...(max ? [{ after: max }] : []),
  ];
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <Trigger
        icon="IconCalendar1"
        label={selected ? format(selected, "dd/MM/yyyy") : null}
        props={props}
      />
      <PopoverContent align="start" className="w-auto bg-background p-0">
        <Calendar
          autoFocus
          captionLayout="dropdown"
          defaultMonth={selected}
          disabled={disabled}
          locale={ptBR}
          mode="single"
          onSelect={(d) => {
            emit(props, d ? toDay(d) : "");
            setOpen(false);
          }}
          selected={selected}
          {...yearsAround(min, max)}
        />
        {selected ? (
          <div className="flex justify-between border-t p-2">
            <Button
              onClick={() => {
                emit(props, "");
                setOpen(false);
              }}
              size="sm"
              variant="ghost"
            >
              Limpar
            </Button>
            <Button
              onClick={() => {
                emit(props, toDay(new Date()));
                setOpen(false);
              }}
              size="sm"
              variant="ghost"
            >
              Hoje
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  format(new Date(2024, i, 1), "MMM", { locale: ptBR })
);

/** A month of a year ("YYYY-MM"). */
export function MonthInput(props: BaseProps) {
  const [open, setOpen] = useState(false);
  const m = props.value?.match(MONTH_RE);
  const year = m ? Number(m[1]) : undefined;
  const month = m ? Number(m[2]) - 1 : undefined;
  const [shown, setShown] = useState(year ?? new Date().getFullYear());
  const label =
    year === undefined || month === undefined
      ? null
      : format(new Date(year, month, 1), "MMMM 'de' yyyy", { locale: ptBR });
  return (
    <Popover
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setShown(year ?? new Date().getFullYear());
        }
      }}
      open={open}
    >
      <Trigger icon="IconCalendar1" label={label} props={props} />
      <PopoverContent align="start" className="w-64 bg-background p-2">
        <div className="flex items-center justify-between pb-2">
          <Button
            aria-label="Ano anterior"
            onClick={() => setShown(shown - 1)}
            size="icon-sm"
            variant="ghost"
          >
            <Icon className="size-4" name="IconChevronLeft" />
          </Button>
          <span className="font-medium text-sm">{shown}</span>
          <Button
            aria-label="Próximo ano"
            onClick={() => setShown(shown + 1)}
            size="icon-sm"
            variant="ghost"
          >
            <Icon className="size-4" name="IconChevronRight" />
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {MONTHS.map((name, i) => {
            const active = shown === year && i === month;
            return (
              <Button
                className="capitalize"
                key={name}
                onClick={() => {
                  emit(props, `${shown}-${pad(i + 1)}`);
                  setOpen(false);
                }}
                size="sm"
                variant={active ? "default" : "ghost"}
              >
                {name.replace(".", "")}
              </Button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface TimeInputProps extends BaseProps {
  /** Minutes between choices in the list (any time can still be kept). */
  step?: number;
}

/** A time of day ("HH:mm"), hours and minutes side by side. */
export function TimeInput({ step = 5, ...props }: TimeInputProps) {
  const [open, setOpen] = useState(false);
  const m = props.value?.match(TIME_RE);
  const hour = m ? Number(m[1]) : undefined;
  const minute = m ? Number(m[2]) : undefined;
  const minutes = Array.from(
    { length: Math.ceil(60 / step) },
    (_, i) => i * step
  );
  if (minute !== undefined && !minutes.includes(minute)) {
    minutes.push(minute);
    minutes.sort((a, b) => a - b);
  }
  const set = (h: number, min: number) => emit(props, `${pad(h)}:${pad(min)}`);
  const column = (
    list: number[],
    current: number | undefined,
    pick: (n: number) => void
  ) => (
    <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto p-1">
      {list.map((n) => (
        <Button
          className="h-8 w-12 shrink-0 tabular-nums"
          key={n}
          onClick={() => pick(n)}
          ref={(el) => {
            if (el && n === current) {
              el.scrollIntoView({ block: "center" });
            }
          }}
          size="sm"
          variant={n === current ? "default" : "ghost"}
        >
          {pad(n)}
        </Button>
      ))}
    </div>
  );
  return (
    <Popover onOpenChange={setOpen} open={open}>
      <Trigger
        icon="IconClock"
        label={m ? `${pad(hour ?? 0)}:${pad(minute ?? 0)}` : null}
        props={{ placeholder: "--:--", ...props }}
      />
      <PopoverContent align="start" className="w-auto bg-background p-0">
        <div className="flex divide-x">
          {column(
            Array.from({ length: 24 }, (_, i) => i),
            hour,
            (h) => set(h, minute ?? 0)
          )}
          {column(minutes, minute, (min) => {
            set(hour ?? 12, min);
            setOpen(false);
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface DateRangeInputProps {
  from?: string;
  to?: string;
  onChange: (range: { from: string; to: string }) => void;
  min?: string;
  max?: string;
  className?: string;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
}

/** A period: first and last day on one calendar (two months on wide screens). */
export function DateRangeInput(props: DateRangeInputProps) {
  const [open, setOpen] = useState(false);
  const from = parseDay(props.from);
  const to = parseDay(props.to);
  const [draft, setDraft] = useState<DateRange | undefined>();
  const min = parseDay(props.min);
  const max = parseDay(props.max);
  const disabled = [
    ...(min ? [{ before: min }] : []),
    ...(max ? [{ after: max }] : []),
  ];
  const fmt = (d: Date) => format(d, "dd/MM/yyyy");
  let label: string | null = null;
  if (from && to) {
    label = `${fmt(from)} – ${fmt(to)}`;
  } else if (from) {
    label = fmt(from);
  }
  return (
    <Popover
      onOpenChange={(o) => {
        setOpen(o);
        setDraft(o ? { from, to } : undefined);
      }}
      open={open}
    >
      <Trigger
        icon="IconCalendar1"
        label={label}
        props={{ ...props, value: undefined, onChange: undefined }}
      />
      <PopoverContent align="start" className="w-auto bg-background p-0">
        <Calendar
          autoFocus
          defaultMonth={to && from ? from : (to ?? from)}
          disabled={disabled}
          locale={ptBR}
          mode="range"
          numberOfMonths={2}
          onSelect={(r, picked) => {
            // A new click after a full period starts a fresh one.
            const next =
              draft?.from && draft.to ? { from: picked, to: undefined } : r;
            setDraft(next);
            if (next?.from && next.to) {
              props.onChange({ from: toDay(next.from), to: toDay(next.to) });
              setOpen(false);
            }
          }}
          selected={draft}
          {...yearsAround(min, max)}
        />
      </PopoverContent>
    </Popover>
  );
}
