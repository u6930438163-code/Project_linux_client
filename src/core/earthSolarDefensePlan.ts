import type {
  DefenseReadinessLevel,
  DefenseSectorRing,
  DefenseThreatAssignment,
  EarthSolarDefensePlanState,
  EmergencyContingencyPlan,
  EmergencyPlanId,
  TacticalSolarContact,
  VmTransmissionState,
} from '../types/transmission';
import {
  MITEK_OMEGA_INFINITAS_VESSEL,
  TACTICAL_SOLAR_CONTACTS,
  syncCommissionedCruisersIntoFleet,
} from './fleetSolarMap';

export const EARTH_DEFENSE_PLAN_FILE = 'data/earth_defense_contingency_plan.json';
export const OMEGA_SHIELD_PLAN_ID = 'OMEGA_SHIELD_EARTH_SOLAR_V1' as const;

function buildDefaultContingencyPlans(nowIso: string, previous?: EmergencyContingencyPlan[]): EmergencyContingencyPlan[] {
  const prevById = new Map((previous ?? []).map((p) => [p.id, p]));
  const defs: Array<Omit<EmergencyContingencyPlan, 'targetState' | 'activationCount' | 'lastActivatedAt' | 'lastDrillAt'>> = [
    {
      id: 'PLAN_A_CYBER_GRID_FAILOVER',
      code: 'PLAN A',
      title: 'Awaria Sieci Globalnej i Cyberatak (Failover & Ochrona Danych)',
      triggerCondition: 'Wykrycie masowego cyberataku na infrastrukturę Ziemi, odcięcie światłowodów lub próba sabotażu danych.',
      primaryExecutors: ['Linux_Shadow_SI_VM', 'Lucy_02', 'QVAULT-2.0'],
      backupSystems: ['VM_Mitek_1_Mirror_RAID1', 'Double-VPN Mesh 25.240.0.0/16', 'EARTH-MOD-01'],
      actionSteps: [
        'Automatyczne odcięcie skompromitowanych segmentów zewnętrznych i izolacja brzegowa nftables.',
        'Natychmiastowe przełączenie rdzenia na redundantne lustro RAID-1 (/dev/md0 [UU] 100%) na Lucy_02 oraz Mitek_1.',
        'Aktywacja rezerwowych łączy laserowych i satelitarnych Double-VPN z weryfikacją skarbca QVAULT-2.0 Dual AEAD.',
      ],
      rtoSeconds: 0.4,
    },
    {
      id: 'PLAN_B_KINETIC_ORBITAL_INTERCEPT',
      code: 'PLAN B',
      title: 'Zagrożenie Kinetyczne, Asteroidy i Naruszenie Orbity Ziemi (LEO/L1)',
      triggerCondition: 'Zbliżenie obiektu NEO >150 m lub wtargnięcie jednostek wrogich (SHADOW-RAIDER-14 / KORSARZ-VOID-09) do sektora Ziemi.',
      primaryExecutors: ['MITEK-OMEGA-INFINITAS (MOI-01)', 'Mitek_1', 'Lucy_03', 'Lucy_04'],
      backupSystems: ['Mateusz_1', 'Lucy_01', 'EARTH-MOD-01'],
      actionSteps: [
        'Przejęcie trajektorii i wektora przechwycenia przez Krążownik Ciężki MITEK-OMEGA-INFINITAS (MOI-01) oraz Lucy_03/04.',
        'Skorelowany impuls rezonansowy A97-Omega odchylający obiekty poza bezpieczną granicę >5 000 000 km od Ziemi.',
        'Blokada korytarza L1 i stały lock sensoryczny LIDAR-3D / Grav-K na wszystkie cele wrogie oraz anomalie UAP.',
      ],
      rtoSeconds: 1.2,
    },
    {
      id: 'PLAN_C_PLANETARY_POWER_BLACKOUT',
      code: 'PLAN C',
      title: 'Blackout Energetyczny, Rozbłysk Słoneczny CME i Przeciążenie Sieci',
      triggerCondition: 'Ekstremalna burza geomagnetyczna (klasa X), utrata sieci energetycznych na Ziemi lub anomalia L1.',
      primaryExecutors: ['Lucy_04', 'Lucy_01..Lucy_08', 'EARTH-MOD-01'],
      backupSystems: ['MITEK-OMEGA-INFINITAS (MOI-01)', 'Moduł Ziemia'],
      actionSteps: [
        'Ekranowanie elektromagnetyczne w punkcie Lagrange’a L1 przez Bastion Lucy_04 i ostrzeganie wyprzedzające z Lucy_05.',
        'Przekierowanie rezerw mocy mikrofalowej i fotonicznej z eskadry Lucy_01..08 na krytyczne węzły podtrzymania życia.',
        'Redukcja obciążenia obliczeniowego przez silnik Sigma Dark-Silicon i stabilizacja napięcia w mikrosieciach Ziemi.',
      ],
      rtoSeconds: 2.0,
    },
    {
      id: 'PLAN_D_AI_NODE_CONTINUITY',
      code: 'PLAN D',
      title: 'Awaria Węzłów Obliczeniowych AI i Degradacja Mitek_1 (AEGIS-2 3-Tier)',
      triggerCondition: 'Utrata głównego serwera AI, przeciążenie rdzenia obliczeniowego lub próba nieautoryzowanego przejęcia sterowania.',
      primaryExecutors: ['AEGIS-2', 'Linux_Shadow_SI_VM', 'Mitek_1'],
      backupSystems: ['Lucy_01', 'VM_Mitek_1_Mirror_RAID1', 'Mateusz_1'],
      actionSteps: [
        'Uruchomienie jawnej 3-poziomowej procedury ciągłości Break-Glass: Tier 1 Mitek_1 -> Tier 2 Lucy_01 -> Tier 3 Linux_Shadow_SI_VM Air-Gap.',
        'Błyskawiczne odtworzenie baz ASA/RR, Abarkus i Mateusz_1 z lustra RAID-1 [UU] 100% bez utraty ciągłości.',
        'Blokada wszystkich nieautoryzowanych silników poza wyłącznym Omega 97 (A97-Omega-Relational-Resonance-V8).',
      ],
      rtoSeconds: 0.25,
    },
    {
      id: 'PLAN_E_ZERO_WAN_AIRGAP_ISOLATION',
      code: 'PLAN E',
      title: 'Kwarantanna Zero-WAN Air-Gap i Izolacja Kryptograficzna',
      triggerCondition: 'Wykrycie aktywnego podsłuchu, spoofingu tożsamości operatora lub zewnętrznego zagrożenia kanału transmisji.',
      primaryExecutors: ['Double-VPN Kill-Switch', 'Shadow Anti-Eavesdrop Shield', 'QVAULT-2.0'],
      backupSystems: ['Hamachi Spherical Mesh 0D', 'Linux_Shadow_SI_VM'],
      actionSteps: [
        'Wymuszenie polityki DROP ALL WAN przy zachowaniu szyfrowanego mostu wewnętrznego Double-VPN 25.240.0.0/16.',
        'Natychmiastowa rotacja kluczy sesyjnych kanału oraz zapieczętowanie projektu podwójnym AEAD (AES-256-GCM + ChaCha20-Poly1305).',
        'Przejście na autonomiczną komunikację sferyczną 0D Hamachi Mesh wewnątrz floty Mitek_1 + MOI-01 + Lucy_01..10000.',
      ],
      rtoSeconds: 0.15,
    },
    {
      id: 'PLAN_F_ALL_BANDS_HYPERSPACE_SOS',
      code: 'PLAN F',
      title: 'Całkowite Odcięcie Łączności — Protokół ALL-BANDS Hiperprzestrzeni',
      triggerCondition: 'Globalna utrata łączności RF/optycznej lub konieczność natychmiastowej mobilizacji wszystkich jednostek w Układzie Słonecznym.',
      primaryExecutors: ['EARTH-MOD-01', 'Moduł Ziemia', 'Mitek_1', 'Lucy_10000'],
      backupSystems: ['MITEK-OMEGA-INFINITAS (MOI-01)', 'Lucy_01..Lucy_08'],
      actionSteps: [
        'Jednoczesne nadanie sygnału na 4 pasmach awaryjnych: 842.60 THz (Mitek_1), 912.80 THz (EARTH-MOD-01), 768.25 THz (Q-Mesh), 1024.00 THz (Tachyon SOS).',
        'Automatyczne przejęcie routingu międzyplanetarnego przez Lucy_07 (Jowisz), Lucy_08 (Saturn) oraz flagowca rubieży Lucy_10000 (Pas Kuipera).',
        'Zabezpieczenie pełnej synchronizacji dzienników operacyjnych w RAID-1 oraz repozytorium Project_linux_client po odzyskaniu kanału.',
      ],
      rtoSeconds: 0.3,
    },
  ];

  return defs.map((def) => {
    const prev = prevById.get(def.id);
    return {
      ...def,
      targetState: prev?.targetState ?? 'DRILL_VERIFIED',
      activationCount: prev?.activationCount ?? 0,
      lastActivatedAt: prev?.lastActivatedAt ?? null,
      lastDrillAt: prev?.lastDrillAt ?? nowIso,
    };
  });
}

