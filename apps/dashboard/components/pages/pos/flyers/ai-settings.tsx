"use client";

import { type FormEvent, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SelectField } from "@/components/ui/select-field";
import { Spinner } from "@/components/ui/spinner";
import { api } from "@/convex/_generated/api";
import { aiAction, fetchAiConfig } from "@/lib/ai/client";
import {
  AI_ERROR_LABELS,
  AI_PROVIDERS,
  type AiErrorKind,
  type AiProviderView,
} from "@/lib/ai/providers-meta";
import {
  type FlyerAiSettings,
  type FlyerProvider,
  IMAGE_MODELS,
  TEXT_MODELS,
} from "@/lib/flyers/ai";
import { Icon } from "@/lib/icons";
import { errorText, sendPos, useCompany, usePosQuery } from "@/lib/pos/store";
import { cn } from "@/lib/utils";
import { CARD, Field, NumberInput } from "../inventory/shared";

/**
 * Wine Monitor → IA e chaves: the keys of ChatGPT and Google, which one
 * researches and which one draws, and how much may be spent in a day. Keys
 * are encrypted on the server and never shown again.
 */

const KEYS: { id: FlyerProvider; title: string; text: string }[] = [
  {
    id: "openai",
    title: "ChatGPT (OpenAI)",
    text: "Lê o rótulo, pesquisa na internet, escreve e desenha.",
  },
  {
    id: "google",
    title: "Nano Banana (Google Gemini)",
    text: "Faz o mesmo com os modelos do Google. Para desenhar, a conta precisa ser paga.",
  },
];
const PROVIDERS: { id: FlyerProvider; label: string }[] = [
  { id: "openai", label: "ChatGPT" },
  { id: "google", label: "Google" },
];

export function FlyerAiSettingsView() {
  const [keys, setKeys] = useState<AiProviderView[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    fetchAiConfig()
      .then((r) => setKeys(r.config.providers))
      .catch((e) => setError(errorText(e)));
  }, []);
  return (
    <div className="max-w-3xl space-y-4">
      <section className="space-y-3">
        <div>
          <h3 className="font-semibold">Chaves da IA</h3>
          <p className="text-muted-foreground text-sm">
            Basta uma. Ela fica criptografada no servidor e não aparece mais
            depois de salva. O aplicativo do PC e o site online guardam chaves
            separadas: para usar no celular, salve também pelo site online.
          </p>
        </div>
        {error ? (
          <p className={cn(CARD, "text-sm")}>
            {error === "Sem acesso."
              ? "Só um administrador pode mudar as chaves."
              : error}
          </p>
        ) : null}
        {keys
          ? KEYS.map((k) => (
              <KeyCard
                info={k}
                key={k.id}
                onChange={setKeys}
                view={keys.find((p) => p.id === k.id)}
              />
            ))
          : null}
        {keys || error ? null : <Spinner />}
      </section>
      <Models />
    </div>
  );
}

function KeyCard({
  info,
  view,
  onChange,
}: {
  info: (typeof KEYS)[number];
  view: AiProviderView | undefined;
  onChange: (p: AiProviderView[]) => void;
}) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const meta = AI_PROVIDERS[info.id];

  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    setNote(null);
    try {
      await job();
    } catch (e) {
      setNote({ ok: false, text: errorText(e) });
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    const r = await aiAction<{
      test: { ok: boolean; error?: string; kind?: AiErrorKind };
      config: { providers: AiProviderView[] };
    }>({ action: "test", provider: info.id, full: false });
    onChange(r.config.providers);
    setNote(
      r.test.ok
        ? { ok: true, text: "Chave funcionando. O crédito só é conferido no uso." }
        : {
            ok: false,
            text: r.test.kind
              ? AI_ERROR_LABELS[r.test.kind]
              : (r.test.error ?? "A chave não funcionou."),
          }
    );
  };
  const save = (e: FormEvent) => {
    e.preventDefault();
    run(async () => {
      const r = await aiAction({ action: "setKey", provider: info.id, key });
      onChange(r.config.providers);
      setKey("");
      await test();
    });
  };
  const remove = () =>
    window.confirm(
      "Remover esta chave? Tudo no aplicativo que usa esta IA para de funcionar."
    ) &&
    run(async () => {
      const r = await aiAction({ action: "removeKey", provider: info.id });
      onChange(r.config.providers);
    });

  return (
    <form className={cn(CARD, "space-y-3")} onSubmit={save}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium text-sm">{info.title}</p>
          <p className="text-muted-foreground text-xs">{info.text}</p>
        </div>
        <span
          className={cn(
            "rounded-full px-2.5 py-1 text-xs",
            view?.hasKey
              ? "bg-emerald-500/15"
              : "bg-muted text-muted-foreground"
          )}
        >
          {view?.hasKey ? `Chave salva …${view.keyLast4 ?? ""}` : "Sem chave"}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          aria-label={`Chave: ${info.title}`}
          autoComplete="off"
          className="h-10 min-w-56 flex-1"
          onChange={(e) => setKey(e.target.value)}
          placeholder={view?.hasKey ? "Colar outra chave" : meta.keyHint}
          type="password"
          value={key}
        />
        <Button disabled={busy || key.trim().length < 20} type="submit">
          Salvar chave
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <a
          className="underline"
          href={meta.consoleUrl}
          rel="noopener noreferrer"
          target="_blank"
        >
          Criar chave
        </a>
        {view?.hasKey ? (
          <>
            <button
              className="underline"
              disabled={busy}
              onClick={() => run(test)}
              type="button"
            >
              Testar
            </button>
            <button
              className="text-destructive underline"
              disabled={busy}
              onClick={remove}
              type="button"
            >
              Remover chave
            </button>
          </>
        ) : null}
        {busy ? <Spinner /> : null}
      </div>
      {note ? (
        <p
          className={cn("text-sm", note.ok ? "text-emerald-600" : "text-destructive")}
          role="status"
        >
          {note.text}
        </p>
      ) : null}
    </form>
  );
}

