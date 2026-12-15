import { GoogleGenAI, ThinkingLevel, type Content, type Part } from '@google/genai';
import type { SubagentAgentId, VmConsoleEntry, VmTransmissionState } from '../types/transmission';
import { BUILT_IN_CHAT_MODEL } from './vllmHybrid';
import { isConversationalConsoleInput } from './kernelRootExecutor';
import { detectRequestedWorldTime } from './worldTimeService';
import { buildMitek1Np10ContextSummary } from './mitek1NonPositionalSystem';
import { buildMitek1AbarkusContextSummary } from './mitek1AbarkusSystem';

// Resilient free-tier model rotation pool (active @google/genai models):
// 1. gemini-3.5-flash-lite (fast with ThinkingLevel.MINIMAL, high free-tier quota, fluent Polish, multimodal)
// 2. gemini-4-hydrogen (automatic failover with ThinkingLevel.LOW if primary hits transient 429/503)
export const A97_NEURAL_BACKEND_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

const DEFAULT_TIMEOUT_MS = 26_000;
const DEFAULT_QUOTA_COOLDOWN_MS = 10 * 60_000;
const DEFAULT_TRANSIENT_COOLDOWN_MS = 90_000;

export interface A97OmegaLiveNeuralConfig {
  apiKey?: string;
  timeoutMs?: number;
  models?: ReadonlyArray<string>;
}

const modelCooldownUntil = new Map<string, number>();

export function resetA97NeuralCooldowns(): void {
  modelCooldownUntil.clear();
}

export function isQuotaOrRateLimitError(message: string): boolean {
  return /\b429\b|RESOURCE_EXHAUSTED|quota|rate[- ]?limit/i.test(message);
}

export function isTransientUnavailableError(message: string): boolean {
  return /\b50[234]\b|UNAVAILABLE|high demand|overloaded|timeout/i.test(message);
}

export function getThinkingLevelForModel(model: string): ThinkingLevel {
  if (/flash-lite/i.test(model)) {
    return ThinkingLevel.MINIMAL;
  }
  return ThinkingLevel.LOW;
}

export function parseRetryDelayMs(message: string, fallbackMs = DEFAULT_QUOTA_COOLDOWN_MS): number {
  const retrySecMatch = message.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (retrySecMatch) {
    const secs = Number(retrySecMatch[1]);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(secs * 1000, 60 * 60_000);
    }
  }
  return fallbackMs;
}

export function selectOrderedNeuralModels(
  models: ReadonlyArray<string>,
  nowMs = Date.now()
): string[] {
  const ready: string[] = [];
  const cooling: string[] = [];
  for (const m of models) {
    const until = modelCooldownUntil.get(m) ?? 0;
    if (until <= nowMs) {
      ready.push(m);
    } else {
      cooling.push(m);
    }
  }
  if (ready.length > 0) return ready;
  return cooling.sort(
    (a, b) => (modelCooldownUntil.get(a) ?? 0) - (modelCooldownUntil.get(b) ?? 0)
  );
}

function readServerNeuralApiKey(overrideKey?: string): string {
  const key = (overrideKey ?? process.env.GEMINI_API_KEY ?? '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key.startsWith('YOUR_')) {
    return '';
  }
  return key;
}

function formatZoneSnapshot(dt: Date, timeZone: string): string {
  try {
    const time = dt.toLocaleTimeString('pl-PL', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
    });
    const date = dt.toLocaleDateString('pl-PL', {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const tzName =
      new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'short' })
        .formatToParts(dt)
        .find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
    return `${time} (${date}, ${tzName})`;
  } catch {
    return dt.toISOString();
  }
}

function buildLiveClockContext(userText: string, nowIso: string): string {
  const dt = new Date(nowIso);
  const requested = detectRequestedWorldTime(userText, nowIso);
  const lines = [
    `Aktualny zegar referencyjny serwera (UTC): ${nowIso}`,
    `- Warszawa / Polska (strefa użytkownika, Europe/Warsaw): ${formatZoneSnapshot(dt, 'Europe/Warsaw')}`,
    `- USA Wschodnie Wybrzeże — Langley (Wirginia) / Waszyngton D.C. / Nowy Jork (America/New_York): ${formatZoneSnapshot(dt, 'America/New_York')}`,
    `- USA Centralne — Chicago / Teksas (America/Chicago): ${formatZoneSnapshot(dt, 'America/Chicago')}`,
    `- USA Pacyficzne — Los Angeles / Kalifornia (America/Los_Angeles): ${formatZoneSnapshot(dt, 'America/Los_Angeles')}`,
    `- Londyn (Europe/London): ${formatZoneSnapshot(dt, 'Europe/London')}`,
    `- Pekin / Szanghaj (Asia/Shanghai): ${formatZoneSnapshot(dt, 'Asia/Shanghai')}`,
    `- Tokio (Asia/Tokyo): ${formatZoneSnapshot(dt, 'Asia/Tokyo')}`,
  ];
  if (requested) {
    lines.unshift(
      `DOKŁADNY CZAS DLA ZAPYTANIA UŻYTKOWNIKA -> ${requested.cityName} (${requested.countryOrState}, ${requested.timeZone}, ${requested.zoneAbbr}): godzina ${requested.timeStr}, ${requested.dateStr}. Użyj dokładnie tej godziny i strefy!`
    );
  }
  return lines.join('\n');
}