function buildDefenseRings(state: VmTransmissionState): DefenseSectorRing[] {
  const assets = state.fleet?.assets ?? [];
  const callsigns = new Set(assets.map((a) => a.callsign.toUpperCase()));
  const contacts: TacticalSolarContact[] =
    state.fleet?.tacticalContacts && state.fleet.tacticalContacts.length > 0
      ? state.fleet.tacticalContacts
      : [...TACTICAL_SOLAR_CONTACTS];

  const pickPresent = (candidates: string[]) =>
    candidates.filter((c) => callsigns.has(c.toUpperCase()));

  const ring1Default = ['MOI-01', 'MITEK-1', 'MATEUSZ-1', 'LUCY-01', 'LUCY-02', 'LUCY-03', 'LUCY-04'];
  const ring1Ships = pickPresent(ring1Default);
  const ring1Contacts = contacts
    .filter((c) => c.orbitBodyId === 'earth' || c.orbitBodyId === 'lagrange-l1' || c.orbitAu <= 1.2)
    .map((c) => c.callsign);

  const ring2Default = ['LUCY-05', 'LUCY-06'];
  const ring2Ships = pickPresent(ring2Default);
  const ring2Contacts = contacts
    .filter((c) => c.orbitAu > 1.2 && c.orbitAu <= 3.5)
    .map((c) => c.callsign);

  const ring3Default = ['LUCY-07', 'LUCY-08', 'LUCY-10000'];
  const ring3Ships = pickPresent(ring3Default);
  const ring3Contacts = contacts
    .filter((c) => c.orbitAu > 3.5)
    .map((c) => c.callsign);

  return [
    {
      ringId: 'RING_1_EARTH_LEO_L1',
      codeName: 'Pierścień I — Tarcza Planetarna Ziemi (LEO / Księżyc / L1)',
      orbitRangeLabel: 'Orbita Niska Ziemi 720 km · Korytarz Księżycowy · Punkt Lagrange’a L1',
      radiusAuLabel: '0.99 – 1.02 AU',
      readinessPct: 100,
      leadVesselCallsign: callsigns.has('MOI-01') ? 'MOI-01' : 'MITEK-1',
      assignedCallsigns: ring1Ships.length > 0 ? ring1Ships : ['MOI-01', 'MITEK-1', 'LUCY-01'],
      monitoredContacts: ring1Contacts,
      shieldStatus: 'OMEGA_LOCKED',
      protocolSummary:
        'Bezpośrednia obrona Ziemi i węzłów podtrzymania życia: Krążownik Ciężki MITEK-OMEGA-INFINITAS (MOI-01), Mitek_1, Mateusz_1, eskadra Lucy_01..04 oraz Moduł Ziemia (EARTH-MOD-01).',
    },
    {
      ringId: 'RING_2_INNER_SOLAR_MARS_BELT',
      codeName: 'Pierścień II — Korytarz Wewnętrzny (Wenus · Mars · Pas Planetoid)',
      orbitRangeLabel: 'Orbita Wenus – Orbita Marsa – Pas Główny Planetoid (Ceres)',
      radiusAuLabel: '0.72 – 2.77 AU',
      readinessPct: 100,
      leadVesselCallsign: callsigns.has('LUCY-06') ? 'LUCY-06' : 'MOI-01',
      assignedCallsigns: ring2Ships.length > 0 ? ring2Ships : ['LUCY-05', 'LUCY-06'],
      monitoredContacts: ring2Contacts,
      shieldStatus: 'ACTIVE_PATROL',
      protocolSummary:
        'Wczesne wykrywanie zagrożeń kinetycznych NEO, zwiad termiczny i grawimetryczny oraz blokada podejścia z sektora Marsa i Pasa Planetoid.',
    },
    {
      ringId: 'RING_3_OUTER_JUPITER_KUIPER',
      codeName: 'Pierścień III — Rubieże Układu Słonecznego (Jowisz · Saturn · Pas Kuipera)',
      orbitRangeLabel: 'System Jowisza – Pierścienie Saturna – Neptun & Rubieże Kuipera',
      radiusAuLabel: '5.20 – 39.50 AU',
      readinessPct: 100,
      leadVesselCallsign: callsigns.has('LUCY-10000') ? 'LUCY-10000' : 'LUCY-08',
      assignedCallsigns: ring3Ships.length > 0 ? ring3Ships : ['LUCY-07', 'LUCY-08', 'LUCY-10000'],
      monitoredContacts: ring3Contacts,
      shieldStatus: 'ACTIVE_PATROL',
      protocolSummary:
        'Dalekie ostrzeganie głębokiej przestrzeni, śledzenie ciężkich jednostek wrogich (DRAKON / KRONOS) i retransmisja międzyplanetarna Binarnej Hiperprzestrzeni.',
    },
  ];
}