function Models() {
  const company = useCompany();
  const saved = usePosQuery(api.flyers.aiSettings, { company });
  const [edit, setEdit] = useState<Partial<FlyerAiSettings>>({});
  const [done, setDone] = useState(false);
  if (!saved) {
    return saved === undefined ? <Spinner /> : null;
  }
  const { usedText, usedImages, ...base } = saved;
  const s: FlyerAiSettings = { ...base, ...edit };
  const change = (patch: Partial<FlyerAiSettings>) => {
    setDone(false);
    setEdit((e) => ({ ...e, ...patch }));
  };
  const save = async () => {
    if (await sendPos(api.flyers.saveAiSettings, { company, ...s })) {
      setEdit({});
      setDone(true);
    }
  };
  return (
    <section className={cn(CARD, "space-y-4")}>
      <h3 className="font-semibold">Qual IA faz o quê</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Pesquisar e escrever">
          <SelectField
            onChange={(e) => {
              const p = e.target.value as FlyerProvider;
              change({
                textProvider: p,
                textModel: TEXT_MODELS[p][0]?.id ?? "",
              });
            }}
            value={s.textProvider}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Modelo de texto">
          <SelectField
            onChange={(e) => change({ textModel: e.target.value })}
            value={s.textModel}
          >
            {TEXT_MODELS[s.textProvider].map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Desenhar">
          <SelectField
            onChange={(e) => {
              const p = e.target.value as FlyerProvider;
              change({
                imageProvider: p,
                imageModel: IMAGE_MODELS[p][0]?.id ?? "",
              });
            }}
            value={s.imageProvider}
          >
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </SelectField>
        </Field>
        <Field label="Modelo de imagem">
          <SelectField
            onChange={(e) => change({ imageModel: e.target.value })}
            value={s.imageModel}
          >
            {IMAGE_MODELS[s.imageProvider].map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </SelectField>
        </Field>
        {s.imageProvider === "openai" ? (
          <Field label="Qualidade do desenho">
            <SelectField
              onChange={(e) =>
                change({ quality: e.target.value as FlyerAiSettings["quality"] })
              }
              value={s.quality}
            >
              <option value="medium">Média</option>
              <option value="high">Alta</option>
              <option value="xhigh">Muito alta (mais cara)</option>
            </SelectField>
          </Field>
        ) : null}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field hint={`Usadas hoje: ${usedText}`} label="Pesquisas por dia">
          <NumberInput
            onChange={(v) => change({ textLimit: v ?? 0 })}
            value={s.textLimit}
          />
        </Field>
        <Field hint={`Usados hoje: ${usedImages}`} label="Desenhos por dia">
          <NumberInput
            onChange={(v) => change({ imageLimit: v ?? 0 })}
            value={s.imageLimit}
          />
        </Field>
      </div>
      <div className="flex items-center gap-3">
        <Button disabled={!Object.keys(edit).length} onClick={save}>
          Salvar
        </Button>
        {done ? (
          <span className="flex items-center gap-1 text-emerald-600 text-sm">
            <Icon className="size-4" name="IconCheckmark1" />
            Salvo
          </span>
        ) : null}
      </div>
    </section>
  );
}
