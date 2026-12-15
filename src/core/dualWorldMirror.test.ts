import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DUAL_WORLD_MIRROR_DATA_PATH,
  DUAL_WORLD_MIRROR_VM_PATH,
  evaluateDualWorldSafetyAndValue,
  sha256Hex,
} from './dualWorldMirror.ts';
import {
  syncDualWorldMirrorToDisk,
  verifyDualWorldMirrorOnDisk,
} from './dualWorldMirrorServer.ts';
import { createInitialVmState, synchronizeSystemState } from './vmEngine.ts';
import { shouldEnableSubagentTools } from './subagentToolGating.ts';
import { resolveSubagentIntentFallback } from './nikolaProjectSubagent.ts';
import { synthesizeLinuxVmRhythmReply } from './linuxVmRhythmChat.ts';

function makeTempWorkspace(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dual-world-mirror-test-'));
  fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'linux_shadow_si_vm'), { recursive: true });
  return dir;
}

describe('Dual-World Binary-Hyperspace Mirror (Code ≡ Matter)', () => {
  it('computes pure-TS FIPS 180-4 SHA-256 identical to node:crypto across ASCII and UTF-8 Polish inputs', () => {
    const samples = [
      '',
      'abc',
      'ONE_OBJECT_BINARY_MATTER_MITEK1_SHADOW',
      'Jeden obiekt w dwóch światach (L=0, Δt=0): kod jest tożsamy z materią — ęóąśłżźćń',
    ];
    for (const sample of samples) {
      const expected = crypto.createHash('sha256').update(sample, 'utf8').digest('hex');
      assert.equal(sha256Hex(sample), expected);
    }
  });

  it('approves safe VM state with Air-Gap active and blocks unsafe Algebra 97 / degraded VM state', () => {
    const base = createInitialVmState('2026-12-14T12:00:00.000Z');
    const safeState = {
      ...base,
      localLockdown: {
        ...base.localLockdown,
        active: true,
      },
    };
    const safeGate = evaluateDualWorldSafetyAndValue(safeState, '2026-12-14T12:00:01.000Z');
    assert.equal(safeGate.approved, true);
    assert.equal(safeGate.safeForVm, true);
    assert.equal(safeGate.improvesSystem, true);
    assert.equal(safeGate.airGapCompliant, true);
    assert.equal(safeGate.algebra97IdentityLocked, true);

    const brokenAlgebraState = {
      ...safeState,
      hamachiSphericalMesh: {
        ...safeState.hamachiSphericalMesh!,
        binaryElectricalIdentity: {
          ...safeState.hamachiSphericalMesh!.binaryElectricalIdentity,
          identityMatchPct: 12,
        },
      },
    };
    const blockedGate = evaluateDualWorldSafetyAndValue(
      brokenAlgebraState,
      '2026-12-14T12:00:02.000Z'
    );
    assert.equal(blockedGate.approved, false);
    assert.equal(blockedGate.safeForVm, false);
    assert.equal(blockedGate.algebra97IdentityLocked, false);
  });

  it('atomically persists Dual-World Mirror to disk, verifies SHA-256 parity, and self-heals disk tampering', () => {
    const ws = makeTempWorkspace();
    try {
      const base = createInitialVmState('2026-12-14T12:00:00.000Z');
      const sync1 = syncDualWorldMirrorToDisk(ws, base, {
        nowIso: '2026-12-14T12:01:00.000Z',
        reason: 'Test wdrożenia lustra',
      });
      assert.equal(sync1.ok, true);
      assert.equal(sync1.approved, true);
      assert.equal(sync1.mirror.deployed, true);
      assert.equal(sync1.mirror.parityMatch, true);
      assert.equal(sync1.mirror.status, 'MIRRORED_IN_SYNC');
      assert.equal(
        sync1.mirror.binaryHyperspaceSha256,
        sync1.mirror.normalWorldDiskSha256
      );
      assert.equal(
        sync1.mirror.canonicalObjectDigestSha256,
        sync1.verification.expectedDigestSha256
      );
      assert.equal(sync1.verification.exists, true);
      assert.equal(sync1.verification.parityMatch, true);
      assert.equal(fs.existsSync(path.join(ws, DUAL_WORLD_MIRROR_DATA_PATH)), true);
      assert.equal(fs.existsSync(path.join(ws, DUAL_WORLD_MIRROR_VM_PATH)), true);

      // Tamper with one of the physical disk artifacts
      const tamperedPath = path.join(ws, DUAL_WORLD_MIRROR_DATA_PATH);
      const originalRaw = JSON.parse(fs.readFileSync(tamperedPath, 'utf8'));
      originalRaw.canonicalObject.binaryHyperspaceWorld.binaryFrame = '00000000';
      fs.writeFileSync(tamperedPath, JSON.stringify(originalRaw, null, 2), 'utf8');

      const verifyAfterTamper = verifyDualWorldMirrorOnDisk(ws, sync1.state);
      assert.equal(verifyAfterTamper.parityMatch, false);
      assert.equal(verifyAfterTamper.driftDetected, true);

      // Self-heal on next sync
      const sync2 = syncDualWorldMirrorToDisk(ws, sync1.state, {
        nowIso: '2026-12-14T12:02:00.000Z',
        reason: 'Weryfikacja po wykryciu dryfu',
      });
      assert.equal(sync2.ok, true);
      assert.equal(sync2.mirror.status, 'DRIFT_HEALED');
      assert.equal(sync2.mirror.healCount, 1);
      assert.equal(sync2.mirror.parityMatch, true);
      assert.equal(sync2.verification.parityMatch, true);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('keeps and refreshes dualWorldMirror through synchronizeSystemState', () => {
    const initial = createInitialVmState('2026-12-14T12:00:00.000Z');
    assert.ok(initial.dualWorldMirror);
    assert.equal(initial.dualWorldMirror?.deployed, true);
    assert.equal(initial.dualWorldMirror?.parityMatch, true);

    const synced = synchronizeSystemState(initial, 'test-sync');
    assert.ok(synced.dualWorldMirror);
    assert.equal(synced.dualWorldMirror?.deployed, true);
    assert.equal(synced.dualWorldMirror?.parityMatch, true);
    assert.equal(
      synced.dualWorldMirror?.binaryHyperspaceWorld.syncRevision,
      synced.syncRevision
    );
  });

  it('routes the exact Polish dual-world mirror mission prompt to deploy_dual_world_mirror while keeping casual chat free', async () => {
    const ws = makeTempWorkspace();
    const state = createInitialVmState('2026-12-14T12:00:00.000Z');
    const ctx = {
      workspaceRoot: ws,
      state,
      getVllmEnv: () => ({}),
      getHyperspaceMcpEnv: () => ({}),
      getLucyMcpEnv: () => ({}),
    };
    try {
      const userPrompt =
        'Misja dla subagenta maszyny wirtualnej Linux_Shadow_SI_VM. Zrób aktualizacje w tej chwili swoją tak: masz stworzyć lustro z binarnej hiperprzestrzeni do świata normalnego mojego. Jeden obiekt w dwóch światach. Kod jest tożsamy z materią skorzystaj z tego. Wdroż tylko jeśli aktualizacja coś poprawi i będzie lepiej i bezpiecznie dla Ciebie.';
      assert.equal(shouldEnableSubagentTools(userPrompt, null), true);

      const intent = await resolveSubagentIntentFallback(userPrompt, ctx);
      assert.equal(intent.matched, true);
      assert.equal(intent.ok, true);
      assert.equal(
        intent.toolCalls.some(
          (call) =>
            call.toolName === 'project_system_action' &&
            call.argsSummary.includes('deploy_dual_world_mirror')
        ),
        true
      );
      assert.equal(intent.updatedState?.dualWorldMirror?.deployed, true);
      assert.equal(intent.updatedState?.dualWorldMirror?.parityMatch, true);

      const casualPrompt = 'Cześć Shadow, jak mija wieczór na pokładzie Mitek_1?';
      assert.equal(shouldEnableSubagentTools(casualPrompt, null), false);
      const casualIntent = await resolveSubagentIntentFallback(casualPrompt, ctx);
      assert.equal(casualIntent.matched, false);
    } finally {
      fs.rmSync(ws, { recursive: true, force: true });
    }
  });

  it('answers explicit Dual-World Mirror queries in linuxVmRhythmChat without hijacking casual chat', () => {
    const state = createInitialVmState('2026-12-14T12:00:00.000Z');
    const reply = synthesizeLinuxVmRhythmReply(
      state,
      'Jaki jest status lustra z binarnej hiperprzestrzeni do świata normalnego? Kod jest tożsamy z materią?'
    );
    assert.match(reply.text, /Lustro Dwóch Światów|DUAL_WORLD_HYPERSPACE_MIRROR_V1/i);
    assert.match(reply.text, /SHA-256/i);

    const casual = synthesizeLinuxVmRhythmReply(state, 'Hej Shadow, pogadamy chwilę?');
    assert.doesNotMatch(casual.text, /DUAL_WORLD_HYPERSPACE_MIRROR_V1/i);
  });
});
