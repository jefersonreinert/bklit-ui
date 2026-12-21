"use client";


import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { type FormEvent, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  belowMinimum,
  buildContract,
  type ContractClauses,
  type ContractFields,
  contractText,
  DEFAULT_CLAUSES,
  MIN_WEEKLY_WAGE,
} from "@/lib/hr/contract";
import { VENUES } from "@/lib/ops/sheet-pdf";
import { cn } from "@/lib/utils";
import { ContractCard, FrozenText } from "../hr/contracts-panel";

/**
 * Operations → Contratos: build a full contract of employment for a bar
 * (employee from the HR module or typed in), choose the optional clauses,
 * preview it, then sign for the company, send the signing link and print
 * the PDF on the bar's letterhead. Same signing flow as the HR module.
 */

/** Usual workplace address of each bar (editable per contract). */
const ADDRESS: Record<string, string> = {
  "the-brew": "74, The Strand, Sliema, Malta",
  "ribs-house": "Naxxar, Malta",
  vinomad: "Valletta Waterfront, Floriana, Malta",
  main: "",
};

const CLAUSES: { key: keyof ContractClauses; label: string; help: string }[] = [
  {
    key: "confidentiality",
    label: "Confidencialidade e propriedade intelectual",
    help: "Define informação confidencial (receitas, preços, clientes, faturamento) e diz que receitas, drinks, fotos e conteúdo criados no trabalho são da empresa.",
  },
  {
    key: "nonSolicitation",
    label: "Não aliciamento (6 meses)",
    help: "Depois de sair, não pode tirar colegas da empresa nem usar informação confidencial para levar fornecedores. Não impede trabalhar em outro bar.",
  },
  {
    key: "nda",
    label: "Anexo: acordo de confidencialidade (NDA)",
    help: "Acordo separado de confidencialidade por 3 anos após a saída, como no modelo.",
  },
  {
    key: "optOut48",
    label: "Anexo: aceita trabalhar mais de 48 h por semana",
    help: "Só se o funcionário quiser: é voluntário pela lei (S.L. 452.87, reg. 20) e ele pode retirar o consentimento.",
  },
];

interface Form {
  userId: string;
  name: string;
  nationality: string;
  origin: "eu" | "non-eu";
  idLabel: "identity card" | "passport";
  idNumber: string;
  address: string;
  gender: string;
  jobTitle: string;
  workplaceAddress: string;
  startDate: string;
  endDate: string;
  probationMonths: string;
  weeklyHours: string;
  payType: "hourly" | "monthly";
  amount: string;
  payFrequency: "monthly" | "fortnightly";
  signatory: string;
  signatoryTitle: string;
  clauses: ContractClauses;
}

const num = (s: string) => Number(s.replace(",", "."));
const today = () => new Date().toISOString().slice(0, 10);

type Filter = "open" | "signed" | "all";
function inFilter(filter: Filter, status: string) {
  if (filter === "all") {
    return true;
  }
  if (filter === "signed") {
    return status === "signed";
  }
  return status === "draft" || status === "sent";
}

type Employee = NonNullable<FunctionReturnType<typeof api.hr.employee>>;

/** Form values from the HR file of an employee. */
function fromEmployee(e: Employee): Partial<Form> {
  const p = e.profile;
  const useId = p?.origin === "eu" && Boolean(p?.idNumber);
  const out: Partial<Form> = {
    name: e.name,
    nationality: p?.nationality ?? "",
    origin: p?.origin ?? "non-eu",
    idLabel: useId ? "identity card" : "passport",
    idNumber: (useId ? p?.idNumber : p?.passportNumber) ?? "",
    address: p?.address ?? "",
    gender: p?.gender ?? "",
    jobTitle: e.jobTitle ?? "",
  };
  if (p?.payType === "monthly" && p.monthlySalary) {
    Object.assign(out, { payType: "monthly", amount: String(p.monthlySalary) });
  } else if (e.hourlyRate) {
    Object.assign(out, { payType: "hourly", amount: String(e.hourlyRate) });
  }
  if (e.startDate) {
    out.startDate = e.startDate;
  }
  return out;
}

const employeeOf = (f: Form) => ({
  name: f.name,
  idLabel: f.idLabel,
  idNumber: f.idNumber,
  address: f.address,
  nationality: f.nationality,
  ...(f.gender ? { gender: f.gender } : {}),
});