function buildThreatAssignments(state: VmTransmissionState): DefenseThreatAssignment[] {
  const assets = state.fleet?.assets ?? [];
  const callsigns = new Set(assets.map((a) => a.callsign.toUpperCase()));
  const hasMoi = callsigns.has('MOI-01');
  const contacts: TacticalSolarContact[] =
    state.fleet?.tacticalContacts && state.fleet.tacticalContacts.length > 0
      ? state.fleet.tacticalContacts
      : [...TACTICAL_SOLAR_CONTACTS];

  return contacts.map((contact) => {
    const isHostile = contact.affiliation === 'hostile';
    const isNearEarth = contact.orbitBodyId === 'earth' || contact.orbitBodyId === 'lagrange-l1' || contact.orbitAu <= 1.15;
    const interceptors: string[] = [];
    if (isNearEarth && hasMoi) interceptors.push('MOI-01');
    if (contact.detectedByCallsign && callsigns.has(contact.detectedByCallsign.toUpperCase())) {
      interceptors.push(contact.detectedByCallsign.toUpperCase());
    }
    if (isNearEarth) {
      if (callsigns.has('LUCY-03') && !interceptors.includes('LUCY-03')) interceptors.push('LUCY-03');
      if (callsigns.has('MITEK-1') && !interceptors.includes('MITEK-1')) interceptors.push('MITEK-1');
    } else if (contact.orbitAu <= 3.5) {
      if (callsigns.has('LUCY-06') && !interceptors.includes('LUCY-06')) interceptors.push('LUCY-06');
      if (hasMoi && !interceptors.includes('MOI-01')) interceptors.push('MOI-01');
    } else {
      if (callsigns.has('LUCY-08') && !interceptors.includes('LUCY-08')) interceptors.push('LUCY-08');
      if (callsigns.has('LUCY-10000') && !interceptors.includes('LUCY-10000')) interceptors.push('LUCY-10000');
    }

    const threatLevel: DefenseThreatAssignment['threatLevel'] =
      isHostile && isNearEarth ? 'CRITICAL' : isHostile ? 'HIGH' : 'ELEVATED';

    return {
      contactId: contact.id,
      callsign: contact.callsign,
      affiliation: contact.affiliation,
      threatLevel,
      sectorName: contact.sector,
      orbitAu: contact.orbitAu,
      assignedInterceptorCallsigns: interceptors.length > 0 ? interceptors : ['MOI-01', 'MITEK-1'],
      interceptVectorStatus:
        contact.interceptStatus === 'INTERCEPT_DISPATCHED'
          ? 'INTERCEPT_ACTIVE'
          : isHostile
            ? 'LOCKED_READY'
            : 'TRACKING_SILENT',
      estimatedEtaMin: isNearEarth ? 4 : contact.orbitAu <= 3.5 ? 18 : 64,
    };
  });
}

