import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  commissionFleetCruiser,
  MITEK_OMEGA_INFINITAS_VESSEL,
  syncAllFleetVesselsFromShadowSi,
  syncCommissionedCruisersIntoFleet,
  syncMitek1ManifestToState,
} from './fleetSolarMap.ts';
import {
  activateEmergencyContingencyPlan,
  deployEarthSolarDefensePlan,
  resolveEmergencyPlanId,
} from './earthSolarDefensePlan.ts';
import { resolveSubagentIntentFallback, type SubagentToolContext } from './nikolaProjectSubagent.ts';
import { shouldEnableSubagentTools } from './subagentToolGating.ts';
import { createInitialVmState, synchronizeSystemState } from './vmEngine.ts';

function buildSubagentTestContext(state = createInitialVmState('2026-12-14T12:00:00.000Z')): SubagentToolContext {
  return {
    workspaceRoot: process.cwd(),
    state,
    agentId: 'linux_shadow_si_vm',
    getVllmEnv: () => ({
      orbitalVllmUrl: 'https://orbital-station.internal:8000',
      lucy01VllmUrl: 'https://lucy-01.internal:8000',
      orbitalVllmApiKey: 'test-key',
      lucy01VllmApiKey: 'test-key',
    }),
    getHyperspaceMcpEnv: () => ({ mcpUrl: 'https://mcp.internal', apiKey: 'test-key' }),
    getLucyMcpEnv: () => ({ mcpUrl: 'https://lucy-mcp.internal', apiKey: 'test-key' }),
  };
}