const payOf = (f: Form) =>
  f.payType === "hourly"
    ? { hourlyRate: num(f.amount) || undefined }
    : { monthlySalary: num(f.amount) || undefined };

type Settings = NonNullable<FunctionReturnType<typeof api.payroll.settings>>;

/** The contract as the server will build it (for the preview). */
function toFields(
  f: Form,
  s: Settings,
  company: string,
  signer: { signatory: string; signatoryTitle: string }
): ContractFields {
  return {
    employer: {
      name: s.employerName,
      regNo: s.regNo,
      address: s.employerAddress,
      ...signer,
    },
    employee: employeeOf(f),
    origin: f.origin,
    jobTitle: f.jobTitle,
    workplace: {
      name: VENUES[company]?.name ?? company,
      address: f.workplaceAddress,
    },
    date: today(),
    startDate: f.startDate,
    endDate: f.endDate || undefined,
    probationMonths: Number(f.probationMonths) || 0,
    weeklyHours: num(f.weeklyHours) || 40,
    payType: f.payType,
    ...payOf(f),
    overtime: s.overtime,
    sunday: s.sunday,
    holiday: s.holiday,
    company,
    payFrequency: f.payFrequency,
    clauses: f.clauses,
  };
}

export function ContractsTab({ company }: { company: string }) {
  const list = useQuery(api.contracts.byCompany, { company });
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState<Filter>("open");
  if (list === undefined) {
    return <p className="text-muted-foreground text-sm">Carregando…</p>;
  }
  const rows = (list ?? []).filter((c) => inFilter(filter, c.status));
  const bar = VENUES[company]?.name ?? company;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm">
          Contratos de trabalho do {bar}: preencha, confira, assine pela empresa
          e envie o link para o funcionário assinar no celular. O PDF sai com o
          papel timbrado do bar.
        </p>
        {creating ? null : (
          <Button onClick={() => setCreating(true)} size="sm">
            Novo contrato
          </Button>
        )}
      </div>
      {creating ? (
        <Builder
          company={company}
          key={company}
          onDone={() => {
            setCreating(false);
            setFilter("open");
          }}
        />
      ) : null}
      <div className="flex gap-2">
        {(
          [
            ["open", "Em andamento"],
            ["signed", "Assinados"],
            ["all", "Todos"],
          ] as const
        ).map(([k, label]) => (
          <button
            className={cn(
              "rounded-full border px-3 py-1 text-xs",
              filter === k
                ? "border-foreground bg-foreground text-background"
                : "hover:bg-muted"
            )}
            key={k}
            onClick={() => setFilter(k)}
            type="button"
          >
            {label}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">Nenhum contrato aqui.</p>
      ) : null}
      {rows.map((c) => (
        <ContractCard c={c} key={c.id} showEmployee />
      ))}
    </div>
  );
}