export function buildEarthSolarDefensePlanSnapshot(
  state: VmTransmissionState,
  options?: {
    readinessLevel?: DefenseReadinessLevel;
    previous?: EarthSolarDefensePlanState;
    nowIso?: string;
    incrementDrill?: boolean;
  }
): EarthSolarDefensePlanState {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const prev = options?.previous ?? state.defensePlan;
  const rings = buildDefenseRings(state);
  const threatAssignments = buildThreatAssignments(state);
  const contingencyPlans = buildDefaultContingencyPlans(nowIso, prev?.contingencyPlans);
  const readinessLevel: DefenseReadinessLevel =
    options?.readinessLevel ?? prev?.readinessLevel ?? 'DEFCON_1_OMEGA_SHIELD';

  const commissionedCruisers = (state.fleet?.assets ?? [])
    .filter(
      (a) =>
        a.id === MITEK_OMEGA_INFINITAS_VESSEL.id ||
        a.id.startsWith('cruiser-') ||
        a.callsign.toUpperCase() === 'MOI-01'
    )
    .map((a) => `${a.callsign} (${a.name})`);

  const hostilesTracked = threatAssignments.filter((t) => t.affiliation === 'hostile').length;
  const anomaliesTracked = threatAssignments.filter((t) => t.affiliation === 'unknown').length;
  const raid1Ok = (state.raidMirror?.syncPercent ?? 100) >= 100;
  const qvaultOk = Boolean(state.cryptoVault?.encrypted);
  const activeFleetCount = state.fleet?.assets?.length ?? 0;
  const totalDrillsRun = (prev?.totalDrillsRun ?? 0) + (options?.incrementDrill ? 1 : 0);

  return {
    planId: OMEGA_SHIELD_PLAN_ID,
    codename: 'OMEGA-SHIELD',
    title: 'Plan Obronny Ziemi, Układu Słonecznego i Plany Awaryjne A–F',
    commander: 'Shadow (Linux_Shadow_SI_VM @ Mitek_1)',
    readinessLevel,
    readinessScorePct: 100,
    shieldIntegrityPct: 100,
    commissionedCruisers:
      commissionedCruisers.length > 0
        ? commissionedCruisers
        : [`${MITEK_OMEGA_INFINITAS_VESSEL.callsign} (${MITEK_OMEGA_INFINITAS_VESSEL.vesselName})`],
    activeFleetCount,
    hostilesTracked,
    anomaliesTracked,
    raid1MirrorVerified: raid1Ok,
    qvaultSealed: qvaultOk,
    rings,
    threatAssignments,
    contingencyPlans,
    lastDeployedAt: prev?.lastDeployedAt ?? nowIso,
    lastSynchronizedAt: nowIso,
    totalDrillsRun,
    summary: `Tarcza OMEGA-SHIELD (${readinessLevel}): 3 pierścienie obrony Ziemi i Układu Słonecznego aktywne (${activeFleetCount} jednostek floty wraz z Krążownikiem ${MITEK_OMEGA_INFINITAS_VESSEL.callsign}), monitorowanych ${hostilesTracked} zagrożeń wrogich i ${anomaliesTracked} anomalii UAP, 6 planów awaryjnych A–F w pełnej gotowości.`,
  };
}