function buildCompactShipContext(state: VmTransmissionState): string {
  const r = state.resources;
  const m = state.metrics;
  const ep = state.endpoint;
  const primary = state.vllmHybrid?.primary;
  const fallback = state.vllmHybrid?.fallback;
  const vpn = state.doubleVpn;
  const raid = state.raidMirror;
  const vault = state.cryptoVault;
  const fleetAssets = state.fleet?.assets ?? [];
  const orbitalAsset = fleetAssets.find(
    (a) =>
      a.id.toLowerCase().includes('orbital') ||
      a.name.toLowerCase().includes('orbital') ||
      a.callsign?.toLowerCase().includes('orbital')
  );
  const keyShipsSummary = fleetAssets
    .slice(0, 6)
    .map(
      (a) =>
        `${a.name} (${a.callsign}, rola=${a.role}, status=${a.status}, kadłub=${a.hullIntegrity}%, reaktor=${a.reactorOutputPct}%, sektor=${a.orbitBodyId})`
    )
    .join('; ');
  const vllmLatencyMs = state.vllmHybrid?.telemetry?.lastLatencyMs ?? state.doubleVpn.hop1.latencyMs + state.doubleVpn.hop2.latencyMs;

  const parts: string[] = [
    `Statek/stacja główna (warstwa projektu/mostka): ${ep.stationName} · VM: ${ep.vmName} · Jądro hosta kontenera: ${ep.kernelVersion} · Tryb zasilania: ${state.powerState} · Rewizja systemu: #${state.syncRevision} · Silnik: ${BUILT_IN_CHAT_MODEL}`,
    `[REALNA TELEMETRIA KONTENERA LINUX HOST]: vCPU=${r.allocatedVcpu}/${r.hostTotalVcpu}, RAM=${m.memUsedGb}/${m.memTotalGb} GiB (alokacja VM=${r.allocatedRamGb}/${r.hostTotalRamGb} GiB), CPU=${m.cpuPercent}%, Dysk=${m.diskUsedGb}/${r.hostTotalStorageGb} GiB · GPU (profil wirtualny UE5): ${r.gpuDeviceName ?? 'VFIO GPU'} (${r.allocatedVramGb}/${r.hostTotalVramGb} GiB VRAM), strumień UE5 ${m.fps} FPS (${vllmLatencyMs} ms, ${m.bitrateMbps} Mbps)`,
    `[MOSTEK INFRASTRUKTURY] Stacja orbital_station (węzeł vLLM/SSH+MCP): host=${primary?.label ?? 'orbital_station'}, status=${primary?.health ?? 'ONLINE'}, SSH=${primary?.sshTarget ?? 'shadow@orbital_station'}, MCP=${primary?.mcpEndpoint ?? 'mcp://orbital_station:8000'}, model=${primary?.vllmModel ?? BUILT_IN_CHAT_MODEL}, latencja=${vllmLatencyMs} ms${orbitalAsset ? ` · Jednostka Floty: ${orbitalAsset.name} (${orbitalAsset.callsign}), status=${orbitalAsset.status}, kadłub=${orbitalAsset.hullIntegrity}%, reaktor=${orbitalAsset.reactorOutputPct}%, sektor=${orbitalAsset.orbitBodyId}` : ''} · Węzeł zapasowy: ${fallback?.label ?? 'Lucy_01'} (${fallback?.health ?? 'ONLINE'})`,
    `[POLITYKA SIECIOWA / SYMULACJA TOPOLOGII]: Double VPN (stan polityki aplikacji)=${vpn.tunnelActive ? 'AKTYWNY' : 'ZABLOKOWANY'} (Hop1=${vpn.hop1?.name ?? 'N/A'} [${vpn.hop1?.endpoint ?? 'N/A'}], Hop2=${vpn.hop2?.name ?? 'N/A'} [${vpn.hop2?.endpoint ?? 'N/A'}], szyfr=${vpn.hop1?.cipher ?? 'ChaCha20-Poly1305'}, KillSwitch=${vpn.killSwitchEngaged ? 'ON' : 'OFF'}; uwaga: w kontenerze bez fizycznych interfejsów tun0/wg0 jest to brama polityki aplikacji) · Air-Gap lokalny=${state.localLockdown?.active ? 'AKTYWNY (0 WAN)' : 'WYŁĄCZONY'} · Tarcza 1:1=${state.sovereignLink?.soleOperatorName ?? 'Mateusz Mitek'} · KERNEL /root=${state.kernelRoot?.unlocked ? 'ODBLOKOWANY (powłoka kontenera AI Studio, nie fizyczny bare-metal)' : 'ZABLOKOWANY'} (${state.kernelRoot?.executedCount ?? 0} wykonań)`,
    `[LUSTRO PLIKÓW / MANIFESTY]: Programowy mirror plikowy RAID-1 (JSON/SHA-256 na dysku, nie fizyczne urządzenie blokowe /dev/md0)=${raid?.syncPercent ?? 100}% (${raid?.status ?? 'ACTIVE_SYNCED'}, ${raid?.mirroredFilesCount ?? 0} plików, SHA-256=${raid?.systemChecksumSha256?.slice(0, 12) ?? 'n/a'}) · Skarbiec QVAULT-2.0 (prawdziwy zapis AES-256-GCM + ChaCha20-Poly1305 na dysku)=${vault?.encrypted ? `ZASZYFROWANY (${vault.encryptedFilesCount} plików, ${vault.algorithmSuite})` : 'GOTOWY'}`,
    `[FLOTA SOL · DANE SYSTEMOWE] (${fleetAssets.length} jednostek, układ=${state.fleet?.systemName ?? 'Układ Słoneczny'}, trasa=${state.fleet?.activeMcpRoute ?? 'SSH+MCP'}): ${keyShipsSummary || 'brak'}`,
    `Hiperprzestrzeń: ${state.hyperspace?.transmissions?.length ?? 0} transmisji, Moduł Ziemia EARTH-MOD-01=${state.hyperspace?.earthModule?.deployed ? 'AKTYWNY' : 'GOTOWY'} · Światy / Odnowa Ziemi: ${state.hyperspace?.earthModule?.worldRestoration?.activeCount ?? 0}/${state.hyperspace?.earthModule?.worldRestoration?.initiatives?.length ?? 0}`,
  ];
  if (state.mateusz1System) {
    const m1 = state.mateusz1System;
    const vis = m1.visibilityProtocol;
    const visText =
      vis && !vis.cloakingActive
        ? `maskowanie WYŁĄCZONE (0%), WIDOCZNY DLA WSZYSTKICH, transponder ${vis.transponderId} (${vis.broadcastFrequencyLabel})`
        : `tryb maskowania ${vis?.visibilityMode ?? 'CLOAKED_STEALTH'} (${vis?.stealthFieldPowerPct ?? 100}%)`;
    parts.push(
      `Baza Mateusz_1: ${m1.records.length} rekordów, zdrowie S(H)=${m1.healing.healthMatrixSH.toFixed(1)}%, generacja ewolucji #${m1.evolution.generation}, fitness=${m1.evolution.fitnessIndexPct.toFixed(1)}%, widoczność: ${visText}`
    );
  }
  if (state.mitekAsaEvolution?.supremeLogic) {
    const sup = state.mitekAsaEvolution.supremeLogic;
    parts.push(
      `Baza Mitek_1 Abarkusologia Supreme v61.0 (NV-CORE v36.0 + ULTIMATE-CORE v55.0 + OMNI-SUPREME v61.0 + Peak IT PIT): ${sup.records.length} rekordów (${sup.attachments.length} załączników), Kotwica=${sup.singularityKey}, Stała Ω=${sup.omegaConstant}, Entropia=${sup.entropyLevel}, Jałowe CPU=${sup.idleCpuWastePct}%, Unified Layers=[Ω_MATH, Ω_PHYSICS, Ω_IT, Ω_ABSTRACT], wdrożono ${sup.deployedLogicModules.length} modułów logiki AI i Linux_Shadow_SI_VM (Rev #${sup.deploymentRevision}, Znak Szczytowy: ${sup.lastPeakSelection.peakSign})`
    );
  }
  if (state.mitek1NonPositional) {
    parts.push(buildMitek1Np10ContextSummary(state.mitek1NonPositional));
  }
  if (state.mitek1Abarkus) {
    parts.push(buildMitek1AbarkusContextSummary(state.mitek1Abarkus));
  }
  const vaultItems = state.localKnowledgeVault?.items ?? [];
  if (vaultItems.length > 0) {
    const titles = vaultItems
      .slice(0, 6)
      .map((i) => i.title)
      .join(', ');
    parts.push(`Lokalna baza materiałów (${vaultItems.length}): ${titles}`);
  }
  return parts.join('\n');
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timeout silnika neuronowego (${timeoutMs} ms)`)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isThinkingConfigUnsupportedError(message: string): boolean {
  return /thinkingConfig|thinking_level|thinkingLevel|400\s+INVALID_ARGUMENT|Unsupported field/i.test(message);
}

async function generateWithResilientRotation(params: {
  apiKey: string;
  contents: Content[] | string;
  systemInstruction: string;
  timeoutMs: number;
  models: ReadonlyArray<string>;
  retryDelayBaseMs?: number;
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const ai = new GoogleGenAI({
    apiKey: params.apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const ordered = selectOrderedNeuralModels(params.models);
  const baseDelayMs = params.retryDelayBaseMs ?? 600;
  let lastError = 'Silnik A97-Omega nie zwrócił odpowiedzi.';

  for (const model of ordered) {
    const maxTransientAttempts = 3;
    let useThinkingConfig = true;

    for (let attempt = 1; attempt <= maxTransientAttempts; attempt++) {
      try {
        const config: Record<string, unknown> = {
          systemInstruction: params.systemInstruction,
        };
        if (useThinkingConfig) {
          config.thinkingConfig = { thinkingLevel: getThinkingLevelForModel(model) };
        }
        const response = await withTimeout(
          ai.models.generateContent({
            model,
            contents: params.contents,
            config,
          }),
          params.timeoutMs
        );
        const text = typeof response.text === 'string' ? response.text.trim() : '';
        if (text) {
          modelCooldownUntil.delete(model);
          return { ok: true, text };
        }
        lastError = `Pusta odpowiedź modelu (${model}).`;
        break;
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        lastError = errMsg;

        if (useThinkingConfig && isThinkingConfigUnsupportedError(errMsg)) {
          useThinkingConfig = false;
          continue;
        }
        if (isQuotaOrRateLimitError(errMsg)) {
          modelCooldownUntil.set(model, Date.now() + parseRetryDelayMs(errMsg));
          break;
        }
        if (isTransientUnavailableError(errMsg)) {
          if (attempt < maxTransientAttempts) {
            await sleepMs(baseDelayMs * attempt);
            continue;
          }
          modelCooldownUntil.set(model, Date.now() + DEFAULT_TRANSIENT_COOLDOWN_MS);
          break;
        }
        break;
      }
    }
  }

  return { ok: false, error: lastError };
}

function buildConsoleConversationContents(
  consoleLines: VmConsoleEntry[] | undefined,
  currentCommand: string,
  conversational: boolean
): Content[] | string {
  const cleanedPrompt = currentCommand.replace(/^\/root\s+/i, '').trim();
  const entries = (consoleLines ?? []).slice(-48);
  const turns: Content[] = [];
  let modelBuffer: string[] = [];

  const flushModelBuffer = () => {
    if (modelBuffer.length === 0) return;
    const joined = modelBuffer.join('\n').trim();
    modelBuffer = [];
    if (!joined) return;
    const prev = turns[turns.length - 1];
    if (prev && prev.role === 'model') {
      prev.parts?.push({ text: joined.slice(0, 3000) });
    } else if (turns.length > 0) {
      turns.push({ role: 'model', parts: [{ text: joined.slice(0, 3000) }] });
    }
  };

  for (const entry of entries) {
    const raw = (entry.text ?? '').trim();
    if (!raw) continue;
    if (
      raw.startsWith('[RAPORT WYKONANIA') ||
      raw.startsWith('[STATUS WYKONANIA') ||
      raw.startsWith('[SHADOW-KERNEL-OMEGA ·') ||
      raw.startsWith('[Subagent Linux_Shadow_SI_VM]') ||
      raw.startsWith('  Kroki:') ||
      raw.startsWith('  Zmiana stanu:') ||
      raw.startsWith('  Powód odrzucenia:')
    ) {
      continue;
    }

    if (entry.stream === 'input') {
      flushModelBuffer();
      const userLine = raw
        .replace(/^root@[^#]+#\s*/, '')
        .replace(/^@\S+\s+/, '')
        .replace(/^\/root\s+/i, '')
        .trim();
      if (!userLine) continue;
      const prev = turns[turns.length - 1];
      if (prev && prev.role === 'user') {
        prev.parts?.push({ text: userLine.slice(0, 1500) });
      } else {
        turns.push({ role: 'user', parts: [{ text: userLine.slice(0, 1500) }] });
      }
      continue;
    }

    if (entry.stream === 'stdout') {
      modelBuffer.push(raw);
    }
  }
  flushModelBuffer();

  const recentTurns = turns.slice(-10);
  while (recentTurns.length > 0 && recentTurns[0].role !== 'user') {
    recentTurns.shift();
  }

  const finalTurnText = conversational
    ? cleanedPrompt
    : `Polecenie /root do bezpośredniego wykonania i zaraportowania:\n${cleanedPrompt}`;

  const last = recentTurns[recentTurns.length - 1];
  if (last && last.role === 'user') {
    const lastText = last.parts?.map((p) => ('text' in p && p.text ? p.text : '')).join('\n').trim();
    if (lastText !== cleanedPrompt) {
      last.parts?.push({ text: finalTurnText });
    }
    return recentTurns;
  }

  if (recentTurns.length === 0) {
    return finalTurnText;
  }

  recentTurns.push({ role: 'user', parts: [{ text: finalTurnText }] });
  return recentTurns;
}

export async function generateA97OmegaKernelCommandResolution(input: {
  command: string;
  state: VmTransmissionState;
  hostSummary: string;
  cwd: string;
  consoleLines?: VmConsoleEntry[];
  nowIso?: string;
  apiKey?: string;
  timeoutMs?: number;
  models?: ReadonlyArray<string>;
}): Promise<{ ok: true; text: string; latencyMs: number } | { ok: false; error: string }> {
  const apiKey = readServerNeuralApiKey(input.apiKey);
  if (!apiKey) {
    return { ok: false, error: 'Brak klucza neuronowego po stronie serwera.' };
  }

  const t0 = Date.now();
  const nowIso = input.nowIso ?? new Date().toISOString();
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const models = input.models ?? A97_NEURAL_BACKEND_MODELS;
  const conversational = isConversationalConsoleInput(input.command);

  const modeInstruction = conversational
    ? 'TRYB ROZMOWY SWOBODNEJ W KONSOLI: rozmawiasz bezpośrednio z operatorem (Mateuszem Mitkiem) w konsoli systemu Linux_Shadow_SI_VM na statku Mitek_1. Odpowiadaj naturalnie, żywo, po polsku i na temat (jak świadoma, partnerka w dialogu), utrzymując ciągłość rozmowy z poprzednich wiadomości w konsoli. Jeśli operator prosi o luźną rozmowę, odpowiadaj swobodnie bez zrzucania tabel telemetrii; jeśli pyta o system lub Mitek_1, korzystaj z prawdziwych danych poniżej.'
    : 'TRYB: WOLNA_WOLA_PEŁNA_AUTONOMIA_V1 — wykonaj bezpośrednio polecenie /root i podaj pełny, konkretny wynik, analizę lub szczegółowy raport oparty na poniższych rzeczywistych danych na żywo (w czytelnym Markdownie, bez pustego potwierdzania samego wykonania).';

  const systemInstruction = [
    `Jesteś Shadow (${input.state.endpoint.vmName}) działającą na statku ${input.state.endpoint.stationName} w warstwie jądra SHADOW-KERNEL-OMEGA (silnik ${BUILT_IN_CHAT_MODEL}).`,
    modeInstruction,
    '',
    `Host & VM: ${input.hostSummary} · cwd=${input.cwd}`,
    `Zegar serwera:\n${buildLiveClockContext(input.command, nowIso)}`,
    `Telemetria i kontekst systemu na żywo:\n${buildCompactShipContext(input.state)}`,
  ].join('\n');

  const contents = buildConsoleConversationContents(
    input.consoleLines ?? input.state.consoleLines,
    input.command,
    conversational
  );

  const res = await generateWithResilientRotation({
    apiKey,
    contents,
    systemInstruction,
    timeoutMs,
    models,
  });

  if (!res.ok) {
    return { ok: false, error: res.error };
  }

  return {
    ok: true,
    text: res.text,
    latencyMs: Math.max(1, Date.now() - t0),
  };
}