function Builder({ company, onDone }: { company: string; onDone: () => void }) {
  const convex = useConvex();
  const settings = useQuery(api.payroll.settings, {});
  const employees = useQuery(api.hr.employees, {});
  const create = useMutation(api.contracts.createCustom);
  const [f, setF] = useState<Form>({
    userId: "",
    name: "",
    nationality: "",
    origin: "non-eu",
    idLabel: "passport",
    idNumber: "",
    address: "",
    gender: "",
    jobTitle: "",
    workplaceAddress: ADDRESS[company] ?? "",
    startDate: today(),
    endDate: "",
    probationMonths: "6",
    weeklyHours: "40",
    payType: "hourly",
    amount: "",
    payFrequency: "fortnightly",
    signatory: "",
    signatoryTitle: "",
    clauses: { ...DEFAULT_CLAUSES },
  });
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<Form>) => setF((old) => ({ ...old, ...patch }));

  const signatory = f.signatory || settings?.signatory || "";
  const signatoryTitle = f.signatoryTitle || settings?.signatoryTitle || "";
  const people = useMemo(
    () =>
      (employees ?? [])
        .filter((e) => e.active !== false)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [employees]
  );

  /** Fills the form from the HR file of an employee. */
  const pick = async (userId: string) => {
    if (!userId) {
      set({ userId: "" });
      return;
    }
    const e = await convex.query(api.hr.employee, {
      userId: userId as Id<"posUsers">,
    });
    if (e) {
      set({ userId, ...fromEmployee(e) });
    }
  };

  const fields = settings
    ? toFields(f, settings, company, { signatory, signatoryTitle })
    : null;
  const low = fields && num(f.amount) > 0 ? belowMinimum(fields) : false;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await create({
        company,
        ...(f.userId ? { userId: f.userId as Id<"posUsers"> } : {}),
        employer: { signatory, signatoryTitle },
        employee: employeeOf(f),
        origin: f.origin,
        jobTitle: f.jobTitle,
        workplaceAddress: f.workplaceAddress,
        startDate: f.startDate,
        ...(f.endDate ? { endDate: f.endDate } : {}),
        probationMonths: Number(f.probationMonths) || 0,
        weeklyHours: num(f.weeklyHours) || 40,
        payType: f.payType,
        ...payOf(f),
        payFrequency: f.payFrequency,
        clauses: f.clauses,
      });
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não criou.");
    } finally {
      setBusy(false);
    }
  };

  if (!settings) {
    return <p className="text-muted-foreground text-sm">Carregando…</p>;
  }

  const field = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    props: Partial<React.ComponentProps<typeof Input>> = {}
  ) => (
    <label className="flex flex-col gap-1" htmlFor={id}>
      {label}
      <Input
        id={id}
        onChange={(e) => onChange(e.target.value)}
        value={value}
        {...props}
      />
    </label>
  );
  const select = <T extends string>(
    id: string,
    label: string,
    value: T,
    options: [T, string][],
    onChange: (v: T) => void
  ) => (
    <label className="flex flex-col gap-1" htmlFor={id}>
      {label}
      <SelectField
        className="h-9 rounded-md border bg-background px-2 text-sm"
        id={id}
        onChange={(e) => onChange(e.target.value as T)}
        value={value}
      >
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
    </label>
  );

  return (
    <form
      className="flex flex-col gap-4 rounded-2xl border p-4 text-sm"
      onSubmit={submit}
    >
      <Section title="Empresa">
        <p className="text-muted-foreground sm:col-span-2">
          {settings.employerName} · {settings.regNo} ·{" "}
          {settings.employerAddress}
        </p>
        {field("oc-sig", "Assina pela empresa", signatory, (v) =>
          set({ signatory: v })
        )}
        {field("oc-sigt", "Cargo", signatoryTitle, (v) =>
          set({ signatoryTitle: v })
        )}
      </Section>

      <Section title="Funcionário">
        <label className="flex flex-col gap-1 sm:col-span-2" htmlFor="oc-who">
          Puxar da ficha do RH (opcional)
          <SelectField
            className="h-9 rounded-md border bg-background px-2 text-sm"
            id="oc-who"
            onChange={(e) => {
              pick(e.target.value).catch(() => null);
            }}
            value={f.userId}
          >
            <option value="">Digitar os dados</option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.jobTitle ? ` · ${p.jobTitle}` : ""}
              </option>
            ))}
          </SelectField>
        </label>
        {field("oc-name", "Nome completo", f.name, (v) => set({ name: v }), {
          autoComplete: "off",
        })}
        {field(
          "oc-nat",
          "Nacionalidade (em inglês)",
          f.nationality,
          (v) => set({ nationality: v }),
          { placeholder: "Brazilian" }
        )}
        {select(
          "oc-origin",
          "Origem",
          f.origin,
          [
            ["non-eu", "Fora da UE (precisa de Single Permit)"],
            ["eu", "Cidadão da UE"],
          ],
          (v) => set({ origin: v })
        )}
        {select(
          "oc-gender",
          "Sexo",
          f.gender,
          [
            ["", "—"],
            ["Female", "Feminino"],
            ["Male", "Masculino"],
          ],
          (v) => set({ gender: v })
        )}
        {select(
          "oc-idl",
          "Documento",
          f.idLabel,
          [
            ["passport", "Passaporte"],
            ["identity card", "Carteira de identidade"],
          ],
          (v) => set({ idLabel: v })
        )}
        {field("oc-idn", "Número do documento", f.idNumber, (v) =>
          set({ idNumber: v })
        )}
        <div className="sm:col-span-2">
          {field("oc-addr", "Endereço em Malta", f.address, (v) =>
            set({ address: v })
          )}
        </div>
      </Section>

      <Section title="Trabalho">
        {field(
          "oc-job",
          "Função (em inglês)",
          f.jobTitle,
          (v) => set({ jobTitle: v }),
          { placeholder: "Bartender" }
        )}
        {field(
          "oc-wp",
          "Endereço do local de trabalho",
          f.workplaceAddress,
          (v) => set({ workplaceAddress: v })
        )}
        {field(
          "oc-start",
          "Início",
          f.startDate,
          (v) => set({ startDate: v }),
          {
            type: "date",
          }
        )}
        {field(
          "oc-end",
          "Término (vazio = indeterminado)",
          f.endDate,
          (v) => set({ endDate: v }),
          { type: "date" }
        )}
        {field(
          "oc-prob",
          "Experiência (meses)",
          f.probationMonths,
          (v) => set({ probationMonths: v }),
          { inputMode: "numeric" }
        )}
        {field(
          "oc-hours",
          "Horas por semana",
          f.weeklyHours,
          (v) => set({ weeklyHours: v }),
          { inputMode: "decimal" }
        )}
      </Section>

      <Section title="Pagamento">
        {select(
          "oc-pt",
          "Tipo",
          f.payType,
          [
            ["hourly", "Por hora"],
            ["monthly", "Salário mensal"],
          ],
          (v) => set({ payType: v })
        )}
        {field(
          "oc-amt",
          f.payType === "hourly"
            ? "Valor da hora bruto (€)"
            : "Salário mensal bruto (€)",
          f.amount,
          (v) => set({ amount: v }),
          {
            inputMode: "decimal",
            placeholder: f.payType === "hourly" ? "8.50" : "1600",
          }
        )}
        {select(
          "oc-freq",
          "Pago a cada",
          f.payFrequency,
          [
            ["fortnightly", "2 semanas (quinzenal)"],
            ["monthly", "Mês"],
          ],
          (v) => set({ payFrequency: v })
        )}
        {low ? (
          <p className="text-destructive sm:col-span-2">
            Abaixo do mínimo legal para bares e restaurantes (€
            {MIN_WEEKLY_WAGE} por semana de 40 h, €
            {(MIN_WEEKLY_WAGE / 40).toFixed(2)} por hora). O contrato não será
            criado assim.
          </p>
        ) : null}
      </Section>

      <Section title="Cláusulas extras">
        {CLAUSES.map((c) => (
          <label
            className="flex gap-2 rounded-xl border p-3 sm:col-span-2"
            htmlFor={`oc-cl-${c.key}`}
            key={c.key}
          >
            <input
              checked={f.clauses[c.key]}
              className="mt-0.5 size-4 shrink-0"
              id={`oc-cl-${c.key}`}
              onChange={(e) =>
                set({ clauses: { ...f.clauses, [c.key]: e.target.checked } })
              }
              type="checkbox"
            />
            <span>
              <span className="font-medium">{c.label}</span>
              <span className="block text-muted-foreground text-xs">
                {c.help}
              </span>
            </span>
          </label>
        ))}
        <p className="text-muted-foreground text-xs sm:col-span-2">
          Sempre incluído: funções, local, horas e escalas, horas extras,
          domingos e feriados (S.L. 452.66), férias e licenças, uniforme,
          conduta, rescisão (Cap. 452), seguridade social e, para quem é de fora
          da UE, o Single Permit. O contrato sai em inglês.
        </p>
      </Section>

      {preview && fields ? (
        <FrozenText
          company={company}
          fields={fields}
          text={contractText(buildContract(fields))}
        />
      ) : null}
      {error ? <p className="text-destructive">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy || low} size="sm" type="submit">
          {busy ? "Criando…" : "Criar contrato"}
        </Button>
        <Button
          onClick={() => setPreview(!preview)}
          size="sm"
          type="button"
          variant="outline"
        >
          {preview ? "Esconder prévia" : "Ver prévia"}
        </Button>
        <Button onClick={onDone} size="sm" type="button" variant="ghost">
          Cancelar
        </Button>
      </div>
    </form>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="grid gap-3 sm:grid-cols-2">
      <legend className="mb-2 font-semibold">{title}</legend>
      {children}
    </fieldset>
  );
}