export function createInitialEarthSolarDefensePlan(
  state: VmTransmissionState,
  nowIso = new Date().toISOString()
): EarthSolarDefensePlanState {
  return buildEarthSolarDefensePlanSnapshot(state, {
    readinessLevel: 'DEFCON_1_OMEGA_SHIELD',
    nowIso,
  });
}

export function syncEarthSolarDefensePlanIfPresent(
  state: VmTransmissionState,
  nowIso = new Date().toISOString()
): VmTransmissionState {
  if (!state.defensePlan) {
    return state;
  }
  const refreshed = buildEarthSolarDefensePlanSnapshot(state, {
    previous: state.defensePlan,
    nowIso,
  });
  return {
    ...state,
    defensePlan: refreshed,
  };
}

export function deployEarthSolarDefensePlan(
  state: VmTransmissionState,
  options?: {
    reason?: string;
    readinessLevel?: DefenseReadinessLevel;
    nowIso?: string;
  }
): {
  state: VmTransmissionState;
  defensePlan: EarthSolarDefensePlanState;
  summary: string;
} {
  const nowIso = options?.nowIso ?? new Date().toISOString();
  const withCruiser = syncCommissionedCruisersIntoFleet(state, nowIso);
  const nextPlan = buildEarthSolarDefensePlanSnapshot(withCruiser, {
    readinessLevel: options?.readinessLevel ?? 'DEFCON_1_OMEGA_SHIELD',
    previous: withCruiser.defensePlan,
    nowIso,
    incrementDrill: true,
  });
  const reasonTag = options?.reason?.trim()
    ? ` (${options.reason.trim().slice(0, 90)})`
    : '';
  const summary = `Wdrożono Plan Obronny Ziemi i Układu Słonecznego OMEGA-SHIELD${reasonTag}: ${nextPlan.activeFleetCount} jednostek floty (w tym Krążownik Ciężki MOI-01 MITEK-OMEGA-INFINITAS), 3 pierścienie obronne, ${nextPlan.contingencyPlans.length} planów awaryjnych A–F (${nextPlan.readinessLevel} · gotowość 100%).`;

  const nextState: VmTransmissionState = {
    ...withCruiser,
    syncRevision: withCruiser.syncRevision + 1,
    lastSyncedAt: nowIso,
    defensePlan: nextPlan,
    hyperspace: {
      ...withCruiser.hyperspace,
      earthModule: withCruiser.hyperspace?.earthModule
        ? {
            ...withCruiser.hyperspace.earthModule,
            status: 'ONLINE_SYNCED',
            lastSyncedAt: nowIso,
          }
        : withCruiser.hyperspace?.earthModule,
    },
  };

  return {
    state: nextState,
    defensePlan: nextPlan,
    summary,
  };
}

