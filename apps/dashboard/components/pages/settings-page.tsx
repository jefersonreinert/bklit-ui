"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { ThemeToggle } from "@/components/dashboard/theme-toggle";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RESTAURANT_NAME } from "@/lib/data";
import { Icon } from "@/lib/icons";
import {
  firstName,
  loadFonts,
  type SaveResult,
  savePreferences,
  setPreferences,
  usePreferences,
} from "@/lib/preferences";
import {
  DEFAULT_PREFERENCES,
  DEFAULT_RADIUS,
  FONTS,
  MAX_RADIUS,
} from "@/lib/preferences-fonts";
import { cn } from "@/lib/utils";
import { AiProvidersCard } from "./settings-ai-providers";
import { CalendarCard, ChartsCard } from "./settings-charts";
import { IconCard, PhotoPicker } from "./settings-images";
import { LightspeedCard } from "./settings-lightspeed";
import { SaveStatus } from "./settings-status";
import { VenuesCard } from "./settings-venues";

function ProfileCard() {
  const prefs = usePreferences();
  const [name, setName] = useState(prefs.name);
  const [role, setRole] = useState(prefs.role);
  const [status, setStatus] = useState<SaveResult | "saving" | null>(null);

  useEffect(() => {
    setName(prefs.name);
    setRole(prefs.role);
  }, [prefs.name, prefs.role]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setStatus("saving");
    setStatus(
      await savePreferences({
        name: name.trim() || DEFAULT_PREFERENCES.name,
        role: role.trim(),
      })
    );
  };

  const changed = name.trim() !== prefs.name || role.trim() !== prefs.role;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Perfil</CardTitle>
        <CardDescription>
          Sua foto e seu nome aparecem nas saudações e no avatar do topo, e o
          Assistente IA passa a chamar você pelo nome.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={save}>
          <PhotoPicker name={name || DEFAULT_PREFERENCES.name}>
            <p className="truncate font-medium">
              Olá, {firstName(name || DEFAULT_PREFERENCES.name)}!
            </p>
            <p className="truncate text-muted-foreground text-sm">
              {role || "Sem cargo definido"}
            </p>
          </PhotoPicker>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className="flex flex-col gap-1.5 text-sm"
              htmlFor="pref-name"
            >
              <span className="font-medium">Nome</span>
              <Input
                autoComplete="name"
                id="pref-name"
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                placeholder="Seu nome"
                value={name}
              />
            </label>
            <label
              className="flex flex-col gap-1.5 text-sm"
              htmlFor="pref-role"
            >
              <span className="font-medium">Cargo</span>
              <Input
                id="pref-role"
                maxLength={60}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Ex.: Proprietário, Gerente"
                value={role}
              />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Button disabled={!changed || status === "saving"} type="submit">
              {status === "saving" ? "Salvando…" : "Salvar perfil"}
            </Button>
            <SaveStatus status={changed ? null : status} />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** App name and the line under it, shown at the top of the sidebar. */
function BrandNameCard() {
  const prefs = usePreferences();
  const [appName, setAppName] = useState(prefs.appName ?? "");
  const [tagline, setTagline] = useState(prefs.tagline ?? "");
  const [status, setStatus] = useState<SaveResult | "saving" | null>(null);

  useEffect(() => {
    setAppName(prefs.appName ?? "");
    setTagline(prefs.tagline ?? "");
  }, [prefs.appName, prefs.tagline]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setStatus("saving");
    setStatus(
      await savePreferences({
        appName: appName.trim() || undefined,
        tagline: tagline.trim() || undefined,
      })
    );
  };

  const changed =
    appName.trim() !== (prefs.appName ?? "") ||
    tagline.trim() !== (prefs.tagline ?? "");
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nome do app</CardTitle>
        <CardDescription>
          Aparece no topo do menu lateral. Campos vazios voltam ao padrão.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="flex flex-col gap-4" onSubmit={save}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className="flex flex-col gap-1.5 text-sm"
              htmlFor="pref-app-name"
            >
              <span className="font-medium">Nome</span>
              <Input
                id="pref-app-name"
                maxLength={40}
                onChange={(e) => setAppName(e.target.value)}
                placeholder={RESTAURANT_NAME}
                value={appName}
              />
            </label>
            <label
              className="flex flex-col gap-1.5 text-sm"
              htmlFor="pref-tagline"
            >
              <span className="font-medium">Linha de baixo (opcional)</span>
              <Input
                id="pref-tagline"
                maxLength={60}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="Gestão do restaurante"
                value={tagline}
              />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Button disabled={!changed || status === "saving"} type="submit">
              {status === "saving" ? "Salvando…" : "Salvar nome"}
            </Button>
            <SaveStatus status={changed ? null : status} />
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function TypographyCard() {
  const prefs = usePreferences();
  const [status, setStatus] = useState<SaveResult | "saving" | null>(null);

  const choose = async (font: string) => {
    setStatus("saving");
    setStatus(await savePreferences({ font }));
  };

  // Previews need every option loaded (only on this page)
  useEffect(() => {
    loadFonts(FONTS, "app-font-previews");
  }, []);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" name="IconFontStyle" />
          Tipografia
        </CardTitle>
        <CardDescription>
          Escolha a fonte de todo o app. A mudança é imediata e fica salva.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <SaveStatus status={status} />
        <div className="grid gap-3 sm:grid-cols-2">
          {FONTS.map((font) => {
            const active = prefs.font === font.id;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "flex flex-col gap-2 rounded-2xl border p-4 text-left transition-colors hover:bg-muted/50",
                  active &&
                    "border-foreground bg-muted/40 ring-1 ring-foreground"
                )}
                key={font.id}
                onClick={() => choose(font.id)}
                style={{ fontFamily: font.stack }}
                type="button"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-base">{font.label}</span>
                  {active ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-foreground text-background">
                      <Icon className="size-3" name="IconCheckmark1" />
                    </span>
                  ) : null}
                </span>
                <span className="text-2xl leading-tight tracking-tight">
                  Aa Casa Brasa
                </span>
                <span className="text-muted-foreground text-sm tabular-nums">
                  Faturamento R$ 184.320,50 · CMV 27,6%
                </span>
                <span className="text-muted-foreground text-xs">
                  {font.note}
                </span>
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}

const RADIUS_PRESETS = [
  { label: "Quadrado", px: 0 },
  { label: "Suave", px: 6 },
  { label: "Padrão", px: DEFAULT_RADIUS },
  { label: "Arredondado", px: 18 },
  { label: "Bem redondo", px: MAX_RADIUS },
];

/**
 * How round the corners of every component are (buttons, cards, inputs,
 * menus…). Applies live while choosing; saved like the typeface.
 */
function RadiusCard() {
  const prefs = usePreferences();
  const radius = prefs.radius ?? DEFAULT_RADIUS;
  const [status, setStatus] = useState<SaveResult | "saving" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const change = (px: number, now = false) => {
    setPreferences({ radius: px });
    if (timer.current) {
      clearTimeout(timer.current);
    }
    const save = async () => {
      setStatus("saving");
      setStatus(await savePreferences({ radius: px }));
    };
    if (now) {
      void save();
    } else {
      timer.current = setTimeout(save, 600);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4" name="IconShapesPlusXSquareCircle" />
          Arredondamento
        </CardTitle>
        <CardDescription>
          Quão redondos são os cantos de botões, cards, campos e menus em todo o
          app. A mudança é imediata e fica salva.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SaveStatus status={status} />
        <div className="flex flex-wrap gap-2">
          {RADIUS_PRESETS.map((p) => {
            const active = radius === p.px;
            return (
              <button
                aria-pressed={active}
                className={cn(
                  "flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors hover:bg-muted/50",
                  active &&
                    "border-foreground bg-muted/40 ring-1 ring-foreground"
                )}
                key={p.label}
                onClick={() => change(p.px, true)}
                type="button"
              >
                <span
                  aria-hidden="true"
                  className="size-5 border-2 border-current border-r-0 border-b-0"
                  style={{ borderTopLeftRadius: `${Math.round(p.px * 0.9)}px` }}
                />
                {p.label}
              </button>
            );
          })}
        </div>
        <label className="flex flex-col gap-2">
          <span className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Raio</span>
            <span className="font-medium tabular-nums">{radius} px</span>
          </span>
          <input
            aria-label="Raio dos cantos"
            className="w-full accent-foreground"
            max={MAX_RADIUS}
            min={0}
            onChange={(e) => change(Number(e.target.value))}
            step={1}
            type="range"
            value={radius}
          />
        </label>
        {/* Live sample: the same classes the app uses */}
        <div className="grid gap-3 rounded-2xl border bg-muted/30 p-4 sm:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-3">
            <Input placeholder="Campo de texto" readOnly />
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button">Botão</Button>
              <Button type="button" variant="outline">
                Secundário
              </Button>
              <span className="rounded-md bg-muted px-2 py-1 text-xs">
                Etiqueta
              </span>
            </div>
          </div>
          <div className="flex w-full flex-col justify-between gap-2 rounded-xl border bg-card p-3 sm:w-44">
            <span className="text-muted-foreground text-xs">Card</span>
            <span className="font-semibold text-lg tabular-nums">
              € 1.607,80
            </span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

export function SettingsPage() {
  return (
    // Full width on desktop: the cards flow in two columns (one on phones)
    <div className="flex w-full flex-col gap-4 md:gap-6">
      <div>
        <h2 className="font-semibold text-xl tracking-tight">Configurações</h2>
        <p className="text-muted-foreground text-sm">
          Personalize o seu nome, o ícone, o tema, a tipografia, o
          arredondamento e os gráficos do painel, e configure os provedores de
          IA.
        </p>
      </div>
      <div className="flex flex-col gap-4 md:gap-6 xl:block xl:columns-2 xl:gap-6 xl:[&>*]:mb-6 xl:[&>*]:break-inside-avoid">
      <ProfileCard />
      <BrandNameCard />
      <IconCard />
      <Card>
        <CardHeader>
          <CardTitle>Tema</CardTitle>
          <CardDescription>Escuro, bege ou claro.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeToggle />
        </CardContent>
      </Card>
      <TypographyCard />
      <RadiusCard />
      <ChartsCard />
      <CalendarCard />
      <VenuesCard />
      <AiProvidersCard />
      <LightspeedCard />
      </div>
    </div>
  );
}