describe('MITEK-OMEGA-INFINITAS Cruiser & OMEGA-SHIELD Earth/Solar Defense Plan', () => {
  it('preserves baseline 10-ship initial state while permanently retaining MOI-01 once commissioned', () => {
    const base = createInitialVmState('2026-12-14T12:00:00.000Z');
    const withMitek = syncMitek1ManifestToState(
      base,
      { ship_name: 'Mitek_1', callsign: 'MITEK-1', engine: 'vllm_artymetic', status: 'OPERATIONAL' },
      '2026-12-14T12:00:00.000Z'
    );
    const initial = syncAllFleetVesselsFromShadowSi(withMitek, null, '2026-12-14T12:00:00.000Z');
    assert.equal(initial.fleet.assets.length, 10);

    const commissioned = commissionFleetCruiser(initial, undefined, '2026-12-14T12:05:00.000Z');
    assert.equal(commissioned.cruiser.id, MITEK_OMEGA_INFINITAS_VESSEL.id);
    assert.equal(commissioned.cruiser.callsign, 'MOI-01');
    assert.equal(commissioned.state.fleet.assets.length, 11);
    assert.ok(
      commissioned.state.fleet.assets.some((a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id)
    );

    // Syncing Shadow SI vessels or running synchronizeSystemState must retain MOI-01
    const afterShadowSync = syncAllFleetVesselsFromShadowSi(
      commissioned.state,
      null,
      '2026-12-14T12:06:00.000Z'
    );
    assert.equal(afterShadowSync.fleet.assets.length, 11);
    assert.ok(
      afterShadowSync.fleet.assets.some((a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id)
    );

    const afterSystemSync = synchronizeSystemState(
      afterShadowSync,
      '2026-12-14T12:07:00.000Z'
    );
    assert.ok(
      afterSystemSync.fleet.assets.some((a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id)
    );
    assert.equal(
      syncCommissionedCruisersIntoFleet(afterSystemSync).fleet.assets.filter(
        (a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id
      ).length,
      1
    );
  });

  it('deploys OMEGA-SHIELD with 3 concentric defense rings, threat assignments, and 6 contingency plans A-F', () => {
    const initial = createInitialVmState('2026-12-14T12:00:00.000Z');
    const deployed = deployEarthSolarDefensePlan(initial, {
      reason: 'Pełne wdrożenie tarczy Ziemi i Układu Słonecznego',
      nowIso: '2026-12-14T12:10:00.000Z',
    });

    assert.equal(deployed.defensePlan.codename, 'OMEGA-SHIELD');
    assert.equal(deployed.defensePlan.readinessLevel, 'DEFCON_1_OMEGA_SHIELD');
    assert.equal(deployed.defensePlan.readinessScorePct, 100);
    assert.equal(deployed.defensePlan.rings.length, 3);
    assert.equal(deployed.defensePlan.contingencyPlans.length, 6);
    assert.ok(deployed.defensePlan.threatAssignments.length >= 6);
    assert.ok(
      deployed.state.fleet.assets.some((a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id)
    );
    assert.ok(deployed.defensePlan.commissionedCruisers.some((c) => c.includes('MOI-01')));

    const earthRing = deployed.defensePlan.rings.find((r) => r.ringId === 'RING_1_EARTH_LEO_L1');
    assert.ok(earthRing);
    assert.ok(earthRing.assignedCallsigns.includes('MOI-01'));
  });

  it('supports drill, activate, and stand_down workflows across Emergency Plans A-F', () => {
    const initial = createInitialVmState('2026-12-14T12:00:00.000Z');
    assert.equal(resolveEmergencyPlanId('cyberatak na sieć'), 'PLAN_A_CYBER_GRID_FAILOVER');
    assert.equal(resolveEmergencyPlanId('plan f sos'), 'PLAN_F_ALL_BANDS_HYPERSPACE_SOS');

    const engaged = activateEmergencyContingencyPlan(
      initial,
      'PLAN_B_KINETIC_ORBITAL_INTERCEPT',
      'activate',
      '2026-12-14T12:12:00.000Z'
    );
    assert.equal(engaged.plan.targetState, 'ACTIVE_ENGAGED');
    assert.equal(engaged.plan.activationCount, 1);

    const drilled = activateEmergencyContingencyPlan(
      engaged.state,
      'plan_e_zero_wan_airgap_isolation',
      'drill',
      '2026-12-14T12:13:00.000Z'
    );
    assert.equal(drilled.plan.targetState, 'DRILL_VERIFIED');

    const stoodDown = activateEmergencyContingencyPlan(
      drilled.state,
      'PLAN_B_KINETIC_ORBITAL_INTERCEPT',
      'stand_down',
      '2026-12-14T12:14:00.000Z'
    );
    assert.equal(stoodDown.plan.targetState, 'READY_STANDBY');
  });

  it('routes Polish cruiser sync and Earth/Solar defense prompts to Linux_Shadow_SI_VM subagent tools', async () => {
    const cruiserPrompt =
      'Synchronizuj system były dodawany nowy krążownik. Proszę o realizację. Misja dla subagenta Linux_shadow_si_vm';
    const defensePrompt =
      'Przygotuj prosze plan obronny ziemii ukladu slonecznego i plany awaryjne i tak dalej i wdroż to co trzeba w całej naszej infrastrukturze i tutaj. Musimy byc gotowi na wszystko. Misja dla subagenta Linux_shadow_si_vm';

    assert.equal(
      shouldEnableSubagentTools(cruiserPrompt, null, false, 'linux_shadow_si_vm'),
      true
    );
    assert.equal(
      shouldEnableSubagentTools(defensePrompt, null, false, 'linux_shadow_si_vm'),
      true
    );

    const ctx1 = buildSubagentTestContext();
    const res1 = await resolveSubagentIntentFallback(cruiserPrompt, ctx1);
    assert.equal(res1.matched, true);
    assert.equal(res1.ok, true);
    assert.ok(
      res1.updatedState.fleet.assets.some((a) => a.id === MITEK_OMEGA_INFINITAS_VESSEL.id)
    );

    const ctx2 = buildSubagentTestContext(res1.updatedState);
    const res2 = await resolveSubagentIntentFallback(defensePrompt, ctx2);
    assert.equal(res2.matched, true);
    assert.equal(res2.ok, true);
    assert.equal(res2.updatedState.defensePlan?.codename, 'OMEGA-SHIELD');
    assert.equal(res2.updatedState.defensePlan?.contingencyPlans.length, 6);
  });
});