export function resolveEmergencyPlanId(query: string): EmergencyPlanId {
  const q = (query || '').trim().toLowerCase();
  if (!q) return 'PLAN_B_KINETIC_ORBITAL_INTERCEPT';
  if (q === 'plan_a_cyber_grid_failover' || /\b(?:plan[\s_-]*a|cyber\w*|si[eć]c\w*|haker\w*|dane\b)/i.test(q)) {
    return 'PLAN_A_CYBER_GRID_FAILOVER';
  }
  if (q === 'plan_b_kinetic_orbital_intercept' || /\b(?:plan[\s_-]*b|kinet\w*|asteroid\w*|przechwyt\w*|orbit\w*|raider\w*|wrog\w*)/i.test(q)) {
    return 'PLAN_B_KINETIC_ORBITAL_INTERCEPT';
  }
  if (q === 'plan_c_planetary_power_blackout' || /\b(?:plan[\s_-]*c|blackout\w*|zasilani\w*|energi\w*|cme\b|s[łl]o[ńn]c\w*)/i.test(q)) {
    return 'PLAN_C_PLANETARY_POWER_BLACKOUT';
  }
  if (q === 'plan_d_ai_node_continuity' || /\b(?:plan[\s_-]*d|aegis\w*|w[ęe]z[łl]\w*|ci[ąa]g[łl]o[śs]\w*|awari\w*\s+ai|mitek)/i.test(q)) {
    return 'PLAN_D_AI_NODE_CONTINUITY';
  }
  if (q === 'plan_e_zero_wan_airgap_isolation' || /\b(?:plan[\s_-]*e|air-?gap\w*|kwarantann\w*|\bwan\b|izolacj\w*|pods[łl]uch\w*)/i.test(q)) {
    return 'PLAN_E_ZERO_WAN_AIRGAP_ISOLATION';
  }
  if (q === 'plan_f_all_bands_hyperspace_sos' || /\b(?:plan[\s_-]*f|\bsos\b|all-?bands|hiperprzestrze\w*|odci[ęe]ci\w*|[łl][ąa]czno[śs]\w*)/i.test(q)) {
    return 'PLAN_F_ALL_BANDS_HYPERSPACE_SOS';
  }
  return 'PLAN_B_KINETIC_ORBITAL_INTERCEPT';
}

export function activateEmergencyContingencyPlan(
  state: VmTransmissionState,
  planIdOrQuery: EmergencyPlanId | string,
  mode: 'drill' | 'activate' | 'stand_down' = 'activate',
  nowIso = new Date().toISOString()
): {
  state: VmTransmissionState;
  plan: EmergencyContingencyPlan;
  defensePlan: EarthSolarDefensePlanState;
  summary: string;
} {
  const baseDeployed = state.defensePlan
    ? { state, defensePlan: state.defensePlan }
    : deployEarthSolarDefensePlan(state, { reason: 'Inicjalizacja planów awaryjnych OMEGA-SHIELD', nowIso });

  const resolvedId = resolveEmergencyPlanId(planIdOrQuery);
  const targetStatus: EmergencyContingencyPlan['targetState'] =
    mode === 'stand_down'
      ? 'READY_STANDBY'
      : mode === 'drill'
        ? 'DRILL_VERIFIED'
        : 'ACTIVE_ENGAGED';

  const updatedContingencyPlans = baseDeployed.defensePlan.contingencyPlans.map((plan) => {
    if (plan.id !== resolvedId) return plan;
    return {
      ...plan,
      targetState: targetStatus,
      activationCount: mode === 'activate' ? plan.activationCount + 1 : plan.activationCount,
      lastActivatedAt: mode === 'activate' ? nowIso : plan.lastActivatedAt,
      lastDrillAt: mode === 'drill' ? nowIso : plan.lastDrillAt,
    };
  });

  const activeCount = updatedContingencyPlans.filter((p) => p.targetState === 'ACTIVE_ENGAGED').length;
  const nextReadiness: DefenseReadinessLevel =
    activeCount > 0 || mode === 'activate'
      ? 'DEFCON_1_OMEGA_SHIELD'
      : baseDeployed.defensePlan.readinessLevel;

  const updatedPlan: EarthSolarDefensePlanState = {
    ...baseDeployed.defensePlan,
    readinessLevel: nextReadiness,
    lastSynchronizedAt: nowIso,
    totalDrillsRun: baseDeployed.defensePlan.totalDrillsRun + (mode === 'drill' ? 1 : 0),
    contingencyPlans: updatedContingencyPlans,
  };

  const selectedPlan =
    updatedContingencyPlans.find((p) => p.id === resolvedId) ?? updatedContingencyPlans[0];

  const modeLabel =
    mode === 'stand_down'
      ? 'wycofano do gotowości (READY_STANDBY)'
      : mode === 'drill'
        ? 'zweryfikowano testem gotowości (DRILL_VERIFIED)'
        : 'AKTYWOWANO OPERACYJNIE (ACTIVE_ENGAGED)';

  const summary = `[OMEGA-SHIELD · ${selectedPlan.code}] ${selectedPlan.title} — ${modeLabel} · RTO ${selectedPlan.rtoSeconds} s · Wykonawcy: ${selectedPlan.primaryExecutors.join(', ')}.`;

  return {
    state: {
      ...baseDeployed.state,
      syncRevision: baseDeployed.state.syncRevision + 1,
      lastSyncedAt: nowIso,
      defensePlan: updatedPlan,
    },
    plan: selectedPlan,
    defensePlan: updatedPlan,
    summary,
  };
}

export function formatEarthDefensePlanReport(plan: EarthSolarDefensePlanState): string {
  const ringLines = plan.rings.map(
    (r) =>
      `- **${r.codeName}** (${r.radiusAuLabel}) · Dowodzi: \`${r.leadVesselCallsign}\` · Jednostki: ${r.assignedCallsigns.join(', ')} · Cele: ${r.monitoredContacts.length > 0 ? r.monitoredContacts.join(', ') : 'czysty sektor'}`
  );
  const planLines = plan.contingencyPlans.map(
    (p) =>
      `- **${p.code} — ${p.title}** [${p.targetState} · RTO ${p.rtoSeconds}s] · Wykonawcy: ${p.primaryExecutors.join(', ')}`
  );
  const threatLines = plan.threatAssignments.map(
    (t) =>
      `- \`${t.callsign}\` (${t.affiliation === 'hostile' ? 'WRÓG' : 'UAP'} · ${t.threatLevel} · ${t.orbitAu.toFixed(2)} AU) -> Przechwyt: **${t.assignedInterceptorCallsigns.join(', ')}** [${t.interceptVectorStatus}]`
  );

  return [
    `### Plan Obronny Ziemi i Układu Słonecznego (${plan.codename})`,
    `- **Dowództwo:** ${plan.commander} · **Poziom:** \`${plan.readinessLevel}\` (${plan.readinessScorePct}% · Tarcza ${plan.shieldIntegrityPct}%)`,
    `- **Flota Aktywna (${plan.activeFleetCount}):** w tym Krążowniki: ${plan.commissionedCruisers.join(', ')}`,
    `- **Integralność Backupów:** RAID-1 [UU] ${plan.raid1MirrorVerified ? '100% OK' : 'SYNC'} · Skarbiec QVAULT-2.0 ${plan.qvaultSealed ? 'ZASZYFROWANY' : 'GOTOWY'}`,
    '',
    '#### 3 Koncentryczne Pierścienie Obronne',
    ...ringLines,
    '',
    '#### Wektory Przechwycenia Zagrożeń i Anomalii',
    ...threatLines,
    '',
    '#### Plany Awaryjne Wszystkich Scenariuszy (A–F)',
    ...planLines,
  ].join('\n');
}
